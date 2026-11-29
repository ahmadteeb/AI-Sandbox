import * as vscode from 'vscode';

const LAST_KEY = 'aiSandbox.update.lastCheck';
const SKIP_KEY = 'aiSandbox.update.skipVersion';
const DAY = 24 * 60 * 60 * 1000;

interface Parsed {
  nums: [number, number, number];
  pre?: string;
}

export function parseVersion(v: string): Parsed | undefined {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(v.trim());
  return m ? { nums: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] } : undefined;
}

/** Semver order: a release is newer than its own pre-releases. Unparseable versions are never "newer". */
export function isNewer(latest: string, current: string): boolean {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a.nums[i] !== b.nums[i]) return a.nums[i] > b.nums[i];
  if (a.pre === b.pre) return false;
  if (!a.pre) return true;
  if (!b.pre) return false;
  return a.pre.localeCompare(b.pre, 'en', { numeric: true }) > 0;
}

export function repoOf(url: unknown): string | undefined {
  return typeof url === 'string'
    ? /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url)?.[1]
    : undefined;
}

export interface Release {
  version: string;
  url: string;
}

/** Latest published, non-draft, non-pre-release GitHub release. Throws on network/HTTP errors; undefined when there is none. */
export async function latestRelease(
  repo: string,
  fetchFn: typeof fetch = fetch,
): Promise<Release | undefined> {
  const res = await fetchFn(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ai-sandbox-vscode' },
    signal: AbortSignal.timeout(5000),
  });
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`GitHub answered HTTP ${res.status}`);
  const j = (await res.json()) as { tag_name?: string; html_url?: string };
  return j.tag_name && j.html_url ? { version: j.tag_name.replace(/^v/, ''), url: j.html_url } : undefined;
}

export async function checkForUpdates(context: vscode.ExtensionContext, manual = false): Promise<void> {
  const pkg = context.extension.packageJSON as { version: string; repository?: { url?: string } };
  const repo = repoOf(pkg.repository?.url);
  if (!repo) return;
  let latest: Release | undefined;
  try {
    latest = await latestRelease(repo);
  } catch (e) {
    if (manual) void vscode.window.showWarningMessage(`Could not check for updates: ${(e as Error).message}`);
    return; // silent when automatic: offline is normal
  }
  await context.globalState.update(LAST_KEY, Date.now());
  if (!latest || !isNewer(latest.version, pkg.version)) {
    if (manual) void vscode.window.showInformationMessage(`AI Sandbox ${pkg.version} is up to date.`);
    return;
  }
  if (!manual && context.globalState.get(SKIP_KEY) === latest.version) return;
  const download = 'Download';
  const skip = 'Skip this version';
  const pick = await vscode.window.showInformationMessage(
    `AI Sandbox ${latest.version} is available (you have ${pkg.version}). Download the .vsix from the release page, then use Extensions → … → Install from VSIX.`,
    download,
    skip,
  );
  if (pick === download) await vscode.env.openExternal(vscode.Uri.parse(latest.url));
  else if (pick === skip) await context.globalState.update(SKIP_KEY, latest.version);
}

/** Once a day, shortly after startup, unless the user turned it off. */
export function scheduleUpdateCheck(context: vscode.ExtensionContext): void {
  if (!vscode.workspace.getConfiguration('aiSandbox').get<boolean>('checkForUpdates', true)) return;
  const last = context.globalState.get<number>(LAST_KEY, 0);
  if (Date.now() - last < DAY) return;
  const t = setTimeout(() => void checkForUpdates(context), 30_000);
  context.subscriptions.push({ dispose: () => clearTimeout(t) });
}
