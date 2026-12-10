import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

const RULES_STATUS_EVENT = 'sideroom:rules-status';

export interface OpenRuleNotes {
  readonly target: string;
  readonly rules: readonly string[];
}

export interface RulesStatus {
  readonly degradedRules: readonly string[];
  readonly openNotes: readonly OpenRuleNotes[];
}

interface RulesStatusRequest {
  status: RulesStatus | undefined;
}

export function registerRulesStatus(
  pi: ExtensionAPI,
  resolve: () => RulesStatus,
): void {
  pi.events.on(RULES_STATUS_EVENT, (payload) => {
    const request = payload as RulesStatusRequest;
    request.status = resolve();
  });
}

export function readRulesStatus(pi: ExtensionAPI): RulesStatus | undefined {
  const request: RulesStatusRequest = { status: undefined };
  pi.events.emit(RULES_STATUS_EVENT, request);
  return request.status;
}
