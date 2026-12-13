import {
  type ExtensionAPI,
  type ExtensionContext,
  isBashToolResult,
  isEditToolResult,
  isPowerShellToolResult,
  isToolCallEventType,
  isWriteToolResult,
} from '@earendil-works/pi-coding-agent';
import {
  CHECK_OUTCOME,
  type CheckOutcome,
  registerCheckStatus,
} from '../shared/check-status.ts';
import { registerSettleSupplement, startsUserTurn } from '../shared/settle.ts';
import {
  CHECK_RESOLUTION,
  type CheckResolution,
  invalidateProjectDetection,
  isDirectDetectionFile,
  matchExpectedChecks,
  resolveCheckCommands,
} from './detect.ts';
import {
  type DoneState,
  formatMissingTestNotice,
  isSourcePath,
  isTestPath,
  MISSING_TEST_NOTICE_TYPE,
  shouldNoticeMissingTest,
} from './model.ts';

export type ResolveCommand = (
  ctx: Pick<ExtensionContext, 'cwd'>,
) => CheckResolution;

interface StartedCheck {
  readonly cwd: string;
  readonly display: string;
  readonly version: number;
}

interface DirectoryCheck {
  outcome: CheckOutcome;
  version: number;
  readonly passed: Set<string>;
  readonly failed: Set<string>;
}

export type ResolveTestSetup = (ctx: Pick<ExtensionContext, 'cwd'>) => boolean;

interface DoneGuardOptions {
  readonly pi: ExtensionAPI;
  readonly state: DoneState;
  readonly resolveCommand: ResolveCommand;
  readonly resolveTestSetup: ResolveTestSetup;
}

export function registerDoneGuard({
  pi,
  state,
  resolveCommand,
  resolveTestSetup,
}: DoneGuardOptions): void {
  const startedChecks = new Map<string, readonly StartedCheck[]>();
  const directories = new Map<string, DirectoryCheck>();
  const mutationPaths = new Map<string, string>();

  registerCheckStatus(pi, (ctx) => {
    const resolved = resolveCommand(ctx);
    const hasTests = resolveTestSetup(ctx);
    if (resolved.kind === CHECK_RESOLUTION.unknown) {
      return {
        command: undefined,
        green: false,
        outcome: CHECK_OUTCOME.unknown,
        missingCommands: [],
        failedCommands: [],
        passedCommands: [],
        hasTests,
      };
    }
    if (resolved.kind === CHECK_RESOLUTION.absent) {
      return undefined;
    }
    const observed = ensureDirectoryCheck(directories, ctx.cwd);
    const displays = resolved.commands.map((entry) => entry.display);
    const passedCommands = displays.filter((display) =>
      observed.passed.has(display),
    );
    const missingCommands = displays.filter(
      (display) => !observed.passed.has(display),
    );
    const failedCommands = displays.filter((display) =>
      observed.failed.has(display),
    );
    return {
      command: displays[0],
      green: missingCommands.length === 0 && failedCommands.length === 0,
      outcome: observed.outcome,
      missingCommands,
      failedCommands,
      passedCommands,
      hasTests,
    };
  });

  pi.on('input', (event) => {
    if (!startsUserTurn(event)) {
      return;
    }
    startedChecks.clear();
    directories.clear();
  });

  pi.on('session_start', () => {
    startedChecks.clear();
    directories.clear();
  });

  pi.on('tool_call', (event, ctx) => {
    if (
      isToolCallEventType('write', event) ||
      isToolCallEventType('edit', event)
    ) {
      mutationPaths.set(event.toolCallId, event.input.path);
      return undefined;
    }
    if (
      !isToolCallEventType('bash', event) &&
      !isToolCallEventType('powershell', event)
    ) {
      return undefined;
    }
    const matches = matchExpectedChecks({
      command: event.input.command,
      cwd: ctx.cwd,
      resolveCommands: (directory) => resolveCommand({ cwd: directory }),
    });
    if (matches.length > 0) {
      startedChecks.set(
        event.toolCallId,
        matches.map((match) => ({
          cwd: match.cwd,
          display: match.command.display,
          version: ensureDirectoryCheck(directories, match.cwd).version,
        })),
      );
    }
    return undefined;
  });

  pi.on('tool_result', (event, ctx) => {
    if (isWriteToolResult(event) || isEditToolResult(event)) {
      const recordedPath = mutationPaths.get(event.toolCallId);
      mutationPaths.delete(event.toolCallId);
      const inputPath =
        typeof event.input?.path === 'string' ? event.input.path : undefined;
      const path = recordedPath ?? inputPath;
      if (event.isError) {
        return;
      }
      noteMutation(directories, state, ctx.cwd);
      recordMutationPath(state, path);
      if (path !== undefined && isDirectDetectionFile(ctx.cwd, path)) {
        invalidateProjectDetection(ctx.cwd);
      }
      return;
    }
    if (!isBashToolResult(event) && !isPowerShellToolResult(event)) {
      return;
    }
    const started = startedChecks.get(event.toolCallId);
    startedChecks.delete(event.toolCallId);
    if (started === undefined) {
      return;
    }
    for (const check of started) {
      recordCheckResult(directories, state, check, event.isError);
    }
  });

  registerSettleSupplement(pi, (ctx) => {
    if (!shouldNoticeMissingTest(state, resolveTestSetup(ctx))) {
      return undefined;
    }
    state.noticedMissingTest = true;
    return {
      customType: MISSING_TEST_NOTICE_TYPE,
      content: formatMissingTestNotice(),
    };
  });
}

function ensureDirectoryCheck(
  directories: Map<string, DirectoryCheck>,
  cwd: string,
): DirectoryCheck {
  const existing = directories.get(cwd);
  if (existing !== undefined) {
    return existing;
  }
  const created: DirectoryCheck = {
    outcome: CHECK_OUTCOME.notRun,
    version: 0,
    passed: new Set(),
    failed: new Set(),
  };
  directories.set(cwd, created);
  return created;
}

function recordCheckResult(
  directories: Map<string, DirectoryCheck>,
  state: DoneState,
  check: StartedCheck,
  isError: boolean,
): void {
  const observed = ensureDirectoryCheck(directories, check.cwd);
  if (isError) {
    observed.failed.add(check.display);
    observed.passed.delete(check.display);
  } else {
    if (check.version !== observed.version) {
      return;
    }
    observed.failed.delete(check.display);
    observed.passed.add(check.display);
  }
  refreshOutcome(observed, check.cwd);
  syncSessionCheck(state, observed);
}

function refreshOutcome(observed: DirectoryCheck, cwd: string): void {
  const resolved = resolveCheckCommands(cwd);
  if (resolved.kind !== CHECK_RESOLUTION.detected) {
    return;
  }
  const displays = resolved.commands.map((entry) => entry.display);
  if (displays.some((display) => observed.failed.has(display))) {
    observed.outcome = CHECK_OUTCOME.failed;
    return;
  }
  const missing = displays.filter((display) => !observed.passed.has(display));
  observed.outcome =
    missing.length === 0 ? CHECK_OUTCOME.passed : CHECK_OUTCOME.notRun;
}

function noteMutation(
  directories: Map<string, DirectoryCheck>,
  state: DoneState,
  cwd: string,
): void {
  const observed = ensureDirectoryCheck(directories, cwd);
  observed.version += 1;
  observed.passed.clear();
  if (observed.outcome === CHECK_OUTCOME.passed) {
    observed.outcome = CHECK_OUTCOME.stale;
  }
  syncSessionCheck(state, observed);
}

function syncSessionCheck(state: DoneState, observed: DirectoryCheck): void {
  state.checksGreen = observed.outcome === CHECK_OUTCOME.passed;
  state.checkOutcome = observed.outcome;
}

function recordMutationPath(state: DoneState, path: string | undefined): void {
  if (path === undefined) {
    return;
  }
  if (isTestPath(path)) {
    state.mutatedTest = true;
    return;
  }
  if (isSourcePath(path)) {
    state.mutatedSource = true;
  }
}
