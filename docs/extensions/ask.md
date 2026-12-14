# `sideroom_ask`

Ask the user one to four questions in one batch, each with a recommended
option. The answer set drives requirement clarification, preferences, and
decision confirmation.

## Contract

- One call is one questionnaire batch of **1–4 questions**.
- Each question has an `id`, a `prompt`, **2–4** `{ value, label }` options, and
  a recommendation. A question is a *single-selection question* unless it
  declares `selectionMode: "multiple"`.
- A single-selection question requires `recommendationIndex`. A
  multiple-selection question requires `recommendedIndices` with **at least
  one** entry and must not send `recommendationIndex`. Sending the field that
  does not match the declared mode is rejected with its own error.
- `label` (the tab label) is at most **16** characters; each option `label` is at
  most **60**. Inputs over a limit are rejected with a specific error, never
  truncated.
- `id`s must be unique within the batch.
- Question `label` is optional; it defaults to `Q1`, `Q2`, and so on.

A multiple-selection question still marks every recommended option but never
pre-checks it; the user picks each selection explicitly.

The UI always appends two rows the caller must **not** send:

- **Out of scope** — closes that thread.
- **Write a custom answer** — a free-text editor.

Both stay exclusive with the selections: choosing either replaces the answer
for that question.

The UI also offers an optional **note** on the submit step. It is the user's own
text, never a caller field, and the caller cannot ask for or suppress it.

## Non-interactive behavior

`ask` is TUI-only. In print, JSON, or RPC mode it returns an error that says the
questions need the interactive window and asks for ordinary conversation
instead, rather than hanging.

## TUI behavior

- **One question:** a flat option list that goes on to the **Submit** tab.
- **Multiple questions:** a tab per question plus a final **Submit** tab.
- The recommended option is marked and initially focused, but the user must
  still choose.
- `↑`/`↓` or a digit select; `Enter` confirms. `Tab`/`→` and
  `Shift+Tab`/`←` move between tabs. `Esc` cancels the whole batch.
- **Multiple selection:** a checkbox column appears on the caller options.
  `Space` or a digit toggles the focused option, `Enter` confirms the question,
  and the question stays unanswered until at least one option is picked.
  Unchecking the last option clears the answer again.
- Selecting the custom answer opens an editor; empty input returns to the list.
- Choosing an option never sends the batch by itself. Every answer leads to the
  submit step, including the only question of a single-question batch.
- **Submit** lists the answers, then two focusable rows: **Send answers** and
  **Add a note**, which reads **Edit note** once a note exists. `↑`/`↓` move
  between the rows, `Enter` acts on the focused one, and the focus starts on
  **Send answers**. It sends only when every question is answered; a note can be
  written at any time.
- The whole flow is a pure reducer in `extensions/ask/state.ts`: the view turns
  keys into intents, the reducer returns the next state and at most one finish
  effect, and the view renders that state.
- The note editor keeps `Shift+Enter` line breaks and trims surrounding
  whitespace. `Enter` saves, an empty note clears it, and `Esc` leaves without
  saving. A saved note is shown under the answers as `Note: …`.

## Result

The tool returns a text summary and structured `details`:

```ts
interface AskResult {
  readonly questions: readonly AskQuestion[];
  readonly answers: readonly AskAnswer[];
  readonly note?: string;
  readonly cancelled: boolean;
}
```

`note` exists only when the user wrote one on the submit step. It is passed
through with surrounding whitespace trimmed and any line breaks kept, so the
caller reads it verbatim.

A multiple-selection answer also carries `selections`, the picked options in
ascending option order, while `value`, `label`, and `index` mirror the first
one. `formatAnswerLines()` renders one line per answer (`user selected`,
`user wrote`, or `Out of scope`), listing every selection of a multiple
answer, and appends `Note: <text>` when the batch carries a note. When cancelled
or unavailable, `details` has empty `answers` and `cancelled: true`.

## Language

`ASK_PROMPT_GUIDELINES` tells the agent to write prompts, tab labels, and option
copy in the user's language while keeping ids, option values, and tool code in
English. TUI chrome stays English, which covers the submit rows and the note
heading; the note itself is the user's own text and is never translated.

## Choosing a recommendation

The agent supplies the recommended option; the tool marks it but does not
judge it or select it for the user. `ASK_PROMPT_GUIDELINES` directs the agent
to read the repository first, reuse established choices, and ask about
architectural decisions rather than assume them. Its recommendation favors
maintainability and growth for known needs over the lowest initial cost. It
states the upfront cost without assuming growth that has not been shown.

If a missing fact or figure could change the recommendation, the agent asks
for it first. The preliminary question still needs a defensible recommended
option, such as gathering the missing evidence, not an unsupported solution.
For architectural choices it describes each option's practical consequences
and gives a one-line reason for the recommendation. The user remains free to
choose any option.

## Files

| File | Role |
| --- | --- |
| `extensions/ask/index.ts` | Registers the tool, prompt metadata, and call/result rendering. |
| `extensions/ask/model.ts` | TypeBox schemas, wire-format decoding, parsing, limits, selection modes, and error messages. |
| `extensions/ask/selection.ts` | Pure multiple-selection reducer: toggling, ordering, and building the answer. |
| `extensions/ask/state.ts` | Questionnaire state and its pure reducer: tab, focus, answers, note, editor target, intents, and the finish effect. |
| `extensions/ask/execute.ts` | Validates, checks the UI mode, runs the UI, and builds the result. |
| `extensions/ask/ui.ts` | Key mapping, editor synchronisation, and rendering of the state. |

## Tests

`model.test.ts` covers limits, duplicate ids, recommendation rules per mode,
normalization, and the note line. `selection.test.ts` covers toggling and answer
building. `state.test.ts` covers the questionnaire reducer without a terminal.
`ui.test.ts` drives the submit step, the note editor, and cancellation through a
small fake TUI. `execute.test.ts` covers TUI and non-TUI modes and the note in
the tool text. `index.test.ts` covers registration and rendering.
