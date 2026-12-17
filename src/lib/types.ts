// SPDX-License-Identifier: GPL-3.0-only

import type { EditorNode } from './editor-layout';

export type FileMap = Record<string, string>;

export type NetworkName = 'testnet' | 'mainnet';

/**
 * What a scanned repository is.
 * - move: one or more Move.toml files, no Sui SDK in package.json.
 * - fullstack-sui: Move.toml files plus a Sui SDK frontend or backend.
 * - sui-app: no Move.toml, but package.json uses a Sui SDK.
 * - general: anything else.
 */
export type RepoKind = 'move' | 'fullstack-sui' | 'sui-app' | 'general';

/** How a GitHub import was done. */
export type ImportMode = 'contract' | 'repo';

export interface ProjectOrigin {
  kind: 'template' | 'folder' | 'github';
  git?: string;
  rev?: string;
  subdir?: string;
}

/** The GitHub branch a project pushes to and pulls from. */
export interface GitLink {
  owner: string;
  repo: string;
  branch: string;
  /** Repo folder the project files live in. Empty for whole-repo imports. */
  subdir?: string;
  /** contract: only Move package files are tracked. repo: every text file is tracked. */
  mode: ImportMode;
  /** Commit the base snapshot came from. */
  baseCommit: string;
  /** File contents at baseCommit, keyed by project path. Changes are measured against this. */
  baseFiles: FileMap;
  syncedAt: number;
  private?: boolean;
}

export interface Project {
  id: string;
  name: string;
  files: FileMap;
  /** Empty folders. Folders that contain a file do not need an entry. */
  folders?: string[];
  lastEdited: number;
  /** File open in the focused editor. Restored after a refresh. */
  activeFile?: string;
  /** Split editors. Restored after a refresh. */
  editorLayout?: EditorNode;
  activePane?: string;
  origin?: ProjectOrigin;
  /**
   * Set for whole-repo workspaces. The folder holding the Move package that Build, Test and Deploy use.
   * Empty string is the project root. Undefined on a workspace means it has no Move package.
   */
  movePackageDir?: string;
  /** Set for whole-repo workspaces. Older projects and templates leave it undefined. */
  workspace?: RepoKind;
  git?: GitLink;
}

export interface CompileResult {
  success: boolean;
  diagnostics: string[];
  modules?: string[];
  dependencies?: string[];
  digest?: string;
  error?: string;
}

export interface DeployResult {
  success: boolean;
  packageId?: string;
  digest?: string;
  error?: string;
}
