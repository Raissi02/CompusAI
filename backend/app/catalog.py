from __future__ import annotations

import re
import unicodedata
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AdmissionRequirement, Program, Specialty, Subject, TuitionRecord
from app.schemas import ProgramInput


def normalize_catalog_name(value: str) -> tuple[str, str]:
    display_name = " ".join(unicodedata.normalize("NFKC", value).split())
    return display_name, display_name.casefold()


def sync_program_catalog(db: Session, program: Program, payload: ProgramInput) -> None:
    subject_names = [normalize_catalog_name(value) for value in payload.subjects]
    unique_subject_names = list(dict.fromkeys(subject_names))
    subject_keys = [key for _, key in unique_subject_names]
    subjects_by_key = {
        subject.normalized_name: subject
        for subject in db.scalars(
            select(Subject).where(Subject.normalized_name.in_(subject_keys))
        )
    } if subject_keys else {}
    subjects_by_key.update(
        {
            subject.normalized_name: subject
            for subject in db.new
            if isinstance(subject, Subject)
        }
    )

    program.subjects = [name for name, _ in unique_subject_names]
    program.subject_entities = []
    for name, key in unique_subject_names:
        subject = subjects_by_key.get(key)
        if subject is None:
            subject = Subject(name=name, normalized_name=key)
            db.add(subject)
            subjects_by_key[key] = subject
        program.subject_entities.append(subject)

    if payload.specialties is not None:
        specialty_names = [normalize_catalog_name(value) for value in payload.specialties]
        unique_specialty_names = list(dict.fromkeys(specialty_names))
        specialty_keys = [key for _, key in unique_specialty_names]
        specialties_by_key = {
            specialty.normalized_name: specialty
            for specialty in db.scalars(
                select(Specialty).where(
                    Specialty.institution == program.institution,
                    Specialty.normalized_name.in_(specialty_keys),
                )
            )
        } if specialty_keys else {}
        specialties_by_key.update(
            {
                specialty.normalized_name: specialty
                for specialty in db.new
                if isinstance(specialty, Specialty)
                and specialty.institution == program.institution
            }
        )
        program.specialty_entities = []
        for name, key in unique_specialty_names:
            specialty = specialties_by_key.get(key)
            if specialty is None:
                specialty = Specialty(
                    institution=program.institution,
                    name=name,
                    normalized_name=key,
                )
                db.add(specialty)
                specialties_by_key[key] = specialty
            program.specialty_entities.append(specialty)

    if payload.tuition_records is not None:
        program.tuition_records = [
            TuitionRecord(**record.model_dump()) for record in payload.tuition_records
        ]

    if payload.admission_requirements is not None:
        program.admission_requirements = [
            AdmissionRequirement(**record.model_dump())
            for record in payload.admission_requirements
        ]


def seed_legacy_catalogue_drafts(program: Program) -> None:
    if program.prerequisites and program.prerequisites.strip():
        program.admission_requirements.append(
            AdmissionRequirement(
                requirement_type="general",
                description=program.prerequisites,
                status="draft",
                source_url=program.source_url,
            )
        )

    tuition = program.tuition or ""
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
            program.tuition_records.append(
                TuitionRecord(
                    fee_type="tuition",
                    amount=Decimal(match.group(1).replace(",", ".")),
                    currency_code=currency_code,
                    academic_year=None,
                    candidate_category=category,
                    billing_period_months=int(match.group(2)),
                    annual_increase_percent=increase,
                    status="draft",
                    source_url=program.source_url,
                    notes="Imported from legacy text; academic year was not specified.",
                )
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
            program.tuition_records.append(
                TuitionRecord(
                    fee_type="registration",
                    amount=Decimal(amount.replace(",", ".")),
                    currency_code=currency_code,
                    academic_year=None,
                    candidate_category=category,
                    billing_period_months=None,
                    status="draft",
                    source_url=program.source_url,
                    notes="Imported from legacy text; academic year was not specified.",
                )
            )
