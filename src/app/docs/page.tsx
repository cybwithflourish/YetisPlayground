// SPDX-License-Identifier: GPL-3.0-only

import { DocsArticle, docsMetadata } from '@/components/DocsArticle';

export const dynamic = 'force-static';

export function generateMetadata() {
  return docsMetadata('');
}

export default function DocsIndexPage() {
  return <DocsArticle slug="" />;
}
