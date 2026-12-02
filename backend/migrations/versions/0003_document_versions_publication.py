"""Add document publication/versioning and sync job tracking.

Idempotent because 0001 builds the schema from the current models (create_all):
on a fresh database these columns/tables may already exist, while on a database
upgraded from the previous schema they are missing.
"""

from alembic import op
import sqlalchemy as sa

revision = "0003_document_versions_publication"
down_revision = "0002_document_chunks"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    if "programs" in tables:
        columns = {column["name"] for column in inspector.get_columns("programs")}
        indexes = {index["name"] for index in inspector.get_indexes("programs")}
        with op.batch_alter_table("programs") as batch:
            if "status" not in columns:
                batch.add_column(
                    sa.Column("status", sa.String(24), nullable=False, server_default="published")
                )
            if "valid_until" not in columns:
                batch.add_column(sa.Column("valid_until", sa.DateTime(timezone=True), nullable=True))
            if "ix_programs_status" not in indexes:
                batch.create_index("ix_programs_status", ["status"])

    if "knowledge_documents" in tables:
        columns = {column["name"] for column in inspector.get_columns("knowledge_documents")}
        indexes = {index["name"] for index in inspector.get_indexes("knowledge_documents")}
        foreign_key_columns = {
            tuple(foreign_key["constrained_columns"])
            for foreign_key in inspector.get_foreign_keys("knowledge_documents")
        }
        with op.batch_alter_table("knowledge_documents") as batch:
            if "category" not in columns:
                batch.add_column(
                    sa.Column("category", sa.String(80), nullable=False, server_default="")
                )
            if "program_id" not in columns:
                batch.add_column(sa.Column("program_id", sa.Integer(), nullable=True))
            if "version" not in columns:
                batch.add_column(
                    sa.Column("version", sa.Integer(), nullable=False, server_default="1")
                )
            if "status" not in columns:
                batch.add_column(
                    sa.Column("status", sa.String(24), nullable=False, server_default="published")
                )
            if "published_at" not in columns:
                batch.add_column(sa.Column("published_at", sa.DateTime(timezone=True), nullable=True))
            if "valid_until" not in columns:
                batch.add_column(sa.Column("valid_until", sa.DateTime(timezone=True), nullable=True))
            if "ix_knowledge_documents_status" not in indexes:
                batch.create_index("ix_knowledge_documents_status", ["status"])
            if ("program_id",) not in foreign_key_columns:
                batch.create_foreign_key(
                    "fk_knowledge_documents_program_id",
                    "programs",
                    ["program_id"],
                    ["id"],
                    ondelete="SET NULL",
                )

    from app.models import DocumentSyncJob, DocumentVersion

    DocumentVersion.__table__.create(bind=bind, checkfirst=True)
    DocumentSyncJob.__table__.create(bind=bind, checkfirst=True)


def downgrade() -> None:
    from app.models import DocumentSyncJob, DocumentVersion

    DocumentSyncJob.__table__.drop(bind=op.get_bind(), checkfirst=True)
    DocumentVersion.__table__.drop(bind=op.get_bind(), checkfirst=True)

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    if "knowledge_documents" in tables:
        columns = {column["name"] for column in inspector.get_columns("knowledge_documents")}
        with op.batch_alter_table("knowledge_documents") as batch:
            if "program_id" in columns:
                batch.drop_constraint("fk_knowledge_documents_program_id", type_="foreignkey")
            if "ix_knowledge_documents_status" in {
                index["name"] for index in inspector.get_indexes("knowledge_documents")
            }:
                batch.drop_index("ix_knowledge_documents_status")
            for name in ("valid_until", "published_at", "status", "version", "program_id", "category"):
                if name in columns:
                    batch.drop_column(name)

    if "programs" in tables:
        columns = {column["name"] for column in inspector.get_columns("programs")}
        with op.batch_alter_table("programs") as batch:
            if "ix_programs_status" in {
                index["name"] for index in inspector.get_indexes("programs")
            }:
                batch.drop_index("ix_programs_status")
            for name in ("valid_until", "status"):
                if name in columns:
                    batch.drop_column(name)
