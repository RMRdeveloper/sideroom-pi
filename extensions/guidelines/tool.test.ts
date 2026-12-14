import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  createExtensionRuntime,
  type Extension,
  type ExtensionAPI,
  ExtensionRunner,
  type ModelRegistry,
  SessionManager,
  type ToolDefinition,
  type ToolResultEventResult,
} from '@earendil-works/pi-coding-agent';
import {
  GUIDELINE_SKILL_PATH,
  GUIDELINES_TOOL_NAME,
  languageGuideFor,
} from './catalog.ts';
import registerGuidelines from './index.ts';

type Handler = (event: never, ctx: never) => unknown;
interface LoadOptions {
  readonly id?: string;
  readonly signal?: AbortSignal;
}
interface DeliveryOptions {
  readonly id?: string;
  readonly isError?: boolean;
}

function harness() {
  const handlers = new Map<string, Handler[]>();
  let tool: ToolDefinition | undefined;
  registerGuidelines({
    on(name: string, handler: Handler) {
      handlers.set(name, [...(handlers.get(name) ?? []), handler]);
    },
    registerTool(registered: ToolDefinition) {
      tool = registered;
    },
    events: { on() {} },
    getActiveTools: () => [GUIDELINES_TOOL_NAME, 'edit', 'write'],
  } as unknown as ExtensionAPI);
  assert.ok(tool);
  const registered = tool;
  function emit(name: string, event: unknown = {}) {
    let outcome: unknown;
    for (const handler of handlers.get(name) ?? []) {
      outcome =
        handler(event as never, { cwd: '/target-project' } as never) ?? outcome;
    }
    return outcome;
  }
  async function load(path: string, { id = 'load', signal }: LoadOptions = {}) {
    return registered.execute(id, { path }, signal, undefined, {} as never);
  }
  function deliver(
    loaded: Awaited<ReturnType<typeof load>>,
    { id = 'load', isError = false }: DeliveryOptions = {},
  ) {
    emit('tool_result', {
      toolName: GUIDELINES_TOOL_NAME,
      toolCallId: id,
      input: { path: 'ignored.ts' },
      isError,
      ...loaded,
    });
    emit('tool_execution_end', {
      toolName: GUIDELINES_TOOL_NAME,
      toolCallId: id,
      isError,
      result: loaded,
    });
  }
  function blocked(path = 'new.ts', toolName = 'write') {
    return emit('tool_call', { toolName, input: { path } });
  }
  function finishRead(path: string): void {
    const text = readFileSync(path, 'utf8');
    emit('tool_result', {
      toolName: 'read',
      toolCallId: 'read',
      input: { path },
      isError: false,
    });
    emit('tool_execution_end', {
      toolName: 'read',
      toolCallId: 'read',
      isError: false,
      result: { content: [{ type: 'text', text }] },
    });
  }
  return { tool: registered, handlers, emit, load, deliver, blocked, finishRead };
}

test('registered tool authorizes only after complete delivery and reuses loaded guides', async () => {
  const gate = harness();
  assert.equal(gate.tool.name, GUIDELINES_TOOL_NAME);
  assert.equal(gate.tool.exposure, 'model-only');
  assert.match(gate.tool.description, /Before write or edit/);
  assert.match(gate.tool.description, /Reuse loaded guides/);
  assert.ok(gate.blocked());
  const loaded = await gate.load('new.ts');
  assert.ok(gate.blocked());
  gate.deliver(loaded);
  assert.equal(gate.blocked('another.tsx', 'edit'), undefined);
  assert.equal(gate.blocked('README.md'), undefined);
  assert.ok(gate.blocked('new.py'));
  gate.deliver(await gate.load('new.py'));
  assert.equal(gate.blocked('new.py'), undefined);
  assert.equal(gate.blocked(), undefined);
});

test('unsupported target loads only the skill and can combine with read for a language', async () => {
  const gate = harness();
  gate.deliver(await gate.load('README.md'));
  assert.equal(gate.blocked('README.md'), undefined);
  assert.ok(gate.blocked());
  const guide = languageGuideFor('new.ts');
  assert.ok(guide);
  gate.finishRead(guide);
  assert.equal(gate.blocked(), undefined);
});

test('read language loads can combine with a tool skill load', async () => {
  const gate = harness();
  const guide = languageGuideFor('new.ts');
  assert.ok(guide);
  gate.finishRead(guide);
  assert.ok(gate.blocked());
  gate.deliver(await gate.load('README.md'));
  assert.equal(gate.blocked(), undefined);
});

test('failed, shortened, missing or changed output never records even the skill', async () => {
  for (const failure of [
    'error',
    'shortened',
    'missing',
    'changed',
    'unissued',
  ]) {
    const gate = harness();
    const loaded = await gate.load('new.ts');
    if (failure === 'shortened') {
      loaded.content = loaded.content.map((part) =>
        part.type === 'text' ? { ...part, text: part.text.slice(0, -1) } : part,
      );
    }
    if (failure === 'missing') {
      loaded.content = loaded.content.slice(0, 1);
    }
    if (failure === 'changed') {
      loaded.content = [
        { type: 'text', text: 'Not a complete skill' },
        ...loaded.content.slice(1),
      ];
    }
    gate.deliver(loaded, {
      id: failure === 'unissued' ? 'other' : 'load',
      isError: failure === 'error',
    });
    assert.ok(gate.blocked(), failure);
    assert.ok(gate.blocked('other.py'), failure);
  }
});

test('validates final delivery after later tool_result handlers run', async () => {
  for (const change of ['none', 'shortened', 'error']) {
    const gate = harness();
    const loaded = await gate.load('new.ts');
    const laterHandler = (): ToolResultEventResult | undefined => {
      if (change === 'shortened') {
        return { content: [{ type: 'text', text: 'truncated' }] };
      }
      if (change === 'error') {
        return { isError: true };
      }
      return undefined;
    };
    gate.handlers.set('tool_result', [
      ...(gate.handlers.get('tool_result') ?? []),
      laterHandler,
    ]);

    const runner = new ExtensionRunner(
      [
        {
          path: 'guidelines-test',
          handlers: gate.handlers,
        } as unknown as Extension,
      ],
      createExtensionRuntime(),
      '/target-project',
      SessionManager.inMemory(),
      {} as ModelRegistry,
    );
    const finalResult = await runner.emitToolResult({
      type: 'tool_result',
      toolName: GUIDELINES_TOOL_NAME,
      toolCallId: 'load',
      input: { path: 'new.ts' },
      isError: false,
      ...loaded,
    });
    assert.ok(gate.blocked('other.py'), 'tool_result alone cannot authorize');
    await runner.emit({
      type: 'tool_execution_end',
      toolName: GUIDELINES_TOOL_NAME,
      toolCallId: 'load',
      isError: finalResult?.isError ?? false,
      result: finalResult ?? loaded,
    });
    assert.equal(gate.blocked() === undefined, change === 'none', change);
  }
});

test('nested delivery cannot authorize documents discarded by its caller', async () => {
  const gate = harness();
  const loaded = await gate.load('new.ts', { id: 'outer/1' });
  gate.emit('tool_execution_end', {
    toolName: GUIDELINES_TOOL_NAME,
    toolCallId: 'outer/1',
    parentToolCallId: 'outer',
    isError: false,
    result: loaded,
  });
  assert.ok(gate.blocked());
  assert.ok(gate.blocked('other.py'));
});

test('aborted execution does not create a successful load', async () => {
  const gate = harness();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    gate.load('new.ts', { id: 'aborted', signal: controller.signal }),
    /abort/i,
  );
  gate.emit('tool_result', {
    toolName: GUIDELINES_TOOL_NAME,
    toolCallId: 'aborted',
    isError: true,
    content: [],
  });
  assert.ok(gate.blocked('new.ts'));
});

for (const reset of ['session_start', 'session_compact']) {
  test(`${reset} clears loaded documents and pending deliveries`, async () => {
    const gate = harness();
    gate.deliver(await gate.load('new.ts'));
    assert.equal(gate.blocked(), undefined);
    const pending = await gate.load('new.ts', { id: 'pending' });
    gate.emit(reset, { systemPrompt: 'base' });
    assert.ok(gate.blocked());
    gate.deliver(pending, { id: 'pending' });
    assert.ok(gate.blocked('other.py'));
    gate.deliver(await gate.load('new.ts', { id: 'fresh' }), { id: 'fresh' });
    assert.equal(gate.blocked(), undefined);
  });
}

test('full reads still load the skill when the new tool is unused', () => {
  const gate = harness();
  gate.finishRead(GUIDELINE_SKILL_PATH);
  assert.equal(gate.blocked('README.md'), undefined);
});

test('a new prompt keeps loaded guides under the default ttl', async () => {
  const gate = harness();
  gate.deliver(await gate.load('new.ts'));
  assert.equal(gate.blocked(), undefined);

  gate.emit('before_agent_start', { systemPrompt: 'base' });

  assert.equal(gate.blocked(), undefined);
  assert.equal(gate.blocked('README.md'), undefined);
  assert.ok(gate.blocked('other.py'));
});

test('a read result does not authorize until its final delivery matches the file', async () => {
  const gate = harness();
  const path = GUIDELINE_SKILL_PATH;
  gate.emit('tool_result', {
    toolName: 'read',
    toolCallId: 'read',
    input: { path },
    isError: false,
    content: [{ type: 'text', text: readFileSync(path, 'utf8') }],
  });
  assert.ok(gate.blocked('other.py'), 'tool_result alone cannot authorize');

  const laterHandler = (): ToolResultEventResult => ({ isError: true });
  gate.handlers.set('tool_result', [
    ...(gate.handlers.get('tool_result') ?? []),
    laterHandler,
  ]);
  const runner = new ExtensionRunner(
    [{ path: 'guidelines-read', handlers: gate.handlers } as unknown as Extension],
    createExtensionRuntime(),
    '/target-project',
    SessionManager.inMemory(),
    {} as ModelRegistry,
  );
  const finalResult = await runner.emitToolResult({
    type: 'tool_result',
    toolName: 'read',
    toolCallId: 'transformed',
    input: { path },
    isError: false,
    content: [{ type: 'text', text: readFileSync(path, 'utf8') }],
    details: undefined,
  });
  await runner.emit({
    type: 'tool_execution_end',
    toolName: 'read',
    toolCallId: 'transformed',
    isError: finalResult?.isError ?? false,
    result: finalResult,
  });
  assert.ok(gate.blocked('other.py'), 'a later error cannot authorize');

  gate.emit('tool_result', {
    toolName: 'read',
    toolCallId: 'nested',
    parentToolCallId: 'outer',
    input: { path },
    isError: false,
  });
  gate.emit('tool_execution_end', {
    toolName: 'read',
    toolCallId: 'nested',
    parentToolCallId: 'outer',
    isError: false,
    result: { content: [{ type: 'text', text: readFileSync(path, 'utf8') }] },
  });
  assert.ok(gate.blocked('other.py'), 'a nested read cannot authorize');

  gate.finishRead(path);
  assert.equal(gate.blocked('README.md'), undefined);
});

test('additional languages deliver only missing complete documents', async () => {
  const gate = harness();
  const first = await gate.load('new.ts');
  gate.deliver(first);
  const additional = await gate.load('new.py', { id: 'python' });
  assert.deepEqual(additional.details, { paths: [languageGuideFor('new.py')] });
  assert.equal(additional.content.length, 1);
  assert.ok(gate.blocked('new.py'));
  gate.deliver(additional, { id: 'python' });
  assert.equal(gate.blocked('new.py'), undefined);
  const repeated = await gate.load('another.ts');
  assert.deepEqual(repeated.details, { paths: [] });
  assert.match(JSON.stringify(repeated.content), /already loaded/);
});

test('a shortened additional guide does not authorize that language', async () => {
  const gate = harness();
  gate.deliver(await gate.load('new.ts'));
  const additional = await gate.load('new.py', { id: 'python' });
  additional.content = [{ type: 'text', text: 'partial document' }];
  gate.deliver(additional, { id: 'python' });
  assert.ok(gate.blocked('new.py'));
  assert.equal(gate.blocked('new.ts'), undefined);
  gate.emit('session_compact');
  const reloaded = await gate.load('new.py');
  assert.deepEqual(reloaded.details, { paths: [GUIDELINE_SKILL_PATH, languageGuideFor('new.py')] });
});

test('respects guidelines.ttlTurns across turns while still resetting on compaction', async () => {
  const handlers = new Map<string, Handler[]>();
  let tool: ToolDefinition | undefined;
  registerGuidelines(
    {
      on(name: string, handler: Handler) {
        handlers.set(name, [...(handlers.get(name) ?? []), handler]);
      },
      registerTool(registered: ToolDefinition) {
        tool = registered;
      },
      events: { on() {} },
      getActiveTools: () => [GUIDELINES_TOOL_NAME, 'edit', 'write'],
    } as unknown as ExtensionAPI,
    {
      loadSettings: () => ({
        guidelines: { ttlTurns: 2 },
        review: {
          maxPasses: 2,
          skipWhenVerified: false,
          nonTrivialSourceLines: 15,
          unreviewedDiffLines: 80,
          unreviewedDiffFiles: 3,
        },
        jev: {
          endpoint: 'https://api.typesafe.ai/v1/systemone',
          model: 'jev-latest',
          cutoff: 0.8,
          gate: 0.6,
          maxNotes: 3,
          timeoutMs: 3000,
          maxRelatedFiles: 4,
          scanForConsumers: false,
          reviewQuestions: false,
          concurrency: 2,
          calibrate: false,
        },
      }),
    },
  );
  assert.ok(tool);
  const emit = (name: string, event: unknown = {}) => {
    let outcome: unknown;
    for (const handler of handlers.get(name) ?? []) {
      outcome =
        handler(event as never, { cwd: '/target-project' } as never) ?? outcome;
    }
    return outcome;
  };
  const loaded = await tool.execute(
    'ttl-1',
    { paths: ['a.ts', 'b.py'] },
    undefined,
    undefined,
    { cwd: '/target-project', isProjectTrusted: () => false } as never,
  );
  emit('tool_execution_end', {
    toolName: GUIDELINES_TOOL_NAME,
    toolCallId: 'ttl-1',
    isError: false,
    result: loaded,
  });
  assert.equal(emit('tool_call', { toolName: 'write', input: { path: 'a.ts' } }), undefined);
  assert.equal(emit('tool_call', { toolName: 'write', input: { path: 'b.py' } }), undefined);

  emit('before_agent_start', { systemPrompt: 'base' });
  assert.equal(emit('tool_call', { toolName: 'write', input: { path: 'a.ts' } }), undefined);

  emit('before_agent_start', { systemPrompt: 'base' });
  assert.ok(emit('tool_call', { toolName: 'write', input: { path: 'a.ts' } }));
});
