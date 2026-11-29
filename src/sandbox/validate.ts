// Browser-safe validators (no node imports) shared by the host and the wizard webview.

const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])$/;

export function validateName(name: string, existing: string[] = []): string | undefined {
  if (name.length < 2 || name.length > 40) return 'Name must be 2–40 characters.';
  if (!NAME_RE.test(name)) return 'Use lowercase letters, digits and dashes (not at the start or end).';
  if (existing.includes(name)) return `A sandbox named "${name}" already exists.`;
  return undefined;
}

export function slugify(s: string): string {
  const slug = s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return slug.length >= 2 ? slug : `sandbox-${slug || 'x'}`.replace(/-$/, '');
}

/** Suggest a unique name based on the folder name. */
export function suggestName(folder: string, existing: string[]): string {
  const base = slugify(
    folder
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .pop() ?? 'sandbox',
  )
    .slice(0, 36)
    .replace(/-+$/, '');
  let name = base;
  for (let i = 2; existing.includes(name); i++) name = `${base}-${i}`;
  return name;
}

const APT_NAME = /^[a-z0-9][a-z0-9+.-]*(?:=[A-Za-z0-9.+~:-]+)?$/;
export function validAptPackage(p: string): boolean {
  return APT_NAME.test(p);
}

export function validPort(p: number): boolean {
  return Number.isInteger(p) && p >= 1 && p <= 65535;
}

export const NETWORK_LABEL = { full: 'Full', none: 'None (offline)', host: 'Host network' } as const;

export const DOCKER_ACCESS_BANNER =
  'Anything in the sandbox, including AI agents, can control your host Docker: start containers that mount your whole disk, read other containers and volumes, and stop or delete them. That is equivalent to full control of this machine.';

export const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Map each host folder to a unique /workspaces/<name>. */
export function workspaceTargets(folders: string[]): string[] {
  const used = new Set<string>();
  return folders.map((f) => {
    const base = sanitizeSegment(basenameAny(f)) || 'workspace';
    let name = base;
    for (let i = 2; used.has(name); i++) name = `${base}-${i}`;
    used.add(name);
    return `/workspaces/${name}`;
  });
}

function basenameAny(p: string): string {
  return (
    p
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .pop() ?? ''
  );
}

function sanitizeSegment(s: string): string {
  return s.replace(/[^A-Za-z0-9._-]/g, '-').replace(/^\.+/, '');
}
