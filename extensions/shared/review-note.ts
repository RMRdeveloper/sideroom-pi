import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

export const REVIEW_NOTE_EVENT = 'sideroom:review-note';
const JEV_NOTES_PENDING_EVENT = 'sideroom:jev-notes-pending';
const JEV_NOTES_PULL_EVENT = 'sideroom:jev-notes-pull';

export interface ReviewNote {
  readonly text: string;
}

export interface JevNotesBatch {
  readonly text: string | undefined;
  readonly confirmDelivered: () => void;
}

interface JevPendingRequest {
  pending: boolean;
}

interface JevPullRequest {
  batch: JevNotesBatch | undefined;
}

export function isReviewNote(value: unknown): value is ReviewNote {
  return (
    typeof value === 'object' &&
    value !== null &&
    'text' in value &&
    typeof value.text === 'string'
  );
}

export function registerJevNotesChannel(
  pi: ExtensionAPI,
  handlers: {
    readonly hasPending: () => boolean;
    readonly pull: () => JevNotesBatch;
  },
): void {
  pi.events.on(JEV_NOTES_PENDING_EVENT, (payload) => {
    const request = payload as JevPendingRequest;
    if (handlers.hasPending()) {
      request.pending = true;
    }
  });
  pi.events.on(JEV_NOTES_PULL_EVENT, (payload) => {
    const request = payload as JevPullRequest;
    request.batch = handlers.pull();
  });
}

export function hasPendingJevNotes(pi: ExtensionAPI): boolean {
  const request: JevPendingRequest = { pending: false };
  pi.events.emit(JEV_NOTES_PENDING_EVENT, request);
  return request.pending;
}

export function pullJevNotes(pi: ExtensionAPI): JevNotesBatch | undefined {
  const request: JevPullRequest = { batch: undefined };
  pi.events.emit(JEV_NOTES_PULL_EVENT, request);
  return request.batch;
}
