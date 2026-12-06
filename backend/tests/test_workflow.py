import asyncio
import json
import os
import tempfile
import unittest
import uuid
from datetime import timedelta
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient
import httpx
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
os.environ.pop("OPENAI_API_KEY", None)

from app.agent import _execute_tool, answer_with_agent_tools
from app.database import SessionLocal
from app.main import app
from app.models import (
    EMBEDDING_DIMENSIONS,
    DocumentChunk,
    DocumentSyncJob,
    KnowledgeDocument,
    Program,
    TuitionRecord,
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
            finally:
                db.delete(program)
                for hidden_program in hidden_programs:
                    db.delete(hidden_program)
                db.commit()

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

    def test_questionnaire_is_advisory_and_cannot_be_submitted_twice(self):
        token = self.candidate()
        headers = {"Authorization": f"Bearer {token}"}
        program = self.client.get("/api/programs", headers=headers).json()[0]
        quiz = self.client.post(
            f"/api/quizzes?program_id={program['id']}", headers=headers
        )
        self.assertEqual(quiz.status_code, 201, quiz.text)
        quiz_data = quiz.json()
        self.assertIn("Exploratory", quiz_data["interpretation"])
        answers = {quiz_data["questions"][0]["id"]: ["mathematics"]}
        submitted = self.client.post(
            f"/api/quizzes/{quiz_data['id']}/submit",
            headers=headers,
            json={"answers": answers},
        )
        self.assertEqual(submitted.status_code, 200, submitted.text)
        self.assertIn("not a knowledge or admission score", submitted.json()["summary"])
        again = self.client.post(
            f"/api/quizzes/{quiz_data['id']}/submit",
            headers=headers,
            json={"answers": answers},
        )
        self.assertEqual(again.status_code, 409)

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
        self.assertEqual(len(evaluation["cases"]), 8)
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
        self.assertEqual(len(evaluation["unanswerable_cases"]), 1)
        self.assertTrue(
            all("expected_source_retrieved" in case for case in evaluation["cases"])
        )
        self.assertTrue(
            all(check["passed"] for check in evaluation["checks"]),
            evaluation["checks"],
        )
        self.assertIn("not an academic or model-quality benchmark", evaluation["suite"])
        self.assertEqual(evaluation["retrieval_metrics"]["recall_at_4"], 1.0)
        self.assertGreater(evaluation["retrieval_metrics"]["mrr"], 0)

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

        not_failed = self.client.post(
            f"/api/admin/documents/jobs/{create_job['id']}/retry", headers=headers
        )
        self.assertEqual(not_failed.status_code, 409)

        with SessionLocal() as db:
            job = db.get(DocumentSyncJob, create_job["id"])
            job.status = "failed"
            job.error = "Previous indexing attempt failed."
            db.commit()

        with patch("app.main.embed", new_callable=AsyncMock) as mock_embed:
            mock_embed.side_effect = httpx.ConnectError("embedding service unavailable")
            failed = self.client.post(
                f"/api/admin/documents/jobs/{create_job['id']}/retry",
                headers=headers,
            )
        self.assertEqual(failed.status_code, 502, failed.text)
        failure_job = failed.json()["detail"]["job"]
        self.assertEqual(failure_job["status"], "failed")
        self.assertEqual(failure_job["attempts"], 1)
        self.assertIn("embedding service unavailable", failure_job["error"])

        retried = self.client.post(
            f"/api/admin/documents/jobs/{create_job['id']}/retry",
            headers=headers,
        )
        self.assertEqual(retried.status_code, 200, retried.text)
        self.assertEqual(retried.json()["status"], "done")
        self.assertEqual(retried.json()["attempts"], 2)
        self.assertGreater(retried.json()["chunks"], 0)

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
        self.assertGreater(body["chunks"], body["documents"])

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

        jobs = self.client.get("/api/admin/documents/jobs", headers=headers)
        self.assertEqual(jobs.status_code, 200, jobs.text)
        actions = [
            job["action"] for job in jobs.json() if job["document_id"] == document_id
        ]
        self.assertIn("create", actions)
        self.assertIn("publish", actions)
        self.assertIn("update", actions)


if __name__ == "__main__":
    unittest.main()
