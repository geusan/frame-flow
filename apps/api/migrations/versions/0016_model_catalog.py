"""Database-owned model catalog; fixtures only initialize an unseeded database."""
from alembic import op
import sqlalchemy as sa

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    if "model_catalog" not in sa.inspect(bind).get_table_names():
        op.create_table("model_catalog",
            sa.Column("logical_alias", sa.String(128), primary_key=True),
            sa.Column("exact_model_id", sa.String(255), nullable=False, index=True),
            sa.Column("provider_key", sa.String(32), nullable=False, index=True),
            sa.Column("modality", sa.String(32), nullable=False),
            sa.Column("enabled", sa.Boolean(), nullable=False),
            sa.Column("source", sa.String(32), nullable=False),
            sa.Column("sort_order", sa.Integer(), nullable=False),
            sa.Column("properties", sa.JSON(), nullable=False),
            sa.Column("pricing", sa.JSON(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    if "model_catalog_seeds" not in sa.inspect(bind).get_table_names():
        op.create_table("model_catalog_seeds",
            sa.Column("key", sa.String(64), primary_key=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))


def downgrade():
    op.drop_table("model_catalog_seeds")
    op.drop_table("model_catalog")
