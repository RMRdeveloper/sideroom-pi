import assert from 'node:assert/strict';
import test from 'node:test';
import {
  type AskParams,
  type AskQuestion,
  type AskResult,
  normalizeQuestions,
} from './model.ts';
import { runAskUi } from './ui.ts';

const ENTER = '\r';
const TAB = '\t';
const ESCAPE = '\x1b';
const DOWN = '\x1b[B';
const UP = '\x1b[A';

interface MountedAsk {
  readonly press: (data: string) => void;
  readonly screen: () => string;
  readonly answer: () => AskResult | undefined;
}

function mountAsk(params: AskParams): MountedAsk {
  const questions: readonly AskQuestion[] = normalizeQuestions(params.questions);
  let component:
    | {
      render(width: number): string[];
      handleInput(data: string): void;
    }
    | undefined;
  let settled: AskResult | undefined;
  const tui = { terminal: { columns: 80, rows: 40 }, requestRender() {} };
  const theme = {
    fg: (_color: string, text: string) => text,
    bg: (_color: string, text: string) => text,
    bold: (text: string) => text,
  };
  const host = {
    async custom(
      factory: (
        terminal: unknown,
        themeContext: unknown,
        keybindings: unknown,
        done: (value: AskResult) => void,
      ) => unknown,
    ): Promise<AskResult | undefined> {
      component = factory(tui, theme, {}, (value) => {
        settled = value;
      }) as typeof component;
      return settled;
    },
  };

  void runAskUi(host as unknown as Parameters<typeof runAskUi>[0], questions);

  return {
    press: (data) => {
      component?.handleInput(data);
    },
    screen: () => (component?.render(80) ?? []).join('\n'),
    answer: () => settled,
  };
}

function oneQuestion(): AskParams {
  return {
    questions: [
      {
        id: 'scope',
        prompt: 'Who should receive the first rollout?',
        options: [
          { value: 'pilot', label: 'Pilot with one team' },
          { value: 'all', label: 'Roll out to every team now' },
        ],
        recommendationIndex: 0,
      },
    ],
  };
}

function twoQuestions(): AskParams {
  const [first] = oneQuestion().questions;
  if (first === undefined) {
    throw new Error('The two-question fixture needs a first question.');
  }
  return {
    questions: [
      first,
      {
        id: 'store',
        prompt: 'Where should sessions live?',
        options: [
          { value: 'memory', label: 'Keep sessions in memory' },
          { value: 'redis', label: 'Use Redis to survive restarts' },
        ],
        recommendationIndex: 1,
      },
    ],
  };
}

function typeText(ask: MountedAsk, text: string): void {
  for (const letter of text) {
    ask.press(letter);
  }
}

test('waits on the submit step before sending a single question', () => {
  const ask = mountAsk(oneQuestion());
  assert.match(ask.screen(), /Submit/u);

  ask.press('1');

  assert.match(ask.screen(), /Send answers/u);
  assert.equal(ask.answer(), undefined);

  ask.press(ENTER);

  const result = ask.answer();
  assert.ok(result);
  assert.equal(result.cancelled, false);
  assert.deepEqual(
    result.answers.map((answer) => answer.label),
    ['Pilot with one team'],
  );
  assert.equal(result.note, undefined);
});

test('saves the note the user writes on the submit step', () => {
  const ask = mountAsk(oneQuestion());
  ask.press('1');
  ask.press(DOWN);
  assert.match(ask.screen(), /> Add a note/u);

  ask.press(ENTER);
  assert.match(ask.screen(), /Note for these answers/u);
  typeText(ask, 'Only one team');
  assert.match(ask.screen(), /Only one team/u);

  ask.press(ENTER);
  assert.match(ask.screen(), /Note: Only one team/u);
  assert.match(ask.screen(), /> Edit note/u);

  ask.press(UP);
  ask.press(ENTER);

  assert.equal(ask.answer()?.note, 'Only one team');
});

test('leaves the note editor without keeping an unsaved note', () => {
  const ask = mountAsk(oneQuestion());
  ask.press('1');
  ask.press(DOWN);
  ask.press(ENTER);
  typeText(ask, 'draft');

  ask.press(ESCAPE);

  assert.doesNotMatch(ask.screen(), /Note:/u);
  assert.match(ask.screen(), /> Add a note/u);

  ask.press(UP);
  ask.press(ENTER);

  assert.equal(ask.answer()?.note, undefined);
});

test('cancels the whole batch from the submit step', () => {
  const ask = mountAsk(oneQuestion());
  ask.press('1');
  ask.press(ESCAPE);

  assert.equal(ask.answer()?.cancelled, true);
});

test('keeps the note while another question is still unanswered', () => {
  const ask = mountAsk(twoQuestions());
  ask.press('1');
  ask.press(TAB);
  ask.press(ENTER);
  assert.equal(ask.answer(), undefined);

  ask.press(DOWN);
  ask.press(ENTER);
  typeText(ask, 'wait');
  ask.press(ENTER);

  ask.press(TAB);
  ask.press(TAB);
  ask.press('1');

  assert.match(ask.screen(), /Note: wait/u);

  ask.press(ENTER);

  const result = ask.answer();
  assert.ok(result);
  assert.equal(result.note, 'wait');
  assert.equal(result.answers.length, 2);
});
