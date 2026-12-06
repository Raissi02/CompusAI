# SmartCampus AI — Patch Notes / Remaining Work

**Date:** 2026-12-06
**Repository:** `Raissi02/CompusAI`
**Release branch:** `release/2026-12-06`
**Base commit:** `547c920` — safeguarded orientation and admissions workflows

## Release summary

The release adds read-only agent tools and administrator policy controls,
candidate orientation support, human-reviewed equivalence dossiers, private
pre-registration drafts, appointment conflict protection, and chat-assisted
pre-registration recaps. Candidates must review and explicitly save drafts;
submission remains a separate consent-gated action. The model has no workflow
write tools.

Ollama native chat requests now disable streaming because the backend expects
one JSON response, not newline-delimited streaming output. The recap parser
also validates the first JSON object and logs surrounding output, so trailing
model text does not break recap generation.

This is **not a production-complete release**. SA-76 remains partial, several
backlog requirements are still missing, and institution-approved acceptance
and broader security reviews are outstanding.

## Verification completed

- Backend workflow suite: **34 tests passed**, including regression tests for
  Ollama non-streaming requests and extra output following a valid recap JSON
  object.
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
  `0009_equivalence_dossiers` were verified. The latest 34-test workflow suite
  was not rerun against PostgreSQL.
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

- **SA-44 — Missing:** binary document upload, durable file storage, and
  PDF/DOCX text extraction with unreadable-file handling.
- **SA-48 — Partial:** add a complete field-level audit history; current
  document versions and sync-job records are not a full audit log.
- **SA-49/50 — Partial:** replace synchronous/manual indexing and retry with a
  background worker, automatic retry/backoff, and operational monitoring.

### Agent and orientation

- **SA-63 — Partial:** complete the broader security/privacy review. Keep agent
  tools read-only until write actions have explicit user confirmation and
  backend authorization/revalidation.
- **SA-66 — Partial:** validate recommendation relevance with candidates and
  advisers; improve guided information collection.
- Live provider function-calling and multi-model evaluation remain unverified.
  Expand the reviewed French, English, Arabizi, Arabic-script, ambiguous, and
  unanswerable evaluation sets; assess quality and fairness.

### Candidate workflows and interview

- **SA-76 — Partial:** current recap preview, explicit private-draft save, and
  confirm/decline actions for coordinator-proposed appointments are implemented.
  Full conversational follow-up/questioning and any new appointment-booking
  workflow remain out of scope; the model performs no writes.
- **SA-78 — Partial:** define a reviewed question bank, reference answers,
  difficulty levels, and scoring criteria.
- **SA-79/80 — Missing:** build the adaptive interview and an evidence-based
  competency report after the institution approves assessment criteria.
- Separate interviewer/room schedules and external calendar integration are
  not implemented.

## Board and status

Implementation assessments and evidence are maintained in
[sprint-status-2026-11-30.md](sprint-status-2026-11-30.md) and
[implementation-handover-2026-12-06.md](implementation-handover-2026-12-06.md).
Only SA-76's Visiora status was updated during this handoff; other task statuses
and proof attachments were not changed.
