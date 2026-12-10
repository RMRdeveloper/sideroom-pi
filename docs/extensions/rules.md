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

| Rule id | Severity | Detects |
| --- | --- | --- |
| `braced-conditionals` | block | `if`/`else if`/`for`/`while` without a braced body; Python one-line suites. |
| `explicit-error-handling` | block | Empty catches, `return null/undefined` catches, log-only catches, empty `.catch(() => {})`, Python `except: pass`, Go `_ = fn()`, Rust `.ok()` / `let _ =`. |
| `explicit-any` | block | `any` in a type position: `: any`, `as any`, `Array<any>`, `Record<string, any>`, `any[]`, `type Id = any`. |
| `clear-names` | warn | Declarations, assignments, or parameters named `data`, `info`, `temp`, `tmp`, `result`, `obj`, `val`, `arr`, `x`. |
| `comments` | warn | String-masked case-insensitive `TODO`/`FIXME`/`XXX`/`HACK`, commented-out code, code-like comments. |
| `debug-artifacts` | warn | Per-language debug output: JS/TS `console.log`/`debug`/`trace` & `debugger`, Python `print(`/`breakpoint()`, PHP `var_dump`/`dd`/`dump`, Rust `dbg!`, Go `fmt.Print*`, Java `System.out.print`. |
| `suppressed-type-errors` | warn | A comment whose first token is `@ts-ignore` or `@ts-nocheck`; `@ts-expect-error` is allowed. Quoting them in a string, or mentioning them mid-comment, is not suppression. |

Language is inferred from the path (`languageForPath`, including `.mts`, `.cts`,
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
- **Warnings** are appended to the successful tool result via `formatWarnings`.
- A blocked call is returned by `formatBlockReason`.

## Circuit breaker

A guard must not dead-lock an agent that keeps tripping the same rule:

- Each blocking call increments that rule's counter at most once per tool call
  (even if multiple lines in the same call violate the same rule).
- At `BLOCK_DEGRADE_AFTER = 3` fires a rule degrades to a warning and is
  recorded in `degradedRules`.
- `CLEAN_RESET_AFTER = 5` clean checks on that rule clear its counter and
  restore blocking.
- Open warning notes are tracked per target file (replaced on re-edit) and
  exposed alongside `degradedRules` through `sideroom:rules-status`
  (`extensions/shared/rules-status.ts`) so end-of-turn review can surface them.
- State also resets on a real user prompt (`input` from `interactive`/`rpc`) and
  on `session_compact`.

## Files

| File | Role |
| --- | --- |
| `extensions/rules/index.ts` | Creates state, registers the guard, resets on input/compaction. |
| `extensions/rules/catalog.ts` | Rule ids, severities, language detection. |
| `extensions/rules/checks.ts` | Added-line detectors. |
| `extensions/rules/model.ts` | Added-line diffing and result formatting. |
| `extensions/rules/guard.ts` | Evaluation, blocking, warnings, and the circuit breaker. |

## Tests

`model.test.ts` covers diffing and formatting. `checks.test.ts` covers the
detectors, one case per pattern. `index.test.ts` covers blocking, warnings,
degradation, and reset.
