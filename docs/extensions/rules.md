# `sideroom_rules`

Mechanical enforcement of the coding guidelines on the lines a `write` or `edit`
adds. No files are written and no project config is read — the catalog ships
with the package.

## Scope

Only **added lines** are checked:

- For `edit`, each `oldText → newText` pair.
- For `write`, the new content diffed against the existing file (or all lines
  for a new file).

`addedLines()` normalizes CRLF (`\r?\n`) and computes positional additions with
prefix/suffix trimming plus an LCS table (falling back to a multiset subtraction
when the trimmed matrix exceeds `250,000` cells), while capping by net multiset
additions so moved or reindented lines are not re-flagged.

## Rules

Severity decides what the agent owes the agent-review loop. `block` rejects the
call, `warn` reports an actionable finding that keeps the end-of-run review open,
and `hint` reports a style note that the review may skip.

| Rule id | Severity | Detects |
| --- | --- | --- |
| `braced-conditionals` | block | `if`/`else if`/`for`/`while` without a braced body; Python one-line suites. |
| `explicit-error-handling` | block | Empty catches, `return null/undefined` catches, log-only catches, empty `.catch(() => {})`, Python `except: pass`, Go `_ = fn()`, Rust `.ok()` / `let _ =`. |
| `explicit-any` | block | `any` in a type position: `: any`, `as any`, `Array<any>`, `Record<string, any>`, `any[]`, `type Id = any`. |
| `clear-names` | hint | Declarations, assignments, or parameters named `info`, `temp`, `tmp`, `obj`, `val`, `arr`, `x`. |
| `comments` | warn | String-masked case-insensitive `TODO`/`FIXME`/`XXX`/`HACK`, commented-out code, code-like comments. |
| `debug-artifacts` | warn | Per-language debug output: JS/TS `console.log`/`debug`/`trace` & `debugger`, Python `print(`/`breakpoint()`, PHP `var_dump`/`dd`/`dump`, Rust `dbg!`, Go `fmt.Print*`, Java `System.out.print`. |
| `suppressed-type-errors` | warn | A comment whose first token is `@ts-ignore` or `@ts-nocheck`; `@ts-expect-error` is allowed. Quoting them in a string, or mentioning them mid-comment, is not suppression. |
| `focused-tests` | warn | A test file that adds `it.only`, `test.only`, `describe.only`, `context.only`, `suite.only`, `fit`, `fdescribe`, or `fcontext`. |

`clear-names` leaves `result` and `data` alone: both are ordinary names in real
code, and the false positives cost review turns. It is a `hint` for the same
reason. `focused-tests` runs only for a path that is a test file, so `element.fit(
viewport)` in a component stays silent.

Language is inferred from the path (`languageForPath` in
`extensions/shared/language.ts`, including `.mts`, `.cts`,
and `.pyi`). Python replaces the braces check with an indented-suite rule and
its own error handling; `generic` skips structural checks. `explicit-any` and
`suppressed-type-errors` apply to TypeScript only.

Rule 20, Decomposition by intent, is structural but requires semantic review.
It belongs to the guidelines review and the optional Jev questions, not this
mechanical catalog. No function line limit, length detector or block is added.

The `any` check recognises type assertions, annotations, generic arguments,
and type aliases, including aliases split across lines. It does not treat
value-level commas, assignments, or operators as type syntax, and it runs on
code with strings and comments already masked: `'any'`, `// any`, `anyValue`,
`record.any`, `const value = any` and `consume(value, any)` pass.

## Outcome

- **Blocking violations** reject the call with `{ block: true, reason }`
  containing the rule id, the reason, and the fix.
- **Warnings and hints** are appended to the successful tool result via
  `formatWarnings`.
- Only `block` and `warn` violations are recorded as open notes for the target
  file, so a `hint` never keeps the end-of-run review open.
- A blocked call is returned by `formatBlockReason`.

## Circuit breaker

A guard must not dead-lock an agent that keeps tripping the same rule:

- Each blocking call increments that rule's counter at most once per tool call
  (even if multiple lines in the same call violate the same rule).
- At `BLOCK_DEGRADE_AFTER = 3` fires a rule degrades to a warning and is
  recorded in `degradedRules`.
- `CLEAN_RESET_AFTER = 5` clean checks on that rule clear its counter and
  restore blocking.
- Open `warn` notes are tracked per target file (replaced on re-edit) and
exposed alongside `degradedRules` through `sideroom:rules-status`
(`extensions/shared/rules-status.ts`) so end-of-turn review can surface them.
`hint` findings never enter that list.
- State also resets on a real user prompt (`input` from `interactive`/`rpc`) and
  on `session_compact`.

## Files

| File | Role |
| --- | --- |
| `extensions/rules/index.ts` | Creates state, registers the guard, resets on input/compaction. |
| `extensions/rules/catalog.ts` | Rule ids, severities, and labels. |
| `extensions/rules/checks.ts` | Added-line detectors. |
| `extensions/rules/offsets.ts` | Line and offset arithmetic the detectors share. |
| `extensions/rules/model.ts` | Added-line diffing and result formatting. |
| `extensions/rules/guard.ts` | Evaluation, blocking, warnings, and the circuit breaker. |

## Tests

`model.test.ts` covers diffing and formatting. `checks.test.ts` covers the
detectors, one case per pattern, including `focused-tests` only inside a test
file and the names `clear-names` no longer flags. `index.test.ts` covers
blocking, warnings, hints kept out of the open notes, degradation, and reset.
