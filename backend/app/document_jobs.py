from __future__ import annotations

import asyncio
import logging
from datetime import timedelta

import httpx
from sqlalchemy import and_, or_, select, update

from app.database import SessionLocal
from app.models import DocumentAuditLog, DocumentSyncJob, KnowledgeDocument, utc_now
from app.rag import embed, ensure_document_chunks


logger = logging.getLogger(__name__)
MAX_DOCUMENT_SYNC_ATTEMPTS = 3
DOCUMENT_SYNC_POLL_SECONDS = 0.5
STALE_RUNNING_JOB_AFTER = timedelta(minutes=15)
RETRY_DELAYS = {
    1: timedelta(seconds=2),
    2: timedelta(seconds=10),
}


def _claim_document_job(job_id: int | None = None) -> int | None:
    now = utc_now()
    with SessionLocal() as db:
        db.execute(
            update(DocumentSyncJob)
            .where(
                DocumentSyncJob.status == "running",
                DocumentSyncJob.updated_at < now - STALE_RUNNING_JOB_AFTER,
            )
            .values(status="pending", updated_at=now)
        )
        eligible_failed = [
            and_(
                DocumentSyncJob.status == "failed",
                DocumentSyncJob.attempts == attempts,
                DocumentSyncJob.updated_at <= now - delay,
            )
            for attempts, delay in RETRY_DELAYS.items()
        ]
        eligible = or_(
            DocumentSyncJob.status == "pending",
            *eligible_failed,
        )
        statement = select(DocumentSyncJob).where(eligible)
        if job_id is not None:
            statement = statement.where(DocumentSyncJob.id == job_id)
        candidate = db.scalar(
            statement.order_by(DocumentSyncJob.created_at, DocumentSyncJob.id).limit(1)
        )
        if candidate is None or candidate.attempts >= MAX_DOCUMENT_SYNC_ATTEMPTS:
            db.commit()
            return None

        claimed_id = db.execute(
            update(DocumentSyncJob)
            .where(
                DocumentSyncJob.id == candidate.id,
                DocumentSyncJob.status == candidate.status,
                DocumentSyncJob.attempts == candidate.attempts,
            )
            .values(
                status="running",
                attempts=candidate.attempts + 1,
                error="",
                updated_at=now,
            )
            .returning(DocumentSyncJob.id)
        ).scalar_one_or_none()
        db.commit()
        return claimed_id


async def _process_claimed_document_job(job_id: int) -> None:
    with SessionLocal() as db:
        job = db.get(DocumentSyncJob, job_id)
        if job is None or job.status != "running":
            return
        _, separator, requested_status = job.action.partition(":")
        try:
            document = db.get(KnowledgeDocument, job.document_id) if job.document_id else None
            if document is None:
                raise ValueError("The source document no longer exists.")
            previous_status = document.status
            document.embedding = await embed(f"{document.title}\n{document.content}")
            chunk_count = await ensure_document_chunks(db, document)
            document.updated_at = utc_now()
            if separator and requested_status:
                document.status = requested_status
                document.published_at = (
                    utc_now() if requested_status == "published" else None
                )
            if document.status != previous_status:
                db.add(
                    DocumentAuditLog(
                        document_id=document.id,
                        object_title=document.title,
                        actor_id=None,
                        action="index_complete",
                        changes={
                            "status": {
                                "old": previous_status,
                                "new": document.status,
                            }
                        },
                    )
                )
            job.status = "done"
            job.chunks = chunk_count
            job.error = ""
            job.updated_at = utc_now()
            db.commit()
        except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError) as error:
            db.rollback()
            failed_job = db.get(DocumentSyncJob, job_id)
            if failed_job is None:
                raise RuntimeError(f"Document sync job {job_id} disappeared.") from error
            failed_job.status = "failed"
            failed_job.error = str(error)
            failed_job.updated_at = utc_now()
            db.commit()
            logger.exception(
                "Document sync job %s failed on attempt %s.",
                job_id,
                failed_job.attempts,
            )


async def process_document_job(job_id: int) -> bool:
    claimed_id = _claim_document_job(job_id)
    if claimed_id is None:
        return False
    await _process_claimed_document_job(claimed_id)
    return True


async def run_document_sync_worker() -> None:
    while True:
        job_id = _claim_document_job()
        if job_id is None:
            await asyncio.sleep(DOCUMENT_SYNC_POLL_SECONDS)
            continue
        await _process_claimed_document_job(job_id)
