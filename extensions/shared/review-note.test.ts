import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createEventBus,
  type ExtensionAPI,
} from '@earendil-works/pi-coding-agent';
import {
  hasPendingJevNotes,
  isReviewNote,
  pullJevNotes,
  registerJevNotesChannel,
  REVIEW_NOTE_EVENT,
} from './review-note.ts';

const REVIEW_NOTE_CHANNEL = 'sideroom:review-note';
const REVIEW_NOTE_TEXT = 'Rename the helper so the caller reads the flow.';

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

test('answers on the shared review note channel', () => {
  assert.equal(REVIEW_NOTE_EVENT, REVIEW_NOTE_CHANNEL);
});

test('accepts a value that carries review note text', () => {
  assert.equal(isReviewNote({ text: REVIEW_NOTE_TEXT }), true);
  assert.equal(isReviewNote({ text: '', display: false }), true);
});

test('rejects a value that carries no review note text', () => {
  assert.equal(isReviewNote(undefined), false);
  assert.equal(isReviewNote(null), false);
  assert.equal(isReviewNote(REVIEW_NOTE_TEXT), false);
  assert.equal(isReviewNote({}), false);
  assert.equal(isReviewNote({ text: 1 }), false);
});

test('pulls buffered Jev notes and confirms delivery on demand', () => {
  const pi = createEventApi();
  assert.equal(hasPendingJevNotes(pi), false);
  assert.equal(pullJevNotes(pi), undefined);

  let delivered = false;
  let pending = true;
  registerJevNotesChannel(pi, {
    hasPending: () => pending,
    pull: () => {
      pending = false;
      return {
        text: REVIEW_NOTE_TEXT,
        confirmDelivered: () => {
          delivered = true;
        },
      };
    },
  });

  assert.equal(hasPendingJevNotes(pi), true);
  const batch = pullJevNotes(pi);
  assert.equal(batch?.text, REVIEW_NOTE_TEXT);
  assert.equal(delivered, false);
  batch?.confirmDelivered();
  assert.equal(delivered, true);
  assert.equal(hasPendingJevNotes(pi), false);
});
