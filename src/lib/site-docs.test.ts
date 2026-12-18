// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parseMarkdown, rewriteDocsHref } from './markdown';
import { allDocFiles, docsDirectory, readDoc } from './site-docs';

test('docs links rewrite to site routes', () => {
  assert.equal(rewriteDocsHref('getting-started.md'), '/docs/getting-started');
  assert.equal(rewriteDocsHref('./README.md'), '/docs');
  assert.equal(rewriteDocsHref('mobile.md#use-a-pc-browser-instead'), '/docs/mobile#use-a-pc-browser-instead');
  assert.equal(rewriteDocsHref('https://yp.cybwithflourish.tech'), 'https://yp.cybwithflourish.tech');
});

test('every docs page loads and has no long dash', () => {
  const files = fs.readdirSync(docsDirectory()).filter((name) => name.endsWith('.md'));
  assert.deepEqual(files.sort(), allDocFiles().map((page) => page.file).sort());
  for (const page of allDocFiles()) {
    const doc = readDoc(page.slug);
    assert.ok(doc, page.file);
    assert.doesNotMatch(doc.markdown, /\u2014|\u2013/);
    const parsed = parseMarkdown(doc.markdown);
    assert.ok(parsed.blocks.some((block) => block.type === 'heading' && block.level === 1));
  }
  const readme = fs.readFileSync(path.join(process.cwd(), 'README.md'), 'utf8');
  assert.doesNotMatch(readme, /\u2014|\u2013/);
  assert.match(readme, /docs\/README\.md/);
  assert.match(readme, /https:\/\/yp\.cybwithflourish\.tech\/docs/);
});

test('mobile page states phone and PC', () => {
  const doc = readDoc('mobile');
  assert.ok(doc);
  assert.match(doc.markdown, /Where a phone is usable/);
  assert.match(doc.markdown, /Use a PC browser instead/);
  assert.match(doc.markdown, /768px/);
});
