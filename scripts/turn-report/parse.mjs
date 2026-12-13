const MESSAGE_ENTRY = 'message';
const CUSTOM_MESSAGE_ENTRY = 'custom_message';
const USER_ROLE = 'user';
const ASSISTANT_ROLE = 'assistant';
const TOOL_RESULT_ROLE = 'toolResult';
const GUIDELINES_TOOL_NAME = 'sideroom_guidelines';
const PERSONA_TOOL_NAME = 'sideroom_persona';
const REVIEW_STEER_TYPE = 'sideroom-guidelines-review';
const PERSONA_STEER_TYPE = 'sideroom-persona-steer';
const GUIDE_BLOCK_PATTERN =
  /^Blocked .+: the required guide is not loaded yet\.$/m;
const RULES_BLOCK_PATTERN =
  /^Blocked .+: Sideroom rules reject these added lines\.$/m;
const RULES_NOTE_PATTERN = /^Sideroom rules found these in .+:$/m;
const REVIEWABLE_TOOL_NAMES = new Set(['write', 'edit']);
const RULE_TAG = /^- \[([a-z-]+)\]/;
const MUTATION_TOOL_NAMES = new Set(['write', 'edit']);
const SHELL_TOOL_NAMES = new Set(['bash', 'powershell']);
const ENVIRONMENT_PREFIX = /^(?:[A-Za-z_][\w]*=\S*\s+)+/;
const NARROWING_ARGUMENT =
  /(?:^|\s)(?:--|\S+\.(?:py|pyi|ts|tsx|mts|cts|js|jsx|mjs|cjs|go|rs|java|php))(?=\s|$)/;
const QUOTE_CHARACTERS = new Set(['"', "'"]);
const CHECK_INVOCATION = [
  /^(?:npm|pnpm|yarn|bun|deno)\s+(?:run\s+)?(?:test|lint|types|typecheck|check)\b/,
  /^(?:npx|pnpx)\s+(?:pytest|jest|vitest|mocha|tsc|eslint)\b/,
  /^python3?\s+-m\s+(?:pytest|unittest)\b/,
  /^(?:pytest|jest|vitest|mocha|phpunit|rspec)\b/,
  /^go\s+(?:test|vet)\b/,
  /^cargo\s+(?:test|check|clippy)\b/,
  /^mvn(?:w)?\s+(?:test|verify)\b/,
  /^gradlew?\s+(?:test|check)\b/,
  /^composer\s+(?:test|check)\b/,
  /^dotnet\s+(?:test|build)\b/,
  /^mix\s+test\b/,
  /^make\s+(?:check|test)\b/,
];

export function parseTurnLines(lines) {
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

export function turnsPerPrompt(userTurns, assistantCalls) {
  if (userTurns === 0) {
    return 0;
  }
  return Math.round((10 * assistantCalls) / userTurns) / 10;
}

export function splitShellSegments(command) {
  const segments = [];
  let current = '';
  let quote;
  for (const character of command) {
    if (quote !== undefined) {
      current += character;
      if (character === quote) {
        quote = undefined;
      }
      continue;
    }
    if (QUOTE_CHARACTERS.has(character)) {
      quote = character;
      current += character;
      continue;
    }
    if (character === ';') {
      segments.push(current);
      current = '';
      continue;
    }
    if (character === '&' && current.endsWith('&')) {
      segments.push(current.slice(0, -1));
      current = '';
      continue;
    }
    current += character;
  }
  segments.push(current);
  return segments
    .map((segment) => segment.trim().replace(ENVIRONMENT_PREFIX, '').trim())
    .filter((segment) => segment.length > 0);
}

function createCounters() {
  return {
    userTurns: 0,
    assistantCalls: 0,
    guidelineLoads: 0,
    guidelineBlocks: 0,
    personaCalls: 0,
    personaSteers: 0,
    ruleBlocks: 0,
    ruleNotes: 0,
    ruleBlocksByRule: new Map(),
    reviews: 0,
    productiveReviews: 0,
    noopReviews: 0,
    otherReviews: 0,
    checkCommands: 0,
    singleChecks: 0,
    compoundChecks: 0,
    subpackageChecks: 0,
    narrowedChecks: 0,
  };
}

function summarizeEntries(entries) {
  const counters = createCounters();
  let awaitingReviews = 0;

  for (const entry of entries) {
    if (entry?.type === CUSTOM_MESSAGE_ENTRY) {
      if (entry.customType === REVIEW_STEER_TYPE) {
        counters.reviews += 1;
        awaitingReviews += 1;
      }
      if (entry.customType === PERSONA_STEER_TYPE) {
        counters.personaSteers += 1;
      }
      continue;
    }
    if (entry?.type !== MESSAGE_ENTRY) {
      continue;
    }
    const message = entry.message;
    if (message?.role === USER_ROLE) {
      counters.userTurns += 1;
      continue;
    }
    if (message?.role === TOOL_RESULT_ROLE) {
      summarizeToolResult(message, counters);
      continue;
    }
    if (message?.role !== ASSISTANT_ROLE || message.usage === undefined) {
      continue;
    }
    counters.assistantCalls += 1;
    const calls = toolCallsOf(message.content);
    if (awaitingReviews > 0) {
      summarizeReviewOutcome(calls, counters, awaitingReviews);
      awaitingReviews = 0;
    }
    for (const call of calls) {
      summarizeToolCall(call, counters);
    }
  }

  return counters;
}

function toolCallsOf(content) {
  if (!Array.isArray(content)) {
    return [];
  }
  const calls = [];
  for (const part of content) {
    if (part?.type !== 'toolCall' || typeof part.name !== 'string') {
      continue;
    }
    calls.push({ name: part.name, arguments: part.arguments });
  }
  return calls;
}

function summarizeToolCall(call, counters) {
  if (call.name === GUIDELINES_TOOL_NAME) {
    counters.guidelineLoads += 1;
    return;
  }
  if (call.name === PERSONA_TOOL_NAME) {
    counters.personaCalls += 1;
    return;
  }
  const command = call.arguments?.command;
  if (!SHELL_TOOL_NAMES.has(call.name) || typeof command !== 'string') {
    return;
  }
  summarizeCheckCommand(command, counters);
}

function summarizeReviewOutcome(calls, counters, waiting) {
  const corrects = calls.some(
    (call) => MUTATION_TOOL_NAMES.has(call.name) || SHELL_TOOL_NAMES.has(call.name),
  );
  if (corrects) {
    counters.productiveReviews += waiting;
    return;
  }
  if (calls.length === 0) {
    counters.noopReviews += waiting;
    return;
  }
  counters.otherReviews += waiting;
}

function summarizeToolResult(message, counters) {
  if (!REVIEWABLE_TOOL_NAMES.has(message.toolName)) {
    return;
  }
  const text = resultText(message.content);
  if (message.isError === true) {
    if (GUIDE_BLOCK_PATTERN.test(text)) {
      counters.guidelineBlocks += 1;
    }
    if (RULES_BLOCK_PATTERN.test(text)) {
      counters.ruleBlocks += 1;
      summarizeRuleTags(text, counters);
    }
    return;
  }
  if (RULES_NOTE_PATTERN.test(text)) {
    counters.ruleNotes += 1;
  }
}

function summarizeRuleTags(text, counters) {
  for (const line of text.split('\n')) {
    const tag = RULE_TAG.exec(line);
    if (tag === null) {
      continue;
    }
    const rule = tag[1];
    counters.ruleBlocksByRule.set(
      rule,
      (counters.ruleBlocksByRule.get(rule) ?? 0) + 1,
    );
  }
}

function resultText(content) {
  if (!Array.isArray(content)) {
    return '';
  }
  return content
    .map((part) => (typeof part?.text === 'string' ? part.text : ''))
    .join('\n');
}

function summarizeCheckCommand(rawCommand, counters) {
  const segments = splitShellSegments(rawCommand);
  const checks = segments.flatMap((segment) => {
    const pattern = CHECK_INVOCATION.find((candidate) =>
      candidate.test(segment),
    );
    return pattern === undefined ? [] : [{ segment, pattern }];
  });
  if (checks.length === 0) {
    return;
  }

  counters.checkCommands += 1;
  const compound = segments.length > 1;
  const subpackage = segments.some((segment) => segment.startsWith('cd '));
  const narrowed = checks.some(({ segment, pattern }) =>
    hasNarrowingArgument(segment, pattern),
  );
  if (compound) {
    counters.compoundChecks += 1;
  }
  if (subpackage) {
    counters.subpackageChecks += 1;
  }
  if (narrowed) {
    counters.narrowedChecks += 1;
  }
  if (!compound && !subpackage && !narrowed) {
    counters.singleChecks += 1;
  }
}

function hasNarrowingArgument(segment, pattern) {
  return NARROWING_ARGUMENT.test(segment.replace(pattern, '').trim());
}
