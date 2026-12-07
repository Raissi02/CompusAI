"""Store consented public admissions, contact, and newsletter requests."""

from alembic import op


revision = "0012_public_submissions"
down_revision = "0011_appointment_slots"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from app.models import PublicSubmission

    PublicSubmission.__table__.create(bind=op.get_bind(), checkfirst=True)


def downgrade() -> None:
    from app.models import PublicSubmission

    PublicSubmission.__table__.drop(bind=op.get_bind(), checkfirst=True)
