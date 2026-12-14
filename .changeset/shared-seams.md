---
"@rmrdeveloper/sideroom-pi": patch
---

Move the shared seams under `extensions/shared/` so no extension reaches into
another's internals. Both added-line comparisons now live in
`shared/added-lines.ts`, and the todo widget refresh channel and the tool-text
voice note have shared owners. The path-to-language decision lives in
`shared/language.ts`, so `rules`, `guidelines` and `jev` read one table instead
of reaching into the rules catalogue. Jev's tsconfig alias parser and its import
extraction are their own pure modules, and `ask` keeps its questionnaire state
in a pure reducer with its own tests instead of inside the view.
