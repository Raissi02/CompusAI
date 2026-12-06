"""Add persistent agent tool and institution policy."""

from alembic import op


revision = "0007_agent_policy"
down_revision = "0006_orient_profile"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from app.models import AgentPolicy

    AgentPolicy.__table__.create(bind=op.get_bind(), checkfirst=True)


def downgrade() -> None:
    from app.models import AgentPolicy

    AgentPolicy.__table__.drop(bind=op.get_bind(), checkfirst=True)
