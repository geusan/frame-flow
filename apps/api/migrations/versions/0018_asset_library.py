"""Asset organization lives outside immutable artifacts and execution snapshots."""
from alembic import op
import sqlalchemy as sa

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None


def upgrade():
    tables = set(sa.inspect(op.get_bind()).get_table_names())
    if "asset_library_stacks" not in tables:
        op.create_table("asset_library_stacks",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("created_at", sa.DateTime(timezone=True)),
            sa.Column("name", sa.String(160), nullable=False),
            sa.Column("kind", sa.String(16), nullable=False))
    if "asset_library" not in tables:
        op.create_table("asset_library",
            sa.Column("artifact_id", sa.String(64), sa.ForeignKey("artifacts.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("title", sa.String(240)),
            sa.Column("role", sa.String(24), index=True),
            sa.Column("extent", sa.String(24), index=True),
            sa.Column("preferred", sa.Boolean(), nullable=False, index=True),
            sa.Column("archived", sa.Boolean(), nullable=False, index=True),
            sa.Column("reviewed", sa.Boolean(), nullable=False),
            sa.Column("stack_id", sa.String(64), sa.ForeignKey("asset_library_stacks.id", ondelete="SET NULL"), index=True),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False))
    if "asset_library_tags" not in tables:
        op.create_table("asset_library_tags",
            sa.Column("artifact_id", sa.String(64), sa.ForeignKey("artifacts.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("tag", sa.String(64), primary_key=True, index=True))
    if "asset_library_collections" not in tables:
        op.create_table("asset_library_collections",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("created_at", sa.DateTime(timezone=True)),
            sa.Column("name", sa.String(120), nullable=False),
            sa.Column("filters_json", sa.JSON()))
    if "asset_library_collection_members" not in tables:
        op.create_table("asset_library_collection_members",
            sa.Column("collection_id", sa.String(64), sa.ForeignKey("asset_library_collections.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("artifact_id", sa.String(64), sa.ForeignKey("artifacts.id", ondelete="CASCADE"), primary_key=True, index=True))


def downgrade():
    for table in ("asset_library_collection_members", "asset_library_collections", "asset_library_tags", "asset_library", "asset_library_stacks"):
        op.drop_table(table)
