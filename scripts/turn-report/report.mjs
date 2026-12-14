import { basename } from 'node:path';
import { turnsPerPrompt } from './parse.mjs';

const NUMBER_FORMAT = new Intl.NumberFormat('en-US');
const COUNTED_KEYS = [
  'userTurns',
  'assistantCalls',
  'guidelineLoads',
  'guidelineBlocks',
  'personaCalls',
  'personaSteers',
  'ruleBlocks',
  'ruleNotes',
  'reviews',
  'editReviews',
  'shellOnlyReviews',
  'noopReviews',
  'otherReviews',
  'checkCommands',
  'singleChecks',
  'compoundChecks',
  'subpackageChecks',
  'pipedChecks',
  'narrowedChecks',
  'skippedLines',
];

export function sumTurnSessions(sessions) {
  const totals = {};
  for (const key of COUNTED_KEYS) {
    totals[key] = 0;
    for (const session of sessions) {
      totals[key] += session[key] ?? 0;
    }
  }
  totals.ruleBlocksByRule = mergeRuleBlocks(sessions);
  return totals;
}

export function formatTurnReport(sessions) {
  const total = sumTurnSessions(sessions);
  return [
    formatTotals(sessions.length, total),
    '',
    ...formatCounts([
      ['guide loads', total.guidelineLoads],
      ['guide gate blocks', total.guidelineBlocks],
      ['persona tool calls', total.personaCalls],
      ['persona steers', total.personaSteers],
      ['rule blocks', total.ruleBlocks],
      ['rule notes on results', total.ruleNotes],
      ['review continuations', total.reviews],
      ['  with edits', total.editReviews],
      ['  shell only', total.shellOnlyReviews],
      ['  no-op', total.noopReviews],
      ['  other tools only', total.otherReviews],
      ['check commands', total.checkCommands],
      ['  single check, no extras', total.singleChecks],
      ['  joined with && or ;', total.compoundChecks],
      ['  cd into a subpackage', total.subpackageChecks],
      ['  with pipe or redirection', total.pipedChecks],
      ['  narrowed to some files', total.narrowedChecks],
    ]),
    '',
    ...formatRuleBlocks(total.ruleBlocksByRule),
    '',
    ...formatSessionTable(sessions),
  ].join('\n');
}

function formatTotals(sessionCount, total) {
  const parts = [
    `sessions: ${formatNumber(sessionCount)}`,
    `prompts: ${formatNumber(total.userTurns)}`,
    `assistant calls: ${formatNumber(total.assistantCalls)}`,
    `calls per prompt: ${formatDecimal(turnsPerPrompt(total.userTurns, total.assistantCalls))}`,
  ];
  if (total.skippedLines > 0) {
    parts.push(`skipped torn lines: ${formatNumber(total.skippedLines)}`);
  }
  return parts.join('   ');
}

function formatCounts(rows) {
  const cells = rows.map(([label, value]) => [label, formatNumber(value)]);
  return formatGrid(cells);
}

function formatRuleBlocks(byRule) {
  if (byRule.size === 0) {
    return ['rule blocks by rule: none'];
  }
  const rows = [...byRule.entries()]
    .sort((left, right) => right[1] - left[1] || compareText(left[0], right[0]))
    .map(([rule, count]) => [`  ${rule}`, formatNumber(count)]);
  return ['rule blocks by rule:', ...formatGrid(rows)];
}

function formatSessionTable(sessions) {
  const header = ['path', 'prompts', 'calls', 'calls/prompt', 'reviews', 'no-op'];
  const rows = sessions.map((session) => [
    basename(session.path),
    formatNumber(session.userTurns),
    formatNumber(session.assistantCalls),
    formatDecimal(turnsPerPrompt(session.userTurns, session.assistantCalls)),
    formatNumber(session.reviews),
    formatNumber(session.noopReviews),
  ]);
  return formatGrid([header, ...rows]);
}

function formatGrid(rows) {
  const widths = [];
  for (const row of rows) {
    row.forEach((cell, index) => {
      widths[index] = Math.max(widths[index] ?? 0, cell.length);
    });
  }
  return rows.map((row) =>
    row
      .map((cell, index) =>
        index === 0
          ? cell.padEnd(widths[index])
          : cell.padStart(widths[index]),
      )
      .join('  ')
      .trimEnd(),
  );
}

function mergeRuleBlocks(sessions) {
  const merged = new Map();
  for (const session of sessions) {
    for (const [rule, count] of session.ruleBlocksByRule ?? []) {
      merged.set(rule, (merged.get(rule) ?? 0) + count);
    }
  }
  return merged;
}

function formatNumber(value) {
  return NUMBER_FORMAT.format(value);
}

function formatDecimal(value) {
  return value.toFixed(1);
}

function compareText(left, right) {
  if (left < right) {
    return -1;
  }
  return left > right ? 1 : 0;
}
