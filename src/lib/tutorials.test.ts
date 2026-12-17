// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GUIDE_CATEGORIES, guideFileSets, manifest, tutorialById, tutorials, tutorialsIn } from './tutorials';
import { preferredSourceFile } from './editor-layout';
import { moveOnlyFiles } from './fullstack';
import { prepareBuildFiles } from './compiler';
import { COMPATIBLE_FRAMEWORK_REV } from './framework';
import { planGuideApply } from './guide-apply';

const EM_DASH = /\u2014/;
const REQUIRED = ['hello-move', 'shared-counter', 'objects-ownership', 'dynamic-fields', 'transfer-to-object', 'custom-coin', 'object-display', 'nft-kiosk', 'closed-loop-token', 'capability', 'flash-loan', 'clock-randomness', 'package-upgrades', 'ptb-lab'];

function allText(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(allText);
  if (value && typeof value === 'object') return Object.values(value).flatMap(allText);
  return [];
}

describe('guides catalog', () => {
  it('ships every required guide once, in order of the categories', () => {
    const ids = tutorials.map((tutorial) => tutorial.id);
    assert.equal(new Set(ids).size, ids.length, 'ids are unique');
    for (const id of REQUIRED) assert.ok(ids.includes(id), 'missing ' + id);
    assert.equal(tutorialById('missing'), null);
    assert.equal(tutorialById('hello-move')?.title, 'Hello Move');
  });

  it('uses valid categories, and every category has guides', () => {
    const valid = new Set(GUIDE_CATEGORIES.map((item) => item.id));
    for (const tutorial of tutorials) assert.ok(valid.has(tutorial.category), tutorial.id);
    for (const category of GUIDE_CATEGORIES) assert.ok(tutorialsIn(category.id).length >= 1, category.label);
    assert.equal(tutorialsIn('all').length, tutorials.length);
    assert.equal(GUIDE_CATEGORIES.reduce((sum, item) => sum + tutorialsIn(item.id).length, 0), tutorials.length);
  });
});

describe('every guide', () => {
  for (const tutorial of tutorials) {
    describe(tutorial.id, () => {
      it('has metadata and theory', () => {
        assert.ok(tutorial.title && tutorial.summary.length > 10);
        assert.ok(tutorial.minutes > 0 && tutorial.minutes <= 60);
        assert.ok(['Beginner', 'Intermediate', 'Advanced'].includes(tutorial.level));
        assert.ok(tutorial.concepts.length >= 2);
        assert.ok(tutorial.theory.concept.length >= 2 && tutorial.theory.concept.length <= 4, 'two to four theory paragraphs');
        assert.ok(tutorial.theory.takeaways.length >= 3 && tutorial.theory.takeaways.length <= 5, 'three to five takeaways');
        assert.ok(tutorial.docs.length >= 1);
        for (const link of tutorial.docs) assert.match(link.url, /^https:\/\/docs\.sui\.io\/[a-z0-9/_-]+$/, link.url);
        assert.ok(tutorial.docs.every((link) => link.label.length > 2));
      });

      it('has a valid Move.toml whose name matches its modules', () => {
        const toml = tutorial.files['Move.toml'];
        const name = /name = "([a-z_][a-z0-9_]*)"/.exec(toml)?.[1];
        assert.ok(name, 'package name');
        assert.equal(toml, manifest(name));
        assert.match(toml, new RegExp('\\[addresses\\]\\n' + name + ' = "0x0"'));
        const sources = Object.keys(tutorial.files).filter((path) => path.endsWith('.move'));
        assert.ok(sources.length >= 1);
        for (const path of sources) {
          assert.ok(path.startsWith('sources/'), path);
          assert.match(tutorial.files[path], new RegExp('^module ' + name + '::[a-z_][a-z0-9_]*;', 'm'), path + ' uses the package address');
        }
        assert.equal(preferredSourceFile(Object.keys(tutorial.files)).endsWith('.move'), true);
      });

      it('targets the bundled framework and the modern APIs', async () => {
        const prepared = await prepareBuildFiles(tutorial.files, { network: 'testnet' });
        assert.match(prepared.files['Move.toml'], new RegExp('rev = "' + COMPATIBLE_FRAMEWORK_REV.testnet + '"'));
        for (const text of Object.values(moveOnlyFiles(tutorial.files))) {
          assert.ok(!text.includes('coin::create_currency'), 'uses coin_registry, not the deprecated create_currency');
          assert.ok(!/\bexists_\(/.test(text), 'uses exists, not the deprecated exists_');
          assert.ok(!text.includes('#[allow(deprecated_usage)]'));
        }
      });

      it('has practical steps: tasks, a hint, a solution and a check', () => {
        assert.ok(tutorial.steps.length >= 3);
        for (const step of tutorial.steps) {
          assert.ok(step.title && step.body, 'title and body');
          if (step.file) assert.ok(tutorial.files[step.file] !== undefined, step.file + ' exists');
          if (step.files && step.snippet && step.file) assert.equal(step.files[step.file], step.snippet, 'snippet matches its checkpoint');
          for (const path of Object.keys({ ...step.files, ...step.solution })) assert.ok(tutorial.files[path] !== undefined, path + ' is a guide file');
        }
        const practice = tutorial.steps.filter((step) => step.verify);
        assert.ok(practice.length >= 1, 'at least one Check my work step');
        for (const step of practice) {
          assert.ok(step.tasks && step.tasks.length >= 1, 'tasks');
          assert.ok(step.hint, 'hint');
          assert.ok(step.solution, 'solution');
          for (const [path, text] of Object.entries(step.solution ?? {})) assert.notEqual(text, tutorial.files[path], 'solution changes ' + path);
        }
        assert.ok(tutorial.steps.some((step) => step.action === 'deploy' || step.action === 'test'));
      });

      it('has no em dashes in its copy', () => {
        for (const text of allText({ ...tutorial, files: {} })) assert.ok(!EM_DASH.test(text), text.slice(0, 60));
      });
    });
  }

  it('PTB guide ships a TS test that builds one transaction', () => {
    const ptb = tutorialById('ptb-lab')!;
    const test = ptb.files['tests/tips.test.ts'];
    assert.ok(test.includes("from '@mysten/sui/transactions'") && test.includes('tx.splitCoins(tx.gas') && test.includes('tx.transferObjects('));
    assert.ok(!('tests/tips.test.ts' in moveOnlyFiles(ptb.files)));
  });

  it('lists start files plus one layered set per solution for the Move checker', () => {
    const sets = guideFileSets();
    const solutions = tutorials.flatMap((tutorial) => tutorial.steps.filter((step) => step.solution));
    assert.equal(sets.length, tutorials.length + solutions.length);
    for (const set of sets) assert.ok(set.files['Move.toml'], set.id + ' ' + set.label);
  });
});

describe('Apply checkpoint', () => {
  const start = { 'Move.toml': 'toml', 'sources/a.move': 'module a::a;' };

  it('writes changed files and opens the step file', () => {
    const plan = planGuideApply({ ...start, 'sources/a.move': '// broken' }, { 'sources/a.move': 'module a::a;' }, 'sources/a.move');
    assert.deepEqual(plan.changed, ['sources/a.move']);
    assert.equal(plan.files['sources/a.move'], 'module a::a;');
    assert.equal(plan.files['Move.toml'], 'toml');
    assert.equal(plan.open, 'sources/a.move');
    assert.equal(plan.message, 'Applied checkpoint: updated sources/a.move.');
  });

  it('confirms when the project already matches, instead of doing nothing silently', () => {
    const plan = planGuideApply(start, { 'sources/a.move': 'module a::a;' }, 'sources/a.move');
    assert.deepEqual(plan.changed, []);
    assert.equal(plan.files, start, 'no new object, so nothing is re-saved');
    assert.equal(plan.message, 'Already up to date: sources/a.move matches this checkpoint.');
  });

  it('adds new files, picks a Move file to open and labels solutions', () => {
    const plan = planGuideApply(start, { 'tests/x.test.ts': 'x', 'sources/b.move': 'module a::b;' }, undefined, 'solution');
    assert.deepEqual(plan.changed.sort(), ['sources/b.move', 'tests/x.test.ts']);
    assert.equal(plan.open, 'sources/b.move');
    assert.match(plan.message, /^Applied solution: /);
    assert.equal(planGuideApply(start, {}).message, 'This step has no files to apply.');
  });

  it('every guide checkpoint and solution produces a visible result', () => {
    for (const tutorial of tutorials) {
      for (const step of tutorial.steps) {
        for (const files of [step.files, step.solution]) {
          if (!files) continue;
          const plan = planGuideApply(tutorial.files, files, step.file);
          assert.ok(plan.open && files[plan.open] !== undefined, tutorial.id + ': opens a file it wrote');
          assert.ok(plan.message.length > 0);
        }
      }
    }
  });
});
