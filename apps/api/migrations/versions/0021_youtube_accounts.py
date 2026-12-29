"""Keep a browser's YouTube grants separate and remember the selected channel."""
from alembic import op
import sqlalchemy as sa

revision = "0021"
down_revision = "0020"
branch_labels = None
depends_on = None


def upgrade():
    columns = sa.inspect(op.get_bind()).get_columns("youtube_sessions")
    if any(column["name"] == "browser_id" for column in columns):
        return
    op.add_column("youtube_sessions", sa.Column("browser_id", sa.String(64)))
    op.add_column("youtube_sessions", sa.Column("selected_at", sa.DateTime(timezone=True)))
    op.execute("UPDATE youtube_sessions SET browser_id = id, selected_at = created_at")
    with op.batch_alter_table("youtube_sessions") as batch:
        batch.alter_column("browser_id", existing_type=sa.String(64), nullable=False)
        batch.alter_column("selected_at", existing_type=sa.DateTime(timezone=True), nullable=False)
        batch.create_index("ix_youtube_sessions_browser_id", ["browser_id"])


def downgrade():
    # Only the original single-session cookie can be used by the old schema.
    op.execute("DELETE FROM youtube_sessions WHERE id <> browser_id")
    with op.batch_alter_table("youtube_sessions") as batch:
        batch.drop_index("ix_youtube_sessions_browser_id")
        batch.drop_column("selected_at")
        batch.drop_column("browser_id")
