import assert from 'node:assert/strict';
import test from 'node:test';
import { GUIDELINES_SESSION_TTL } from '../shared/config.ts';
import { languageGuideFor } from './catalog.ts';
import {
  advanceGuidelineTurn,
  createGuidelineReadState,
  mutationBlockReason,
} from './guard.ts';

test('names the missing guide and the two ways to load it', () => {
  const reason =
    mutationBlockReason(createGuidelineReadState(), 'src/a.ts') ?? '';

  assert.match(
    reason,
    /^Blocked src\/a\.ts: the required guide is not loaded yet\./,
  );
  assert.match(reason, /sideroom_guidelines \(path "src\/a\.ts"\)/);
  assert.match(reason, /SKILL\.md and /);
  assert.match(reason, /typescript\.md/);
  assert.match(reason, /Then save again\./);
});

test('drops a loaded document from the reason and clears once everything is read', () => {
  const state = createGuidelineReadState();
  state.skillRead = true;
  const languageGuide = languageGuideFor('src/a.ts');
  assert.ok(languageGuide);

  const languageOnly = mutationBlockReason(state, 'src/a.ts') ?? '';
  assert.doesNotMatch(languageOnly, /SKILL\.md/);
  assert.equal(languageOnly.includes(languageGuide), true);

  state.languageGuidesRead.add(languageGuide);
  assert.equal(mutationBlockReason(state, 'src/a.ts'), undefined);
});

test('explains the disabled tools instead of asking for a call that cannot run', () => {
  const reason =
    mutationBlockReason(createGuidelineReadState(), 'src/a.ts', false) ?? '';

  assert.match(
    reason,
    /the read tool is inactive and sideroom_guidelines is inactive/,
  );
  assert.match(reason, /then load /);
  assert.match(reason, /and save again\./);
});

test('does not gate a file without a language guide', () => {
  const state = createGuidelineReadState();

  assert.equal(mutationBlockReason(state, 'README.md'), undefined);
  assert.equal(mutationBlockReason(state, 'config.json'), undefined);
  assert.equal(mutationBlockReason(state, 'notes.txt', false), undefined);
  assert.notEqual(mutationBlockReason(state, 'src/a.ts'), undefined);
});

test('keeps loaded guides until compaction when the ttl is zero', () => {
  const state = createGuidelineReadState();
  const guidePath = languageGuideFor('src/a.ts');
  assert.ok(guidePath);
  state.skillRead = true;
  state.languageGuidesRead.add(guidePath);

  advanceGuidelineTurn(state, GUIDELINES_SESSION_TTL);
  advanceGuidelineTurn(state, GUIDELINES_SESSION_TTL);

  assert.equal(state.turn, 2);
  assert.equal(state.skillRead, true);
  assert.equal(state.languageGuidesRead.has(guidePath), true);
  assert.equal(mutationBlockReason(state, 'src/a.ts'), undefined);
});

test('expires loaded guides after their turn budget', () => {
  const state = createGuidelineReadState();
  const guidePath = languageGuideFor('src/a.ts');
  assert.ok(guidePath);
  state.skillRead = true;
  state.languageGuidesRead.add(guidePath);
  state.languageGuidesReadAt.set(guidePath, 0);

  advanceGuidelineTurn(state, 2);
  assert.equal(state.languageGuidesRead.has(guidePath), true);

  advanceGuidelineTurn(state, 2);
  assert.equal(state.skillRead, false);
  assert.equal(state.languageGuidesRead.has(guidePath), false);
});

test('drops pending receipts on every turn', () => {
  const state = createGuidelineReadState();
  state.pendingLoads.set('call-1', { content: [], details: { paths: [] } });
  state.pendingReads.set('call-2', {
    path: 'src/a.ts',
    cwd: '/tmp',
    partial: false,
  });

  advanceGuidelineTurn(state, GUIDELINES_SESSION_TTL);

  assert.equal(state.pendingLoads.size, 0);
  assert.equal(state.pendingReads.size, 0);
});
