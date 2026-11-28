# SmartCampus AI — Patch Notes / Handover (2026-11-28)

**Date:** 2026-11-28
**Repo:** https://github.com/Raissi02/CompusAI (private, `main`)
**Base:** `e54f991` — *docs: add patch notes for RAG phase 1 and Ollama handover*
**Scope:** RAG correctness finish + local Ollama integration (CPU-only, no GPU)

---

## 1. What changed

### 1.1 Retrieval correctness — no-provider vector gate

- `backend/app/rag.py` — `search_chunk_hits`: when **no embedding provider** is configured
  (hashed demo vectors), a chunk is no longer accepted on vector similarity alone. It must
  satisfy the lexical rule (`coverage >= MIN_LEXICAL_COVERAGE` **and**
  `matched_terms >= min(2, len(query_terms))`).
- With a real embedding provider the previous behaviour is preserved: a strong vector hit may
  stand on its own, otherwise lexical overlap is required.
- Effect: unrelated questions now return **0 citations** and the
  "couldn't find an official source" reply instead of a spurious source.

### 1.2 Regression test

- `backend/tests/test_workflow.py` — added
  `test_off_topic_question_returns_no_citations_without_provider`
  (off-topic → empty citations + official-source fallback).

### 1.3 Local Ollama integration (CPU-only)

- Installed **Ollama 0.40.19** as a standalone Windows build at `D:\ollama\dist` (no system
  service). Models live under `D:\ollama\models` via the `OLLAMA_MODELS` user env var.
- Models pulled:
  - `bge-m3` (~1.08 GB) — multilingual embeddings, **1024 dimensions**.
  - `qwen2.5:3b` (~1.8 GB) — chat model (non-reasoning, concise, good French).
  - `qwen3:4b` (~2.33 GB) — pulled but **not used**: even with `think:false` it leaked
    chain-of-thought into the answer text and ran 3,000+ tokens, making latency unusable on CPU.
- `backend/app/rag.py` — `_compose_answer` now detects an Ollama endpoint
  (`11434` in the base URL, or `OPENAI_API_KEY=ollama`) and calls Ollama's native
  `POST /api/chat` with `think:false`. Other providers continue to use the
  OpenAI-compatible `/v1/chat/completions` endpoint.
- Latency bounds: provider timeout raised `90s → 600s`; `num_predict` capped at `400`; the
  system prompt asks for **at most four sentences**.
- `backend/.env` (not committed) now points at Ollama — see §4.

### 1.4 Database rebuild

- `backend/.env` sets `EMBEDDING_DIMENSIONS=1024` to match `bge-m3`. The old 1536-dim SQLite
  database was backed up (`backend/smartcampus.db.bak-<timestamp>`, git-ignored) and rebuilt.
  Dev startup recreated the schema and re-embedded all 28 chunks with bge-m3.

### 1.5 Housekeeping

- `.gitignore`: ignore generated DB backups (`*.db.bak-*`) and Playwright artifacts
  (`.playwright-mcp/`).

---

## 2. Verification (all run on this machine)

- Backend tests: **8/8** (`python -m unittest discover -s tests -v`).
- Frontend typecheck: clean (`npm run typecheck`).
- Admin evaluation (`POST /api/admin/evaluations`) with bge-m3: **3/3 checks passed** —
  `language_detection 1.0`, `institution_retrieval_recall 1.0`,
  `expected_source_recall 1.0`; all 6 cases retrieved the expected source.
- Live chat (CPU):
  - On-topic *"Quels sont les frais du cycle préparatoire à l'IIT ?"* → **4 citations**,
    concise correct French answer (`556 DT / 234 €` + `800 DT` registration) in **~39 s**.
  - Off-topic *"Quelle est la capitale de l'Australie ?"* → **0 citations**, <1 s.
- Stored chunk embedding dimension read from SQLite: **1024**.

---

## 3. Environment / hardware

- CPU: Intel Core i7-1355U (10C/12T), 1.7 GHz base.
- **No dedicated GPU** — Intel UHD integrated only, dropped by Ollama → all inference is CPU-only.
- RAM: 15.7 GB total. Models fit (`bge-m3` + `qwen2.5:3b` ≈ 3.4 GB) but headroom is limited;
  close heavy apps (Chrome, extra Edge tabs) during demos.
- Dev servers: Next.js ~0.8 GB after a fresh start; FastAPI modest. Frontend viewed in Edge.

---

## 4. Run with Ollama (current laptop)

```powershell
# Ollama (if not already running)
$env:OLLAMA_MODELS = "D:\ollama\models"
D:\ollama\dist\ollama.exe serve

# Backend (from repo root)
cd backend
..\.venv\Scripts\python.exe -m uvicorn app.main:app --env-file .env

# Frontend (second terminal, repo root)
npm run dev
```

`backend/.env` values used (not committed; copy from `backend/.env.example` and set):

| Variable | Value |
|---|---|
| `OPENAI_BASE_URL` | `http://127.0.0.1:11434/v1` |
| `OPENAI_API_KEY` | `ollama` |
| `CHAT_MODEL` | `qwen2.5:3b` |
| `EMBEDDING_MODEL` | `bge-m3` |
| `EMBEDDING_DIMENSIONS` | `1024` |

Rebuild the DB whenever `EMBEDDING_MODEL` / `EMBEDDING_DIMENSIONS` change: stop the API, delete
`backend/smartcampus.db`, and restart (dev startup reseeds). After adding documents, call
`POST /api/admin/documents/reindex` as an administrator.

---

## 5. Known limitations

1. **CPU latency:** ~30–45 s per composed answer (no GPU). Prefill dominates the first token.
2. **SQLite write lock:** a long answer holds the DB transaction, so simultaneous chats can hit
   "database is locked" in local dev. Single-user demo is fine; use PostgreSQL for concurrency.
3. **`qwen3:4b` unused:** left installed; remove with `ollama rm qwen3:4b` to reclaim ~2.3 GB.
4. **ISB tuition** is not published officially → stored as "contact ISB".
5. **Voice transcription** still needs a Whisper endpoint; Ollama cannot serve
   `/audio/transcriptions`.
6. **GitHub PAT** shared in chat must be rotated. `origin` is stored as a clean URL (no token).

---

## 6. Next steps

1. **Golden set:** expand the 6 smoke cases to the 38-question bank; report **recall@4** and
   **MRR**; tune `RAG_VECTOR_WEIGHT` (start at 0.5 with real embeddings, try 0.4/0.6).
2. **Phase 2:** conversation-aware retrieval, query rewrite for short/ambiguous questions,
   optional LLM re-ranking of the top passages.
3. **UI/ops:** render `snippet` in the citation list (`app/page.tsx`); add admin reindex/delete
   buttons (endpoints exist, UI does not); local Whisper service.
4. Optional: remove `qwen3:4b`; add a production `.env` template for Ollama.

---

## 7. Files changed in this entry

- `backend/app/rag.py` — vector gate, Ollama-native chat path, latency bounds, conciseness.
- `backend/tests/test_workflow.py` — off-topic regression test.
- `.gitignore` — ignore DB backups and Playwright artifacts.
- `README.md` — brief local-Ollama run note.
- `docs/patch-notes-2026-11-28.md` — this file.
