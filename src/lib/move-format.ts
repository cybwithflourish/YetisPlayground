// SPDX-License-Identifier: GPL-3.0-only

/** Indent a Move source by brace depth. Strings and line comments stay intact. */
export function formatMove(source: string): string {
  const lines = source.replace(/\t/g, '    ').replace(/\r\n/g, '\n').split('\n');
  let depth = 0;
  const out: string[] = [];
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      if (out.length > 0 && out[out.length - 1] !== '') out.push('');
      continue;
    }
    const delta = braceDelta(trimmed);
    const closing = startsWithCloser(trimmed);
    const indent = Math.max(0, depth - (closing ? 1 : 0));
    out.push(`${'    '.repeat(indent)}${trimmed}`);
    depth = Math.max(0, depth + delta);
  }
  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  return `${out.join('\n')}\n`;
}

function startsWithCloser(line: string): boolean {
  return line.startsWith('}') || line.startsWith(']') || line.startsWith(')');
}

function braceDelta(line: string): number {
  let delta = 0;
  let quote: '"' | "'" | null = null;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const prev = line[index - 1];
    if (quote) {
      if (char === quote && prev !== '\\') quote = null;
      continue;
    }
    if (char === '/' && line[index + 1] === '/') break;
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === '{' || char === '[' || char === '(') delta += 1;
    if (char === '}' || char === ']' || char === ')') delta -= 1;
  }
  return delta;
}
