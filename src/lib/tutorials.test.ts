// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { tutorialById, tutorials } from './tutorials';
import { preferredSourceFile } from './editor-layout';

describe('tutorials', () => {
  it('ships four packages that open on a Move source', () => {
    assert.equal(tutorials.length, 4);
    const ids = new Set(tutorials.map((tutorial) => tutorial.id));
    assert.equal(ids.size, 4);
    for (const tutorial of tutorials) {
      assert.ok(tutorial.steps.length >= 3);
      assert.ok(tutorial.files['Move.toml']?.includes('name ='));
      assert.equal(preferredSourceFile(Object.keys(tutorial.files)).endsWith('.move'), true);
      assert.ok(tutorial.steps.some((step) => step.action === 'build' || step.action === 'deploy' || step.action === 'interact' || step.action === 'test'));
    }
    assert.equal(tutorialById('missing'), null);
    assert.equal(tutorialById('hello-move')?.title, 'Hello Move');
  });
});
