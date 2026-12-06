"""Add authenticated chat rate limits and agent policy audit history."""

from alembic import op
import sqlalchemy as sa


revision = "0008_agent_safeguards"
down_revision = "0007_agent_policy"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    user_columns = {column["name"] for column in inspector.get_columns("users")}
    if "window_started_at" not in user_columns or "window_count" not in user_columns:
        with op.batch_alter_table("users") as batch:
            if "window_started_at" not in user_columns:
                batch.add_column(
                    sa.Column(
                        "window_started_at",
                        sa.DateTime(timezone=True),
                        nullable=False,
                        server_default=sa.func.now(),
                    )
                )
            if "window_count" not in user_columns:
                batch.add_column(
                    sa.Column(
                        "window_count",
                        sa.Integer(),
                        nullable=False,
                        server_default="0",
                    )
                )

    from app.models import AgentPolicyAuditEntry

    AgentPolicyAuditEntry.__table__.create(bind=bind, checkfirst=True)


def downgrade() -> None:
    from app.models import AgentPolicyAuditEntry

    AgentPolicyAuditEntry.__table__.drop(bind=op.get_bind(), checkfirst=True)
    inspector = sa.inspect(op.get_bind())
    columns = {column["name"] for column in inspector.get_columns("users")}
    if "window_started_at" in columns or "window_count" in columns:
        with op.batch_alter_table("users") as batch:
            if "window_count" in columns:
                batch.drop_column("window_count")
            if "window_started_at" in columns:
                batch.drop_column("window_started_at")
