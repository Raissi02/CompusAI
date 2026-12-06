"""Allow pre-registration drafts without recorded consent."""

from alembic import op
import sqlalchemy as sa


revision = "0005_preregistration_drafts"
down_revision = "0004_structured_catalogue"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    columns = {column["name"]: column for column in inspector.get_columns("pre_registrations")}
    if "consent_at" in columns and not columns["consent_at"]["nullable"]:
        with op.batch_alter_table("pre_registrations") as batch:
            batch.alter_column(
                "consent_at",
                existing_type=sa.DateTime(timezone=True),
                nullable=True,
            )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    columns = {column["name"]: column for column in inspector.get_columns("pre_registrations")}
    if "consent_at" not in columns or not columns["consent_at"]["nullable"]:
        return
    draft_count = bind.execute(
        sa.text(
            "SELECT count(*) FROM pre_registrations "
            "WHERE status = 'draft' AND consent_at IS NULL"
        )
    ).scalar_one()
    if draft_count:
        raise RuntimeError(
            "Cannot downgrade while pre-registration drafts without consent exist."
        )
    with op.batch_alter_table("pre_registrations") as batch:
        batch.alter_column(
            "consent_at",
            existing_type=sa.DateTime(timezone=True),
            nullable=False,
        )
