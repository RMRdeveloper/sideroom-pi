import assert from 'node:assert/strict';
import test from 'node:test';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import registerPersona from './index.ts';
import { PERSONA_PROMPT } from './prompt.ts';

test('registers only before_agent_start and appends the voice prompt idempotently', () => {
  const handlers = new Map<string, (event: { systemPrompt: string }) => { systemPrompt: string } | undefined>();
  let toolRegistrations = 0;

  const pi = {
    on(eventName: string, handler: (event: { systemPrompt: string }) => { systemPrompt: string } | undefined) {
      handlers.set(eventName, handler);
    },
    registerTool() {
      toolRegistrations += 1;
    },
  } as unknown as ExtensionAPI;

  registerPersona(pi);

  assert.deepEqual([...handlers.keys()], ['before_agent_start']);
  assert.equal(toolRegistrations, 0);

  const handler = handlers.get('before_agent_start');
  assert.ok(handler);

  const first = handler({ systemPrompt: 'Base.' });
  assert.deepEqual(first, { systemPrompt: `Base.\n\n${PERSONA_PROMPT}` });

  const second = handler({ systemPrompt: first.systemPrompt });
  assert.equal(second, undefined);
});
