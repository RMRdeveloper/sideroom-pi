import { readFileSync } from 'node:fs';
import {
  type ExtensionAPI,
  isEditToolResult,
  isToolCallEventType,
  isWriteToolResult,
} from '@earendil-works/pi-coding-agent';
import { addedLinesMissingFrom } from '../shared/added-lines.ts';
import {
  CHECK_OUTCOME,
  type CheckStatus,
  readCheckStatus,
} from '../shared/check-status.ts';
import {
  DEFAULT_SIDEROOM_SETTINGS,
  type ReviewSettings,
  type SideroomSettings,
} from '../shared/config.ts';
import { resolveFileToolPath } from '../shared/file-path.ts';
import { isMissingFile } from '../shared/read-file.ts';
import {
  hasPendingJevNotes,
  isReviewNote,
  pullJevNotes,
  REVIEW_NOTE_EVENT,
} from '../shared/review-note.ts';
import {
  type OpenRuleNotes,
  readRulesStatus,
  type RulesStatus,
} from '../shared/rules-status.ts';
import { isSourcePath, isTestPath } from '../shared/source-path.ts';
import {
  registerSettleGuard,
  SETTLE_PRIORITY,
  startsUserTurn,
  withHiddenSteer,
} from '../shared/settle.ts';

export const REVIEW_STEER_TYPE = 'sideroom-guidelines-review';

export const REVIEW_STEER =
  'Finish any remaining requested implementation before reviewing. Then review the changes this run introduced against the loaded Sideroom language guide: fix only demonstrated violations caused by those changes, keep every requested requirement and the existing behavior, and do not drop required error handling, compatibility or tests to satisfy KISS or YAGNI. Apply rule 20, Decomposition by intent: names and contracts separate orchestration from coherent implementation details, even with one caller. Do not split code just to shorten it, and do not separate tightly coupled steps into shared mutable state, excessive parameters, or functions that must be read together. Do not refactor unrelated code. Reuse the checks that already passed in this user turn after the latest file change, and run only the missing, failed or out-of-date formatter, linter, type checks and tests; any further file change makes earlier checks stale. If the guide is no longer in context, re-read it in full first.';

export const WORKFLOW_REVIEW_STEER =
  'Check the semantic notes below against the visible evidence and against the questionnaire or task contract. Fix only a demonstrated ambiguity or contradiction, and respect the answers the user already gave; ask again only when you cannot continue without clarifying. Missing evidence is not proof that the work is unfinished. Do not create unrelated implementation work. Run project checks only if the code changed.';

export const REVIEW_NOTES_STEER =
  'More semantic notes arrived after the review. Check each one against the loaded Sideroom language guide, fix only demonstrated violations introduced by this run, keep required behavior, and do not refactor unrelated code. Reuse the checks that remain valid, and run only the missing, failed or out-of-date ones after a corrective edit.';

export interface ReviewState {
  mutated: boolean;
  mutatedCode: boolean;
  mutatedSinceReview: boolean;
  mutatedCodeSinceReview: boolean;
  mutatedTest: boolean;
  addedSourceLines: number;
  steeredThisTurn: boolean;
  notesSteeredThisTurn: boolean;
  reviewPasses: number;
  readonly changedFiles: Set<string>;
  readonly sourceFiles: Set<string>;
  notes: string[];
}

export interface ReviewSignals {
  readonly checkNotGreen: boolean;
  readonly hasActionableRuleIssues: boolean;
  readonly hasJevNotes: boolean;
  readonly missingTestsForNonTrivialSource: boolean;
  readonly largeDiffWithoutJev: boolean;
}

export interface ReviewGuardOptions {
  readonly loadSettings?: () => SideroomSettings;
}

export function createReviewState(): ReviewState {
  return {
    mutated: false,
    mutatedCode: false,
    mutatedSinceReview: false,
    mutatedCodeSinceReview: false,
    mutatedTest: false,
    addedSourceLines: 0,
    steeredThisTurn: false,
    notesSteeredThisTurn: false,
    reviewPasses: 0,
    changedFiles: new Set(),
    sourceFiles: new Set(),
    notes: [],
  };
}

export function resetReviewTurn(state: ReviewState): void {
  state.mutated = false;
  state.mutatedCode = false;
  state.mutatedSinceReview = false;
  state.mutatedCodeSinceReview = false;
  state.mutatedTest = false;
  state.addedSourceLines = 0;
  state.steeredThisTurn = false;
  state.notesSteeredThisTurn = false;
  state.reviewPasses = 0;
  state.changedFiles.clear();
  state.sourceFiles.clear();
  state.notes = [];
}

export function shouldReview(
  state: ReviewState,
  maxPasses: number = DEFAULT_SIDEROOM_SETTINGS.review.maxPasses,
): boolean {
  if (!state.steeredThisTurn) {
    return state.mutatedCode || state.notes.length > 0;
  }
  return state.mutatedCodeSinceReview && state.reviewPasses < maxPasses;
}

export function pendingReviewSteer(
  state: ReviewState,
  maxPasses: number = DEFAULT_SIDEROOM_SETTINGS.review.maxPasses,
  extraNotes: readonly string[] = [],
): string | undefined {
  const allNotes = [...state.notes, ...extraNotes];
  const hasNotes = allNotes.length > 0;

  if (!state.steeredThisTurn && (state.mutatedCode || hasNotes)) {
    return withNotes(
      state.mutatedCode ? REVIEW_STEER : WORKFLOW_REVIEW_STEER,
      allNotes,
    );
  }
  if (state.mutatedCodeSinceReview && state.reviewPasses < maxPasses) {
    return withNotes(REVIEW_STEER, allNotes);
  }
  if (state.steeredThisTurn && !state.notesSteeredThisTurn && hasNotes) {
    return withNotes(
      state.mutatedCode ? REVIEW_NOTES_STEER : WORKFLOW_REVIEW_STEER,
      allNotes,
    );
  }
  return undefined;
}

export function markReviewSteered(
  state: ReviewState,
  { countPass = true }: { readonly countPass?: boolean } = {},
): void {
  if (state.steeredThisTurn && !state.mutatedSinceReview) {
    state.notesSteeredThisTurn = true;
  }
  if (countPass) {
    state.reviewPasses += 1;
  }
  state.steeredThisTurn = true;
  state.mutatedSinceReview = false;
  state.mutatedCodeSinceReview = false;
  state.mutatedTest = false;
  state.addedSourceLines = 0;
  state.changedFiles.clear();
  state.sourceFiles.clear();
  state.notes = [];
}

export function collectReviewSignals({
  state,
  check,
  rulesStatus,
  hasJevNotes,
  settings,
}: {
  readonly state: ReviewState;
  readonly check: CheckStatus | undefined;
  readonly rulesStatus: RulesStatus | undefined;
  readonly hasJevNotes: boolean;
  readonly settings: ReviewSettings;
}): ReviewSignals {
  const hasActionableRuleIssues =
    (rulesStatus?.degradedRules.length ?? 0) > 0 ||
    (rulesStatus?.openNotes.length ?? 0) > 0;
  const missingTestsForNonTrivialSource =
    settings.nonTrivialSourceLines > 0 &&
    state.sourceFiles.size > 0 &&
    !state.mutatedTest &&
    state.addedSourceLines >= settings.nonTrivialSourceLines &&
    check?.hasTests === true;
  const largeDiffWithoutJev =
    !hasJevNotes &&
    (state.sourceFiles.size >= settings.unreviewedDiffFiles ||
      state.addedSourceLines >= settings.unreviewedDiffLines);

  return {
    checkNotGreen: check !== undefined && check.green !== true,
    hasActionableRuleIssues,
    hasJevNotes,
    missingTestsForNonTrivialSource,
    largeDiffWithoutJev,
  };
}

export function shouldFireCodeReview(
  signals: ReviewSignals,
  settings: ReviewSettings,
): boolean {
  if (!settings.skipWhenVerified) {
    return true;
  }
  return (
    signals.checkNotGreen ||
    signals.hasActionableRuleIssues ||
    signals.hasJevNotes ||
    signals.missingTestsForNonTrivialSource ||
    signals.largeDiffWithoutJev
  );
}

function withNotes(lead: string, notes: readonly string[]): string {
  return [lead, ...notes].join('\n\n');
}

interface ReviewDecision {
  readonly steer: string;
  readonly isCodeReview: boolean;
}

function reviewDecision({
  state,
  settings,
  notes,
  check,
  rulesStatus,
}: {
  readonly state: ReviewState;
  readonly settings: SideroomSettings;
  readonly notes: readonly string[];
  readonly check: CheckStatus | undefined;
  readonly rulesStatus: RulesStatus | undefined;
}): ReviewDecision | undefined {
  const steer = pendingReviewSteer(state, settings.review.maxPasses, notes);
  if (steer === undefined) {
    return undefined;
  }
  const isCodeReview = state.steeredThisTurn
    ? state.mutatedCodeSinceReview
    : state.mutatedCode;
  if (!isCodeReview) {
    return { steer, isCodeReview };
  }
  const signals = collectReviewSignals({
    state,
    check,
    rulesStatus,
    hasJevNotes: notes.length > 0,
    settings: settings.review,
  });
  return shouldFireCodeReview(signals, settings.review)
    ? { steer, isCodeReview }
    : undefined;
}

function recordMutation(
  state: ReviewState,
  path: string,
  addedLines: number,
): void {
  state.mutated = true;
  state.mutatedSinceReview = true;
  if (path.trim().length > 0) {
    state.changedFiles.add(path);
  }
  if (isTestPath(path)) {
    state.mutatedTest = true;
    return;
  }
  if (!isSourcePath(path)) {
    return;
  }
  state.mutatedCode = true;
  state.mutatedCodeSinceReview = true;
  state.sourceFiles.add(path);
  state.addedSourceLines += addedLines;
}

function countEditLines(
  edits: unknown,
): number {
  if (!Array.isArray(edits)) {
    return 0;
  }
  let total = 0;
  for (const edit of edits) {
    if (
      typeof edit !== 'object' ||
      edit === null ||
      !('oldText' in edit) ||
      !('newText' in edit)
    ) {
      continue;
    }
    const { oldText, newText } = edit as {
      readonly oldText: unknown;
      readonly newText: unknown;
    };
    if (typeof oldText !== 'string' || typeof newText !== 'string') {
      continue;
    }
    total += addedLinesMissingFrom(oldText, newText).length;
  }
  return total;
}

function readExisting(cwd: string, path: string): string | undefined {
  const absolute = resolveFileToolPath(cwd, path);
  if (absolute === undefined) {
    return undefined;
  }
  try {
    return readFileSync(absolute, 'utf8');
  } catch (error) {
    if (isMissingFile(error)) {
      return undefined;
    }
    throw error;
  }
}

export function registerReviewGuard(
  pi: ExtensionAPI,
  state: ReviewState,
  options: ReviewGuardOptions = {},
): void {
  const readSettings =
    options.loadSettings ?? (() => DEFAULT_SIDEROOM_SETTINGS);

  pi.on('input', (event) => {
    if (!startsUserTurn(event)) {
      return;
    }
    resetReviewTurn(state);
  });

  const identicalWrites = new Set<string>();
  const mutationPaths = new Map<string, string>();
  const addedLineCounts = new Map<string, number>();

  pi.on('tool_call', (event, ctx) => {
    if (isToolCallEventType('edit', event)) {
      mutationPaths.set(event.toolCallId, event.input.path);
      addedLineCounts.set(event.toolCallId, countEditLines(event.input.edits));
      return;
    }
    if (!isToolCallEventType('write', event)) {
      return;
    }
    mutationPaths.set(event.toolCallId, event.input.path);
    const previous =
      ctx === undefined ? undefined : readExisting(ctx.cwd, event.input.path);
    const content =
      typeof event.input.content === 'string' ? event.input.content : '';
    addedLineCounts.set(
      event.toolCallId,
      addedLinesMissingFrom(previous, content).length,
    );
    if (previous === content) {
      identicalWrites.add(event.toolCallId);
    }
  });

  pi.on('tool_result', (event) => {
    const recordedPath = mutationPaths.get(event.toolCallId);
    mutationPaths.delete(event.toolCallId);
    const addedLines = addedLineCounts.get(event.toolCallId) ?? 0;
    addedLineCounts.delete(event.toolCallId);
    if (event.isError) {
      identicalWrites.delete(event.toolCallId);
      return;
    }
    if (!isEditToolResult(event) && !isWriteToolResult(event)) {
      return;
    }
    if (identicalWrites.delete(event.toolCallId)) {
      return;
    }
    const inputPath =
      typeof event.input?.path === 'string' ? event.input.path : undefined;
    const targetPath = recordedPath ?? inputPath;
    if (targetPath === undefined) {
      state.mutated = true;
      state.mutatedSinceReview = true;
      return;
    }
    recordMutation(state, targetPath, addedLines);
  });

  pi.events.on(REVIEW_NOTE_EVENT, (payload) => {
    if (isReviewNote(payload)) {
      state.notes.push(payload.text);
    }
  });

  registerSettleGuard(pi, {
    priority: SETTLE_PRIORITY.review,
    pending: (ctx) => {
      const settings = readSettings();
      const extraNotes = hasPendingJevNotes(pi) ? ['pending'] : [];
      return (
        reviewDecision({
          state,
          settings,
          notes: extraNotes,
          check: readCheckStatus(pi, ctx),
          rulesStatus: readRulesStatus(pi),
        }) !== undefined
      );
    },
    handle: (event, ctx) => {
      const settings = readSettings();
      const jevBatch = pullJevNotes(pi);
      const jevNotes =
        jevBatch?.text !== undefined && jevBatch.text.length > 0
          ? [jevBatch.text]
          : [];
      const check = readCheckStatus(pi, ctx);
      const rulesStatus = readRulesStatus(pi);
      const signals = collectReviewSignals({
        state,
        check,
        rulesStatus,
        hasJevNotes: jevNotes.length > 0,
        settings: settings.review,
      });
      const decision = reviewDecision({
        state,
        settings,
        notes: jevNotes,
        check,
        rulesStatus,
      });
      const details =
        decision?.isCodeReview === true
          ? formatReviewDetails({
            files: [...state.changedFiles],
            check,
            rulesStatus,
            signals,
          })
          : '';

      markReviewSteered(state, {
        countPass:
          decision?.isCodeReview ??
          (state.steeredThisTurn
            ? state.mutatedCodeSinceReview
            : state.mutatedCode),
      });
      if (decision === undefined) {
        return;
      }

      jevBatch?.confirmDelivered();
      return withHiddenSteer({
        event,
        customType: REVIEW_STEER_TYPE,
        content: `${decision.steer}${details}${formatCheckNote(check)}`,
      });
    },
  });
}

export function formatCheckNote(check: CheckStatus | undefined): string {
  if (check?.green === true && check.command !== undefined) {
    return `\n\nThe detected project check \`${check.command}\` passed after the latest successful file mutation in this user turn. Reuse that result if this review changes no files; rerun it after any further mutation.`;
  }
  if (check?.outcome === CHECK_OUTCOME.failed && check.command !== undefined) {
    return `\n\nLast check failed: \`${check.command}\`. Fix the failure and rerun it before finishing.`;
  }
  if (check?.outcome === CHECK_OUTCOME.unknown) {
    return '\n\nThe project check could not be detected, so this review has no pass to reuse. Run the project check yourself if you can tell which command it is.';
  }
  return '';
}

function formatReviewDetails({
  files,
  check,
  rulesStatus,
  signals,
}: {
  readonly files: readonly string[];
  readonly check: CheckStatus | undefined;
  readonly rulesStatus: RulesStatus | undefined;
  readonly signals: ReviewSignals;
}): string {
  return `${formatFilesBlock(files)}${formatOpenNotesBlock(rulesStatus?.openNotes)}${formatDegradedBlock(rulesStatus?.degradedRules)}${formatCheckGapsBlock(check)}${formatMissingTestsBlock(signals)}${formatLargeDiffBlock(signals)}`;
}

function formatCheckGapsBlock(check: CheckStatus | undefined): string {
  const missing = check?.missingCommands ?? [];
  if (missing.length === 0) {
    return '';
  }
  return `\n\nChecks that did not pass after the latest edit: ${missing.map((entry) => `\`${entry}\``).join(', ')}. Run them before finishing, or explain why they cannot run.`;
}

function formatMissingTestsBlock(signals: ReviewSignals): string {
  if (!signals.missingTestsForNonTrivialSource) {
    return '';
  }
  return '\n\nThis run added a non-trivial amount of source code and changed no test file. Check whether the existing tests cover the new behavior, and add or update a test where they do not.';
}

function formatLargeDiffBlock(signals: ReviewSignals): string {
  if (!signals.largeDiffWithoutJev) {
    return '';
  }
  return '\n\nThis run changed several source files or many lines without a semantic review. Focus on contracts, error handling and decomposition by intent (rule 20), and do not restructure code that this run did not change.';
}

function formatFilesBlock(files: readonly string[]): string {
  if (files.length === 0) {
    return '';
  }
  const unique = [...new Set(files)].sort();
  return `\n\nChanged files this turn: ${unique.map((file) => `\`${file}\``).join(', ')}.`;
}

function formatOpenNotesBlock(
  openNotes: readonly OpenRuleNotes[] | undefined,
): string {
  if (openNotes === undefined || openNotes.length === 0) {
    return '';
  }
  const lines = [...openNotes]
    .sort((left, right) =>
      left.target < right.target ? -1 : left.target > right.target ? 1 : 0,
    )
    .map(
      (entry) =>
        `- \`${entry.target}\`: ${[...new Set(entry.rules)].join(', ')}`,
    );
  return `\n\nUnresolved mechanical notes this turn (verify or fix):\n${lines.join('\n')}`;
}

function formatDegradedBlock(
  degradedRules: readonly string[] | undefined,
): string {
  if (degradedRules === undefined || degradedRules.length === 0) {
    return '';
  }
  return `\n\nRules degraded by circuit breaker this turn (re-check manually): ${degradedRules.join(', ')}.`;
}
