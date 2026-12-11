// SPDX-License-Identifier: GPL-3.0-only

import { templates } from './templates';
import type { FileMap, Project, ProjectOrigin } from './types';

const STORAGE_KEY = 'yeti-playground-projects';

export function createProject(name: string, templateKey: keyof typeof templates = 'helloWorld'): Project {
  return createProjectFromFiles(name, { ...templates[templateKey].files }, { kind: 'template' });
}

export function createProjectFromFiles(name: string, files: FileMap, origin?: ProjectOrigin): Project {
  return {
    id: crypto.randomUUID(),
    name,
    files,
    lastEdited: Date.now(),
    origin,
  };
}

export function getProject(id: string): Project | null {
  return loadProjects().find((project) => project.id === id) ?? null;
}

export function loadProjects(): Project[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const projects = raw ? (JSON.parse(raw) as Project[]) : [];
    return projects.sort((a, b) => b.lastEdited - a.lastEdited);
  } catch {
    return [];
  }
}

/** Puts `next` into the saved list without dropping the other projects. */
export function mergeProject(stored: Project[], next: Project): Project[] {
  const list = stored.some((item) => item.id === next.id)
    ? stored.map((item) => (item.id === next.id ? next : item))
    : [next, ...stored];
  return list.sort((a, b) => b.lastEdited - a.lastEdited);
}

export function removeProject(stored: Project[], id: string): Project[] {
  return stored.filter((project) => project.id !== id);
}

export function withProjectName(project: Project, name: string): Project | string {
  const trimmed = name.trim();
  if (!trimmed) return 'Give the project a name.';
  if (trimmed.length > 80) return 'Use a name under 80 characters.';
  return { ...project, name: trimmed, lastEdited: Date.now() };
}

export function duplicateProject(project: Project): Project {
  const copy = JSON.parse(JSON.stringify(project)) as Project;
  return {
    ...copy,
    id: crypto.randomUUID(),
    name: `${project.name} copy`.slice(0, 80),
    lastEdited: Date.now(),
  };
}

export function saveProjects(projects: Project[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
}
