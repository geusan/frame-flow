"""Editable library presentation, separate from generated character artifacts."""
from alembic import op
import sqlalchemy as sa

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None


def upgrade():
    if "character_library" in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table(
        "character_library",
        sa.Column("character_id", sa.String(64), sa.ForeignKey("artifacts.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("parent_id", sa.String(64), sa.ForeignKey("artifacts.id", ondelete="SET NULL"), index=True),
        sa.Column("look_name", sa.String(120), nullable=False),
        sa.Column("cover_id", sa.String(64)),
        sa.Column("pinned_ids", sa.JSON(), nullable=False),
    )


def downgrade():
    op.drop_table("character_library")
