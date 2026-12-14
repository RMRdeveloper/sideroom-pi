const MESSAGE_ENTRY = 'message';
const USER_ROLE = 'user';
const ASSISTANT_ROLE = 'assistant';
const TOOL_RESULT_ROLE = 'toolResult';
const BOARD_TOOL_NAME = 'sideroom_todo';
const EMPTY_BOARD_FINGERPRINT = '[]';

export function parseSessionLines(lines) {
  const entries = [];
  let skippedLines = 0;
  for (const line of lines) {
    if (line.length === 0) {
      continue;
    }
    try {
      entries.push(JSON.parse(line));
    } catch {
      skippedLines += 1;
    }
  }
  return { ...summarizeEntries(entries), skippedLines };
}

export function hitRateOf(input, cacheRead, cacheWrite) {
  const promptTokens = input + cacheRead + cacheWrite;
  if (promptTokens === 0) {
    return 0;
  }
  return Math.round((100 * cacheRead) / promptTokens);
}

export function medianOf(values) {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[middle];
  }
  return Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

function summarizeEntries(entries) {
  const calls = [];
  let opensTurn = false;
  let turnIndex = 0;
  let turnMovedBoard = false;
  let previousTurnMovedBoard = false;
  let boardFingerprint = EMPTY_BOARD_FINGERPRINT;

  for (const entry of entries) {
    if (entry?.type !== MESSAGE_ENTRY) {
      continue;
    }
    const message = entry.message;
    if (message?.role === USER_ROLE) {
      previousTurnMovedBoard = turnMovedBoard;
      turnMovedBoard = false;
      opensTurn = true;
      turnIndex += 1;
      continue;
    }
    if (message?.role === TOOL_RESULT_ROLE) {
      if (message.toolName !== BOARD_TOOL_NAME) {
        continue;
      }
      const nextBoardFingerprint = fingerprintBoardItems(
        message.details?.items,
      );
      if (nextBoardFingerprint === undefined) {
        continue;
      }
      const boardChanged =
        message.isError !== true &&
        message.details?.error === undefined &&
        nextBoardFingerprint !== boardFingerprint;
      boardFingerprint = nextBoardFingerprint;
      if (boardChanged) {
        turnMovedBoard = true;
      }
      continue;
    }
    if (message?.role !== ASSISTANT_ROLE || message.usage === undefined) {
      continue;
    }
    calls.push({
      input: message.usage.input ?? 0,
      cacheRead: message.usage.cacheRead ?? 0,
      cacheWrite: message.usage.cacheWrite ?? 0,
      opensTurn,
      firstTurn: turnIndex === 1,
      previousTurnMovedBoard,
    });
    opensTurn = false;
  }

  return summarizeCalls(calls);
}

function summarizeCalls(calls) {
  const openings = {
    coldStart: createGroup(),
    updatedBoard: createGroup(),
    untouchedBoard: createGroup(),
  };
  let input = 0;
  let cacheRead = 0;
  let cacheWrite = 0;

  for (const call of calls) {
    input += call.input;
    cacheRead += call.cacheRead;
    cacheWrite += call.cacheWrite;
    if (!call.opensTurn) {
      continue;
    }
    const group = call.firstTurn
      ? openings.coldStart
      : call.previousTurnMovedBoard
        ? openings.updatedBoard
        : openings.untouchedBoard;
    const recomputed = call.input + call.cacheWrite;
    group.count += 1;
    group.totalRecomputed += recomputed;
    group.values.push(recomputed);
  }

  return {
    calls: calls.length,
    input,
    cacheRead,
    cacheWrite,
    hitRate: hitRateOf(input, cacheRead, cacheWrite),
    openings: {
      coldStart: closeGroup(openings.coldStart),
      updatedBoard: closeGroup(openings.updatedBoard),
      untouchedBoard: closeGroup(openings.untouchedBoard),
    },
  };
}

function createGroup() {
  return { count: 0, totalRecomputed: 0, values: [] };
}

function fingerprintBoardItems(items) {
  if (!Array.isArray(items)) {
    return undefined;
  }
  return JSON.stringify(items);
}

function closeGroup(group) {
  return {
    count: group.count,
    totalRecomputed: group.totalRecomputed,
    averageRecomputed:
      group.count === 0 ? 0 : Math.round(group.totalRecomputed / group.count),
    medianRecomputed: medianOf(group.values),
    values: group.values,
  };
}
