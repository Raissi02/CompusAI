import asyncio
import hashlib
import json
import os
import tempfile
import unittest
import uuid
from io import BytesIO
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from unittest.mock import AsyncMock, patch

from docx import Document as WordDocument
from fastapi.testclient import TestClient
import httpx
from sqlalchemy import select
from sqlalchemy.dialects import postgresql

_test_database_url = os.getenv("TEST_DATABASE_URL")
_database_file = None
if _test_database_url is None:
    _database_file = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
    _database_file.close()
    _test_database_url = f"sqlite:///{_database_file.name.replace(os.sep, '/')}"

os.environ["DATABASE_URL"] = _test_database_url
os.environ["APP_ENV"] = "development"
os.environ["JWT_SECRET"] = "tests-only-secret-that-is-long-enough-123456"
os.environ["SEED_DEMO_DATA"] = "true"
os.environ["DOCUMENT_SYNC_WORKER_ENABLED"] = "false"
os.environ.pop("OPENAI_API_KEY", None)

from app.agent import (
    AgentPolicySettings,
    _execute_tool,
    _policy_for_question,
    _request_model,
    _tools_for_policy,
    answer_with_agent_tools,
    create_preregistration_recap,
)
from app.database import SessionLocal
from app.document_jobs import process_document_job
from app.main import app, detect_language, retrieval_query
from app.evaluation import compare_configured_models
from app.models import (
    EMBEDDING_DIMENSIONS,
    AgentPolicy,
    Appointment,
    DocumentChunk,
    DocumentAuditLog,
    DocumentSyncJob,
    GuestSession,
    KnowledgeDocument,
    KnowledgeDocumentFile,
    Program,
    TuitionRecord,
    User,
    utc_now,
)
from app.rag import ensure_document_chunks, local_embedding, search_chunk_hits


class WorkflowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client_context = TestClient(app)
        cls.client = cls.client_context.__enter__()
        login = cls.client.post(
            "/api/auth/login",
            json={"email": "demo.admin@smartcampus.example.com", "password": "CampusDemo2026!"},
        )
        if login.status_code != 200:
            raise AssertionError(login.text)
        cls.admin_token = login.json()["access_token"]

    @classmethod
    def tearDownClass(cls):
        cls.client_context.__exit__(None, None, None)
        if _database_file is not None:
            try:
                os.unlink(_database_file.name)
            except OSError:
                pass

    def candidate(self):
        email = f"candidate-{uuid.uuid4().hex}@example.com"
        result = self.client.post(
            "/api/auth/register",
            json={"name": "Test Candidate", "email": email, "password": "OrientationTest2026!"},
        )
        self.assertEqual(result.status_code, 201, result.text)
        return result.json()["access_token"]

    def candidate_account(self):
        token = self.candidate()
        headers = {"Authorization": f"Bearer {token}"}
        result = self.client.get("/api/auth/me", headers=headers)
        self.assertEqual(result.status_code, 200, result.text)
        return result.json()["id"], headers

    def propose_appointment(self, candidate_id, starts_at, duration_minutes=30):
        return self.client.post(
            "/api/appointments",
            headers={"Authorization": f"Bearer {self.admin_token}"},
            json={
                "candidate_id": candidate_id,
                "starts_at": starts_at.isoformat(),
                "duration_minutes": duration_minutes,
            },
        )

    def publish_appointment_slot(self, starts_at, duration_minutes=30):
        return self.client.post(
            "/api/appointment-slots",
            headers={"Authorization": f"Bearer {self.admin_token}"},
            json={
                "starts_at": starts_at.isoformat(),
                "duration_minutes": duration_minutes,
                "mode": "online",
                "location": "",
            },
        )

    def process_document_job(self, job_id):
        self.assertTrue(asyncio.run(process_document_job(job_id)))
        with SessionLocal() as db:
            job = db.get(DocumentSyncJob, job_id)
            self.assertIsNotNone(job)
            return job.status

    def process_pending_document_jobs(self, action=None):
        with SessionLocal() as db:
            statement = select(DocumentSyncJob.id).where(
                DocumentSyncJob.status == "pending"
            )
            if action is not None:
                statement = statement.where(DocumentSyncJob.action.like(f"{action}%"))
            job_ids = list(db.scalars(statement))
        for job_id in job_ids:
            self.process_document_job(job_id)

    def staff_token(self, email):
        result = self.client.post(
            "/api/auth/login",
            json={"email": email, "password": "CampusDemo2026!"},
        )
        self.assertEqual(result.status_code, 200, result.text)
        return result.json()["access_token"]

    def test_embedding_type_exposes_postgresql_cosine_operator(self):
        distance = DocumentChunk.embedding.cosine_distance(
            [0.0] * EMBEDDING_DIMENSIONS
        )
        compiled = str(distance.compile(dialect=postgresql.dialect()))
        self.assertIn("<=>", compiled)

    def test_guest_conversation_can_be_linked_to_new_account(self):
        created = self.client.post("/api/guest/sessions")
        self.assertEqual(created.status_code, 201, created.text)
        guest = created.json()
        headers = {"X-Guest-Token": guest["token"]}
        sent = self.client.post(
            f"/api/guest/sessions/{guest['id']}/messages",
            headers=headers,
            json={"content": "What official information does the project brief give about IIT Licence and engineering?"},
        )
        self.assertEqual(sent.status_code, 201, sent.text)
        self.assertTrue(sent.json()["assistant_message"]["citations"])

        email = f"linked-{uuid.uuid4().hex}@example.com"
        registered = self.client.post(
            "/api/auth/register",
            headers=headers,
            json={"name": "Linked Candidate", "email": email, "password": "OrientationTest2026!"},
        )
        self.assertEqual(registered.status_code, 201, registered.text)
        self.assertTrue(registered.json()["guest_session_linked"])
        account_headers = {"Authorization": f"Bearer {registered.json()['access_token']}"}
        conversations = self.client.get("/api/conversations", headers=account_headers)
        self.assertEqual(conversations.status_code, 200, conversations.text)
        self.assertEqual(len(conversations.json()), 1)
        forbidden = self.client.get(
            f"/api/guest/sessions/{guest['id']}", headers=headers
        )
        self.assertEqual(forbidden.status_code, 409)

    def test_guest_dialogue_preserves_history_and_surfaces_provider_failure(self):
        guest = self.client.post("/api/guest/sessions").json()
        headers = {"X-Guest-Token": guest["token"]}
        url = f"/api/guest/sessions/{guest['id']}/messages"

        with patch("app.main.answer_with_agent_tools", new_callable=AsyncMock) as answer:
            answer.side_effect = [("First response.", []), ("Second response.", [])]
            first = self.client.post(
                url,
                headers=headers,
                json={"content": "Quels programmes offre l'IIT ?"},
            )
            self.assertEqual(first.status_code, 201, first.text)
            second = self.client.post(
                url,
                headers=headers,
                json={"content": "Et quels sont les frais ?"},
            )
            self.assertEqual(second.status_code, 201, second.text)

        second_history = answer.await_args_list[1].kwargs["history"]
        self.assertIn(
            {"role": "user", "content": "Quels programmes offre l'IIT ?"},
            second_history,
        )
        self.assertIn(
            {"role": "assistant", "content": "First response."},
            second_history,
        )

        with patch(
            "app.main.answer_with_agent_tools",
            new_callable=AsyncMock,
            side_effect=httpx.ConnectError("chat provider unavailable"),
        ):
            unavailable = self.client.post(
                url,
                headers=headers,
                json={"content": "Merci pour votre réponse."},
            )
        self.assertEqual(unavailable.status_code, 502, unavailable.text)
        history = self.client.get(
            f"/api/guest/sessions/{guest['id']}", headers=headers
        )
        self.assertEqual(history.status_code, 200, history.text)
        self.assertEqual(len(history.json()["messages"]), 5)

    def test_authenticated_message_limit_resets_after_one_minute(self):
        email = f"limited-{uuid.uuid4().hex}@example.com"
        registered = self.client.post(
            "/api/auth/register",
            json={
                "name": "Limited Candidate",
                "email": email,
                "password": "OrientationTest2026!",
            },
        )
        self.assertEqual(registered.status_code, 201, registered.text)
        headers = {"Authorization": f"Bearer {registered.json()['access_token']}"}
        conversation = self.client.post(
            "/api/conversations", headers=headers, json={"language": "en"}
        )
        self.assertEqual(conversation.status_code, 201, conversation.text)
        message_url = f"/api/conversations/{conversation.json()['id']}/messages"

        with SessionLocal() as db:
            user = db.scalar(select(User).where(User.email == email))
            self.assertIsNotNone(user)
            user.window_started_at = utc_now()
            user.window_count = 20
            db.commit()

        limited = self.client.post(message_url, headers=headers, json={"content": "Help"})
        self.assertEqual(limited.status_code, 429, limited.text)

        with SessionLocal() as db:
            user = db.scalar(select(User).where(User.email == email))
            user.window_started_at = utc_now() - timedelta(seconds=61)
            user.window_count = 20
            db.commit()

        with (
            patch("app.main.search_chunk_hits", new_callable=AsyncMock, return_value=[]),
            patch(
                "app.main.answer_with_agent_tools",
                new_callable=AsyncMock,
                return_value=("A grounded response.", []),
            ),
        ):
            allowed = self.client.post(
                message_url, headers=headers, json={"content": "Help"}
            )
        self.assertEqual(allowed.status_code, 201, allowed.text)
        with SessionLocal() as db:
            user = db.scalar(select(User).where(User.email == email))
            self.assertEqual(user.window_count, 1)

    def test_guest_message_limit_resets_after_one_minute(self):
        guest_data = self.client.post("/api/guest/sessions").json()
        guest_id = guest_data["id"]
        headers = {"X-Guest-Token": guest_data["token"]}
        message_url = f"/api/guest/sessions/{guest_id}/messages"
        with SessionLocal() as db:
            guest = db.get(GuestSession, guest_id)
            guest.window_started_at = utc_now()
            guest.window_count = 20
            db.commit()

        limited = self.client.post(
            message_url, headers=headers, json={"content": "Help"}
        )
        self.assertEqual(limited.status_code, 429, limited.text)

        with SessionLocal() as db:
            guest = db.get(GuestSession, guest_id)
            guest.window_started_at = utc_now() - timedelta(seconds=61)
            guest.window_count = 20
            db.commit()

        with (
            patch("app.main.search_chunk_hits", new_callable=AsyncMock, return_value=[]),
            patch(
                "app.main.answer_with_agent_tools",
                new_callable=AsyncMock,
                return_value=("A grounded response.", []),
            ),
        ):
            allowed = self.client.post(
                message_url, headers=headers, json={"content": "Help"}
            )
        self.assertEqual(allowed.status_code, 201, allowed.text)
        with SessionLocal() as db:
            guest = db.get(GuestSession, guest_id)
            self.assertEqual(guest.window_count, 1)

    def test_appointment_proposals_reject_overlaps_and_allow_adjacent_times(self):
        candidate_id, candidate_headers = self.candidate_account()
        starts_at = (utc_now() + timedelta(days=2)).replace(
            hour=8, minute=0, second=0, microsecond=0
        )

        proposed = self.propose_appointment(candidate_id, starts_at)
        self.assertEqual(proposed.status_code, 201, proposed.text)
        appointment_id = proposed.json()["appointment"]["id"]

        overlapping = self.propose_appointment(
            candidate_id, starts_at + timedelta(minutes=15)
        )
        self.assertEqual(overlapping.status_code, 409, overlapping.text)

        confirmed = self.client.patch(
            f"/api/appointments/{appointment_id}",
            headers=candidate_headers,
            params={"action": "confirm"},
        )
        self.assertEqual(confirmed.status_code, 200, confirmed.text)
        confirmed_overlap = self.propose_appointment(
            candidate_id, starts_at + timedelta(minutes=15)
        )
        self.assertEqual(confirmed_overlap.status_code, 409, confirmed_overlap.text)

        adjacent = self.propose_appointment(
            candidate_id, starts_at + timedelta(minutes=30)
        )
        self.assertEqual(adjacent.status_code, 201, adjacent.text)

    def test_declined_appointment_releases_its_time(self):
        candidate_id, candidate_headers = self.candidate_account()
        starts_at = (utc_now() + timedelta(days=2)).replace(
            hour=12, minute=0, second=0, microsecond=0
        )
        proposed = self.propose_appointment(candidate_id, starts_at)
        self.assertEqual(proposed.status_code, 201, proposed.text)

        declined = self.client.patch(
            f"/api/appointments/{proposed.json()['appointment']['id']}",
            headers=candidate_headers,
            params={"action": "decline"},
        )
        self.assertEqual(declined.status_code, 200, declined.text)
        replacement = self.propose_appointment(candidate_id, starts_at)
        self.assertEqual(replacement.status_code, 201, replacement.text)

    def test_candidate_cannot_confirm_an_appointment_after_its_time_passes(self):
        candidate_id, candidate_headers = self.candidate_account()
        proposed = self.propose_appointment(
            candidate_id, utc_now() + timedelta(days=2)
        )
        self.assertEqual(proposed.status_code, 201, proposed.text)
        appointment_id = proposed.json()["appointment"]["id"]
        with SessionLocal() as db:
            appointment = db.get(Appointment, appointment_id)
            appointment.starts_at = utc_now() - timedelta(minutes=1)
            db.commit()

        confirmed = self.client.patch(
            f"/api/appointments/{appointment_id}",
            headers=candidate_headers,
            params={"action": "confirm"},
        )
        self.assertEqual(confirmed.status_code, 409, confirmed.text)

    def test_concurrent_overlapping_appointment_proposals_reserve_once(self):
        candidate_id, _ = self.candidate_account()
        starts_at = (utc_now() + timedelta(days=2)).replace(
            hour=16, minute=0, second=0, microsecond=0
        )

        with ThreadPoolExecutor(max_workers=2) as executor:
            responses = list(
                executor.map(
                    lambda _: self.propose_appointment(candidate_id, starts_at),
                    range(2),
                )
            )
        self.assertEqual(
            sorted(response.status_code for response in responses),
            [201, 409],
            [response.text for response in responses],
        )

    def test_candidate_books_only_published_slots_and_slot_booking_is_idempotent(self):
        candidate_id, candidate_headers = self.candidate_account()
        other_candidate_id, other_candidate_headers = self.candidate_account()
        starts_at = (utc_now() + timedelta(days=3)).replace(
            hour=9, minute=0, second=0, microsecond=0
        )
        published = self.publish_appointment_slot(starts_at, duration_minutes=45)
        self.assertEqual(published.status_code, 201, published.text)
        slot = published.json()
        self.assertEqual(slot["status"], "published")

        visible_slots = self.client.get(
            "/api/appointment-slots", headers=candidate_headers
        )
        self.assertEqual(visible_slots.status_code, 200, visible_slots.text)
        self.assertIn(slot["id"], [item["id"] for item in visible_slots.json()])

        booked = self.client.post(
            f"/api/appointment-slots/{slot['id']}/book",
            headers=candidate_headers,
        )
        self.assertEqual(booked.status_code, 201, booked.text)
        self.assertEqual(booked.json()["appointment"]["user_id"], candidate_id)
        self.assertEqual(booked.json()["appointment"]["status"], "confirmed")
        self.assertEqual(booked.json()["slot"]["status"], "booked")

        repeated = self.client.post(
            f"/api/appointment-slots/{slot['id']}/book",
            headers=candidate_headers,
        )
        self.assertEqual(repeated.status_code, 201, repeated.text)
        self.assertEqual(
            repeated.json()["appointment"]["id"], booked.json()["appointment"]["id"]
        )
        competing = self.client.post(
            f"/api/appointment-slots/{slot['id']}/book",
            headers=other_candidate_headers,
        )
        self.assertEqual(competing.status_code, 409, competing.text)
        self.assertEqual(
            self.propose_appointment(other_candidate_id, starts_at).status_code, 409
        )

        remaining = self.client.get(
            "/api/appointment-slots", headers=candidate_headers
        )
        self.assertNotIn(slot["id"], [item["id"] for item in remaining.json()])

    def test_published_slots_reserve_times_and_can_be_withdrawn(self):
        candidate_id, candidate_headers = self.candidate_account()
        starts_at = (utc_now() + timedelta(days=3)).replace(
            hour=13, minute=0, second=0, microsecond=0
        )
        proposed = self.propose_appointment(candidate_id, starts_at)
        self.assertEqual(proposed.status_code, 201, proposed.text)
        overlapping_slot = self.publish_appointment_slot(
            starts_at + timedelta(minutes=15)
        )
        self.assertEqual(overlapping_slot.status_code, 409, overlapping_slot.text)

        open_slot = self.publish_appointment_slot(starts_at + timedelta(hours=2))
        self.assertEqual(open_slot.status_code, 201, open_slot.text)
        withdrawn = self.client.delete(
            f"/api/appointment-slots/{open_slot.json()['id']}",
            headers={"Authorization": f"Bearer {self.admin_token}"},
        )
        self.assertEqual(withdrawn.status_code, 200, withdrawn.text)
        replacement = self.publish_appointment_slot(starts_at + timedelta(hours=2))
        self.assertEqual(replacement.status_code, 201, replacement.text)

        candidate_response = self.client.post(
            "/api/appointment-slots",
            headers=candidate_headers,
            json={"starts_at": starts_at.isoformat()},
        )
        self.assertEqual(candidate_response.status_code, 403, candidate_response.text)

    def test_concurrent_candidates_can_book_a_slot_only_once(self):
        _, candidate_headers = self.candidate_account()
        _, competing_headers = self.candidate_account()
        starts_at = (utc_now() + timedelta(days=3)).replace(
            hour=17, minute=0, second=0, microsecond=0
        )
        slot = self.publish_appointment_slot(starts_at)
        self.assertEqual(slot.status_code, 201, slot.text)
        url = f"/api/appointment-slots/{slot.json()['id']}/book"
        with ThreadPoolExecutor(max_workers=2) as executor:
            responses = list(
                executor.map(
                    lambda headers: self.client.post(url, headers=headers),
                    [candidate_headers, competing_headers],
                )
            )
        self.assertEqual(
            sorted(response.status_code for response in responses),
            [201, 409],
            [response.text for response in responses],
        )

    def test_agent_program_search_matches_english_engineering_queries(self):
        policy = AgentPolicySettings(
            enabled_tools=frozenset({"search_programs"}),
            allowed_institutions=frozenset({"IIT"}),
        )
        with SessionLocal() as db:
            result = asyncio.run(
                _execute_tool(
                    db,
                    "search_programs",
                    {
                        "query": "Which engineering programmes are listed?",
                        "institution": "IIT",
                        "level": "engineering",
                    },
                    policy,
                )
            )

        titles = {program["title"] for program in result["programmes"]}
        self.assertIn("Génie Informatique (cycle ingénieur)", titles)
        self.assertTrue(result["programmes"])
        self.assertTrue(
            all(program["institution"] == "IIT" for program in result["programmes"])
        )
        self.assertTrue(
            all(
                program["level"] == "Cycle ingénieur"
                for program in result["programmes"]
            )
        )

    def test_agent_tools_scope_to_a_single_named_institution(self):
        policy = AgentPolicySettings(
            enabled_tools=frozenset({"search_official_sources", "search_programs"}),
            allowed_institutions=frozenset({"IIT", "ISB"}),
        )

        scoped = _policy_for_question(
            "Is there a published application deadline at IIT?",
            policy,
        )
        tools = _tools_for_policy(scoped)

        self.assertEqual(scoped.allowed_institutions, frozenset({"IIT"}))
        self.assertEqual(
            tools[0]["function"]["parameters"]["properties"]["institution"]["enum"],
            ["IIT"],
        )
        self.assertEqual(
            _policy_for_question("Compare IIT and ISB admissions.", policy),
            policy,
        )
        self.assertEqual(
            _policy_for_question(
                "What is the deadline?",
                policy,
                [{"role": "user", "content": "Which programmes are offered at IIT?"}],
            ).allowed_institutions,
            frozenset({"IIT"}),
        )

    def test_follow_up_retrieval_carries_forward_named_institution(self):
        history = [
            {
                "role": "user",
                "content": "Which engineering programmes are listed at IIT?",
            }
        ]

        query = retrieval_query(
            "Is there a published application deadline for the computer engineering programme?",
            "",
            history,
        )

        self.assertIn("IIT", query)
        self.assertIn(history[0]["content"], query)
        self.assertEqual(
            retrieval_query("How do I reset my password?", "", history),
            "How do I reset my password?",
        )

    def test_detect_language_identifies_french_admissions_question(self):
        self.assertEqual(
            detect_language(
                "Quels documents dois-je préparer pour une candidature à l'IIT ?",
                "en",
            ),
            "fr",
        )

    def test_agent_program_listing_uses_published_catalogue_before_generation(self):
        policy = AgentPolicySettings(
            enabled_tools=frozenset({"search_programs"}),
            allowed_institutions=frozenset({"IIT"}),
        )
        response = {
            "choices": [
                {"message": {"role": "assistant", "content": "IIT offers engineering programmes."}}
            ]
        }
        with (
            patch("app.agent._provider_configured", return_value=True),
            patch.dict(
                os.environ,
                {
                    "CHAT_MODEL": "test-program-list-model",
                    "OPENAI_BASE_URL": "https://provider.example.test/v1",
                    "OPENAI_API_KEY": "test-key",
                },
            ),
            patch(
                "app.agent._request_model",
                new_callable=AsyncMock,
                return_value=response,
            ) as request_model,
            SessionLocal() as db,
        ):
            answer, citations = asyncio.run(
                answer_with_agent_tools(
                    db,
                    "Which engineering programmes are listed at IIT?",
                    [],
                    "en",
                    policy=policy,
                )
            )

        self.assertEqual(answer, "IIT offers engineering programmes.")
        self.assertTrue(
            any("Génie Informatique" in citation["title"] for citation in citations)
        )
        self.assertIsNone(request_model.await_args.args[5])
        model_context = request_model.await_args.args[1][-1]["content"]
        self.assertIn("Currently published catalogue records", model_context)
        self.assertIn("Génie Informatique (cycle ingénieur)", model_context)

    def test_agent_tool_calls_are_allowlisted_and_return_published_program_sources(self):
        suffix = uuid.uuid4().hex[:12]
        program = Program(
            code=f"AGENT-{suffix}",
            institution="IIT",
            title=f"Agent search {suffix}",
            level="Licence",
            summary="Published tool-search test programme.",
            status="published",
            is_active=True,
            valid_until=utc_now() + timedelta(days=1),
            source_url="https://iit.example.test/programmes/agent",
            is_sample=False,
        )
        program.tuition_records.extend(
            [
                TuitionRecord(
                    fee_type="tuition",
                    amount="100.00",
                    currency_code="TND",
                    academic_year="2026-2027",
                    candidate_category="Tunisian",
                    status="published",
                    source_url="https://iit.example.test/fees",
                ),
                TuitionRecord(
                    fee_type="tuition",
                    amount="999.00",
                    currency_code="TND",
                    status="draft",
                ),
            ]
        )
        hidden_programs = [
            Program(
                code=f"AGENT-{suffix}-D",
                institution="IIT",
                title=f"Agent search {suffix} draft",
                level="Licence",
                summary="Draft record must not appear.",
                status="draft",
                is_active=True,
            ),
            Program(
                code=f"AGENT-{suffix}-E",
                institution="IIT",
                title=f"Agent search {suffix} expired",
                level="Licence",
                summary="Expired record must not appear.",
                status="published",
                is_active=True,
                valid_until=utc_now() - timedelta(days=1),
            ),
            Program(
                code=f"AGENT-{suffix}-I",
                institution="IIT",
                title=f"Agent search {suffix} inactive",
                level="Licence",
                summary="Inactive record must not appear.",
                status="published",
                is_active=False,
            ),
        ]
        with SessionLocal() as db:
            db.add_all([program, *hidden_programs])
            db.commit()
            try:
                arguments = json.dumps({"query": suffix})
                first = {
                    "choices": [
                        {
                            "message": {
                                "role": "assistant",
                                "tool_calls": [
                                    {
                                        "id": "call-search",
                                        "function": {
                                            "name": "search_programs",
                                            "arguments": arguments,
                                        },
                                    }
                                ],
                            }
                        }
                    ]
                }
                final = {
                    "choices": [
                        {"message": {"role": "assistant", "content": "Here is the programme [1]."}}
                    ]
                }
                with (
                    patch("app.agent._provider_configured", return_value=True),
                    patch.dict(os.environ, {"CHAT_MODEL": "test-tool-model"}),
                    patch(
                        "app.agent._request_model",
                        new_callable=AsyncMock,
                        side_effect=[first, final],
                    ) as request_model,
                ):
                    answer, citations = asyncio.run(
                        answer_with_agent_tools(
                            db, "Tell me about this programme.", [], "en"
                        )
                    )

                self.assertEqual(answer, "Here is the programme [1].")
                self.assertEqual(request_model.await_count, 2)
                self.assertEqual(
                    [citation["source_url"] for citation in citations],
                    ["https://iit.example.test/programmes/agent", "https://iit.example.test/fees"],
                )
                self.assertEqual(
                    [citation["citation_number"] for citation in citations],
                    [1, 2],
                )
                with self.assertRaises(ValueError):
                    asyncio.run(_execute_tool(db, "delete_program", "{}"))
                with self.assertRaises(ValueError):
                    asyncio.run(
                        _execute_tool(
                            db,
                            "search_programs",
                            {"query": suffix, "status": "draft"},
                        )
                    )
                tool_messages = request_model.await_args_list[1].args[1]
                tool_result = json.loads(tool_messages[-1]["content"])
                self.assertEqual(
                    [item["code"] for item in tool_result["programmes"]],
                    [program.code],
                )
                self.assertEqual(len(tool_result["programmes"][0]["published_tuition_records"]), 1)
                self.assertEqual(
                    [source["citation_number"] for source in tool_result["sources"]],
                    [1, 2],
                )
                policy = AgentPolicySettings(
                    enabled_tools=frozenset({"search_programs"}),
                    allowed_institutions=frozenset({"IIT"}),
                )
                tool_specs = _tools_for_policy(policy)
                self.assertEqual(
                    [tool["function"]["name"] for tool in tool_specs],
                    ["search_programs"],
                )
                self.assertEqual(
                    tool_specs[0]["function"]["parameters"]["properties"]["institution"][
                        "enum"
                    ],
                    ["IIT"],
                )
                limited_result = asyncio.run(
                    _execute_tool(
                        db,
                        "search_programs",
                        {"query": suffix},
                        policy,
                    )
                )
                self.assertEqual(
                    [item["code"] for item in limited_result["programmes"]],
                    [program.code],
                )
                with self.assertRaises(ValueError):
                    asyncio.run(
                        _execute_tool(
                            db,
                            "search_programs",
                            {"institution": "ISB"},
                            policy,
                        )
                    )
                with self.assertRaises(ValueError):
                    asyncio.run(
                        _execute_tool(
                            db,
                            "search_official_sources",
                            {"query": "IIT admission"},
                            policy,
                        )
                    )
                with patch(
                    "app.agent.search_chunk_hits",
                    new_callable=AsyncMock,
                    return_value=[],
                ) as source_search:
                    asyncio.run(
                        _execute_tool(
                            db,
                            "search_official_sources",
                            {"query": "IIT admission"},
                            AgentPolicySettings(
                                enabled_tools=frozenset({"search_official_sources"}),
                                allowed_institutions=frozenset({"IIT"}),
                            ),
                        )
                    )
                self.assertEqual(
                    source_search.await_args.kwargs["institutions"],
                    {"IIT"},
                )
            finally:
                db.delete(program)
                for hidden_program in hidden_programs:
                    db.delete(hidden_program)
                db.commit()

    def test_preregistration_recap_extracts_bounded_json_from_candidate_messages(self):
        response = {
            "choices": [
                {
                    "message": {
                        "role": "assistant",
                        "content": json.dumps(
                            {"notes": "I am interested in studying computing."}
                        ),
                    }
                }
            ]
        }
        candidate_messages = [f"Candidate detail {index}" for index in range(10)]
        with (
            patch("app.agent._provider_configured", return_value=True),
            patch.dict(os.environ, {"CHAT_MODEL": "test-recap-model"}),
            patch(
                "app.agent._request_model",
                new_callable=AsyncMock,
                return_value=response,
            ) as request_model,
        ):
            recap = asyncio.run(
                create_preregistration_recap(
                    candidate_messages,
                    "Software Engineering",
                    "en",
                )
            )

        self.assertEqual(
            recap,
            {
                "summary": "Review this private draft before saving. It will not be sent to advisers.",
                "notes": "I am interested in studying computing.",
            },
        )
        request = request_model.await_args
        self.assertEqual(request.kwargs["response_format"], {"type": "json_object"})
        recap_input = json.loads(request.args[1][1]["content"])
        self.assertEqual(recap_input["candidate_messages"], candidate_messages[-8:])
        self.assertEqual(recap_input["programme_title"], "Software Engineering")

    def test_ollama_chat_requests_disable_streaming(self):
        response_body = {
            "message": {"role": "assistant", "content": '{"notes":"Test recap."}'}
        }
        client = AsyncMock()
        client.post.return_value = httpx.Response(
            200,
            json=response_body,
            request=httpx.Request("POST", "http://127.0.0.1:11434/api/chat"),
        )

        result = asyncio.run(
            _request_model(
                client,
                [{"role": "user", "content": "Prepare a recap."}],
                "qwen2.5:3b",
                "http://127.0.0.1:11434/v1",
                True,
                None,
                response_format={"type": "json_object"},
            )
        )

        self.assertEqual(result, response_body)
        request = client.post.await_args
        self.assertEqual(request.args[0], "http://127.0.0.1:11434/api/chat")
        self.assertFalse(request.kwargs["json"]["stream"])

    def test_preregistration_recap_ignores_trailing_model_output_after_valid_json(self):
        response = {
            "choices": [
                {
                    "message": {
                        "role": "assistant",
                        "content": (
                            json.dumps({"notes": "I want to study software engineering."})
                            + "\n"
                            + json.dumps({"notes": "Trailing duplicate."})
                        ),
                    }
                }
            ]
        }
        with (
            patch("app.agent._provider_configured", return_value=True),
            patch.dict(os.environ, {"CHAT_MODEL": "test-recap-model"}),
            patch(
                "app.agent._request_model",
                new_callable=AsyncMock,
                return_value=response,
            ),
            self.assertLogs("app.agent", level="WARNING") as captured_logs,
        ):
            recap = asyncio.run(
                create_preregistration_recap(
                    ["I want to study software engineering."],
                    "Software Engineering",
                    "en",
                )
            )

        self.assertEqual(recap["notes"], "I want to study software engineering.")
        self.assertIn("extra text", captured_logs.output[0])

    def test_candidate_can_preview_private_preregistration_recap_without_writing(self):
        _, candidate_headers = self.candidate_account()
        program = next(
            item
            for item in self.client.get(
                "/api/programs", headers=candidate_headers
            ).json()
            if item["institution"] == "IIT"
        )
        conversation = self.client.post(
            "/api/conversations",
            headers=candidate_headers,
            json={"language": "en"},
        )
        self.assertEqual(conversation.status_code, 201, conversation.text)
        conversation_id = conversation.json()["id"]
        with patch(
            "app.main.answer_with_agent_tools",
            new_callable=AsyncMock,
            return_value=("Tell me about your study goals.", []),
        ):
            sent = self.client.post(
                f"/api/conversations/{conversation_id}/messages",
                headers=candidate_headers,
                json={"content": "I enjoy computing and want to study software."},
            )
        self.assertEqual(sent.status_code, 201, sent.text)

        with patch(
            "app.main.create_preregistration_recap",
            new_callable=AsyncMock,
            return_value={
                "summary": "Review this private pre-registration draft.",
                "notes": "I enjoy computing and want to study software.",
            },
        ) as create_recap:
            response = self.client.post(
                f"/api/conversations/{conversation_id}/preregistration-recap",
                headers=candidate_headers,
                json={"program_id": program["id"]},
            )
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["program_id"], program["id"])
        self.assertEqual(
            create_recap.await_args.args[0],
            ["I enjoy computing and want to study software."],
        )
        self.assertEqual(
            self.client.get(
                "/api/preregistrations", headers=candidate_headers
            ).json(),
            [],
        )

        other_candidate_headers = {"Authorization": f"Bearer {self.candidate()}"}
        hidden = self.client.post(
            f"/api/conversations/{conversation_id}/preregistration-recap",
            headers=other_candidate_headers,
            json={"program_id": program["id"]},
        )
        self.assertEqual(hidden.status_code, 404, hidden.text)

        admin_headers = {"Authorization": f"Bearer {self.admin_token}"}
        forbidden = self.client.post(
            f"/api/conversations/{conversation_id}/preregistration-recap",
            headers=admin_headers,
            json={"program_id": program["id"]},
        )
        self.assertEqual(forbidden.status_code, 403, forbidden.text)

    def test_agent_policy_admin_api_has_safe_defaults_and_persists_updates(self):
        admin_headers = {"Authorization": f"Bearer {self.admin_token}"}
        candidate_headers = {"Authorization": f"Bearer {self.candidate()}"}
        default_policy = {
            "enabled_tools": ["search_official_sources", "search_programs"],
            "allowed_institutions": ["IIT", "ISB"],
        }
        with SessionLocal() as db:
            existing_policy = db.get(AgentPolicy, 1)
            if existing_policy is not None:
                db.delete(existing_policy)
                db.commit()
        defaults = self.client.get("/api/admin/agent-policy", headers=admin_headers)
        self.assertEqual(defaults.status_code, 200, defaults.text)
        self.assertEqual(defaults.json()["enabled_tools"], default_policy["enabled_tools"])
        self.assertEqual(
            defaults.json()["allowed_institutions"],
            default_policy["allowed_institutions"],
        )
        self.assertIsNone(defaults.json()["updated_at"])

        reset = self.client.put(
            "/api/admin/agent-policy",
            headers=admin_headers,
            json=default_policy,
        )
        self.assertEqual(reset.status_code, 200, reset.text)
        current = self.client.get("/api/admin/agent-policy", headers=admin_headers)
        self.assertEqual(current.status_code, 200, current.text)
        self.assertEqual(
            current.json()["enabled_tools"],
            default_policy["enabled_tools"],
        )
        self.assertEqual(
            current.json()["allowed_institutions"],
            default_policy["allowed_institutions"],
        )
        self.assertIsNotNone(current.json()["updated_by_user_id"])

        forbidden = self.client.get(
            "/api/admin/agent-policy", headers=candidate_headers
        )
        self.assertEqual(forbidden.status_code, 403, forbidden.text)

        update = self.client.put(
            "/api/admin/agent-policy",
            headers=admin_headers,
            json={
                "enabled_tools": ["search_programs"],
                "allowed_institutions": ["IIT"],
            },
        )
        self.assertEqual(update.status_code, 200, update.text)
        self.assertEqual(update.json()["enabled_tools"], ["search_programs"])
        self.assertEqual(update.json()["allowed_institutions"], ["IIT"])
        persisted = self.client.get("/api/admin/agent-policy", headers=admin_headers)
        self.assertEqual(persisted.json()["allowed_institutions"], ["IIT"])

        invalid = self.client.put(
            "/api/admin/agent-policy",
            headers=admin_headers,
            json={
                "enabled_tools": ["delete_program"],
                "allowed_institutions": ["IIT"],
            },
        )
        self.assertEqual(invalid.status_code, 422, invalid.text)
        invalid_institution = self.client.put(
            "/api/admin/agent-policy",
            headers=admin_headers,
            json={
                "enabled_tools": ["search_programs"],
                "allowed_institutions": ["OTHER"],
            },
        )
        self.assertEqual(invalid_institution.status_code, 422, invalid_institution.text)
        duplicate = self.client.put(
            "/api/admin/agent-policy",
            headers=admin_headers,
            json={
                "enabled_tools": ["search_programs", "search_programs"],
                "allowed_institutions": ["IIT"],
            },
        )
        self.assertEqual(duplicate.status_code, 422, duplicate.text)

        restored = self.client.put(
            "/api/admin/agent-policy",
            headers=admin_headers,
            json=default_policy,
        )
        self.assertEqual(restored.status_code, 200, restored.text)
        audit = self.client.get(
            "/api/admin/agent-policy/audit?limit=3", headers=admin_headers
        )
        self.assertEqual(audit.status_code, 200, audit.text)
        self.assertEqual(len(audit.json()), 3)
        self.assertEqual(
            audit.json()[0]["previous_enabled_tools"], ["search_programs"]
        )
        self.assertEqual(
            audit.json()[0]["enabled_tools"],
            ["search_official_sources", "search_programs"],
        )
        self.assertEqual(
            audit.json()[0]["previous_allowed_institutions"], ["IIT"]
        )
        self.assertEqual(
            audit.json()[0]["allowed_institutions"], ["IIT", "ISB"]
        )
        self.assertEqual(
            audit.json()[1]["previous_allowed_institutions"], ["IIT", "ISB"]
        )
        self.assertEqual(audit.json()[1]["allowed_institutions"], ["IIT"])
        self.assertEqual(
            audit.json()[1]["previous_enabled_tools"],
            ["search_official_sources", "search_programs"],
        )
        self.assertEqual(audit.json()[1]["enabled_tools"], ["search_programs"])
        self.assertEqual(
            audit.json()[2]["previous_enabled_tools"],
            ["search_official_sources", "search_programs"],
        )
        self.assertEqual(
            audit.json()[2]["enabled_tools"],
            ["search_official_sources", "search_programs"],
        )
        self.assertEqual(
            audit.json()[0]["changed_by_user_id"],
            restored.json()["updated_by_user_id"],
        )
        candidate_audit = self.client.get(
            "/api/admin/agent-policy/audit", headers=candidate_headers
        )
        self.assertEqual(candidate_audit.status_code, 403, candidate_audit.text)
        oversized_audit = self.client.get(
            "/api/admin/agent-policy/audit?limit=101", headers=admin_headers
        )
        self.assertEqual(oversized_audit.status_code, 422, oversized_audit.text)

    def test_empty_agent_source_allowlist_fails_closed(self):
        admin_headers = {"Authorization": f"Bearer {self.admin_token}"}
        default_policy = {
            "enabled_tools": ["search_official_sources", "search_programs"],
            "allowed_institutions": ["IIT", "ISB"],
        }
        configured = self.client.put(
            "/api/admin/agent-policy",
            headers=admin_headers,
            json={
                "enabled_tools": ["search_programs", "search_official_sources"],
                "allowed_institutions": [],
            },
        )
        self.assertEqual(configured.status_code, 200, configured.text)
        guest = self.client.post("/api/guest/sessions")
        self.assertEqual(guest.status_code, 201, guest.text)
        with patch(
            "app.main.search_chunk_hits",
            new_callable=AsyncMock,
            return_value=[],
        ) as source_search:
            response = self.client.post(
                f"/api/guest/sessions/{guest.json()['id']}/messages",
                headers={"X-Guest-Token": guest.json()["token"]},
                json={"content": "Tell me about study options."},
            )
        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(source_search.await_args.kwargs["institutions"], set())
        self.assertEqual(response.json()["assistant_message"]["citations"], [])
        self.assertIn("couldn’t find an official source", response.json()["assistant_message"]["content"])
        restored = self.client.put(
            "/api/admin/agent-policy",
            headers=admin_headers,
            json=default_policy,
        )
        self.assertEqual(restored.status_code, 200, restored.text)

    def test_guest_retrieval_uses_configured_agent_source_allowlist(self):
        admin_headers = {"Authorization": f"Bearer {self.admin_token}"}
        default_policy = {
            "enabled_tools": ["search_official_sources", "search_programs"],
            "allowed_institutions": ["IIT", "ISB"],
        }
        configured = self.client.put(
            "/api/admin/agent-policy",
            headers=admin_headers,
            json={
                "enabled_tools": ["search_programs"],
                "allowed_institutions": ["IIT"],
            },
        )
        self.assertEqual(configured.status_code, 200, configured.text)
        guest = self.client.post("/api/guest/sessions")
        self.assertEqual(guest.status_code, 201, guest.text)
        with (
            patch(
                "app.main.search_chunk_hits",
                new_callable=AsyncMock,
                return_value=[],
            ) as source_search,
            patch(
                "app.main.answer_with_agent_tools",
                new_callable=AsyncMock,
                return_value=("A grounded response.", []),
            ) as agent_answer,
        ):
            response = self.client.post(
                f"/api/guest/sessions/{guest.json()['id']}/messages",
                headers={"X-Guest-Token": guest.json()["token"]},
                json={"content": "Tell me about study options."},
            )
        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(source_search.await_args.kwargs["institutions"], {"IIT"})
        self.assertEqual(
            agent_answer.await_args.kwargs["policy"].allowed_institutions,
            frozenset({"IIT"}),
        )
        restored = self.client.put(
            "/api/admin/agent-policy",
            headers=admin_headers,
            json=default_policy,
        )
        self.assertEqual(restored.status_code, 200, restored.text)

    def test_agent_sources_exclude_expired_documents(self):
        marker = f"expiredsource{uuid.uuid4().hex}"
        document = KnowledgeDocument(
            title="Expired source test",
            institution="IIT",
            content=f"This source contains {marker} and should not be retrieved.",
            source_url="https://iit.example.test/expired",
            is_sample=False,
            status="published",
            valid_until=utc_now() - timedelta(days=1),
            embedding=local_embedding(marker),
        )
        with SessionLocal() as db:
            db.add(document)
            db.flush()
            try:
                asyncio.run(ensure_document_chunks(db, document))
                db.commit()
                hits = asyncio.run(search_chunk_hits(db, marker))
                self.assertNotIn(document.id, [hit.document.id for hit in hits])
            finally:
                db.delete(document)
                db.commit()

    def test_empty_institution_filter_returns_no_source_hits(self):
        marker = f"policyfilter{uuid.uuid4().hex}"
        document = KnowledgeDocument(
            title="Institution policy filter test",
            institution="IIT",
            content=f"This source contains {marker}.",
            source_url="https://iit.example.test/policy-filter",
            is_sample=False,
            status="published",
            embedding=local_embedding(marker),
        )
        with SessionLocal() as db:
            db.add(document)
            db.flush()
            try:
                chunk_count = asyncio.run(ensure_document_chunks(db, document))
                self.assertGreater(chunk_count, 0)
                db.commit()
                allowed_hits = asyncio.run(
                    search_chunk_hits(db, marker, institutions={"IIT"})
                )
                self.assertIn(document.id, [hit.document.id for hit in allowed_hits])
                blocked_hits = asyncio.run(
                    search_chunk_hits(db, marker, institutions=set())
                )
                self.assertEqual(blocked_hits, [])
            finally:
                db.delete(document)
                db.commit()

    def test_explicit_institution_query_excludes_other_institution_sources(self):
        marker = f"institutionfilter{uuid.uuid4().hex}"
        content = (
            f"The published application deadline for {marker} is September 1."
        )
        iit_document = KnowledgeDocument(
            title="IIT deadline source",
            institution="IIT",
            content=content,
            is_sample=False,
            status="published",
            embedding=local_embedding(content),
        )
        isb_document = KnowledgeDocument(
            title="ISB deadline source",
            institution="ISB",
            content=content,
            is_sample=False,
            status="published",
            embedding=local_embedding(content),
        )
        with SessionLocal() as db:
            db.add_all([iit_document, isb_document])
            db.flush()
            try:
                asyncio.run(ensure_document_chunks(db, iit_document))
                asyncio.run(ensure_document_chunks(db, isb_document))
                db.commit()
                hits = asyncio.run(
                    search_chunk_hits(
                        db,
                        f"Which published application deadline is listed for {marker} at IIT?",
                        institutions={"IIT", "ISB"},
                    )
                )

                hit_ids = {hit.document.id for hit in hits}
                self.assertIn(iit_document.id, hit_ids)
                self.assertNotIn(isb_document.id, hit_ids)
            finally:
                db.delete(iit_document)
                db.delete(isb_document)
                db.commit()

    def test_semantic_retrieval_rejects_weak_vector_only_matches(self):
        query_vector = [1.0] + [0.0] * (EMBEDDING_DIMENSIONS - 1)
        weak_vector = [0.4, 0.916515138991168] + [0.0] * (
            EMBEDDING_DIMENSIONS - 2
        )
        strong_vector = [0.6, 0.8] + [0.0] * (EMBEDDING_DIMENSIONS - 2)
        weak_document = KnowledgeDocument(
            title="Weak semantic match",
            institution="TEST",
            content="Informations administratives pour les étudiants.",
            is_sample=False,
            status="published",
            embedding=[0.0] * EMBEDDING_DIMENSIONS,
        )
        strong_document = KnowledgeDocument(
            title="Strong semantic match",
            institution="TEST",
            content="Conditions académiques pour les étudiants.",
            is_sample=False,
            status="published",
            embedding=[0.0] * EMBEDDING_DIMENSIONS,
        )
        with SessionLocal() as db:
            db.add_all([weak_document, strong_document])
            db.flush()
            db.add_all(
                [
                    DocumentChunk(
                        document_id=weak_document.id,
                        ordinal=0,
                        content=weak_document.content,
                        institution="TEST",
                        embedding=weak_vector,
                    ),
                    DocumentChunk(
                        document_id=strong_document.id,
                        ordinal=0,
                        content=strong_document.content,
                        institution="TEST",
                        embedding=strong_vector,
                    ),
                ]
            )
            db.commit()
            try:
                with (
                    patch("app.rag._provider_configured", return_value=True),
                    patch(
                        "app.rag.embed",
                        new_callable=AsyncMock,
                        return_value=query_vector,
                    ),
                ):
                    hits = asyncio.run(
                        search_chunk_hits(
                            db,
                            "How can I renew a fishing permit?",
                            institutions={"TEST"},
                        )
                    )

                self.assertEqual(
                    [hit.document.id for hit in hits],
                    [strong_document.id],
                )
            finally:
                db.delete(weak_document)
                db.delete(strong_document)
                db.commit()

    def test_guided_orientation_uses_profile_signals_and_current_published_catalogue(self):
        candidate_headers = {"Authorization": f"Bearer {self.candidate()}"}
        incomplete = self.client.post(
            "/api/recommendations", headers=candidate_headers
        )
        self.assertEqual(incomplete.status_code, 200, incomplete.text)
        self.assertFalse(incomplete.json()["ready_for_recommendations"])
        self.assertEqual(
            set(incomplete.json()["missing_fields"]),
            {"diploma", "current_level", "interests", "goals"},
        )
        self.assertEqual(incomplete.json()["recommendations"], [])

        updated_profile = self.client.put(
            "/api/profile",
            headers=candidate_headers,
            json={
                "diploma": "Baccalauréat sciences informatiques",
                "current_level": "Dernière année secondaire",
                "interests": ["Informatique"],
                "goals": "Je veux créer des logiciels utiles.",
            },
        )
        self.assertEqual(updated_profile.status_code, 200, updated_profile.text)
        self.assertEqual(
            updated_profile.json()["diploma"], "Baccalauréat sciences informatiques"
        )

        admin_headers = {"Authorization": f"Bearer {self.admin_token}"}
        suffix = uuid.uuid4().hex[:8]
        base_program = {
            "institution": "IIT",
            "title": f"Software systems {suffix}",
            "level": "Licence",
            "summary": "Learn software systems and computing.",
            "duration": "",
            "prerequisites": "",
            "tuition": "",
            "subjects": ["Informatique"],
            "specialties": ["Ingénierie logicielle"],
            "careers": ["Software developer"],
            "source_url": "https://iit.example.test/software-systems",
            "is_sample": False,
            "is_active": True,
            "status": "published",
            "admission_requirements": [
                {
                    "requirement_type": "diploma",
                    "description": "Baccalauréat sciences informatiques",
                    "academic_year": "2026-2027",
                    "candidate_category": "Tunisian",
                    "status": "published",
                }
            ],
        }
        created_programs = []
        test_programs = [
            {**base_program, "code": f"ORIENT-{suffix}-P"},
            {
                **base_program,
                "code": f"ORIENT-{suffix}-D",
                "title": f"Software systems {suffix} draft",
                "status": "draft",
            },
            {
                **base_program,
                "code": f"ORIENT-{suffix}-I",
                "title": f"Software systems {suffix} inactive",
                "is_active": False,
            },
            {
                **base_program,
                "code": f"ORIENT-{suffix}-E",
                "title": f"Software systems {suffix} expired",
                "valid_until": (utc_now() - timedelta(days=1)).isoformat(),
            },
        ]
        try:
            for payload in test_programs:
                created = self.client.post(
                    "/api/programs", headers=admin_headers, json=payload
                )
                self.assertEqual(created.status_code, 201, created.text)
                created_programs.append(created.json()["id"])

            result = self.client.post(
                "/api/recommendations", headers=candidate_headers
            )
            self.assertEqual(result.status_code, 200, result.text)
            body = result.json()
            self.assertTrue(body["profile_complete"])
            self.assertTrue(body["ready_for_recommendations"])
            recommendations = body["recommendations"]
            self.assertIn(
                f"ORIENT-{suffix}-P",
                [item["program"]["code"] for item in recommendations],
            )
            self.assertNotIn(
                f"ORIENT-{suffix}-D",
                [item["program"]["code"] for item in recommendations],
            )
            self.assertNotIn(
                f"ORIENT-{suffix}-I",
                [item["program"]["code"] for item in recommendations],
            )
            self.assertNotIn(
                f"ORIENT-{suffix}-E",
                [item["program"]["code"] for item in recommendations],
            )
            match = next(
                item for item in recommendations
                if item["program"]["code"] == f"ORIENT-{suffix}-P"
            )
            self.assertIn("informatique", match["explanation"].casefold())
            self.assertIn("not an eligibility or admission score", match["score_note"])
        finally:
            for program_id in created_programs:
                self.client.delete(
                    f"/api/programs/{program_id}", headers=admin_headers
                )

    def test_preregistration_requires_consent_and_academic_review_is_scoped(self):
        token = self.candidate()
        headers = {"Authorization": f"Bearer {token}"}
        programs = self.client.get("/api/programs", headers=headers).json()
        program = next(item for item in programs if item["institution"] == "IIT")
        no_consent = self.client.post(
            "/api/preregistrations",
            headers=headers,
            json={"program_id": program["id"], "consent": False},
        )
        self.assertEqual(no_consent.status_code, 422)

        created = self.client.post(
            "/api/preregistrations",
            headers=headers,
            json={"program_id": program["id"], "consent": True},
        )
        self.assertEqual(created.status_code, 201, created.text)
        self.assertEqual(created.json()["registration"]["status"], "pending_review")
        self.assertEqual(created.json()["notification"]["delivery_status"], "not_configured")

        admin_headers = {"Authorization": f"Bearer {self.admin_token}"}
        delete_in_use = self.client.delete(
            f"/api/programs/{program['id']}", headers=admin_headers
        )
        self.assertEqual(delete_in_use.status_code, 409, delete_in_use.text)

        isb_headers = {
            "Authorization": f"Bearer {self.staff_token('demo.isb@smartcampus.example.com')}"
        }
        review = self.client.patch(
            f"/api/preregistrations/{created.json()['registration']['id']}",
            headers=isb_headers,
            json={"status": "approved", "notes": "Human review"},
        )
        self.assertEqual(review.status_code, 403)

        iit_headers = {
            "Authorization": f"Bearer {self.staff_token('demo.iit@smartcampus.example.com')}"
        }
        review = self.client.patch(
            f"/api/preregistrations/{created.json()['registration']['id']}",
            headers=iit_headers,
            json={"status": "approved", "notes": "Human review"},
        )
        self.assertEqual(review.status_code, 200, review.text)

    def test_equivalence_dossier_requires_consent_and_human_scoped_review(self):
        candidate_token = self.candidate()
        candidate_headers = {"Authorization": f"Bearer {candidate_token}"}
        programs = self.client.get("/api/programs", headers=candidate_headers).json()
        program = next(item for item in programs if item["institution"] == "IIT")
        dossier_payload = {
            "program_id": program["id"],
            "previous_institution": "Example University",
            "previous_qualification": "Bachelor of Science",
            "award_year": "2024",
            "candidate_notes": "",
            "subjects": [
                {
                    "previous_subject": "Applied Mathematics",
                    "description": "Calculus and linear algebra",
                    "credits": 6,
                    "grade": "A",
                }
            ],
        }
        created = self.client.post(
            "/api/equivalence-dossiers",
            headers=candidate_headers,
            json=dossier_payload,
        )
        self.assertEqual(created.status_code, 201, created.text)
        dossier = created.json()["dossier"]
        self.assertEqual(dossier["status"], "draft")
        self.assertEqual(dossier["subjects"][0]["comparison_outcome"], "unreviewed")

        adviser_headers = {
            "Authorization": f"Bearer {self.staff_token('demo.iit@smartcampus.example.com')}"
        }
        adviser_user = self.client.get("/api/auth/me", headers=adviser_headers).json()
        other_adviser_headers = {
            "Authorization": f"Bearer {self.staff_token('demo.isb@smartcampus.example.com')}"
        }
        hidden_drafts = self.client.get(
            "/api/equivalence-dossiers", headers=adviser_headers
        )
        self.assertEqual(hidden_drafts.status_code, 200, hidden_drafts.text)
        self.assertNotIn(dossier["id"], [item["id"] for item in hidden_drafts.json()])
        other_candidate_headers = {"Authorization": f"Bearer {self.candidate()}"}
        hidden_from_other_candidate = self.client.put(
            f"/api/equivalence-dossiers/{dossier['id']}",
            headers=other_candidate_headers,
            json=dossier_payload,
        )
        self.assertEqual(hidden_from_other_candidate.status_code, 404)

        submit_url = f"/api/equivalence-dossiers/{dossier['id']}/submit"
        no_consent = self.client.post(
            submit_url, headers=candidate_headers, json={"consent": False}
        )
        self.assertEqual(no_consent.status_code, 422, no_consent.text)
        submitted = self.client.post(
            submit_url, headers=candidate_headers, json={"consent": True}
        )
        self.assertEqual(submitted.status_code, 200, submitted.text)
        dossier = submitted.json()["dossier"]
        self.assertEqual(dossier["status"], "pending_review")
        self.assertEqual(dossier["subjects"][0]["comparison_outcome"], "unreviewed")

        wrong_institution = self.client.patch(
            f"/api/equivalence-dossiers/{dossier['id']}/review",
            headers=other_adviser_headers,
            json={"status": "needs_information", "reviewer_notes": "Wrong team."},
        )
        self.assertEqual(wrong_institution.status_code, 403, wrong_institution.text)

        incomplete_decision = self.client.patch(
            f"/api/equivalence-dossiers/{dossier['id']}/review",
            headers=adviser_headers,
            json={"status": "approved", "reviewer_notes": "Reviewed."},
        )
        self.assertEqual(incomplete_decision.status_code, 422, incomplete_decision.text)

        more_information = self.client.patch(
            f"/api/equivalence-dossiers/{dossier['id']}/review",
            headers=adviser_headers,
            json={
                "status": "needs_information",
                "reviewer_notes": "Please include the assessment method.",
            },
        )
        self.assertEqual(more_information.status_code, 200, more_information.text)
        candidate_view = self.client.get(
            "/api/equivalence-dossiers", headers=candidate_headers
        )
        self.assertEqual(
            candidate_view.json()[0]["reviewer_notes"],
            "Please include the assessment method.",
        )

        updated_payload = {
            **dossier_payload,
            "subjects": [
                {
                    **dossier_payload["subjects"][0],
                    "description": "Calculus, linear algebra, and assessed coursework",
                }
            ],
        }
        updated = self.client.put(
            f"/api/equivalence-dossiers/{dossier['id']}",
            headers=candidate_headers,
            json=updated_payload,
        )
        self.assertEqual(updated.status_code, 200, updated.text)
        resubmitted = self.client.post(
            submit_url, headers=candidate_headers, json={"consent": True}
        )
        self.assertEqual(resubmitted.status_code, 200, resubmitted.text)
        subject_id = resubmitted.json()["dossier"]["subjects"][0]["id"]

        final_review = self.client.patch(
            f"/api/equivalence-dossiers/{dossier['id']}/review",
            headers=adviser_headers,
            json={
                "status": "approved",
                "reviewer_notes": "Human academic review completed.",
                "subject_reviews": [
                    {
                        "subject_id": subject_id,
                        "outcome": "partially_equivalent",
                        "notes": "Some content overlaps; syllabus depth differs.",
                    }
                ],
            },
        )
        self.assertEqual(final_review.status_code, 200, final_review.text)
        self.assertEqual(final_review.json()["dossier"]["status"], "approved")
        self.assertEqual(
            final_review.json()["dossier"]["subjects"][0]["comparison_outcome"],
            "partially_equivalent",
        )
        self.assertEqual(
            final_review.json()["dossier"]["reviewer_id"], adviser_user["id"]
        )

    def test_preregistration_drafts_are_private_until_submitted_with_consent(self):
        candidate_headers = {"Authorization": f"Bearer {self.candidate()}"}
        updated_profile = self.client.put(
            "/api/profile",
            headers=candidate_headers,
            json={"diploma": "Baccalauréat sciences"},
        )
        self.assertEqual(updated_profile.status_code, 200, updated_profile.text)
        programs = self.client.get(
            "/api/programs", headers=candidate_headers
        ).json()
        program = next(item for item in programs if item["institution"] == "IIT")

        created = self.client.post(
            "/api/preregistrations",
            headers=candidate_headers,
            json={
                "program_id": program["id"],
                "save_as_draft": True,
                "notes": "Initial draft",
            },
        )
        self.assertEqual(created.status_code, 201, created.text)
        registration = created.json()["registration"]
        self.assertEqual(registration["status"], "draft")
        self.assertNotIn("notification", created.json())

        other_candidate_headers = {"Authorization": f"Bearer {self.candidate()}"}
        draft_url = f"/api/preregistrations/{registration['id']}/draft"
        other_candidate_edit = self.client.put(
            draft_url,
            headers=other_candidate_headers,
            json={"program_id": program["id"], "notes": "Not the owner"},
        )
        self.assertEqual(other_candidate_edit.status_code, 404)

        candidate_list = self.client.get(
            "/api/preregistrations", headers=candidate_headers
        )
        self.assertEqual(candidate_list.status_code, 200, candidate_list.text)
        self.assertEqual(candidate_list.json()[0]["status"], "draft")

        adviser_headers = {
            "Authorization": f"Bearer {self.staff_token('demo.iit@smartcampus.example.com')}"
        }
        staff_candidates = self.client.get(
            "/api/staff/candidates", headers=adviser_headers
        )
        self.assertNotIn(
            updated_profile.json()["user_id"],
            [candidate["user"]["id"] for candidate in staff_candidates.json()],
        )
        adviser_list = self.client.get(
            "/api/preregistrations", headers=adviser_headers
        )
        self.assertEqual(adviser_list.status_code, 200, adviser_list.text)
        self.assertNotIn(registration["id"], [item["id"] for item in adviser_list.json()])

        updated = self.client.put(
            draft_url,
            headers=candidate_headers,
            json={"program_id": program["id"], "notes": "Updated draft"},
        )
        self.assertEqual(updated.status_code, 200, updated.text)
        self.assertEqual(updated.json()["registration"]["notes"], "Updated draft")

        premature_review = self.client.patch(
            f"/api/preregistrations/{registration['id']}",
            headers=adviser_headers,
            json={"status": "approved", "notes": "Must not review a draft"},
        )
        self.assertEqual(premature_review.status_code, 409, premature_review.text)

        submit_url = f"/api/preregistrations/{registration['id']}/submit"
        no_consent = self.client.post(
            submit_url,
            headers=candidate_headers,
            json={"consent": False},
        )
        self.assertEqual(no_consent.status_code, 422)

        submitted = self.client.post(
            submit_url,
            headers=candidate_headers,
            json={"consent": True},
        )
        self.assertEqual(submitted.status_code, 200, submitted.text)
        self.assertEqual(
            submitted.json()["registration"]["status"], "pending_review"
        )

        adviser_list = self.client.get(
            "/api/preregistrations", headers=adviser_headers
        )
        self.assertIn(
            registration["id"], [item["id"] for item in adviser_list.json()]
        )
        staff_candidates = self.client.get(
            "/api/staff/candidates", headers=adviser_headers
        )
        submitted_candidate = next(
            candidate
            for candidate in staff_candidates.json()
            if candidate["user"]["id"] == updated_profile.json()["user_id"]
        )
        self.assertEqual(
            submitted_candidate["profile"]["diploma"], "Baccalauréat sciences"
        )
        no_longer_editable = self.client.put(
            draft_url,
            headers=candidate_headers,
            json={"program_id": program["id"], "notes": "Late change"},
        )
        self.assertEqual(no_longer_editable.status_code, 409)

    def test_expired_program_cannot_be_used_or_submitted_in_preregistration(self):
        candidate_headers = {"Authorization": f"Bearer {self.candidate()}"}
        program_data = self.client.get(
            "/api/programs", headers=candidate_headers
        ).json()[0]
        created = self.client.post(
            "/api/preregistrations",
            headers=candidate_headers,
            json={
                "program_id": program_data["id"],
                "save_as_draft": True,
                "notes": "Draft before programme expiry",
            },
        )
        self.assertEqual(created.status_code, 201, created.text)
        registration_id = created.json()["registration"]["id"]

        with SessionLocal() as db:
            program = db.get(Program, program_data["id"])
            original_valid_until = program.valid_until
            program.valid_until = utc_now() - timedelta(days=1)
            db.commit()
        try:
            recap_conversation = self.client.post(
                "/api/conversations",
                headers=candidate_headers,
                json={"language": "en"},
            )
            unavailable = self.client.post(
                f"/api/conversations/{recap_conversation.json()['id']}/preregistration-recap",
                headers=candidate_headers,
                json={"program_id": program_data["id"]},
            )
            self.assertEqual(unavailable.status_code, 404, unavailable.text)
            submission = self.client.post(
                f"/api/preregistrations/{registration_id}/submit",
                headers=candidate_headers,
                json={"consent": True},
            )
            self.assertEqual(submission.status_code, 409, submission.text)
        finally:
            with SessionLocal() as db:
                program = db.get(Program, program_data["id"])
                program.valid_until = original_valid_until
                db.commit()

    def test_questionnaire_cannot_be_shared_before_all_prompts_are_complete(self):
        token = self.candidate()
        headers = {"Authorization": f"Bearer {token}"}
        program = self.client.get("/api/programs", headers=headers).json()[0]
        quiz = self.client.post(
            f"/api/quizzes?program_id={program['id']}", headers=headers
        )
        self.assertEqual(quiz.status_code, 201, quiz.text)
        quiz_data = quiz.json()
        self.assertIn("Exploratory", quiz_data["interpretation"])
        pending_staff_view = self.client.get(
            "/api/quizzes",
            headers={"Authorization": f"Bearer {self.admin_token}"},
        )
        self.assertNotIn(quiz_data["id"], [item["id"] for item in pending_staff_view.json()])
        answers = {quiz_data["questions"][0]["id"]: ["mathematics"]}
        submitted = self.client.post(
            f"/api/quizzes/{quiz_data['id']}/submit",
            headers=headers,
            json={"answers": answers},
        )
        self.assertEqual(submitted.status_code, 409, submitted.text)
        again = self.client.post(
            f"/api/quizzes/{quiz_data['id']}/submit",
            headers=headers,
            json={"answers": answers},
        )
        self.assertEqual(again.status_code, 409)

    def test_interview_adapts_follow_up_and_preserves_candidate_control(self):
        _, headers = self.candidate_account()
        program = self.client.get("/api/programs", headers=headers).json()[0]
        created = self.client.post(
            f"/api/quizzes?program_id={program['id']}", headers=headers
        )
        self.assertEqual(created.status_code, 201, created.text)
        quiz_id = created.json()["id"]
        questions = created.json()["questions"]
        answers = {}

        out_of_order = self.client.post(
            f"/api/quizzes/{quiz_id}/responses",
            headers=headers,
            json={"question_id": "experience", "answer": "New to them"},
        )
        self.assertEqual(out_of_order.status_code, 409, out_of_order.text)

        current = questions[0]
        invalid_answer = self.client.post(
            f"/api/quizzes/{quiz_id}/responses",
            headers=headers,
            json={"question_id": current["id"], "answer": ["not an offered choice"]},
        )
        self.assertEqual(invalid_answer.status_code, 422, invalid_answer.text)
        first_answer = [current["options"][0]]
        first = self.client.post(
            f"/api/quizzes/{quiz_id}/responses",
            headers=headers,
            json={"question_id": current["id"], "answer": first_answer},
        )
        self.assertEqual(first.status_code, 200, first.text)
        answers[current["id"]] = first_answer
        pending_staff_view = self.client.get(
            "/api/quizzes",
            headers={"Authorization": f"Bearer {self.admin_token}"},
        )
        self.assertNotIn(quiz_id, [item["id"] for item in pending_staff_view.json()])
        current = first.json()["next_question"]
        self.assertEqual(current["id"], "experience")

        experience = self.client.post(
            f"/api/quizzes/{quiz_id}/responses",
            headers=headers,
            json={"question_id": current["id"], "answer": "New to them"},
        )
        self.assertEqual(experience.status_code, 200, experience.text)
        answers[current["id"]] = "New to them"
        current = experience.json()["next_question"]
        self.assertEqual(current["id"], "experience_support")
        self.assertIn("feel comfortable", current["question"])

        while current is not None:
            if current["type"] == "multi":
                answer = [current["options"][0]]
            elif current["type"] == "single":
                answer = current["options"][0]
            else:
                answer = "I would like to discuss the learning support available."
            response = self.client.post(
                f"/api/quizzes/{quiz_id}/responses",
                headers=headers,
                json={"question_id": current["id"], "answer": answer},
            )
            self.assertEqual(response.status_code, 200, response.text)
            answers[current["id"]] = answer
            current = response.json()["next_question"]

        another_candidate_headers = {
            "Authorization": f"Bearer {self.candidate()}"
        }
        forbidden = self.client.post(
            f"/api/quizzes/{quiz_id}/responses",
            headers=another_candidate_headers,
            json={"question_id": "motivation", "answer": "Private"},
        )
        self.assertEqual(forbidden.status_code, 404, forbidden.text)

        submitted = self.client.post(
            f"/api/quizzes/{quiz_id}/submit",
            headers=headers,
            json={"answers": answers},
        )
        self.assertEqual(submitted.status_code, 200, submitted.text)
        self.assertEqual(submitted.json()["completion_score"], 100)
        self.assertIn("not a knowledge or admission score", submitted.json()["summary"])
        staff_view = self.client.get(
            "/api/quizzes",
            headers={"Authorization": f"Bearer {self.admin_token}"},
        )
        report = next(item for item in staff_view.json() if item["id"] == quiz_id)
        self.assertEqual(report["answers"], answers)
        repeated_submission = self.client.post(
            f"/api/quizzes/{quiz_id}/submit",
            headers=headers,
            json={"answers": answers},
        )
        self.assertEqual(repeated_submission.status_code, 409)

    def test_staff_routes_reject_candidate_accounts(self):
        headers = {"Authorization": f"Bearer {self.candidate()}"}
        result = self.client.get("/api/admin/users", headers=headers)
        self.assertEqual(result.status_code, 403)
        result = self.client.post("/api/admin/evaluations", headers=headers)
        self.assertEqual(result.status_code, 403)


    def test_program_catalog_api_enforces_admin_scope_and_round_trips_program(self):
        token = self.candidate()
        candidate_headers = {"Authorization": f"Bearer {token}"}
        admin_headers = {"Authorization": f"Bearer {self.admin_token}"}
        payload = {
            "code": f"TEST-{uuid.uuid4().hex[:12]}",
            "institution": "IIT",
            "title": "API contract sample",
            "level": "Licence",
            "summary": "Test-only record, not official programme information.",
            "duration": "",
            "prerequisites": "",
            "tuition": "",
            "subjects": ["informatique"],
            "careers": [],
            "source_url": None,
            "is_sample": True,
            "is_active": True,
        }

        forbidden = self.client.post(
            "/api/programs", headers=candidate_headers, json=payload
        )
        self.assertEqual(forbidden.status_code, 403)

        created = self.client.post("/api/programs", headers=admin_headers, json=payload)
        self.assertEqual(created.status_code, 201, created.text)
        self.assertEqual(created.json()["code"], payload["code"])
        self.assertTrue(created.json()["is_sample"])

        listed = self.client.get("/api/programs", headers=candidate_headers)
        self.assertEqual(listed.status_code, 200, listed.text)
        self.assertIn(created.json()["id"], {item["id"] for item in listed.json()})

        duplicate = self.client.post(
            "/api/programs", headers=admin_headers, json=payload
        )
        self.assertEqual(duplicate.status_code, 409)

        candidate_search = self.client.get(
            f"/api/programs?q={payload['code']}&institution=IIT&level=Licence",
            headers=candidate_headers,
        )
        self.assertEqual(candidate_search.status_code, 200, candidate_search.text)
        self.assertEqual(
            [program["id"] for program in candidate_search.json()],
            [created.json()["id"]],
        )
        no_match = self.client.get(
            "/api/programs?institution=ISB&level=Licence",
            headers=candidate_headers,
        )
        self.assertEqual(no_match.status_code, 200, no_match.text)
        self.assertNotIn(created.json()["id"], {item["id"] for item in no_match.json()})

        draft_payload = {
            **payload,
            "code": f"DRAFT-{uuid.uuid4().hex[:12]}",
            "status": "draft",
        }
        draft = self.client.post(
            "/api/programs", headers=admin_headers, json=draft_payload
        )
        self.assertEqual(draft.status_code, 201, draft.text)
        forbidden_draft = self.client.get(
            "/api/programs?status=draft", headers=candidate_headers
        )
        self.assertEqual(forbidden_draft.status_code, 403)
        admin_drafts = self.client.get(
            "/api/programs?status=draft", headers=admin_headers
        )
        self.assertIn(draft.json()["id"], {item["id"] for item in admin_drafts.json()})

        forbidden_delete = self.client.delete(
            f"/api/programs/{draft.json()['id']}", headers=candidate_headers
        )
        self.assertEqual(forbidden_delete.status_code, 403)
        deleted = self.client.delete(
            f"/api/programs/{draft.json()['id']}", headers=admin_headers
        )
        self.assertEqual(deleted.status_code, 200, deleted.text)
        self.assertEqual(deleted.json(), {"deleted": draft.json()["id"]})
        missing = self.client.delete(
            f"/api/programs/{draft.json()['id']}", headers=admin_headers
        )
        self.assertEqual(missing.status_code, 404)

    def test_structured_catalogue_rules_are_admin_scoped_until_published(self):
        candidate_headers = {"Authorization": f"Bearer {self.candidate()}"}
        admin_headers = {"Authorization": f"Bearer {self.admin_token}"}
        payload = {
            "code": f"RULES-{uuid.uuid4().hex[:12]}",
            "institution": "IIT",
            "title": "Structured catalogue sample",
            "level": "Licence",
            "summary": "Test-only structured programme.",
            "subjects": ["Informatique", " informatique "],
            "specialties": ["Software engineering", " software   engineering "],
            "tuition_records": [
                {
                    "fee_type": "tuition",
                    "amount": 700,
                    "currency_code": "tnd",
                    "candidate_category": "Tunisian",
                    "billing_period_months": 9,
                    "status": "draft",
                },
                {
                    "fee_type": "tuition",
                    "amount": 750,
                    "currency_code": "TND",
                    "academic_year": "2026-2027",
                    "candidate_category": "Tunisian",
                    "billing_period_months": 9,
                    "status": "published",
                },
            ],
            "admission_requirements": [
                {
                    "description": "Legacy admission information pending review.",
                    "status": "draft",
                },
                {
                    "description": "Baccalaureate or equivalent.",
                    "academic_year": "2026-2027",
                    "candidate_category": "Tunisian",
                    "status": "published",
                },
            ],
            "source_url": "https://example.edu/program",
            "is_sample": True,
            "is_active": True,
        }

        created = self.client.post(
            "/api/programs", headers=admin_headers, json=payload
        )
        self.assertEqual(created.status_code, 201, created.text)
        admin_program = created.json()
        self.assertEqual(admin_program["subjects"], ["Informatique"])
        self.assertEqual(admin_program["specialties"], ["Software engineering"])
        self.assertEqual(len(admin_program["tuition_records"]), 2)
        self.assertEqual(len(admin_program["admission_requirements"]), 2)

        legacy_payload = {
            key: value
            for key, value in payload.items()
            if key
            not in {"specialties", "tuition_records", "admission_requirements"}
        }
        legacy_payload["summary"] = "Updated through the legacy-compatible payload."
        updated = self.client.put(
            f"/api/programs/{admin_program['id']}",
            headers=admin_headers,
            json=legacy_payload,
        )
        self.assertEqual(updated.status_code, 200, updated.text)
        self.assertEqual(len(updated.json()["tuition_records"]), 2)
        self.assertEqual(len(updated.json()["admission_requirements"]), 2)
        self.assertEqual(updated.json()["specialties"], ["Software engineering"])

        invalid = {
            **payload,
            "code": f"BAD-RULE-{uuid.uuid4().hex[:8]}",
            "tuition_records": [
                {
                    "fee_type": "tuition",
                    "amount": 900,
                    "currency_code": "TND",
                    "status": "published",
                }
            ],
        }
        rejected = self.client.post(
            "/api/programs", headers=admin_headers, json=invalid
        )
        self.assertEqual(rejected.status_code, 422)

        candidate_program = next(
            program
            for program in self.client.get(
                f"/api/programs?q={payload['code']}", headers=candidate_headers
            ).json()
            if program["id"] == admin_program["id"]
        )
        self.assertEqual(
            [record["status"] for record in candidate_program["tuition_records"]],
            ["published"],
        )
        self.assertEqual(
            [record["status"] for record in candidate_program["admission_requirements"]],
            ["published"],
        )
        self.assertEqual(
            [record["academic_year"] for record in candidate_program["tuition_records"]],
            ["2026-2027"],
        )

    def test_seeded_legacy_catalogue_rules_remain_draft_without_a_year(self):
        admin_headers = {"Authorization": f"Bearer {self.admin_token}"}
        candidate_headers = {"Authorization": f"Bearer {self.candidate()}"}
        admin_program = next(
            program
            for program in self.client.get(
                "/api/programs?q=IIT-PREPA", headers=admin_headers
            ).json()
            if program["code"] == "IIT-PREPA"
        )
        self.assertEqual(len(admin_program["tuition_records"]), 4)
        self.assertTrue(
            all(
                record["status"] == "draft" and record["academic_year"] is None
                for record in admin_program["tuition_records"]
            )
        )
        self.assertEqual(len(admin_program["admission_requirements"]), 1)
        self.assertEqual(admin_program["admission_requirements"][0]["status"], "draft")

        candidate_program = next(
            program
            for program in self.client.get(
                "/api/programs?q=IIT-PREPA", headers=candidate_headers
            ).json()
            if program["code"] == "IIT-PREPA"
        )
        self.assertEqual(candidate_program["tuition_records"], [])
        self.assertEqual(candidate_program["admission_requirements"], [])

    def test_admin_evaluation_reports_multilingual_retrieval_metrics(self):
        headers = {"Authorization": f"Bearer {self.admin_token}"}
        result = self.client.post("/api/admin/evaluations", headers=headers)
        self.assertEqual(result.status_code, 200, result.text)
        evaluation = result.json()
        case_ids = {case["id"] for case in evaluation["cases"]}
        self.assertGreaterEqual(len(case_ids), 13)
        self.assertTrue(
            {
                "arabizi-isb-licence",
                "arabic-script-isb-licence",
                "english-iit-engineering-accreditation",
                "french-isb-licence-calendar",
            }.issubset(case_ids)
        )
        self.assertEqual(
            {check["metric"] for check in evaluation["checks"]},
            {
                "language_detection",
                "institution_retrieval_recall",
                "expected_source_recall",
                "expected_source_recall_at_4",
                "mean_reciprocal_rank",
                "unanswerable_rejection",
            },
        )
        self.assertEqual(evaluation["retrieval_metrics"]["relevant_source_per_case"], 1)
        self.assertGreaterEqual(len(evaluation["unanswerable_cases"]), 3)
        self.assertTrue(
            all("expected_source_retrieved" in case for case in evaluation["cases"])
        )
        self.assertTrue(
            all(check["passed"] for check in evaluation["checks"]),
            {
                "checks": evaluation["checks"],
                "failed_cases": [
                    case["id"]
                    for case in evaluation["cases"]
                    if not case["expected_source_retrieved"]
                    or not case["retrieved_institution"]
                ],
            },
        )
        self.assertIn("not an academic or model-quality benchmark", evaluation["suite"])
        self.assertEqual(evaluation["retrieval_metrics"]["recall_at_4"], 1.0)
        self.assertGreater(evaluation["retrieval_metrics"]["mrr"], 0)

    def test_model_comparison_covers_all_supported_language_types(self):
        with (
            SessionLocal() as db,
            patch(
                "app.evaluation.answer_with_hits",
                new_callable=AsyncMock,
                return_value="A grounded answer [1].",
            ),
        ):
            comparison = asyncio.run(compare_configured_models(db, ["mock-model"]))
        self.assertEqual(len(comparison), 1)
        responses = comparison[0]["responses"]
        self.assertEqual(len(responses), 6)
        response_ids = {response["case"] for response in responses}
        self.assertTrue(
            {"arabizi-iit-prepa", "arabic-script-isb-licence"}.issubset(response_ids)
        )
        self.assertEqual(comparison[0]["summary"]["citation_rate"], 1.0)
        self.assertEqual(comparison[0]["summary"]["answer_availability"], 1.0)

    def test_cors_preflight_allows_configured_frontend_origins(self):
        if os.getenv("FRONTEND_ORIGINS") is not None:
            self.skipTest("FRONTEND_ORIGINS overrides development defaults")

        for origin in ("http://localhost:3000", "http://localhost:3001"):
            response = self.client.options(
                "/api/news",
                headers={
                    "Origin": origin,
                    "Access-Control-Request-Method": "GET",
                },
            )
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.headers["access-control-allow-origin"], origin)

    def test_public_admission_submissions_require_consent_and_are_admin_only(self):
        email = f"admission-{uuid.uuid4().hex}@example.com"
        payload = {
            "name": "Public Applicant",
            "email": email,
            "phone": "+216 70 123 456",
            "program": "Software Engineering",
            "institution": "IIT",
            "consent": False,
        }
        rejected = self.client.post("/api/admissions", json=payload)
        self.assertEqual(rejected.status_code, 422)

        payload["consent"] = True
        created = self.client.post("/api/admissions", json=payload)
        self.assertEqual(created.status_code, 201, created.text)
        self.assertEqual(created.json()["success"], True)
        self.assertEqual(created.json()["data"], {"received": True})

        _, candidate_headers = self.candidate_account()
        forbidden = self.client.get(
            "/api/public-submissions?kind=admission", headers=candidate_headers
        )
        self.assertEqual(forbidden.status_code, 403)

        admin_headers = {"Authorization": f"Bearer {self.admin_token}"}
        submissions = self.client.get(
            "/api/public-submissions?kind=admission", headers=admin_headers
        )
        self.assertEqual(submissions.status_code, 200, submissions.text)
        matching = [item for item in submissions.json()["data"] if item["email"] == email]
        self.assertEqual(len(matching), 1)
        deleted = self.client.delete(
            f"/api/public-submissions/{matching[0]['id']}", headers=admin_headers
        )
        self.assertEqual(deleted.status_code, 200, deleted.text)
        self.assertTrue(deleted.json()["data"]["deleted"])

    def test_newsletter_subscription_is_idempotent_and_public_content_is_enveloped(self):
        email = f"newsletter-{uuid.uuid4().hex}@example.com"
        missing_consent = self.client.post(
            "/api/newsletter", json={"email": email, "consent": False}
        )
        self.assertEqual(missing_consent.status_code, 422)

        payload = {"email": email, "consent": True}
        first = self.client.post("/api/newsletter", json=payload)
        second = self.client.post("/api/newsletter", json=payload)
        self.assertEqual(first.status_code, 201, first.text)
        self.assertEqual(second.status_code, 201, second.text)
        for path in ("/api/news", "/api/partners", "/api/public/programs"):
            result = self.client.get(path)
            self.assertEqual(result.status_code, 200, result.text)
            self.assertTrue(result.json()["success"])
            self.assertIsInstance(result.json()["data"], list)

        admin_headers = {"Authorization": f"Bearer {self.admin_token}"}
        subscriptions = self.client.get(
            "/api/public-submissions?kind=newsletter", headers=admin_headers
        )
        matching = [item for item in subscriptions.json()["data"] if item["email"] == email]
        self.assertEqual(len(matching), 1)
        self.client.delete(
            f"/api/public-submissions/{matching[0]['id']}", headers=admin_headers
        )

    def test_document_sync_retry_persists_failures_and_is_idempotent(self):
        headers = {"Authorization": f"Bearer {self.admin_token}"}
        content = (
            "TestRetry2026 document. The TestRetry2026 programme covers physics and "
            "engineering topics. Contact the IIT admissions office for information. "
        ) * 3
        created = self.client.post(
            "/api/admin/documents",
            headers=headers,
            json={
                "title": "TestRetry2026 document",
                "institution": "IIT",
                "content": content,
                "status": "published",
                "is_sample": True,
            },
        )
        self.assertEqual(created.status_code, 201, created.text)
        document_id = created.json()["id"]
        jobs = self.client.get("/api/admin/documents/jobs", headers=headers)
        create_job = next(
            job
            for job in jobs.json()
            if job["document_id"] == document_id and job["action"] == "create"
        )
        self.assertEqual(create_job["status"], "pending")
        self.assertEqual(self.process_document_job(create_job["id"]), "done")

        not_failed = self.client.post(
            f"/api/admin/documents/jobs/{create_job['id']}/retry", headers=headers
        )
        self.assertEqual(not_failed.status_code, 409)

        with SessionLocal() as db:
            job = db.get(DocumentSyncJob, create_job["id"])
            job.status = "failed"
            job.error = "Previous indexing attempt failed."
            db.commit()

        with patch("app.document_jobs.embed", new_callable=AsyncMock) as mock_embed:
            mock_embed.side_effect = httpx.ConnectError("embedding service unavailable")
            with SessionLocal() as db:
                job = db.get(DocumentSyncJob, create_job["id"])
                job.status = "pending"
                job.attempts = 0
                db.commit()
            self.process_document_job(create_job["id"])
        jobs = self.client.get("/api/admin/documents/jobs", headers=headers).json()
        failure_job = next(job for job in jobs if job["id"] == create_job["id"])
        self.assertEqual(failure_job["status"], "failed")
        self.assertEqual(failure_job["attempts"], 1)
        self.assertIn("embedding service unavailable", failure_job["error"])

        retried = self.client.post(
            f"/api/admin/documents/jobs/{create_job['id']}/retry",
            headers=headers,
        )
        self.assertEqual(retried.status_code, 200, retried.text)
        self.assertEqual(retried.json()["status"], "pending")
        self.assertEqual(self.process_document_job(create_job["id"]), "done")
        jobs = self.client.get("/api/admin/documents/jobs", headers=headers).json()
        completed_job = next(job for job in jobs if job["id"] == create_job["id"])
        self.assertEqual(completed_job["attempts"], 1)
        self.assertGreater(completed_job["chunks"], 0)

        deleted = self.client.delete(
            f"/api/admin/documents/{document_id}", headers=headers
        )
        self.assertEqual(deleted.status_code, 200, deleted.text)


    def test_chunk_index_supports_reindex_and_chunk_citations(self):
        headers = {"Authorization": f"Bearer {self.admin_token}"}
        reindexed = self.client.post("/api/admin/documents/reindex", headers=headers)
        self.assertEqual(reindexed.status_code, 200, reindexed.text)
        body = reindexed.json()
        self.assertGreaterEqual(body["documents"], 1)
        self.assertEqual(body["jobs_queued"], body["documents"])
        self.process_pending_document_jobs("reindex")

        documents = self.client.get("/api/admin/documents", headers=headers).json()
        self.assertTrue(all(document["chunks"] > 0 for document in documents))

        guest = self.client.post("/api/guest/sessions").json()
        sent = self.client.post(
            f"/api/guest/sessions/{guest['id']}/messages",
            headers={"X-Guest-Token": guest["token"]},
            json={"content": "Quels sont les frais du cycle préparatoire à l'IIT ?"},
        )
        self.assertEqual(sent.status_code, 201, sent.text)
        citations = sent.json()["assistant_message"]["citations"]
        self.assertTrue(citations)
        self.assertIn("snippet", citations[0])
        self.assertTrue(citations[0]["snippet"])

    def test_off_topic_question_returns_no_citations_without_provider(self):
        guest = self.client.post("/api/guest/sessions").json()
        sent = self.client.post(
            f"/api/guest/sessions/{guest['id']}/messages",
            headers={"X-Guest-Token": guest["token"]},
            json={"content": "Quelle est la capitale de l'Australie ?"},
        )
        self.assertEqual(sent.status_code, 201, sent.text)
        assistant = sent.json()["assistant_message"]
        self.assertEqual(assistant["citations"], [])
        self.assertIn("find an official source", assistant["content"])

    def test_document_publication_gates_retrieval_and_tracks_versions(self):
        headers = {"Authorization": f"Bearer {self.admin_token}"}
        content = (
            "Dossier TestGate2026. Le programme TestGate2026 porte sur la physique "
            "quantique appliquee. Les frais du programme TestGate2026 sont de 1234 dinars. "
        ) * 3
        created = self.client.post(
            "/api/admin/documents",
            headers=headers,
            json={
                "title": "TestGate2026 reference",
                "institution": "IIT",
                "content": content,
                "category": "test",
                "status": "draft",
                "is_sample": False,
            },
        )
        self.assertEqual(created.status_code, 201, created.text)
        document_id = created.json()["id"]
        self.assertEqual(created.json()["version"], 1)
        self.process_document_job(created.json()["job"]["id"])

        question = "TestGate2026 physique quantique appliquee frais"

        def ask():
            guest = self.client.post("/api/guest/sessions").json()
            sent = self.client.post(
                f"/api/guest/sessions/{guest['id']}/messages",
                headers={"X-Guest-Token": guest["token"]},
                json={"content": question},
            )
            self.assertEqual(sent.status_code, 201, sent.text)
            return [c["title"] for c in sent.json()["assistant_message"]["citations"]]

        self.assertNotIn("TestGate2026 reference", ask())

        published = self.client.post(
            f"/api/admin/documents/{document_id}/publish", headers=headers
        )
        self.assertEqual(published.status_code, 200, published.text)
        self.assertIn("TestGate2026 reference", ask())

        updated = self.client.put(
            f"/api/admin/documents/{document_id}",
            headers=headers,
            json={
                "title": "TestGate2026 reference",
                "institution": "IIT",
                "content": content + " Mise a jour de la deuxieme version.",
                "category": "test",
                "status": "published",
                "is_sample": False,
            },
        )
        self.assertEqual(updated.status_code, 200, updated.text)
        self.assertEqual(updated.json()["version"], 2)
        self.assertEqual(updated.json()["status"], "draft")
        self.assertEqual(self.process_document_job(updated.json()["job"]["id"]), "done")

        jobs = self.client.get("/api/admin/documents/jobs", headers=headers)
        self.assertEqual(jobs.status_code, 200, jobs.text)
        actions = [
            job["action"] for job in jobs.json() if job["document_id"] == document_id
        ]
        self.assertIn("create", actions)
        self.assertIn("publish", actions)
        self.assertIn("update", actions)

    def test_document_upload_extracts_text_tracks_file_audit_and_queues_indexing(self):
        headers = {"Authorization": f"Bearer {self.admin_token}"}
        source = WordDocument()
        source.add_heading("Official admissions information", level=1)
        source.add_paragraph(
            "Applicants should submit the official programme application and "
            "contact the admissions office for confirmed requirements."
        )
        file_buffer = BytesIO()
        source.save(file_buffer)
        file_bytes = file_buffer.getvalue()
        uploaded = self.client.post(
            "/api/admin/documents/upload",
            headers=headers,
            data={
                "title": "Official admissions information",
                "institution": "IIT",
                "category": "admissions",
                "status": "published",
                "is_sample": "false",
            },
            files={
                "file": (
                    "admissions.docx",
                    file_bytes,
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                )
            },
        )
        self.assertEqual(uploaded.status_code, 201, uploaded.text)
        body = uploaded.json()
        self.assertEqual(body["status"], "draft")
        self.assertEqual(body["job"]["status"], "pending")
        self.assertEqual(body["sha256"], hashlib.sha256(file_bytes).hexdigest())
        self.assertEqual(self.process_document_job(body["job"]["id"]), "done")

        documents = self.client.get("/api/admin/documents", headers=headers).json()
        document = next(item for item in documents if item["id"] == body["id"])
        self.assertEqual(document["status"], "published")
        self.assertEqual(document["file"]["filename"], "admissions.docx")
        self.assertIn("admissions office", document["content"])

        downloaded = self.client.get(
            f"/api/admin/documents/{body['id']}/file", headers=headers
        )
        self.assertEqual(downloaded.status_code, 200, downloaded.text)
        self.assertEqual(downloaded.content, file_bytes)
        candidate_headers = {"Authorization": f"Bearer {self.candidate()}"}
        candidate_download = self.client.get(
            f"/api/admin/documents/{body['id']}/file", headers=candidate_headers
        )
        self.assertEqual(candidate_download.status_code, 403, candidate_download.text)
        candidate_audit = self.client.get(
            f"/api/admin/documents/audit?document_id={body['id']}",
            headers=candidate_headers,
        )
        self.assertEqual(candidate_audit.status_code, 403, candidate_audit.text)

        audit = self.client.get(
            f"/api/admin/documents/audit?document_id={body['id']}",
            headers=headers,
        )
        self.assertEqual(audit.status_code, 200, audit.text)
        actions = [event["action"] for event in audit.json()]
        self.assertIn("upload", actions)
        self.assertIn("index_complete", actions)
        self.assertEqual(len([event for event in audit.json() if "file" in event["changes"]]), 1)
        with SessionLocal() as db:
            stored = db.scalar(
                select(KnowledgeDocumentFile).where(
                    KnowledgeDocumentFile.document_id == body["id"]
                )
            )
            self.assertEqual(stored.sha256, body["sha256"])
            self.assertTrue(
                db.scalar(
                    select(DocumentAuditLog.id).where(
                        DocumentAuditLog.document_id == body["id"]
                    )
                )
            )

        replacement_source = WordDocument()
        replacement_source.add_heading("Updated official admissions information", level=1)
        replacement_source.add_paragraph(
            "The admissions office publishes confirmed programme requirements "
            "and application deadlines on its official website."
        )
        replacement_buffer = BytesIO()
        replacement_source.save(replacement_buffer)
        replacement_bytes = replacement_buffer.getvalue()
        replacement = self.client.post(
            "/api/admin/documents/upload",
            headers=headers,
            data={
                "document_id": str(body["id"]),
                "title": "Updated official admissions information",
                "institution": "IIT",
                "category": "admissions",
                "status": "draft",
                "is_sample": "false",
            },
            files={
                "file": (
                    "admissions-v2.docx",
                    replacement_bytes,
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                )
            },
        )
        self.assertEqual(replacement.status_code, 201, replacement.text)
        replacement_body = replacement.json()
        self.assertEqual(replacement_body["id"], body["id"])
        self.assertEqual(replacement_body["version"], 2)
        self.assertEqual(replacement_body["status"], "draft")
        self.assertEqual(
            self.process_document_job(replacement_body["job"]["id"]), "done"
        )

        replacement_download = self.client.get(
            f"/api/admin/documents/{body['id']}/file", headers=headers
        )
        self.assertEqual(replacement_download.status_code, 200)
        self.assertEqual(replacement_download.content, replacement_bytes)
        replacement_audit = self.client.get(
            f"/api/admin/documents/audit?document_id={body['id']}",
            headers=headers,
        )
        file_changes = [
            event["changes"]["file"]
            for event in replacement_audit.json()
            if "file" in event["changes"]
        ]
        self.assertEqual(len(file_changes), 2)
        self.assertEqual(file_changes[0]["old"], body["sha256"])
        self.assertEqual(
            file_changes[0]["new"]["sha256"],
            hashlib.sha256(replacement_bytes).hexdigest(),
        )

    def test_document_upload_rejects_unreadable_pdf(self):
        response = self.client.post(
            "/api/admin/documents/upload",
            headers={"Authorization": f"Bearer {self.admin_token}"},
            data={"title": "Unreadable PDF", "institution": "IIT"},
            files={"file": ("unreadable.pdf", b"%PDF-not-a-valid-document", "application/pdf")},
        )
        self.assertEqual(response.status_code, 422, response.text)
        self.assertIn("could not be read", response.json()["detail"].lower())


if __name__ == "__main__":
    unittest.main()
