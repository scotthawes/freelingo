"""Conjugation drill attempts (per-verb mastery tracking).

Revision ID: 0071_conjugation_attempts
Revises: 0070_journal_entries
"""

import sqlalchemy as sa

from alembic import op

revision = "0071_conjugation_attempts"
down_revision = "0070_journal_entries"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "conjugation_attempts",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "study_plan_id",
            sa.Integer(),
            sa.ForeignKey("study_plans.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("infinitive", sa.Text(), nullable=False),
        sa.Column("tense", sa.String(40), nullable=False),
        sa.Column("person", sa.Integer(), nullable=False),
        sa.Column("correct", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index(
        "ix_conjugation_attempts_user_id", "conjugation_attempts", ["user_id"]
    )


def downgrade() -> None:
    op.drop_table("conjugation_attempts")
