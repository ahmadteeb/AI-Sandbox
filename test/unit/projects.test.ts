import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createProject,
  importProject,
  listProjects,
  projectNameFor,
  validateProjectName,
} from '../../src/sandbox/projects';

const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'ai-sandbox-proj-'));

describe('projects', () => {
  it('validates names', () => {
    expect(validateProjectName('my-app_1.0', [])).toBeUndefined();
    for (const bad of ['', '-x', '.hidden', 'a/b', 'a b', '..', 'x'.repeat(65)])
      expect(validateProjectName(bad, [])).toBeTruthy();
    expect(validateProjectName('App', ['app'])).toMatch(/already exists/);
  });

  it('lists only visible folders', async () => {
    const root = tmp();
    mkdirSync(path.join(root, 'b'));
    mkdirSync(path.join(root, 'a'));
    mkdirSync(path.join(root, '.git'));
    writeFileSync(path.join(root, 'file.txt'), 'x');
    expect(listProjects(root)).toEqual(['a', 'b']);
    expect(listProjects(path.join(root, 'missing'))).toEqual([]);
  });

  it('creates a project and refuses duplicates', async () => {
    const root = tmp();
    expect(existsSync(await createProject(root, 'demo'))).toBe(true);
    await expect(createProject(root, 'demo')).rejects.toThrow(/already exists/);
    await expect(createProject(root, '../evil')).rejects.toThrow();
  });

  it('imports by copying, with a unique sanitized name', async () => {
    const root = tmp();
    const src = path.join(tmp(), 'My App!');
    mkdirSync(path.join(src, 'sub'), { recursive: true });
    writeFileSync(path.join(src, 'sub', 'f.txt'), 'hello');
    const name = await importProject(root, src);
    expect(name).toBe('My-App-');
    expect(readFileSync(path.join(root, name, 'sub', 'f.txt'), 'utf8')).toBe('hello');
    expect(existsSync(path.join(src, 'sub', 'f.txt'))).toBe(true); // source untouched
    expect(await importProject(root, src)).toBe('My-App--2');
    expect(projectNameFor('/x/---', [])).toBe('project');
  });

  it('refuses folders already inside, or containing, the projects folder', async () => {
    const root = tmp();
    mkdirSync(path.join(root, 'inner'));
    await expect(importProject(root, path.join(root, 'inner'))).rejects.toThrow(/already inside/);
    await expect(importProject(path.join(root, 'inner'), root)).rejects.toThrow(/inside the folder/);
  });
});
