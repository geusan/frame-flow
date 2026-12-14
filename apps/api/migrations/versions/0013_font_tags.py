"""Mutable search tags, independent of immutable font files and snapshots."""
from alembic import op
import sqlalchemy as sa

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade():
    if "tags_json" not in {column["name"] for column in sa.inspect(op.get_bind()).get_columns("fonts")}:
        op.add_column("fonts", sa.Column("tags_json", sa.JSON(), nullable=False, server_default="[]"))


def downgrade():
    op.drop_column("fonts", "tags_json")
