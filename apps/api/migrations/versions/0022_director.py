"""Project memory and idempotent authoring orders."""

import sqlalchemy as sa
from alembic import op

revision = "0022"
down_revision = "0021"
branch_labels = None
depends_on = None


def identity():
    return [
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    ]


def upgrade():
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("director_projects"):
        op.create_table(
            "director_projects",
            *identity(),
            sa.Column("name", sa.String(100), nullable=False),
            sa.Column("prompt", sa.Text(), nullable=False),
            sa.Column("model_alias", sa.String(128), nullable=False),
            sa.Column("revision", sa.Integer(), nullable=False),
            sa.Column(
                "workflow_id", sa.String(64), sa.ForeignKey("workflow_definitions.id")
            ),
            sa.Column("references", sa.JSON(), nullable=False),
            sa.Column("rules", sa.JSON(), nullable=False),
            sa.Column("active_job_id", sa.String(64)),
        )
    if not inspector.has_table("director_jobs"):
        op.create_table(
            "director_jobs",
            *identity(),
            sa.Column(
                "project_id",
                sa.String(64),
                sa.ForeignKey("director_projects.id"),
                index=True,
                nullable=False,
            ),
            sa.Column("request_id", sa.String(64), nullable=False),
            sa.Column("kind", sa.String(16), nullable=False),
            sa.Column("state", sa.String(32), nullable=False),
            sa.Column("order", sa.JSON(), nullable=False),
            sa.Column("snapshot", sa.JSON(), nullable=False),
            sa.Column("summary", sa.Text(), nullable=False),
            sa.Column("episodes", sa.JSON(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint("project_id", "request_id", name="uq_director_request"),
        )


def downgrade():
    op.drop_table("director_jobs")
    op.drop_table("director_projects")
