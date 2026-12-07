export type Role =
  | "candidate"
  | "academic_iit"
  | "academic_isb"
  | "interviewer"
  | "director"
  | "admin";

export interface User {
  id: number;
  name: string;
  email: string;
  role: Role;
  institution: "IIT" | "ISB" | null;
}

export interface TuitionRecord {
  id: number;
  fee_type: "tuition" | "registration" | "other";
  amount: number;
  currency_code: string;
  academic_year: string | null;
  candidate_category: string | null;
  billing_period_months: number | null;
  annual_increase_percent: number | null;
  status: "draft" | "published" | "archived";
  source_url: string | null;
  notes: string;
}

export type TuitionRecordInput = Omit<TuitionRecord, "id">;

export interface AdmissionRequirement {
  id: number;
  requirement_type:
    | "general"
    | "diploma"
    | "subject"
    | "language"
    | "document"
    | "selection"
    | "other";
  description: string;
  academic_year: string | null;
  candidate_category: string | null;
  status: "draft" | "published" | "archived";
  source_url: string | null;
}

export type AdmissionRequirementInput = Omit<AdmissionRequirement, "id">;

export interface Program {
  id: number;
  code: string;
  institution: "IIT" | "ISB";
  title: string;
  level: string;
  summary: string;
  duration: string;
  prerequisites: string;
  tuition: string;
  subjects: string[];
  specialties: string[];
  tuition_records: TuitionRecord[];
  admission_requirements: AdmissionRequirement[];
  careers: string[];
  source_url: string | null;
  is_sample: boolean;
  is_active: boolean;
}

export interface Profile {
  preferred_language: string;
  diploma: string;
  current_level: string;
  grades: Record<string, string>;
  interests: string[];
  goals: string;
  constraints: string;
  consent_at: string | null;
}

export interface Registration {
  id: number;
  candidate_id: number;
  program: Program;
  status: string;
  notes: string;
  created_at: string;
}

export interface PreregistrationRecap {
  program_id: number;
  program_title: string;
  summary: string;
  notes: string;
}

export type EquivalenceDossierStatus =
  | "draft"
  | "pending_review"
  | "needs_information"
  | "approved"
  | "rejected";

export type EquivalenceOutcome =
  | "unreviewed"
  | "equivalent"
  | "partially_equivalent"
  | "not_equivalent"
  | "not_comparable";

export interface EquivalenceDossierSubject {
  id: number;
  previous_subject: string;
  description: string;
  credits: number | null;
  grade: string;
  matched_subject_id: number | null;
  comparison_outcome: EquivalenceOutcome;
  reviewer_notes: string;
}

export interface EquivalenceDossier {
  id: number;
  candidate: Pick<User, "id" | "name" | "email">;
  program: Program;
  target_subjects: { id: number; name: string }[];
  previous_institution: string;
  previous_qualification: string;
  award_year: string | null;
  candidate_notes: string;
  status: EquivalenceDossierStatus;
  consent_at: string | null;
  submitted_at: string | null;
  reviewer_id: number | null;
  reviewer_notes: string;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  subjects: EquivalenceDossierSubject[];
}

export interface EquivalenceDossierInput {
  program_id: number;
  previous_institution: string;
  previous_qualification: string;
  award_year: string | null;
  candidate_notes: string;
  subjects: {
    previous_subject: string;
    description: string;
    credits: number | null;
    grade: string;
  }[];
}

export interface Message {
  id: number;
  sender: "candidate" | "assistant";
  content: string;
  citations: { title: string; institution: string; is_sample: boolean; source_url: string }[];
  created_at: string;
}

export interface Appointment {
  id: number;
  user_id: number;
  starts_at: string;
  duration_minutes: number;
  mode: string;
  location: string;
  status: string;
  notes: string;
}

export interface AppointmentSlot {
  id: number;
  starts_at: string;
  duration_minutes: number;
  mode: "online" | "on_campus";
  location: string;
  status: "published" | "booked" | "cancelled";
  appointment_id: number | null;
  created_at: string;
}

export interface QuestionnaireQuestion {
  id: string;
  category: string;
  type: "single" | "multi" | "text";
  question: string;
  options?: string[];
}

export interface Questionnaire {
  id: number;
  candidate_id?: number;
  program: Program;
  questions: QuestionnaireQuestion[];
  answers: Record<string, unknown>;
  completion_score?: number | null;
  summary?: string;
  submitted_at?: string | null;
}

export interface CandidateRecord {
  user: User;
  profile: Profile | null;
  preregistrations: Registration[];
}

export type ApiEnvelope<T> =
  | { success: true; data: T; error: null }
  | { success: false; data: null; error: { code: string; message: string } };

export interface PublicProgram {
  id: number;
  code: string;
  institution: "IIT" | "ISB";
  title: string;
  level: string;
  summary: string;
  is_sample: boolean;
}

export interface PublicNewsItem {
  id: number;
  institution: "IIT" | "ISB";
  title: string;
  summary: string;
  url: string;
  published_at: string;
}

export interface PublicPartner {
  name: string;
  url: string | null;
}

export interface PublicSubmissionRecord {
  id: number;
  kind: "admission" | "contact" | "newsletter";
  name: string | null;
  email: string;
  phone: string | null;
  institution: "IIT" | "ISB" | null;
  program: string | null;
  message: string | null;
  status: string;
  consent_at: string;
  created_at: string;
}

const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function api<T>(
  path: string,
  init: RequestInit = {},
  token?: string,
): Promise<T> {
  const headers = new Headers(init.headers);
  const isForm = typeof FormData !== "undefined" && init.body instanceof FormData;
  if (init.body && !isForm && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const authToken = token ?? (typeof window !== "undefined" ? sessionStorage.getItem("smartcampus_token") : null);
  if (authToken) headers.set("Authorization", `Bearer ${authToken}`);
  const guestToken = typeof window !== "undefined" ? sessionStorage.getItem("smartcampus_guest_token") : null;
  if (guestToken) headers.set("X-Guest-Token", guestToken);

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, { ...init, headers, cache: "no-store" });
  } catch {
    throw new ApiError(
      `Could not connect to the API at ${API_URL}. Check that the backend is running.`,
      0,
    );
  }

  const raw = await response.text();
  let data: unknown;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = raw;
  }
  if (!response.ok) {
    throw new ApiError(errorMessage(data, response.status), response.status);
  }
  if (isRecord(data) && data.success === false) {
    const error = isRecord(data.error) ? data.error : null;
    throw new ApiError(
      typeof error?.message === "string" ? error.message : "The request was not successful.",
      response.status,
    );
  }
  if (isRecord(data) && data.success === true && "data" in data) {
    return data.data as T;
  }
  return data as T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(data: unknown, status: number): string {
  if (isRecord(data) && "detail" in data) return String(data.detail);
  if (isRecord(data) && isRecord(data.error) && typeof data.error.message === "string") {
    return data.error.message;
  }
  if (typeof data === "string" && data) return data;
  return `Request failed with status ${status}.`;
}

export async function apiBlob(path: string): Promise<Blob> {
  const headers = new Headers();
  const authToken = typeof window !== "undefined" ? sessionStorage.getItem("smartcampus_token") : null;
  if (authToken) headers.set("Authorization", `Bearer ${authToken}`);

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, { headers, cache: "no-store" });
  } catch {
    throw new ApiError(
      `Could not connect to the API at ${API_URL}. Check that the backend is running.`,
      0,
    );
  }
  if (!response.ok) {
    const raw = await response.text();
    let data: unknown;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {
      data = raw;
    }
    throw new ApiError(errorMessage(data, response.status), response.status);
  }
  return response.blob();
}

export const jsonBody = (value: unknown) => JSON.stringify(value);

export function roleLabel(role: Role): string {
  const labels: Record<Role, string> = {
    candidate: "Candidate",
    academic_iit: "IIT academic team",
    academic_isb: "ISB academic team",
    interviewer: "Interview team",
    director: "Admissions director",
    admin: "Platform administrator",
  };
  return labels[role];
}
