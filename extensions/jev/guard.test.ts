import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import {
  createEventBus,
  type ExtensionAPI,
  type ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import {
  DEFAULT_SIDEROOM_SETTINGS,
  type SideroomSettings,
} from '../shared/config.ts';
import {
  hasPendingJevNotes,
  isReviewNote,
  pullJevNotes,
  REVIEW_NOTE_EVENT,
} from '../shared/review-note.ts';
import type { JevHttpRequest, JevTransport } from './client.ts';
import {
  createJevGuardState,
  guardStatus,
  JEV_STATUS,
  type JevGuardState,
  type JevStatus,
  registerJevGuard,
  resetJevGuard,
  resetJevSession,
  shouldCallJev,
} from './guard.ts';

type EventHandler = (event: never, ctx?: never) => unknown;

interface Harness {
  readonly handlers: Map<string, EventHandler>;
  readonly statuses: JevStatus[];
  readonly requests: JevHttpRequest[];
  readonly notes: string[];
  readonly cwd: string;
  readonly ctx: ExtensionContext;
  readonly guardState: JevGuardState;
  readonly hasPendingCodeNotes: () => boolean;
  readonly pullCodeNotes: () => string | undefined;
  apiKey: string | undefined;
  signal: AbortSignal | undefined;
  settings: SideroomSettings;
  transport: JevTransport;
}

interface WriteOptions {
  readonly path?: string;
  readonly content?: string;
  readonly toolCallId?: string;
}

interface SentState {
  readonly file: { readonly path: string };
}

function createHarness(): Harness {
  const cwd = mkdtempSync(join(tmpdir(), 'sideroom-jev-guard-'));
  const bus = createEventBus();
  const handlers = new Map<string, EventHandler>();
  const statuses: JevStatus[] = [];
  const requests: JevHttpRequest[] = [];
  const notes: string[] = [];
  const guardState = createJevGuardState();

  const api = {
    on(name: string, handler: EventHandler) {
      handlers.set(name, handler);
    },
    events: {
      on: (channel: string, handler: (payload: unknown) => void) =>
        bus.on(channel, handler),
      emit: (channel: string, payload: unknown) => bus.emit(channel, payload),
    },
  } as unknown as ExtensionAPI;

  bus.on(REVIEW_NOTE_EVENT, (payload) => {
    if (isReviewNote(payload)) {
      notes.push(payload.text);
    }
  });

  const harness: Harness = {
    handlers,
    statuses,
    requests,
    notes,
    cwd,
    ctx: {} as ExtensionContext,
    guardState,
    hasPendingCodeNotes: () => hasPendingJevNotes(api),
    pullCodeNotes: () => {
      const batch = pullJevNotes(api);
      if (batch?.text === undefined) {
        return undefined;
      }
      batch.confirmDelivered();
      return batch.text;
    },
    apiKey: 'test-key',
    signal: undefined,
    settings: DEFAULT_SIDEROOM_SETTINGS,
    transport: async () => ({ status: 200, text: '{"answers":{}}' }),
  };
  const ctx = {
    cwd,
    ui: { setStatus() {} },
    get signal() {
      return harness.signal;
    },
  } as unknown as ExtensionContext;
  Object.assign(harness, { ctx });

  registerJevGuard(api, harness.guardState, {
    apiKey: () => harness.apiKey,
    loadSettings: () => harness.settings,
    transport: (request) => {
      harness.requests.push(request);
      return harness.transport(request);
    },
    report: (status) => {
      harness.statuses.push(status);
    },
  });
  return harness;
}

function withHarness(run: (harness: Harness) => Promise<void>): Promise<void> {
  const harness = createHarness();
  return run(harness).finally(async () => {
    harness.guardState.queue.cancel();
    await harness.guardState.queue.drain();
    rmSync(harness.cwd, { recursive: true, force: true });
  });
}

function handlerOf(harness: Harness, name: string): EventHandler {
  const handler = harness.handlers.get(name);
  assert.ok(handler, name);
  return handler;
}

function enableQuestionReview(harness: Harness): void {
  harness.settings = {
    ...harness.settings,
    jev: { ...harness.settings.jev, reviewQuestions: true },
  };
}

function callTool(
  harness: Harness,
  toolName: string,
  toolCallId: string,
  input: Record<string, unknown>,
): void {
  handlerOf(harness, 'tool_call')(
    { toolName, toolCallId, input } as never,
    harness.ctx as never,
  );
}

async function finishTool(
  harness: Harness,
  toolName: string,
  toolCallId: string,
  path: string,
): Promise<unknown> {
  const outcome = handlerOf(harness, 'tool_result')(
    {
      toolName,
      toolCallId,
      input: { path },
      content: [],
      isError: false,
    } as never,
    harness.ctx as never,
  );
  await harness.guardState.queue.drain();
  return outcome;
}

async function writeFile(
  harness: Harness,
  options: WriteOptions = {},
): Promise<unknown> {
  const path = options.path ?? 'src/example.ts';
  const toolCallId = options.toolCallId ?? 'w1';
  const content = options.content ?? `const call = '${toolCallId}';\n`;

  callTool(harness, 'write', toolCallId, { path, content });
  const absolutePath = resolve(harness.cwd, path);
  mkdirSync(dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, content);
  return finishTool(harness, 'write', toolCallId, path);
}

function input(
  harness: Harness,
  source: string,
  streamingBehavior?: string,
): void {
  handlerOf(harness, 'input')({ source, streamingBehavior } as never);
}

function sentPath(request: JevHttpRequest | undefined): string {
  assert.ok(request);
  const body = JSON.parse(request.body) as { readonly state: SentState };
  return body.state.file.path;
}

function answering(noul: number, gate = 0.9): JevTransport {
  return async () => ({
    status: 200,
    text: `{"model":"jev-1.13.0","answers":{"would-reject":{"type":"noul","noul":${String(gate)}},"guard-clauses":{"type":"noul","noul":${String(noul)}}}}`,
  });
}

test('hands a finding to the review instead of the tool result', async () => {
  await withHarness(async (harness) => {
    harness.transport = answering(0.93);
    assert.equal(await writeFile(harness), undefined);

    assert.equal(harness.hasPendingCodeNotes(), true);
    const pulled = harness.pullCodeNotes();
    assert.match(pulled ?? '', /Sideroom Jev review \(model jev-1\.13\.0, advisory, never a gate\)/);
    assert.match(pulled ?? '', /`src\/example\.ts` \[guard-clauses\] p=0\.93/);
    assert.equal(harness.hasPendingCodeNotes(), false);
    assert.deepEqual(harness.statuses, [JEV_STATUS.ready]);
    assert.equal(harness.guardState.calls, 1);
  });
});

test('carries decomposition findings in the existing single advisory request', async () => {
  await withHarness(async (harness) => {
    const source = [
      'function createPackingSlip(items, destination) {',
      '  let unitCount = 0;',
      '  let weightGrams = 0;',
      '  for (const item of items) {',
      '    unitCount += item.quantity;',
      '    weightGrams += item.quantity * item.unitWeightGrams;',
      '  }',
      '  return { destination, totals: { unitCount, weightGrams } };',
      '}',
    ].join('\n');
    harness.transport = async (request) => {
      assert.match(request.body, /"decomposition-by-intent":\{"type":"noul"/);
      return {
        status: 200,
        text: '{"answers":{"would-reject":{"noul":0.9},"decomposition-by-intent":{"noul":0.93}}}',
      };
    };
    assert.equal(await writeFile(harness, { content: source }), undefined);
    assert.equal(harness.requests.length, 1);
    assert.equal(harness.guardState.calls, 1);
    const pulled = harness.pullCodeNotes();
    assert.match(pulled ?? '', /\[decomposition-by-intent\]/);
    assert.deepEqual(harness.statuses, [JEV_STATUS.ready]);
  });
});

test('hands nothing over when every answer stays under the cutoff', async () => {
  await withHarness(async (harness) => {
    harness.transport = answering(0.2);
    await writeFile(harness);
    assert.equal(harness.requests.length, 1);
    assert.equal(harness.pullCodeNotes(), undefined);
  });
});

test('never calls Jev without a key, and says so', async () => {
  await withHarness(async (harness) => {
    harness.apiKey = undefined;
    await writeFile(harness);
    assert.deepEqual(harness.statuses, [JEV_STATUS.noKey]);
    assert.equal(harness.requests.length, 0);
  });
});

test('ignores a failed mutation', async () => {
  await withHarness(async (harness) => {
    callTool(harness, 'write', 'w1', { path: 'src/example.ts', content: 'x' });
    const outcome = await handlerOf(harness, 'tool_result')(
      {
        toolName: 'write',
        toolCallId: 'w1',
        input: { path: 'src/example.ts' },
        content: [],
        isError: true,
      } as never,
      harness.ctx as never,
    );
    assert.equal(outcome, undefined);
    assert.equal(harness.requests.length, 0);
  });
});

test('ignores a result with no mutation behind it', async () => {
  await withHarness(async (harness) => {
    await finishTool(harness, 'write', 'unknown', 'src/example.ts');
    assert.equal(harness.requests.length, 0);
  });
});

test('skips files outside a supported language', async () => {
  await withHarness(async (harness) => {
    await writeFile(harness, { path: 'README.md', content: '# Title\n' });
    await writeFile(harness, {
      path: 'package-lock.json',
      content: '{}\n',
      toolCallId: 'w2',
    });
    assert.equal(harness.requests.length, 0);
    assert.deepEqual(harness.statuses, []);
  });
});

test('skips an edit that adds no lines', async () => {
  await withHarness(async (harness) => {
    const path = 'src/example.ts';
    mkdirSync(join(harness.cwd, 'src'), { recursive: true });
    writeFileSync(join(harness.cwd, path), 'const a = 1;\n');

    callTool(harness, 'edit', 'e1', {
      path,
      edits: [
        { oldText: 'const a = 1;\nconst b = 2;\n', newText: 'const a = 1;\n' },
      ],
    });
    await finishTool(harness, 'edit', 'e1', path);
    assert.equal(harness.requests.length, 0);
  });
});

test('skips a file outside the working directory', async () => {
  await withHarness(async (harness) => {
    const outside = resolve(harness.cwd, '..', 'elsewhere.ts');
    callTool(harness, 'write', 'w1', {
      path: outside,
      content: 'const a = 1;\n',
    });
    await finishTool(harness, 'write', 'w1', outside);
    assert.equal(harness.requests.length, 0);
  });
});

test('sends the project-relative path however the model spelled it', async () => {
  await withHarness(async (harness) => {
    harness.transport = answering(0.95);
    await writeFile(harness, { path: join(harness.cwd, 'src/example.ts') });
    assert.ok(harness.pullCodeNotes());
    await writeFile(harness, {
      path: './src/example.ts',
      toolCallId: 'w2',
      content: 'const b = 2;\n',
    });

    assert.equal(sentPath(harness.requests[0]), join('src', 'example.ts'));
    assert.equal(sentPath(harness.requests[1]), join('src', 'example.ts'));
    assert.equal(harness.pullCodeNotes(), undefined);
  });
});

test('makes no request once the run is already aborted', async () => {
  await withHarness(async (harness) => {
    const controller = new AbortController();
    controller.abort();
    harness.signal = controller.signal;
    await writeFile(harness);
    assert.equal(harness.requests.length, 0);
    assert.equal(harness.guardState.calls, 0);
  });
});

test('passes the run signal and does not count an Escape as a failure', async () => {
  await withHarness(async (harness) => {
    for (let index = 0; index < 4; index += 1) {
      const controller = new AbortController();
      harness.signal = controller.signal;
      harness.transport = async (request) => {
        assert.equal(request.signal?.aborted, false);
        controller.abort();
        assert.equal(request.signal?.aborted, true);
        throw new Error('aborted');
      };
      await writeFile(harness, { toolCallId: `w${String(index)}` });
    }

    assert.equal(harness.requests.length, 4);
    assert.equal(shouldCallJev(harness.guardState), true);
    assert.equal(guardStatus(harness.guardState), JEV_STATUS.ready);
  });
});

test('pauses on a rate limit until the next idle prompt', async () => {
  await withHarness(async (harness) => {
    harness.transport = async () => ({ status: 429, text: '' });
    await writeFile(harness, { toolCallId: 'w1' });
    await writeFile(harness, { toolCallId: 'w2' });

    assert.equal(harness.requests.length, 1);
    assert.equal(harness.statuses.at(-1), JEV_STATUS.rateLimited);
    assert.equal(harness.guardState.transientFailures, 0);

    input(harness, 'interactive', 'steer');
    await writeFile(harness, { toolCallId: 'w3' });
    assert.equal(harness.requests.length, 1);

    input(harness, 'interactive');
    harness.transport = answering(0.1);
    await writeFile(harness, { toolCallId: 'w4' });
    assert.equal(harness.requests.length, 2);
    assert.equal(guardStatus(harness.guardState), JEV_STATUS.ready);
  });
});

test('stops calling after three transient failures, and the screen re-arms it', async () => {
  await withHarness(async (harness) => {
    harness.transport = async () => {
      throw new Error('offline');
    };

    for (let index = 0; index < 5; index += 1) {
      await writeFile(harness, { toolCallId: `w${String(index)}` });
    }

    assert.equal(harness.requests.length, 3);
    assert.equal(shouldCallJev(harness.guardState), false);
    assert.equal(guardStatus(harness.guardState), JEV_STATUS.unavailable);

    resetJevGuard(harness.guardState);
    assert.equal(shouldCallJev(harness.guardState), true);
    assert.equal(guardStatus(harness.guardState), JEV_STATUS.ready);
  });
});

test('stops at the first quota failure and reports it', async () => {
  await withHarness(async (harness) => {
    harness.transport = async () => ({ status: 402, text: '' });

    await writeFile(harness, { toolCallId: 'w1' });
    await writeFile(harness, { toolCallId: 'w2' });

    assert.equal(harness.requests.length, 1);
    assert.equal(guardStatus(harness.guardState), JEV_STATUS.quota);
    assert.equal(harness.statuses.at(-1), JEV_STATUS.quota);
  });
});

test('does not repeat the same rule on the same file twice in a turn', async () => {
  await withHarness(async (harness) => {
    harness.transport = answering(0.95);

    await writeFile(harness, { toolCallId: 'w1' });
    assert.ok(harness.pullCodeNotes());
    await writeFile(harness, { toolCallId: 'w2' });
    assert.equal(harness.pullCodeNotes(), undefined);

    input(harness, 'interactive');
    await writeFile(harness, { toolCallId: 'w3' });
    assert.ok(harness.pullCodeNotes());
  });
});

test('does not re-arm on a message typed while the run is active', async () => {
  await withHarness(async (harness) => {
    harness.transport = answering(0.95);

    await writeFile(harness, { toolCallId: 'w1' });
    assert.ok(harness.pullCodeNotes());
    input(harness, 'interactive', 'steer');
    input(harness, 'interactive', 'followUp');
    await writeFile(harness, { toolCallId: 'w2' });
    assert.equal(harness.pullCodeNotes(), undefined);
  });
});

test('does not re-arm on extension-sourced input', async () => {
  await withHarness(async (harness) => {
    harness.transport = answering(0.95);

    await writeFile(harness, { toolCallId: 'w1' });
    assert.ok(harness.pullCodeNotes());
    input(harness, 'extension');
    await writeFile(harness, { toolCallId: 'w2' });
    assert.equal(harness.pullCodeNotes(), undefined);
  });
});

test('forgets a call that never produced a result when the turn ends', async () => {
  await withHarness(async (harness) => {
    callTool(harness, 'write', 'blocked', {
      path: 'src/example.ts',
      content: 'const a = 1;\n',
    });
    assert.equal(harness.guardState.pending.size, 1);

    handlerOf(harness, 'turn_end')({} as never, harness.ctx as never);
    assert.equal(harness.guardState.pending.size, 0);
  });
});

test('starts a new session from zero calls and empty turn memory', async () => {
  await withHarness(async (harness) => {
    harness.transport = answering(0.95);
    await writeFile(harness, { toolCallId: 'w1' });
    callTool(harness, 'write', 'w2', {
      path: 'src/other.ts',
      content: 'const b = 2;\n',
    });
    assert.equal(harness.guardState.calls, 1);

    resetJevSession(harness.guardState);
    assert.equal(harness.guardState.calls, 0);
    assert.equal(harness.guardState.pending.size, 0);
    assert.equal(harness.guardState.notedThisTurn.size, 0);
  });
});

test('skips a file that is too large for the state budget', async () => {
  await withHarness(async (harness) => {
    await writeFile(harness, {
      content: 'x'.repeat(70_000),
      path: 'src/huge.ts',
    });
    assert.equal(harness.requests.length, 0);
    assert.deepEqual(harness.statuses, []);
  });
});

async function workflowResult(
  harness: Harness,
  {
    toolName,
    input: toolInput,
    details,
    isError = false,
  }: {
    toolName: string;
    input: Record<string, unknown>;
    details: unknown;
    isError?: boolean;
  },
): Promise<unknown> {
  const outcome = handlerOf(harness, 'tool_result')(
    {
      toolName,
      toolCallId: 'workflow',
      input: toolInput,
      details,
      isError,
      content: [],
    } as never,
    harness.ctx as never,
  );
  await harness.guardState.queue.drain();
  return outcome;
}

const askInput = {
  questions: [
    {
      id: 'scope',
      prompt: 'Choose a scope',
      options: [
        { value: 'small', label: 'Small' },
        { value: 'large', label: 'Large' },
      ],
      recommendationIndex: 0,
    },
  ],
};
const doneItems = [
  { id: 'implementation', content: 'Implement behavior', status: 'completed' },
];
const boardInput = {
  action: 'update',
  patches: [{ id: 'implementation', status: 'completed' }],
};

test('does not review questionnaire wording unless it is enabled', async () => {
  await withHarness(async (harness) => {
    await workflowResult(harness, {
      toolName: 'sideroom_ask',
      input: askInput,
      details: { cancelled: false },
    });
    assert.equal(harness.requests.length, 0);
  });
});

test('drops a buffered note when a file it was built from changes', async () => {
  await withHarness(async (harness) => {
    const testPath = join(harness.cwd, 'src/example.test.ts');
    mkdirSync(dirname(testPath), { recursive: true });
    writeFileSync(testPath, "import './example';");
    harness.transport = async () => ({
      status: 200,
      text: '{"answers":{"would-reject":{"noul":0.9},"test-quality":{"noul":0.95}}}',
    });

    await writeFile(harness);
    assert.equal(harness.hasPendingCodeNotes(), true);

    harness.transport = async () => ({ status: 200, text: '{"answers":{}}' });
    await writeFile(harness, {
      path: 'src/example.test.ts',
      content: "import './example';\nexport const extra = true;",
      toolCallId: 'w2',
    });

    assert.equal(harness.hasPendingCodeNotes(), false);
  });
});

test('reviews successful questionnaires without sending user answers or changing their result', async () => {
  await withHarness(async (harness) => {
    enableQuestionReview(harness);
    harness.transport = async () => ({
      status: 200,
      text: '{"answers":{"would-reject":{"noul":0.9},"question-options":{"noul":0.95}}}',
    });
    const returned = await workflowResult(harness, {
      toolName: 'sideroom_ask',
      input: askInput,
      details: { cancelled: false, answers: ['private response'] },
    });
    assert.equal(returned, undefined);
    assert.equal(harness.requests.length, 1);
    assert.equal(harness.guardState.calls, 1);
    assert.match(harness.notes[0] ?? '', /question-options/);
    assert.doesNotMatch(harness.requests[0]?.body ?? '', /private response/);
    await workflowResult(harness, {
      toolName: 'sideroom_ask',
      input: askInput,
      details: { cancelled: false },
    });
    assert.equal(harness.notes.length, 1);
    await workflowResult(harness, {
      toolName: 'sideroom_ask',
      input: askInput,
      details: { cancelled: true },
    });
    assert.equal(harness.requests.length, 2);
  });
});

test('workflow reviews share the missing-key, cancellation and quota policies', async () => {
  await withHarness(async (harness) => {
    harness.apiKey = undefined;
    await workflowResult(harness, {
      toolName: 'sideroom_ask',
      input: askInput,
      details: { cancelled: false },
    });
    assert.equal(harness.requests.length, 0);
    harness.apiKey = 'test-key';
    harness.signal = AbortSignal.abort();
    await workflowResult(harness, {
      toolName: 'sideroom_ask',
      input: askInput,
      details: { cancelled: false },
    });
    assert.equal(harness.requests.length, 0);
    harness.signal = undefined;
    harness.transport = async () => ({ status: 402, text: '' });
    await workflowResult(harness, {
      toolName: 'sideroom_ask',
      input: askInput,
      details: { cancelled: false },
    });
    await writeFile(harness);
    assert.equal(harness.requests.length, 1);
    assert.equal(guardStatus(harness.guardState), JEV_STATUS.quota);
  });
});

test('does not treat another directory or extra arguments as the project check', async () => {
  await withHarness(async (harness) => {
    writeFileSync(
      join(harness.cwd, 'package.json'),
      '{"scripts":{"check":"true"}}',
    );
    await workflowResult(harness, {
      toolName: 'bash',
      input: { command: 'cd site && npm run check' },
      details: {},
    });
    await workflowResult(harness, {
      toolName: 'bash',
      input: { command: 'npm run check -- --help' },
      details: {},
      isError: true,
    });
    assert.equal(harness.guardState.evidence.checks, 'unknown');
  });
});

test('reviews completed tasks against bounded source and check status, excluding command output', async () => {
  await withHarness(async (harness) => {
    await writeFile(harness);
    writeFileSync(
      join(harness.cwd, 'package.json'),
      '{"scripts":{"check":"node check.js"}}',
    );
    await workflowResult(harness, {
      toolName: 'bash',
      input: { command: 'npm run check' },
      details: { output: 'private logs' },
      isError: true,
    });
    harness.transport = async () => ({
      status: 200,
      text: '{"answers":{"would-reject":{"noul":0.9},"board-completion":{"noul":0.95}}}',
    });
    await workflowResult(harness, {
      toolName: 'sideroom_todo',
      input: boardInput,
      details: { items: doneItems },
    });
    assert.equal(harness.requests.length, 2);
    const request = JSON.parse(harness.requests[1]?.body ?? '{}');
    assert.equal(request.state.evidence.checks, 'failed');
    assert.equal(request.state.evidence.files.length, 1);
    assert.doesNotMatch(
      harness.requests[1]?.body ?? '',
      /private logs|npm run check/,
    );
    assert.match(harness.pullCodeNotes() ?? '', /board-completion/);
    await workflowResult(harness, {
      toolName: 'sideroom_todo',
      input: boardInput,
      details: { items: doneItems },
    });
    assert.equal(harness.requests.length, 2);
    input(harness, 'interactive');
    await workflowResult(harness, {
      toolName: 'sideroom_todo',
      input: boardInput,
      details: { items: doneItems },
    });
    assert.equal(harness.requests.length, 2);
  });
});

test('deletion-only edits invalidate cached file evidence and passed checks without a request', async () => {
  await withHarness(async (harness) => {
    await writeFile(harness);
    harness.guardState.evidence.checks = 'passed';
    callTool(harness, 'edit', 'remove', {
      path: 'src/example.ts',
      edits: [{ oldText: 'const removed = true;', newText: '' }],
    });
    await finishTool(harness, 'edit', 'remove', 'src/example.ts');
    assert.equal(harness.guardState.evidence.files.size, 0);
    assert.equal(harness.guardState.evidence.checks, 'stale');
    assert.equal(harness.requests.length, 1);
  });
});

test('does not await HTTP in tool_result and collects the result at settle', async () => {
  await withHarness(async (harness) => {
    enableQuestionReview(harness);
    let release: () => void = () => { throw new Error('response gate missing'); };
    const pending = new Promise<void>((resolve) => { release = resolve; });
    harness.transport = async () => {
      await pending;
      return {
        status: 200,
        text: '{"answers":{"would-reject":{"noul":0.9},"question-options":{"noul":0.95}}}',
      };
    };
    const outcome = handlerOf(harness, 'tool_result')({
      toolName: 'sideroom_ask', toolCallId: 'ask', input: askInput,
      details: { cancelled: false }, isError: false,
    } as never, harness.ctx as never);
    assert.equal(outcome, undefined);
    await Promise.resolve();
    assert.equal(harness.requests.length, 1);
    assert.equal(harness.notes.length, 0);
    const boundary = handlerOf(harness, 'agent_before_settle')({
      outcome: 'completed', continue: false, context: { pendingMessages: [] },
    } as never, harness.ctx as never);
    release();
    await boundary;
    assert.equal(harness.notes.length, 1);
  });
});

test('a session reset discards a late HTTP result even when transport ignores cancellation', async () => {
  await withHarness(async (harness) => {
    enableQuestionReview(harness);
    let release: () => void = () => { throw new Error('response gate missing'); };
    const pending = new Promise<void>((resolve) => { release = resolve; });
    harness.transport = async () => {
      await pending;
      return {
        status: 200,
        text: '{"answers":{"would-reject":{"noul":0.9},"question-options":{"noul":0.95}}}',
      };
    };
    handlerOf(harness, 'tool_result')({
      toolName: 'sideroom_ask', toolCallId: 'ask', input: askInput,
      details: { cancelled: false }, isError: false,
    } as never, harness.ctx as never);
    await Promise.resolve();
    assert.equal(harness.requests.length, 1);
    resetJevSession(harness.guardState);
    assert.equal(harness.requests[0]?.signal?.aborted, true);
    release();
    await harness.guardState.queue.drain();
    assert.deepEqual(harness.notes, []);
    assert.equal(harness.guardState.calls, 0);
  });
});

test('superseding a file review cancels the old response and keeps surviving added lines', async () => {
  await withHarness(async (harness) => {
    let release: () => void = () => { throw new Error('response gate missing'); };
    const pending = new Promise<void>((resolve) => { release = resolve; });
    let requestNumber = 0;
    harness.transport = async () => {
      requestNumber += 1;
      if (requestNumber === 1) {
        await pending;
        return { status: 200, text: '{"answers":{"guard-clauses":{"noul":0.99}}}' };
      }
      return { status: 200, text: '{"answers":{}}' };
    };
    const path = 'app.ts';
    const first = 'export const first = 1;\n';
    callTool(harness, 'write', 'first', { path, content: first });
    writeFileSync(join(harness.cwd, path), first);
    handlerOf(harness, 'tool_result')({ toolName: 'write', toolCallId: 'first', input: { path }, isError: false } as never, harness.ctx as never);
    await Promise.resolve();
    const second = first + 'export const second = 2;\n';
    callTool(harness, 'write', 'second', { path, content: second });
    writeFileSync(join(harness.cwd, path), second);
    handlerOf(harness, 'tool_result')({ toolName: 'write', toolCallId: 'second', input: { path }, isError: false } as never, harness.ctx as never);
    assert.equal(harness.requests[0]?.signal?.aborted, true);
    release();
    await harness.guardState.queue.drain();
    assert.deepEqual(harness.notes, []);
    assert.equal(harness.requests.length, 2);
    const latest = JSON.parse(harness.requests[1]?.body ?? '{}') as { state: { change: { addedLines: string[] } } };
    assert.deepEqual(latest.state.change.addedLines, ['export const first = 1;', 'export const second = 2;']);
  });
});

test('suppresses findings when the global review gate stays below threshold', async () => {
  await withHarness(async (harness) => {
    harness.transport = answering(0.99, 0.4);
    await writeFile(harness);
    assert.equal(harness.requests.length, 1);
    assert.equal(harness.pullCodeNotes(), undefined);
  });
});

test('caps buffered code notes to maxNotes sorted by probability descending', async () => {
  await withHarness(async (harness) => {
    harness.settings = {
      ...DEFAULT_SIDEROOM_SETTINGS,
      jev: { ...DEFAULT_SIDEROOM_SETTINGS.jev, maxNotes: 2 },
    };
    const responses = [
      '{"model":"jev-1.13.0","answers":{"would-reject":{"noul":0.9},"guard-clauses":{"noul":0.82},"fail-fast":{"noul":0.95}}}',
      '{"model":"jev-1.13.0","answers":{"would-reject":{"noul":0.9},"immutability":{"noul":0.91}}}',
    ];
    let index = 0;
    harness.transport = async () => ({
      status: 200,
      text: responses[index++] ?? '{"answers":{}}',
    });

    await writeFile(harness, { path: 'src/a.ts', toolCallId: 'w1' });
    await writeFile(harness, { path: 'src/b.ts', toolCallId: 'w2' });

    const pulled = harness.pullCodeNotes() ?? '';
    const failFastIndex = pulled.indexOf('[fail-fast]');
    const immutabilityIndex = pulled.indexOf('[immutability]');
    assert.ok(failFastIndex > 0);
    assert.ok(immutabilityIndex > failFastIndex);
    assert.doesNotMatch(pulled, /\[guard-clauses\]/);
  });
});

test('clears stale buffered notes when a file is re-edited before delivery', async () => {
  await withHarness(async (harness) => {
    harness.transport = answering(0.95);
    await writeFile(harness, {
      path: 'src/example.ts',
      content: 'const a = 1;\n',
      toolCallId: 'w1',
    });
    assert.equal(harness.hasPendingCodeNotes(), true);

    harness.transport = answering(0.2);
    await writeFile(harness, {
      path: 'src/example.ts',
      content: 'const a = 1;\nconst b = 2;\n',
      toolCallId: 'w2',
    });
    assert.equal(harness.hasPendingCodeNotes(), false);
    assert.equal(harness.pullCodeNotes(), undefined);
  });
});

test('never sends sensitive or hidden edited files to Jev', async () => {
  await withHarness(async (harness) => {
    await writeFile(harness, { path: '.env.ts', toolCallId: 'w1' });
    await writeFile(harness, { path: 'src/secret.ts', toolCallId: 'w2' });
    await writeFile(harness, { path: '.hidden/app.ts', toolCallId: 'w3' });
    assert.equal(harness.requests.length, 0);
    assert.deepEqual(harness.statuses, []);
  });
});

test('recovers automatically from an auth halt when the API key changes', async () => {
  await withHarness(async (harness) => {
    harness.transport = async () => ({ status: 401, text: '' });
    await writeFile(harness, { toolCallId: 'w1' });
    assert.equal(guardStatus(harness.guardState), JEV_STATUS.auth);

    await writeFile(harness, { toolCallId: 'w2' });
    assert.equal(harness.requests.length, 1);

    harness.apiKey = 'rotated-key';
    harness.transport = answering(0.95);
    await writeFile(harness, { toolCallId: 'w3' });
    assert.equal(harness.requests.length, 2);
    assert.equal(guardStatus(harness.guardState), JEV_STATUS.ready);
    assert.ok(harness.pullCodeNotes());
  });
});

test('mutes low-acceptance rules across turns when calibration is enabled', async () => {
  await withHarness(async (harness) => {
    harness.settings = {
      ...DEFAULT_SIDEROOM_SETTINGS,
      jev: { ...DEFAULT_SIDEROOM_SETTINGS.jev, calibrate: true },
    };
    harness.transport = answering(0.95);

    for (let turn = 0; turn < 10; turn += 1) {
      input(harness, 'interactive');
      await writeFile(harness, {
        path: `src/file-${String(turn)}.ts`,
        toolCallId: `w${String(turn)}`,
      });
      assert.ok(harness.pullCodeNotes());
    }

    input(harness, 'interactive');
    await writeFile(harness, { path: 'src/file-10.ts', toolCallId: 'w10' });
    assert.equal(harness.hasPendingCodeNotes(), false);
    assert.equal(harness.pullCodeNotes(), undefined);
  });
});

test('observes PowerShell check runs for workflow evidence', async () => {
  await withHarness(async (harness) => {
    writeFileSync(
      join(harness.cwd, 'package.json'),
      '{"scripts":{"check":"node check.js"}}',
    );
    callTool(harness, 'powershell', 'ps1', { command: 'npm run check' });
    await workflowResult(harness, {
      toolName: 'powershell',
      input: { command: 'npm run check' },
      details: {},
      isError: true,
    });
    assert.equal(harness.guardState.evidence.checks, 'failed');
  });
});
