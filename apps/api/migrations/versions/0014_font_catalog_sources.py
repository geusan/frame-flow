"""Remember all catalog selections that resolve to one deduplicated font file."""
from alembic import op
import sqlalchemy as sa

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade():
    if "catalog_sources_json" not in {column["name"] for column in sa.inspect(op.get_bind()).get_columns("fonts")}:
        op.add_column("fonts", sa.Column("catalog_sources_json", sa.JSON(), nullable=False, server_default="[]"))


def downgrade():
    op.drop_column("fonts", "catalog_sources_json")
