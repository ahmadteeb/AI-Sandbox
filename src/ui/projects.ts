import * as os from 'node:os';
import * as vscode from 'vscode';
import { createProject, importProject, listProjects, validateProjectName } from '../sandbox/projects';
import { validateFolder } from '../sandbox/runArgs';
import type { Sandbox } from '../sandbox/types';

const rootOf = (sb: Sandbox): string => {
  const root = sb.config.folders[0];
  if (!root) throw new Error(`Sandbox "${sb.config.name}" has no projects folder. Edit it to choose one.`);
  return root;
};

const refresh = () => vscode.commands.executeCommand('aiSandbox.refresh');

/** Ask for a name and create an empty project folder. Returns the project name. */
export async function newProject(sb: Sandbox): Promise<string | undefined> {
  const root = rootOf(sb);
  const name = await vscode.window.showInputBox({
    title: `New project in ${sb.config.name}`,
    prompt: 'Project name (a new folder inside the projects folder)',
    validateInput: (v) => validateProjectName(v, listProjects(root)),
  });
  if (!name) return undefined;
  await createProject(root, name);
  await refresh();
  return name;
}

/** Copy an existing host folder into the projects folder (the sandbox only sees that folder). */
export async function addProject(sb: Sandbox): Promise<string | undefined> {
  const root = rootOf(sb);
  const picked = await vscode.window.showOpenDialog({
    canSelectFolders: true,
    canSelectFiles: false,
    openLabel: 'Add as project',
  });
  const source = picked?.[0]?.fsPath;
  if (!source) return undefined;
  const bad = validateFolder(source, os.homedir());
  if (bad) throw new Error(bad);
  const copy = 'Copy folder';
  const ok = await vscode.window.showWarningMessage(
    `Copy "${source}" into the sandbox's projects folder?`,
    {
      modal: true,
      detail: `${root}\n\nThe folder is copied, not moved, so the original stays where it is. Changes made in the sandbox do not appear in the original.`,
    },
    copy,
  );
  if (ok !== copy) return undefined;
  const name = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `Copying ${source}…` },
    () => importProject(root, source),
  );
  await refresh();
  return name;
}

/** Quick pick of the sandbox's projects (plus create/add). Returns the chosen or newly created project name. */
export async function pickProject(sb: Sandbox): Promise<string | undefined> {
  const projects = listProjects(rootOf(sb));
  if (!projects.length) return newProject(sb);
  const NEW = '$(add) New project…';
  const ADD = '$(folder-opened) Add existing project…';
  const pick = await vscode.window.showQuickPick(
    [
      ...projects.map((label) => ({ label: `$(folder) ${label}`, name: label })),
      { label: NEW, name: '' },
      { label: ADD, name: '' },
    ],
    { placeHolder: `Open which project in ${sb.config.name}?` },
  );
  if (!pick) return undefined;
  if (pick.label === NEW) return newProject(sb);
  if (pick.label === ADD) return addProject(sb);
  return pick.name;
}
