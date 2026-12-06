"""Add diploma to the candidate orientation profile."""

from alembic import op
import sqlalchemy as sa


revision = "0006_orient_profile"
down_revision = "0005_preregistration_drafts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "candidate_profiles",
        sa.Column("diploma", sa.String(length=120), server_default="", nullable=False),
    )


def downgrade() -> None:
    op.drop_column("candidate_profiles", "diploma")
