"""Browser-scoped YouTube OAuth credentials."""
from alembic import op
import sqlalchemy as sa

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade():
    if not sa.inspect(op.get_bind()).has_table("youtube_sessions"):
        op.create_table(
            "youtube_sessions",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("encrypted_credentials", sa.Text(), nullable=False),
        )


def downgrade():
    op.drop_table("youtube_sessions")
