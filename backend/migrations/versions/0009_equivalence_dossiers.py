"""Add human-reviewed equivalence dossiers."""

from alembic import op


revision = "0009_equivalence_dossiers"
down_revision = "0008_agent_safeguards"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from app.models import EquivalenceDossier, EquivalenceDossierSubject

    bind = op.get_bind()
    EquivalenceDossier.__table__.create(bind=bind, checkfirst=True)
    EquivalenceDossierSubject.__table__.create(bind=bind, checkfirst=True)


def downgrade() -> None:
    from app.models import EquivalenceDossier, EquivalenceDossierSubject

    bind = op.get_bind()
    EquivalenceDossierSubject.__table__.drop(bind=bind, checkfirst=True)
    EquivalenceDossier.__table__.drop(bind=bind, checkfirst=True)
