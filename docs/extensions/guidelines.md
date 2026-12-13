# Guidelines gate

A short, always-on system-prompt reminder plus a hard gate: `write` and `edit`
are blocked until the agent has fully read the packaged coding skill and, for a
supported target, the matching complete language guide.

## Tool

`extensions/guidelines/index.ts` registers `sideroom_guidelines`. Call it with
`{ "path": "src/example.ts" }`, `{ "paths": ["src/a.ts", "cmd/b.go"] }`, and
optional `{ "force": true }` before editing. The target files need not exist;
only their extensions select guides. `execute.ts` reads the complete packaged
skill and matching compact language delta guide(s) using `catalog.ts`;
unsupported extensions return only the general skill. When `ctx.isProjectTrusted()`
is `true`, `execute.ts` also appends optional read-only project-local sections
from `.pi/sideroom/guidelines.md` and `.pi/sideroom/languages/<guide>.md`
(bounded strictly inside `cwd`). Only missing documents are returned in later
calls unless `force: true` is passed: a second language does not repeat the
general skill, and an already-loaded target gets a short acknowledgement. Only
completed, verified deliveries count; the acknowledgement authorizes nothing
new. It never reads or writes the target file.

The tool requires Pi 1.2.0 or later and uses `model-only` exposure: nested
callers cannot load documents and discard them before the agent sees them. It
declares `executionMode: 'parallel'`, so a first-turn batch can load the guides
while it reads the files. The guard records a load only on a successful
`tool_execution_end` whose text
exactly matches every document returned by that execution, after all
`tool_execution_end`. A direct `read` counts only after that same final
delivery: canonical path, complete file text, no nested caller, and no error or
truncation. A `tool_result` alone does not authorize. Failed, cancelled, changed,
or partial results do not authorize any document from that call. An in-memory
receipt is consumed on delivery and discarded on reset; no state is written to
the target repository. Full packaged `read` calls remain supported and can be
combined with tool loads. Reuse loaded guides in the same run, loading any
additional language as needed. Reload after a new run or compaction.

## Reminder

On every `before_agent_start`, `guidelines` appends `GUIDELINES_REMINDER` to the
system prompt (idempotently — it never appends twice). It points at:

- `skills/sideroom-guidelines/SKILL.md` (`GUIDELINE_SKILL_PATH`).
- The exact language guide under
  `skills/sideroom-guidelines/references/languages/` for the target extension.

The language guides sit on one dense index line, one `extension → path` entry
per language, rather than one sentence each: the same paths and the same
requirement, a fraction of the tokens the reminder costs on every turn.
`prompt.test.ts` caps the reminder's length so the budget cannot drift back up.

The canonical seed, `assets/artifacts/GUIDELINES_TEMPLATE.md`, is never pasted
into the prompt.

## Read gate

- Only targets with a language guide are gated. Extensions outside the language
  map (Markdown, JSON, YAML, TOML, text and similar) never require a guide, so a
  documentation or configuration edit costs no loading turn.
- A read counts only when it succeeds, is **not** truncated, and uses **no**
  `offset` or `limit`. Same-named files elsewhere do not count.
- Paths are canonicalized (`~`, leading `@`, relative to `cwd`, `realpath`) so
  only the packaged files satisfy the gate.
- On `tool_call` for `edit`/`write`, `mutationBlockReason()` returns a block
  reason listing the required paths until they have been read.
- Either `sideroom_guidelines` or `read` can satisfy the gate. If both are
  inactive, the block asks the agent to enable one.
- Loaded documents and pending tool receipts reset on `session_start`,
  `session_compact` (a summary may drop the guides from context mid-run), and
  `session_tree` (another branch of the session). Elsewhere only the per-call
  receipts are dropped: by default (`guidelines.ttlTurns: 0`) a loaded document
  stays valid for the whole session, because a guide already in the history is
  still in context. A positive `guidelines.ttlTurns` in
  `getAgentDir()/sideroom.json` restores expiry by number of runs instead.

## Language map

| Target extension | Guide |
| --- | --- |
| `.js`, `.jsx`, `.mjs`, `.cjs` | `javascript.md` |
| `.java` | `java.md` |
| `.php` | `php-laravel.md` |
| `.ts`, `.tsx`, `.mts`, `.cts` | `typescript.md` |
| `.py`, `.pyi` | `python.md` |
| `.go` | `go.md` |
| `.rs` | `rust.md` |
| anything else | shared skill table only |

`SKILL.md` carries all 20 canonical rules once; each language guide under
`references/languages/` is a compact delta (`<= 140` lines) with idioms and
exceptions for that language. The catalog lives in `extensions/guidelines/catalog.ts`.

## Review steer

After a successful `write`/`edit`, `review.ts` appends one hidden steer at a
quiet `agent_before_settle` boundary. It asks the agent to finish any remaining
requested implementation, then review only the changes introduced by this run
against the loaded language guide. It fixes demonstrated violations caused by
the change, preserves required behavior, and avoids unrelated refactors. The
agent reuses successful relevant checks performed after the latest mutation
and runs only missing, failed or stale checks. The done observer shares its actual
green status, detected command, and outcome through `sideroom:check-status`.
Only a green result is a pass to reuse. An unknown detection is not a pass.
After a corrective edit, earlier checks are stale again. Done never forces a continuation
to run checks. If the
guide has left context, the steer asks for a fresh full read.

The steer explicitly includes rule 20, Decomposition by intent (structural):
extract coherent operations when names and contracts make the caller's flow
understandable without the implementation, even with one caller. It rejects
splits made only to shorten functions and keeps tightly coupled steps together
when separation would need shared mutable state, excessive parameters, or
reading both functions. Length is a review signal, never a limit or blocking
check. This criterion applies only to changes introduced by the run.

- Bounded passes per turn: after the first review fires, a corrective edit
  re-arms the review up to `review.maxPasses` (default `2`, configurable in
  `getAgentDir()/sideroom.json`). Each code review steer lists the files changed
  in that pass, surfaces the checks that failed or did not run, lists
  unresolved mechanical notes and rules degraded by the circuit breaker from
  `sideroom:rules-status`, and carries Jev notes pulled via `pullJevNotes`.
- Signal-driven default: with `review.skipWhenVerified` at its default `true`,
  a code review fires only when at least one signal is present.
  - A detected check is not green, including one that did not run after the
    last edit, one that failed, and an undetectable project check.
  - An actionable mechanical note or a degraded rule is open.
  - A semantic note is waiting.
  - The run added at least `review.nonTrivialSourceLines` (default `15`) lines
    of source code, changed no test file, and the project has a test setup.
  - The run changed at least `review.unreviewedDiffFiles` (default `3`) source
    files or `review.unreviewedDiffLines` (default `80`) source lines with no
    semantic review.

  A verified, clean run therefore ends without another turn. Setting
  `skipWhenVerified: false` restores one review for every code change.
- Documentation and configuration edits alone never arm a code review. A
  semantic note about the questionnaire or the board still does.
- Pass 2 needs a new signal. If the corrective edits leave every check green and
  add no notes or actionable warnings, the run closes instead of reviewing
  again by inertia.
- Successful mutations or semantic notes arm the review; a failed `write`/`edit`
  alone does not. Notes without code changes use an evidence-based question/task
  review, respect user answers, and require checks only if code changes.
- Skipped when the run was aborted (Escape) or errored, any message is queued,
  or an earlier handler requested continuation; the review and its notes stay
  armed for the next quiet boundary.
- Review state resets on `input` (`source: 'interactive'` or `'rpc'`) that
  arrives while the agent is idle, and on `session_start`. A message typed
  while the agent runs joins the current run as a steer or follow-up and does
  not re-arm the review. It deliberately does *not* reset on
  `before_agent_start` (that would re-arm every steer continuation into an
  infinite loop) or on `session_compact` (compaction may interrupt a run
  mid-edit; the review still applies once the run settles).
- The steer travels as a hidden `custom_message` entry (`display: false`,
  `customType: 'sideroom-guidelines-review'`) returned from
  `agent_before_settle` with `continue: true`, so the review stays inside the
  same run. Entries earlier handlers proposed are kept. It does not go through
  `input` or `before_agent_start`, so it neither resets its own state nor
  appends another reminder.
- `agent_settled` is not used: Pi documents it as notification-only, and a
  steer sent there opens a second run after the user saw the agent stop.
- The shared settle guard gives review and semantic follow-ups priority over
  checks in every extension loading order. Necessary background Jev reviews
  are drained first, so their notes are present before any stage selects its
  steer. Explain has no settle hook or continuation.

### Semantic notes from Jev

`jev` does not append its findings to the tool result. It emits each note on
`pi.events` as `sideroom:review-note` (`extensions/shared/review-note.ts`), and
the review collects them for the current turn.

- Notes gathered before the review fires ride the review steer, after the
  review text.
- Notes that arrive after the review fired, because the review's own fixes drew
  new ones, get one follow-up steer per turn. A second batch in the same turn is
  held, so a fix that draws new notes cannot keep the run going.
- A note alone can start one evidence-based review of the questionnaire or task. It does not start a code review or require checks unless the code changed.
- A follow-up that yields to an abort, an error, or a pending user message keeps
  its notes for the next boundary. An idle user prompt drops them with the rest
  of the turn state. Malformed payloads are ignored.

## Scope and language conventions

KISS, DRY, and YAGNI apply to demonstrated needs in the proposed change. They
never justify dropping user requirements, established contracts, required error
handling, compatibility, or meaningful tests. Extraction for a present
responsibility or testability is valid with one caller. Unrelated code stays
outside the review.

JavaScript and TypeScript guides also require an object destructured in the
parameter list when a function would take three or more parameters, including
optional/defaulted parameters. External signatures and public compatibility
contracts are preserved. These language conventions supplement the 20 canonical
rules and are loaded by the same read gate; they are reviewed rather than
mechanically blocked.

## Files

| File | Role |
| --- | --- |
| `extensions/guidelines/index.ts` | Registers the tool, guard, reminder injection/reset events, and review guard. |
| `extensions/guidelines/execute.ts` | Loads complete packaged documents without changing guard state. |
| `extensions/guidelines/guard.ts` | Tracks reads and complete tool deliveries, canonicalizes paths, and blocks mutations to gated targets. |
| `extensions/guidelines/catalog.ts` | Package-rooted skill and language-guide paths and shared language selection. |
| `extensions/guidelines/prompt.ts` | Builds and idempotently appends the reminder. |
| `extensions/guidelines/review.ts` | Arms the review steer on successful mutations, fires it once per turn, and carries Jev's notes. |

## Tests

`index.test.ts` covers blocking, accepted reads, truncation, compaction reset,
branch-change reset, the documentation exemption, guides that stay loaded across
prompts, and the inactive-read-tool case. `execute.test.ts` checks exact full contents,
every supported extension, unsupported targets, and document-loading failures.
`tool.test.ts` exercises the registered tool through delivery, partial or failed
results, cancellation, mixed `read` and tool loads, reuse, and all state resets.
`prompt.test.ts` covers idempotent appending.
`review.test.ts` covers the one-shot arm/fire cycle, the failed-mutation case,
abort and error outcomes, a pending user message, kept entries from earlier
handlers, input typed during a run, interactive vs. extension input resets,
`session_start` clearing, independence from `before_agent_start`, notes carried
in the review, the single late-note follow-up, notes kept across a yield,
malformed notes, and stale notes dropped on a new prompt. It also covers the
signal decision: a clean verified run, missing and failed checks, a non-trivial
source change without tests, a wide change without semantic notes, and a second
pass that needs a new signal to fire.
