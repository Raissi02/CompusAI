"""Publish candidate-bookable interview slots."""

from alembic import op


revision = "0011_appointment_slots"
down_revision = "0010_document_files_audit"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from app.models import AppointmentSlot

    AppointmentSlot.__table__.create(bind=op.get_bind(), checkfirst=True)


def downgrade() -> None:
    from app.models import AppointmentSlot

    AppointmentSlot.__table__.drop(bind=op.get_bind(), checkfirst=True)
