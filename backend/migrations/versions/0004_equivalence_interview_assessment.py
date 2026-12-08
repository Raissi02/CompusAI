"""Add equivalence dossiers and structured interview assessments."""

from alembic import op

revision = "0004_equivalence_interview_assessment"
down_revision = "0003_document_versions_publication"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from app.models import EquivalenceDossier, InterviewAssessment

    EquivalenceDossier.__table__.create(bind=op.get_bind(), checkfirst=True)
    InterviewAssessment.__table__.create(bind=op.get_bind(), checkfirst=True)


def downgrade() -> None:
    from app.models import EquivalenceDossier, InterviewAssessment

    InterviewAssessment.__table__.drop(bind=op.get_bind(), checkfirst=True)
    EquivalenceDossier.__table__.drop(bind=op.get_bind(), checkfirst=True)
