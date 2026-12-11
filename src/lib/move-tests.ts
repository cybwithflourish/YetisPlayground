// SPDX-License-Identifier: GPL-3.0-only

import type { FileMap } from './types';

export interface MoveTest {
  file: string;
  module: string;
  name: string;
  line: number;
}

const LOCAL_COMMAND = 'sui move test';

export function localTestCommand(): string {
  return LOCAL_COMMAND;
}

/** Lists `#[test]` functions. This does not run them. */
export function findMoveTests(files: FileMap): MoveTest[] {
  const found: MoveTest[] = [];
  for (const [file, source] of Object.entries(files)) {
    if (!file.endsWith('.move')) continue;
    found.push(...testsInFile(file, source));
  }
  found.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  return found;
}

function testsInFile(file: string, source: string): MoveTest[] {
  const lines = source.split(/\r?\n/);
  const tests: MoveTest[] = [];
  let modulePath = moduleName(source);
  let pending = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = stripLineComment(lines[index]);
    const opened = line.match(/\bmodule\s+([A-Za-z_][\w]*::[A-Za-z_][\w]*)/);
    if (opened) modulePath = opened[1];
    if (/#\s*\[\s*test\b/.test(line)) pending = true;
    if (!pending) continue;
    const fun = line.match(/\bfun\s+([A-Za-z_][\w]*)/);
    if (!fun) continue;
    tests.push({ file, module: modulePath, name: fun[1], line: index + 1 });
    pending = false;
  }
  return tests;
}

function moduleName(source: string): string {
  const match = source.match(/\bmodule\s+([A-Za-z_][\w]*::[A-Za-z_][\w]*)/);
  return match?.[1] ?? '';
}

function stripLineComment(line: string): string {
  let quote = false;
  for (let index = 0; index < line.length - 1; index += 1) {
    const char = line[index];
    if (char === '"' && line[index - 1] !== '\\') quote = !quote;
    if (!quote && char === '/' && line[index + 1] === '/') return line.slice(0, index);
  }
  return line;
}
