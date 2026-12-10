// SPDX-License-Identifier: GPL-3.0-only

export interface MoveDiagnostic {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  file?: string;
  line?: number;
  column?: number;
}

const HEADER = /^(error|warning)\[([^\]]+)\]:\s*(.*)$/;
const LOCATION = /[┌╭]\s*─\s+([^\s:]+):(\d+)(?::(\d+))?/;

export function diagnosticLocation(line: string): { file: string; line: number; column: number } | null {
  const match = line.match(LOCATION);
  if (!match) return null;
  return { file: match[1], line: Number(match[2]), column: match[3] ? Number(match[3]) : 1 };
}

export function parseMoveDiagnostics(text: string): MoveDiagnostic[] {
  const diagnostics: MoveDiagnostic[] = [];
  let current: MoveDiagnostic | null = null;
  for (const line of text.split('\n')) {
    const header = line.match(HEADER);
    if (header) {
      current = { severity: header[1] === 'warning' ? 'warning' : 'error', code: header[2], message: header[3].trim() };
      diagnostics.push(current);
      continue;
    }
    if (!current || current.file) continue;
    const location = diagnosticLocation(line);
    if (!location) continue;
    current.file = location.file;
    current.line = location.line;
    current.column = location.column;
  }
  return diagnostics;
}
