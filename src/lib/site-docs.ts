// SPDX-License-Identifier: GPL-3.0-only

import fs from 'node:fs';
import path from 'node:path';

/**
 * Documentation source of truth is the repository root `docs/` folder.
 * These pages are read from disk when Next builds the `/docs` routes, so a
 * deploy serves the same files GitHub shows in that folder.
 */

export interface DocNavItem {
  slug: string;
  label: string;
  href: string;
}

export interface DocGroup {
  title: string;
  items: DocNavItem[];
}

interface DocFile {
  slug: string;
  file: string;
  label: string;
}

const NAV: { title: string; pages: DocFile[] }[] = [
  {
    title: 'Start',
    pages: [
      { slug: '', file: 'README.md', label: 'Overview' },
      { slug: 'getting-started', file: 'getting-started.md', label: 'Getting started' },
    ],
  },
  {
    title: 'Write and run',
    pages: [
      { slug: 'editor', file: 'editor.md', label: 'Editor' },
      { slug: 'build-and-test', file: 'build-and-test.md', label: 'Build and test' },
    ],
  },
  {
    title: 'Ship',
    pages: [
      { slug: 'deploy', file: 'deploy.md', label: 'Deploy' },
      { slug: 'get-sui', file: 'get-sui.md', label: 'Get SUI' },
      { slug: 'interact', file: 'interact.md', label: 'Interact' },
      { slug: 'share', file: 'share.md', label: 'Share' },
    ],
  },
  {
    title: 'Projects',
    pages: [
      { slug: 'projects', file: 'projects.md', label: 'Starters' },
      { slug: 'import', file: 'import.md', label: 'Import' },
      { slug: 'git', file: 'git.md', label: 'Git' },
    ],
  },
  {
    title: 'Full-stack',
    pages: [
      { slug: 'run-in-node', file: 'run-in-node.md', label: 'Run in Node' },
    ],
  },
  {
    title: 'Learn',
    pages: [
      { slug: 'guides', file: 'guides.md', label: 'Guides' },
      { slug: 'mobile', file: 'mobile.md', label: 'Mobile' },
    ],
  },
];

export function docsDirectory(): string {
  return path.join(process.cwd(), 'docs');
}

export function allDocFiles(): DocFile[] {
  return NAV.flatMap((group) => group.pages);
}

export function docGroups(): DocGroup[] {
  return NAV.map((group) => ({
    title: group.title,
    items: group.pages.map((page) => ({
      slug: page.slug,
      label: page.label,
      href: page.slug ? '/docs/' + page.slug : '/docs',
    })),
  }));
}

export function docSlugs(): string[] {
  return allDocFiles().map((page) => page.slug).filter((slug) => slug.length > 0);
}

export interface LoadedDoc {
  slug: string;
  label: string;
  href: string;
  markdown: string;
  title: string;
}

export function readDoc(slug: string): LoadedDoc | null {
  const page = allDocFiles().find((item) => item.slug === slug);
  if (!page) return null;
  const full = path.join(docsDirectory(), page.file);
  if (!fs.existsSync(full)) return null;
  const markdown = fs.readFileSync(full, 'utf8');
  const title = markdown.replace(/<!--[\s\S]*?-->/g, '').match(/^#\s+(.+)$/m)?.[1]?.trim() ?? page.label;
  return {
    slug,
    label: page.label,
    href: page.slug ? '/docs/' + page.slug : '/docs',
    markdown,
    title,
  };
}
