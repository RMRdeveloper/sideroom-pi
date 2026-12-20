# Changelog

## 10.0.0

### Major Changes

- d4a0012: Remove `sideroom_research` and its extension. The package no longer ships the
  research agent, its read-only tools, or its documentation.

## 9.5.0

### Minor Changes

- a403d83: Every `sideroom_ask` batch now ends on a submit step, and the user can leave a
  note there. Choosing an option no longer sends the batch by itself, including a
  batch with a single question: the submit step shows the answers plus **Send
  answers** and **Add a note**, and the note editor accepts several lines.
  
  The note travels with the answers in the tool text, the result rendering and the
  `details` payload, and `ASK_PROMPT_GUIDELINES` tells the model to read it as part
  of the answer even when it narrows a chosen option. It is never an answer of its
  own: it fills no unanswered question and cannot be requested or suppressed
  through the tool schema.
- d401c20: Spend turns on quality instead of habit. A loaded coding guide now stays valid
  for the whole session until compaction or a branch change, `sideroom_guidelines`
  runs in parallel with reads, and documentation or configuration files no longer
  need a guide.
  
  The end-of-run review fires only on evidence: an actionable mechanical note, a
  semantic note, a non-trivial source change without tests, or a wide change with
  no semantic review. Clean runs without those signals close without another turn,
  documentation-only changes skip the code review, and a second review pass needs
  a new signal. The passive `done` check-command observer was removed so piped or
  custom check commands never cause false verification passes.
  
  Rules split actionable `warn` findings from advisory `hint` ones, so a style
  note no longer keeps the review open. `clear-names` leaves `result` and `data`
  alone, and a new `focused-tests` rule catches `.only` left in a test file.
  
  Persona corrections ignore symbols quoted from code or logs, allow one steer per
  run, and reserve a turn of their own for flattering or meta prose. Jev builds
  its context from direct imports and the nearby test instead of walking the
  repository, drops a note when a file it was built from changes, and reviews
  questionnaire wording only with `jev.reviewQuestions`. Research runs its
  read-only tools in parallel and gains `research_grep`, a bounded literal search
  over one directory.
  
  `npm run turn:report` reports how many model calls each prompt cost and where
  the overhead went.

### Patch Changes

- a403d83: Move the shared seams under `extensions/shared/` so no extension reaches into
  another's internals. Both added-line comparisons now live in
  `shared/added-lines.ts`, and the todo widget refresh channel and the tool-text
  voice note have shared owners. The path-to-language decision lives in
  `shared/language.ts`, so `rules`, `guidelines` and `jev` read one table instead
  of reaching into the rules catalogue. Jev's tsconfig alias parser and its import
  extraction are their own pure modules, and `ask` keeps its questionnaire state
  in a pure reducer with its own tests instead of inside the view.

## 9.4.0

### Minor Changes

- 594eb19: Add four workflow skills (`sideroom-debug`, `sideroom-review`, `sideroom-test-design`, and explicit `sideroom-improve-architecture`), compact per-language delta guides, optional `sideroom.json` overrides and trusted `.pi/sideroom/` guide overlays, bounded multi-pass end-of-turn reviews, expanded mechanical rule and check-command detection, and Jev review gating, `tsconfig.json` alias context, and opt-in session calibration.

## 9.3.1

### Patch Changes

- b74a3a6: Stop treating an ambiguous check, an incomplete guide read, or a rule match without file context as proof. Tool failures are marked as errors, an unreadable review is a failure, and an empty research failure no longer wakes an idle session.
- 1c73b07: Raise the `sideroom_research` time limit from 2 to 30 minutes, including finalization. The default and the ceiling of `SIDEROOM_RESEARCH_TIMEOUT_MS` both become 1,800,000 ms, so the operator can still lower it but not raise it further.

## 9.3.0

### Minor Changes

- a8aed40: Add proactive read-only research with evidence, bounded work and partial reports.

### Patch Changes

- a8aed40: Apply the Sideroom voice to the text the agent writes inside `sideroom_ask` and
  `sideroom_todo`, and rewrite the fixed tool messages so each one says what
  happened and what to do next. The scope lives in `VOICE_SCOPE` and the shared
  `TOOL_TEXT_VOICE_NOTE`, so the reminder, the guide and both tools cannot drift.
  No new block, steer, model call or continuation is added: text inside tool
  arguments stays instruction-only.

## 9.2.0

### Minor Changes

- 7d40648: Remove forced check continuations from done. Keep passive check-result sharing so guidelines review can reuse valid results, and allow coverage notices only inside another necessary continuation. Missing, failed, or unrecognised checks no longer force another model response. Update the documentation and site copy to describe the observation behavior.

### Patch Changes

- 7d40648: Replace the automatic walkthrough questionnaire with an optional short invitation in the final response after meaningful work. Remove the file-count threshold and closing supplement; only clarify walkthrough scope after the user explicitly accepts. The fixed reminder keeps the system prompt stable across turns and never requests another model turn.

## 9.1.0

### Minor Changes

- 234b797: Add sideroom-user-stories to draft, review, and split user stories with observable acceptance criteria, project-specific conventions, and explicit handling of unanswered questions. Writing a story does not authorize ticket publication or implementation.

### Patch Changes

- 234b797: Avoid model turns caused solely by work-board bookkeeping and walkthrough offers. Board reminders follow successful file mutations at most once per user turn without triggering a response. Coalesce test-coverage notices, walkthrough offers and pending final-response style corrections into existing settle continuations, and discard superseded prose corrections. Keep necessary guideline review and check gates.
- 234b797: Reuse successful checks until a later mutation makes them stale, and return only missing complete guideline documents within a run. Run Jev HTTP reviews in a bounded background queue, replacing stale snapshots and collecting notes before final review without delaying each tool result.
- 234b797: Replace Biome with ESLint, TypeScript ESLint and ESLint Stylistic in the package and site. Enforce braces and disallow code comments, removing existing comments while keeping executable behavior and string fixtures intact.

## 9.0.1

### Patch Changes

- afcb6f6: Update package description and README header.

## 9.0.0

### Major Changes

- a14c005: Add sideroom_guidelines to load the complete packaged coding skill and the target file's language guide in one call. Successful complete results satisfy the existing edit gate alongside full read calls; errors, incomplete results, and stale loads after reset do not. Keep guides out of the system prompt and reuse loaded documents within the active run.
  
  Require Pi and pi-tui 1.2.0 or later. The tool is model-only: call it directly so the guides reach the agent instead of a nested caller. Validate delivery after all tool-result handlers finish, so later redaction or errors cannot open the edit gate.

### Minor Changes

- a14c005: Add rule 20, Decomposition by intent, to the canonical guidelines, every language guide and the end-of-run review. The optional Jev review checks the criterion when visible bodies support it, within its existing request and evidence limits. Examples show useful extraction with one caller; no line limit or mechanical length block is added.
- a14c005: Add opt-in development compiler locations to visual context, with local markup validation, setup plans for selected child projects, and page-to-project associations stored in the Pi session. Reload Pi and the browser companion together for visual protocol version 3; existing pairing addresses remain valid. The companion ZIP is version 1.2.0 and stays a manual install: replace the files in the same folder and reload the extension.
  
  Include the sideroom-visual-setup skill to guide configuration and verification, including projects whose development server runs in Docker.

### Patch Changes

- a14c005: Reduce repeated filesystem work in visual context by sharing exclusion rules within each source search and validating each referenced file once per restoration or attachment. Keep candidate ranking bounded to the best eight matches while preserving ordering, search-limit notices, and fresh validation between operations.
  
  Separate F7 menus from session changes and browser destination choice from connection handling. Correct nested directory exclusions, retain individual selection receipts across unrelated errors, and reject oversized UTF-8 frames before sending. Keep compiler contracts independent of project discovery and reject configuration mutations or multiple exports that could overwrite an automatic integration.

## 8.14.0

### Minor Changes

- 007fb9b: Add clear design vocabulary to the sideroom-codebase-design skill.

## 8.13.0

### Minor Changes

- fd35dfe: Add a configurable Alt+Shift+S browser shortcut to start or stop selecting page elements without opening the companion. Keep multi-element selection until Escape or the shortcut is pressed, show active selection on the toolbar icon, and remove the inspector on navigation without adding page-access permissions.
- fd35dfe: Add an F7 browser-context workflow and a bundled browser companion. Select page
  elements without configuring the project, review inferred local source
  candidates, and attach them to the next Pi prompt. Pending selections follow
  the session branch, stale source references are discarded, and browser clicks
  never start an agent run.
  
  Authorize each Pi installation once. The companion remembers Windows and WSL
  independently, reconnects automatically, and offers a destination selector for
  concurrent sessions. A surviving Pi process takes over the stable local bridge
  when its host closes. Use a white Archivo S on black for the companion icon.

### Patch Changes

- fd35dfe: Distribute the browser companion as a ZIP attached to Sideroom GitHub Releases, with manual installation and update instructions in English and Spanish. Add the browser selection workflow and its configurable shortcut to the landing page.
- fd35dfe: Improve browser element source detection with dedicated JSX/TSX, Vue, Svelte and
  Astro parsers alongside HTML parsing. Exclude script strings and comments,
  recognize literal string expressions without executing source, verify original
  ranges including Astro byte offsets, and preserve partial search results when a
  component cannot be parsed.
  
  Rank candidates with bounded, deduplicated class evidence, reject conflicting
  static ids, and explain ordered ancestor evidence. Match rendered text without
  invented whitespace or erased expressions, decode HTML entities, exclude private
  text, and distinguish truncated text prefixes from full static text.

## 8.12.0

### Minor Changes

- 3bfb12d: Add sideroom-codebase-design, combining evidence-based codebase reviews and module design with long-term growth assessment. It prioritizes maintainability, testability, known workload and team growth, and incremental migration; reports remain in text with no diagrams or HTML artifacts.
- 3bfb12d: Extend Jev's advisory review to testability, redundant abstractions, visible consumer compatibility and relevant test quality. Prioritize tests and consumers within the existing source budget.
  
  Review successful questionnaires and targeted completed tasks using bounded wording and observed evidence, without sending user answers, conversation history or command output. Share cancellation, failure handling and call counting, and deliver workflow notes through the existing end-of-run review even when no code changed.

### Patch Changes

- 3bfb12d: Postpone finish steers until a quiet end-of-run boundary. Run guidelines review, checks, and the walkthrough offer in order regardless of extension loading order, preserving pending reviews and semantic notes while work continues. Check existing test coverage before asking for new tests.
  
  Keep KISS, DRY, and YAGNI focused on demonstrated needs without dropping requirements, error handling, compatibility, or meaningful tests. Review only violations introduced by the current changes. In JavaScript and TypeScript, use a destructured object for functions with three or more parameters while preserving externally fixed signatures.
- 3bfb12d: Align skill descriptions with their activation contracts and distinguish open plans, unresolved architecture, domain naming, and repository glossary work. Match the guidelines description to its existing gate for all write/edit targets.
  
  Return the complete packaged guide from sideroom_persona instead of a catalog summary. Request it before substantial user-facing prose and check wording before sending; prioritize clarity and accuracy over brevity.

## 8.11.0

### Minor Changes

- 3470b53: Review changed code with up to four directly related source files when Jev is enabled. Ignore hidden, ignored, symlinked, and sensitive-named neighbours, and keep each file complete within conservative bounds for Jev's official request limits. Only ask the new responsibility, dependency-direction, and comment questions when the supplied evidence supports them; missing neighbours never block an edit.

### Patch Changes

- 9f3f6d6: Make grill recommendations favor evidence-backed long-term quality over the cheapest initial build. Ask for decisive missing facts before recommending an architectural solution, without assuming maximum future scale.
- 57a2127: Make Sideroom's voice favor everyday words even when a user uses a technical term. Explain necessary terms at first use and teach the change with clearer examples, without blocking legitimate technical language.

## 8.10.0

### Minor Changes

- 9915cb3: Tighten the Jev review and hand its findings to the guidelines review.
  
  - Jev findings no longer land on each tool result. `extensions/jev/` emits them
    on `sideroom:review-note`, and the guidelines review carries them in its
    end-of-run steer, with one follow-up per turn for notes that arrive after the
    review fired.
  - No request is made for files outside a supported language (READMEs, JSON,
    YAML, lockfiles), for edits that add no lines, or for files outside the
    working directory.
  - The request carries the path relative to the working directory, resolved the
    way Pi's file tools resolve it, so an absolute path the model wrote never
    leaves the machine and one file is deduplicated however it was spelled.
  - The 60k budget now measures the whole serialized state, which covers a new
    file travelling as both body and added lines.
  - Escape cuts a request in flight through the run's abort signal, and a
    cancelled request no longer counts toward switching Jev off.
  - A rate limit (`429`) pauses Jev until the next idle prompt and shows
    `jev: rate limited` instead of counting as an outage.
  - A message typed during a run no longer clears the per-turn dedup, and
    recorded calls another extension blocked are dropped on `turn_end` and
    `session_start`.

### Patch Changes

- 9915cb3: Stop the guidelines review and the walkthrough offer from taking over the next
  request. Both steered through `sendMessage` on `agent_settled`, which Pi
  documents as notification-only: each steer opened a new run after the agent had
  already stopped, fired after Escape and after errors, and a message typed during
  the run re-armed the review, so asking for the explanation could start another
  review instead. They now append a hidden `custom_message` entry on
  `agent_before_settle` with `continue: true`, so the steer stays inside the same
  run. They skip aborted or errored runs and runs with a pending user message,
  keep the entries earlier handlers proposed, and reset only on input that
  arrives while the agent is idle. `extensions/shared/settle.ts` holds these
  shared rules. `agent_before_settle` needs Pi 0.87.0 or later; the development
  dependencies move to 0.87.1.

## 8.9.0

### Minor Changes

- 890f647: Add a one-shot guidelines review steer. After any successful `write`/`edit`, `extensions/guidelines/review.ts` sends a hidden `agent_settled` message asking the agent to re-check every changed file against the loaded language guide and run the relevant formatter, linter, type checks, and tests. Fires at most once per turn; resets on interactive input and `session_start`.
- 8232ef4: Add an optional Jev review. After a successful `write` or `edit`,
  `extensions/jev/` asks TypeSafe's Jev decision model about the six guide rules
  no mechanical check can decide (3, 4, 7, 8, 9, 10) on the changed file, and
  appends a note to the tool result when an answer clears the probability cutoff.
  It never blocks, never reaches the system prompt, and sends only the file body
  and the added lines. Without a key nothing is called; on quota exhaustion, a
  rejected key, or an unreachable endpoint it goes quiet instead of slowing the
  turn down. The key comes from `TYPESAFE_API_KEY` or from
  `getAgentDir()/sideroom.json`, captured with `F10` through a masked screen.
- 8232ef4: Count Jev's requests per session. `jev` appends the total to its footer label
  (`jev: ready (jev-1.13.0) · 12 calls`) and to the `F10` capture screen. The
  count resets on `session_start`, is never persisted, and is omitted while zero;
  the endpoint returns no token or cost figures, so calls are the only unit
  available.
- 3c32d60: Sharpen the persona voice. `plain-language` becomes the first voice rule and
  now names the concept jargon to avoid (`hook`, `pipeline`, `registry`,
  `resolver`, `guardrail`, `invariant`) unless the user used it. The injected
  reminder carries two static Do/Don't example pairs, and persona steers send
  `triggerTurn: true` so a correction still reaches the model when the run is
  already idle.
- 3c32d60: Turn the persona footer status into the current run's enforcement counts.
  `persona` shows `persona: direct · 2 blocks · 1 steer` and drops back to
  `persona: direct` on the next `before_agent_start`, replacing the fixed
  prohibition count.

### Patch Changes

- 03a10c7: Stop the walkthrough offer from racing the guidelines review. Both fire on
  `agent_settled`, and Pi runs their deferred steers in extension load order,
  which comes from the filesystem, so the questionnaire could appear before the
  review. `extensions/explain/` now holds its steer back one settle and offers at
  the next one, after the review has run. A settle that mutates below the
  five-file threshold still arms the delay, so a review turn that crosses the
  threshold is not lost.
- a80ad94: Fix the todo board watchdog so it fires once per turn instead of once per run.
  `extensions/todo/guards.ts` kept `steerFromUs` set until the next interactive
  input, so the propose nudge silenced every later update steer in the same run
  and the agent updated the whole board only after finishing the work. It now
  resets on `turn_start` with the other per-turn counters.

## 8.8.0

### Minor Changes

- 191413b: Add trusted monorepo child-folder skill discovery. Sideroom now contributes
  `.pi/skills` and Pi-compatible `.agents/skills` entries from up to three levels
  below Pi's working directory, respects ignore files and `--no-skills`, and
  leaves duplicate-name precedence and diagnostics to Pi.

## 8.7.0

### Minor Changes

- f63d4e6: Add the `sideroom-architecture` skill. It surfaces the architectural decisions a
  change forces so the agent asks them through `sideroom_ask` instead of assuming
  a default and starting to type. The skill is judgment-first: it names the
  dimensions a change touches (boundaries, data ownership, integration, quality
  attributes, failure, operations, cost, lock-in, reversibility) as a reference,
  not a mandatory checklist, and requires a number, a range, or an explicit
  `Out of scope` before any dimension closes.
  
  `sideroom_ask` prompt guidelines now delegate architectural decisions to the new
  skill, and `sideroom-grill` drives it for the architectural part of an
  interview.

## 8.6.0

### Minor Changes

- bc77550: `sideroom_todo` now sends its board block as a session message on
  `before_agent_start`, and only when the block changed since the previous turn,
  instead of appending it to the system prompt. You see the same board and the
  agent reads the same items; `session_start`, `session_tree`, and
  `session_compact` re-send the block after a restore.
  
  A system prompt that changed on every board update invalidated the cached prefix
  of the whole request. In ten recorded sessions of this repository, turns opened
  after a board update re-sent 82% of the context on average, 129,842 tokens,
  against 5,450 tokens when the board did not change.
- 61120fb: `sideroom_rules` now blocks `any` in a type position and flags `@ts-ignore` and
  `@ts-nocheck`. Replace `any` with the type the value actually has; `unknown` is
  the way out when the value must be narrowed first. The check reads code with
  strings and comments masked, so `'any'`, `// any`, `anyValue` and `record.any`
  pass, and the project's own type check still has the last word on whether the
  replacement compiles.
  
  `sideroom_done` also notes a run that changed code files without touching a test
  file. It fires once per run, only when the project has a test setup, and never
  blocks; the check gate keeps priority while the checks are red.

## 8.5.0

### Minor Changes

- 40bcb71: `ask` and `grill` now classify a decision before asking about it. A decision the
  repository already settles consistently is a project fact, and the agent reuses
  it without interrupting you. A decision that materially affects architecture,
  external dependencies, cost, security, operations, persistence, public
  contracts, or the difficulty of changing course later is an architectural
  decision: the agent exposes it through `sideroom_ask` with the current
  situation, the practical consequences of each alternative, and one
  recommendation, before committing to it. Everything else stays a minor decision
  the agent takes on its own.
  
  No new tool, hook, or state was added. The classification lives in the
  `sideroom_ask` prompt guidelines and self-contained `sideroom-grill` skill. Ask
  prompts, labels, and option descriptions stay in the user's language, and an
  accepted architectural decision still reaches `docs/adr/` only through the
  existing three-gate offer.

### Patch Changes

- e8f9131: Correct the file-path handling in two mutation guards and the distinct-file
  count behind the walkthrough offer.
  
  A full `write` is compared against the file Pi actually resolves, so rewriting a
  path as `@icon.ts`, `~/icon.ts`, a file URL, or through a symlink no longer
  re-flags content that was already in the file. The decorative-symbol detector no
  longer treats the copyright, trademark, and registration signs as emoji, while a
  real emoji still blocks the mutation.
  
  `explain` counts one physical file once, so reaching the same file through
  different spellings cannot inflate the five-file threshold and offer a
  walkthrough for work that does not need one.

## 8.4.0

### Minor Changes

- 52a7648: Add `explain`: once an implementation settles, the agent now offers a
  walkthrough through `sideroom_ask` — explain the changes and how to test them,
  only how to test them, or nothing. The offer fires on `agent_settled`, the only
  point with no retry, compaction, or queued continuation left, so it never lands
  on work that is still being reworked.
  
  It triggers once per user prompt, only after a successful `write` or `edit`, and
  only in the TUI, because `sideroom_ask` rejects every other mode. No tool, no
  widget, and no persisted session state: `done` keeps its single meaning, and a
  problem in the offer cannot affect the green-before-finish gate.
- 2ee5274: Add `sideroom_persona`: one built-in voice for every answer. A short reminder
  rides the system prompt on each turn — so it survives compaction — and the
  complete guide ships as the on-demand `sideroom-persona` skill. The voice is
  direct and dry, free of filler, and plain enough to leave no doubt about what
  is being discussed, while naming things as the user named them.
  
  Decorative symbols in the lines a `write` or `edit` adds block the mutation, and
  a prohibition that keeps firing degrades to a steer so the agent never
  dead-locks. Flattering openers, hedging, automatic apologies, and AI
  meta-commentary are answered with a steer capped per run. There are no profiles
  and no persisted profile selection: `sideroom_persona` only reads the active
  rules.

## 8.3.0

### Minor Changes

- 46dde32: Cap the `sideroom_todo` board widget at five rows, preferring open items and
  always keeping the `in_progress` row, add a `…+N more · F9: view all` hint, and
  add a read-only `F9` overlay with the full board. The injected system-prompt
  block is unchanged.

## 8.2.0

### Minor Changes

- 5245b20: Add multiple-selection questions to `sideroom_ask`. A question can declare
  `selectionMode: "multiple"` and list `recommendedIndices` instead of
  `recommendationIndex`; the TUI marks every recommendation without pre-checking
  it, toggles with `Space` or a digit, confirms with `Enter`, and keeps the
  question unanswered until at least one option is picked. Answers stay additive:
  `AskAnswer.selections` carries the picked options while `value`, `label`, and
  `index` mirror the first one, so existing single-selection readers keep working.
  Out of scope and the custom answer remain exclusive with the selections, and the
  tool stays TUI-only.

### Patch Changes

- 9c9247b: Sharpen npm discovery metadata. The package description now states the outcome
  in search terms people actually type ("asks clarifying questions", "live todo
  board", "coding guidelines", "done while your checks are red") instead of
  internal vocabulary, and the keyword list gains the intent terms the Pi gallery
  and npm search index. The README hero leads with the one-line promise and the
  `pi install` command so the gallery-rendered README converts before the reader
  scrolls.
  
  Add the gallery preview assets: `media/preview.png` (16:10 still of the real
  questionnaire and board widgets) declared as `pi.image`, and `media/preview.mp4`
  (the same widgets driven through a full question batch) declared as `pi.video`.
  The gallery card thumbnail only accepts an image, so both fields are needed.
- 94b5508: Route grilling to `sideroom-grill` by default. The skill description now claims
  non-trivial plans before implementation and states precedence over other
  grilling, interview, and spec skills; the `sideroom_ask` tool guidelines point
  at that skill; and the README documents coexisting with third-party grilling
  skills. Its recommendation rule now matches the ask contract: a question needs
  `recommendationIndex` for a single answer, or `recommendedIndices` when it
  declares `selectionMode: "multiple"`.

## 8.1.1

### Patch Changes

- 3c2a341: Register `sideroom_todo` with a flat, top-level object schema so Claude Code keeps every tool from the Pi MCP bridge. Claude Code silently drops all tools of an MCP server when one tool's `inputSchema` has a non-object top level, which `sideroom_todo`'s discriminated union emitted. The strict union is still enforced by `parseTodoParams`, and the workaround is documented for removal once the upstream bug is fixed.

## 8.1.0

### Minor Changes

- 381d6e4: Add two enforcement gates. `sideroom_rules` checks only the lines a write or edit adds: braceless conditionals and swallowed errors block the mutation, while vague names, stale comments, commented-out code, and debug artifacts are appended as notes, with a per-rule circuit breaker. `sideroom_done` detects the project's check command and steers the agent to run it before finishing, clearing green after any later successful mutation.

## 8.0.2

### Patch Changes

- 8321ba3: Harden the guidelines gate: require untruncated reads, share one language-guide catalog, and fail with clear guidance when the read tool is inactive.

## 8.0.1

### Patch Changes

- 3f5535f: Sharpen skill descriptions so Pi routes domain, scaffolding, grilling, and coding workflows more precisely.

## 8.0.0

### Major Changes

- 693f936: Bound `sideroom_ask` batches to four questions and four options per question, limit tab and option labels, and reject oversized input with specific errors before opening the UI.

### Minor Changes

- 693f936: Block `write` and `edit` until agents fully read the packaged coding skill and matching language guide, and expand every supported guide to all 19 canonical rules.

## 7.1.0

### Minor Changes

- cad60d5: Add `sideroom-domain-modeling` skill: sharpen the ubiquitous language while designing, write settled terms to `CONTEXT.md` with `_Avoid_` synonyms, and offer ADRs only when all three gates pass
- cad60d5: Add `sideroom-domain-scaffold` skill: survey the central domain code as source of truth, build or complete `CONTEXT.md` without interviews, and grill unreconciled terms once at the end
- cad60d5: Add `sideroom-grill` skill: interview fuzzy plans in `sideroom_ask` rounds and write the settled vocabulary to `CONTEXT.md` and hard decisions to `docs/adr/`

## 7.0.1

### Patch Changes

- e80d9bd: Decode JSON-string `sideroom_ask` questions and nested options before the strict schema check so OpenCode-style tool calls still validate question structure.
- 63f965a: Decode JSON-string `sideroom_todo` arrays before the strict schema check so OpenCode-style tool calls still validate item structure.

## 7.0.0

### Major Changes

- 9c5824a: Replace the `/sideroom` coding pipeline with the `sideroom_ask` question tool.
  
  This major release removes the isolated planner/implementer/reviewer/verifier/fixer
  pipeline, the `/sideroom` command, packaged skills, and language guideline layers.
  The package now registers one parent-agent TUI questionnaire from
  `extensions/ask/`. Each question requires a recommendation; the UI always adds
  Out of scope and a custom answer. Pi loads TypeScript extensions directly.

### Minor Changes

- 1f3ebee: Show session-scoped files successfully edited by Pi, with file links and an extended shortcut view.
- edccb03: Steer write/edit toward packaged coding guidelines, with on-demand language deltas.
- 2863bf3: Add `sideroom_todo`, a compact session-backed work board that the parent agent can propose and update while the user watches progress in the TUI.

### Patch Changes

- 9d5c22d: Instruct `sideroom_ask` callers to write prompts, tab labels, and option copy in the language the user is speaking.

## 6.0.1

### Patch Changes

- Retry publishing with npm trusted publishing on npm 11.5.1.

## 6.0.0

### Major Changes

- Add Go and Rust coding guidelines with per-file language-policy routing.
- Infer the file-policy map from repository evidence when the request declares no
  paths and continue without confirmation.
- Answer each grilling round in a single overlay batch with a multiline editor
  for custom answers; cancelled overlays fall back to sequential selects and
  non-TUI sessions keep auto-accepting recommendations.
- Remove manual clarification inputs and auto-settle cancelled grilling with
  recommendations.

## 5.0.1

### Patch Changes

- Document production installation and add dynamic npm badges.

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [5.0.0] - 2026-09-04

### Changed

- Renamed the package to `@rmrdeveloper/sideroom-pi`, its Pi command to
  `/sideroom`, and all package-owned role and skill IDs to `sideroom-*`.
- Renamed Pi session trace and UI resource keys from `swarmroom:*` to
  `sideroom:*`.

Historical entries below retain their original Swarmroom names.

## [2.6.0] - 2026-09-04

### Added

- **Pi installer target (`--pi`):** `installPi`/`piPresent` in `src/features/installer/installer.ts` install the `/sw-pipeline` extension (`.pi/extensions/sw-pipeline.ts`) plus the session-driver skill (`.pi/skills/sw-pipeline/SKILL.md`) for project (`.pi`) or global (`~/.pi/agent`) scope, with homedir safety, overwrite confirm, dry-run, and report support (`printPiReport`, closing label).
- **Orchestrated session-driven pipeline:** single-step core (`src/swarm/steps.ts`: `PersistedRun`, `nextAction`, `advanceRun`) with persisted runs (`.swarmroom/runs/<id>.swarm.json` via `src/swarm/run-store.ts`); `swarmroom swarm start/step/status` CLI; `sw-pipeline` skill rewritten as conversational driver (triage, grilling, plan approval, step loop with write approval); Pi `/sw-pipeline` extension launches in-chat via `sendUserMessage` (TypeScript keeps all routing; no background spawn).

## [Unreleased]

### Added

- **Deterministic pipeline (sw-pipeline):** trivial iff ALL `(a) ≤20 lines, (b) exactly 1 file, (c) no new dep/import, (d) no design decision, (e) user confirms via`ask_user_question`(Pi/opencode/Claude)` — else non-trivial via `sw-grilling`; guard “if doubt, ask”. `tasksFile` MUST end with `.tasks` (`assertTasksFileSafe` + `/\.tasks$/` in `src/shared/kernel/tasks-format.ts` / `src/features/tasks/task-store.ts`); `validate` ALWAYS before `ready|set|replan` and after graph changes (abort if not `Valid task graph: N tasks.`). Scheduling deterministic via `selectRunnable()` in `src/features/tasks/scheduler.ts` (no re-implementation of disjoint check); token budget via `humanReady()` + task result only.
- **Deterministic spec (sw-spec):** `src/assets/artifacts/validate-spec.mjs` — validates slug `[a-z0-9-]` ≤60, English headings exactly `Context / Goal / Non-goals / Requirements / Acceptance Criteria / Constraints / Open Questions` in order, no frontmatter `---`, must end with `\n`, non-empty sections, `Given/When/Then` in Acceptance Criteria. Project-root resolution via `packageRoot()` semantics; ambiguous root asks via harness question tool; `existsSync` guard + `ask_user_question` (Overwrite / Pick new slug); ONLY writable path `.swarmroom/specs/<slug>.md` (forbidden `src/**`, `docs/**`, `.swarmroom/tasks/**`, `.swarmroom/artifacts/**`); `ARTIFACTS_ALLOWLIST` now includes `validate-spec.mjs`.
- **Deterministic transcribe (sw-transcribe-audio):** path resolution via `assetsDir()`/`packageRoot()` semantics (never assume cwd); guardrails for quoted paths with spaces, `~25MB/30min` recommendation, `large-v3-turbo` 809 MB OOM note, stdout validation via `python -m json.tool` (`{"language","text"}`); missing `ffmpeg`/`uv` asks via `ask_user_question` (Install now / Abort) and never auto-installs.
- **Generated agents baseline:** `scripts/sync-agents.mjs` injects GENERATED baseline (verbatim `CODING_GUIDELINES.md` quick-reference table) + Deterministic tooling blocks into `src/assets/agents/*.md` (tested by `src/assets/agents/sync-agents.test.ts`); CI runs `npm run sync:agents:check` (`package.json` adds `sync:agents` / `sync:agents:check`, `sync:artifacts` / `sync:artifacts:check`).
- **Grilling Pi mapping:** `sw-grilling` now documents harness question tools explicitly — Pi `ask_user_question` (`header` ≤16, `question` ends with `?`, 2–4 options `{label, description}`, `(Recommended)` first), opencode `question`, Claude `AskUserQuestion`, Cursor `AskQuestion`, Codex `request_user_input`; `< =3` questions per round, skip-first + leverage fill, continuous numbering.
- **Critic ownership:** `sw-critic` now owns ONLY logical/architecture/YAGNI (concrete counterexample, assumption vs `CONTEXT.md`/`AGENTS.md`, dependency direction/Law of Demeter/CQS/validate-once, over/under-engineering) and explicitly forbids duplicating `sw-code-reviewer`/`sw-verifier` style (guard/SRP/DRY/naming/Comments) — baseline is reference-only.

### Changed

- `README.md` / `AGENTS.md`: Source of truth now lists `validate-spec.mjs`, `findings-validator.mjs`/`check-comments.mjs`, `scripts/sync-agents.mjs` + `sync-agents.test.ts`, `skills/` mirror note via `sync-skills.mjs`, 4-editor install matrix (Cursor/opencode/Claude/Codex frontmatter rewrites), root `CODING_GUIDELINES.md` as gitignored copy via `sync:artifacts`, and deterministic invariants (`tasksFile` MUST `.tasks`, trivial iff ALL, `validate` ALWAYS, ONLY writable `.swarmroom/specs`, GENERATED Deterministic tooling). Commands now include `sync:agents`, `sync:agents:check`, `sync:artifacts`, `sync:skills:check`, `validate-spec` usage and `check:comments --fix` semantics.
- `.github/workflows/ci.yml`: now runs `sync:artifacts:check`, `sync:agents:check`, `sync:skills:check` on both Node 20/24 matrix; `src/features/tasks-cli`, `scheduler`, `tasks-format` centralized validation (`assertTasksFileSafe`, `LINE_RE`, `CANONICAL_ORDER`).

## [2.4.0] - 2026-08-28

### Added

- **i18n English:** All `.tasks` block errors translated from Spanish to English (`block N line L: malformed line`, `unknown key`, `duplicate key`, `missing field`, `invalid status`, `cannot be empty`, `contains empty element`, `cannot mix "-"`, `must be a non-empty string`, `must be integer >=0`, `legacy JSON format not supported`); `sw-spec` now `Always write in English` (was `language of the user's request`).
- **Task graph fixes:** `propagateFailure` fail-closed via `completed` (transitive), `readyTasks`/`isComplete` with implicit `propagateFailure` to avoid deadlock, `detectCycle` fail-fast on missing dep, `WRITER_SET` strong typing (`typeof WRITER_AGENTS[number]`), `taskGraphPath` validates `..`/`\\0` also for absolute paths.
- **Deterministic comment gate:** `src/assets/artifacts/check-comments.mjs` refactored to `PATTERNS` const, `isViolation`/`collectViolationsFromLines` deduplication, `TODO` word-boundary + comment-only, `eslint-disable` requires `-- reason`, new `--fix`/`--dry-run` (`pass|clean|rejected`) and sync to `.swarmroom/artifacts/`.
- **Findings validator:** New `src/shared/kernel/findings-validator.ts` + `src/assets/artifacts/findings-validator.mjs` + CLI `swarmroom validate-findings --file <path> [--strict]` validates `FINDING N | Severity | file:line | rule | description` (strict vocab, `file:line` existence, sequential N, no `|` in description, `No findings` special case).
- **Specs isolation:** `sw-spec` now stores specs in `.swarmroom/specs/<slug>.md` (was `docs/specs/`), isolating swarmroom-generated specs from real project `docs/`.
- **Pipeline determinism (2+1):** `sw-implementer`/`sw-fixer` self-check via `.swarmroom/artifacts/check-comments.mjs --staged`; orchestrator runs single deterministic `check-comments --staged` after `T2` and injects `FINDING` to `sw-code-reviewer`/`sw-verifier` (who no longer re-run the script).

### Changed

- `README.md`: `sw-spec` row and `What you get`/`Repository layout` now document `.swarmroom/specs/` and `findings-validator.mjs`.
- `src/assets/agents/{sw-code-reviewer,sw-verifier}.md` now consume orchestrator-provided `FINDING` instead of re-running `check-comments` (DRY).
- `src/features/installer/installer.ts` `ARTIFACTS_ALLOWLIST` now `["check-comments.mjs", "findings-validator.mjs"]`.

## [2.3.1] - 2026-08-27

### Fixed

- **Docs:** `README.md` repository layout now reflects `src/shared/kernel/` + `src/features/{installer,tasks,tasks-cli}/` and `src/cli/args.ts` (previously showed removed `src/domain/` / `src/io/` / `src/cli/{report,prompts,style}.ts`); development commands now list `npm run lint` / `format:check` / `check:comments` / `check` (CI) and artifact install note documents `.swarmroom/artifacts/check-comments.mjs` (`ARTIFACTS_ALLOWLIST`); adding-a-target/agent paths corrected to `src/features/installer/targets.ts` and `src/shared/kernel/pipeline.ts`.
- **Docs:** `AGENTS.md` TypeScript quirks no longer claims "No lint step" — now documents strict `lint` / `format:check` / `check:comments` gates and `npm run check` in CI; commands section updated to full `types + lint + format:check + test + check:comments` list; style workflow now mentions `check-comments.mjs` artifact sync and JSDoc-only rule.
- `src/assets/agents/sw-planner.md` example path `src/domain/types.ts` → `src/features/auth/types.ts`.

## [2.3.0] - 2026-08-27

### Added

- **Feature-based reorg:** `src/shared/kernel/{pipeline,tasks-format,style,package-root}.ts` extracts shared kernel; `src/features/tasks/{tasks,scheduler,task-store}.ts`, `src/features/tasks-cli/tasks.ts`, `src/features/installer/{targets,installer,report,prompts}.ts` isolate feature verticals with shims removed; `AGENTS.md` wiring updated.
- **Comment hygiene:** `CODING_GUIDELINES.md` now enforced via deterministic gate `scripts/check-comments.mjs` + artifact `src/assets/artifacts/check-comments.mjs` (builtin-only, 0 deps, JSDoc-only `/** */`, allowlist `eslint,global`, `TODO` without `#123` fails, parser hunk for `git diff -U0 --staged`). Wired to `.husky/pre-commit` and `npm run check:comments` / `npm run check`.
- **Artifact install:** `src/features/installer/installer.ts` `installArtifacts` / `artifactsPresent` whitelist `['check-comments.mjs']` copies `src/assets/artifacts/check-comments.mjs` to `.swarmroom/artifacts/check-comments.mjs` (project scope, `overwrite` flag, fail-fast, gitignored like tasks); `src/cli.ts:93` wires project-scope install with `printArtifactReport`.
- `src/assets/agents/{sw-code-reviewer,sw-verifier,sw-fixer,sw-implementer}.md` — checklist hygiene outside Baseline (JSDoc-only, aggregated `FINDING 1 | Medium | file:line, … | Comments`, `sw-fixer` auto-converts `//` → `/** */` in 1 pass).
- `src/cli/args.ts` now imports `src/features/*` / `src/shared/kernel/*` (no `src/domain`/`src/io`).

### Changed

- `src/cli/args.ts` tests and `src/assets/{agents,skills}.test.ts` import `src/shared/kernel/pipeline` / `src/features/installer/targets`.
- Empty `src/domain/` and `src/io/` removed; `src/cli/{tasks,report,prompts,style}.ts` removed (shims deleted after migration).
- `eslint.config.js` — override for `src/assets/artifacts/**/*.mjs` + `scripts/check-comments.mjs` (disableTypeChecked + unicorn parity), `.swarmroom` kept ignored.
- `package.json:9` still `["dist","src/assets","skills"]` (scripts not published via `files` before; now artifact is `src/assets/artifacts/check-comments.mjs` and is published, agnostic 0 deps).
- Direct `//` line-comment hygiene enforced; remaining `/** JSDoc */` for non-obvious intent only.

### Fixed

- `.swarmroom/artifacts` sync staleness and empty `catch { diff='' }` swallowing `git diff` failures now `throw new Error(...,{cause})`.

## [2.2.0] - 2026-08-26

### Breaking

- **Task graph storage migrates from JSON to blocks `field: value` + `.tasks` extension.** No JSON fallback. Any existing `.swarmroom/tasks/<runId>.json` file must be migrated to `.swarmroom/tasks/<runId>.tasks` (blocks `field: value`, blank line between blocks, file ends with `\n`) before use.
- **File extension `.json` → `.tasks`.** `tasksFile` must now end in `.tasks` (e.g. `<runId>.tasks` stored as `.swarmroom/tasks/<runId>.tasks`). Legacy `.json` paths are rejected.
- **`--json` flag removed.** `swarmroom tasks --tasks-file <path> [--json]` / `node src/cli.ts tasks --tasks-file <path> [--json]` now fails with `unknown option: --json`. Use the default blocks output; there is no JSON output mode.
- **`parseTaskGraph` and `readProposal` reject legacy JSON.** Input starting with `{` or `[` throws `formato JSON legacy no soportado — se esperaba .tasks en bloques campo: valor` / `formato JSON legacy no soportado en propuesta — se esperaba bloques campo: valor`. No silent fallback.

### Changed

- `src/io/task-store.ts` — rewritten to parse/serialize blocks `field: value` (`LINE_RE = ^([A-Za-z]+): (.*)$`, `CANONICAL_ORDER: id, status, dependsOn, agent, title, description, files, acceptance, result, error, attempts`, `"-"` sentinel for empty, `createGraph` validates duplicates/cycles/missing deps, BOM/CRLF normalization).
- `src/cli/tasks.ts` — `readProposal` rewritten to parse blocks replan proposals (`addTasks` / `addDependencies` as blocks; dependency block is exactly `id` + `dependsOn` single id); JSON proposals rejected.
- `src/cli/args.ts` — `parseTasksArgs` no longer accepts `--json`; unknown flags fail fast with `unknown option`.
- `src/cli.ts` — tasks dispatch updated for blocks format.
- `src/assets/agents/sw-planner.md` — **Task Graph shape** now documents blocks `field: value` format, fields table, line regex, blank-line separation, `"-"` sentinel, canonical order, example 3-task graph, and `Legacy JSON format no longer supported`.
- `src/assets/skills/sw-pipeline/SKILL.md` — updated triage, **Task graph — isolated per run (breaking change)**, block format description, `--tasks-file` usage (`<runId>.tasks`), and replanning (`addTasks`/`addDependencies` blocks).
- `AGENTS.md` — `src/io/task-store.ts` line now reads `read/write .swarmroom/tasks/<runId>.tasks (blocks field: value, no JSON)` and CLI example drops `[--json]`.
- `README.md` — parallel-pipeline, help, and isolation examples now reference `.swarmroom/tasks/<runId>.tasks` (blocks `field: value`, no JSON) and `--tasks-file <runId>.tasks`; removed `--json` note.

### Added

- Blocks validation with precise errors: `bloque N línea L: línea malformada`, `clave desconocida`, `clave duplicada`, `falta campo`, `status inválido`, `dependsOn`/`files`/`acceptance` empty/mixing `"-"` checks, `attempts` integer `>=0`.
- `package.json` `files` verified as `["dist", "src/assets", "skills"]` — published artifact includes bundled CLI, source assets, and `skills.sh` mirror only.

### Migration notes

1. Rename every task graph: `mv .swarmroom/tasks/<runId>.json .swarmroom/tasks/<runId>.tasks` and convert content from JSON to blocks (one `field: value` line per field, blank line between tasks, `dependsOn: -` when empty, `files` comma-separated, `acceptance` semicolon-separated).
2. Update all invocations: replace `--tasks-file <runId>.json` with `--tasks-file <runId>.tasks` and never pass `--json` (now an error).
3. Update any custom `readProposal` callers: proposal files must also be blocks, not JSON `{ addTasks, addDependencies }`.
4. Run `npx --yes @rmrdeveloper/swarmroom tasks --tasks-file <runId>.tasks validate` to verify migrated graphs; fix reported `bloque N …` errors.

### Files changed

- `CHANGELOG.md` (new)
- `AGENTS.md`
- `README.md`
- `src/assets/agents/sw-planner.md`
- `src/assets/skills/sw-pipeline/SKILL.md`
- `package.json` (verified `files: [dist, src/assets, skills]`)
- `src/io/task-store.ts`
- `src/io/task-store.test.ts` (+ `src/io/task-store.fuzz.test.ts`)
- `src/cli/tasks.ts`
- `src/cli/tasks.test.ts`
- `src/cli/args.ts`
- `src/cli/args.test.ts`
- `src/cli.ts`
- `src/cli.test.ts`

[Unreleased]: https://github.com/RMRdeveloper/sideroom-pi/compare/v2.3.1...HEAD
[2.3.1]: https://github.com/RMRdeveloper/sideroom-pi/compare/v2.3.0...v2.3.1
[2.3.0]: https://github.com/RMRdeveloper/sideroom-pi/compare/v2.2.0...v2.3.0
[2.2.0]: https://github.com/RMRdeveloper/sideroom-pi/releases/tag/v2.2.0
