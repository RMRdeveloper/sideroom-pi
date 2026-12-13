import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  AgentBeforeSettleEventResult,
  ExtensionAPI,
} from '@earendil-works/pi-coding-agent';
import { registerCheckStatus } from '../shared/check-status.ts';
import type { CheckStatus } from '../shared/check-status.ts';
import {
  DEFAULT_SIDEROOM_SETTINGS,
  type SideroomSettings,
} from '../shared/config.ts';
import {
  registerJevNotesChannel,
  REVIEW_NOTE_EVENT,
} from '../shared/review-note.ts';
import { registerRulesStatus } from '../shared/rules-status.ts';
import registerGuidelines from './index.ts';
import {
  collectReviewSignals,
  createReviewState,
  formatCheckNote,
  markReviewSteered,
  pendingReviewSteer,
  REVIEW_NOTES_STEER,
  REVIEW_STEER,
  REVIEW_STEER_TYPE,
  resetReviewTurn,
  shouldFireCodeReview,
  shouldReview,
} from './review.ts';

type EventHandler = (event: never, ctx?: never) => unknown;
type BusHandler = (data: unknown) => void;

interface Harness {
  readonly api: ExtensionAPI;
  readonly handlers: Map<string, EventHandler>;
  readonly bus: Map<string, BusHandler[]>;
  readonly steers: AgentBeforeSettleEventResult[];
}

interface SettleOptions {
  readonly outcome?: string;
  readonly entries?: readonly unknown[];
  readonly pendingRoles?: readonly string[];
  readonly continue?: boolean;
}

const EARLIER_ENTRY = {
  type: 'custom_message',
  customType: 'other-extension',
  content: 'earlier',
  display: false,
};

const REVIEW_THRESHOLDS = {
  nonTrivialSourceLines: 15,
  unreviewedDiffLines: 80,
  unreviewedDiffFiles: 3,
} as const;

const ALWAYS_REVIEW_SETTINGS: SideroomSettings = {
  ...DEFAULT_SIDEROOM_SETTINGS,
  review: {
    ...DEFAULT_SIDEROOM_SETTINGS.review,
    skipWhenVerified: false,
  },
};

function register(
  settings: SideroomSettings = ALWAYS_REVIEW_SETTINGS,
): Harness {
  const handlers = new Map<string, EventHandler>();
  const bus = new Map<string, BusHandler[]>();
  const api = {
    events: {
      emit(channel: string, payload: unknown) {
        for (const handler of bus.get(channel) ?? []) {
          handler(payload);
        }
      },
      on(channel: string, handler: BusHandler) {
        bus.set(channel, [...(bus.get(channel) ?? []), handler]);
      },
    },
    on(name: string, handler: EventHandler) {
      const existing = handlers.get(name);
      if (existing === undefined) {
        handlers.set(name, handler);
        return;
      }

      handlers.set(name, ((event: never, ctx: never) => {
        existing(event, ctx);
        return handler(event, ctx);
      }) as EventHandler);
    },
    registerTool() {},
    getActiveTools: () => ['read', 'edit', 'write'],
  } as unknown as ExtensionAPI;
  registerGuidelines(api, { loadSettings: () => settings });
  return { api, handlers, bus, steers: [] };
}

function emitNote(harness: Harness, payload: unknown): void {
  for (const handler of harness.bus.get(REVIEW_NOTE_EVENT) ?? []) {
    handler(payload);
  }
}

function steerText(harness: Harness, index: number): string {
  const entries = harness.steers[index]?.entries ?? [];
  const last = entries.at(-1) as { readonly content?: string } | undefined;
  return last?.content ?? '';
}

function handlerOf(harness: Harness, name: string): EventHandler {
  const handler = harness.handlers.get(name);
  assert.ok(handler, name);
  return handler;
}

function mutate(
  harness: Harness,
  isError = false,
  path = 'src/example.ts',
): void {
  handlerOf(harness, 'tool_result')(
    {
      toolName: 'write',
      toolCallId: 't1',
      input: { path },
      isError,
    } as never,
    { cwd: process.cwd() } as never,
  );
}

async function settle(
  harness: Harness,
  options: SettleOptions = {},
): Promise<void> {
  const steer = await handlerOf(harness, 'agent_before_settle')(
    {
      type: 'agent_before_settle',
      outcome: options.outcome ?? 'completed',
      entries: options.entries ?? [],
      continue: options.continue ?? false,
      context: {
        pendingMessages: (options.pendingRoles ?? []).map((role) => ({
          role,
        })),
      },
    } as never,
    { hasPendingMessages: () => false } as never,
  );
  if (steer !== undefined) {
    harness.steers.push(steer as AgentBeforeSettleEventResult);
  }
}

function input(
  harness: Harness,
  source: string,
  streamingBehavior?: string,
): void {
  handlerOf(harness, 'input')({ source, streamingBehavior } as never);
}

test('names passed, failed, and undetectable checks, and stays quiet otherwise', () => {
  assert.match(
    formatCheckNote({
      command: 'npm run check',
      green: true,
      outcome: 'passed',
    }),
    /npm run check.*passed after the latest successful file mutation/,
  );
  assert.match(
    formatCheckNote({
      command: 'npm run check',
      green: false,
      outcome: 'failed',
    }),
    /Last check failed: `npm run check`/,
  );
  assert.match(
    formatCheckNote({
      command: undefined,
      green: false,
      outcome: 'unknown',
    }),
    /could not be detected/,
  );
  assert.equal(formatCheckNote(undefined), '');
  assert.equal(
    formatCheckNote({
      command: 'npm run check',
      green: false,
      outcome: 'not-run',
    }),
    '',
  );
});

test('appends one hidden review with changed files and continues after a mutation settles', async () => {
  const harness = register();
  mutate(harness);
  await settle(harness);

  assert.deepEqual(harness.steers, [
    {
      entries: [
        {
          type: 'custom_message',
          customType: REVIEW_STEER_TYPE,
          content: `${REVIEW_STEER}\n\nChanged files this turn: \`src/example.ts\`.`,
          display: false,
        },
      ],
      continue: true,
    },
  ]);
});

test('reviews intent and coupling, not function length, only in changes from this run', async () => {
  const harness = register();
  mutate(harness);
  await settle(harness);

  const steer = steerText(harness, 0);
  assert.match(steer, /changes this run introduced/);
  assert.match(steer, /rule 20, Decomposition by intent/);
  assert.match(steer, /names and contracts/);
  assert.match(steer, /orchestration/);
  assert.match(steer, /even with one caller/);
  assert.match(steer, /Do not split code just to shorten it/);
  assert.match(steer, /shared mutable state/);
  assert.match(steer, /excessive parameters/);
  assert.match(steer, /functions that must be read together/);
  assert.match(steer, /Do not refactor unrelated code/);
});

test('keeps the entries earlier handlers proposed', async () => {
  const harness = register();
  mutate(harness);
  await settle(harness, { entries: [EARLIER_ENTRY] });

  assert.equal(harness.steers[0]?.entries?.length, 2);
  assert.deepEqual(harness.steers[0]?.entries?.[0], EARLIER_ENTRY);
});

test('stays silent without a mutation', async () => {
  const harness = register();
  await settle(harness);
  assert.deepEqual(harness.steers, []);
});

test('ignores a failed mutation', async () => {
  const harness = register();
  mutate(harness, true);
  await settle(harness);
  assert.deepEqual(harness.steers, []);
});

test('stays silent when the user aborted or the run errored', async () => {
  const harness = register();
  mutate(harness);
  await settle(harness, { outcome: 'aborted' });
  await settle(harness, { outcome: 'error' });
  assert.deepEqual(harness.steers, []);
});

test('yields to a pending user message', async () => {
  const harness = register();
  mutate(harness);
  await settle(harness, { pendingRoles: ['user'] });
  assert.deepEqual(harness.steers, []);

  await settle(harness, { pendingRoles: ['custom'] });
  assert.deepEqual(harness.steers, []);
  await settle(harness);
  assert.equal(harness.steers.length, 1);
});

test('re-arms at most up to maxPasses when review edits files and never loops without edits', async () => {
  const harness = register();
  mutate(harness, false, 'src/first.ts');
  await settle(harness);
  assert.equal(harness.steers.length, 1);

  await settle(harness);
  assert.equal(harness.steers.length, 1);

  mutate(harness, false, 'src/second.ts');
  await settle(harness);
  assert.equal(harness.steers.length, 2);
  assert.match(steerText(harness, 1), /Changed files this turn: `src\/second\.ts`\./);

  mutate(harness, false, 'src/third.ts');
  await settle(harness);
  assert.equal(harness.steers.length, 2);
});

test('respects review.maxPasses = 1 when configured', async () => {
  const harness = register({
    ...DEFAULT_SIDEROOM_SETTINGS,
    review: {
      maxPasses: 1,
      skipWhenVerified: false,
      ...REVIEW_THRESHOLDS,
    },
  });
  mutate(harness);
  await settle(harness);
  mutate(harness);
  await settle(harness);
  assert.equal(harness.steers.length, 1);
});

test('does not reset the review pass budget on streaming or extension input', async () => {
  const harness = register({
    ...DEFAULT_SIDEROOM_SETTINGS,
    review: {
      maxPasses: 1,
      skipWhenVerified: false,
      ...REVIEW_THRESHOLDS,
    },
  });
  mutate(harness);
  await settle(harness);

  input(harness, 'interactive', 'steer');
  mutate(harness);
  await settle(harness);
  input(harness, 'interactive', 'followUp');
  mutate(harness);
  await settle(harness);
  input(harness, 'extension');
  mutate(harness);
  await settle(harness);
  assert.equal(harness.steers.length, 1);
});

test('re-arms after an idle user prompt and a new mutation', async () => {
  const harness = register({
    ...DEFAULT_SIDEROOM_SETTINGS,
    review: {
      maxPasses: 1,
      skipWhenVerified: false,
      ...REVIEW_THRESHOLDS,
    },
  });
  mutate(harness);
  await settle(harness);
  assert.equal(harness.steers.length, 1);

  input(harness, 'interactive');
  await settle(harness);
  assert.equal(harness.steers.length, 1);

  mutate(harness);
  await settle(harness);
  assert.equal(harness.steers.length, 2);
});

test('clears review state when a session starts', async () => {
  const harness = register();
  mutate(harness);
  handlerOf(harness, 'session_start')({} as never);
  await settle(harness);
  assert.deepEqual(harness.steers, []);
});

test('keeps review state independent of the read-gate reset', async () => {
  const harness = register();
  mutate(harness);

  handlerOf(harness, 'before_agent_start')({ systemPrompt: 'base' } as never);
  await settle(harness);
  assert.equal(harness.steers.length, 1);
  await settle(harness);
  assert.equal(harness.steers.length, 1);
});

test('carries semantic notes, open mechanical notes, and degraded rules in the review', async () => {
  const harness = register();
  registerRulesStatus(harness.api, () => ({
    degradedRules: ['Explicit any'],
    openNotes: [{ target: 'src/example.ts', rules: ['Clear names'] }],
  }));
  mutate(harness);
  emitNote(harness, { text: 'Jev flagged src/example.ts' });
  await settle(harness);

  const text = steerText(harness, 0);
  assert.match(text, /Jev flagged src\/example\.ts/);
  assert.match(text, /Changed files this turn: `src\/example\.ts`\./);
  assert.match(text, /Unresolved mechanical notes this turn/);
  assert.match(text, /- `src\/example\.ts`: Clear names/);
  assert.match(text, /Rules degraded by circuit breaker this turn.*Explicit any/);
});

test('pulls buffered Jev notes at settle and confirms delivery', async () => {
  const harness = register();
  let delivered = false;
  let pending = true;
  registerJevNotesChannel(harness.api, {
    hasPending: () => pending,
    pull: () => {
      pending = false;
      return {
        text: 'Sideroom Jev review (advisory, never a gate):\n- `src/example.ts` [fail-fast] p=0.91',
        confirmDelivered: () => {
          delivered = true;
        },
      };
    },
  });
  mutate(harness);
  await settle(harness);
  assert.equal(delivered, true);
  assert.match(steerText(harness, 0), /\[fail-fast\] p=0\.91/);
});

test('skips review continuation when skipWhenVerified is enabled and everything is clean and green', async () => {
  const harness = register({
    ...DEFAULT_SIDEROOM_SETTINGS,
    review: {
      maxPasses: 2,
      skipWhenVerified: true,
      ...REVIEW_THRESHOLDS,
    },
  });
  registerCheckStatus(harness.api, () => ({
    command: 'npm run check',
    green: true,
    outcome: 'passed',
  }));
  registerRulesStatus(harness.api, () => ({
    degradedRules: [],
    openNotes: [],
  }));
  mutate(harness);
  await settle(harness);
  assert.deepEqual(harness.steers, []);
});

test('still sends review when skipWhenVerified is enabled but open mechanical notes exist', async () => {
  const harness = register({
    ...DEFAULT_SIDEROOM_SETTINGS,
    review: {
      maxPasses: 2,
      skipWhenVerified: true,
      ...REVIEW_THRESHOLDS,
    },
  });
  registerCheckStatus(harness.api, () => ({
    command: 'npm run check',
    green: true,
    outcome: 'passed',
  }));
  registerRulesStatus(harness.api, () => ({
    degradedRules: [],
    openNotes: [{ target: 'src/example.ts', rules: ['Debug artifacts'] }],
  }));
  mutate(harness);
  await settle(harness);
  assert.equal(harness.steers.length, 1);
  assert.match(steerText(harness, 0), /Debug artifacts/);
});

test('follows up once on late notes that arrive after the review fired without new edits', async () => {
  const harness = register();
  mutate(harness);
  await settle(harness);

  emitNote(harness, { text: 'first late note' });
  await settle(harness);
  assert.equal(
    steerText(harness, 1),
    `${REVIEW_NOTES_STEER}\n\nfirst late note`,
  );

  emitNote(harness, { text: 'second late note' });
  await settle(harness);
  assert.equal(harness.steers.length, 2);
});

test('keeps late notes when the follow-up had to yield', async () => {
  const harness = register();
  mutate(harness);
  await settle(harness);

  emitNote(harness, { text: 'late note' });
  await settle(harness, { pendingRoles: ['user'] });
  await settle(harness);
  assert.equal(harness.steers.length, 2);
  assert.match(steerText(harness, 1), /late note/);
});

test('ignores a malformed note', async () => {
  const harness = register();
  mutate(harness);
  emitNote(harness, { note: 'wrong shape' });
  emitNote(harness, 'plain string');
  await settle(harness);
  assert.equal(
    steerText(harness, 0),
    `${REVIEW_STEER}\n\nChanged files this turn: \`src/example.ts\`.`,
  );
});

test('drops notes from the previous turn on an idle user prompt', async () => {
  const harness = register();
  mutate(harness);
  await settle(harness);
  emitNote(harness, { text: 'stale note' });

  input(harness, 'interactive');
  mutate(harness);
  await settle(harness);
  assert.equal(
    steerText(harness, 1),
    `${REVIEW_STEER}\n\nChanged files this turn: \`src/example.ts\`.`,
  );
});

test('a workflow note alone starts one evidence-based review', async () => {
  const state = createReviewState();
  state.notes.push('orphan note');
  assert.match(
    pendingReviewSteer(state) ?? '',
    /questionnaire or task contract/,
  );

  state.mutated = true;
  assert.match(pendingReviewSteer(state) ?? '', /orphan note/);
  markReviewSteered(state);
  assert.deepEqual(state.notes, []);
  assert.equal(pendingReviewSteer(state), undefined);
});

test('shouldReview requires a code mutation and respects maxPasses', async () => {
  const state = createReviewState();
  assert.equal(shouldReview(state), false);

  state.mutated = true;
  state.mutatedSinceReview = true;
  assert.equal(shouldReview(state), false);

  state.mutatedCode = true;
  state.mutatedCodeSinceReview = true;
  assert.equal(shouldReview(state), true);

  markReviewSteered(state);
  assert.equal(shouldReview(state), false);

  state.mutatedCodeSinceReview = true;
  assert.equal(shouldReview(state, 2), true);
  assert.equal(shouldReview(state, 1), false);

  resetReviewTurn(state);
  assert.equal(shouldReview(state), false);
  assert.equal(state.mutated, false);
  assert.equal(state.mutatedCode, false);
  assert.equal(state.steeredThisTurn, false);
  assert.equal(state.reviewPasses, 0);
});

test('keeps the review armed when an earlier handler continues implementation', async () => {
  const harness = register();
  mutate(harness);
  await settle(harness, { entries: [EARLIER_ENTRY], continue: true });
  assert.deepEqual(harness.steers, []);
  mutate(harness);
  await settle(harness);
  assert.equal(harness.steers.length, 1);
});

test('keeps late notes while a non-user continuation is queued', async () => {
  const harness = register();
  mutate(harness);
  await settle(harness);
  emitNote(harness, { text: 'late note' });
  await settle(harness, { pendingRoles: ['custom'] });
  assert.equal(harness.steers.length, 1);
  await settle(harness);
  assert.match(steerText(harness, 1), /late note/);
});

test('delivers a questionnaire note at settle without requiring a code mutation', async () => {
  const harness = register();
  emitNote(harness, { text: 'Question options visibly overlap' });
  await settle(harness);
  assert.match(steerText(harness, 0), /questionnaire or task contract/);
  assert.match(steerText(harness, 0), /Question options visibly overlap/);
  await settle(harness);
  assert.equal(harness.steers.length, 1);
});

test('a late workflow note preserves the task-review contract without code changes', async () => {
  const state = createReviewState();
  state.notes.push('Question options overlap');
  markReviewSteered(state, { countPass: false });
  state.notes.push('Completion claim contradicts observed checks');
  const steer = pendingReviewSteer(state) ?? '';
  assert.match(steer, /questionnaire or task contract/);
  assert.match(steer, /Run project checks only if the code changed/);
  markReviewSteered(state, { countPass: false });
  state.notes.push('Further advisory note');
  assert.equal(pendingReviewSteer(state), undefined);
});

const SIGNALS_OFF = {
  checkNotGreen: false,
  hasActionableRuleIssues: false,
  hasJevNotes: false,
  missingTestsForNonTrivialSource: false,
  largeDiffWithoutJev: false,
} as const;

const VERIFIED_SETTINGS = {
  ...DEFAULT_SIDEROOM_SETTINGS.review,
  skipWhenVerified: true,
};

test('fires a code review as soon as one signal is present', () => {
  assert.equal(shouldFireCodeReview(SIGNALS_OFF, VERIFIED_SETTINGS), false);
  for (const signal of Object.keys(SIGNALS_OFF)) {
    assert.equal(
      shouldFireCodeReview({ ...SIGNALS_OFF, [signal]: true }, VERIFIED_SETTINGS),
      true,
      signal,
    );
  }
  assert.equal(
    shouldFireCodeReview(SIGNALS_OFF, {
      ...VERIFIED_SETTINGS,
      skipWhenVerified: false,
    }),
    true,
  );
});

test('reads the signals from the state, the check and the mechanical notes', () => {
  const state = createReviewState();
  state.mutatedCode = true;
  state.sourceFiles.add('src/a.ts');
  state.addedSourceLines = 20;

  const signals = collectReviewSignals({
    state,
    check: {
      command: 'npm test',
      green: true,
      outcome: 'passed',
      hasTests: true,
    },
    rulesStatus: { degradedRules: [], openNotes: [] },
    hasJevNotes: false,
    settings: VERIFIED_SETTINGS,
  });
  assert.deepEqual(signals, {
    checkNotGreen: false,
    hasActionableRuleIssues: false,
    hasJevNotes: false,
    missingTestsForNonTrivialSource: true,
    largeDiffWithoutJev: false,
  });

  state.mutatedTest = true;
  state.sourceFiles.add('src/b.ts');
  state.sourceFiles.add('src/c.ts');
  const withTests = collectReviewSignals({
    state,
    check: undefined,
    rulesStatus: { degradedRules: ['Clear names'], openNotes: [] },
    hasJevNotes: true,
    settings: VERIFIED_SETTINGS,
  });
  assert.equal(withTests.missingTestsForNonTrivialSource, false);
  assert.equal(withTests.largeDiffWithoutJev, false);
  assert.equal(withTests.hasActionableRuleIssues, true);
  assert.equal(withTests.checkNotGreen, false);
});

test('closes without a review when everything is verified and clean', async () => {
  const harness = register({ ...VERIFIED_SETTINGS_OWNER });
  registerCheckStatus(harness.api, () => ({
    command: 'npm test',
    green: true,
    outcome: 'passed',
    missingCommands: [],
    failedCommands: [],
    passedCommands: ['npm test'],
    hasTests: true,
  }));
  registerRulesStatus(harness.api, () => ({
    degradedRules: [],
    openNotes: [],
  }));
  mutate(harness, false, 'README.md');
  await settle(harness);
  assert.deepEqual(harness.steers, []);
});

const VERIFIED_SETTINGS_OWNER: SideroomSettings = {
  ...DEFAULT_SIDEROOM_SETTINGS,
  review: VERIFIED_SETTINGS,
};

test('names the checks that did not pass after the latest edit', async () => {
  const harness = register(VERIFIED_SETTINGS_OWNER);
  registerCheckStatus(harness.api, () => ({
    command: 'npm run types',
    green: false,
    outcome: 'not-run',
    missingCommands: ['npm run lint', 'npm run test'],
    failedCommands: [],
    passedCommands: ['npm run types'],
    hasTests: true,
  }));
  mutate(harness);
  await settle(harness);

  assert.equal(harness.steers.length, 1);
  assert.match(
    steerText(harness, 0),
    /Checks that did not pass after the latest edit: `npm run lint`, `npm run test`/,
  );
});

test('asks for test coverage when a non-trivial source change added none', async () => {
  const harness = register(VERIFIED_SETTINGS_OWNER);
  registerCheckStatus(harness.api, () => ({
    command: 'npm test',
    green: true,
    outcome: 'passed',
    missingCommands: [],
    failedCommands: [],
    passedCommands: ['npm test'],
    hasTests: true,
  }));
  const content = Array.from(
    { length: 20 },
    (_, index) => `const value${String(index)} = ${String(index)};`,
  ).join('\n');
  handlerOf(harness, 'tool_call')(
    {
      toolName: 'write',
      toolCallId: 't1',
      input: { path: 'src/feature.ts', content },
    } as never,
    { cwd: process.cwd() } as never,
  );
  mutate(harness, false, 'src/feature.ts');
  await settle(harness);

  assert.equal(harness.steers.length, 1);
  assert.match(steerText(harness, 0), /changed no test file/);
});

test('reviews a wide change with no semantic notes', async () => {
  const harness = register(VERIFIED_SETTINGS_OWNER);
  registerCheckStatus(harness.api, () => ({
    command: 'npm test',
    green: true,
    outcome: 'passed',
    missingCommands: [],
    failedCommands: [],
    passedCommands: ['npm test'],
    hasTests: false,
  }));
  for (const path of ['src/a.ts', 'src/b.ts', 'src/c.ts']) {
    mutate(harness, false, path);
  }
  await settle(harness);

  assert.equal(harness.steers.length, 1);
  assert.match(steerText(harness, 0), /without a semantic review/);
});

test('a close without a review does not spend a pass', async () => {
  const harness = register({
    ...VERIFIED_SETTINGS_OWNER,
    review: { ...VERIFIED_SETTINGS, maxPasses: 1 },
  });
  let status: CheckStatus = {
    command: 'npm test',
    green: true,
    outcome: 'passed',
    missingCommands: [],
    failedCommands: [],
    passedCommands: ['npm test'],
    hasTests: false,
  };
  registerCheckStatus(harness.api, () => status);

  mutate(harness);
  await settle(harness);
  assert.equal(harness.steers.length, 0);

  status = {
    command: 'npm test',
    green: false,
    outcome: 'failed',
    missingCommands: [],
    failedCommands: ['npm test'],
    passedCommands: [],
    hasTests: false,
  };
  mutate(harness);
  await settle(harness);
  assert.equal(harness.steers.length, 1);
});

test('does not add a second pass when the correction left everything green', async () => {
  const harness = register({
    ...VERIFIED_SETTINGS_OWNER,
    review: { ...VERIFIED_SETTINGS, maxPasses: 2 },
  });
  let status: CheckStatus = {
    command: 'npm run check',
    green: false,
    outcome: 'not-run',
    missingCommands: ['npm run check'],
    failedCommands: [],
    passedCommands: [],
    hasTests: false,
  };
  registerCheckStatus(harness.api, () => status);
  mutate(harness);
  await settle(harness);
  assert.equal(harness.steers.length, 1);

  status = {
    command: 'npm run check',
    green: true,
    outcome: 'passed',
    missingCommands: [],
    failedCommands: [],
    passedCommands: ['npm run check'],
    hasTests: false,
  };
  mutate(harness);
  await settle(harness);
  assert.equal(harness.steers.length, 1);
});
