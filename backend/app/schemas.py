from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any, Literal
import unicodedata

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    field_validator,
    model_validator,
)


Role = Literal["candidate", "academic_iit", "academic_isb", "interviewer", "director", "admin"]
AgentToolName = Literal["search_programs", "search_official_sources"]
InstitutionName = Literal["IIT", "ISB"]


class RegisterRequest(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class AgentPolicyInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    enabled_tools: list[AgentToolName] = Field(max_length=2)
    allowed_institutions: list[InstitutionName] = Field(max_length=2)

    @field_validator("enabled_tools", "allowed_institutions")
    @classmethod
    def reject_duplicate_policy_values(cls, values: list[str]) -> list[str]:
        if len(values) != len(set(values)):
            raise ValueError("Policy values must not contain duplicates.")
        return values


class AgentPolicyResponse(AgentPolicyInput):
    updated_at: datetime | None = None
    updated_by_user_id: int | None = None


class GuestMessageInput(BaseModel):
    content: str = Field(min_length=1, max_length=5000)


class CreateUserRequest(RegisterRequest):
    role: Role
    institution: Literal["IIT", "ISB"] | None = None


class ProfileUpdate(BaseModel):
    preferred_language: str | None = Field(default=None, max_length=32)
    diploma: str | None = Field(default=None, max_length=120)
    current_level: str | None = Field(default=None, max_length=120)
    grades: dict[str, Any] | None = None
    interests: list[str] | None = Field(default=None, max_length=20)
    goals: str | None = Field(default=None, max_length=2000)
    constraints: str | None = Field(default=None, max_length=1000)

    @field_validator("diploma")
    @classmethod
    def trim_diploma(cls, value: str | None) -> str | None:
        return value.strip() if value is not None else None


class TuitionRecordInput(BaseModel):
    fee_type: Literal["tuition", "registration", "other"] = "tuition"
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    currency_code: str = Field(min_length=3, max_length=3)
    academic_year: str | None = Field(default=None, max_length=32)
    candidate_category: str | None = Field(default=None, max_length=80)
    billing_period_months: int | None = Field(default=None, ge=1, le=24)
    annual_increase_percent: Decimal | None = Field(
        default=None, ge=0, le=100, max_digits=5, decimal_places=2
    )
    status: Literal["draft", "published", "archived"] = "draft"
    source_url: str | None = Field(default=None, max_length=1000)
    notes: str = Field(default="", max_length=1000)

    @field_validator("currency_code")
    @classmethod
    def normalize_currency_code(cls, value: str) -> str:
        normalized = value.strip().upper()
        if not normalized.isascii() or not normalized.isalpha():
            raise ValueError("Currency code must contain three letters.")
        return normalized

    @field_validator("academic_year", "candidate_category", "source_url")
    @classmethod
    def trim_optional_fields(cls, value: str | None) -> str | None:
        normalized = value.strip() if value is not None else None
        return normalized or None

    @model_validator(mode="after")
    def require_scope_for_published_rate(self) -> "TuitionRecordInput":
        if self.status == "published" and not (
            self.academic_year and self.candidate_category
        ):
            raise ValueError(
                "Published tuition records require an academic year and candidate category."
            )
        return self


class AdmissionRequirementInput(BaseModel):
    requirement_type: Literal[
        "general", "diploma", "subject", "language", "document", "selection", "other"
    ] = "general"
    description: str = Field(min_length=1, max_length=4000)
    academic_year: str | None = Field(default=None, max_length=32)
    candidate_category: str | None = Field(default=None, max_length=80)
    status: Literal["draft", "published", "archived"] = "draft"
    source_url: str | None = Field(default=None, max_length=1000)

    @field_validator("description")
    @classmethod
    def trim_description(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Requirement descriptions cannot be blank.")
        return normalized

    @field_validator("academic_year", "candidate_category", "source_url")
    @classmethod
    def trim_optional_fields(cls, value: str | None) -> str | None:
        normalized = value.strip() if value is not None else None
        return normalized or None

    @model_validator(mode="after")
    def require_scope_for_published_requirement(self) -> "AdmissionRequirementInput":
        if self.status == "published" and not (
            self.academic_year and self.candidate_category
        ):
            raise ValueError(
                "Published admission requirements require an academic year and candidate category."
            )
        return self


class ProgramInput(BaseModel):
    code: str = Field(min_length=2, max_length=40)
    institution: Literal["IIT", "ISB"]
    title: str = Field(min_length=2, max_length=180)
    level: str = Field(min_length=2, max_length=80)
    summary: str = Field(default="", max_length=8000)
    duration: str = Field(default="", max_length=100)
    prerequisites: str = Field(default="", max_length=4000)
    tuition: str = Field(default="", max_length=1000)
    subjects: list[str] = Field(default_factory=list, max_length=40)
    specialties: list[str] | None = Field(default=None, max_length=40)
    tuition_records: list[TuitionRecordInput] | None = Field(default=None, max_length=50)
    admission_requirements: list[AdmissionRequirementInput] | None = Field(
        default=None, max_length=50
    )
    careers: list[str] = Field(default_factory=list, max_length=40)
    source_url: str | None = Field(default=None, max_length=1000)
    is_sample: bool = True
    is_active: bool = True
    status: Literal["draft", "published", "archived"] = "published"
    valid_until: datetime | None = None

    @field_validator("subjects", "careers", "specialties", mode="before")
    @classmethod
    def normalize_labels(cls, values: list[str] | None) -> list[str] | None:
        if values is None:
            return None
        if not isinstance(values, list):
            raise ValueError("Catalogue labels must be provided as a list.")
        labels: list[str] = []
        seen: set[str] = set()
        for value in values:
            if not isinstance(value, str) or not value.strip():
                raise ValueError("Catalogue labels must be non-empty strings.")
            label = " ".join(unicodedata.normalize("NFKC", value).split())
            if len(label) > 160:
                raise ValueError("Catalogue labels must be 160 characters or fewer.")
            key = label.casefold()
            if key not in seen:
                labels.append(label)
                seen.add(key)
        return labels


class MessageInput(BaseModel):
    content: str = Field(min_length=1, max_length=5000)


class PreregistrationRecapInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    program_id: int = Field(gt=0)


class RegistrationInput(BaseModel):
    program_id: int
    consent: bool = False
    save_as_draft: bool = False
    notes: str = Field(default="", max_length=2000)

    @model_validator(mode="after")
    def validate_submission_or_draft(self) -> "RegistrationInput":
        if self.save_as_draft and self.consent:
            raise ValueError("Consent is collected when a draft is submitted.")
        if not self.save_as_draft and not self.consent:
            raise ValueError("Consent is required before creating a pre-registration.")
        return self


class RegistrationDraftInput(BaseModel):
    program_id: int
    notes: str = Field(default="", max_length=2000)


class RegistrationSubmit(BaseModel):
    consent: bool

    @model_validator(mode="after")
    def require_consent(self) -> "RegistrationSubmit":
        if not self.consent:
            raise ValueError("Consent is required before submitting a pre-registration.")
        return self


class QuizSubmission(BaseModel):
    answers: dict[str, Any]


class ReviewInput(BaseModel):
    status: Literal["needs_information", "approved", "rejected"]
    notes: str = Field(default="", max_length=2000)


class EquivalenceDossierSubjectInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    previous_subject: str = Field(min_length=2, max_length=160)
    description: str = Field(default="", max_length=2000)
    credits: Decimal | None = Field(default=None, gt=0, max_digits=8, decimal_places=2)
    grade: str = Field(default="", max_length=80)

    @field_validator("previous_subject", "description", "grade")
    @classmethod
    def trim_subject_fields(cls, value: str) -> str:
        normalized = " ".join(value.split())
        if not normalized and value:
            raise ValueError("Subject details cannot contain only whitespace.")
        return normalized


class EquivalenceDossierInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    program_id: int
    previous_institution: str = Field(min_length=2, max_length=160)
    previous_qualification: str = Field(min_length=2, max_length=160)
    award_year: str | None = Field(default=None, max_length=32)
    candidate_notes: str = Field(default="", max_length=2000)
    subjects: list[EquivalenceDossierSubjectInput] = Field(min_length=1, max_length=40)

    @field_validator("previous_institution", "previous_qualification")
    @classmethod
    def require_dossier_identity(cls, value: str) -> str:
        normalized = " ".join(value.split())
        if not normalized:
            raise ValueError("Dossier details cannot contain only whitespace.")
        return normalized

    @field_validator("award_year")
    @classmethod
    def trim_award_year(cls, value: str | None) -> str | None:
        normalized = " ".join(value.split()) if value is not None else None
        return normalized or None

    @field_validator("candidate_notes")
    @classmethod
    def trim_candidate_notes(cls, value: str) -> str:
        return " ".join(value.split())


class EquivalenceDossierSubmit(BaseModel):
    model_config = ConfigDict(extra="forbid")

    consent: bool

class EquivalenceSubjectReviewInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    subject_id: int = Field(gt=0)
    matched_subject_id: int | None = Field(default=None, gt=0)
    outcome: Literal["equivalent", "partially_equivalent", "not_equivalent", "not_comparable"]
    notes: str = Field(min_length=1, max_length=2000)

    @field_validator("notes")
    @classmethod
    def trim_notes(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("A note is required for each subject comparison.")
        return normalized


class EquivalenceDossierReviewInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["needs_information", "approved", "rejected"]
    reviewer_notes: str = Field(min_length=1, max_length=2000)
    subject_reviews: list[EquivalenceSubjectReviewInput] = Field(default_factory=list, max_length=40)

    @field_validator("reviewer_notes")
    @classmethod
    def trim_reviewer_notes(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Reviewer notes cannot be blank.")
        return normalized

    @model_validator(mode="after")
    def reject_duplicate_subject_reviews(self) -> "EquivalenceDossierReviewInput":
        ids = [review.subject_id for review in self.subject_reviews]
        if len(ids) != len(set(ids)):
            raise ValueError("Each dossier subject can only be reviewed once per submission.")
        return self


class AppointmentInput(BaseModel):
    candidate_id: int
    starts_at: datetime
    duration_minutes: int = Field(default=30, ge=15, le=120)
    mode: Literal["online", "on_campus"] = "online"
    location: str = Field(default="", max_length=500)
    notes: str = Field(default="", max_length=2000)


class AppointmentSlotInput(BaseModel):
    starts_at: datetime
    duration_minutes: int = Field(default=30, ge=15, le=120)
    mode: Literal["online", "on_campus"] = "online"
    location: str = Field(default="", max_length=500)


class PublicAdmissionInput(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    email: EmailStr = Field(max_length=320)
    phone: str = Field(min_length=7, max_length=32)
    program: str = Field(min_length=2, max_length=180)
    institution: InstitutionName
    consent: Literal[True]

    @field_validator("name", "phone", "program")
    @classmethod
    def trim_public_admission_fields(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("This field cannot be blank.")
        return normalized


class PublicContactInput(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    email: EmailStr = Field(max_length=320)
    message: str = Field(min_length=10, max_length=4000)
    consent: Literal[True]

    @field_validator("name", "message")
    @classmethod
    def trim_public_contact_fields(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("This field cannot be blank.")
        return normalized


class NewsletterInput(BaseModel):
    email: EmailStr = Field(max_length=320)
    consent: Literal[True]


class QuizAnswerInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question_id: str = Field(min_length=1, max_length=80)
    answer: Any


class ProgramResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    institution: str
    title: str
    level: str
    summary: str
    duration: str
    prerequisites: str
    subjects: list[str]
    specialties: list[str] = Field(default_factory=list)
    tuition_records: list[dict[str, Any]] = Field(default_factory=list)
    admission_requirements: list[dict[str, Any]] = Field(default_factory=list)
    careers: list[str]
    source_url: str | None
    is_sample: bool
    is_active: bool
    status: str
    valid_until: datetime | None


class DocumentInput(BaseModel):
    title: str = Field(min_length=2, max_length=240)
    institution: Literal["IIT", "ISB"]
    content: str = Field(min_length=40, max_length=30000)
    source_url: str | None = Field(default=None, max_length=1000)
    is_sample: bool = False
    category: str = Field(default="", max_length=80)
    program_id: int | None = None
    status: Literal["draft", "published", "archived"] = "published"
    valid_until: datetime | None = None


class ConversationCreate(BaseModel):
    language: str = Field(default="fr", max_length=32)
