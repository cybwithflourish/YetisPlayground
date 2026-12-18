// SPDX-License-Identifier: GPL-3.0-only

import { DocsArticle, docsMetadata } from '@/components/DocsArticle';
import { docSlugs } from '@/lib/site-docs';

export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return docSlugs().map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return docsMetadata(slug);
}

export default async function DocsSlugPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <DocsArticle slug={slug} />;
}
