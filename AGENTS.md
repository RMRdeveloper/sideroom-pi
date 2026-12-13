# AGENTS.md

## Scope

Sideroom is a global Pi package. Each tool lives in `extensions/<name>/` with
`index.ts` as the Pi entry (`export default`). Do not add a slash command, a
standalone CLI, project-local harness files, or a subprocess wrapper around Pi.

`assets/artifacts/GUIDELINES_TEMPLATE.md` is the canonical seed. Do not dump
it into the system prompt. `extensions/guidelines/` injects a short reminder;
`skills/sideroom-guidelines/` is the on-demand checklist and complete language guides.

## Source of truth

- `extensions/research/index.ts` registers the `sideroom_research`
  tool, rejects duplicate active requests, and cancels active work on session
  start, branch navigation and shutdown. `delivery.ts` owns report delivery,
  acknowledgement and retry. `agent.ts` builds its restricted in-memory agent
  with parallel read-only tools; `reader.ts`, `search.ts`, and `git.ts` own its read-only
  operations, including the bounded directory search (`reader.grep`); `git-client.ts` owns the fixed Git process boundary. `model.ts`
  validates requests and results; `workflow.ts` owns cancellation and limits;
  `partial.ts` and `report.ts` recover reports; `evidence.ts` and `reconcile.ts`
  check file fingerprints and references; `revision.ts`, `usage.ts`, `limits.ts`,
  and `output.ts` own their respective metadata and bounds; `execute.ts` composes
  them. `docs/extensions/research.md` records its limits and evaluation.
- `extensions/ask/index.ts` registers `sideroom_ask`.
- `extensions/ask/execute.ts` runs one questionnaire batch.
- `extensions/ask/model.ts` owns the schema, answer contract, and selection
  modes.
- `extensions/ask/selection.ts` owns the multiple-selection reducer: toggling
  option indexes and building the answer.
- `extensions/ask/ui.ts` owns the TUI: questionnaire tabs, required
  recommendation, multiple-selection checkboxes, always-on Out of scope, and a
  custom answer.
- `extensions/todo/index.ts` registers `sideroom_todo` and composes its
  collaborators.
- `extensions/todo/execute.ts` prepares propose/update results without
  mutating the store.
- `extensions/todo/session.ts` reconstructs, snapshots, refreshes the widget, and
  sends the board block as a session message.
- `extensions/todo/guards.ts` owns skip-prevention steers.
- `extensions/todo/model.ts` owns the board schema, normalization, patches, and
  state invariants; `extensions/todo/ui.ts` owns its display-only widget, the
  five-row cap, the hidden-row hint, and the `F9` overlay.
- `extensions/modified-files/index.ts` composes successful edit/write tracking,
  session restoration, and the `F8` view.
- `extensions/modified-files/session.ts` owns snapshots and widget refreshes;
  `extensions/modified-files/ui.ts` owns the compact and extended displays.
- `extensions/guidelines/index.ts` registers `sideroom_guidelines` and composes
  the reminder, read gate, and review steer; it appends a short write/edit
  reminder, reads optional settings from `getAgentDir()/sideroom.json`, and
  resets both read and review state on `session_start`.
- `extensions/guidelines/execute.ts` loads complete packaged documents and, when
  `ctx.isProjectTrusted()` is `true`, appends read-only `.pi/sideroom/guidelines.md`
  and `.pi/sideroom/languages/<guide>.md` overlays; `catalog.ts` owns packaged
  paths and shared language selection (including `.mts`, `.cts`, `.pyi`);
  `guard.ts` accepts complete final tool deliveries or full reads, honors
  optional `guidelines.ttlTurns` (`0`, the default, keeps a loaded guide for the
  whole session until compaction or a branch change; a positive value expires
  it by run), exempts targets without a language guide, and blocks missing
  documents for gated targets. The tool
  accepts `path`, `paths`, and `force`, sends only missing complete documents
  within a run unless `force: true`, and acknowledges already-loaded targets.
  The tool is `model-only` with `executionMode: 'parallel'`, requiring Pi 1.2.0
  or later.
- `extensions/guidelines/prompt.ts` owns the reminder text and idempotent append.
- `extensions/guidelines/review.ts` owns the end-of-turn review steer: it tracks
  which paths changed, whether any of them is code, and how many source lines
  were added; arms on a successful code `write`/`edit`; and decides with
  `collectReviewSignals` and `shouldFireCodeReview`. With
  `review.skipWhenVerified` on (the default) it fires only for a check that did
  not pass, an actionable mechanical note or degraded rule, a waiting semantic
  note, a non-trivial source change without tests, or a wide change with no
  semantic review. It re-arms for bounded follow-up passes up to
  `review.maxPasses` (default 2) only while a signal remains, never fires a code
  review for documentation-only changes, and surfaces changed files, checks that
  did not pass, unresolved mechanical notes, degraded rules, and pulled Jev notes
  on `agent_before_settle`. It resets on idle interactive `input` and
  `session_start`.
- `extensions/shared/config.ts` owns zero-config defaults and optional validated
  overrides from `getAgentDir()/sideroom.json` (`guidelines`, `review`, `jev`)
  plus key-preserving config updates. Review defaults:
  `maxPasses: 2`, `skipWhenVerified: true`, `nonTrivialSourceLines: 15`,
  `unreviewedDiffLines: 80`, `unreviewedDiffFiles: 3`. Jev defaults include
  `reviewQuestions: false` and `concurrency: 2` (1–4).
- `extensions/shared/rules-status.ts` exposes `sideroom:rules-status`
  (`degradedRules` and per-file `openNotes`) through Pi's synchronous event bus.
- `extensions/shared/settle.ts` owns coordination of end-of-run review and style
  continuations and their supplements: stage priority through Pi's synchronous event bus, when a settle boundary accepts a steer, how to
  append a hidden steer without dropping another handler's entries, and which
  `input` opens a new user turn.
- `extensions/monorepo-skills/index.ts` composes trusted child-folder skill
  discovery; `extensions/monorepo-skills/scan.ts` owns the bounded,
  ignore-aware walk and Pi-compatible location rules;
  `extensions/monorepo-skills/flags.ts` owns the CLI disable check; and
  `extensions/monorepo-skills/prompt.ts` owns the static location-preference
  note.
- `extensions/jev/index.ts` composes the optional Jev review: it resolves the
  key and `sideroom.json` overrides, and registers the guard, the `F10` capture
  and status overlay, and the footer status. The guard counts the calls made in
  the active session; the footer and the overlay show that count alongside
  runtime status, active model, thresholds, and calibrated muted rules.
- `extensions/jev/client.ts` owns the single call to the Jev endpoint, custom
  endpoint/timeout options, the status-to-failure map, and the injectable
  transport; `extensions/jev/model.ts` owns the wire shapes, global
  `would-reject` review gate, evidence-based questions, probability sorting,
  sensitive-path filtering, byte budget, cutoff, and note text;
  `extensions/jev/workflow.ts` owns validated questionnaire and completion
  requests (with gate questions) and bounded per-turn evidence;
  `extensions/jev/context.ts` owns bounded, ignore-aware related-source
  selection: the direct imports and the nearby test by default, or the full
  consumer walk with `jev.scanForConsumers`, plus `tsconfig.json` (JSONC) alias
  resolution;
  `extensions/jev/key.ts` owns environment-first key resolution, SHA-256
  fingerprinting, and key-preserving updates to `sideroom.json`;
  `extensions/jev/metrics.ts` owns opt-in session calibration tracking;
  `extensions/jev/guard.ts` owns the events, the filters, dedup, dependency-aware
  buffered note delivery, auth key-rotation recovery, the circuit breaker, the
  rate-limit pause, the session call count, and the fail-open paths;
  `extensions/jev/ui.ts` owns the masked capture/status overlay and footer labels.
- `extensions/jev/queue.ts` owns the HTTP review queue: bounded parallelism from
  `jev.concurrency`, the bounded backlog, replacement/cancellation by subject or
  dependency, and bounded timeout/abort draining before settle.
- `extensions/shared/check-status.ts` exposes done's observed check
  result to review through Pi's synchronous event bus, including the
  `missingCommands`, `failedCommands`, `passedCommands`, and `hasTests` fields
  the review uses to name what did not pass.
- `extensions/shared/source-path.ts` owns the shared source, test, and code path
  predicates that `done`, `rules`, and `guidelines` reuse;
  `extensions/shared/added-lines.ts` owns the multiset added-line comparison
  shared by `persona` and `guidelines`.
- `scripts/lint/config.mjs` builds the shared ESLint rules used by root and site
  configs; both install their own lint dependencies.
- `scripts/check-skills.mjs` validates all packaged skills (frontmatter,
  language-guide line cap, Pi loader zero-diagnostic discovery) as part of
  `npm run check`.
- `extensions/shared/review-note.ts` owns both the `sideroom:review-note` event
  and the synchronous pull channel (`registerJevNotesChannel` / `pullJevNotes`)
  connecting Jev and the guidelines review.
- `extensions/rules/index.ts` composes the guidelines rule gate and publishes
  `sideroom:rules-status`;
  `extensions/rules/catalog.ts` owns rule severities (`block`, `warn`,
  `hint`), labels, and language detection;
  `extensions/rules/model.ts` owns positional LCS added-line diffing (with
  fallback bound and CRLF support) and result formatting;
  `extensions/rules/checks.ts` owns the per-rule detectors, including
  `focused-tests` for test files;
  `extensions/rules/guard.ts` owns blocking, warning notes, per-rule circuit
  breaker state, and per-file open-note tracking, which keeps `hint` findings
  out so they never hold the review open.
- `extensions/done/index.ts` composes passive check observation;
  `extensions/done/detect.ts` owns per-ecosystem check-command detection
  (including monorepo lockfile ascent, equivalent package-manager/pytest forms,
  Composer, Maven, Gradle, and `pytest.ini`), the `check`-script preference, the
  type-check/lint/test set a project without `check` must all pass, and the safe
  `&&`-chain and `cd`-segment matching that refuses `;`, `|`, `&`, subshells,
  redirection and filters;
  `extensions/done/guard.ts` observes `bash` and `powershell` results per
  command and contributes coverage notices only to existing settle continuations.
- `extensions/persona/index.ts` composes the single built-in voice and the
  footer's per-run counts; `extensions/persona/catalog.ts` owns the voice rules and hard
  prohibitions, `extensions/persona/checks.ts` owns the detectors and blanks
  fenced and inline code before scanning prose,
  `extensions/persona/guard.ts` owns artifact blocking, the single prose steer,
  and which prohibitions may open a turn on their own.
  `catalog.ts` also owns `VOICE_SCOPE` and the shared `TOOL_TEXT_VOICE_NOTE`.
- `extensions/explain/index.ts` appends the fixed final-response invitation
  reminder; `extensions/explain/prompt.ts` owns its wording and idempotent
  append. It has no per-turn state or closing hooks.
- `extensions/shared/file-path.ts` owns file-tool path resolution shared by
  guards that must match Pi's built-in `write` and `edit` semantics;
  `extensions/shared/read-file.ts` owns the missing-file read those guards share.
- `extensions/visual-context/index.ts` composes `F7` browser pairing, pending
  element review, idle interactive input attachment, and session cleanup.
  `bridge.ts` owns Pi registration, reconnection and broker takeover;
  `broker.ts` owns authenticated local routing; `envelope.ts` owns the
  websocket envelope both sides send and parse; `pairing.ts` owns atomic global
  installation identity, outside the target repository. `model.ts` owns the
  bounded DOM protocol and context text; `match.ts` owns candidate scoring and
  source locations; `source.ts` owns the bounded, ignore-aware walk and hash
  validation in operation-local batches; `session.ts` owns branch snapshots
  and one-time consumption; `dialogs.ts` owns F7 option rendering and answer
  decoding without changing session state; `ui.ts` owns the compact widget and
  companion path.
  `setup.ts` registers `sideroom_visual_setup` and prepares configuration edits;
  `projects.ts` owns bounded child-project discovery and package-manager detection;
  `configure.ts` owns conservative configuration patches; `compiler-config.ts`
  owns framework and compiler package contracts and renders development-only
  metadata integrations; `files.ts` owns the shared path and ignore policy,
  reused only within one synchronous operation. The parent applies requested setup through
  normal Pi read/edit/bash tools so mutation guards and checks still apply.
  `assets/visual-context/browser/` is the bundled browser companion;
  `destinations.js` owns destination choice without browser dependencies,
  `background.js` owns connections and per-selection receipts, and `content.js`
  owns capture and inspector cleanup. New browser modules must also enter the
  explicit list in `scripts/browser-package/archive.mjs`. Basic matching
  requires no project changes. Explicitly requested compiler setup may add a
  development dependency and build configuration, never Sideroom state or a local
  harness. Compiler locations are checked against local markup; inferred locations
  remain candidates and browser metadata never proves a matching build revision.
- `scripts/render-preview.mjs` is the entry that renders `media/preview.png`
  and `media/preview.mp4`, the gallery's `pi.image` and `pi.video`.
  `scripts/preview/` holds the pipeline: `ansi.mjs` turns SGR and OSC 8 into
  styled runs, `theme.mjs` owns pi's dark palette, `svg.mjs` owns panel geometry
  and serialization, `ffmpeg.mjs` is the external tool boundary, `scenes.mjs`
  owns the demo and drives the widgets, and `media-manifest.mjs` owns the
  manifest contract that every run asserts. Pure modules carry `*.test.mjs`. It
  needs ffmpeg; it is a maintainer tool, not an extension and not a wrapper
  around Pi.
- `scripts/package-browser.mjs` builds the browser ZIP and checksum in
  `dist/browser/`; `scripts/browser-package/archive.mjs` owns the explicit file
  list and reproducible archive, with `archive.test.mjs` checking its contents.
  `.github/workflows/release.yml` attaches it after Changesets publishes;
  `.github/workflows/browser-download.yml` retries assets from an existing tag
  without publishing npm again.
- `scripts/cache-report.mjs` prints how many prompt tokens each recorded session
  re-sent and how much of that followed a work-board update. `scripts/cache-report/parse.mjs`
  reads Pi's session JSONL, `report.mjs` formats the totals and the per-session
  rows. Pure modules carry `*.test.mjs`. It reads session files and writes
  nothing; it is a maintainer tool.
- `scripts/turn-report.mjs` prints how many model calls each prompt cost and where
  the overhead went: guide loads and gate blocks, persona calls and steers,
  mechanical rule blocks by rule, review continuations split into productive,
  no-op and other-tool outcomes, and the shape of every check command (single,
  `&&` chain, `cd` subpackage, narrowed). `scripts/turn-report/parse.mjs` reads
  Pi's session JSONL and `report.mjs` formats it; both carry `*.test.mjs`.
  `scripts/session-files.mjs` owns the session-file collection both report
  entries share. It reads session files and writes nothing; it is a maintainer
  tool.
- `stryker.config.json` owns mutation testing over `extensions/**/*.ts`: the
  `tap` runner with `perTest` coverage, four workers, reports under `reports/`,
  and `thresholds.break` at `null` because a 100% gate would fail on equivalent
  mutants. `CONTRIBUTING.md` owns the command, the measurement that justifies
  `tap` over the bundled `command` runner, and the list of equivalents.
- `skills/sideroom-guidelines/SKILL.md` owns the 20 canonical rules and language
  map (marked `disable-model-invocation: true`, loaded via `sideroom_guidelines`);
  `skills/sideroom-guidelines/references/languages/` owns compact per-language
  delta guides (`<= 140` lines each).
- `skills/sideroom-persona/SKILL.md` owns the persona voice rules, plain-language
  bar, scope covering tool-written text, and enforcement boundaries.
- `extensions/persona/execute.ts` returns that complete packaged guide;
  `extensions/shared/skills.test.ts` and `scripts/check-skills.mjs` check
  packaged discovery with Pi's loader across all 13 skills.
- `docs/skills.md` owns skill selection boundaries and manual behavior checks.
- `skills/sideroom-user-stories/SKILL.md` owns story drafting, review, and
  splitting; its references own templates and acceptance review. Drafting
  does not authorize ticket publication, metadata changes, or implementation.
- `skills/sideroom-visual-setup/SKILL.md` owns the requested compiler-context setup
  workflow, portable runtime paths, and browser verification. It reuses the
  configuration plan from `sideroom_visual_setup` without duplicating compiler code.
- `skills/sideroom-codebase-design/SKILL.md` owns module design and deepening
  (`references/deepening.md`, `references/design-it-twice.md`).
- `skills/sideroom-improve-architecture/SKILL.md` owns codebase architecture
  audits and growth assessments (`references/growth.md`, marked
  `disable-model-invocation: true` for explicit `/skill:sideroom-improve-architecture`).
- `skills/sideroom-debug/SKILL.md`, `skills/sideroom-review/SKILL.md`, and
  `skills/sideroom-test-design/SKILL.md` own systematic debugging, structured
  code review, and test design workflows.

- `site/astro.config.mjs` fixes the origin and the base path of the GitHub
  Pages project page; `site/src/lib/urls.ts` derives every absolute address and
  every in-page href from them, and `site/src/lib/crawl.ts` renders `robots.txt`
  and the sitemap from the same origin.
- `site/src/lib/schema.ts` builds the `SoftwareApplication` JSON-LD;
  `site/src/layouts/Layout.astro` owns the head, the masthead and the colophon;
  `site/src/i18n/` owns both dictionaries and the language tags;
  `site/src/components/` and `site/src/pages/` hold the landing and policy
  pages; `site/src/styles/site.css` is the whole stylesheet.
- `site/src/lib/board.ts` is the board display model, tested by
  `site/src/lib/board.test.ts`; `site/src/lib/batch.ts` and
  `site/src/lib/languages.ts` hold the question-batch model and the language
  catalogue the page prints.
- `site/public/` holds the published icons, the link card and the web manifest,
  all derived from the source art in `media/`.
- `DESIGN.md` owns the site's design system: palette, type scale, components and
  the rules that decide them. `PRODUCT.md` owns the product brief: platform,
  users, positioning, brand commitments and the evidence on hand.
- `CONTRIBUTING.md` owns the contributor contract: setup, commands, design
  rules, commit and branch conventions, the changeset requirement, the extension
  recipe, and how to report an issue.
- `.github/ISSUE_TEMPLATE/` owns the issue forms and the contact links;
  `.github/pull_request_template.md` owns the pull request checklist, and
  `.github/workflows/site.yml` checks `site/` and deploys it to GitHub Pages.
- `CODE_OF_CONDUCT.md` owns community standards; `SECURITY.md` owns supported
  versions and private vulnerability reporting.

Add a tool by creating `extensions/<name>/index.ts`. Pi discovers
`extensions/*/index.ts`; helper files in that folder are not extensions. Test
files live in a subdirectory, never directly in `extensions/`, because Pi loads
every top-level `.ts` file there and running a test file at startup would fire
its `node:test` cases. `pi.extensions` also excludes `extensions/*.test.ts`.

## Commands

```bash
npm install
npm run types
npm run lint
npm run format:check
npm test
npm run check
npm run preview
npm run changeset
npm run changeset:status
npm run version-packages
```

Use ESLint with TypeScript ESLint, ESLint Stylistic, and no-comments; do not add Prettier. Conventional Commits. Node 22.19 or
later. Release only through Changesets on protected `main`. Never publish
locally.

The site in `site/` has its own `package.json`: `cd site && npm install`, then
`npm run check` for its own gate, `npm run dev` to serve it locally, and
`npm run build` for the published files.

ESLint requires braces around every `if` body through `curly: [error, all]`.
Do not disable it. `no-comments/disallowComments` is an error for repository
JavaScript and TypeScript; put rationale in documentation rather than code comments. Follow `assets/artifacts/GUIDELINES_TEMPLATE.md`.

## Design rules

- `sideroom_research` is `model-only`. For non-trivial work requiring code
  exploration, instruct the parent to use it proactively without asking the user;
  skip trivial work and respect explicit user restrictions. It uses the current model
  registry and never launches nested agents, runs project scripts, or changes
  files. Its five read-only tools run in parallel, `research_grep` searches
  literal text across one directory under bounded, ignore-aware limits, and the
  per-turn partial-report instruction is absent so an intermediate tool turn
  costs no JSON echo. It is Linux/WSL-only, has no web access, and leaves file sensitivity
  judgments to the model as documented. Results stay on the originating session
  branch. No research gate is allowed. Research may notify and resume the parent
  when a background result is ready, without resuming after cancellation.
- `sideroom_ask` is a normal parent-agent tool. One call is one 1–N batch.
- Each question requires `recommendationIndex`, or `recommendedIndices` when it
  declares `selectionMode: "multiple"`. The UI always adds Out of scope and a
  custom answer; callers must not send those rows.
- Write `sideroom_ask` prompts, tab labels, and option labels or descriptions
  in the language the user is speaking, in Sideroom's voice: everyday words,
  enough detail to decide. Keep ids, option values, and source in
  English. TUI chrome stays English.
- Non-TUI calls fail with an explicit UI-not-available error.
- The tool must not write Sideroom state into the target repository.
- Visual compiler setup is opt-in for one explicitly selected project. Prepare
  returns edits and installation commands without applying them; the parent agent
  uses normal file and shell tools. Origin-to-project associations live only on
  the Pi session branch, including when Pi runs in a parent folder.
- `npm run mutation` is the only mutation entry: Stryker over `extensions/`,
  one area per run, never two runs at once because they share `.stryker-tmp` and
  the report files. `thresholds.break` stays `null`: equivalent mutants exist
  and are listed in `CONTRIBUTING.md`, never silenced with `// Stryker disable`
  comments or line exclusions, which would hide the real mutants on those lines.
  The bundled `command` runner is not used; the `tap` runner with `perTest` was
  measured seven times faster here.
- No extension may make the system prompt depend on per-turn session state.
  Per-turn context travels as a session message, so the composed system prompt
  stays byte-identical while a session runs and the provider's cached prefix
  survives. `extensions/shared/prompt-cache.test.ts` enforces this.
- `monorepo-skills` contributes trusted `.pi/skills` and `.agents/skills` from
  child folders through `resources_discover`, at most three levels below Pi's
  working directory. It respects ignore files and `--no-skills`, leaves name
  collisions to Pi, writes no state, and adds no tool or command.
- `sideroom_todo` is a display-only work board. Its compact widget shows at
  most five rows, open items first, and `F9` opens the read-only overlay. The
  cap never reaches the board block. Send that block on `before_agent_start` as
  a session message, only when it changed, so the system prompt stays stable for
  prompt caching; queue it again immediately when automatic compaction retries
  an interrupted turn. `propose` replaces the board and is
  TUI-only; `update` patches ids in every mode. Persist snapshots with
  `appendEntry`, reconstruct from `getBranch()`, and never take over
  `session_before_compact` or add `/todos`. Each item says in everyday words
  what will be done and which result it serves, in the user's language.
- Todo reminders follow only successful `write`/`edit`, at most once per idle
  user turn, with explicit `triggerTurn: false`. There is no per-model-turn
  watchdog. Do not infer task completion from a file mutation or a `bash` call.
- `modified-files` tracks only successful Pi `write` and `edit` results in the
  current session. Its compact widget shows at most five paths and must
  reapply after `sideroom:todo-widget-refreshed` so it remains below the board.
- `guidelines` injects a short reminder and blocks `write`/`edit` of a target with
  a language guide until
  `sideroom_guidelines` or exact full-file reads load the packaged skill body
  and the complete language guide. Files without a guide (Markdown, JSON, YAML,
  text) are never gated. Only successful,
  complete tool delivery counts; loaded documents and pending receipts reset
  on `session_start`, `session_compact`, and `session_tree`. Elsewhere only
  pending receipts are dropped, so a loaded guide stays valid for the whole
  session by default (`guidelines.ttlTurns: 0`). After a successful code
  mutation it appends one hidden review steer on `agent_before_settle` at most
  once per turn, asking the agent to review only changes introduced by the run against the
  loaded guide without omitting requirements or refactoring unrelated code and run the project checks. The
  steer fires only on a concrete signal (a check that did not pass, an actionable
  note or degraded rule, a semantic note, a non-trivial source change without
  tests, or a wide change with no semantic review), so a verified clean run
  closes without another turn; pass 2 needs a new signal. Do not add a slash command or a
  writer subagent.
- `sideroom_rules` checks only lines added by a `write`/`edit`, blocks braceless
  conditionals and swallowed errors, notes softer violations on the result, and
  degrades a repeatedly firing block. `warn` findings are actionable and stay in
  the per-file open notes the review reads; `hint` findings are reported once and
  never hold the review open. It writes no files and reads no project
  config; the catalog ships with the package.
- `jev` is an optional semantic review using `fetch` and the existing `ignore`
  dependency. It asks one decision model about guide rules 3, 4, 7–14, and 17–20, plus visible test quality and
  consumer compatibility when supported by visible evidence, and emits each finding on
  `sideroom:review-note` for the guidelines review to carry in its end-of-run
  steer, never on the tool result. It never blocks or reaches the system prompt,
  and reviews project source changes that add lines, successful non-cancelled
  questionnaires, and targeted newly completed tasks. Workflow requests send
  validated question wording without answers, or completion descriptions with
  up to four observed changed files and a detected check status, never logs or
  conversation history. Questionnaire reviews run only with
  `jev.reviewQuestions: true`; board notes are buffered and dropped when a
  mutation or a passing check makes them stale.
  Notes alone may arm the end-of-run review. It sends the changed file, its added lines and up to four directly
  related, non-ignored source files with relative paths; hidden, symlinked,
  sensitive-named and out-of-project paths are excluded. Without consumer
  scanning it resolves only the direct imports and the nearby test by probing
  known extensions, instead of walking the repository. A buffered note records
  the files it was built from, and an edit to any of them drops it. It uses conservative
  32,000-byte state-plus-question and 64,000-byte request limits, keeps files
  whole, and omits questions without the evidence they require. It follows the
  run's abort signal. HTTP reviews run in a queue with `jev.concurrency` (default
  2, at most 4) active requests and
  at most sixteen queued snapshots, drained before settle guards select review
  in every load order; replaced/source-stale/cancelled responses cannot emit
  notes. It pauses on `429` until the next idle prompt, stops calling
  on quota or a rejected key, and does nothing at all without a key. The key
  comes from `TYPESAFE_API_KEY` or from `getAgentDir()/sideroom.json` at mode
  `0600`, captured through `F10` and never written to the session. The call
  count is per session, resets on `session_start`, and is never persisted.
- `sideroom_persona` is a single built-in voice: no profiles, no switching, no
  persisted profile state. Its scope covers agent prose, user-facing
  documentation, the questions, options, recommendations and task wording the
  agent writes inside Sideroom tools, and the package's fixed messages.
  `catalog.ts` states that scope once (`VOICE_SCOPE`) and exports the shared
  `TOOL_TEXT_VOICE_NOTE` that `sideroom_ask` and `sideroom_todo` add to their
  guidelines. Tool-argument text stays instruction-only: no detector reads it,
  so the change adds no block, steer, model call or continuation. A `write`/`edit` whose added lines contain a decorative symbol
  is blocked and degrades after repeated fires; the other prohibitions are
  steered, once per run. Fenced and inline code is blanked before prose is
  scanned, so quoting a log or a test summary never triggers a correction, and
  only `ai-meta-commentary` or `flattery-and-filler` opens a turn by itself. The footer shows the run's block and steer counts and
  drops back to `persona: direct` on the next `before_agent_start`. Prose
  corrections retain only the latest successful final response and join a
  necessary settle continuation when possible; superseded/tool-use/error
  responses do not cause correction turns. Degraded artifact warnings use
  explicit `triggerTurn: false`.
- Fixed package messages follow the same voice and are written here, not left
  for the model to correct: each one says what happened and the next step, and
  they stay in English like the rest of the fixed text. Rewording them must
  keep ids, values, schemas, contracts and behavior unchanged.
- `explain` appends a fixed reminder on `before_agent_start`. After meaningful
  work, review and checks, the agent may add one short invitation to explain
  changes or test steps to the final response, in the user's language. Omit
  trivial or already explained work and respect requests for no follow-up.
  There is no file-count threshold, automatic questionnaire, settle hook,
  extra continuation, tool or persisted state. Only after explicit acceptance
  may the agent clarify scope through `sideroom_ask` in the TUI; otherwise
  explain directly or clarify in ordinary conversation outside the TUI.
- End-of-run steers go on `agent_before_settle` as `custom_message` entries
  with `continue: true`, never through `sendMessage` on `agent_settled`.
  `agent_settled` is notification-only: a steer there opens a second run after
  the user saw the agent stop, and it fires after Escape too. Skip the steer
  when the outcome is not `completed`, any message is pending, or an earlier
  handler already requested continuation; leave postponed state armed, keep the
  entries earlier handlers proposed, and reset turn state only on `input` that
  arrives while the agent is idle. The package requires Pi 1.2.0 or later,
  including `model-only` tool exposure for guidelines.
- `sideroom_done` observes detected check results and shares them with review;
  it never registers a settle guard or forces a continuation to run checks.
  A project with a unified `check` script expects only that command; otherwise
  every available type-check, lint, and test script is expected. Green means all
  of them passed in that working directory after the latest observed mutation
  there, confirmed through safe `&&` segments, so one chain or one `cd` into a
  subpackage can confirm several. Extra arguments, filters, another directory,
  `;`/`|`/`&` forms, and a detection error do not count as green and do not block
  bash. Later successful mutations clear the passes. Coverage notices for code-only changes
  join an existing necessary settle continuation at most once per user turn;
  they never request a standalone response. State resets only on idle user input
  and `session_start`.
