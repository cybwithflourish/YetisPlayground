// SPDX-License-Identifier: GPL-3.0-only

import type { MoveDiagnostic } from './move-diagnostics';
import type { FileMap, Project } from './types';

/** True for whole-repo workspaces (imported repo or folder that is more than a Move package). */
export function isWorkspace(project: Pick<Project, 'workspace'>): boolean {
  return project.workspace !== undefined;
}

/** True when Build, Test and Deploy have a Move package to work on. */
export function hasMovePackage(project: Pick<Project, 'files' | 'workspace' | 'movePackageDir'>): boolean {
  if (!isWorkspace(project)) return true;
  if (project.movePackageDir === undefined) return false;
  const toml = project.movePackageDir ? project.movePackageDir + '/Move.toml' : 'Move.toml';
  return project.files[toml] !== undefined;
}

/**
 * The files the Move compiler, test runner and deploy see. A workspace hands over only its Move package folder,
 * re-rooted so Move.toml sits at the top. Other projects pass every file, as before.
 */
export function moveBuildFiles(project: Pick<Project, 'files' | 'workspace' | 'movePackageDir'>): FileMap {
  if (!isWorkspace(project)) return project.files;
  const dir = project.movePackageDir;
  if (dir === undefined) return {};
  if (!dir) return project.files;
  const prefix = dir + '/';
  const out: FileMap = {};
  for (const [path, contents] of Object.entries(project.files)) {
    if (path.startsWith(prefix)) out[path.slice(prefix.length)] = contents;
  }
  return out;
}

/** Maps a path from the Move package back to the project tree. */
export function projectPathFromPackage(project: Pick<Project, 'workspace' | 'movePackageDir'>, path: string): string {
  if (!isWorkspace(project) || !project.movePackageDir) return path;
  return project.movePackageDir + '/' + path.replace(/^\.?\//, '');
}

export function mapDiagnosticsToProject(project: Pick<Project, 'workspace' | 'movePackageDir'>, diagnostics: MoveDiagnostic[]): MoveDiagnostic[] {
  if (!isWorkspace(project) || !project.movePackageDir) return diagnostics;
  return diagnostics.map((item) => (item.file ? { ...item, file: projectPathFromPackage(project, item.file) } : item));
}
