import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { startsUserTurn } from '../shared/settle.ts';
import {
  createRulesState,
  registerRulesGuard,
  resetRulesState,
} from './guard.ts';

export default function registerRules(pi: ExtensionAPI): void {
  const state = createRulesState();
  registerRulesGuard(pi, state);

  pi.on('input', (event) => {
    if (startsUserTurn(event)) {
      resetRulesState(state);
    }
  });

  pi.on('session_start', () => {
    resetRulesState(state);
  });

  pi.on('session_compact', () => {
    resetRulesState(state);
  });
}
