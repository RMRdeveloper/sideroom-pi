import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createEventBus,
  type ExtensionAPI,
} from '@earendil-works/pi-coding-agent';
import {
  readRulesStatus,
  registerRulesStatus,
  type RulesStatus,
} from './rules-status.ts';

function createEventApi(): ExtensionAPI {
  const bus = createEventBus();
  return {
    events: {
      on: (name: string, handler: (payload: unknown) => void) =>
        bus.on(name, handler),
      emit: (name: string, payload: unknown) => bus.emit(name, payload),
    },
  } as unknown as ExtensionAPI;
}

test('returns degraded rules and open mechanical notes from the registered provider', () => {
  const channels: string[] = [];
  const bus = createEventBus();
  const pi = {
    events: {
      on: (name: string, handler: (payload: unknown) => void) => {
        channels.push(name);
        bus.on(name, handler);
      },
      emit: (name: string, payload: unknown) => bus.emit(name, payload),
    },
  } as unknown as ExtensionAPI;
  const status: RulesStatus = {
    degradedRules: ['Explicit any'],
    openNotes: [{ target: 'src/app.ts', rules: ['Clear names', 'Debug artifacts'] }],
  };
  registerRulesStatus(pi, () => status);
  assert.deepEqual(channels, ['sideroom:rules-status']);
  assert.deepEqual(readRulesStatus(pi), status);
});

test('returns undefined when no rules status provider is registered', () => {
  const pi = createEventApi();
  assert.equal(readRulesStatus(pi), undefined);
});
