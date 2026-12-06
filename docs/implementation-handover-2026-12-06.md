# SmartCampus AI — Implementation Handover

**Snapshot date:** 2026-12-06
**Working branch:** `feature/sa-67-agent-policy`
**Release baseline:** `release/2026-12-06`

This document records the project capabilities, changes, verification, and
known gaps accumulated on the release baseline and the SA-67 feature branch.
The historical patch notes remain useful snapshots.

## Project capabilities

SmartCampus AI is a Next.js frontend with a FastAPI backend. The backend owns
authentication, role and institution authorization, catalogue and workflow
state, source retrieval, document indexing, and model-provider calls. SQLite is
available for local development; PostgreSQL with pgvector is supported for
configured deployments.

The existing application includes guest and candidate conversations, candidate
profiles, role-aware staff workspaces, pre-registration, questionnaires,
appointments, notifications, programme management, source-grounded answers,
and optional local or OpenAI-compatible model providers. See
[architecture-and-api.md](architecture-and-api.md) for routes, access rules,
request behavior, and architecture boundaries.

## Work completed

### Retrieval, models, and evaluation

- Added passage chunking and hybrid lexical/vector retrieval with source-level
  and passage citations. Retrieval only uses published, non-expired documents;
  offline hashed vectors are not treated as semantic evidence and require
  lexical overlap.
- Added multilingual routing and smoke cases for French, English, Arabizi, and
  Arabic script, plus expected-source recall@4, MRR, and an unanswerable case.
- Added local Ollama chat and embedding support. The Ollama chat path disables
  model thinking; other OpenAI-compatible providers retain their compatible
  chat endpoint.
- Evaluation remains a small diagnostic smoke suite, not a model-quality,
  dialect-competence, admissions-accuracy, or fairness assessment.

### Document lifecycle

- Added document publication status, validity, category/program metadata,
  version history, and indexing/synchronization job records.
- Added admin document create, update/version, publish, delete, reindex, job
  inspection, and failed-job retry endpoints. Retrieval is publication-gated.
- Indexing and retries are synchronous/manual. PDF/DOCX upload and extraction,
  durable file storage, a background worker, automatic retry/backoff, and a
  complete field-level audit log are not implemented.

### Structured catalogue

- Added normalized subjects and institution-scoped specialties with
  many-to-many programme relationships.
- Added structured tuition and admission records with publication state,
  academic year, candidate category, source, and relevant fee attributes.
- Preserved legacy subjects, prerequisite, and tuition fields. Migration
  backfill creates draft records only from data that can be parsed without
  guessing. It does not invent specialties or academic years; candidate-facing
  APIs expose only published structured rules.
- The verified backfill snapshot contained 78 subjects, 88 programme-subject
  links, 40 draft tuition records, and 15 draft admission records. These counts
  describe that migration run, not a guarantee about future seed data.

### Agent boundaries and candidate workflows

- Documented the SA-61 choice of a bounded tool-calling orchestrator over
  single-pass RAG alone or a multi-agent design. The backend retains policy,
  authorization, validation, and workflow state; people make admission and
  equivalence decisions.
- Added read-only `search_programs` and `search_official_sources` agent tools.
  Tool arguments are strictly validated, at most one tool may run per turn,
  results carry source citations, and the model has no direct database,
  filesystem, or unrestricted network access. No agent write tools are
  registered.
- Added an administrator-only, database-backed policy API for enabling those
  tools and restricting their data to IIT and/or ISB. The same institution
  allowlist applies to initial retrieval and tool execution; invalid values are
  rejected and empty source scope fails closed.
- Added guided workflow controls beside the candidate conversation: candidates
  can request an editable recap from their recent chat messages, review it,
  then explicitly save a private pre-registration draft. Proposed appointments
  have explicit confirm/decline actions. Existing APIs revalidate candidate
  ownership and workflow state; expired programmes cannot be used for drafts
  or submission, and elapsed appointments cannot be confirmed. Final
  pre-registration submission remains separate and consent-gated. No
  model-executed write tools or appointment booking were added.
- Added pre-registration drafts that candidates can edit privately and submit
  only with explicit consent. Drafts are hidden from academic reviewers until
  submission.
- Added human-reviewed equivalence dossiers with candidate-private drafts,
  explicit consent on submission, institution-scoped academic review, and
  per-subject manual comparisons. Final approval/rejection requires a human
  comparison for every submitted subject. The workflow does not calculate
  equivalency scores or apply automated criteria; binary evidence uploads are
  not implemented.
- Extended orientation profiles with diploma/qualification, completeness
  guidance, and catalogue-grounded recommendations. A minimum qualification
  or current study level plus one domain is required for suggestions; goals are
  optional. Recommendations explain catalogue overlap and are not eligibility
  or admission scores.
- Candidate tool-calling and recommendation behavior is covered by automated
  tests; provider tool-call responses are mocked, so live function-calling is
  unverified. Focused browser acceptance against an isolated production build
  verified recap review, private-draft saving, and coordinator-proposed
  appointment confirmation and decline. The chat used the deterministic
  no-provider fallback; this was not a model-quality evaluation.
- Recap parsing accepts the first schema-valid JSON object in a model response
  and logs when extra text surrounds it, avoiding failures on trailing model
  output while retaining the 2000-character field validation.
- Native Ollama chat requests explicitly disable streaming because this backend
  decodes one JSON response rather than newline-delimited streaming output.
- A follow-up live retest with local Qwen 2.5 3B and bge-m3 verified a grounded
  chat reply and recap generation in an isolated SQLite database. This confirms
  the flow works, not the model's overall quality.

## Database and migrations

The current Alembic chain is:

| Revision | Purpose |
|---|---|
| `0001` | Initial application schema |
| `0002_document_chunks` | Passage chunks and embedding storage |
| `0003_doc_versions_pub` | Publication, validity, document versions, and sync jobs |
| `0004_structured_catalogue` | Normalized subjects/specialties and structured catalogue rules |
| `0005_preregistration_drafts` | Nullable consent timestamp for private drafts |
| `0006_orient_profile` | Candidate diploma field |
| `0007_agent_policy` | Persistent agent tool and institution allowlist |
| `0008_agent_safeguards` | Authenticated chat rate limits and agent policy audit history |
| `0009_equivalence_dossiers` | Candidate equivalence dossiers and human subject comparisons |

The 0003 revision identifier was shortened to fit PostgreSQL's 32-character
Alembic version column. PostgreSQL/pgvector compatibility was exercised with
fresh and upgraded schemas. The configured PostgreSQL database has been migrated through
`0009_equivalence_dossiers`. SQLite remains supported for isolated workflow
tests and local development.

Use Alembic before starting a production deployment. Do not treat
`Base.metadata.create_all()` as a replacement for reviewed migrations. Keep
database URLs and credentials in ignored environment files; never add them to
documentation or source control.

## Validation evidence

- Latest backend workflow suite: **34 passing tests** with the default isolated
  SQLite test setup, including equivalence review and SA-76 recap authorization,
  no-write preview, revalidation, trailing-response parsing, and Ollama
  non-streaming request coverage.
- Latest frontend typecheck: `npm run typecheck` passed.
- `npm run build` passed in an isolated frontend source copy using a fresh
  dependency install; the active project's `.next` directory was not touched.
  Earlier attempts against the active project output hit `EPERM` on
  `.next/trace`.
- Focused browser acceptance passed against that production build and an
  isolated SQLite backend: the candidate reviewed and saved a private draft,
  then confirmed one proposed appointment and declined another. Test records
  were kept outside the project database.
- PostgreSQL migration verification: `alembic upgrade head` applied
  `0009_equivalence_dossiers`; `alembic current` reports
  `0009_equivalence_dossiers (head)`.
- `git diff --check` is clean. Pylance reported no diagnostics in the changed
  models, schemas, or workflow tests. `main.py` has existing FastAPI
  `on_event` deprecation and unused-parameter warnings in other routes.
- Earlier PostgreSQL workflow validation: **12 tests passed** against both a
  fresh schema and a simulated upgraded schema. Migrations through 0008 were
  applied afterward; the latest 28-test suite was not rerun against PostgreSQL.
- Migration/backfill and provider error handling have focused regression
  coverage. `README.md` documents local setup, PostgreSQL test isolation, and
  validation commands.

## Remaining work and cautions

- **Documents:** implement file upload/extraction, background indexing and
  retries, monitoring, and an audit trail.
- **Agent safeguards:** persisted 20-message/60-second guest and account chat
  limits and admin-readable agent-policy audit history are implemented in
  `0008_agent_safeguards`. Complete the broader SA-63 privacy/security review.
  Keep tools read-only until write actions have explicit candidate confirmation
  and backend revalidation.
- **Appointments:** proposed/confirmed appointment intervals are globally
  reserved, conflict checks are serialized, and declining releases a slot.
  Separate interviewer/room schedules and external calendar integration remain
  unimplemented.
- **Orientation:** improve guided information collection and validate
  recommendation relevance with candidates and advisers.
- **Business workflows:** confirm institution-approved evidence and review
  practices for equivalence cases; expand SA-76 with full conversational
  follow-up/questioning if required; and define reviewed adaptive interview
  questions, assessment criteria, and competency reports (SA-78/79/80).
- **Production readiness:** verify official data and fees, complete privacy and
  security reviews, configure production secrets/HTTPS/backups/retention, and
  perform end-to-end acceptance with institution-approved criteria.
- Visiora status for SA-76 was moved to In review after focused browser
  acceptance. The board does not expose a proof-submission control in the task
  view; validation evidence is recorded here.

## Related documentation

- [README.md](../README.md) — setup, configuration, local model, and test commands.
- [architecture-and-api.md](architecture-and-api.md) — architecture, endpoints,
  authorization, catalogue contracts, and workflow behavior.
- [sprint-status-2026-11-30.md](sprint-status-2026-11-30.md) — historical board
  snapshot with an updated implementation status section.
- [patch-notes-2026-11-23.md](patch-notes-2026-11-23.md) and
  [patch-notes-2026-11-28.md](patch-notes-2026-11-28.md) — earlier RAG/Ollama
  handovers.
- [patch-notes-2026-12-06.md](patch-notes-2026-12-06.md) — current release
  verification and remaining work.
