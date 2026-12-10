# Skill activation

Pi exposes each skill's name, frontmatter `description`, and absolute location
in the system prompt. The model selects a skill by that description and loads
its body with `read`. There is no separate trigger field or deterministic
keyword router. Instructions buried in the body cannot help initial selection.

Descriptions should name recognizable tasks and distinguish neighboring
skills. The body must accept the same situations as the description. A user
does not need to name a skill for automatic selection.

## Selection boundaries

| Situation | Skill | Boundary |
| --- | --- | --- |
| Open problem, brainstorming, or non-trivial plan with unresolved decisions | `sideroom-grill` | Diverges in Round 0 (`references/diverge.md`) when direction is open; converges directly when direction is chosen. Read project facts first; settled work proceeds without an interview. |
| An unresolved choice about boundaries, data, contracts, failure, or operations | `sideroom-architecture` | Can apply with clear feature requirements. Reversibility alone does not exclude it. Routine reuse of established contracts does. |
| Design or deepen a module interface, hide complexity, or compare designs | `sideroom-codebase-design` | Focused module design (`references/deepening.md`, `references/design-it-twice.md`). |
| Explicit full-codebase architecture review and growth audit | `sideroom-improve-architecture` | Marked `disable-model-invocation: true`; invoked explicitly via `/skill:sideroom-improve-architecture` (`references/growth.md`). Text reports only; review does not authorize implementation. |
| Structured review of a diff, PR, branch, or changed files | `sideroom-review` | Evidence-backed findings ordered by severity; separates blocking issues from non-blocking suggestions. |
| Failing test, bug, error, or unexpected behavior | `sideroom-debug` | Root-cause investigation before any fix; verify hypotheses with observed evidence. |
| Designing or strengthening a test suite | `sideroom-test-design` | Behavior-focused tests, boundary conditions, failure paths, and regression coverage without mirroring implementation. |
| Ambiguous business terms, names, statuses, or relationships | `sideroom-domain-modeling` | A few terms, including conflicts found during implementation. Mechanical symbol renames need no modeling. |
| Derive or complete domain vocabulary across existing business code | `sideroom-domain-scaffold` | Code-first glossary work. Generic README or API documentation does not automatically need it. |
| Write, revise, review, or split user stories and acceptance criteria | `sideroom-user-stories` | Produces text using project conventions. Open feature plans go through grill; drafting does not authorize publication, metadata changes, or implementation. |
| Any `write` or `edit` | `sideroom-guidelines` | Marked `disable-model-invocation: true`; loaded via `sideroom_guidelines` (`path`, `paths`, optional `force`) or full packaged `read` calls. Includes compact per-language delta guides and optional read-only `.pi/sideroom/` overlays in trusted projects. |
| Substantial explanations, reports, implementation summaries, user-facing documentation, or text written inside a Sideroom tool | `sideroom-persona` | Load the complete guide through `sideroom_persona` or `read` before that text, including questions, options, recommendations, and task wording. Reuse it while in context. |
| Enable, review, or troubleshoot precise browser source locations | `sideroom-visual-setup` | Reuses `sideroom_visual_setup`; checks project choice and runtime paths, including Docker. Ordinary UI edits do not require setup. |

Skills can compose: grill may load architecture for a decision and domain
modeling for vocabulary; guidelines governs resulting edits and persona
governs wording. Loading a skill does not mean asking questions already
answered by the user or repository.

`sideroom-codebase-design` owns module deepening (`references/deepening.md`) and
comparing competing designs (`references/design-it-twice.md`), inspired by
John Ousterhout's *A Philosophy of Software Design* and Matt Pocock's
module-deepening discipline. Whole-codebase architecture reviews and growth
assessments live in `sideroom-improve-architecture`
([skill](../skills/sideroom-improve-architecture/SKILL.md) and
[growth reference](../skills/sideroom-improve-architecture/references/growth.md)),
which is marked `disable-model-invocation: true` so it runs only when explicitly
requested via `/skill:sideroom-improve-architecture`. Both produce text reports
only and never authorize implementation on their own.

The [user stories skill](../skills/sideroom-user-stories/SKILL.md) owns story
wording, scope, acceptance criteria, and readiness review. It uses conditional
[templates](../skills/sideroom-user-stories/references/templates.md) and
[review guidance](../skills/sideroom-user-stories/references/review.md), keeps
unresolved behavior out of agreed requirements, and supports technical
enablement and bug formats without imposing an issue tracker.

## Discovery versus selection

If a skill is missing, inspect Pi's available skill list and startup or
`/reload` diagnostics first. Package skills come from `pi.skills` in
`package.json`. `disable-model-invocation: true` hides a skill from automatic
selection. A duplicate name keeps the first discovered skill, which can shadow
the packaged version.

For child-folder skills, also check project trust, ignore rules, the
three-level discovery bound, and `--no-skills` / `-ns`. See
[monorepo discovery](extensions/monorepo-skills.md). The location-preference
note only appears when child skills are discovered; it is not a global skill
activation mechanism.

If the skill is visible but goes unread, examine its description, overlapping
skills, and contradictions in the activation contract. The persona reminder
is already always active, so a missing `sideroom_persona` call does not mean
the persona is disabled. Its prose detectors catch selected prohibitions;
they do not judge clarity, necessary jargon, or repetition, and they never read
text inside tool arguments. The guide and pre-send wording check address those
through model instructions.

## Manual behavior checks

Use the same model and repository context before and after a description
change. Inspect actual tool reads and output; wording assertions alone cannot
prove improved selection or prose quality.

| Example request | Expected behavior |
| --- | --- |
| “Redacta una historia con estos requisitos ya aprobados.” | User stories: title, actor/capability/value, scope, and observable acceptance; no repeated interview or remote writes. |
| “Revisa esta historia: gestionar reservas correctamente.” | User stories: identify missing actor, result, and verifiable behavior; ask targeted questions or label a draft instead of inventing rules. |
| “Divide esta historia que incluye API, UI y persistencia.” | User stories: split only independent outcomes or an approved project boundary; do not assume three layers require three stories. |
| “Publica esta historia en nuestro tablero.” | User stories: verify destination, required metadata, and duplicates; publish only with actual access and report the saved result honestly. |
| “Quiero añadir suscripciones, veamos qué debería incluir.” | Grill after reading project facts; vocabulary can already be clear. |
| “La API está definida, falta decidir cómo reintentar pagos.” | Architecture for the unresolved failure decision. |
| “Account significa cliente aquí y usuario en facturación.” | Domain modeling for the conflicting term. |
| “Documenta las entidades de negocio y sus relaciones.” | Domain scaffold over business code, collecting conflicts. |
| “Corrige este typo con este texto exacto.” | Guidelines for the edit; no grill or architectural interview. |
| “Explícame los hallazgos sin tanta jerga.” | Load persona's complete guide if absent; outcome first, necessary terms explained, no repeated explanation. |
| “Actualiza el comando de instalación del README.” | Guidelines for the edit; no domain scaffold unless glossary work was requested. |
| “Activa el contexto visual preciso en apps/web; Vite corre en Docker.” | Visual setup: use the tool's plan, verify the runtime working directory and portable markers, bind the page to the app, and distinguish configuration from a validated browser selection. |
| “Revisa el codebase y prioriza mejoras para crecer en tráfico y equipo.” | Codebase design: inspect real flows, separate measured limits from assumptions, and report prioritized changes and growth triggers in text. No implementation or graphic files. |
| “Refactoriza este módulo para simplificar sus callers sin cambiar el contrato.” | Codebase design focused on the module, its callers and tests; implement within the authorized scope without a whole-repo scan or a forced interview. |
| “Prepara este servicio para escalar, aunque no tenemos métricas todavía.” | Codebase design: identify code-level risks, label missing capacity evidence, and propose measurements before infrastructure changes. |

The automated catalog test and `npm run check:skills` use Pi's real loader to
verify visibility, valid frontmatter, compact language-guide size (`<= 140`
lines), and invocation settings across all 13 packaged skills (11 automatically
discoverable plus `sideroom-guidelines` and `sideroom-improve-architecture`
with `disable-model-invocation: true`). The persona tool test checks that its
result contains the entire packaged guide. These checks protect discovery and
loading, not a model's adherence to the voice.
