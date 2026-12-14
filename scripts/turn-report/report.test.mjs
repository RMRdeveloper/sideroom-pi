import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatTurnReport, sumTurnSessions } from './report.mjs';

test('prints the overhead rows of one session', () => {
  const report = formatTurnReport([session('a.jsonl')]);

  assert.match(report, /^sessions: 1 {3}prompts: 4 {3}assistant calls: 12 {3}calls per prompt: 3\.0/m);
  assert.match(report, /guide gate blocks\s+2/);
  assert.match(report, /review continuations\s+4/);
  assert.match(report, / {2}with edits\s+1/);
  assert.match(report, / {2}shell only\s+1/);
  assert.match(report, / {2}no-op\s+2/);
  assert.match(report, / {2}joined with && or ;\s+1/);
  assert.match(report, / {2}with pipe or redirection\s+2/);
  assert.match(report, /rule blocks by rule:\n {2}clear-names\s+5/);
  assert.match(report, /a\.jsonl\s+4\s+12\s+3\.0\s+4\s+2/);
});

test('adds sessions together and names an empty rule table', () => {
  const totals = sumTurnSessions([session('a.jsonl'), session('b.jsonl')]);
  assert.equal(totals.userTurns, 8);
  assert.equal(totals.editReviews, 2);
  assert.equal(totals.shellOnlyReviews, 2);
  assert.equal(totals.pipedChecks, 4);
  assert.equal(totals.ruleBlocksByRule.get('clear-names'), 10);

  const empty = formatTurnReport([]);
  assert.match(empty, /^sessions: 0 {3}prompts: 0 {3}assistant calls: 0 {3}calls per prompt: 0\.0/m);
  assert.match(empty, /rule blocks by rule: none/);
  assert.doesNotMatch(empty, /skipped torn lines/);
});

test('reports torn lines only when some were skipped', () => {
  const report = formatTurnReport([{ ...session('a.jsonl'), skippedLines: 2 }]);
  assert.match(report, /skipped torn lines: 2/);
});

function session(path) {
  return {
    path,
    userTurns: 4,
    assistantCalls: 12,
    guidelineLoads: 6,
    guidelineBlocks: 2,
    personaCalls: 0,
    personaSteers: 1,
    ruleBlocks: 5,
    ruleNotes: 1,
    ruleBlocksByRule: new Map([['clear-names', 5]]),
    reviews: 4,
    editReviews: 1,
    shellOnlyReviews: 1,
    noopReviews: 2,
    otherReviews: 0,
    checkCommands: 4,
    singleChecks: 1,
    compoundChecks: 1,
    subpackageChecks: 0,
    pipedChecks: 2,
    narrowedChecks: 1,
    skippedLines: 0,
  };
}
