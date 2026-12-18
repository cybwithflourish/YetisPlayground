// SPDX-License-Identifier: GPL-3.0-only

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'strong'; children: Inline[] }
  | { type: 'link'; href: string; children: Inline[] };

export type Block =
  | { type: 'heading'; level: 1 | 2 | 3; id: string; children: Inline[] }
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'list'; ordered: boolean; items: Inline[][] }
  | { type: 'code'; lang: string; text: string }
  | { type: 'quote'; children: Inline[] }
  | { type: 'table'; headers: Inline[][]; rows: Inline[][][] };

export interface MarkdownHeading {
  id: string;
  text: string;
  level: 2 | 3;
}

export interface ParsedMarkdown {
  blocks: Block[];
  headings: MarkdownHeading[];
}

/** Turn a docs link such as `editor.md` or `./README.md#start` into a site path. */
export function rewriteDocsHref(href: string): string {
  const trimmed = href.trim();
  if (/^(https?:|mailto:|#)/i.test(trimmed)) return trimmed;
  const readme = trimmed.match(/^(?:\.\/)?README\.md(#[A-Za-z0-9_-]+)?$/);
  if (readme) return '/docs' + (readme[1] ?? '');
  const page = trimmed.match(/^(?:\.\/)?([a-z0-9-]+)\.md(#[A-Za-z0-9_-]+)?$/);
  if (page) return '/docs/' + page[1] + (page[2] ?? '');
  return trimmed;
}

export function inlineText(nodes: Inline[]): string {
  return nodes.map((node) => {
    if (node.type === 'text' || node.type === 'code') return node.text;
    return inlineText(node.children);
  }).join('');
}

export function headingId(text: string, used: Set<string>): string {
  const base = text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'section';
  let id = base;
  let n = 2;
  while (used.has(id)) {
    id = base + '-' + n;
    n += 1;
  }
  used.add(id);
  return id;
}

function parseInline(input: string): Inline[] {
  const out: Inline[] = [];
  let buf = '';
  let i = 0;
  const flush = () => {
    if (!buf) return;
    out.push({ type: 'text', text: buf });
    buf = '';
  };
  while (i < input.length) {
    if (input[i] === '`') {
      const end = input.indexOf('`', i + 1);
      if (end !== -1) {
        flush();
        out.push({ type: 'code', text: input.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (input.startsWith('**', i)) {
      const end = input.indexOf('**', i + 2);
      if (end !== -1) {
        flush();
        out.push({ type: 'strong', children: parseInline(input.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }
    if (input[i] === '[') {
      const close = input.indexOf(']', i + 1);
      if (close !== -1 && input[close + 1] === '(') {
        const hrefEnd = input.indexOf(')', close + 2);
        if (hrefEnd !== -1) {
          flush();
          const href = rewriteDocsHref(input.slice(close + 2, hrefEnd));
          out.push({ type: 'link', href, children: parseInline(input.slice(i + 1, close)) });
          i = hrefEnd + 1;
          continue;
        }
      }
    }
    buf += input[i];
    i += 1;
  }
  flush();
  return out;
}

function isTableSep(line: string): boolean {
  return /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(line.trim());
}

function splitRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

export function parseMarkdown(source: string): ParsedMarkdown {
  const withoutComments = source.replace(/<!--[\s\S]*?-->/g, '');
  const lines = withoutComments.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  const headings: MarkdownHeading[] = [];
  const used = new Set<string>();
  let i = 0;

  const pushHeading = (level: 1 | 2 | 3, text: string) => {
    const children = parseInline(text);
    const id = headingId(inlineText(children), used);
    blocks.push({ type: 'heading', level, id, children });
    if (level === 2 || level === 3) headings.push({ id, text: inlineText(children), level });
  };

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    if (line.startsWith('```')) {
      const lang = line.slice(3).trim();
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].startsWith('```')) {
        body.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: 'code', lang, text: body.join('\n') });
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      pushHeading(heading[1].length as 1 | 2 | 3, heading[2].trim());
      i += 1;
      continue;
    }
    if (line.trim().startsWith('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const headers = splitRow(line).map((cell) => parseInline(cell));
      i += 2;
      const rows: Inline[][][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(splitRow(lines[i]).map((cell) => parseInline(cell)));
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }
    if (/^>\s?/.test(line)) {
      const parts: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        parts.push(lines[i].replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'quote', children: parseInline(parts.join(' ')) });
      continue;
    }
    if (/^[-*]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
      const ordered = /^\d+\.\s+/.test(line);
      const items: Inline[][] = [];
      while (i < lines.length && (ordered ? /^\d+\.\s+/.test(lines[i]) : /^[-*]\s+/.test(lines[i]))) {
        items.push(parseInline(lines[i].replace(ordered ? /^\d+\.\s+/ : /^[-*]\s+/, '')));
        i += 1;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }
    const para: string[] = [line.trim()];
    i += 1;
    while (
      i < lines.length
      && lines[i].trim()
      && !lines[i].startsWith('#')
      && !lines[i].startsWith('```')
      && !lines[i].trim().startsWith('|')
      && !/^>\s?/.test(lines[i])
      && !/^[-*]\s+/.test(lines[i])
      && !/^\d+\.\s+/.test(lines[i])
    ) {
      para.push(lines[i].trim());
      i += 1;
    }
    blocks.push({ type: 'paragraph', children: parseInline(para.join(' ')) });
  }

  return { blocks, headings };
}

export function firstParagraph(source: string): string {
  const parsed = parseMarkdown(source);
  const paragraph = parsed.blocks.find((block) => block.type === 'paragraph');
  if (!paragraph || paragraph.type !== 'paragraph') return '';
  return inlineText(paragraph.children);
}
