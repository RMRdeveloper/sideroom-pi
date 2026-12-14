# Domain glossary

## Questionnaire batch

One `sideroom_ask` call containing one to four questions that are answered together, each with two to four caller-provided options. Every question carries at least one recommended option, while Out of scope and a custom answer are system-provided choices rather than caller-provided options.

_Avoid: survey, form._

## Single-selection question

A questionnaire question whose answer is exactly one caller-provided option. Its one recommended option is highlighted and initially focused.

_Avoid: radio question, single-choice question._

## Multiple-selection question

A questionnaire question whose answer may be several caller-provided options at once. Its recommended options are all highlighted but none checked, and at least one selection is required; Out of scope remains the way to decline.

_Avoid: multi-select question, multi-answer question._

## Recommended option

The question option the caller considers the best default. A single-selection question has exactly one, highlighted and initially focused; a multiple-selection question has one or more, all highlighted and none checked. Either way the user must still choose.

_Avoid: default answer, automatic answer._

## Selection

One option a user picks in a multiple-selection question. A single-selection answer is itself one selection; a multiple-selection answer carries one or more.

_Avoid: choice, pick._

## Note

The optional free text a user writes on the submit step of a questionnaire batch. It travels with the answers and counts as part of the answer, never as an answer of its own: it fills no unanswered question and replaces neither Out of scope nor a custom answer.

_Avoid: comment, message, remark._

## Work board

The session-backed, user-visible list of work items maintained through `sideroom_todo`. A board with pending work has exactly one active item, and its state follows the current session branch.

_Avoid: todo list, project backlog._

## Open item

A work-board item whose status is `in_progress` or `pending`, as opposed to a _resolved item_ (`completed` or `cancelled`). The compact board widget hides resolved items before open ones when the board exceeds its row cap.

_Avoid: active item, unfinished item._

## Board block

The `sideroom_todo` text the agent reads: a header, one row per item, and the board instructions. It travels as a session message on `before_agent_start`, sent only when it differs from the previous block and re-sent after a restore. An automatic compaction retry queues it immediately so the retry keeps the current board.

_Avoid: system prompt block, injected prompt._

## Edited-file history

The session-backed list of paths from successful Pi `write` and `edit` results. It records agent editing activity, not the repository working tree or Git diff.

_Avoid: changed files, Git changes._

## Browser companion

The browser extension the package ships under `assets/visual-context/browser/`: a
popup that pairs with Pi and chooses a destination, and an in-page inspector
that turns one click into a pending selection. It is not part of Pi and adds
nothing to the inspected project.

_Avoid: browser plugin, page addon._

## Pending selection

A page element the companion attached to the session and that no prompt has
consumed yet. It carries DOM descriptors, ranked source candidates and at most
one chosen candidate, and it follows the active session branch.

_Avoid: captured element, picked element, visual note._

## Source candidate

One local range the search considers a possible origin of a pending selection,
with its score, its reasons and a hash of the inspected file version. The link
between that range and the rendered element is inferred, never proven, so the
file is read before it is edited.

_Avoid: match, mapping, exact location._

## Destination

The Pi session a browser companion sends its selections to, identified by
session id and a revision that changes with the conversation branch. The broker
routes a selection only to that session and rejects one that carries an older
revision.

_Avoid: target session, receiver, endpoint._

## Installation identity

The port and secret a Pi installation creates once under the agent directory
and reuses in later trusted interactive sessions. It stays outside the
inspected project, and the companion keeps its own pairing address per
installation, so Windows and WSL are remembered separately.

_Avoid: pairing key, browser credential, session token._

## Forked session

A Pi session created from a point in an original session. It inherits the board visible at that point, then persists subsequent board changes independently from the original session.

_Avoid: child session, parent/child session._

## Turn

The stretch of agent work between two user prompts, from the prompt until the agent settles. The review steer and Jev's dedup set belong to one turn and reset when the next user prompt arrives while the agent is idle; a message typed during a run joins that run instead of opening a turn.

_Avoid: run, prompt window._

## Added line

A line a `write` or `edit` introduces, computed from each `oldText → newText` pair or, for a full write, against the existing file. The rules extension checks only added lines, never the rest of the file.

_Avoid: changed line, new code._

## Project fact

Something the repository already settles consistently. It is discovered from the code and reused, so the user is never asked about it.

_Avoid: established practice, existing pattern._

## Minor decision

A choice with low impact that is reversible without touching architecture, external dependencies, public contracts, or persistence. The agent takes it and does not interrupt the user.

_Avoid: small decision, implementation detail._

## Architectural decision

A choice that materially affects architecture, external dependencies, cost, security, operations, persistence, public contracts, or the difficulty of changing course later. It is exposed to the user through `sideroom_ask`, with the practical consequences of each alternative and one recommendation, before the agent commits to it; an accepted one becomes an ADR when it also clears the three gates of `sideroom-domain-modeling`.

_Avoid: technical decision, design decision._

## Detected check command

The single project command that the done extension observes to share successful results with review, chosen from package manager scripts and known ecosystem defaults. It is detected from the working directory, not configured. Observation never forces a continuation to run checks.

_Avoid: test command, build command._

## Monorepo child folder

A descendant of Pi's working directory that carries its own `.pi/skills` or `.agents/skills`. It remains part of the same Pi project; it is not a separate trusted project.

_Avoid: nested project, subproject._

## Monorepo skill

A skill stored in a monorepo child folder and added to the session by the `monorepo-skills` extension. Pi's normal project-skill discovery does not walk down to find it.

_Avoid: child skill, nested skill, workspace skill._

## Steer

A private, hidden message a guard sends to correct the agent's behavior, carrying `display: false` so the user never sees it. It never blocks a mutation on its own. Non-urgent reminders sent while the agent works use `pi.sendMessage` with explicit `triggerTurn: false`, so they wait for a natural response. Necessary closing work appends `custom_message` entries with `continue: true` at the settle boundary; optional instructions join that continuation without starting their own.

_Avoid: reminder, warning, system message._

## Settle boundary

The point at which a run has no retry, compaction recovery, or queued message left, exposed to extensions as `agent_before_settle`. A handler there may append entries and request one more model call with `continue: true`, and it sees whether the run completed. `agent_settled` fires afterwards and is notification-only.

_Avoid: end of run, finish point, settle event._

## Review steer

The `guidelines` steer appended at the settle boundary after a successful mutation, asking the agent to re-check every changed file against the loaded language guide and run the project checks. It carries changed file paths, any failed check command, unresolved mechanical notes, degraded rules, and pulled Jev notes. It re-arms for bounded follow-up passes after corrective edits up to `review.maxPasses` (default 2), gets one follow-up per turn for late notes, and can optionally skip when checks are green and no open notes exist (`review.skipWhenVerified`). It is separate from the non-triggering work-board reminder.

_Avoid: review reminder, quality gate message._

## Walkthrough offer

The `explain` reminder allows a short invitation in the final response after meaningful work, review and checks. It has no closing continuation or file-count threshold. Only after explicit user acceptance may the agent clarify walkthrough scope through `sideroom_ask` in the TUI; a clear request receives the explanation directly.

_Avoid: summary offer, explanation prompt._

## Related source

The up to four complete source files Jev receives next to the changed file: first the files it imports, then the direct consumers found by source reference. Discovery stays inside the working directory and skips ignored, hidden, symlinked, sensitive-named and dependency paths, so a neighbour that was skipped is never evidence that no relation exists.

_Avoid: context files, neighbours, extra files._

## Jev finding

One guide rule Jev scored at or above the cutoff on a changed project file. A finding never blocks the mutation: Jev emits it as a review note for the guidelines review to carry at the settle boundary, instead of writing it to the tool result.

_Avoid: Jev error, violation, Jev warning._

## Review note

The advisory text Jev delivers to the guidelines review at the settle boundary — code findings are buffered per file, capped and sorted on the `sideroom:jev-notes-pull` channel (clearing stale notes on re-edit), while workflow findings travel on `sideroom:review-note`.

_Avoid: Jev note, semantic warning, annotation._

## Voice rule

One of the persona's six rules for what the user reads: agent prose, user-facing documentation, and the wording the agent writes inside Sideroom tools. The fixed messages the package prints follow the same voice. A voice rule is corrected with a steer; it does not block a mutation.

_Avoid: style rule, tone rule._

## Prohibition

One of the persona's four hard restrictions. An artifact prohibition blocks a `write`/`edit` that adds the forbidden content, degrading to a steer after repeated fires; a prose prohibition steers only. Text inside tool arguments is guided by the instruction and lies outside both scopes.

_Avoid: ban, hard rule._

## Landing site

The public surface under `site/`, built with Astro and kept out of the published package: one page in English at the root and Spanish under `/es/`. It is neither the package nor `docs/`, which holds internal documentation for contributors. The released changelog is not part of it: both languages link to `CHANGELOG.md` in the repository.

_Avoid: the web, webpage, home, docs._
