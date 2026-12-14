# `persona`

One built-in voice, always active through the system prompt. No tool, no skill,
no regex guard, no footer status, and no persisted state.

## Scope

The voice covers user-facing prose, documentation, and the text the agent writes
inside Sideroom tools (`sideroom_ask` and `sideroom_todo`).

`extensions/persona/prompt.ts` exports:

- `PERSONA_PROMPT` — the fixed voice block appended to `systemPrompt`: direct,
  very plain everyday words (even when the user uses technical terms), in the
  user's language and variant, avoiding emojis and filler, with three contrast
  examples.
- `VOICE_SCOPE` — states the scope once inside `PERSONA_PROMPT`.
- `appendPersonaPrompt(systemPrompt)` — idempotent append keyed on
  `PERSONA_HEADING`.

The shared note that `sideroom_ask` and `sideroom_todo` add to their own
`promptGuidelines` lives in `extensions/shared/voice-text.ts` as
`TOOL_TEXT_VOICE_NOTE`, so both tools and this extension read one fixed text.

Fixed package messages are written in the code with the same voice and stay in
English; the agent does not rewrite or translate them.

## Injection

`extensions/persona/index.ts` registers a single `before_agent_start` handler
that calls `appendPersonaPrompt`. Because `PERSONA_PROMPT` is a module-level
constant with no per-turn state, the prefix stays byte-identical across turns
and preserves provider prompt caching, while returning automatically after
compaction.

## Files

| File | Role |
| --- | --- |
| `extensions/persona/index.ts` | Registers the `before_agent_start` system-prompt hook. |
| `extensions/persona/prompt.ts` | Voice prompt, `VOICE_SCOPE`, and idempotent append. |

## Tests

`prompt.test.ts` covers the idempotent append, core voice requirements, and
prompt length budget. `index.test.ts` checks that only `before_agent_start` is
registered (no tool) and that repeated runs remain idempotent.
