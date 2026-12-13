import {
  type ExtensionAPI,
  type ExtensionContext,
  isEditToolResult,
  isToolCallEventType,
  isWriteToolResult,
  type ToolCallEvent,
} from '@earendil-works/pi-coding-agent';
import {
  matchExpectedChecks,
} from '../done/detect.ts';
import { CHECK_OUTCOME, readCheckStatus } from '../shared/check-status.ts';
import {
  DEFAULT_SIDEROOM_SETTINGS,
  type SideroomSettings,
} from '../shared/config.ts';
import {
  projectRelativePath,
  resolveFileToolPath,
} from '../shared/file-path.ts';
import { readFileIfExists } from '../shared/read-file.ts';
import {
  registerJevNotesChannel,
  REVIEW_NOTE_EVENT,
  type ReviewNote,
} from '../shared/review-note.ts';
import { registerSettleWait, startsUserTurn } from '../shared/settle.ts';
import {
  askJevRequest,
  JEV_FAILURE,
  type JevFailure,
  type JevTransport,
} from './client.ts';
import { buildContextualState } from './context.ts';
import { keyFingerprint } from './key.ts';
import { createJevMetrics, type JevMetrics } from './metrics.ts';
import {
  type AddedLine,
  addedLinesForEdit,
  addedLinesForWrite,
  buildRequestBody,
  findingKey,
  formatFindings,
  formatJevNotes,
  isReviewablePath,
  type JevFinding,
  type JevNote,
  type JevRequestBody,
} from './model.ts';
import { JevReviewQueue } from './queue.ts';
import {
  buildAskReview,
  buildBoardReview,
  completedItems,
  completionIds,
  createWorkflowEvidence,
  recordFileEvidence,
  resetWorkflowEvidence,
  type WorkflowEvidence,
} from './workflow.ts';

export const JEV_TRANSIENT_FAILURE_LIMIT = 3;

const DRAIN_BUFFER_MS = 500;

const MUTATION_KIND = {
  write: 'write',
  edit: 'edit',
} as const;

export const JEV_STATUS = {
  ready: 'ready',
  noKey: 'noKey',
  quota: 'quota',
  auth: 'auth',
  rateLimited: 'rateLimited',
  unavailable: 'unavailable',
} as const;

export type JevStatus = (typeof JEV_STATUS)[keyof typeof JEV_STATUS];

interface StartedCheck {
  readonly cwd: string;
  readonly version: number;
}

interface ObservedCheck {
  readonly command: string;
  readonly cwd: string;
  readonly failed: boolean;
  readonly toolCallId: string;
  readonly startedChecks: Map<string, StartedCheck>;
  readonly coverageVersions: Map<string, number>;
  readonly evidence: WorkflowEvidence;
  readonly invalidate: () => void;
}

interface MutationTarget {
  readonly absolutePath: string;
  readonly relativePath: string;
}

interface PendingMutation extends MutationTarget {
  readonly kind: string;
  readonly lines: readonly AddedLine[];
}

export interface JevGuardState {
  halted: JevStatus | undefined;
  transientFailures: number;
  rateLimitedThisTurn: boolean;
  lastModel: string | undefined;
  lastKeyFingerprint: string | undefined;
  calls: number;
  turn: number;
  readonly queue: JevReviewQueue;
  readonly evidence: WorkflowEvidence;
  readonly pending: Map<string, PendingMutation>;
  readonly notedThisTurn: Set<string>;
  bufferedNotes: JevNote[];
  readonly metrics: JevMetrics;
}

export interface JevGuardDependencies {
  readonly apiKey: () => string | undefined;
  readonly transport: JevTransport;
  readonly report: (status: JevStatus, ctx: ExtensionContext) => void;
  readonly loadSettings?: () => SideroomSettings;
}

export function createJevGuardState(
  concurrency: () => number = () => 1,
): JevGuardState {
  return {
    halted: undefined,
    transientFailures: 0,
    rateLimitedThisTurn: false,
    lastModel: undefined,
    lastKeyFingerprint: undefined,
    calls: 0,
    turn: 0,
    queue: new JevReviewQueue(concurrency),
    evidence: createWorkflowEvidence(),
    pending: new Map(),
    notedThisTurn: new Set(),
    bufferedNotes: [],
    metrics: createJevMetrics(),
  };
}

export function resetJevGuard(state: JevGuardState): void {
  state.queue.cancel();
  resetWorkflowEvidence(state.evidence);
  state.halted = undefined;
  state.transientFailures = 0;
  state.rateLimitedThisTurn = false;
  state.bufferedNotes = [];
}

export function resetJevSession(state: JevGuardState): void {
  state.queue.cancel();
  resetWorkflowEvidence(state.evidence);
  state.calls = 0;
  state.turn = 0;
  state.rateLimitedThisTurn = false;
  state.pending.clear();
  state.notedThisTurn.clear();
  state.bufferedNotes = [];
  state.metrics.reset();
}

export function syncKeyFingerprint(
  state: JevGuardState,
  apiKey: string | undefined,
): void {
  if (apiKey === undefined) {
    state.lastKeyFingerprint = undefined;
    return;
  }
  const fingerprint = keyFingerprint(apiKey);
  if (
    state.lastKeyFingerprint !== undefined &&
    state.lastKeyFingerprint !== fingerprint &&
    state.halted === JEV_STATUS.auth
  ) {
    state.halted = undefined;
    state.transientFailures = 0;
  }
  state.lastKeyFingerprint = fingerprint;
}

export function guardStatus(state: JevGuardState): JevStatus {
  if (state.halted !== undefined) {
    return state.halted;
  }
  if (state.rateLimitedThisTurn) {
    return JEV_STATUS.rateLimited;
  }
  return state.transientFailures > 0
    ? JEV_STATUS.unavailable
    : JEV_STATUS.ready;
}

export function shouldCallJev(state: JevGuardState): boolean {
  return (
    state.halted === undefined &&
    !state.rateLimitedThisTurn &&
    state.transientFailures < JEV_TRANSIENT_FAILURE_LIMIT
  );
}

export function registerJevGuard(
  pi: ExtensionAPI,
  state: JevGuardState,
  dependencies: JevGuardDependencies,
): void {
  const readSettings =
    dependencies.loadSettings ?? (() => DEFAULT_SIDEROOM_SETTINGS);

  registerSettleWait(pi, (ctx) =>
    state.queue.drain(readSettings().jev.timeoutMs + DRAIN_BUFFER_MS, ctx.signal),
  );

  registerJevNotesChannel(pi, {
    hasPending: () => selectDeliverableNotes(state, readSettings()).length > 0,
    pull: () => {
      const selected = selectDeliverableNotes(state, readSettings());
      state.bufferedNotes = [];
      if (selected.length === 0) {
        return { text: undefined, confirmDelivered: () => {} };
      }
      return {
        text: formatJevNotes(selected),
        confirmDelivered: () => {
          for (const note of selected) {
            state.notedThisTurn.add(findingKey(note.path, note.ruleId));
          }
          state.metrics.delivered(selected, state.turn);
        },
      };
    },
  });

  pi.on('session_shutdown', () => state.queue.cancel());

  pi.on('input', (event) => {
    if (!startsUserTurn(event)) {
      return;
    }
    state.queue.cancel();
    resetWorkflowEvidence(state.evidence);
    state.notedThisTurn.clear();
    state.bufferedNotes = [];
    state.rateLimitedThisTurn = false;
    state.turn += 1;
    state.metrics.settle(state.turn);
  });

  pi.on('turn_end', () => {
    state.pending.clear();
  });

  const startedChecks = new Map<string, StartedCheck>();
  const coverageVersions = new Map<string, number>();

  pi.on('tool_call', (event, ctx) => {
    const shellCommand = extractShellCommand(event);
    if (shellCommand !== undefined) {
      if (matchExpectedChecks({ command: shellCommand, cwd: ctx.cwd }).length > 0) {
        startedChecks.set(event.toolCallId, {
          cwd: ctx.cwd,
          version: coverageVersions.get(ctx.cwd) ?? 0,
        });
      }
      return undefined;
    }
    const apiKey = dependencies.apiKey();
    syncKeyFingerprint(state, apiKey);
    if (apiKey === undefined) {
      return undefined;
    }
    const mutation = extractMutation(event, ctx.cwd);
    if (mutation === undefined || !isReviewablePath(mutation.relativePath)) {
      return undefined;
    }
    state.pending.set(event.toolCallId, mutation);
    return undefined;
  });

  pi.on('tool_result', (event, ctx) => {
    const pending = state.pending.get(event.toolCallId);
    state.pending.delete(event.toolCallId);
    if (!event.isError && pending !== undefined) {
      state.queue.invalidate(pending.relativePath);
      state.queue.invalidate('sideroom_todo');
      clearBufferedNotesForPath(state, pending.relativePath);
      clearBufferedNotesForPath(state, 'sideroom_todo');
      state.metrics.mutation(pending.relativePath, state.turn);
      coverageVersions.set(
        ctx.cwd,
        (coverageVersions.get(ctx.cwd) ?? 0) + 1,
      );
    }
    const apiKey = dependencies.apiKey();
    syncKeyFingerprint(state, apiKey);
    if (
      apiKey === undefined ||
      !shouldCallJev(state) ||
      ctx.signal?.aborted === true
    ) {
      if (
        !event.isError &&
        ((pending !== undefined && isWorthAsking(pending)) ||
          (apiKey === undefined && isReviewableToolPath(event, ctx.cwd)))
      ) {
        dependencies.report(
          apiKey === undefined ? JEV_STATUS.noKey : guardStatus(state),
          ctx,
        );
      }
      return undefined;
    }
    if (
      (event.toolName === 'bash' || event.toolName === 'powershell') &&
      typeof event.input.command === 'string'
    ) {
      applyObservedCheck({
        command: event.input.command,
        cwd: ctx.cwd,
        failed: event.isError,
        toolCallId: event.toolCallId,
        startedChecks,
        coverageVersions,
        evidence: state.evidence,
        invalidate: () => {
          state.queue.invalidate('sideroom_todo');
          clearBufferedNotesForPath(state, 'sideroom_todo');
        },
      });
      return undefined;
    }
    if (event.isError) {
      return undefined;
    }
    const settings = readSettings();
    let requestBody: JevRequestBody | undefined;
    let subject: string;
    let isCodeReview = false;
    let sourcePaths: readonly string[] = [];
    if (event.toolName === 'sideroom_ask') {
      if (
        !settings.jev.reviewQuestions ||
        typeof event.details !== 'object' ||
        event.details === null ||
        !('cancelled' in event.details) ||
        event.details.cancelled !== false
      ) {
        return undefined;
      }
      requestBody = buildAskReview(event.input, settings.jev.model);
      subject = 'sideroom_ask';
    } else if (event.toolName === 'sideroom_todo') {
      const items = completedItems(event.details);
      if (items === undefined) {
        return undefined;
      }
      state.evidence.checks = sharedCheckEvidence(
        pi,
        ctx,
        state.evidence.checks,
      );
      requestBody = buildBoardReview({
        items,
        evidence: state.evidence,
        changedIds: completionIds(event.input),
        model: settings.jev.model,
      });
      subject = 'sideroom_todo';
      sourcePaths = [...state.evidence.files.keys()];
    } else {
      if (
        pending === undefined ||
        (!isWriteToolResult(event) && !isEditToolResult(event))
      ) {
        return undefined;
      }
      isCodeReview = true;
      subject = pending.relativePath;
      state.evidence.checks = 'stale';
      const previous = state.evidence.files.get(subject);
      state.evidence.files.delete(subject);
      if (!isWorthAsking(pending)) {
        state.evidence.partial = true;
        return undefined;
      }
      const body = readFileIfExists(pending.absolutePath);
      if (body === undefined) {
        state.evidence.partial = true;
        return undefined;
      }
      const fileState = buildContextualState(
        ctx.cwd,
        subject,
        body,
        pending.kind,
        mergeReviewLines({
          previous: previous?.change.addedLines ?? [],
          added: pending.lines,
          body,
        }),
        {
          maxRelatedFiles: settings.jev.maxRelatedFiles,
          scanForConsumers: settings.jev.scanForConsumers,
          model: settings.jev.model,
        },
      );
      if (fileState === undefined) {
        state.evidence.partial = true;
        return undefined;
      }
      recordFileEvidence(state.evidence, fileState);
      requestBody = buildRequestBody(fileState, settings.jev.model);
      sourcePaths = [
        subject,
        ...fileState.context.files.map((file) => file.path),
      ];
    }
    if (requestBody === undefined) {
      return undefined;
    }

    const body = requestBody;
    return state.queue.enqueue({
      key: subject,
      dependencies: sourcePaths,
      signal: ctx.signal,
      run: async (signal) => {
        if (
          !shouldCallJev(state) ||
          dependencies.apiKey() !== apiKey ||
          signal.aborted
        ) {
          return;
        }
        state.calls += 1;
        const attempt = await askJevRequest({
          transport: dependencies.transport,
          apiKey,
          requestBody: body,
          signal,
          cutoff: settings.jev.cutoff,
          gate: settings.jev.gate,
        });
        if (signal.aborted || dependencies.apiKey() !== apiKey) {
          return;
        }
        if (attempt.failure !== undefined) {
          registerFailure(state, attempt.failure);
          dependencies.report(guardStatus(state), ctx);
          return undefined;
        }

        registerSuccess(state);
        if (attempt.model !== undefined) {
          state.lastModel = attempt.model;
        }
        dependencies.report(JEV_STATUS.ready, ctx);

        const findings = attempt.findings ?? [];
        const fresh = findings.filter((finding) =>
          isUnnoted(state, subject, finding),
        );
        if (fresh.length === 0) {
          return undefined;
        }
        if (isCodeReview) {
          bufferCodeNotes(state, subject, fresh, attempt.model, sourcePaths);
          return undefined;
        }
        if (subject === 'sideroom_todo') {
          bufferNotes(state, subject, fresh, attempt.model, sourcePaths);
          return undefined;
        }
        markNoted(state, subject, fresh);
        const note: ReviewNote = {
          text: formatFindings(subject, fresh, attempt.model),
        };
        pi.events.emit(REVIEW_NOTE_EVENT, note);
        return undefined;
      },
    });
  });
}

function clearBufferedNotesForPath(state: JevGuardState, path: string): void {
  state.bufferedNotes = state.bufferedNotes.filter(
    (note) => note.path !== path && !note.dependencies.includes(path),
  );
}

function bufferCodeNotes(
  state: JevGuardState,
  path: string,
  findings: readonly JevFinding[],
  model: string | undefined,
  dependencies: readonly string[],
): void {
  bufferNotes(state, path, findings, model, dependencies);
}

function bufferNotes(
  state: JevGuardState,
  path: string,
  findings: readonly JevFinding[],
  model: string | undefined,
  dependencies: readonly string[],
): void {
  clearBufferedNotesForPath(state, path);
  for (const finding of findings) {
    state.bufferedNotes.push({
      path,
      ruleId: finding.ruleId,
      probability: finding.probability,
      model,
      dependencies,
    });
  }
}

function selectDeliverableNotes(
  state: JevGuardState,
  settings: SideroomSettings,
): readonly JevNote[] {
  if (settings.jev.maxNotes <= 0) {
    return [];
  }
  const muted = settings.jev.calibrate ? state.metrics.muted() : undefined;
  return state.bufferedNotes
    .filter(
      (note) =>
        !state.notedThisTurn.has(findingKey(note.path, note.ruleId)) &&
        muted?.has(note.ruleId) !== true,
    )
    .sort(
      (left, right) =>
        right.probability - left.probability ||
        compareText(left.path, right.path) ||
        compareText(left.ruleId, right.ruleId),
    )
    .slice(0, settings.jev.maxNotes);
}

function compareText(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

function extractShellCommand(event: ToolCallEvent): string | undefined {
  if (isToolCallEventType('bash', event)) {
    return event.input.command;
  }
  if (isToolCallEventType('powershell', event)) {
    return event.input.command;
  }
  return undefined;
}

interface ReviewLinesInput {
  readonly previous: readonly string[];
  readonly added: readonly AddedLine[];
  readonly body: string;
}

function mergeReviewLines({
  previous,
  added,
  body,
}: ReviewLinesInput): readonly AddedLine[] {
  const changed = new Set(
    [...previous, ...added.map((line) => line.text)].map((text) => text.trim()),
  );
  return body
    .split('\n')
    .flatMap((text, index) =>
      changed.has(text.trim()) ? [{ line: index + 1, text }] : [],
    );
}

function isUnnoted(
  state: JevGuardState,
  path: string,
  finding: JevFinding,
): boolean {
  return !state.notedThisTurn.has(findingKey(path, finding.ruleId));
}

function markNoted(
  state: JevGuardState,
  path: string,
  findings: readonly JevFinding[],
): void {
  for (const finding of findings) {
    state.notedThisTurn.add(findingKey(path, finding.ruleId));
  }
}

function isReviewableToolPath(
  event: { readonly toolName: string; readonly input: Record<string, unknown> },
  cwd: string,
): boolean {
  if (
    event.toolName !== MUTATION_KIND.write &&
    event.toolName !== MUTATION_KIND.edit
  ) {
    return false;
  }
  if (typeof event.input.path !== 'string') {
    return false;
  }
  const absolute = resolveFileToolPath(cwd, event.input.path);
  if (absolute === undefined) {
    return false;
  }
  const relative = projectRelativePath(cwd, absolute);
  return relative !== undefined && isReviewablePath(relative);
}

function applyObservedCheck({
  command,
  cwd,
  failed,
  toolCallId,
  startedChecks,
  coverageVersions,
  evidence,
  invalidate,
}: ObservedCheck): void {
  const resolved = matchExpectedChecks({ command, cwd });
  if (resolved.length === 0) {
    return;
  }
  const started = startedChecks.get(toolCallId);
  startedChecks.delete(toolCallId);
  if (failed) {
    evidence.checks = 'failed';
    invalidate();
    return;
  }
  const version = coverageVersions.get(cwd) ?? 0;
  if (
    started !== undefined &&
    started.cwd === cwd &&
    started.version === version
  ) {
    evidence.checks = 'passed';
    invalidate();
  }
}

function sharedCheckEvidence(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  local: WorkflowEvidence['checks'],
): WorkflowEvidence['checks'] {
  const status = readCheckStatus(pi, ctx);
  if (status === undefined) {
    return local;
  }
  if (status.outcome === CHECK_OUTCOME.passed && status.green) {
    return 'passed';
  }
  if (status.outcome === CHECK_OUTCOME.failed) {
    return 'failed';
  }
  if (status.outcome === CHECK_OUTCOME.stale) {
    return 'stale';
  }
  if (status.outcome === CHECK_OUTCOME.unknown) {
    return 'unknown';
  }
  return local;
}

function registerFailure(state: JevGuardState, failure: JevFailure): void {
  if (failure === JEV_FAILURE.cancelled) {
    return;
  }
  if (failure === JEV_FAILURE.rateLimited) {
    state.rateLimitedThisTurn = true;
    return;
  }
  if (failure === JEV_FAILURE.quota) {
    state.halted = JEV_STATUS.quota;
    return;
  }
  if (failure === JEV_FAILURE.auth) {
    state.halted = JEV_STATUS.auth;
    return;
  }
  state.transientFailures += 1;
  if (state.transientFailures >= JEV_TRANSIENT_FAILURE_LIMIT) {
    state.halted = JEV_STATUS.unavailable;
  }
}

function registerSuccess(state: JevGuardState): void {
  state.halted = undefined;
  state.transientFailures = 0;
}

function isWorthAsking(mutation: PendingMutation): boolean {
  return mutation.lines.length > 0 && isReviewablePath(mutation.relativePath);
}

function extractMutation(
  event: ToolCallEvent,
  cwd: string,
): PendingMutation | undefined {
  if (isToolCallEventType('write', event)) {
    const target = resolveTarget(cwd, event.input.path);
    if (target === undefined) {
      return undefined;
    }
    return {
      ...target,
      kind: MUTATION_KIND.write,
      lines: addedLinesForWrite(
        readFileIfExists(target.absolutePath),
        event.input.content,
      ),
    };
  }
  if (isToolCallEventType('edit', event)) {
    const target = resolveTarget(cwd, event.input.path);
    if (target === undefined) {
      return undefined;
    }
    return {
      ...target,
      kind: MUTATION_KIND.edit,
      lines: addedLinesForEdit(event.input.edits),
    };
  }
  return undefined;
}

function resolveTarget(cwd: string, path: string): MutationTarget | undefined {
  const absolutePath = resolveFileToolPath(cwd, path);
  if (absolutePath === undefined) {
    return undefined;
  }
  const relativePath = projectRelativePath(cwd, absolutePath);
  if (relativePath === undefined) {
    return undefined;
  }
  return { absolutePath, relativePath };
}
