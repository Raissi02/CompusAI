# SmartCampus AI — Patch Notes / Remaining Work

**Date:** 2026-12-06
**Repository:** `Raissi02/CompusAI`
**Release branch:** `release/2026-12-06`
**Base commit:** `547c920` — safeguarded orientation and admissions workflows

## Release summary

The release adds read-only agent tools and administrator policy controls,
candidate orientation support, human-reviewed equivalence dossiers, private
pre-registration drafts, candidate booking from coordinator-published
appointment slots, and chat-assisted pre-registration recaps. Candidates must
review and explicitly save drafts; submission remains a separate consent-gated
action. The model has no workflow write tools.

Follow-up implementation adds versioned PDF/DOCX source uploads, extraction,
queued indexing with retries, document audit history, and a sequential
non-scored interview flow. Institution-approved interview rubrics remain an
external prerequisite.

Ollama native chat requests now disable streaming because the backend expects
one JSON response, not newline-delimited streaming output. The recap parser
also validates the first JSON object and logs surrounding output, so trailing
model text does not break recap generation.

This is **not a production-complete release**. SA-76 remains partial, several
backlog requirements are still missing, and institution-approved acceptance
and broader security reviews are outstanding.

## Verification completed

- Backend workflow suite: **41 tests passed**, including document upload,
  replacement/versioning, appointment slot booking and conflicts, adaptive
  follow-ups, response privacy, expanded multilingual evaluation cases, and
  regressions for Ollama non-streaming and recap parsing.
- Frontend typecheck: `npm run typecheck` passed.
- Production frontend build: `npm run build` passed in an isolated source copy
  with freshly installed dependencies; the active app output was not touched.
- Focused browser acceptance against that build and an isolated SQLite backend
  verified recap review, private-draft saving, appointment confirmation, and
  appointment decline. The isolated test records were removed afterward.
- The earlier browser acceptance used the deterministic no-provider fallback.
  A follow-up live smoke test with local Qwen 2.5 3B and bge-m3 verified
  candidate chat and recap generation using isolated SQLite. This is not a
  model-quality evaluation; live function calling remains unverified.
- PostgreSQL/pgvector compatibility and migrations through
  `0009_equivalence_dossiers` were previously verified. New migrations
  `0010_document_files_audit` and `0011_appointment_slots` have not yet been
  applied to the configured PostgreSQL database or validated there.
- Visiora SA-76 was moved to **In review**. The task view exposed no proof
  submission control; the evidence is documented here and in the implementation
  handover.

## Remaining work

### High priority: institutional and production readiness

- Verify programme, admission, and fee data with the institutions; obtain
  approval for equivalence evidence and review practices.
- Complete privacy/security review, production secret management, HTTPS,
  backups, retention, monitoring, and institution-approved end-to-end
  acceptance.
- Run the complete workflow suite against PostgreSQL after the latest
  migrations and workflow changes.

### Documents and indexing

- **SA-44 — Implemented:** versioned PDF/DOCX upload and database-backed file
  storage, text extraction, authenticated download, and unreadable-file
  rejection. Scanned PDFs require OCR, which is not included.
- **SA-48 — Implemented:** admin audit history tracks document field changes,
  file hashes, publication, deletion, and indexing-driven state changes.
- **SA-49/50 — Implemented:** persistent background indexing, stale-job
  recovery, automatic retry/backoff, job inspection, and manual retry. External
  alerting/operational monitoring and source-data retention policy remain.

### Agent and orientation

- **SA-63 — Partial:** complete the broader security/privacy review. Keep agent
  tools read-only until write actions have explicit user confirmation and
  backend authorization/revalidation.
- **SA-66 — Partial:** validate recommendation relevance with candidates and
  advisers; improve guided information collection.
- Live provider function-calling and multi-model evaluation remain unverified.
  The smoke set now contains 13 French, English, Arabizi, and Arabic-script
  retrieval cases, three unanswerable prompts, and six language-diverse prompts
  for configured model comparisons. Have advisers review/expand the golden set
  and assess quality and fairness before using it for model selection.

### Candidate workflows and interview

- **SA-76 — Partial:** recap preview, explicit private-draft save,
  confirm/decline of proposed appointments, and candidate booking from
  coordinator-published slots are implemented. The model performs no writes.
- **SA-78 — Partial:** the existing neutral question set and response-dependent
  follow-ups are in place. The approved question bank, reference answers,
  difficulty levels, and rubric still need institutional review.
- **SA-79 — Partial:** candidates now answer sequential prompts with neutral
  follow-up branching. **SA-80 — Partial:** staff receive a candidate-authored
  response report after submission, without inferred strengths, weaknesses,
  reliability flags, or competence scores. A criteria-based competency report
  remains blocked until the institution supplies approved assessment criteria.
- Separate interviewer/room schedules and external calendar integration are
  not implemented.

## Board and status

Implementation assessments and evidence are maintained in
[sprint-status-2026-11-30.md](sprint-status-2026-11-30.md) and
[implementation-handover-2026-12-06.md](implementation-handover-2026-12-06.md).
Only SA-76's Visiora status was updated during this handoff; other task statuses
and proof attachments were not changed.
