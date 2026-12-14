import type { ExtensionUIContext, Theme } from '@earendil-works/pi-coding-agent';
import {
  Editor,
  type EditorTheme,
  Key,
  matchesKey,
  visibleWidth,
  wrapTextWithAnsi,
} from '@earendil-works/pi-tui';
import {
  type AskAnswer,
  type AskQuestion,
  type AskResult,
  MULTIPLE_SELECTION_MODE,
  NOTE_PREFIX,
} from './model.ts';
import {
  type AskEditorTarget,
  type AskIntent,
  type AskState,
  askAllAnswered,
  askEditorText,
  askOptionsAt,
  askQuestionAt,
  askSelectedIndices,
  initialAskState,
  isReservedOption,
  reduceAsk,
  SUBMIT_ROW,
} from './state.ts';

interface EditorCopy {
  readonly heading: string;
  readonly subtitle: string;
  readonly hint: string;
}

function singleLineNote(note: string): string {
  return note.replaceAll(/\s+/gu, ' ').trim();
}

function sendRowColor(
  canSubmit: boolean,
  focused: boolean,
): 'accent' | 'text' | 'dim' {
  if (!canSubmit) {
    return 'dim';
  }
  return focused ? 'accent' : 'text';
}

function answerSummary(answer: AskAnswer): string {
  if (answer.selections === undefined || answer.selections.length === 0) {
    return answer.label;
  }
  return answer.selections.map((selection) => selection.label).join(', ');
}

export async function runAskUi(
  ui: Pick<ExtensionUIContext, 'custom'>,
  questions: readonly AskQuestion[],
): Promise<AskResult> {
  return ui.custom<AskResult>((tui, theme, _keybindings, done) => {
    let state = initialAskState(questions);
    let lastEditorTarget: AskEditorTarget | null = null;
    let cachedLines: string[] | undefined;

    const editorTheme: EditorTheme = {
      borderColor: (text) => theme.fg('accent', text),
      selectList: {
        selectedPrefix: (text) => theme.fg('accent', text),
        selectedText: (text) => theme.fg('accent', text),
        description: (text) => theme.fg('muted', text),
        scrollInfo: (text) => theme.fg('dim', text),
        noMatch: (text) => theme.fg('warning', text),
      },
    };
    const editor = new Editor(tui, editorTheme);

    function refresh(): void {
      cachedLines = undefined;
      tui.requestRender();
    }

    function syncEditor(): void {
      const target = state.editor;
      if (target === lastEditorTarget) {
        return;
      }
      lastEditorTarget = target;
      editor.setText(target === null ? '' : askEditorText(state, questions));
    }

    function finish(cancelled: boolean): void {
      done({
        questions,
        answers: Array.from(state.answers.values()),
        note: state.note.length > 0 ? state.note : undefined,
        cancelled,
      });
    }

    function apply(intent: AskIntent): void {
      const step = reduceAsk({ state, intent, questions });
      state = step.state;
      if (step.effect.kind === 'finish') {
        finish(step.effect.cancelled);
        return;
      }
      syncEditor();
      refresh();
    }

    editor.onSubmit = (value) => {
      apply({ kind: 'saveEditor', text: value });
    };

    function handleInput(data: string): void {
      if (state.editor !== null) {
        if (matchesKey(data, Key.escape)) {
          apply({ kind: 'closeEditor' });
          return;
        }
        editor.handleInput(data);
        refresh();
        return;
      }

      const question = askQuestionAt(state, questions);
      const options = askOptionsAt(state, questions);

      if (matchesKey(data, Key.tab) || matchesKey(data, Key.right)) {
        apply({ kind: 'cycleTab', delta: 1 });
        return;
      }
      if (matchesKey(data, Key.shift('tab')) || matchesKey(data, Key.left)) {
        apply({ kind: 'cycleTab', delta: -1 });
        return;
      }
      if (matchesKey(data, Key.up)) {
        apply({ kind: 'move', delta: -1 });
        return;
      }
      if (matchesKey(data, Key.down)) {
        apply({ kind: 'move', delta: 1 });
        return;
      }
      if (matchesKey(data, Key.enter)) {
        apply({ kind: 'confirm' });
        return;
      }

      const digit = optionIndexFromDigit(data, options.length);
      if (digit !== undefined && question !== undefined) {
        apply(
          question.selectionMode === MULTIPLE_SELECTION_MODE
            ? { kind: 'toggle', index: digit }
            : { kind: 'choose', index: digit },
        );
        return;
      }

      if (
        question?.selectionMode === MULTIPLE_SELECTION_MODE &&
        matchesKey(data, Key.space)
      ) {
        apply({ kind: 'toggle', index: state.optionIndex });
        return;
      }

      if (matchesKey(data, Key.escape)) {
        apply({ kind: 'finish', cancelled: true });
      }
    }

    function render(width: number): string[] {
      if (cachedLines !== undefined) {
        return cachedLines;
      }

      const lines: string[] = [];
      const renderWidth = Math.max(1, width);
      const question = askQuestionAt(state, questions);
      const options = askOptionsAt(state, questions);

      function addWrapped(text: string): void {
        lines.push(...wrapTextWithAnsi(text, renderWidth));
      }

      function addWrappedWithPrefix(prefix: string, text: string): void {
        const prefixWidth = visibleWidth(prefix);
        if (prefixWidth >= renderWidth) {
          addWrapped(prefix + text);
          return;
        }
        const wrapped = wrapTextWithAnsi(text, renderWidth - prefixWidth);
        const continuationPrefix = ' '.repeat(prefixWidth);
        for (let index = 0; index < wrapped.length; index += 1) {
          const part = wrapped[index];
          if (part === undefined) {
            continue;
          }
          lines.push(`${index === 0 ? prefix : continuationPrefix}${part}`);
        }
      }

      lines.push(theme.fg('accent', '─'.repeat(renderWidth)));
      addWrappedWithPrefix(' ', tabLine({ theme, state, questions }));
      lines.push('');

      function renderOptionList(): void {
        if (question === undefined) {
          return;
        }
        const isMultipleAnswer =
          question.selectionMode === MULTIPLE_SELECTION_MODE;
        const selected = askSelectedIndices(state, questions);
        for (let index = 0; index < options.length; index += 1) {
          const option = options[index];
          if (option === undefined) {
            continue;
          }
          if (option.isOutOfScope === true) {
            lines.push('');
          }
          const focused = index === state.optionIndex;
          const prefix = focused ? theme.fg('accent', '> ') : '  ';
          const color = focused ? 'accent' : 'text';
          let line = '';
          if (isMultipleAnswer && !isReservedOption(option)) {
            line += selected.includes(index)
              ? theme.fg('success', '[x] ')
              : theme.fg('dim', '[ ] ');
          }
          line += theme.fg(color, `${String(index + 1)}. ${option.label}`);
          if (option.isRecommended === true) {
            line = `${line} ${theme.fg('dim', 'recommended')}`;
          }
          addWrappedWithPrefix(prefix, line);
          if (option.description !== undefined) {
            addWrappedWithPrefix('     ', theme.fg('muted', option.description));
          }
        }
      }

      function renderEditorBody(copy: EditorCopy): void {
        addWrappedWithPrefix(
          ' ',
          theme.fg('accent', theme.bold(copy.heading)),
        );
        lines.push('');
        addWrappedWithPrefix(' ', theme.fg('muted', copy.subtitle));
        for (const line of editor.render(Math.max(1, renderWidth - 2))) {
          lines.push(` ${line}`);
        }
        lines.push('');
        addWrappedWithPrefix(' ', theme.fg('dim', copy.hint));
      }

      function editorCopy(target: AskEditorTarget): EditorCopy {
        if (target.kind === 'note') {
          return {
            heading: 'Note for these answers',
            subtitle: 'Sent with the answers',
            hint: 'Enter save · Shift+Enter new line · Esc back',
          };
        }
        return {
          heading: question?.prompt ?? '',
          subtitle: 'Custom answer',
          hint: 'Enter save · Esc back to options',
        };
      }

      function renderSubmitPage(): void {
        for (const entry of questions) {
          const answer = state.answers.get(entry.id);
          const name = theme.fg('muted', `${entry.label}: `);
          if (answer === undefined) {
            addWrappedWithPrefix(
              ' ',
              `${name}${theme.fg('warning', 'not answered')}`,
            );
            continue;
          }
          let kind = '';
          if (answer.outOfScope) {
            kind = 'out of scope · ';
          } else if (answer.wasCustom) {
            kind = 'custom · ';
          }
          addWrappedWithPrefix(
            ' ',
            `${name}${theme.fg('dim', kind)}${theme.fg('text', answerSummary(answer))}`,
          );
        }
        if (state.note.length > 0) {
          addWrappedWithPrefix(
            ' ',
            `${theme.fg('muted', NOTE_PREFIX)}${theme.fg('text', singleLineNote(state.note))}`,
          );
        }
        lines.push('');
        const canSubmit = askAllAnswered(state, questions);
        const sendFocused = state.submitRow === SUBMIT_ROW.send;
        addWrappedWithPrefix(
          sendFocused ? theme.fg('accent', '> ') : '  ',
          theme.fg(sendRowColor(canSubmit, sendFocused), 'Send answers'),
        );
        const noteFocused = state.submitRow === SUBMIT_ROW.note;
        addWrappedWithPrefix(
          noteFocused ? theme.fg('accent', '> ') : '  ',
          theme.fg(
            noteFocused ? 'accent' : 'text',
            state.note.length > 0 ? 'Edit note' : 'Add a note',
          ),
        );
        lines.push('');
        if (!canSubmit) {
          const missing = questions
            .filter((entry) => !state.answers.has(entry.id))
            .map((entry) => entry.label)
            .join(', ');
          addWrappedWithPrefix(
            ' ',
            theme.fg('warning', `Answer ${missing} to continue`),
          );
        }
        addWrappedWithPrefix(' ', theme.fg('dim', submitHint(canSubmit)));
      }

      function submitHint(canSubmit: boolean): string {
        if (state.submitRow === SUBMIT_ROW.note) {
          return 'Enter edit · Up back · Esc cancel';
        }
        if (!canSubmit) {
          return 'Down note · Esc cancel';
        }
        return 'Enter send · Down note · Esc cancel';
      }

      if (state.editor !== null) {
        renderEditorBody(editorCopy(state.editor));
      } else if (state.tab === questions.length) {
        renderSubmitPage();
      } else if (question !== undefined) {
        addWrappedWithPrefix(
          ' ',
          theme.fg('accent', theme.bold(question.prompt)),
        );
        const saved = state.answers.get(question.id);
        if (saved !== undefined) {
          addWrappedWithPrefix(
            ' ',
            theme.fg('muted', `Current: ${answerSummary(saved)}`),
          );
        }
        lines.push('');
        renderOptionList();
      }

      if (state.editor === null && state.tab !== questions.length) {
        lines.push('');
        if (
          question?.selectionMode === MULTIPLE_SELECTION_MODE &&
          askSelectedIndices(state, questions).length === 0
        ) {
          addWrappedWithPrefix(
            ' ',
            theme.fg('warning', 'Select at least one option'),
          );
        }
        const count = String(options.length);
        let help = `↑↓ or 1–${count} · Enter · Tab next · Esc cancel`;
        if (question?.selectionMode === MULTIPLE_SELECTION_MODE) {
          help = `↑↓ or 1–${count} toggle · Space toggle · Enter confirm · Tab next · Esc cancel`;
        }
        addWrappedWithPrefix(' ', theme.fg('dim', help));
      }
      lines.push(theme.fg('accent', '─'.repeat(renderWidth)));

      cachedLines = lines;
      return lines;
    }

    return {
      render,
      invalidate: () => {
        cachedLines = undefined;
      },
      handleInput,
    };
  });
}

interface TabLineInput {
  readonly theme: Theme;
  readonly state: AskState;
  readonly questions: readonly AskQuestion[];
}

function tabLine({ theme, state, questions }: TabLineInput): string {
  const tabs: string[] = [];
  for (let index = 0; index < questions.length; index += 1) {
    const entry = questions[index];
    if (entry === undefined) {
      continue;
    }
    const isActive = index === state.tab;
    const isAnswered = state.answers.has(entry.id);
    const mark = isAnswered ? '●' : '○';
    const color = isAnswered ? 'success' : 'muted';
    const text = ` ${mark} ${entry.label} `;
    tabs.push(
      isActive
        ? theme.bg('selectedBg', theme.fg('text', text))
        : theme.fg(color, text),
    );
  }
  const isSubmitTab = state.tab === questions.length;
  const canSubmit = askAllAnswered(state, questions);
  const submitText = ' Submit ';
  tabs.push(
    isSubmitTab
      ? theme.bg('selectedBg', theme.fg('text', submitText))
      : theme.fg(canSubmit ? 'success' : 'dim', submitText),
  );
  return tabs.join(' ');
}

function optionIndexFromDigit(
  data: string,
  optionCount: number,
): number | undefined {
  if (data.length !== 1) {
    return undefined;
  }
  const code = data.charCodeAt(0);
  if (code < 49 || code > 57) {
    return undefined;
  }
  const index = code - 49;
  if (index >= optionCount) {
    return undefined;
  }
  return index;
}
