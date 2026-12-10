import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  GUIDELINE_SKILL_PATH,
  LANGUAGE_GUIDES,
  languageGuideFor,
} from './catalog.ts';
import { executeGuidelines } from './execute.ts';

test('returns the complete packaged documents for every supported extension', () => {
  for (const guide of LANGUAGE_GUIDES) {
    for (const extension of guide.extensions) {
      const loaded = executeGuidelines(
        `@C:\\src\\NEW${extension.toUpperCase()}`,
      );
      assert.deepEqual(loaded.details.paths, [
        GUIDELINE_SKILL_PATH,
        guide.path,
      ]);
      assert.deepEqual(
        loaded.content,
        [GUIDELINE_SKILL_PATH, guide.path].map((path) => ({
          type: 'text',
          text: readFileSync(path, 'utf8'),
        })),
      );
    }
  }
});

test('unsupported files load only the complete general skill without reading the target', () => {
  for (const path of [
    'README.md',
    'file.json',
    'Makefile',
    'unknown.vue',
    'file.ts.bak',
  ]) {
    const loaded = executeGuidelines(`/does-not-exist/${path}`);
    assert.deepEqual(loaded.details.paths, [GUIDELINE_SKILL_PATH]);
    assert.deepEqual(loaded.content, [
      { type: 'text', text: readFileSync(GUIDELINE_SKILL_PATH, 'utf8') },
    ]);
  }
});

test('a failure loading either document throws instead of returning a partial load', () => {
  for (const failedPath of [
    GUIDELINE_SKILL_PATH,
    LANGUAGE_GUIDES.find((guide) => guide.fileName === 'typescript.md')?.path,
  ]) {
    assert.throws(
      () =>
        executeGuidelines('example.ts', { readDocument: (path) => {
          if (path === failedPath) {
            throw new Error(`Cannot load ${path}`);
          }
          return readFileSync(path, 'utf8');
        } }),
      /Cannot load/,
    );
  }
});

test('empty packaged documents fail explicitly', () => {
  assert.throws(
    () => executeGuidelines('README.md', { readDocument: () => '  \n' }),
    /Empty guidelines document/,
  );
});

test('loads multiple unique language guides in one call and supports force reload', () => {
  const tsGuide = languageGuideFor('a.mts');
  const pyGuide = languageGuideFor('b.pyi');
  assert.ok(tsGuide);
  assert.ok(pyGuide);

  const combined = executeGuidelines(['a.mts', 'b.ts', 'c.pyi']);
  assert.deepEqual(combined.details.paths, [
    GUIDELINE_SKILL_PATH,
    tsGuide,
    pyGuide,
  ]);
  assert.equal(combined.content.length, 3);

  const forced = executeGuidelines('a.mts', {
    loadedPaths: new Set([GUIDELINE_SKILL_PATH, tsGuide]),
    force: true,
  });
  assert.deepEqual(forced.details.paths, [GUIDELINE_SKILL_PATH, tsGuide]);
});

test('appends project-local .pi/sideroom guides only when project is trusted', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'sideroom-local-guides-'));
  try {
    mkdirSync(join(cwd, '.pi/sideroom/languages'), { recursive: true });
    writeFileSync(
      join(cwd, '.pi/sideroom/guidelines.md'),
      'Always validate tenant ids.',
    );
    writeFileSync(
      join(cwd, '.pi/sideroom/languages/typescript.md'),
      'Use branded ids for money.',
    );

    const untrusted = executeGuidelines('src/app.ts', {
      cwd,
      trustedProject: false,
    });
    assert.equal(untrusted.content.length, 2);

    const trusted = executeGuidelines('src/app.ts', {
      cwd,
      trustedProject: true,
    });
    assert.equal(trusted.content.length, 4);
    assert.match(trusted.content[2]?.text ?? '', /Always validate tenant ids\./);
    assert.match(trusted.content[3]?.text ?? '', /Use branded ids for money\./);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
