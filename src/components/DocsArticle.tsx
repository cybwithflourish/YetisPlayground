// SPDX-License-Identifier: GPL-3.0-only

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import DocsFrame from '@/components/DocsFrame';
import MarkdownView, { paragraphText } from '@/components/MarkdownView';
import { parseMarkdown } from '@/lib/markdown';
import { docGroups, readDoc } from '@/lib/site-docs';

export function docsMetadata(slug: string): Metadata {
  const doc = readDoc(slug);
  if (!doc) return { title: "Docs · Yeti's Playground" };
  const description = paragraphText(parseMarkdown(doc.markdown).blocks).slice(0, 180);
  const title = slug ? doc.title + " · Yeti's Playground" : "Docs · Yeti's Playground";
  return { title, description };
}

export function DocsArticle({ slug }: { slug: string }) {
  const doc = readDoc(slug);
  if (!doc) notFound();
  const parsed = parseMarkdown(doc.markdown);
  return (
    <DocsFrame groups={docGroups()} current={slug} headings={parsed.headings}>
      <MarkdownView blocks={parsed.blocks} />
    </DocsFrame>
  );
}
