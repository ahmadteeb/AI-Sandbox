import catalogJson from './catalog.json';
import type { AiToolRef, CliInstall, Toolchain } from '../sandbox/types';

export type RegistryKind = 'marketplace' | 'openvsx';
export type Category = 'agents' | 'chat' | 'autocomplete' | 'cli';
export const CATEGORIES: { id: Category; label: string }[] = [
  { id: 'agents', label: 'Agents' },
  { id: 'chat', label: 'Chat/Assist' },
  { id: 'autocomplete', label: 'Autocomplete' },
  { id: 'cli', label: 'CLI agents' },
];

export interface CatalogEntry {
  key: string;
  name: string;
  kind: 'extension' | 'cli';
  extensionId?: string;
  install?: string;
  /** Toolchains a CLI needs (auto-added by the wizard). */
  needs?: Toolchain[];
  /** Extra apt packages a CLI's installer needs (installed as root). */
  apt?: string[];
  category: Category;
  description: string;
  homepage: string;
  registries: RegistryKind[];
  /** Filled by live search results. */
  iconUrl?: string;
  publisher?: string;
}

export const CATALOG: CatalogEntry[] = catalogJson as CatalogEntry[];

/** The id stored in SandboxConfig.aiTools for an entry. */
export function refOf(e: CatalogEntry): AiToolRef {
  return e.kind === 'extension'
    ? { id: e.extensionId!.toLowerCase(), kind: 'extension' }
    : { id: e.key, kind: 'cli' };
}

export function availableIn(e: CatalogEntry, registry: RegistryKind): boolean {
  return e.kind === 'cli' || e.registries.includes(registry);
}

export interface FilterOptions {
  query?: string;
  category?: Category;
}

/** Filter by free text and category chip. All entries are returned; availability is decided per registry by the UI. */
export function filterCatalog(entries: CatalogEntry[], { query, category }: FilterOptions): CatalogEntry[] {
  const terms = parseQuery(query ?? '');
  return entries.filter((e) => {
    if (category && e.category !== category) return false;
    const hay =
      `${e.name} ${e.extensionId ?? ''} ${e.key} ${e.description} ${e.publisher ?? ''}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}

/** Split a search box query into lowercase terms; quoted phrases stay together. */
export function parseQuery(q: string): string[] {
  const out: string[] = [];
  for (const m of q.toLowerCase().matchAll(/"([^"]+)"|(\S+)/g)) {
    const t = (m[1] ?? m[2]).trim();
    if (t) out.push(t);
  }
  return out;
}

export function findEntry(ref: AiToolRef, entries = CATALOG): CatalogEntry | undefined {
  return entries.find((e) =>
    ref.kind === 'cli' ? e.key === ref.id : e.extensionId?.toLowerCase() === ref.id.toLowerCase(),
  );
}

/** Toolchains required by the selected CLI tools. */
export function requiredToolchains(refs: AiToolRef[]): Toolchain[] {
  return [...new Set(refs.flatMap((r) => (r.kind === 'cli' ? (findEntry(r)?.needs ?? []) : [])))];
}

export function resolveClis(keys: string[]): CliInstall[] {
  return keys.flatMap((key) => {
    const e = CATALOG.find((c) => c.kind === 'cli' && c.key === key);
    return e?.install ? [{ key, install: e.install, apt: e.apt }] : [];
  });
}

/** Extension ids of catalog AI extensions (used for the "AI not sandboxed" warning). */
export const AI_EXTENSION_IDS = CATALOG.filter((e) => e.kind === 'extension').map((e) =>
  e.extensionId!.toLowerCase(),
);
