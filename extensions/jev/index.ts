import {
  type ExtensionAPI,
  type ExtensionContext,
  getAgentDir,
} from '@earendil-works/pi-coding-agent';
import { loadSideroomSettings } from '../shared/config.ts';
import { createFetchTransport, type JevTransport } from './client.ts';
import {
  createJevGuardState,
  guardStatus,
  JEV_STATUS,
  type JevStatus,
  registerJevGuard,
  resetJevGuard,
  resetJevSession,
  syncKeyFingerprint,
} from './guard.ts';
import {
  clearStoredKey,
  configPathFor,
  resolveApiKey,
  storeApiKey,
} from './key.ts';
import {
  createJevKeyController,
  JEV_SHORTCUT,
  JEV_STATUS_KEY,
  statusLabel,
} from './ui.ts';

export default function registerJev(pi: ExtensionAPI): void {
  const configPath = configPathFor(getAgentDir());
  const readSettings = () => loadSideroomSettings(configPath);
  const guardState = createJevGuardState(
    () => readSettings().jev.concurrency,
  );

  const readKey = () => resolveApiKey(process.env, configPath);

  const currentStatus = (): JevStatus => {
    const key = readKey()?.key;
    syncKeyFingerprint(guardState, key);
    if (key === undefined) {
      return JEV_STATUS.noKey;
    }
    return guardStatus(guardState);
  };

  const publish = (status: JevStatus, ctx: ExtensionContext): void => {
    ctx.ui.setStatus(
      JEV_STATUS_KEY,
      statusLabel(status, guardState.lastModel, guardState.calls),
    );
  };

  const transport: JevTransport = (request) => {
    const { endpoint, timeoutMs } = readSettings().jev;
    return createFetchTransport({ endpoint, timeoutMs })(request);
  };

  const keyController = createJevKeyController({
    store: (apiKey) => {
      storeApiKey(configPath, apiKey);
    },
    clear: () => {
      clearStoredKey(configPath);
    },
    retry: () => {
      resetJevGuard(guardState);
    },
    origin: () => readKey()?.origin,
    usage: () => guardState.calls,
    status: () => currentStatus(),
    model: () => guardState.lastModel ?? readSettings().jev.model,
    thresholds: () => {
      const { cutoff, gate } = readSettings().jev;
      return { cutoff, gate };
    },
    mutedRules: () => {
      if (!readSettings().jev.calibrate) {
        return [];
      }
      return [...guardState.metrics.muted()].sort();
    },
    refresh: (ctx) => {
      publish(currentStatus(), ctx);
    },
  });

  registerJevGuard(pi, guardState, {
    apiKey: () => readKey()?.key,
    transport,
    loadSettings: readSettings,
    report: (status, ctx) => {
      publish(status, ctx);
    },
  });

  pi.on('session_start', (_event, ctx) => {
    resetJevSession(guardState);
    publish(currentStatus(), ctx);
  });

  pi.registerShortcut(JEV_SHORTCUT, {
    description: 'Set or clear the Jev API key',
    handler: (ctx) => {
      keyController.open(ctx);
    },
  });
}
