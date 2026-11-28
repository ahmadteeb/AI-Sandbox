import { CATALOG, type CatalogEntry, type RegistryKind } from './catalog';

export const MARKETPLACE_URL = 'https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery';
export const OPENVSX_URL = 'https://open-vsx.org/api/-/search';
export const TIMEOUT_MS = 5000;

export interface SearchResult {
  items: CatalogEntry[];
  source: string;
  error?: string;
}

type Fetch = typeof fetch;

const cache = new Map<string, { at: number; result: SearchResult }>();
const TTL = 10 * 60_000;

export function clearCache(): void {
  cache.clear();
}

/** Search the editor's extension registry. Never throws: failures become `error` ("search unavailable"). */
export async function searchRegistry(
  registry: RegistryKind,
  query: string,
  fetchFn: Fetch = fetch,
): Promise<SearchResult> {
  const q = query.trim().slice(0, 100);
  const source = registry === 'marketplace' ? 'Marketplace' : 'Open VSX';
  if (!q) return { items: [], source };
  const key = `${registry}:${q.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.result;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const items =
      registry === 'marketplace'
        ? await searchMarketplace(q, fetchFn, ctl.signal)
        : await searchOpenVsx(q, fetchFn, ctl.signal);
    const result = { items: dedupe(items).map((e) => ({ ...e, registries: [registry] })), source };
    cache.set(key, { at: Date.now(), result });
    return result;
  } catch (e) {
    return {
      items: [],
      source,
      error: (e as Error).name === 'AbortError' ? 'request timed out' : 'registry not reachable',
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Drop duplicates and anything already in the curated catalog. */
export function dedupe(items: CatalogEntry[], catalog = CATALOG): CatalogEntry[] {
  const seen = new Set<string>(catalog.flatMap((e) => (e.extensionId ? [e.extensionId.toLowerCase()] : [])));
  return items.filter((e) => {
    const id = e.extensionId!.toLowerCase();
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

interface MarketplaceResponse {
  results: {
    extensions: {
      extensionName: string;
      displayName: string;
      shortDescription?: string;
      publisher: { publisherName: string; displayName?: string };
      versions?: { files?: { assetType: string; source: string }[] }[];
    }[];
  }[];
}

export async function searchMarketplace(
  q: string,
  fetchFn: Fetch,
  signal?: AbortSignal,
): Promise<CatalogEntry[]> {
  const body = {
    filters: [
      {
        criteria: [
          { filterType: 8, value: 'Microsoft.VisualStudio.Code' },
          { filterType: 10, value: q },
          { filterType: 12, value: '4096' }, // exclude unpublished
        ],
        pageNumber: 1,
        pageSize: 12,
        sortBy: 0,
        sortOrder: 0,
      },
    ],
    flags: 0x2 | 0x80 | 0x100, // IncludeFiles | IncludeAssetUri | IncludeLatestVersionOnly
  };
  const res = await fetchFn(MARKETPLACE_URL, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json;api-version=3.0-preview.1' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as MarketplaceResponse;
  return (json.results?.[0]?.extensions ?? []).map((e) => {
    const id = `${e.publisher.publisherName}.${e.extensionName}`.toLowerCase();
    const iconUrl = e.versions?.[0]?.files?.find(
      (f) => f.assetType === 'Microsoft.VisualStudio.Services.Icons.Small',
    )?.source;
    return entry(
      id,
      e.displayName || e.extensionName,
      e.shortDescription ?? '',
      e.publisher.displayName ?? e.publisher.publisherName,
      iconUrl,
      `https://marketplace.visualstudio.com/items?itemName=${id}`,
    );
  });
}

interface OpenVsxResponse {
  extensions: {
    namespace: string;
    name: string;
    displayName?: string;
    description?: string;
    files?: { icon?: string };
  }[];
}

export async function searchOpenVsx(
  q: string,
  fetchFn: Fetch,
  signal?: AbortSignal,
): Promise<CatalogEntry[]> {
  const res = await fetchFn(`${OPENVSX_URL}?query=${encodeURIComponent(q)}&size=12`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as OpenVsxResponse;
  return (json.extensions ?? []).map((e) => {
    const id = `${e.namespace}.${e.name}`.toLowerCase();
    return entry(
      id,
      e.displayName || e.name,
      e.description ?? '',
      e.namespace,
      e.files?.icon,
      `https://open-vsx.org/extension/${e.namespace}/${e.name}`,
    );
  });
}

function entry(
  id: string,
  name: string,
  description: string,
  publisher: string,
  iconUrl: string | undefined,
  homepage: string,
): CatalogEntry {
  return {
    key: id,
    name,
    kind: 'extension',
    extensionId: id,
    category: 'chat',
    description: description.length > 140 ? description.slice(0, 137) + '…' : description,
    homepage,
    registries: [],
    publisher,
    iconUrl: iconUrl?.startsWith('https://') ? iconUrl : undefined,
  };
}
