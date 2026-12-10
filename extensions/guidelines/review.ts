import { readFileSync } from 'node:fs';
import {
  type ExtensionAPI,
  isEditToolResult,
  isToolCallEventType,
  isWriteToolResult,
} from '@earendil-works/pi-coding-agent';
import {
  CHECK_OUTCOME,
  type CheckStatus,
  readCheckStatus,
} from '../shared/check-status.ts';
import {
  DEFAULT_SIDEROOM_SETTINGS,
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
  mutatedSinceReview: boolean;
  steeredThisTurn: boolean;
  notesSteeredThisTurn: boolean;
  reviewPasses: number;
  readonly changedFiles: Set<string>;
  notes: string[];
}

export interface ReviewGuardOptions {
  readonly loadSettings?: () => SideroomSettings;
}

export function createReviewState(): ReviewState {
  return {
    mutated: false,
    mutatedSinceReview: false,
    steeredThisTurn: false,
    notesSteeredThisTurn: false,
    reviewPasses: 0,
    changedFiles: new Set(),
    notes: [],
  };
}

export function resetReviewTurn(state: ReviewState): void {
  state.mutated = false;
  state.mutatedSinceReview = false;
  state.steeredThisTurn = false;
  state.notesSteeredThisTurn = false;
  state.reviewPasses = 0;
  state.changedFiles.clear();
  state.notes = [];
}

export function shouldReview(
  state: ReviewState,
  maxPasses: number = DEFAULT_SIDEROOM_SETTINGS.review.maxPasses,
): boolean {
  if (!state.steeredThisTurn) {
    return state.mutated || state.notes.length > 0;
  }
  return state.mutatedSinceReview && state.reviewPasses < maxPasses;
}

export function pendingReviewSteer(
  state: ReviewState,
  maxPasses: number = DEFAULT_SIDEROOM_SETTINGS.review.maxPasses,
  extraNotes: readonly string[] = [],
): string | undefined {
  const allNotes = [...state.notes, ...extraNotes];
  const hasNotes = allNotes.length > 0;

  if (!state.steeredThisTurn && (state.mutated || hasNotes)) {
    return withNotes(
      state.mutated ? REVIEW_STEER : WORKFLOW_REVIEW_STEER,
      allNotes,
    );
  }
  if (state.mutatedSinceReview && state.reviewPasses < maxPasses) {
    return withNotes(REVIEW_STEER, allNotes);
  }
  if (state.steeredThisTurn && !state.notesSteeredThisTurn && hasNotes) {
    return withNotes(
      state.mutated ? REVIEW_NOTES_STEER : WORKFLOW_REVIEW_STEER,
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
  state.changedFiles.clear();
  state.notes = [];
}

function withNotes(lead: string, notes: readonly string[]): string {
  return [lead, ...notes].join('\n\n');
}

function sameAsExistingFile(
  cwd: string,
  path: string,
  content: string,
): boolean {
  const absolute = resolveFileToolPath(cwd, path);
  if (absolute === undefined) {
    return false;
  }
  try {
    return readFileSync(absolute, 'utf8') === content;
  } catch (error) {
    if (isMissingFile(error)) {
      return false;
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

  pi.on('tool_call', (event, ctx) => {
    if (isToolCallEventType('edit', event)) {
      mutationPaths.set(event.toolCallId, event.input.path);
      return;
    }
    if (!isToolCallEventType('write', event)) {
      return;
    }
    mutationPaths.set(event.toolCallId, event.input.path);
    if (
      ctx !== undefined &&
      sameAsExistingFile(ctx.cwd, event.input.path, event.input.content)
    ) {
      identicalWrites.add(event.toolCallId);
    }
  });

  pi.on('tool_result', (event) => {
    const recordedPath = mutationPaths.get(event.toolCallId);
    mutationPaths.delete(event.toolCallId);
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
    state.mutated = true;
    state.mutatedSinceReview = true;
    const inputPath =
      typeof event.input?.path === 'string' ? event.input.path : undefined;
    const targetPath = recordedPath ?? inputPath;
    if (targetPath !== undefined && targetPath.trim().length > 0) {
      state.changedFiles.add(targetPath);
    }
  });

  pi.events.on(REVIEW_NOTE_EVENT, (payload) => {
    if (isReviewNote(payload)) {
      state.notes.push(payload.text);
    }
  });

  registerSettleGuard(pi, {
    priority: SETTLE_PRIORITY.review,
    pending: () => {
      const settings = readSettings();
      const extraNotes = hasPendingJevNotes(pi) ? ['pending'] : [];
      return (
        pendingReviewSteer(state, settings.review.maxPasses, extraNotes) !==
        undefined
      );
    },
    handle: (event, ctx) => {
      const settings = readSettings();
      const jevBatch = pullJevNotes(pi);
      const jevNotes =
        jevBatch?.text !== undefined && jevBatch.text.length > 0
          ? [jevBatch.text]
          : [];
      const steer = pendingReviewSteer(
        state,
        settings.review.maxPasses,
        jevNotes,
      );
      if (steer === undefined) {
        return;
      }
      const isCodeReview = !state.steeredThisTurn
        ? state.mutated
        : state.mutatedSinceReview;
      const changedFiles = [...state.changedFiles];
      const check = readCheckStatus(pi, ctx);
      const rulesStatus = readRulesStatus(pi);
      const hasRulesIssues =
        (rulesStatus?.degradedRules.length ?? 0) > 0 ||
        (rulesStatus?.openNotes.length ?? 0) > 0;
      const hasAnyNotes = state.notes.length > 0 || jevNotes.length > 0;

      markReviewSteered(state, { countPass: isCodeReview });

      if (
        settings.review.skipWhenVerified &&
        isCodeReview &&
        check?.green === true &&
        check.command !== undefined &&
        !hasAnyNotes &&
        !hasRulesIssues
      ) {
        return;
      }

      jevBatch?.confirmDelivered();
      const details = isCodeReview
        ? formatReviewDetails({
          files: changedFiles,
          rulesStatus,
        })
        : '';
      return withHiddenSteer({
        event,
        customType: REVIEW_STEER_TYPE,
        content: `${steer}${details}${formatCheckNote(check)}`,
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
  rulesStatus,
}: {
  readonly files: readonly string[];
  readonly rulesStatus: RulesStatus | undefined;
}): string {
  return `${formatFilesBlock(files)}${formatOpenNotesBlock(rulesStatus?.openNotes)}${formatDegradedBlock(rulesStatus?.degradedRules)}`;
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
