"""Persist editable identity criteria and each look's appearance."""
from alembic import op
import sqlalchemy as sa


revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None


def upgrade():
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("character_library")}
    if "profile" not in columns:
        op.add_column("character_library", sa.Column("profile", sa.JSON(), nullable=False, server_default=sa.text("'{}'")))
    if "look_description" not in columns:
        op.add_column("character_library", sa.Column("look_description", sa.String(800), nullable=False, server_default=""))


def downgrade():
    op.drop_column("character_library", "look_description")
    op.drop_column("character_library", "profile")
