import assert from 'node:assert/strict';
import test from 'node:test';
import {
  type AgentBeforeSettleEvent,
  type AgentBeforeSettleEventResult,
  createEventBus,
  type ExtensionAPI,
  type ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import registerExplain from '../explain/index.ts';
import {
  createReviewState,
  REVIEW_STEER_TYPE,
  registerReviewGuard,
} from '../guidelines/review.ts';
import {
  DEFAULT_SIDEROOM_SETTINGS,
  type SideroomSettings,
} from './config.ts';
import { REVIEW_NOTE_EVENT } from './review-note.ts';
import {
  registerSettleGuard,
  registerSettleWait,
  SETTLE_PRIORITY,
  withHiddenSteer,
} from './settle.ts';

type Handler = (event: never, ctx: ExtensionContext) => unknown;
type Stage = 'review' | 'explain' | 'secondary';

const BEFORE_SETTLE_EVENT = 'agent_before_settle';
const SETTLE_WAIT_CHANNEL = 'sideroom:settle-wait';
const SETTLE_PRIORITY_CHANNEL = 'sideroom:settle-priority';
const SECONDARY_STEER_TYPE = 'sideroom-secondary-steer';
const SECONDARY_PRIORITY = 1;
const WAITS_PER_ACCEPTED_BOUNDARY = 2;

const EARLIER_ENTRY = {
  type: 'custom_message',
  customType: 'other-extension',
  content: 'context',
  display: false,
} as const;

function harness(
  order: readonly Stage[],
  hasTests = false,
  settings: SideroomSettings = DEFAULT_SIDEROOM_SETTINGS,
) {
  const bus = createEventBus();
  const handlers = new Map<string, Handler[]>();
  const review = createReviewState();
  const secondary = { armed: false, steers: 0 };
  let pendingMessages = false;
  const ctx = {
    cwd: '/work',
    mode: 'tui',
    hasPendingMessages: () => pendingMessages,
  } as ExtensionContext;
  const steers: string[] = [];
  const contents: string[] = [];

  for (const stage of order) {
    const pi = {
      on(name: string, handler: Handler) {
        handlers.set(name, [...(handlers.get(name) ?? []), handler]);
      },
      events: {
        on: (name: string, handler: (payload: unknown) => void) =>
          bus.on(name, handler),
        emit: (name: string, payload: unknown) => bus.emit(name, payload),
      },
      sendMessage() {
        assert.fail('settle steers must use boundary entries');
      },
    } as unknown as ExtensionAPI;
    if (stage === 'review') {
      registerReviewGuard(pi, review, {
        loadSettings: () => settings,
        hasTestSetup: () => hasTests,
      });
    }
    if (stage === 'secondary') {
      registerSettleGuard(pi, {
        priority: SECONDARY_PRIORITY,
        pending: () => secondary.armed && secondary.steers < 1,
        handle: (event) => {
          if (!secondary.armed || secondary.steers >= 1) {
            return;
          }
          secondary.armed = false;
          secondary.steers += 1;
          return withHiddenSteer({
            event,
            customType: SECONDARY_STEER_TYPE,
            content: 'Secondary follow-up.',
          });
        },
      });
    }
    if (stage === 'explain') {
      registerExplain(pi);
    }
  }
  function emit(name: string, event: unknown): void {
    for (const handler of handlers.get(name) ?? []) {
      handler(event as never, ctx);
    }
  }
  function mutate(path = 'src/app.ts'): void {
    emit('tool_result', {
      toolName: 'write',
      toolCallId: path,
      input: { path },
      isError: false,
    });
  }
  async function settle(overrides: Partial<AgentBeforeSettleEvent> = {}) {
    let event = {
      type: 'agent_before_settle',
      outcome: 'completed',
      continue: false,
      entries: [EARLIER_ENTRY],
      context: { pendingMessages: [] },
      ...overrides,
    } as AgentBeforeSettleEvent;
    for (const handler of handlers.get('agent_before_settle') ?? []) {
      const result = (await handler(event as never, ctx)) as
        | AgentBeforeSettleEventResult
        | undefined;
      event = {
        ...event,
        entries: result?.entries ?? event.entries,
        continue: result?.continue ?? event.continue,
      };
    }
    assert.deepEqual(event.entries[0], EARLIER_ENTRY);
    const types = event.entries.slice(1).map((entry) => {
      assert.equal(entry.type, 'custom_message');
      if (entry.type === 'custom_message') {
        contents.push(String(entry.content));
      }
      return entry.type === 'custom_message' ? entry.customType : '';
    });
    assert.ok(
      types.length <= 1,
      'at most one necessary stage may steer per boundary',
    );
    steers.push(...types);
    return types;
  }
  function addWait(wait: () => Promise<void>) {
    registerSettleWait(
      {
        events: {
          on: (name: string, handler: (payload: unknown) => void) =>
            bus.on(name, handler),
          emit: (name: string, payload: unknown) => bus.emit(name, payload),
        },
        on(name: string, handler: Handler) {
          handlers.set(name, [...(handlers.get(name) ?? []), handler]);
        },
      } as unknown as ExtensionAPI,
      wait,
    );
  }
  return {
    review,
    secondary,
    bus,
    steers,
    contents,
    emit,
    mutate,
    settle,
    addWait,
    setPendingMessages: (pending: boolean) => {
      pendingMessages = pending;
    },
  };
}

const ORDERS: readonly (readonly Stage[])[] = [
  ['review', 'explain'],
  ['explain', 'review'],
];

for (const order of ORDERS) {
  test(`reviews without a walkthrough continuation with ${order.join(', ')}`, async () => {
    const run = harness(order);
    for (let index = 0; index < 5; index += 1) {
      run.mutate(`src/file-${index}.ts`);
    }
    assert.deepEqual(await run.settle({ continue: true }), []);
    assert.equal(run.review.steeredThisTurn, false);
    assert.deepEqual(await run.settle(), [REVIEW_STEER_TYPE]);
    assert.deepEqual(await run.settle(), []);
    assert.deepEqual(run.steers, [REVIEW_STEER_TYPE]);
  });

  test(`reviews late semantic notes without a walkthrough continuation with ${order.join(', ')}`, async () => {
    const run = harness(order);
    for (let index = 0; index < 5; index += 1) {
      run.mutate(`src/file-${index}.ts`);
    }
    assert.deepEqual(await run.settle(), [REVIEW_STEER_TYPE]);
    assert.deepEqual(await run.settle(), []);
    run.mutate();
    run.bus.emit(REVIEW_NOTE_EVENT, { text: 'late semantic finding' });
    assert.deepEqual(await run.settle(), [REVIEW_STEER_TYPE]);
    assert.deepEqual(await run.settle(), []);
  });
}

test('sessions sharing the module keep their priorities isolated on separate Pi buses', async () => {
  const active = harness(['review', 'explain']);
  const other = harness(['explain']);
  for (let index = 0; index < 5; index += 1) {
    active.mutate(`src/file-${index}.ts`);
    other.mutate(`src/file-${index}.ts`);
  }
  assert.deepEqual(await other.settle(), []);
  assert.deepEqual(await active.settle(), [REVIEW_STEER_TYPE]);
});

for (const stages of [
  ['review', 'secondary'],
  ['secondary', 'review'],
] as const) {
  test(`runs higher-priority review before a lower-priority settle guard with ${stages.join(', ')}`, async () => {
    const run = harness(stages);
    for (let index = 0; index < 5; index += 1) {
      run.mutate(`src/file-${index}.ts`);
    }
    run.secondary.armed = true;
    assert.deepEqual(await run.settle({ outcome: 'aborted' }), []);
    assert.deepEqual(
      await run.settle({ context: { pendingMessages: [{}] } } as never),
      [],
    );
    assert.equal(run.secondary.steers, 0);
    assert.deepEqual(await run.settle(), [REVIEW_STEER_TYPE]);
    assert.equal(run.secondary.steers, 0);
    assert.deepEqual(await run.settle(), [SECONDARY_STEER_TYPE]);
    assert.equal(run.secondary.steers, 1);
    assert.deepEqual(await run.settle(), []);
  });
}

test('waits for background semantic notes before selecting review even when registered last', async () => {
  const run = harness(['explain', 'review']);
  let release: () => void = () => {
    throw new Error('wait gate missing');
  };
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let delivered = false;
  run.addWait(async () => {
    await pending;
    if (!delivered) {
      delivered = true;
      run.bus.emit(REVIEW_NOTE_EVENT, { text: 'background finding' });
    }
  });
  const boundary = run.settle();
  assert.deepEqual(run.steers, []);
  release();
  assert.deepEqual(await boundary, [REVIEW_STEER_TYPE]);
  assert.match(run.contents.join('\n'), /background finding/);
  assert.deepEqual(await run.settle(), []);
});

test('postpones review without spending its budget when user input arrives during the background wait', async () => {
  const run = harness(['review']);
  for (let index = 0; index < 5; index += 1) {
    run.mutate(`src/file-${index}.ts`);
  }
  let release: () => void = () => {
    throw new Error('wait gate missing');
  };
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  run.addWait(() => pending);
  const boundary = run.settle();
  run.setPendingMessages(true);
  release();
  assert.deepEqual(await boundary, []);
  assert.equal(run.review.steeredThisTurn, false);
  run.setPendingMessages(false);
  assert.deepEqual(await run.settle(), [REVIEW_STEER_TYPE]);
});

interface SettleRig {
  readonly pi: ExtensionAPI;
  readonly bus: ReturnType<typeof createEventBus>;
  readonly handlers: Map<string, Handler[]>;
  readonly ctx: ExtensionContext;
}

function createSettleRig(): SettleRig {
  const bus = createEventBus();
  const handlers = new Map<string, Handler[]>();
  const pi = {
    on(name: string, handler: Handler) {
      handlers.set(name, [...(handlers.get(name) ?? []), handler]);
    },
    events: {
      on: (name: string, handler: (payload: unknown) => void) =>
        bus.on(name, handler),
      emit: (name: string, payload: unknown) => bus.emit(name, payload),
    },
  } as unknown as ExtensionAPI;
  const ctx = {
    cwd: '/work',
    mode: 'tui',
    hasPendingMessages: () => false,
  } as ExtensionContext;
  return { pi, bus, handlers, ctx };
}

async function runBoundary(
  rig: SettleRig,
  overrides: Partial<AgentBeforeSettleEvent> = {},
): Promise<AgentBeforeSettleEventResult | undefined> {
  const event = {
    type: 'agent_before_settle',
    outcome: 'completed',
    continue: false,
    entries: [],
    context: { pendingMessages: [] },
    ...overrides,
  } as AgentBeforeSettleEvent;
  let offeredContinuation: AgentBeforeSettleEventResult | undefined;
  for (const handler of rig.handlers.get(BEFORE_SETTLE_EVENT) ?? []) {
    const stageContinuation = (await handler(event as never, rig.ctx)) as
      | AgentBeforeSettleEventResult
      | undefined;
    if (stageContinuation !== undefined) {
      offeredContinuation = stageContinuation;
    }
  }
  return offeredContinuation;
}

test('waits only on a boundary that accepts a steer', async () => {
  const rig = createSettleRig();
  let waitCount = 0;
  const observedWaitLists: unknown[][] = [];
  rig.bus.on(SETTLE_WAIT_CHANNEL, (payload) => {
    observedWaitLists.push([...(payload as { waits: unknown[] }).waits]);
  });
  registerSettleWait(rig.pi, async () => {
    waitCount += 1;
  });
  assert.deepEqual([...rig.handlers.keys()], [BEFORE_SETTLE_EVENT]);
  registerSettleGuard(rig.pi, {
    priority: SETTLE_PRIORITY.review,
    pending: () => true,
    handle: () => undefined,
  });
  await runBoundary(rig);
  assert.equal(waitCount, WAITS_PER_ACCEPTED_BOUNDARY);
  await runBoundary(rig, { outcome: 'aborted' });
  await runBoundary(rig, { continue: true });
  await runBoundary(rig, { context: { pendingMessages: [{}] } } as never);
  assert.equal(waitCount, WAITS_PER_ACCEPTED_BOUNDARY);
  assert.deepEqual(observedWaitLists, [[]]);
});

test('adds a guard priority only while the guard is pending', () => {
  const pendingRig = createSettleRig();
  registerSettleGuard(pendingRig.pi, {
    priority: SECONDARY_PRIORITY,
    pending: () => true,
    handle: () => undefined,
  });
  const pendingPriorities = new Set<number>();
  pendingRig.bus.emit(SETTLE_PRIORITY_CHANNEL, {
    ctx: pendingRig.ctx,
    priorities: pendingPriorities,
  });
  assert.deepEqual([...pendingPriorities], [SECONDARY_PRIORITY]);

  const idleRig = createSettleRig();
  registerSettleGuard(idleRig.pi, {
    priority: SECONDARY_PRIORITY,
    pending: () => false,
    handle: () => undefined,
  });
  const idlePriorities = new Set<number>();
  idleRig.bus.emit(SETTLE_PRIORITY_CHANNEL, {
    ctx: idleRig.ctx,
    priorities: idlePriorities,
  });
  assert.deepEqual([...idlePriorities], []);
});

test('leaves the boundary alone when the guard offers no continuation', async () => {
  const rig = createSettleRig();
  registerSettleGuard(rig.pi, {
    priority: SETTLE_PRIORITY.review,
    pending: () => true,
    handle: () => undefined,
  });
  assert.equal(await runBoundary(rig), undefined);
});

test('returns a declining continuation directly', async () => {
  const rig = createSettleRig();
  const declining: AgentBeforeSettleEventResult = { continue: false };
  registerSettleGuard(rig.pi, {
    priority: SETTLE_PRIORITY.review,
    pending: () => true,
    handle: () => declining,
  });
  assert.deepEqual(await runBoundary(rig), declining);
});
