# `sideroom_done`

Observes checks the agent chooses to run and shares successful results with
guidelines review. It never blocks, registers a settle guard, or forces another
model response to execute checks. Verification remains part of the project's
instructions and the guidelines review.

## Check-command detection

Detected from `ctx.cwd`, cached per working directory until an observed `write`
or `edit` changes a file that determines it (UTF-8 BOMs are stripped before
parsing JSON):

1. `package.json`:
   - A unified `check` script is the only expected command.
   - Without one, every available script among `types`/`typecheck`, `lint`, and
     `test` is expected, in that order. A project that runs only `npm test` is
     no longer green while its lint and type checks never ran.
   - Commands run with the lockfile's package manager (`pnpm`, `yarn`, `bun`,
     else `npm`; lockfile lookup ascends up to 8 parent folders stopping at
     `.git` for monorepos).
2. `pytest -q` when `pyproject.toml`, `setup.py`, or `pytest.ini` exists.
3. `go test ./...` when `go.mod` exists.
4. `cargo test` when `Cargo.toml` exists.
5. `composer.json` script (`check` → `test`, surfacing invalid JSON as a
   detection error).
6. `mvn test` when `pom.xml` exists.
7. `./gradlew test` (or `gradle test`) when `build.gradle` / `build.gradle.kts`
   exists.
8. `make check` when the `Makefile` has a `check:` target.

Detection accepts equivalent forms of the same command (for example `npm test`
/ `npm run test`, `pnpm test` / `pnpm run test`, `yarn test` / `yarn run test`,
`bun test` / `bun run test`, and `pytest` / `uv run pytest` / `poetry run
pytest`).

A shell command is split into the segments joined with `&&`, outside quotes.
Each segment is compared against the checks detected for its own directory, so
`npm run types && npm run lint && npm test` confirms all three in one call and
`cd site && npm run check` confirms the child package. A leading environment
assignment (`CI=1 npm test`) is dropped before comparing.

Only safe forms count. A command containing `;`, `|`, `&`, a subshell, a
redirection, a substitution, or a newline never confirms anything: `npm test ||
true`, `npm test; echo ok` and `npm test | tee log` can report success after a
failure. A segment with extra arguments, help flags, or a file filter stays
unconfirmed, because a partial run is not the whole check. Both `bash` and
`powershell` tool calls are observed. A detection error publishes
`outcome: unknown` instead of a pass, and does not block shell execution. An
unobserved disk edit is not a detection change.

## Observed state

- A successful `write`/`edit` clears the passes for that working directory. A
  pass becomes `stale`; a check that overlaps the edit cannot turn green again.
- A confirmed segment marks that command. Green requires every expected command
  of the directory to have passed after the latest mutation; a failed rerun
  clears a previous pass, and another directory's check does not turn the parent
  green.
- The synchronous `sideroom:check-status` event exposes the first expected
  command, the green flag, the outcome (`not-run`, `passed`, `failed`, `stale`,
  or `unknown`), and the `missingCommands`, `failedCommands`,
  `passedCommands`, and `hasTests` fields. The first four fields keep their
  earlier meaning, so an extension that reads only them still works. Guidelines
  review uses the lists to name the exact command that did not pass. Jev reads
  this status when it is present and otherwise uses the same confirmation rules.
- State resets on idle interactive/RPC input and `session_start`. Input queued
  while the agent runs does not reset a green check.
- No extension executes a check. Missing, failed, or unrecognised checks do not
  cause a `sideroom-done-gate` message or a standalone coverage continuation.

## Coverage supplement

A successful `write`/`edit` records source and test paths by convention.
`hasTestSetup(cwd)` is true when `package.json` has a `test` script, or when
`pyproject.toml`, `setup.py`, `go.mod`, or `Cargo.toml` exists.

If a run changed code but no test file, one coverage notice may join an existing
review or style continuation through `sideroom:settle-supplement`. Without
another necessary continuation, the notice stays silent. It never opens a
response on its own.

Existing tests may already cover the change; the notice asks the agent to
inspect coverage, add or update a meaningful test only when needed, reuse valid
checks, and run missing, failed, or stale checks. Documentation/configuration
changes alone do not activate it. Path recognition never proves that the right
test exists.

## Files

| File | Role |
| --- | --- |
| `extensions/done/index.ts` | Creates state and wires reset events. |
| `extensions/done/detect.ts` | Check-command detection, cached resolution, test-setup detection, and shell-segment confirmation. |
| `extensions/done/guard.ts` | Observes mutations and shell results per command; contributes coverage supplements. |
| `extensions/done/model.ts` | State, reset, coverage decision, and notice text. |
| `extensions/shared/source-path.ts` | Shared source, test, and code path predicates. |
| `extensions/shared/settle.ts` | Coordinates necessary review/style continuations and their supplements. |

## Tests

`detect.test.ts` covers ecosystems, test setup, multi-script projects, command
matching, and safe shell chains. `model.test.ts` covers path detection and the
notice decision. `index.test.ts` covers passive observations, per-command
invalidation, subpackage checks, resets, and the absence of continuation hooks
even for failed or unrecognised checks.
`shared/settle.test.ts` covers all six extension loading orders, late notes,
green-result reuse, and coverage only joining existing continuations.
