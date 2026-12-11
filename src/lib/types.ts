// SPDX-License-Identifier: GPL-3.0-only

import type { EditorNode } from './editor-layout';

export type FileMap = Record<string, string>;

export type NetworkName = 'testnet' | 'mainnet';

export interface ProjectOrigin {
  kind: 'template' | 'folder' | 'github';
  git?: string;
  rev?: string;
  subdir?: string;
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
