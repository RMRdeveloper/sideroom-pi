# `sideroom_persona`

One built-in voice, always active. Its voice rules govern user-facing prose, the
text the agent writes inside Sideroom tools, and the package's own fixed
messages; the decorative-symbol prohibition also checks artifacts. No files are
written and no project config is read; the persona ships with the package.

## Scope

There are no profiles and nothing to switch. No profile state is persisted and
`appendEntry` is not used. Block and steer counters exist only in memory. The
footer shows the current run's counts, or `persona: direct` while the run is
clean.

The voice covers four kinds of text:

| Text | Where |
| --- | --- |
| Progress messages and final answers | Agent prose |
| User-facing documentation | Agent prose |
| Questions, tab labels, options, recommendations and task wording | Text the agent writes inside `sideroom_ask` and `sideroom_todo` |
| Tool results, block reasons, board blocks, review notes and notices | Messages written in this package |

`VOICE_SCOPE` in `catalog.ts` states that scope once and the reminder renders
it. The text inside a tool is guided by the instruction, not by a detector:
nothing blocks a question or a task description. `TOOL_TEXT_VOICE_NOTE` is the
shared note that `sideroom_ask` and `sideroom_todo` add to their own
`promptGuidelines`, so the wording cannot drift between them. Fixed package
messages are written in the code with the same voice and stay in English, like
the rest of the fixed text; the agent must not rewrite or translate them.

## Voice rules

Array order sets how the rules read in the reminder; `plain-language` comes first.

| Rule id | Instruction |
| --- | --- |
| `plain-language` | Say what the user needs to know or do before details. Use everyday words even when the user used a technical term; keep a term only if needed to understand or act, and explain it at first use. Do not repeat yourself or chain technical labels. |
| `direct` | Be direct and dry. Short sentences. No preamble or closing summary. |
| `no-filler` | No filler. |
| `no-invented-terms` | Do not coin intermediate terms, abbreviations, or codenames. Use the user's terms only when needed to answer; otherwise explain in everyday words. |
| `short-prose` | Default to short prose. Lists or tables only to compare options or list more than three items. |
| `user-language` | Answer in the user's language and variant. |

## Hard prohibitions

| Prohibition id | Scope |
| --- | --- |
| `decorative-symbols` | prose + artifact |
| `flattery-and-filler` | prose |
| `hedging-and-apology` | prose |
| `ai-meta-commentary` | prose |

A prohibition only fires where its scope applies: `findViolations(text, scope)`
skips every prohibition that does not list the scope. The two scopes are the
agent's prose and the added lines of a `write` or `edit`; text inside tool
arguments is out of detection, so its voice rests on the instruction. The
catalog rule text stays authoritative; the detectors in `checks.ts` are
heuristics, so a prohibition may be stated without being detected. The
decorative-symbol detector targets default emoji presentation, emoji variation
selectors, and explicit check or cross marks. Semantic text symbols used for
copyright, trademark, or registration stay valid.

## Injection

`before_agent_start` appends `PERSONA_REMINDER` to the system prompt, chained
after the other extensions and skipped when the heading is already present.
Because it runs on every user prompt, the reminder comes back after compaction
with no extra hook. The reminder restates the catalog instead of duplicating
it, so catalog edits propagate. It also carries two static Do/Don't example
pairs (`PERSONA_EXAMPLES` in `prompt.ts`): one explains where the work list is
kept without internal names, and one explains an unavoidable term at first use.
The pairs are module-level literals with no per-turn data, so the reminder
stays byte-identical across turns and the provider prompt cache holds; only a
package release changes the prefix. The tool deliberately has no
`promptGuidelines`: they repeated the same rules in another system-prompt
section without changing the result.

`sideroom_persona` takes no arguments and returns the complete packaged
`SKILL.md`, including the Do/Don't examples and activation contract. It formerly
returned only a catalog summary, leaving the examples unloaded. The reminder
names the packaged guide and says to call the tool only when the reminder itself
is not enough, then asks for an internal wording check before sending prose.
Loading the guide therefore costs a turn only when the agent decides it needs
more than the reminder, which already carries the rules, the prohibitions, and
the two examples. This is model guidance, not a tool-call gate. With one voice
there is nothing to select, so the tool has no action parameter.

## Enforcement

- **Artifacts.** `tool_call` inspects only the lines a `write` or `edit` adds.
  For `write`, the shared file-path resolver follows Pi's built-in aliases and
  canonicalizes an existing file before comparing its content. For `edit`, each
  `oldText → newText` pair is compared. `addedLinesMissingFrom` trims each line
  and subtracts a multiset of the previous lines, so pre-existing content is
  never re-flagged. A hit rejects the call with `{ block: true, reason }`;
  after degradation the mutation passes and a steer asks for a corrective edit.
- **Prose.** `message_end` retains a correction only for the latest successful
  final assistant response (`stopReason: 'stop'`). A later clean response,
  tool-use response, error, or cancellation clears it. Before scanning,
  `withoutCodeExamples` blanks fenced code blocks and inline code, so quoting a
  log, a test summary, or a regex from the response never counts as a
  decorative symbol. At a completed, quiet `agent_before_settle`, the correction
  joins an existing review/check continuation through the shared settle
  supplement event. Persona opens its own bounded correction only for
  `ai-meta-commentary` and `flattery-and-filler`, the two prohibitions that
  misrepresent the work itself; a decorative symbol or a hedging phrase waits
  for a continuation that is already necessary.
- **Degraded artifacts.** A correction travels with
  `{ triggerTurn: false, deliverAs: 'steer' }`, so repeated blocked attempts do
  not force an additional model response merely for style.

### Circuit breaker

- Each block increments a per-prohibition fire count.
- At `BLOCK_DEGRADE_AFTER = 3` fires the prohibition degrades to a steer.
- `CLEAN_RESET_AFTER = 5` clean mutations clear all counters; degraded
  violations do not count as clean.
- Steers stop after `STEER_LIMIT_PER_RUN = 1` per agent run; the counter resets
  on `before_agent_start`. One correction per run is enough to show the voice;
  a second one rewrote text the user already read.
- The footer shows `blocksThisRun` and `steersThisRun`, and both reset on
  `before_agent_start`.

## Files

| File | Role |
| --- | --- |
| `extensions/persona/index.ts` | Composes the extension, registers the tool and the footer status. |
| `extensions/persona/catalog.ts` | Voice rules, prohibitions, scopes, and packaged paths. |
| `extensions/persona/checks.ts` | Detectors and added-line extraction. |
| `extensions/persona/model.ts` | Tool metadata, block reason, steer, and message text. |
| `extensions/persona/execute.ts` | Loads the complete packaged guide into the tool result. |
| `extensions/persona/guard.ts` | Artifact blocking, prose steering, and the circuit breaker. |
| `extensions/shared/file-path.ts` | Pi-compatible path aliases and canonical file identity. |
| `skills/sideroom-persona/SKILL.md` | Complete guide with Do/Don't examples. |

## Tests

`checks.test.ts` covers hits, semantic text symbols, misses, and scope
filtering. `prompt.test.ts` covers the idempotent append, both example pairs,
the scope sentence with the tool text, the packaged guide's matching sentence,
and the reminder length budget. These text checks protect the shipped
instructions; they do not score the clarity of a generated answer. The prose
detector still checks only hard prohibitions, not whether a technical term was
necessary, and no detector reads text inside tool arguments. `model.test.ts`
covers the formatters and message extraction; `execute.test.ts` checks that
the tool returns the entire packaged guide with its catalog ids. `index.test.ts`
covers blocking, path aliases, degradation, the steer cap and its `triggerTurn` options, the
per-run footer counts, and the status.
