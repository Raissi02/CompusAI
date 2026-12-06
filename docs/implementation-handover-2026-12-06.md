# SmartCampus AI — Implementation Handover

**Snapshot date:** 2026-12-06
**Release branch:** `release/2026-12-06`

This document records the project capabilities, changes, verification, and
known gaps accumulated through this release branch. The historical patch notes
remain useful snapshots; this is the current combined handover.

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
- Added pre-registration drafts that candidates can edit privately and submit
  only with explicit consent. Drafts are hidden from academic reviewers until
  submission.
- Extended orientation profiles with diploma/qualification, completeness
  guidance, and catalogue-grounded recommendations. A minimum qualification
  or current study level plus one domain is required for suggestions; goals are
  optional. Recommendations explain catalogue overlap and are not eligibility
  or admission scores.
- Candidate tool-calling and recommendation behavior is covered by automated
  tests; the provider tool-call responses are mocked in tests. A live
  function-calling test and end-to-end browser acceptance run for the latest
  workflow changes have not been recorded.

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

The 0003 revision identifier was shortened to fit PostgreSQL's 32-character
Alembic version column. PostgreSQL/pgvector compatibility was exercised with
fresh and upgraded schemas. The configured PostgreSQL database was subsequently
migrated through `0006_orient_profile`; SQLite remains supported for isolated
workflow tests and local development.

Use Alembic before starting a production deployment. Do not treat
`Base.metadata.create_all()` as a replacement for reviewed migrations. Keep
database URLs and credentials in ignored environment files; never add them to
documentation or source control.

## Validation evidence

- Latest recorded backend workflow suite: **18 passing tests** with the default
  isolated SQLite test setup.
- Latest recorded frontend typecheck: `npm run typecheck` passed.
- Release-candidate verification on 2026-12-06: backend **18/18 passed**,
  frontend typecheck passed, configured PostgreSQL reports
  `0006_orient_profile (head)`, and `git diff --check` is clean.
- Earlier PostgreSQL workflow validation: **12 tests passed** against both a
  fresh schema and a simulated upgraded schema; later migrations were then
  applied through revision 0006. This is not a claim that the latest 18-test
  suite was rerun against PostgreSQL.
- Migration/backfill and provider error handling have focused regression
  coverage. `README.md` documents local setup, PostgreSQL test isolation, and
  validation commands.

## Remaining work and cautions

- **Documents:** implement file upload/extraction, background indexing and
  retries, monitoring, and an audit trail.
- **Agent safeguards:** complete the broader SA-63 privacy/security review and
  SA-67 source/tool configuration. Keep tools read-only until write actions
  have explicit candidate confirmation and backend revalidation.
- **Orientation:** improve guided information collection and validate
  recommendation relevance with candidates and advisers.
- **Business workflows:** define and implement equivalence dossiers,
  comparisons, and human decisions (SA-70/71/72); prevent appointment slot
  conflicts and decide calendar integration (SA-75); connect agent assistance
  only through validated workflow APIs (SA-76); and define reviewed adaptive
  interview questions, scoring, and competency reports (SA-78/79/80).
- **Production readiness:** verify official data and fees, complete privacy and
  security reviews, configure production secrets/HTTPS/backups/retention, and
  perform end-to-end acceptance with institution-approved criteria.
- No Visiora backlog statuses or proof attachments were updated by this work.

## Related documentation

- [README.md](../README.md) — setup, configuration, local model, and test commands.
- [architecture-and-api.md](architecture-and-api.md) — architecture, endpoints,
  authorization, catalogue contracts, and workflow behavior.
- [sprint-status-2026-11-30.md](sprint-status-2026-11-30.md) — historical board
  snapshot with an updated implementation status section.
- [patch-notes-2026-11-23.md](patch-notes-2026-11-23.md) and
  [patch-notes-2026-11-28.md](patch-notes-2026-11-28.md) — earlier RAG/Ollama
  handovers.
