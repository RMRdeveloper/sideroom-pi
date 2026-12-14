import { basename } from 'node:path';
import { hitRateOf, medianOf } from './parse.mjs';

const NUMBER_FORMAT = new Intl.NumberFormat('en-US');
const OPENING_ROW = {
  label: 34,
  count: 7,
  average: 16,
  median: 16,
  total: 18,
};
const SESSION_ROW = {
  path: 68,
  calls: 7,
  hit: 6,
  board: 7,
  other: 7,
};

export function sumSessions(sessions) {
  const input = sumOf(sessions, (session) => session.input);
  const cacheRead = sumOf(sessions, (session) => session.cacheRead);
  const cacheWrite = sumOf(sessions, (session) => session.cacheWrite);
  return {
    calls: sumOf(sessions, (session) => session.calls),
    input,
    cacheRead,
    cacheWrite,
    skippedLines: sumOf(sessions, (session) => session.skippedLines),
    hitRate: hitRateOf(input, cacheRead, cacheWrite),
    openings: {
      coldStart: sumGroups(sessions, 'coldStart'),
      updatedBoard: sumGroups(sessions, 'updatedBoard'),
      untouchedBoard: sumGroups(sessions, 'untouchedBoard'),
    },
  };
}

export function formatReport(sessions) {
  const total = sumSessions(sessions);
  const lines = [
    formatTotals(sessions.length, total),
    '',
    formatOpeningRow([
      'turn opening',
      'turns',
      'avg recomputed',
      'med recomputed',
      'total recomputed',
    ]),
    formatOpeningGroup('first turn (cold)', total.openings.coldStart),
    formatOpeningGroup('after a work-board update', total.openings.updatedBoard),
    formatOpeningGroup('after a turn without one', total.openings.untouchedBoard),
    '',
    formatSessionRow(['path', 'calls', 'hit', 'board', 'other']),
  ];

  for (const session of sessions) {
    lines.push(formatSessionRow(sessionRowCells(session)));
  }
  return lines.join('\n');
}

function formatOpeningGroup(label, group) {
  return formatOpeningRow([
    label,
    String(group.count),
    formatNumber(group.averageRecomputed),
    formatNumber(group.medianRecomputed),
    formatNumber(group.totalRecomputed),
  ]);
}

function formatTotals(sessionCount, total) {
  const parts = [
    `sessions: ${String(sessionCount)}`,
    `assistant calls: ${formatNumber(total.calls)}`,
    `cache read: ${formatNumber(total.cacheRead)}`,
    `hit rate: ${String(total.hitRate)}%`,
  ];
  if (total.skippedLines > 0) {
    parts.push(`skipped torn lines: ${formatNumber(total.skippedLines)}`);
  }
  return parts.join('   ');
}

function sessionRowCells(session) {
  const coldCount = session.openings.coldStart?.count ?? 0;
  return [
    basename(session.path),
    String(session.calls),
    `${String(session.hitRate)}%`,
    String(session.openings.updatedBoard.count),
    String(coldCount + session.openings.untouchedBoard.count),
  ];
}

function formatNumber(value) {
  return NUMBER_FORMAT.format(value);
}

function sumOf(sessions, pick) {
  let total = 0;
  for (const session of sessions) {
    total += pick(session);
  }
  return total;
}

function sumGroups(sessions, groupName) {
  let count = 0;
  let totalRecomputed = 0;
  const values = [];
  for (const session of sessions) {
    const group = session.openings[groupName];
    if (group === undefined) {
      continue;
    }
    count += group.count;
    totalRecomputed += group.totalRecomputed;
    if (Array.isArray(group.values)) {
      values.push(...group.values);
    }
  }
  return {
    count,
    totalRecomputed,
    averageRecomputed: count === 0 ? 0 : Math.round(totalRecomputed / count),
    medianRecomputed:
      values.length > 0
        ? medianOf(values)
        : count === 0
          ? 0
          : Math.round(totalRecomputed / count),
    values,
  };
}

function formatOpeningRow(cells) {
  return [
    cells[0].padEnd(OPENING_ROW.label),
    cells[1].padStart(OPENING_ROW.count),
    cells[2].padStart(OPENING_ROW.average),
    cells[3].padStart(OPENING_ROW.median),
    cells[4].padStart(OPENING_ROW.total),
  ].join(' ');
}

function formatSessionRow(cells) {
  return [
    cells[0].padEnd(SESSION_ROW.path),
    cells[1].padStart(SESSION_ROW.calls),
    cells[2].padStart(SESSION_ROW.hit),
    cells[3].padStart(SESSION_ROW.board),
    cells[4].padStart(SESSION_ROW.other),
  ].join(' ');
}
