"""Add structured programme subjects, specialties, tuition, and admission data."""

import json
import re
import unicodedata
from datetime import datetime, timezone
from decimal import Decimal

from alembic import op
import sqlalchemy as sa


revision = "0004_structured_catalogue"
down_revision = "0003_doc_versions_pub"
branch_labels = None
depends_on = None


def _create_tables_if_missing() -> None:
    bind = op.get_bind()
    tables = set(sa.inspect(bind).get_table_names())

    if "subjects" not in tables:
        op.create_table(
            "subjects",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("name", sa.String(160), nullable=False),
            sa.Column("normalized_name", sa.String(200), nullable=False),
            sa.UniqueConstraint("normalized_name", name="uq_subjects_normalized_name"),
        )

    if "specialties" not in tables:
        op.create_table(
            "specialties",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("institution", sa.String(16), nullable=False),
            sa.Column("name", sa.String(160), nullable=False),
            sa.Column("normalized_name", sa.String(200), nullable=False),
            sa.UniqueConstraint(
                "institution",
                "normalized_name",
                name="uq_specialties_institution_normalized_name",
            ),
        )

    tables = set(sa.inspect(bind).get_table_names())
    if "program_subject_links" not in tables:
        op.create_table(
            "program_subject_links",
            sa.Column(
                "program_id",
                sa.Integer(),
                sa.ForeignKey("programs.id", ondelete="CASCADE"),
                primary_key=True,
            ),
            sa.Column(
                "subject_id",
                sa.Integer(),
                sa.ForeignKey("subjects.id", ondelete="CASCADE"),
                primary_key=True,
            ),
        )

    if "program_specialty_links" not in tables:
        op.create_table(
            "program_specialty_links",
            sa.Column(
                "program_id",
                sa.Integer(),
                sa.ForeignKey("programs.id", ondelete="CASCADE"),
                primary_key=True,
            ),
            sa.Column(
                "specialty_id",
                sa.Integer(),
                sa.ForeignKey("specialties.id", ondelete="CASCADE"),
                primary_key=True,
            ),
        )

    tables = set(sa.inspect(bind).get_table_names())
    if "tuition_records" not in tables:
        op.create_table(
            "tuition_records",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "program_id",
                sa.Integer(),
                sa.ForeignKey("programs.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("fee_type", sa.String(24), nullable=False),
            sa.Column("amount", sa.Numeric(12, 2), nullable=False),
            sa.Column("currency_code", sa.String(3), nullable=False),
            sa.Column("academic_year", sa.String(32), nullable=True),
            sa.Column("candidate_category", sa.String(80), nullable=True),
            sa.Column("billing_period_months", sa.Integer(), nullable=True),
            sa.Column("annual_increase_percent", sa.Numeric(5, 2), nullable=True),
            sa.Column("status", sa.String(24), nullable=False, server_default="draft"),
            sa.Column("source_url", sa.String(1000), nullable=True),
            sa.Column("notes", sa.Text(), nullable=False, server_default=""),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.UniqueConstraint(
                "program_id",
                "fee_type",
                "academic_year",
                "candidate_category",
                "amount",
                "currency_code",
                name="uq_tuition_record_scope",
            ),
        )

    if "admission_requirements" not in tables:
        op.create_table(
            "admission_requirements",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "program_id",
                sa.Integer(),
                sa.ForeignKey("programs.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("requirement_type", sa.String(24), nullable=False, server_default="general"),
            sa.Column("description", sa.Text(), nullable=False),
            sa.Column("academic_year", sa.String(32), nullable=True),
            sa.Column("candidate_category", sa.String(80), nullable=True),
            sa.Column("status", sa.String(24), nullable=False, server_default="draft"),
            sa.Column("source_url", sa.String(1000), nullable=True),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
        )

    indexes = {
        index["name"]
        for table_name in (
            "specialties",
            "tuition_records",
            "admission_requirements",
        )
        for index in sa.inspect(bind).get_indexes(table_name)
    }
    for table_name, index_name, columns in (
        ("specialties", "ix_specialties_institution", ["institution"]),
        ("tuition_records", "ix_tuition_records_program_id", ["program_id"]),
        ("tuition_records", "ix_tuition_records_status", ["status"]),
        ("admission_requirements", "ix_admission_requirements_program_id", ["program_id"]),
        ("admission_requirements", "ix_admission_requirements_status", ["status"]),
    ):
        if index_name not in indexes:
            op.create_index(index_name, table_name, columns)


def _normalize_name(value: str) -> tuple[str, str]:
    name = " ".join(unicodedata.normalize("NFKC", value).split())
    return name, name.casefold()


def _backfill_subjects(bind) -> None:
    programs = sa.table(
        "programs",
        sa.column("id", sa.Integer),
        sa.column("subjects", sa.JSON),
    )
    subjects = sa.table(
        "subjects",
        sa.column("id", sa.Integer),
        sa.column("name", sa.String),
        sa.column("normalized_name", sa.String),
    )
    links = sa.table(
        "program_subject_links",
        sa.column("program_id", sa.Integer),
        sa.column("subject_id", sa.Integer),
    )

    for program_id, raw_subjects in bind.execute(
        sa.select(programs.c.id, programs.c.subjects)
    ):
        if isinstance(raw_subjects, str):
            try:
                raw_subjects = json.loads(raw_subjects)
            except json.JSONDecodeError:
                continue
        if not isinstance(raw_subjects, list):
            continue
        for raw_name in raw_subjects:
            if not isinstance(raw_name, str) or not raw_name.strip():
                continue
            name, key = _normalize_name(raw_name)
            subject_id = bind.scalar(
                sa.select(subjects.c.id).where(subjects.c.normalized_name == key)
            )
            if subject_id is None:
                subject_id = bind.scalar(
                    subjects.insert()
                    .values(name=name, normalized_name=key)
                    .returning(subjects.c.id)
                )
            link_exists = bind.scalar(
                sa.select(links.c.program_id).where(
                    links.c.program_id == program_id,
                    links.c.subject_id == subject_id,
                )
            )
            if link_exists is None:
                bind.execute(
                    links.insert().values(program_id=program_id, subject_id=subject_id)
                )


def _backfill_legacy_rules(bind) -> None:
    programs = sa.table(
        "programs",
        sa.column("id", sa.Integer),
        sa.column("prerequisites", sa.Text),
        sa.column("tuition", sa.Text),
        sa.column("source_url", sa.String),
    )
    requirements = sa.table(
        "admission_requirements",
        sa.column("program_id", sa.Integer),
        sa.column("requirement_type", sa.String),
        sa.column("description", sa.Text),
        sa.column("academic_year", sa.String),
        sa.column("candidate_category", sa.String),
        sa.column("status", sa.String),
        sa.column("source_url", sa.String),
        sa.column("updated_at", sa.DateTime(timezone=True)),
    )
    tuition_records = sa.table(
        "tuition_records",
        sa.column("program_id", sa.Integer),
        sa.column("fee_type", sa.String),
        sa.column("amount", sa.Numeric),
        sa.column("currency_code", sa.String),
        sa.column("academic_year", sa.String),
        sa.column("candidate_category", sa.String),
        sa.column("billing_period_months", sa.Integer),
        sa.column("annual_increase_percent", sa.Numeric),
        sa.column("status", sa.String),
        sa.column("source_url", sa.String),
        sa.column("notes", sa.Text),
        sa.column("updated_at", sa.DateTime(timezone=True)),
    )
    now = datetime.now(timezone.utc)

    for program_id, prerequisites, tuition, source_url in bind.execute(
        sa.select(
            programs.c.id,
            programs.c.prerequisites,
            programs.c.tuition,
            programs.c.source_url,
        )
    ):
        if prerequisites and prerequisites.strip():
            exists = bind.scalar(
                sa.select(requirements.c.program_id).where(
                    requirements.c.program_id == program_id,
                    requirements.c.description == prerequisites,
                )
            )
            if exists is None:
                bind.execute(
                    requirements.insert().values(
                        program_id=program_id,
                        requirement_type="general",
                        description=prerequisites,
                        academic_year=None,
                        candidate_category=None,
                        status="draft",
                        source_url=source_url,
                        updated_at=now,
                    )
                )

        if not tuition:
            continue
        increase_match = re.search(
            r"majoration de\s+(\d+(?:[.,]\d+)?)\s*%\s*par an",
            tuition,
            re.IGNORECASE,
        )
        increase = (
            Decimal(increase_match.group(1).replace(",", "."))
            if increase_match
            else None
        )
        for category, currency_code, currency_pattern, category_pattern in (
            ("Tunisian", "TND", r"DT", r" tunisiens"),
            ("International", "EUR", r"€", r" internationaux"),
        ):
            match = re.search(
                rf"(\d+(?:[.,]\d+)?)\s*{currency_pattern}\s*/\s*(\d+)\s*mois"
                rf"\s*\(étudiants{category_pattern}\)",
                tuition,
                re.IGNORECASE,
            )
            if match:
                _insert_legacy_rate(
                    bind,
                    tuition_records,
                    program_id,
                    "tuition",
                    Decimal(match.group(1).replace(",", ".")),
                    currency_code,
                    category,
                    int(match.group(2)),
                    increase,
                    source_url,
                    now,
                )

        registration_match = re.search(
            r"frais d'inscription de\s+(\d+(?:[.,]\d+)?)\s*DT\s*/\s*"
            r"(\d+(?:[.,]\d+)?)\s*€",
            tuition,
            re.IGNORECASE,
        )
        if registration_match:
            for amount, currency_code, category in (
                (registration_match.group(1), "TND", "Tunisian"),
                (registration_match.group(2), "EUR", "International"),
            ):
                _insert_legacy_rate(
                    bind,
                    tuition_records,
                    program_id,
                    "registration",
                    Decimal(amount.replace(",", ".")),
                    currency_code,
                    category,
                    None,
                    None,
                    source_url,
                    now,
                )


def _insert_legacy_rate(
    bind,
    table,
    program_id,
    fee_type,
    amount,
    currency_code,
    category,
    billing_period_months,
    annual_increase_percent,
    source_url,
    now,
) -> None:
    exists = bind.scalar(
        sa.select(table.c.program_id).where(
            table.c.program_id == program_id,
            table.c.fee_type == fee_type,
            table.c.academic_year.is_(None),
            table.c.candidate_category == category,
            table.c.amount == amount,
            table.c.currency_code == currency_code,
        )
    )
    if exists is None:
        bind.execute(
            table.insert().values(
                program_id=program_id,
                fee_type=fee_type,
                amount=amount,
                currency_code=currency_code,
                academic_year=None,
                candidate_category=category,
                billing_period_months=billing_period_months,
                annual_increase_percent=annual_increase_percent,
                status="draft",
                source_url=source_url,
                notes="Imported from legacy text; academic year was not specified.",
                updated_at=now,
            )
        )


def upgrade() -> None:
    _create_tables_if_missing()
    bind = op.get_bind()
    tables = set(sa.inspect(bind).get_table_names())
    if {"programs", "program_subject_links", "subjects"}.issubset(tables):
        _backfill_subjects(bind)
    if {"programs", "admission_requirements", "tuition_records"}.issubset(tables):
        _backfill_legacy_rules(bind)


def downgrade() -> None:
    bind = op.get_bind()
    tables = set(sa.inspect(bind).get_table_names())
    for table in (
        "admission_requirements",
        "tuition_records",
        "program_specialty_links",
        "program_subject_links",
        "specialties",
        "subjects",
    ):
        if table in tables:
            op.drop_table(table)
