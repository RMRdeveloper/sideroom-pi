---
"@rmrdeveloper/sideroom-pi": minor
---

Spend turns on quality instead of habit. A loaded coding guide now stays valid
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
