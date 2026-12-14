"""Computed font language coverage, separate from file/render snapshots."""
from alembic import op
import sqlalchemy as sa

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade():
    if "language_support_json" not in {column["name"] for column in sa.inspect(op.get_bind()).get_columns("fonts")}:
        op.add_column("fonts", sa.Column("language_support_json", sa.JSON(), nullable=False, server_default="{}"))


def downgrade():
    op.drop_column("fonts", "language_support_json")
