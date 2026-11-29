// A sandbox mounts one host "projects folder"; every direct subfolder is a project. No `vscode` import.
import { cp, mkdir, readdir } from 'node:fs/promises';
import { readdirSync } from 'node:fs';
import * as path from 'node:path';

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export function validateProjectName(name: string, existing: string[]): string | undefined {
  if (!NAME.test(name))
    return 'Use letters, digits, dots, dashes and underscores (max 64, starting with a letter or digit).';
  if (existing.some((e) => e.toLowerCase() === name.toLowerCase()))
    return `A project named "${name}" already exists.`;
  return undefined;
}

/** Sync so the tree view can call it; hidden folders are not projects. */
export function listProjects(root: string): string[] {
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return []; // folder missing or unreadable: show no projects instead of failing the whole view
  }
}

export async function createProject(root: string, name: string): Promise<string> {
  const err = validateProjectName(name, listProjects(root));
  if (err) throw new Error(err);
  const dir = path.join(root, name);
  await mkdir(dir);
  return dir;
}

/** A unique, valid project name derived from a host folder name. */
export function projectNameFor(source: string, existing: string[]): string {
  const base =
    path
      .basename(source)
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^[^A-Za-z0-9]+/, '')
      .slice(0, 60) || 'project';
  let name = base;
  for (let i = 2; validateProjectName(name, existing); i++) name = `${base}-${i}`;
  return name;
}

/** Copy (never move) a host folder into the projects folder. Returns the new project name. */
export async function importProject(root: string, source: string): Promise<string> {
  const rel = path.relative(root, source);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel))
    throw new Error('That folder is already inside the projects folder.');
  if (path.relative(source, root) === '' || !path.relative(source, root).startsWith('..'))
    throw new Error('The projects folder is inside the folder you picked.');
  const name = projectNameFor(source, await readdir(root).catch(() => []));
  await cp(source, path.join(root, name), { recursive: true, errorOnExist: true, force: false });
  return name;
}
