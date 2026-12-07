from __future__ import annotations

import time
from types import SimpleNamespace
from typing import Any

from sqlalchemy.orm import Session

from app.main import detect_language, extract_profile_hints
from app.rag import answer_with_hits, search_chunk_hits


CASES = [
    {
        "id": "french-iit-prepa",
        "language": "fr",
        "fallback": "fr",
        "institution": "IIT",
        "expected_source": "IIT — Cycle préparatoire",
        "question": "Quels sont les prérequis et les frais du cycle préparatoire à l'IIT ?",
    },
    {
        "id": "french-iit-admission",
        "language": "fr",
        "fallback": "fr",
        "institution": "IIT",
        "expected_source": "IIT — Procédure d'admission et entretien",
        "question": "Comment se déroule l'admission à l'IIT et quels documents faut-il ?",
    },
    {
        "id": "french-iit-fees",
        "language": "fr",
        "fallback": "fr",
        "institution": "IIT",
        "expected_source": "IIT — Frais de scolarité, paiement et remboursement",
        "question": "Combien coûte une année en génie informatique pour un étudiant tunisien ?",
    },
    {
        "id": "french-iit-scholarships",
        "language": "fr",
        "fallback": "fr",
        "institution": "IIT",
        "expected_source": "IIT — Bourses et aides financières",
        "question": "Existe-t-il des bourses à l'IIT et comment les demander ?",
    },
    {
        "id": "english-isb-licences",
        "language": "en",
        "fallback": "en",
        "institution": "ISB",
        "expected_source": "ISB — Licences et conditions d'admission",
        "question": "What are the admission requirements and duration of the Business Administration licence?",
    },
    {
        "id": "english-isb-masters",
        "language": "en",
        "fallback": "en",
        "institution": "ISB",
        "expected_source": "ISB — Masters, MBA et admission",
        "question": "Which master programmes does ISB offer?",
    },
    {
        "id": "arabizi-iit-prepa",
        "language": "Arabizi",
        "fallback": "fr",
        "institution": "IIT",
        "expected_source": "IIT — Cycle préparatoire",
        "question": "Kifech n7eb na3ref frais cycle preparatoire IIT?",
    },
    {
        "id": "tunisian-arabic-iit-prepa",
        "language": "Tunisian Arabic / Arabic script",
        "fallback": "fr",
        "institution": "IIT",
        "expected_source": "IIT — Cycle préparatoire",
        "question": "شنوة شروط cycle préparatoire IIT؟",
    },
    {
        "id": "french-isb-licence",
        "language": "fr",
        "fallback": "fr",
        "institution": "ISB",
        "expected_source": "ISB — Licences et conditions d'admission",
        "question": "Quelles sont les conditions pour la Licence in Business Administration à l'ISB ?",
    },
    {
        "id": "arabizi-isb-licence",
        "language": "Arabizi",
        "fallback": "fr",
        "institution": "ISB",
        "expected_source": "ISB — Licences et conditions d'admission",
        "question": "chneya les conditions admission licence Business Administration ISB?",
    },
    {
        "id": "arabic-script-isb-licence",
        "language": "Tunisian Arabic / Arabic script",
        "fallback": "fr",
        "institution": "ISB",
        "expected_source": "ISB — Licences et conditions d'admission",
        "question": "شنوة شروط admission licence business administration في ISB؟",
    },
    {
        "id": "english-iit-engineering-accreditation",
        "language": "en",
        "fallback": "en",
        "institution": "IIT",
        "expected_source": "IIT — Filières ingénieur et accréditations",
        "question": "What is the EURO-INF label for IIT's Génie Informatique engineering degree?",
    },
    {
        "id": "french-isb-licence-calendar",
        "language": "fr",
        "fallback": "fr",
        "institution": "ISB",
        "expected_source": "Calendrier et dates importantes (informations publiées)",
        "question": "Quelle est la date limite d'inscription en licence à l'ISB ?",
    },
]

UNANSWERABLE_CASES = [
    {
        "id": "unanswerable-australia-capital",
        "question": "Quelle est la capitale de l'Australie ?",
    },
    {
        "id": "unanswerable-australia-fishing-permit",
        "question": "How can I renew a fishing permit in Australia?",
    },
    {
        "id": "unanswerable-arabic-football-result",
        "question": "ما هي نتيجة مباراة كرة القدم الأخيرة في تونس؟",
    },
]

MODEL_CASE_IDS = (
    "french-iit-prepa",
    "english-isb-licences",
    "arabizi-iit-prepa",
    "tunisian-arabic-iit-prepa",
    "arabizi-isb-licence",
    "arabic-script-isb-licence",
)


async def evaluate_language_and_retrieval(db: Session) -> dict[str, Any]:
    results = []
    for case in CASES:
        started = time.perf_counter()
        detected = detect_language(case["question"], case.get("fallback", "fr"))
        hits = await search_chunk_hits(db, case["question"])
        relevant = any(hit.document.institution == case["institution"] for hit in hits)
        expected_source_rank = next(
            (
                rank
                for rank, hit in enumerate(hits, start=1)
                if hit.document.title == case["expected_source"]
            ),
            None,
        )
        expected_source_retrieved = expected_source_rank is not None
        profile = SimpleNamespace(interests=[], current_level="", goals="", updated_at=None)
        extract_profile_hints(profile, case["question"])
        results.append(
            {
                "id": case["id"],
                "expected_language": case["language"],
                "detected_language": detected,
                "language_match": detected == case["language"],
                "expected_institution": case["institution"],
                "retrieved_institution": relevant,
                "expected_source": case["expected_source"],
                "expected_source_retrieved": expected_source_retrieved,
                "expected_source_rank": expected_source_rank,
                "reciprocal_rank": (
                    round(1 / expected_source_rank, 4)
                    if expected_source_rank is not None
                    else 0.0
                ),
                "retrieved_chunks": [
                    {
                        "document": hit.document.title,
                        "institution": hit.document.institution,
                        "chunk_id": hit.chunk.id,
                        "score": hit.score,
                        "lexical_score": hit.lexical_score,
                        "vector_score": hit.vector_score,
                        "snippet": hit.chunk.content[:160],
                    }
                    for hit in hits
                ],
                "source_titles": [hit.document.title for hit in hits],
                "profile_interests_extracted": profile.interests,
                "latency_ms": round((time.perf_counter() - started) * 1000, 1),
            }
        )
    unanswerable_results = []
    for case in UNANSWERABLE_CASES:
        hits = await search_chunk_hits(db, case["question"])
        unanswerable_results.append(
            {
                "id": case["id"],
                "question": case["question"],
                "passed": not hits,
                "retrieved_sources": [hit.document.title for hit in hits],
            }
        )
    expected_source_recall_at_4 = sum(
        result["expected_source_rank"] is not None
        and result["expected_source_rank"] <= 4
        for result in results
    ) / len(results)
    mean_reciprocal_rank = sum(
        result["reciprocal_rank"] for result in results
    ) / len(results)
    checks = [
        {
            "metric": "language_detection",
            "passed": all(result["language_match"] for result in results),
            "score": sum(result["language_match"] for result in results) / len(results),
        },
        {
            "metric": "institution_retrieval_recall",
            "passed": all(result["retrieved_institution"] for result in results),
            "score": sum(result["retrieved_institution"] for result in results) / len(results),
        },
        {
            "metric": "expected_source_recall",
            "passed": all(result["expected_source_retrieved"] for result in results),
            "score": sum(result["expected_source_retrieved"] for result in results)
            / len(results),
        },
        {
            "metric": "expected_source_recall_at_4",
            "passed": expected_source_recall_at_4 == 1.0,
            "score": round(expected_source_recall_at_4, 4),
        },
        {
            "metric": "mean_reciprocal_rank",
            "passed": all(result["expected_source_retrieved"] for result in results),
            "score": round(mean_reciprocal_rank, 4),
        },
        {
            "metric": "unanswerable_rejection",
            "passed": all(result["passed"] for result in unanswerable_results),
            "score": sum(result["passed"] for result in unanswerable_results)
            / len(unanswerable_results),
        },
    ]
    return {
        "suite": "retrieval smoke tests with recall@4 and MRR; not an academic or model-quality benchmark",
        "cases": results,
        "checks": checks,
        "unanswerable_cases": unanswerable_results,
        "retrieval_metrics": {
            "recall_at_4": round(expected_source_recall_at_4, 4),
            "mrr": round(mean_reciprocal_rank, 4),
            "relevant_source_per_case": 1,
        },
        "limitations": (
            f"{len(CASES)} hand-written routing and retrieval cases and "
            f"{len(UNANSWERABLE_CASES)} unanswerable cases do not establish answer quality, "
            "dialect coverage, admissions accuracy, or fairness. "
            "Load official source material and an academically reviewed evaluation set before "
            "using this for model selection."
        ),
    }


async def compare_configured_models(db: Session, models: list[str]) -> list[dict[str, Any]]:
    comparisons: list[dict[str, Any]] = []
    for model in models[:3]:
        responses = []
        model_cases = [
            case for case in CASES if case["id"] in MODEL_CASE_IDS
        ]
        for case in model_cases:
            hits = await search_chunk_hits(db, case["question"])
            start = time.perf_counter()
            answer = await answer_with_hits(
                case["question"],
                hits,
                case["language"],
                model_override=model,
            )
            responses.append(
                {
                    "case": case["id"],
                    "latency_ms": round((time.perf_counter() - start) * 1000, 1),
                    "cited_sources": "[1]" in answer or "[2]" in answer,
                    "answer_available": bool(answer.strip()),
                    "answer": answer,
                }
            )
        comparisons.append(
            {
                "model": model,
                "responses": responses,
                "summary": {
                    "average_latency_ms": round(
                        sum(response["latency_ms"] for response in responses)
                        / len(responses),
                        1,
                    ),
                    "citation_rate": sum(
                        response["cited_sources"] for response in responses
                    )
                    / len(responses),
                    "answer_availability": sum(
                        response["answer_available"] for response in responses
                    )
                    / len(responses),
                },
            }
        )
    return comparisons
