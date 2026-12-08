import os
import tempfile
import unittest
import uuid

from fastapi.testclient import TestClient

_database_file = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_database_file.close()
os.environ["DATABASE_URL"] = f"sqlite:///{_database_file.name.replace(os.sep, '/')}"
os.environ["APP_ENV"] = "development"
os.environ["JWT_SECRET"] = "tests-only-secret-that-is-long-enough-123456"
os.environ["SEED_DEMO_DATA"] = "true"
os.environ.pop("OPENAI_API_KEY", None)

from app.main import app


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

    def test_admin_evaluation_reports_multilingual_retrieval_metrics(self):
        headers = {"Authorization": f"Bearer {self.admin_token}"}
        result = self.client.post("/api/admin/evaluations", headers=headers)
        self.assertEqual(result.status_code, 200, result.text)
        evaluation = result.json()
        self.assertEqual(len(evaluation["cases"]), 6)
        self.assertEqual(
            {check["metric"] for check in evaluation["checks"]},
            {
                "language_detection",
                "institution_retrieval_recall",
                "expected_source_recall",
            },
        )
        self.assertTrue(
            all("expected_source_retrieved" in case for case in evaluation["cases"])
        )
        self.assertTrue(
            all(check["passed"] for check in evaluation["checks"]),
            evaluation["checks"],
        )
        self.assertIn("not an academic or model-quality benchmark", evaluation["suite"])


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

    def test_equivalence_dossier_and_human_review(self):
        candidate_token = self.candidate()
        candidate_headers = {"Authorization": f"Bearer {candidate_token}"}
        program = next(
            item for item in self.client.get("/api/programs", headers=candidate_headers).json()
            if item["institution"] == "IIT"
        )
        created = self.client.post(
            "/api/equivalences",
            headers=candidate_headers,
            json={
                "program_id": program["id"],
                "source_institution": "Previous University",
                "source_program": "Computer Science Licence",
                "subject_comparisons": [
                    {"source_subject": "Algorithms", "target_subject": "Software Engineering", "result": "compare"}
                ],
            },
        )
        self.assertEqual(created.status_code, 201, created.text)
        dossier_id = created.json()["id"]

        iit_headers = {"Authorization": f"Bearer {self.staff_token('demo.iit@smartcampus.example.com')}"}
        reviewed = self.client.patch(
            f"/api/equivalences/{dossier_id}",
            headers=iit_headers,
            json={"status": "approved", "report": "Subject comparison reviewed by a human academic adviser."},
        )
        self.assertEqual(reviewed.status_code, 200, reviewed.text)
        self.assertEqual(reviewed.json()["status"], "approved")

    def test_structured_interview_assessment_is_human_assessed(self):
        candidate_token = self.candidate()
        candidate_headers = {"Authorization": f"Bearer {candidate_token}"}
        program = self.client.get("/api/programs", headers=candidate_headers).json()[0]
        candidate_user = self.client.get("/api/auth/me", headers=candidate_headers).json()
        quiz = self.client.post(f"/api/quizzes?program_id={program['id']}", headers=candidate_headers)
        self.assertEqual(quiz.status_code, 201, quiz.text)

        interviewer_headers = {"Authorization": f"Bearer {self.staff_token('demo.interviewer@smartcampus.example.com')}"}
        assessed = self.client.post(
            "/api/interviews/assessments",
            headers=interviewer_headers,
            json={
                "candidate_id": candidate_user["id"],
                "program_id": program["id"],
                "quiz_id": quiz.json()["id"],
                "strengths": ["Clear motivation"],
                "weaknesses": ["Needs to clarify prior experience"],
                "unreliable_answers": [],
                "recommendation": "Continue to a human interview and verify details.",
            },
        )
        self.assertEqual(assessed.status_code, 201, assessed.text)
        self.assertEqual(assessed.json()["status"], "human_assessed")

    def test_agent_tool_allowlist_and_candidate_confirmation(self):
        candidate_token = self.candidate()
        headers = {"Authorization": f"Bearer {candidate_token}"}
        forbidden_tool = self.client.post(
            "/api/agent/tools/delete_user",
            headers=headers,
            json={"user_id": 999},
        )
        self.assertEqual(forbidden_tool.status_code, 404)

        programmes = self.client.post(
            "/api/agent/tools/list_programs",
            headers=headers,
            json={},
        )
        self.assertEqual(programmes.status_code, 200, programmes.text)
        self.assertIn("result", programmes.json())

    def test_appointment_overlap_is_rejected(self):
        candidate_token = self.candidate()
        candidate_headers = {"Authorization": f"Bearer {candidate_token}"}
        candidate = self.client.get("/api/auth/me", headers=candidate_headers).json()
        interviewer_headers = {"Authorization": f"Bearer {self.staff_token('demo.interviewer@smartcampus.example.com')}"}
        starts_at = "2030-01-15T10:00:00+00:00"
        first = self.client.post(
            "/api/appointments",
            headers=interviewer_headers,
            json={"candidate_id": candidate["id"], "starts_at": starts_at,
                  "duration_minutes": 60, "mode": "online", "location": "Teams"},
        )
        self.assertEqual(first.status_code, 201, first.text)

        overlap = self.client.post(
            "/api/appointments",
            headers=interviewer_headers,
            json={"candidate_id": candidate["id"], "starts_at": "2030-01-15T10:30:00+00:00",
                  "duration_minutes": 30, "mode": "online", "location": "Teams"},
        )
        self.assertEqual(overlap.status_code, 409)
