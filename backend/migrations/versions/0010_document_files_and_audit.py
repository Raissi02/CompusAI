"""Store uploaded source files and field-level document audit events."""

from alembic import op


revision = "0010_document_files_audit"
down_revision = "0009_equivalence_dossiers"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from app.models import DocumentAuditLog, KnowledgeDocumentFile

    bind = op.get_bind()
    KnowledgeDocumentFile.__table__.create(bind=bind, checkfirst=True)
    DocumentAuditLog.__table__.create(bind=bind, checkfirst=True)


def downgrade() -> None:
    from app.models import DocumentAuditLog, KnowledgeDocumentFile

    bind = op.get_bind()
    DocumentAuditLog.__table__.drop(bind=bind, checkfirst=True)
    KnowledgeDocumentFile.__table__.drop(bind=bind, checkfirst=True)
