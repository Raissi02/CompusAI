"use client";

import {
  AnimatePresence,
  motion,
  useReducedMotion,
} from "motion/react";
import Image from "next/image";
import { Button as ShadcnButton } from "@/components/ui/button";
import { HeroSpotlight } from "@/components/ui/hero-spotlight";
import { ScrollStory } from "@/components/ui/scroll-story";
import { SpotlightCard } from "@/components/ui/spotlight-card";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  Flex,
  Heading,
  Select,
  Separator,
  Spinner,
  Table,
  Text,
  TextArea,
  TextField,
} from "@radix-ui/themes";
import { ArrowRight } from "lucide-react";
import {
  FormEvent,
  ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  api,
  apiBlob,
  ApiError,
  AdmissionRequirementInput,
  Appointment,
  AppointmentSlot,
  CandidateRecord,
  EquivalenceDossier,
  EquivalenceDossierInput,
  EquivalenceOutcome,
  jsonBody,
  Message,
  Program,
  Profile,
  PreregistrationRecap,
  Questionnaire,
  Registration,
  Role,
  TuitionRecordInput,
  roleLabel,
  User,
} from "@/lib/api";
import { siteImages } from "@/lib/images";
import {
  WorkspaceHeader,
} from "@/components/workspace-header";
import { WorkspaceChrome } from "@/components/workspace-chrome";

type View =
  | "overview"
  | "conversation"
  | "programmes"
  | "shortlist"
  | "journey"
  | "appointments"
  | "documents"
  | "notifications"
  | "help"
  | "profile-personal"
  | "profile-academic"
  | "profile-preferences"
  | "profile-privacy"
  | "candidates"
  | "knowledge";

const viewPaths: Record<View, string> = {
  overview: "/workspace/overview",
  conversation: "/workspace/chat",
  programmes: "/workspace/programmes",
  shortlist: "/workspace/shortlist",
  journey: "/workspace/journey",
  appointments: "/workspace/appointments",
  documents: "/workspace/documents",
  notifications: "/workspace/notifications",
  help: "/workspace/help",
  "profile-personal": "/workspace/profile/personal",
  "profile-academic": "/workspace/profile/academic",
  "profile-preferences": "/workspace/profile/preferences",
  "profile-privacy": "/workspace/profile/privacy",
  candidates: "/workspace/candidates",
  knowledge: "/workspace/knowledge",
};

function viewForPath(pathname: string): View {
  const found = Object.entries(viewPaths).find(([, path]) => path === pathname);
  if (found) return found[0] as View;
  return "overview";
}

function WorkspaceSkeleton() {
  return (
    <main className="workspace-loading" aria-label="Loading workspace">
      <div className="workspace-skeleton-heading" />
      <div className="workspace-skeleton-grid">
        <div /><div /><div />
      </div>
      <div className="workspace-skeleton-panel" />
    </main>
  );
}

type Stats = {
  candidates: number;
  conversations: number;
  preregistrations: number;
  appointments: number;
  registrations_by_status: Record<string, number>;
  preregistrations_by_institution: Record<string, number>;
  data_note: string;
};

type KnowledgeDocumentStatus = "draft" | "published" | "archived";

type KnowledgeDocumentRecord = {
  id: number;
  title: string;
  institution: "IIT" | "ISB";
  content: string;
  source_url: string | null;
  is_sample: boolean;
  category: string;
  program_id: number | null;
  version: number;
  status: KnowledgeDocumentStatus;
  published_at: string | null;
  valid_until: string | null;
  chunks: number;
  versions: number;
  file: { filename: string; content_type: string; size: number; sha256: string } | null;
  updated_at: string;
};

type DocumentSyncJobRecord = {
  id: number;
  document_id: number | null;
  object_title: string;
  action: string;
  target_status: KnowledgeDocumentStatus | null;
  status: "pending" | "running" | "done" | "failed";
  attempts: number;
  chunks: number;
  error: string;
  created_at: string;
  updated_at: string;
};

type DocumentAuditRecord = {
  id: number;
  document_id: number | null;
  object_title: string;
  actor_id: number | null;
  action: string;
  changes: Record<string, { old: unknown; new: unknown }>;
  created_at: string;
};

type Recommendation = {
  program: Program;
  orientation_match: number;
  matched_interests: string[];
  explanation: string;
  score_note: string;
  requires_human_review: boolean;
};

type RecommendationsResponse = {
  recommendations: Recommendation[];
  profile_complete: boolean;
  ready_for_recommendations: boolean;
  missing_fields: string[];
  disclaimer: string;
};

function recommendationGuidance(result: RecommendationsResponse): string {
  if (!result.ready_for_recommendations) {
    return "Add at least one diploma or current study level and select at least one subject or domain to get catalogue-based suggestions.";
  }
  if (result.recommendations.length === 0) {
    return "No direct keyword overlap was found in the published catalogue. These suggestions do not determine eligibility; browse all programmes or ask an adviser for help.";
  }
  const fieldLabels: Record<string, string> = {
    diploma: "your diploma",
    current_level: "your current study level",
    interests: "your subjects or domains",
    goals: "your goals",
  };
  const missing = result.missing_fields
    .map((field) => fieldLabels[field])
    .filter(Boolean);
  if (missing.length) {
    return `These are preliminary exploration matches, not eligibility or admission advice. Add ${missing.join(", ")} when you wish to refine them.`;
  }
  return result.disclaimer;
}

const emptyProfile: Profile = {
  preferred_language: "fr",
  diploma: "",
  current_level: "",
  grades: {},
  interests: [],
  goals: "",
  constraints: "",
  consent_at: null,
};

const interestOptions = [
  "Informatique",
  "Mathématiques",
  "Sciences",
  "Gestion",
  "Économie",
  "Ingénierie",
];

const statusNames: Record<string, string> = {
  draft: "Draft",
  pending_review: "Awaiting review",
  needs_information: "More information requested",
  approved: "Academic review complete",
  rejected: "Closed by academic team",
  proposed: "Awaiting your response",
  confirmed: "Confirmed",
  declined: "Declined",
};

const comparisonFields: { label: string; getValue: (program: Program) => string }[] = [
  { label: "Institution", getValue: (program) => program.institution },
  { label: "Level", getValue: (program) => program.level },
  { label: "Duration", getValue: (program) => program.duration },
  { label: "Tuition", getValue: (program) => program.tuition },
  { label: "Prerequisites", getValue: (program) => program.prerequisites },
  { label: "Subjects", getValue: (program) => program.subjects.join(", ") },
  { label: "Career outcomes", getValue: (program) => program.careers.join(", ") },
];

function readShortlist(key: string): number[] {
  const saved = localStorage.getItem(key);
  const parsed: unknown = saved ? JSON.parse(saved) : [];
  if (!Array.isArray(parsed)) throw new Error("Saved programme shortlist has an invalid format.");
  return parsed.filter((id): id is number => Number.isSafeInteger(id) && id > 0).slice(0, 3);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function dateLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function Label({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label className="field-label" htmlFor={htmlFor}>
      {children}
    </label>
  );
}

function Field({
  label,
  id,
  children,
  hint,
}: {
  label: string;
  id: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <div className="field">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <Text as="p" size="1" color="gray">{hint}</Text>}
    </div>
  );
}

function StatusBadge({ value, sample = false }: { value: string; sample?: boolean }) {
  return (
    <Flex gap="2" wrap="wrap" align="center">
      <Badge color={value === "approved" || value === "confirmed" ? "green" : value === "rejected" ? "red" : "blue"} variant="soft">
        {statusNames[value] ?? value.replaceAll("_", " ")}
      </Badge>
      {sample && <Badge color="amber" variant="soft">Sample data</Badge>}
    </Flex>
  );
}

function AuthScreen({
  onLogin,
  onStartGuest,
  onBackToGuest,
  hasGuestConversation,
}: {
  onLogin: (user: User, token: string) => void;
  onStartGuest: () => void;
  onBackToGuest: () => void;
  hasGuestConversation: boolean;
}) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reduceMotion = useReducedMotion();

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const path = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const result = await api<{ access_token: string; user: User }>(path, {
        method: "POST",
        body: jsonBody(mode === "login" ? { email, password } : { name, email, password }),
      });
      onLogin(result.user, result.access_token);
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page" id="main-content" data-workspace-shell>
      <a className="skip-link" href="#auth-form">Skip to sign in</a>
      <WorkspaceHeader
        className="workspace-auth-header"
        action={{ label: "Visit NAU website", href: "/" }}
      />
      <motion.section
        className="auth-copy"
        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduceMotion ? 0 : 0.28, ease: "easeOut" }}
      >
        <HeroSpotlight />
        <Image
          className="auth-campus-photo"
          src={siteImages.hero}
          alt="Students working through a project together"
          fill
          priority
          sizes="(max-width: 760px) 100vw, 58vw"
        />
        <div className="auth-intro">
          <Heading size="8" className="auth-heading"><motion.span initial={reduceMotion ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduceMotion ? 0 : 0.35, ease: [0.22, 1, 0.36, 1] }} key={mode}>{mode === "login" ? "Find your next step." : "Start with a clear direction."}</motion.span></Heading>
          <Text as="p" size="4" color="gray">
            Explore study options, map your interests, and prepare for a conversation with an adviser.
          </Text>
          <div className="auth-assurance">Admissions decisions stay with your institution.</div>
        </div>
        <Text size="1" color="gray" className="auth-footnote">Sample programme details are marked and should be confirmed with IIT or ISB.</Text>
      </motion.section>

      <motion.section
        className="auth-panel"
        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduceMotion ? 0 : 0.28, ease: "easeOut", delay: reduceMotion ? 0 : 0.04 }}
      >
        <div className="auth-card">
          <Text size="2" color="gray" className="auth-eyebrow">{mode === "login" ? "Your application workspace" : "New candidate account"}</Text>
          <Heading size="6">{mode === "login" ? "Welcome back" : "Create your account"}</Heading>
          <Text as="p" size="2" color="gray">
            {mode === "login" ? "Sign in to continue your orientation." : "Create an account to save your progress and continue your orientation."}
          </Text>
          <form className="stack-form auth-form" id="auth-form" onSubmit={submit} aria-busy={busy}>
            {mode === "register" && (
              <Field label="Full name" id="auth-name">
                <TextField.Root id="auth-name" autoComplete="name" placeholder="Your full name" required minLength={2} value={name} onChange={(event) => setName(event.target.value)} />
              </Field>
            )}
            <Field label="Email address" id="auth-email">
              <TextField.Root id="auth-email" type="email" autoComplete="email" placeholder="you@example.com" required value={email} onChange={(event) => setEmail(event.target.value)} />
            </Field>
            <Field label="Password" id="auth-password" hint={mode === "register" ? "At least 12 characters." : undefined}>
              <div className="password-control">
                <TextField.Root id="auth-password" type={showPassword ? "text" : "password"} autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={mode === "register" ? 12 : 1} value={password} onChange={(event) => setPassword(event.target.value)} />
                <button className="password-toggle" type="button" aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </Field>
            {error && <p className="inline-error" role="alert">{error}</p>}
            <ShadcnButton className="auth-submit magic-shimmer-button" type="submit" size="lg" disabled={busy} aria-busy={busy}>
              {busy ? <Spinner /> : <>{mode === "login" ? "Sign in" : "Create account"} <ArrowRight size={17} aria-hidden="true" /></>}
            </ShadcnButton>
          </form>
          <div className="auth-mode-switch">
            <Text size="2" color="gray">
              {mode === "login" ? "New to the platform?" : "Already have an account?"}
            </Text>
            <button type="button" className="text-button" disabled={busy} onClick={() => { setError(""); setPassword(""); setShowPassword(false); setMode(mode === "login" ? "register" : "login"); }}>
              {mode === "login" ? "Create an account" : "Sign in"}
            </button>
          </div>
          <Separator size="4" />
          {hasGuestConversation ? (
            <Button type="button" className="auth-guest-button" variant="soft" onClick={onBackToGuest}>Return to my guest conversation</Button>
          ) : (
            <Button type="button" className="auth-guest-button" variant="soft" onClick={onStartGuest}>Explore as a guest</Button>
          )}
        </div>
      </motion.section>
    </main>
  );
}

function GuestChat({
  onCreateAccount,
  user,
  onSignOut,
}: {
  onCreateAccount: () => void;
  user?: User | null;
  onSignOut?: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  const begin = useCallback(async () => {
    setError("");
    try {
      const session = await api<{ id: string; token: string; conversation_id: number; expires_at: string }>("/api/guest/sessions", { method: "POST" });
      sessionStorage.setItem("smartcampus_guest_id", session.id);
      sessionStorage.setItem("smartcampus_guest_token", session.token);
      setSessionId(session.id);
      setConversationId(session.conversation_id);
      setMessages([]);
    } catch (caught) {
      setError(messageOf(caught));
    }
  }, []);

  useEffect(() => {
    let active = true;
    const savedId = sessionStorage.getItem("smartcampus_guest_id");
    const savedToken = sessionStorage.getItem("smartcampus_guest_token");
    if (!savedId || !savedToken) {
      void begin();
      return () => { active = false; };
    }
    setSessionId(savedId);
    void api<{ conversation_id: number; messages: Message[] }>(`/api/guest/sessions/${savedId}`)
      .then((session) => {
        if (active) {
          setConversationId(session.conversation_id);
          setMessages(session.messages);
        }
      })
      .catch((caught) => { if (active) setError(messageOf(caught)); });
    return () => { active = false; };
  }, [begin]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function send(event: FormEvent) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || !sessionId || busy) return;
    setBusy(true);
    setError("");
    setDraft("");
    try {
      const result = await api<{ candidate_message: Message; assistant_message: Message }>(
        `/api/guest/sessions/${sessionId}/messages`,
        { method: "POST", body: jsonBody({ content }) },
      );
      setMessages((current) => [...current, result.candidate_message, result.assistant_message]);
    } catch (caught) {
      setDraft(content);
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="guest-page" id="main-content" data-workspace-shell>
      <a className="skip-link" href="#guest-chat">Skip to conversation</a>
      <WorkspaceHeader
        user={user}
        action={{
          label: user ? "Return to workspace" : "Create an account",
          onClick: onCreateAccount,
        }}
        onSignOut={user ? onSignOut : undefined}
      />
      <motion.div
        className="guest-content"
        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduceMotion ? 0 : 0.28, ease: "easeOut" }}
      >
        <section className="guest-intro">
          <Badge color="blue" variant="soft">No account needed to begin</Badge>
          <Heading size="7">Start with a question.</Heading>
          <Text as="p" size="3" color="gray">Explore your interests and ask about study options. You can create an account later to keep this conversation.</Text>
        </section>
        <section className="guest-chat chat-panel" id="guest-chat">
          <div className="panel-heading"><div><Heading size="4">Orientation conversation</Heading><Text size="2" color="gray">French, Tunisian Arabic, or Arabizi</Text></div><Badge color="gray" variant="soft">Guest session</Badge></div>
          <div className="chat-messages" aria-live="polite">
            {messages.length === 0 && (
              <div className="chat-welcome">
                <span className="welcome-monogram">S</span>
                <Heading size="4">What would you like to study?</Heading>
                <Text size="2" color="gray">Tell me what subjects you enjoy or ask about the programmes listed in the source material.</Text>
                <Flex gap="2" wrap="wrap">
                  {["I enjoy maths and computing", "What study paths are listed?", "I have questions about admissions"].map((suggestion) => (
                    <button className="suggestion" key={suggestion} type="button" onClick={() => setDraft(suggestion)}>{suggestion}</button>
                  ))}
                </Flex>
              </div>
            )}
            {messages.map((message) => <article key={message.id} className={`chat-message ${message.sender}`}><Text size="1" weight="bold">{message.sender === "assistant" ? "SmartCampus guide" : "You"}</Text><Text as="p" size="2">{message.content}</Text>{message.citations?.length > 0 && <div className="citation-list"><Text size="1" weight="bold" color="gray">Sources used</Text>{message.citations.map((citation, index) => <span className="citation" key={`${message.id}-${index}`}>{citation.source_url ? <a href={citation.source_url} target="_blank" rel="noreferrer">{citation.title}</a> : citation.title} / {citation.institution}{citation.is_sample ? " / sample, not official" : ""}</span>)}</div>}</article>)}
            {busy && <div className="typing-state"><Spinner size="1" /><Text size="2" color="gray">Preparing a source-based reply…</Text></div>}
            <div ref={bottomRef} />
          </div>
          <form className="chat-composer" onSubmit={send}>
            <TextArea aria-label="Write your question" placeholder="Write a question or describe what matters to you…" value={draft} onChange={(event) => setDraft(event.target.value)} rows={2} maxLength={5000} />
            <div className="composer-actions"><Text size="1" color="gray">Guest sessions expire after 30 days.</Text><Button type="submit" disabled={!draft.trim() || busy || !conversationId}>{busy ? "Sending…" : "Send question"}</Button></div>
            {error && <p className="inline-error" role="alert">{error}</p>}
          </form>
        </section>
        <Text size="1" color="gray">Suggestions are exploratory, not admission advice. Do not share passwords or sensitive personal information.</Text>
      </motion.div>
    </main>
  );
}

function ProfileForm({
  profile,
  onSave,
}: {
  profile: Profile;
  onSave: (value: Partial<Profile>) => Promise<void>;
}) {
  const [draft, setDraft] = useState<Profile>(profile);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setDraft(profile);
  }, [profile]);
  function toggleInterest(value: string, checked: boolean) {
    setDraft((current) => ({
      ...current,
      interests: checked
        ? [...new Set([...current.interests, value])]
        : current.interests.filter((interest) => interest !== value),
    }));
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave(draft);
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setSaving(false);
    }
  }
  return (
    <form className="stack-form" onSubmit={submit}>
      <div className="form-grid">
        <Field label="Preferred conversation language" id="profile-language">
          <Select.Root value={draft.preferred_language} onValueChange={(preferred_language) => setDraft({ ...draft, preferred_language })}>
            <Select.Trigger id="profile-language" />
            <Select.Content>
              <Select.Item value="fr">French</Select.Item>
              <Select.Item value="Tunisian Arabic / Arabic script">Tunisian Arabic</Select.Item>
              <Select.Item value="Arabizi">Arabizi</Select.Item>
            </Select.Content>
          </Select.Root>
        </Field>
        <Field label="Current study level" id="profile-level">
          <TextField.Root id="profile-level" value={draft.current_level} onChange={(event) => setDraft({ ...draft, current_level: event.target.value })} placeholder="For example, final year of secondary school" />
        </Field>
        <Field label="Diploma or qualification" id="profile-diploma" hint="Optional. For example, Baccalauréat in mathematics.">
          <TextField.Root id="profile-diploma" maxLength={120} value={draft.diploma} onChange={(event) => setDraft({ ...draft, diploma: event.target.value })} placeholder="Your latest or expected qualification" />
        </Field>
      </div>
      <fieldset className="interest-fieldset">
        <legend className="field-label">Subjects you enjoy</legend>
        <div className="interest-list">
          {interestOptions.map((interest) => (
            <label className="interest-option" key={interest}>
              <Checkbox checked={draft.interests.includes(interest)} onCheckedChange={(checked) => toggleInterest(interest, checked === true)} />
              <Text size="2">{interest}</Text>
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Goals and interests" id="profile-goals" hint="Only share information you are comfortable discussing with an adviser.">
        <TextArea id="profile-goals" value={draft.goals} onChange={(event) => setDraft({ ...draft, goals: event.target.value })} rows={3} />
      </Field>
      <Field label="Constraints or questions" id="profile-constraints">
        <TextArea id="profile-constraints" value={draft.constraints} onChange={(event) => setDraft({ ...draft, constraints: event.target.value })} rows={2} />
      </Field>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <Button type="submit" variant="soft" disabled={saving}>{saving ? "Saving…" : "Save profile"}</Button>
    </form>
  );
}

function ProgramList({
  programs,
  onSelect,
  shortlistedIds,
  onToggleShortlist,
  actionLabel = "View programme",
}: {
  programs: Program[];
  onSelect: (program: Program) => void;
  shortlistedIds?: number[];
  onToggleShortlist?: (programId: number) => void;
  actionLabel?: string;
}) {
  const reduceMotion = useReducedMotion();
  if (!programs.length) return <div className="empty-state"><Heading size="4">No programmes available</Heading><Text color="gray">Ask an administrator to add verified programme information.</Text></div>;
  return (
    <div className="programme-grid">
      {programs.map((program, index) => {
        const isShortlisted = shortlistedIds?.includes(program.id) ?? false;
        return (
          <motion.div
            className="programme-card-wrap"
            key={program.id}
            initial={reduceMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.24, delay: reduceMotion ? 0 : Math.min(index * 0.04, 0.2) }}
          >
            <SpotlightCard>
              <Card className="programme-card">
                <Flex justify="between" align="center" gap="2" width="100%">
                  <Badge color={program.institution === "IIT" ? "blue" : "green"} variant="soft">{program.institution}</Badge>
                  <Flex gap="2" align="center">
                    {program.is_sample && <Badge color="amber" variant="soft">Sample</Badge>}
                    {onToggleShortlist && <Button
                      size="1"
                      variant={isShortlisted ? "soft" : "outline"}
                      aria-pressed={isShortlisted}
                      aria-label={`${isShortlisted ? "Remove" : "Add"} ${program.title} ${isShortlisted ? "from" : "to"} comparison`}
                      onClick={() => onToggleShortlist(program.id)}
                    >
                      {isShortlisted ? "Saved" : "Compare"}
                    </Button>}
                  </Flex>
                </Flex>
                <Heading size="4">{program.title}</Heading>
                <Text size="2" color="gray">{program.level}{program.duration ? ` / ${program.duration}` : ""}</Text>
                <Text size="2" className="programme-summary">{program.summary}</Text>
                {program.subjects.length > 0 && (
                  <Flex gap="2" wrap="wrap">{program.subjects.map((subject) => <Badge key={subject} color="gray" variant="outline">{subject}</Badge>)}</Flex>
                )}
                {program.specialties.length > 0 && (
                  <Text size="1" color="gray"><b>Specialties:</b> {program.specialties.join(", ")}</Text>
                )}
                {program.source_url && <a className="source-link" href={program.source_url} target="_blank" rel="noreferrer">Open programme source</a>}
                <Button variant="soft" onClick={() => onSelect(program)}>{actionLabel}</Button>
              </Card>
            </SpotlightCard>
          </motion.div>
        );
      })}
    </div>
  );
}

function ChatView({
  programs,
  profile,
  registrations,
  appointments,
  onRefresh,
  onToast,
  onEditProfile,
}: {
  programs: Program[];
  profile: Profile;
  registrations: Registration[];
  appointments: Appointment[];
  onRefresh: () => Promise<void>;
  onToast: (message: string) => void;
  onEditProfile: () => void;
}) {
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [audioBusy, setAudioBusy] = useState(false);
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [recommendationNote, setRecommendationNote] = useState("");
  const [workflowProgramId, setWorkflowProgramId] = useState<number | "">("");
  const [workflowNotes, setWorkflowNotes] = useState("");
  const [workflowReviewOpen, setWorkflowReviewOpen] = useState(false);
  const [workflowBusy, setWorkflowBusy] = useState(false);
  const [recapBusy, setRecapBusy] = useState(false);
  const [workflowRecap, setWorkflowRecap] = useState<PreregistrationRecap | null>(null);
  const [workflowError, setWorkflowError] = useState("");
  const [appointmentError, setAppointmentError] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const recapRequestId = useRef(0);

  useEffect(() => {
    void api<Array<{ id: number; messages: Message[] }>>("/api/conversations")
      .then((items) => {
        if (items.length) {
          setConversationId(items[0].id);
          setMessages(items[0].messages);
        }
      })
      .catch((caught) => setError(messageOf(caught)));
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function startConversation() {
    const response = await api<{ id: number }>("/api/conversations", {
      method: "POST",
      body: jsonBody({ language: profile.preferred_language || "fr" }),
    });
    setConversationId(response.id);
    setMessages([]);
    return response.id;
  }

  function invalidateWorkflowRecap() {
    recapRequestId.current += 1;
    setRecapBusy(false);
    setWorkflowRecap(null);
    setWorkflowReviewOpen(false);
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || busy) return;
    setBusy(true);
    setError("");
    setDraft("");
    invalidateWorkflowRecap();
    try {
      let id = conversationId;
      if (!id) id = await startConversation();
      const result = await api<{ candidate_message: Message; assistant_message: Message; detected_language: string }>(
        `/api/conversations/${id}/messages`,
        { method: "POST", body: jsonBody({ content }) },
      );
      setMessages((current) => [...current, result.candidate_message, result.assistant_message]);
      await onRefresh();
    } catch (caught) {
      setDraft(content);
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  async function generateWorkflowRecap() {
    if (busy || !conversationId || workflowProgramId === "") return;
    const requestId = ++recapRequestId.current;
    setRecapBusy(true);
    setWorkflowError("");
    try {
      const recap = await api<PreregistrationRecap>(
        `/api/conversations/${conversationId}/preregistration-recap`,
        {
          method: "POST",
          body: jsonBody({ program_id: workflowProgramId }),
        },
      );
      if (requestId !== recapRequestId.current) return;
      setWorkflowRecap(recap);
      setWorkflowNotes(recap.notes);
      setWorkflowReviewOpen(true);
    } catch (caught) {
      if (requestId === recapRequestId.current) {
        setWorkflowError(messageOf(caught));
      }
    } finally {
      if (requestId === recapRequestId.current) {
        setRecapBusy(false);
      }
    }
  }

  async function saveWorkflowDraft() {
    if (workflowProgramId === "") return;
    setWorkflowBusy(true);
    setWorkflowError("");
    try {
      const existingDraft = registrations.find(
        (registration) =>
          registration.program.id === workflowProgramId &&
          registration.status === "draft",
      );
      if (existingDraft) {
        await api(`/api/preregistrations/${existingDraft.id}/draft`, {
          method: "PUT",
          body: jsonBody({ program_id: workflowProgramId, notes: workflowNotes }),
        });
      } else {
        await api("/api/preregistrations", {
          method: "POST",
          body: jsonBody({
            program_id: workflowProgramId,
            notes: workflowNotes,
            consent: false,
            save_as_draft: true,
          }),
        });
      }
      setWorkflowReviewOpen(false);
      setWorkflowProgramId("");
      setWorkflowNotes("");
      await onRefresh();
      onToast("Private draft saved. Review and submit it when you are ready.");
      window.dispatchEvent(new CustomEvent("smartcampus:navigate", { detail: "journey" }));
    } catch (caught) {
      setWorkflowError(messageOf(caught));
    } finally {
      setWorkflowBusy(false);
    }
  }

  async function respondToProposedAppointment(
    appointmentId: number,
    action: "confirm" | "decline",
  ) {
    setWorkflowBusy(true);
    setAppointmentError("");
    try {
      await api(`/api/appointments/${appointmentId}?action=${action}`, { method: "PATCH" });
      await onRefresh();
      onToast(action === "confirm" ? "Appointment confirmed." : "Appointment declined.");
    } catch (caught) {
      setAppointmentError(messageOf(caught));
    } finally {
      setWorkflowBusy(false);
    }
  }

  async function transcribe(file: File | undefined) {
    if (!file) return;
    setAudioBusy(true);
    setError("");
    try {
      const data = new FormData();
      data.append("audio", file);
      const result = await api<{ text: string }>("/api/audio/transcribe", { method: "POST", body: data });
      setDraft((current) => `${current}${current ? " " : ""}${result.text}`);
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setAudioBusy(false);
    }
  }

  async function recommend() {
    setBusy(true);
    setError("");
    try {
      const result = await api<RecommendationsResponse>("/api/recommendations", { method: "POST" });
      setRecommendations(result.recommendations);
      setRecommendationNote(recommendationGuidance(result));
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  const selectedWorkflowProgram =
    workflowProgramId === ""
      ? undefined
      : programs.find((program) => program.id === workflowProgramId);
  const pendingAppointments = appointments.filter(
    (appointment) => appointment.status === "proposed",
  );

  return (
    <div className="workspace-grid conversation-layout">
      <section className="chat-panel">
        <div className="panel-heading">
          <div><Heading size="5">Talk through your options</Heading><Text size="2" color="gray">Ask in French, Tunisian Arabic, or Arabizi.</Text></div>
          <Badge color="gray" variant="soft">{profile.preferred_language || "French"}</Badge>
        </div>
        <div className="chat-messages" aria-live="polite">
          {messages.length === 0 && (
            <div className="chat-welcome">
              <span className="welcome-monogram">S</span>
              <Heading size="4">What would you like to study?</Heading>
              <Text size="2" color="gray">Tell me what subjects you enjoy or what you are unsure about. I’ll help you prepare questions for an adviser.</Text>
              <Flex gap="2" wrap="wrap">
                {["I enjoy maths and computing", "What study paths are listed?", "I have questions about admissions"].map((suggestion) => (
                  <button className="suggestion" key={suggestion} type="button" onClick={() => setDraft(suggestion)}>{suggestion}</button>
                ))}
              </Flex>
            </div>
          )}
          {messages.map((message) => (
            <article key={message.id} className={`chat-message ${message.sender}`}>
              <Text size="1" weight="bold">{message.sender === "assistant" ? "SmartCampus guide" : "You"}</Text>
              <Text as="p" size="2">{message.content}</Text>
              {message.citations?.length > 0 && (
                <div className="citation-list">
                  <Text size="1" weight="bold" color="gray">Sources used</Text>
                  {message.citations.map((citation, index) => (
                    <span className="citation" key={`${message.id}-${index}`}>
                      {citation.source_url ? <a href={citation.source_url} target="_blank" rel="noreferrer">{citation.title}</a> : citation.title}
                      {" / "}{citation.institution}{citation.is_sample ? " / sample, not official" : ""}
                    </span>
                  ))}
                </div>
              )}
            </article>
          ))}
          {busy && <div className="typing-state"><Spinner size="1" /><Text size="2" color="gray">Preparing a source-based reply…</Text></div>}
          <div ref={bottomRef} />
        </div>
        <form className="chat-composer" onSubmit={send}>
          <TextArea aria-label="Write your question" placeholder="Write a question or describe what matters to you…" value={draft} onChange={(event) => setDraft(event.target.value)} rows={2} maxLength={5000} />
          <div className="composer-actions">
            <label className="file-action">
              <input aria-label="Transcribe a voice note" type="file" accept=".webm,.wav,.mp3,.m4a,.mp4,.ogg,.mpeg,audio/*" onChange={(event) => { void transcribe(event.target.files?.[0]); event.currentTarget.value = ""; }} />
              {audioBusy ? "Transcribing…" : "Add a voice note"}
            </label>
            <Button type="submit" disabled={!draft.trim() || busy}>Send question</Button>
          </div>
          {error && <p className="inline-error" role="alert">{error}</p>}
          <Text size="1" color="gray">Voice transcription requires a configured speech provider. Do not share passwords or sensitive personal information.</Text>
        </form>
      </section>

      <aside className="orientation-aside">
        <Card className="aside-card">
          <Text size="1" weight="bold" color="gray">YOUR ORIENTATION PROFILE</Text>
          <Heading size="4">What matters to you</Heading>
          <div className="profile-summary">
            <Text size="2"><b>Diploma / study level</b><br />{[profile.diploma, profile.current_level].filter(Boolean).join(" / ") || "Not shared yet"}</Text>
            <Text size="2"><b>Interests</b><br />{profile.interests.length ? profile.interests.join(", ") : "Add a few subjects to begin"}</Text>
            <Text size="2"><b>Goal</b><br />{profile.goals || "Still to explore"}</Text>
          </div>
          <Button variant="soft" onClick={onEditProfile}>Edit my profile</Button>
        </Card>
        <Card className="aside-card">
          <Text size="1" weight="bold" color="gray">GUIDED NEXT STEPS</Text>
          <Heading size="4">Prepare a pre-registration</Heading>
          <Text size="2" color="gray">
            Discuss your plans with the guide, then create a recap from your recent chat. Review and edit it before
            saving a private draft; submission to advisers requires separate consent.
          </Text>
          <div className="stack-form">
            <Field label="Programme" id="assistant-registration-programme">
              <Select.Root
                value={workflowProgramId === "" ? "" : String(workflowProgramId)}
                onValueChange={(value) => {
                  setWorkflowProgramId(Number(value));
                  invalidateWorkflowRecap();
                }}
              >
                <Select.Trigger id="assistant-registration-programme" placeholder="Choose a programme" />
                <Select.Content>
                  {programs.map((program) => (
                    <Select.Item key={program.id} value={String(program.id)}>
                      {program.institution} / {program.title}{program.is_sample ? " / sample" : ""}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </Field>
            <Field label="Note for the adviser (optional)" id="assistant-registration-notes">
              <TextArea
                id="assistant-registration-notes"
                rows={2}
                maxLength={2000}
                value={workflowNotes}
                onChange={(event) => {
                  setWorkflowNotes(event.target.value);
                  invalidateWorkflowRecap();
                }}
              />
            </Field>
            <Button
              type="button"
              variant="soft"
              onClick={() => void generateWorkflowRecap()}
              disabled={busy || recapBusy || workflowBusy || !conversationId || workflowProgramId === ""}
            >
              {recapBusy ? "Preparing recap…" : "Generate recap from this conversation"}
            </Button>
            {!conversationId && (
              <Text size="1" color="gray">Start a conversation and share relevant details before requesting a recap.</Text>
            )}
            {workflowReviewOpen && workflowProgramId !== "" && (
              <div className="review-block stack-form" aria-live="polite">
                <Text size="2" weight="bold">Review this private draft</Text>
                {workflowRecap && <Text size="2">{workflowRecap.summary}</Text>}
                <Text size="2">
                  {selectedWorkflowProgram
                    ? `${selectedWorkflowProgram.institution} / ${selectedWorkflowProgram.title}${selectedWorkflowProgram.is_sample ? " / sample information" : ""}`
                    : "The selected programme is no longer available"}
                  {workflowNotes.trim() ? ` — ${workflowNotes.trim()}` : " — no note added"}
                </Text>
                <Button
                  type="button"
                  onClick={() => void saveWorkflowDraft()}
                  disabled={workflowBusy || recapBusy}
                >
                  {workflowBusy ? "Saving…" : "Confirm and save private draft"}
                </Button>
              </div>
            )}
            {!workflowReviewOpen && (
              <Button
                type="button"
                variant="soft"
                onClick={() => {
                  setWorkflowError("");
                  setWorkflowReviewOpen(true);
                }}
                disabled={workflowBusy || workflowProgramId === ""}
              >
                Review draft
              </Button>
            )}
          </div>
          {workflowError && <p className="inline-error" role="alert">{workflowError}</p>}
        </Card>
        <Card className="aside-card">
          <Heading size="4">Appointment updates</Heading>
          <Text size="2" color="gray">
            Confirm or decline a time already proposed by your coordinator. This does not book a new appointment.
          </Text>
          {pendingAppointments.length === 0 ? (
            <div className="empty-state"><Text size="2" color="gray">There are no proposed appointment times waiting for your response.</Text></div>
          ) : pendingAppointments.map((appointment) => (
              <div className="review-block stack-form" key={appointment.id}>
                <Text size="2" weight="bold">
                  {new Date(appointment.starts_at).toLocaleString()} ({appointment.duration_minutes} min)
                </Text>
                <Text size="1" color="gray">
                  {appointment.mode === "online" ? "Online" : "On campus"}
                  {appointment.location ? ` / ${appointment.location}` : ""}
                  {appointment.notes ? ` / ${appointment.notes}` : ""}
                </Text>
                <Flex gap="2" wrap="wrap">
                  <Button
                    type="button"
                    size="1"
                    onClick={() => void respondToProposedAppointment(appointment.id, "confirm")}
                    disabled={workflowBusy}
                  >
                    Confirm time
                  </Button>
                  <Button
                    type="button"
                    size="1"
                    variant="soft"
                    onClick={() => void respondToProposedAppointment(appointment.id, "decline")}
                    disabled={workflowBusy}
                  >
                    Decline
                  </Button>
                </Flex>
              </div>
            ))}
          {appointmentError && <p className="inline-error" role="alert">{appointmentError}</p>}
        </Card>
        <Card className="aside-card">
          <Flex justify="between" align="center" gap="3">
            <div><Heading size="4">Explore a shortlist</Heading><Text size="2" color="gray">Based on your profile and published catalogue details.</Text></div>
            <Button variant="soft" onClick={recommend} disabled={busy}>Find options</Button>
          </Flex>
          {recommendationNote && <Text as="p" size="1" color="gray">{recommendationNote}</Text>}
          {recommendations.map((item) => (
            <div className="recommendation-row" key={item.program.id}>
              <div><Text size="2" weight="bold">{item.program.title}</Text><Text as="p" size="1" color="gray">{item.explanation}</Text></div>
              <Badge color="blue" variant="soft">{item.orientation_match}% profile overlap</Badge>
            </div>
          ))}
        </Card>
        <Text size="1" color="gray">Orientation suggestions are exploratory. They are not an eligibility check or admission decision. An academic adviser reviews recommendations.</Text>
      </aside>
      <section className="profile-editor" id="profile-editor" data-scroll-story-item>
        <div><Heading size="4">Your profile</Heading><Text size="2" color="gray">You can edit or remove these details at any time.</Text></div>
        <ProfileForm profile={profile} onSave={async (value) => { await api("/api/profile", { method: "PUT", body: jsonBody(value) }); await onRefresh(); }} />
      </section>
      {programs.length === 0 && <Text size="1" color="gray">Ask an administrator to add programme sources before relying on catalogue answers.</Text>}
    </div>
  );
}

function hasInterviewAnswer(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  return typeof value === "string" && value.trim().length > 0;
}

function CandidateJourney({
  programs,
  registrations,
  equivalenceDossiers,
  appointments,
  notifications,
  onRefresh,
  onToast,
}: {
  programs: Program[];
  registrations: Registration[];
  equivalenceDossiers: EquivalenceDossier[];
  appointments: Appointment[];
  notifications: { id: number; subject: string; delivery_status: string; error: string; created_at: string }[];
  onRefresh: () => Promise<void>;
  onToast: (message: string) => void;
}) {
  const [selectedProgram, setSelectedProgram] = useState<number | "">("");
  const [consent, setConsent] = useState(false);
  const [notes, setNotes] = useState("");
  const [editingRegistrationId, setEditingRegistrationId] = useState<number | null>(null);
  const [questionnaire, setQuestionnaire] = useState<Questionnaire | null>(null);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [equivalenceProgramId, setEquivalenceProgramId] = useState<number | "">("");
  const [previousInstitution, setPreviousInstitution] = useState("");
  const [previousQualification, setPreviousQualification] = useState("");
  const [awardYear, setAwardYear] = useState("");
  const [equivalenceNotes, setEquivalenceNotes] = useState("");
  const [equivalenceSubjects, setEquivalenceSubjects] = useState<
    EquivalenceDossierInput["subjects"]
  >([{ previous_subject: "", description: "", credits: null, grade: "" }]);
  const [equivalenceConsent, setEquivalenceConsent] = useState(false);
  const [editingEquivalenceId, setEditingEquivalenceId] = useState<number | null>(null);
  const [equivalenceError, setEquivalenceError] = useState("");
  const [appointmentSlots, setAppointmentSlots] = useState<AppointmentSlot[]>([]);
  const [appointmentSlotError, setAppointmentSlotError] = useState("");
  const [bookingSlotId, setBookingSlotId] = useState<number | null>(null);
  const currentQuestion = questionnaire?.questions[questionIndex] ?? null;
  const isLastQuestion =
    questionnaire !== null && questionIndex === questionnaire.questions.length - 1;

  useEffect(() => {
    void api<AppointmentSlot[]>("/api/appointment-slots")
      .then(setAppointmentSlots)
      .catch((caught) => setAppointmentSlotError(messageOf(caught)));
  }, []);

  function resetRegistrationForm() {
    setSelectedProgram("");
    setConsent(false);
    setNotes("");
    setEditingRegistrationId(null);
  }

  function editDraft(registration: Registration) {
    setSelectedProgram(registration.program.id);
    setConsent(false);
    setNotes(registration.notes);
    setEditingRegistrationId(registration.id);
    document.getElementById("registration-form")?.scrollIntoView({ behavior: "smooth" });
  }

  function resetEquivalenceForm() {
    setEquivalenceProgramId("");
    setPreviousInstitution("");
    setPreviousQualification("");
    setAwardYear("");
    setEquivalenceNotes("");
    setEquivalenceSubjects([
      { previous_subject: "", description: "", credits: null, grade: "" },
    ]);
    setEquivalenceConsent(false);
    setEditingEquivalenceId(null);
    setEquivalenceError("");
  }

  function editEquivalenceDossier(dossier: EquivalenceDossier) {
    setEquivalenceProgramId(dossier.program.id);
    setPreviousInstitution(dossier.previous_institution);
    setPreviousQualification(dossier.previous_qualification);
    setAwardYear(dossier.award_year ?? "");
    setEquivalenceNotes(dossier.candidate_notes);
    setEquivalenceSubjects(
      dossier.subjects.map((subject) => ({
        previous_subject: subject.previous_subject,
        description: subject.description,
        credits: subject.credits,
        grade: subject.grade,
      })),
    );
    setEquivalenceConsent(false);
    setEditingEquivalenceId(dossier.id);
    document.getElementById("equivalence-form")?.scrollIntoView({ behavior: "smooth" });
  }

  function updateEquivalenceSubject(
    index: number,
    patch: Partial<EquivalenceDossierInput["subjects"][number]>,
  ) {
    setEquivalenceSubjects((current) =>
      current.map((subject, subjectIndex) =>
        subjectIndex === index ? { ...subject, ...patch } : subject,
      ),
    );
  }

  async function persistEquivalenceDraft() {
    if (equivalenceProgramId === "") {
      throw new Error("Choose a programme for the equivalence review.");
    }
    const payload: EquivalenceDossierInput = {
      program_id: equivalenceProgramId,
      previous_institution: previousInstitution,
      previous_qualification: previousQualification,
      award_year: awardYear.trim() || null,
      candidate_notes: equivalenceNotes,
      subjects: equivalenceSubjects,
    };
    if (editingEquivalenceId !== null) {
      await api(`/api/equivalence-dossiers/${editingEquivalenceId}`, {
        method: "PUT",
        body: jsonBody(payload),
      });
      return editingEquivalenceId;
    }
    const result = await api<{ dossier: EquivalenceDossier }>("/api/equivalence-dossiers", {
      method: "POST",
      body: jsonBody(payload),
    });
    setEditingEquivalenceId(result.dossier.id);
    return result.dossier.id;
  }

  async function saveEquivalenceDraft() {
    setEquivalenceError("");
    setBusy(true);
    try {
      await persistEquivalenceDraft();
      resetEquivalenceForm();
      await onRefresh();
      onToast("Equivalence dossier saved privately as a draft.");
    } catch (caught) {
      setEquivalenceError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  async function submitEquivalenceDossier(event: FormEvent) {
    event.preventDefault();
    setEquivalenceError("");
    setBusy(true);
    try {
      const dossierId = await persistEquivalenceDraft();
      await api(`/api/equivalence-dossiers/${dossierId}/submit`, {
        method: "POST",
        body: jsonBody({ consent: equivalenceConsent }),
      });
      resetEquivalenceForm();
      await onRefresh();
      onToast("Equivalence dossier submitted for human academic review.");
    } catch (caught) {
      setEquivalenceError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  async function saveDraft() {
    if (!selectedProgram) return;
    setError("");
    setBusy(true);
    try {
      const payload = { program_id: selectedProgram, notes };
      if (editingRegistrationId !== null) {
        await api(`/api/preregistrations/${editingRegistrationId}/draft`, {
          method: "PUT",
          body: jsonBody(payload),
        });
      } else {
        await api("/api/preregistrations", {
          method: "POST",
          body: jsonBody({ ...payload, consent: false, save_as_draft: true }),
        });
      }
      resetRegistrationForm();
      await onRefresh();
      onToast("Draft saved. It will not be sent to advisers until you submit it.");
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  async function register(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (editingRegistrationId !== null) {
        await api(`/api/preregistrations/${editingRegistrationId}/draft`, {
          method: "PUT",
          body: jsonBody({ program_id: selectedProgram, notes }),
        });
        await api(`/api/preregistrations/${editingRegistrationId}/submit`, {
          method: "POST",
          body: jsonBody({ consent }),
        });
      } else {
        await api("/api/preregistrations", {
          method: "POST",
          body: jsonBody({ program_id: selectedProgram, consent, notes }),
        });
      }
      resetRegistrationForm();
      await onRefresh();
      onToast("Pre-registration submitted for adviser review.");
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  async function startQuiz(programId: number) {
    setError("");
    setBusy(true);
    try {
      const quiz = await api<Questionnaire>(`/api/quizzes?program_id=${programId}`, { method: "POST" });
      setQuestionnaire(quiz);
      setQuestionIndex(0);
      setAnswers({});
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  async function submitQuiz(event: FormEvent) {
    event.preventDefault();
    if (!questionnaire) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ completion_score: number; summary: string }>(
        `/api/quizzes/${questionnaire.id}/submit`,
        { method: "POST", body: jsonBody({ answers }) },
      );
      onToast(`Questionnaire shared with the interview team. ${result.completion_score}% of questions answered.`);
      setQuestionnaire(null);
      await onRefresh();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  async function continueQuiz() {
    if (!questionnaire || !currentQuestion) return;
    setBusy(true);
    setError("");
    try {
      const progress = await api<{
        questions: Questionnaire["questions"];
        next_question: Questionnaire["questions"][number] | null;
        complete: boolean;
      }>(`/api/quizzes/${questionnaire.id}/responses`, {
        method: "POST",
        body: jsonBody({
          question_id: currentQuestion.id,
          answer: answers[currentQuestion.id],
        }),
      });
      setQuestionnaire({ ...questionnaire, questions: progress.questions });
      setQuestionIndex(
        progress.next_question
          ? progress.questions.findIndex(
              (question) => question.id === progress.next_question?.id,
            )
          : progress.questions.length,
      );
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  async function appointmentResponse(id: number, action: "confirm" | "decline") {
    setError("");
    try {
      await api(`/api/appointments/${id}?action=${action}`, { method: "PATCH" });
      await onRefresh();
    } catch (caught) {
      setError(messageOf(caught));
    }
  }

  async function bookAppointmentSlot(slotId: number) {
    setBookingSlotId(slotId);
    setAppointmentSlotError("");
    try {
      await api(`/api/appointment-slots/${slotId}/book`, { method: "POST" });
      await onRefresh();
      setAppointmentSlots(await api<AppointmentSlot[]>("/api/appointment-slots"));
      onToast("Interview slot booked and confirmed.");
    } catch (caught) {
      setAppointmentSlotError(messageOf(caught));
    } finally {
      setBookingSlotId(null);
    }
  }

  return (
    <div className="journey-layout">
      <div className="journey-main">
        <section className="journey-section">
          <div className="section-title"><div><Heading size="5">Pre-registration</Heading><Text size="2" color="gray">Share a programme choice with the academic team.</Text></div><Badge color="gray" variant="soft">Human review</Badge></div>
          <form id="registration-form" className="stack-form" onSubmit={register}>
            <Field label="Programme" id="registration-programme">
              <Select.Root value={selectedProgram ? String(selectedProgram) : ""} onValueChange={(value) => setSelectedProgram(Number(value))}>
                <Select.Trigger id="registration-programme" placeholder="Choose a programme" />
                <Select.Content>{programs.map((program) => <Select.Item key={program.id} value={String(program.id)}>{program.institution} / {program.title}{program.is_sample ? " / sample" : ""}</Select.Item>)}</Select.Content>
              </Select.Root>
            </Field>
            <Field label="Anything else you would like the adviser to know?" id="registration-notes">
              <TextArea id="registration-notes" value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} maxLength={2000} />
            </Field>
            <label className="consent-row">
              <Checkbox checked={consent} onCheckedChange={(checked) => setConsent(checked === true)} />
              <Text size="2">I agree to share my account and orientation details with the relevant admissions team so they can review this pre-registration request.</Text>
            </label>
            {error && <p className="inline-error" role="alert">{error}</p>}
            <Flex gap="2">
              <Button type="button" variant="soft" onClick={() => void saveDraft()} disabled={busy || !selectedProgram}>{busy ? "Saving…" : "Save draft"}</Button>
              {editingRegistrationId !== null && <Button type="button" variant="soft" onClick={resetRegistrationForm} disabled={busy}>Cancel editing</Button>}
              <Button type="submit" disabled={busy || !selectedProgram || !consent}>{busy ? "Submitting…" : editingRegistrationId !== null ? "Update and submit" : "Submit for review"}</Button>
            </Flex>
            <Text size="1" color="gray">Submitting a request does not confirm admission or reserve a place.</Text>
          </form>
        </section>

        <section className="journey-section">
          <div className="section-title"><div><Heading size="5">Your requests</Heading><Text size="2" color="gray">Academic teams review requests and record official updates.</Text></div></div>
          {registrations.length ? (
            <div className="journey-list">
              {registrations.map((registration) => (
                <article className="journey-row" key={registration.id}>
                  <div><Text weight="bold" size="2">{registration.program.title}</Text><Text as="p" size="1" color="gray">{registration.program.institution} / {registration.status === "draft" ? "saved" : "requested"} {dateLabel(registration.created_at)}</Text></div>
                  <StatusBadge value={registration.status} sample={registration.program.is_sample} />
                  {registration.status === "draft"
                    ? <Button size="1" variant="soft" onClick={() => editDraft(registration)} disabled={busy}>Edit draft</Button>
                    : <Button size="1" variant="soft" onClick={() => void startQuiz(registration.program.id)} disabled={busy}>Prepare for interview</Button>}
                </article>
              ))}
            </div>
          ) : <div className="empty-state"><Text weight="bold">No pre-registration requests yet</Text><Text size="2" color="gray">When you are ready, choose a programme above to start.</Text></div>}
        </section>

        <section className="journey-section">
          <div className="section-title">
            <div>
              <Heading size="5">Equivalence review</Heading>
              <Text size="2" color="gray">Share previous-study details for a human academic comparison. No automatic equivalency decision is made.</Text>
            </div>
            <Badge color="gray" variant="soft">Human review</Badge>
          </div>
          <form id="equivalence-form" className="stack-form" onSubmit={submitEquivalenceDossier}>
            <Field label="Target programme" id="equivalence-programme">
              <Select.Root value={equivalenceProgramId ? String(equivalenceProgramId) : ""} onValueChange={(value) => setEquivalenceProgramId(Number(value))}>
                <Select.Trigger id="equivalence-programme" placeholder="Choose a programme" />
                <Select.Content>{programs.map((program) => <Select.Item key={program.id} value={String(program.id)}>{program.institution} / {program.title}{program.is_sample ? " / sample" : ""}</Select.Item>)}</Select.Content>
              </Select.Root>
            </Field>
            <Field label="Previous institution" id="equivalence-institution">
              <TextField.Root id="equivalence-institution" required minLength={2} maxLength={160} value={previousInstitution} onChange={(event) => setPreviousInstitution(event.target.value)} />
            </Field>
            <Field label="Previous qualification" id="equivalence-qualification">
              <TextField.Root id="equivalence-qualification" required minLength={2} maxLength={160} value={previousQualification} onChange={(event) => setPreviousQualification(event.target.value)} />
            </Field>
            <Field label="Award year (optional)" id="equivalence-year">
              <TextField.Root id="equivalence-year" maxLength={32} value={awardYear} onChange={(event) => setAwardYear(event.target.value)} />
            </Field>
            <Field label="Notes for the academic reviewer (optional)" id="equivalence-notes">
              <TextArea id="equivalence-notes" rows={2} maxLength={2000} value={equivalenceNotes} onChange={(event) => setEquivalenceNotes(event.target.value)} />
            </Field>
            <div className="stack-form">
              <div className="section-title"><div><Heading size="3">Previous subjects</Heading><Text size="1" color="gray">List the subjects you completed. Attachments are not supported yet.</Text></div><Button type="button" size="1" variant="soft" onClick={() => setEquivalenceSubjects([...equivalenceSubjects, { previous_subject: "", description: "", credits: null, grade: "" }])} disabled={busy || equivalenceSubjects.length >= 40}>Add subject</Button></div>
              {equivalenceSubjects.map((subject, index) => (
                <div className="review-block stack-form" key={index}>
                  <Field label={`Subject ${index + 1}`} id={`equivalence-subject-${index}`}>
                    <TextField.Root id={`equivalence-subject-${index}`} required minLength={2} maxLength={160} value={subject.previous_subject} onChange={(event) => updateEquivalenceSubject(index, { previous_subject: event.target.value })} />
                  </Field>
                  <Field label="Description or syllabus summary" id={`equivalence-description-${index}`}>
                    <TextArea id={`equivalence-description-${index}`} rows={2} maxLength={2000} value={subject.description} onChange={(event) => updateEquivalenceSubject(index, { description: event.target.value })} />
                  </Field>
                  <Field label="Credits (optional)" id={`equivalence-credits-${index}`}>
                    <TextField.Root id={`equivalence-credits-${index}`} type="number" min="0.01" step="0.01" value={subject.credits ?? ""} onChange={(event) => updateEquivalenceSubject(index, { credits: event.target.value ? Number(event.target.value) : null })} />
                  </Field>
                  <Field label="Grade (optional)" id={`equivalence-grade-${index}`}>
                    <TextField.Root id={`equivalence-grade-${index}`} maxLength={80} value={subject.grade} onChange={(event) => updateEquivalenceSubject(index, { grade: event.target.value })} />
                  </Field>
                  {equivalenceSubjects.length > 1 && <Button type="button" size="1" variant="soft" color="gray" onClick={() => setEquivalenceSubjects(equivalenceSubjects.filter((_, subjectIndex) => subjectIndex !== index))} disabled={busy}>Remove subject</Button>}
                </div>
              ))}
            </div>
            <label className="consent-row">
              <Checkbox checked={equivalenceConsent} onCheckedChange={(checked) => setEquivalenceConsent(checked === true)} />
              <Text size="2">I consent to sharing these prior-study details with the academic team for human review.</Text>
            </label>
            {equivalenceError && <p className="inline-error" role="alert">{equivalenceError}</p>}
            <Flex gap="2">
              <Button type="button" variant="soft" onClick={() => void saveEquivalenceDraft()} disabled={busy || !equivalenceProgramId}>{busy ? "Saving…" : "Save private draft"}</Button>
              {editingEquivalenceId !== null && <Button type="button" variant="soft" onClick={resetEquivalenceForm} disabled={busy}>Cancel editing</Button>}
              <Button type="submit" disabled={busy || !equivalenceProgramId || !equivalenceConsent}>{busy ? "Submitting…" : editingEquivalenceId !== null ? "Update and resubmit" : "Submit for human review"}</Button>
            </Flex>
          </form>
          <div className="journey-list">
            {equivalenceDossiers.map((dossier) => (
              <article className="journey-row" key={dossier.id}>
                <div>
                  <Text weight="bold" size="2">{dossier.program.title}</Text>
                  <Text as="p" size="1" color="gray">{dossier.previous_qualification} / {dossier.previous_institution}{dossier.award_year ? ` / ${dossier.award_year}` : ""}</Text>
                  {dossier.reviewer_notes && <Text as="p" size="2">Reviewer: {dossier.reviewer_notes}</Text>}
                  {dossier.subjects.map((subject) => (
                    <Text as="p" size="1" color="gray" key={subject.id}>
                      {subject.previous_subject}: {subject.comparison_outcome.replace(/_/g, " ")}
                      {subject.reviewer_notes ? ` / ${subject.reviewer_notes}` : ""}
                    </Text>
                  ))}
                </div>
                <StatusBadge value={dossier.status} />
                {(dossier.status === "draft" || dossier.status === "needs_information") && (
                  <Button size="1" variant="soft" onClick={() => editEquivalenceDossier(dossier)} disabled={busy}>Edit dossier</Button>
                )}
              </article>
            ))}
            {equivalenceDossiers.length === 0 && <div className="empty-state"><Text size="2" color="gray">No equivalence dossiers yet. Drafts remain private until you consent and submit them.</Text></div>}
          </div>
        </section>

        {questionnaire && (
          <section className="journey-section quiz-section">
            <div className="section-title"><div><Heading size="5">Interview preparation</Heading><Text size="2" color="gray">{questionnaire.program.title}</Text></div><Badge color="amber" variant="soft">Exploratory</Badge></div>
            <Text size="2" color="gray">Your answer may change the next follow-up question. Responses are shared with an adviser and are not scored or used for an automated decision.</Text>
            <form className="stack-form" onSubmit={submitQuiz}>
              {currentQuestion && (
                <fieldset className="quiz-question" key={currentQuestion.id}>
                  <legend className="field-label">{currentQuestion.question}</legend>
                  {currentQuestion.type === "multi" && (currentQuestion.options ?? []).map((option) => (
                    <label className="quiz-option" key={option}>
                      <Checkbox
                        checked={Array.isArray(answers[currentQuestion.id]) && (answers[currentQuestion.id] as string[]).includes(option)}
                        onCheckedChange={(checked) => {
                          const current = Array.isArray(answers[currentQuestion.id]) ? answers[currentQuestion.id] as string[] : [];
                          setAnswers({ ...answers, [currentQuestion.id]: checked ? [...current, option] : current.filter((value) => value !== option) });
                        }}
                      />
                      <Text size="2">{option}</Text>
                    </label>
                  ))}
                  {currentQuestion.type === "single" && (currentQuestion.options ?? []).map((option) => (
                    <label className="quiz-option" key={option}>
                      <input type="radio" name={currentQuestion.id} checked={answers[currentQuestion.id] === option} onChange={() => setAnswers({ ...answers, [currentQuestion.id]: option })} />
                      <Text size="2">{option}</Text>
                    </label>
                  ))}
                  {currentQuestion.type === "text" && <TextArea aria-label={currentQuestion.question} rows={2} maxLength={2000} value={String(answers[currentQuestion.id] ?? "")} onChange={(event) => setAnswers({ ...answers, [currentQuestion.id]: event.target.value })} />}
                </fieldset>
              )}
              {questionnaire && !currentQuestion && (
                <Text size="2" color="gray">All prompts are complete. Review your responses, then share them with the interview team if you choose.</Text>
              )}
              {currentQuestion && <Text size="1" color="gray">Question {questionIndex + 1} of {questionnaire.questions.length}</Text>}
              {error && <p className="inline-error" role="alert">{error}</p>}
              <Flex gap="2">
                {!currentQuestion
                  ? <Button type="submit" disabled={busy}>{busy ? "Sending…" : "Share advisory interview report"}</Button>
                  : <Button type="button" onClick={() => void continueQuiz()} disabled={busy || !hasInterviewAnswer(answers[currentQuestion.id])}>{busy ? "Saving…" : isLastQuestion ? "Finish prompts" : "Continue"}</Button>}
                <Button type="button" variant="soft" onClick={() => setQuestionnaire(null)}>Close</Button>
              </Flex>
            </form>
          </section>
        )}
      </div>

      <aside className="journey-aside">
        <Card className="aside-card">
          <Heading size="4">Your interview times</Heading>
          <Text size="2" color="gray">Review coordinator proposals or book one of the published available slots.</Text>
          {appointments.length ? appointments.map((appointment) => (
            <div className="appointment-item" key={appointment.id}>
              <Text weight="bold" size="2">{dateLabel(appointment.starts_at)}</Text>
              <Text size="1" color="gray">{appointment.duration_minutes} minutes / {appointment.mode === "online" ? "Online" : appointment.location || "On campus"}</Text>
              <StatusBadge value={appointment.status} />
              {appointment.status === "proposed" && (
                <Flex gap="2">
                  <Button size="1" onClick={() => void appointmentResponse(appointment.id, "confirm")}>Confirm</Button>
                  <Button size="1" variant="soft" color="gray" onClick={() => void appointmentResponse(appointment.id, "decline")}>Decline</Button>
                </Flex>
              )}
            </div>
          )) : <div className="empty-state"><Text size="2" color="gray">No interview time has been proposed.</Text></div>}
          <section className="appointment-slots" aria-label="Available interview slots">
            <Text size="2" weight="bold">Available interview slots</Text>
            {appointmentSlots.length ? appointmentSlots.map((slot) => (
              <div className="appointment-item" key={slot.id}>
                <Text weight="bold" size="2">{dateLabel(slot.starts_at)}</Text>
                <Text size="1" color="gray">{slot.duration_minutes} minutes / {slot.mode === "online" ? "Online" : slot.location || "On campus"}</Text>
                <Button size="1" onClick={() => void bookAppointmentSlot(slot.id)} disabled={bookingSlotId !== null}>
                  {bookingSlotId === slot.id ? "Booking…" : "Book this slot"}
                </Button>
              </div>
            )) : <div className="empty-state"><Text size="2" color="gray">No future interview slots are currently published.</Text></div>}
          </section>
          {appointmentSlotError && <p className="inline-error" role="alert">{appointmentSlotError}</p>}
        </Card>
        <Card className="aside-card">
          <Heading size="4">Updates</Heading>
          {notifications.length ? notifications.slice(0, 5).map((notification) => (
            <div className="notification-item" key={notification.id}>
              <Text size="2" weight="bold">{notification.subject}</Text>
              <Text size="1" color="gray">{statusNames[notification.delivery_status] ?? notification.delivery_status} / {dateLabel(notification.created_at)}</Text>
              {notification.delivery_status !== "sent" && <Text size="1" color="amber">{notification.error || "Email sending is not configured. This update is available here."}</Text>}
            </div>
          )) : <Text size="2" color="gray">Updates about your request will appear here.</Text>}
        </Card>
      </aside>
    </div>
  );
}

function CatalogManager({
  programs,
  onRefresh,
  canEdit,
}: {
  programs: Program[];
  onRefresh: () => Promise<void>;
  canEdit: boolean;
}) {
  const blank = {
    code: "",
    institution: "IIT" as "IIT" | "ISB",
    title: "",
    level: "",
    summary: "",
    duration: "",
    prerequisites: "",
    tuition: "",
    subjects: "",
    specialties: "",
    tuition_records: [] as TuitionRecordInput[],
    admission_requirements: [] as AdmissionRequirementInput[],
    careers: "",
    source_url: "",
    is_sample: false,
    is_active: true,
  };
  const [draft, setDraft] = useState(blank);
  const [editing, setEditing] = useState<number | null>(null);
  const [viewing, setViewing] = useState<Program | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function startEdit(program: Program) {
    setEditing(program.id);
    setDraft({
      ...program,
      subjects: program.subjects.join(", "),
      specialties: program.specialties.join(", "),
      tuition_records: program.tuition_records.map(({ id, ...record }) => record),
      admission_requirements: program.admission_requirements.map(({ id, ...record }) => record),
      careers: program.careers.join(", "),
      source_url: program.source_url ?? "",
    });
  }
  function reset() { setEditing(null); setDraft(blank); }
  function updateTuitionRecord(index: number, patch: Partial<TuitionRecordInput>) {
    setDraft((current) => ({
      ...current,
      tuition_records: current.tuition_records.map((record, itemIndex) =>
        itemIndex === index ? { ...record, ...patch } : record
      ),
    }));
  }
  function updateAdmissionRequirement(index: number, patch: Partial<AdmissionRequirementInput>) {
    setDraft((current) => ({
      ...current,
      admission_requirements: current.admission_requirements.map((requirement, itemIndex) =>
        itemIndex === index ? { ...requirement, ...patch } : requirement
      ),
    }));
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const payload = {
      ...draft,
      subjects: draft.subjects.split(",").map((item) => item.trim()).filter(Boolean),
      specialties: draft.specialties.split(",").map((item) => item.trim()).filter(Boolean),
      careers: draft.careers.split(",").map((item) => item.trim()).filter(Boolean),
      tuition_records: draft.tuition_records.filter((record) => record.amount > 0),
      admission_requirements: draft.admission_requirements.filter((record) => record.description.trim()),
      source_url: draft.source_url || null,
    };
    try {
      await api(editing ? `/api/programs/${editing}` : "/api/programs", {
        method: editing ? "PUT" : "POST",
        body: jsonBody(payload),
      });
      await onRefresh();
      reset();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="catalog-layout">
      <section className="journey-section">
        <div className="section-title"><div><Heading size="5">Programme catalogue</Heading><Text size="2" color="gray">Only verified records should be used for candidate guidance.</Text></div><Badge color="amber" variant="soft">{programs.filter((program) => program.is_sample).length} sample records</Badge></div>
        <ProgramList
          programs={programs}
          onSelect={canEdit ? startEdit : setViewing}
          actionLabel={canEdit ? "Edit programme" : "View programme"}
        />
      </section>
      {canEdit && (
        <aside className="journey-section">
          <div className="section-title"><Heading size="4">{editing ? "Edit programme" : "Add a programme"}</Heading>{editing && <Button size="1" variant="soft" onClick={reset}>Cancel</Button>}</div>
          <form className="stack-form" onSubmit={submit}>
            <div className="form-grid">
              <Field label="Programme code" id="catalog-code"><TextField.Root id="catalog-code" required value={draft.code} onChange={(event) => setDraft({ ...draft, code: event.target.value })} /></Field>
              <Field label="Institution" id="catalog-institution">
                <Select.Root value={draft.institution} onValueChange={(institution: "IIT" | "ISB") => setDraft({ ...draft, institution })}><Select.Trigger id="catalog-institution" /><Select.Content><Select.Item value="IIT">IIT</Select.Item><Select.Item value="ISB">ISB</Select.Item></Select.Content></Select.Root>
              </Field>
            </div>
            <Field label="Programme title" id="catalog-title"><TextField.Root id="catalog-title" required value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></Field>
            <div className="form-grid">
              <Field label="Level" id="catalog-level"><TextField.Root id="catalog-level" required value={draft.level} onChange={(event) => setDraft({ ...draft, level: event.target.value })} /></Field>
              <Field label="Duration" id="catalog-duration"><TextField.Root id="catalog-duration" value={draft.duration} onChange={(event) => setDraft({ ...draft, duration: event.target.value })} /></Field>
            </div>
            <Field label="Verified summary" id="catalog-summary"><TextArea id="catalog-summary" value={draft.summary} onChange={(event) => setDraft({ ...draft, summary: event.target.value })} rows={4} /></Field>
            <Field label="Prerequisites" id="catalog-prerequisites"><TextArea id="catalog-prerequisites" value={draft.prerequisites} onChange={(event) => setDraft({ ...draft, prerequisites: event.target.value })} rows={2} /></Field>
            <Field label="Verified tuition and fee information" id="catalog-tuition" hint="Leave blank until an official amount and source are available."><TextArea id="catalog-tuition" value={draft.tuition} onChange={(event) => setDraft({ ...draft, tuition: event.target.value })} rows={2} /></Field>
            <Field label="Subjects, separated by commas" id="catalog-subjects"><TextField.Root id="catalog-subjects" value={draft.subjects} onChange={(event) => setDraft({ ...draft, subjects: event.target.value })} /></Field>
            <Field label="Specialties, separated by commas" id="catalog-specialties"><TextField.Root id="catalog-specialties" value={draft.specialties} onChange={(event) => setDraft({ ...draft, specialties: event.target.value })} /></Field>
            <div className="stack-form">
              <div className="section-title">
                <div><Heading size="3">Structured tuition</Heading><Text size="1" color="gray">Published rates require an academic year and candidate category.</Text></div>
                <Button type="button" size="1" variant="soft" onClick={() => setDraft((current) => ({ ...current, tuition_records: [...current.tuition_records, { fee_type: "tuition", amount: 0, currency_code: "TND", academic_year: null, candidate_category: null, billing_period_months: null, annual_increase_percent: null, status: "draft", source_url: null, notes: "" }] }))}>Add fee</Button>
              </div>
              {draft.tuition_records.map((record, index) => (
                <div className="stack-form" key={`tuition-${index}`}>
                  <div className="form-grid">
                    <Field label="Fee type" id={`tuition-${index}-type`}>
                      <Select.Root value={record.fee_type} onValueChange={(fee_type: TuitionRecordInput["fee_type"]) => updateTuitionRecord(index, { fee_type })}><Select.Trigger id={`tuition-${index}-type`} /><Select.Content><Select.Item value="tuition">Tuition</Select.Item><Select.Item value="registration">Registration</Select.Item><Select.Item value="other">Other</Select.Item></Select.Content></Select.Root>
                    </Field>
                    <Field label="Amount" id={`tuition-${index}-amount`}><TextField.Root id={`tuition-${index}-amount`} type="number" min="0.01" step="0.01" value={record.amount} onChange={(event) => updateTuitionRecord(index, { amount: Number(event.target.value) })} /></Field>
                    <Field label="Currency code" id={`tuition-${index}-currency`}><TextField.Root id={`tuition-${index}-currency`} maxLength={3} value={record.currency_code} onChange={(event) => updateTuitionRecord(index, { currency_code: event.target.value })} /></Field>
                    <Field label="Academic year" id={`tuition-${index}-year`}><TextField.Root id={`tuition-${index}-year`} placeholder="e.g. 2026-2027" value={record.academic_year ?? ""} onChange={(event) => updateTuitionRecord(index, { academic_year: event.target.value || null })} /></Field>
                    <Field label="Candidate category" id={`tuition-${index}-category`}><TextField.Root id={`tuition-${index}-category`} placeholder="e.g. Tunisian" value={record.candidate_category ?? ""} onChange={(event) => updateTuitionRecord(index, { candidate_category: event.target.value || null })} /></Field>
                    <Field label="Billing period (months)" id={`tuition-${index}-period`}><TextField.Root id={`tuition-${index}-period`} type="number" min="1" max="24" value={record.billing_period_months ?? ""} onChange={(event) => updateTuitionRecord(index, { billing_period_months: event.target.value ? Number(event.target.value) : null })} /></Field>
                    <Field label="Annual increase (%)" id={`tuition-${index}-increase`}><TextField.Root id={`tuition-${index}-increase`} type="number" min="0" max="100" step="0.01" value={record.annual_increase_percent ?? ""} onChange={(event) => updateTuitionRecord(index, { annual_increase_percent: event.target.value ? Number(event.target.value) : null })} /></Field>
                    <Field label="Record status" id={`tuition-${index}-status`}>
                      <Select.Root value={record.status} onValueChange={(status: TuitionRecordInput["status"]) => updateTuitionRecord(index, { status })}><Select.Trigger id={`tuition-${index}-status`} /><Select.Content><Select.Item value="draft">Draft</Select.Item><Select.Item value="published">Published</Select.Item><Select.Item value="archived">Archived</Select.Item></Select.Content></Select.Root>
                    </Field>
                  </div>
                  <Field label="Fee source URL" id={`tuition-${index}-source`}><TextField.Root id={`tuition-${index}-source`} type="url" value={record.source_url ?? ""} onChange={(event) => updateTuitionRecord(index, { source_url: event.target.value || null })} /></Field>
                  <Button type="button" size="1" variant="soft" color="red" onClick={() => setDraft((current) => ({ ...current, tuition_records: current.tuition_records.filter((_, itemIndex) => itemIndex !== index) }))}>Remove fee</Button>
                </div>
              ))}
            </div>
            <div className="stack-form">
              <div className="section-title">
                <div><Heading size="3">Structured admission requirements</Heading><Text size="1" color="gray">Published requirements require an academic year and candidate category.</Text></div>
                <Button type="button" size="1" variant="soft" onClick={() => setDraft((current) => ({ ...current, admission_requirements: [...current.admission_requirements, { requirement_type: "general", description: "", academic_year: null, candidate_category: null, status: "draft", source_url: null }] }))}>Add requirement</Button>
              </div>
              {draft.admission_requirements.map((requirement, index) => (
                <div className="stack-form" key={`admission-${index}`}>
                  <Field label="Requirement description" id={`admission-${index}-description`}><TextArea id={`admission-${index}-description`} value={requirement.description} onChange={(event) => updateAdmissionRequirement(index, { description: event.target.value })} rows={2} /></Field>
                  <div className="form-grid">
                    <Field label="Requirement type" id={`admission-${index}-type`}>
                      <Select.Root value={requirement.requirement_type} onValueChange={(requirement_type: AdmissionRequirementInput["requirement_type"]) => updateAdmissionRequirement(index, { requirement_type })}><Select.Trigger id={`admission-${index}-type`} /><Select.Content>{["general", "diploma", "subject", "language", "document", "selection", "other"].map((type) => <Select.Item key={type} value={type}>{type}</Select.Item>)}</Select.Content></Select.Root>
                    </Field>
                    <Field label="Academic year" id={`admission-${index}-year`}><TextField.Root id={`admission-${index}-year`} placeholder="e.g. 2026-2027" value={requirement.academic_year ?? ""} onChange={(event) => updateAdmissionRequirement(index, { academic_year: event.target.value || null })} /></Field>
                    <Field label="Candidate category" id={`admission-${index}-category`}><TextField.Root id={`admission-${index}-category`} placeholder="e.g. Tunisian" value={requirement.candidate_category ?? ""} onChange={(event) => updateAdmissionRequirement(index, { candidate_category: event.target.value || null })} /></Field>
                    <Field label="Record status" id={`admission-${index}-status`}>
                      <Select.Root value={requirement.status} onValueChange={(status: AdmissionRequirementInput["status"]) => updateAdmissionRequirement(index, { status })}><Select.Trigger id={`admission-${index}-status`} /><Select.Content><Select.Item value="draft">Draft</Select.Item><Select.Item value="published">Published</Select.Item><Select.Item value="archived">Archived</Select.Item></Select.Content></Select.Root>
                    </Field>
                  </div>
                  <Field label="Requirement source URL" id={`admission-${index}-source`}><TextField.Root id={`admission-${index}-source`} type="url" value={requirement.source_url ?? ""} onChange={(event) => updateAdmissionRequirement(index, { source_url: event.target.value || null })} /></Field>
                  <Button type="button" size="1" variant="soft" color="red" onClick={() => setDraft((current) => ({ ...current, admission_requirements: current.admission_requirements.filter((_, itemIndex) => itemIndex !== index) }))}>Remove requirement</Button>
                </div>
              ))}
            </div>
            <Field label="Career outcomes, separated by commas" id="catalog-careers"><TextField.Root id="catalog-careers" value={draft.careers} onChange={(event) => setDraft({ ...draft, careers: event.target.value })} /></Field>
            <Field label="Official source URL" id="catalog-source"><TextField.Root id="catalog-source" type="url" value={draft.source_url} onChange={(event) => setDraft({ ...draft, source_url: event.target.value })} /></Field>
            <label className="consent-row"><Checkbox checked={draft.is_sample} onCheckedChange={(checked) => setDraft({ ...draft, is_sample: checked === true })} /><Text size="2">This is demonstration data, not official information.</Text></label>
            <label className="consent-row"><Checkbox checked={draft.is_active} onCheckedChange={(checked) => setDraft({ ...draft, is_active: checked === true })} /><Text size="2">Visible to candidates</Text></label>
            {error && <p className="inline-error" role="alert">{error}</p>}
            <Button type="submit" disabled={busy}>{busy ? "Saving…" : editing ? "Save changes" : "Add programme"}</Button>
          </form>
        </aside>
      )}
      {!canEdit && (
        <Dialog.Root open={Boolean(viewing)} onOpenChange={(open) => { if (!open) setViewing(null); }}>
          <Dialog.Content maxWidth="520px">
            <Dialog.Title>{viewing?.title}</Dialog.Title>
            <Flex gap="2" wrap="wrap">
              <Badge color={viewing?.institution === "IIT" ? "blue" : "green"} variant="soft">{viewing?.institution}</Badge>
              {viewing?.is_sample && <Badge color="amber" variant="soft">Sample, not official</Badge>}
            </Flex>
            <Text as="p" size="2">{viewing?.summary}</Text>
            <Separator size="4" />
            <Text as="p" size="2"><b>Level:</b> {viewing?.level || "Not provided"}</Text>
            <Text as="p" size="2"><b>Duration:</b> {viewing?.duration || "Not provided"}</Text>
            <Text as="p" size="2"><b>Prerequisites:</b> {viewing?.prerequisites || "Not provided"}</Text>
            <Text as="p" size="2"><b>Tuition:</b> {viewing?.tuition || "Not provided"}</Text>
            <Text as="p" size="2"><b>Subjects:</b> {viewing?.subjects.join(", ") || "Not provided"}</Text>
            <Text as="p" size="2"><b>Specialties:</b> {viewing?.specialties.join(", ") || "Not provided"}</Text>
            {viewing?.tuition_records.map((record) => (
              <Text as="p" size="2" key={`fee-${record.id}`}>
                <b>{record.fee_type}:</b> {record.amount.toFixed(2)} {record.currency_code}
                {record.billing_period_months ? ` / ${record.billing_period_months} months` : ""}
                {record.candidate_category ? ` / ${record.candidate_category}` : ""}
                {record.academic_year ? ` / ${record.academic_year}` : ""}
              </Text>
            ))}
            {viewing?.admission_requirements.map((requirement) => (
              <Text as="p" size="2" key={`requirement-${requirement.id}`}>
                <b>{requirement.requirement_type} requirement:</b> {requirement.description}
                {requirement.candidate_category ? ` / ${requirement.candidate_category}` : ""}
                {requirement.academic_year ? ` / ${requirement.academic_year}` : ""}
              </Text>
            ))}
            <Text as="p" size="2"><b>Career outcomes:</b> {viewing?.careers.join(", ") || "Not provided"}</Text>
            {viewing?.source_url && <a className="source-link" href={viewing.source_url} target="_blank" rel="noreferrer">Open programme source</a>}
            <Dialog.Close><Button variant="soft">Close</Button></Dialog.Close>
          </Dialog.Content>
        </Dialog.Root>
      )}
    </div>
  );
}

function KnowledgeManager() {
  const [documents, setDocuments] = useState<KnowledgeDocumentRecord[]>([]);
  const [jobs, setJobs] = useState<DocumentSyncJobRecord[]>([]);
  const [audit, setAudit] = useState<DocumentAuditRecord[]>([]);
  const [draft, setDraft] = useState({
    title: "",
    institution: "IIT",
    category: "",
    content: "",
    source_url: "",
    is_sample: false,
  });
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState({
    title: "",
    institution: "IIT" as "IIT" | "ISB",
    category: "",
    content: "",
    source_url: "",
    is_sample: false,
    status: "draft" as KnowledgeDocumentStatus,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loadingDocuments, setLoadingDocuments] = useState(true);
  const [loadError, setLoadError] = useState("");
  const load = useCallback(async () => {
    setLoadingDocuments(true);
    setLoadError("");
    try {
      const [documentRows, jobRows, auditRows] = await Promise.all([
        api<KnowledgeDocumentRecord[]>("/api/admin/documents"),
        api<DocumentSyncJobRecord[]>("/api/admin/documents/jobs"),
        api<DocumentAuditRecord[]>("/api/admin/documents/audit"),
      ]);
      setDocuments(documentRows);
      setJobs(jobRows);
      setAudit(auditRows);
    } catch (caught) {
      setLoadError(messageOf(caught));
      throw caught;
    } finally {
      setLoadingDocuments(false);
    }
  }, []);
  useEffect(() => { void load().catch((caught) => setLoadError(messageOf(caught))); }, [load]);
  async function submitTextSource(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/api/admin/documents", {
        method: "POST",
        body: jsonBody({ ...draft, source_url: draft.source_url || null }),
      });
      setDraft({
        title: "",
        institution: "IIT",
        category: "",
        content: "",
        source_url: "",
        is_sample: false,
      });
      setNotice("Source saved as a draft while indexing runs. It will publish automatically if requested.");
      await load();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }
  async function submitUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const form = event.currentTarget;
    try {
      await api("/api/admin/documents/upload", {
        method: "POST",
        body: new FormData(form),
      });
      form.reset();
      setNotice("File uploaded. Text extraction and indexing are queued; check the job status below.");
      await load();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }
  async function replaceDocumentFile(
    event: FormEvent<HTMLFormElement>,
    document: KnowledgeDocumentRecord,
  ) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const formData = new FormData(event.currentTarget);
      formData.set("document_id", String(document.id));
      formData.set("title", editDraft.title);
      formData.set("institution", editDraft.institution);
      formData.set("category", editDraft.category);
      formData.set("source_url", editDraft.source_url);
      formData.set("is_sample", String(editDraft.is_sample));
      formData.set("status", editDraft.status);
      if (document.program_id !== null) formData.set("program_id", String(document.program_id));
      if (document.valid_until) formData.set("valid_until", document.valid_until);
      await api("/api/admin/documents/upload", { method: "POST", body: formData });
      setEditingId(null);
      setNotice("Replacement file uploaded as a new document version; indexing is queued.");
      await load();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }
  function startEditing(document: KnowledgeDocumentRecord) {
    setEditingId(document.id);
    setEditDraft({
      title: document.title,
      institution: document.institution,
      category: document.category,
      content: document.content,
      source_url: document.source_url ?? "",
      is_sample: document.is_sample,
      status: document.status,
    });
  }
  async function saveDocument(event: FormEvent) {
    event.preventDefault();
    if (editingId === null) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/api/admin/documents/${editingId}`, {
        method: "PUT",
        body: jsonBody({ ...editDraft, source_url: editDraft.source_url || null }),
      });
      setEditingId(null);
      setNotice("Changes saved. The source remains unpublished until indexing completes.");
      await load();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }
  async function updateDocumentStatus(document: KnowledgeDocumentRecord, action: "publish" | "archive") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/api/admin/documents/${document.id}/${action}`, { method: "POST" });
      setNotice(action === "publish" ? "Document published." : "Document withdrawn from retrieval.");
      await load();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }
  async function deleteDocument(document: KnowledgeDocumentRecord) {
    if (!window.confirm(`Permanently remove “${document.title}” and its uploaded files?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/api/admin/documents/${document.id}`, { method: "DELETE" });
      setNotice("Document removed.");
      await load();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }
  async function retryJob(job: DocumentSyncJobRecord) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/api/admin/documents/jobs/${job.id}/retry`, { method: "POST" });
      setNotice("Retry queued.");
      await load();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }
  async function downloadFile(document: KnowledgeDocumentRecord) {
    setError("");
    try {
      const objectUrl = URL.createObjectURL(
        await apiBlob(`/api/admin/documents/${document.id}/file`),
      );
      const anchor = window.document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = document.file?.filename ?? `${document.title}.pdf`;
      anchor.click();
      URL.revokeObjectURL(objectUrl);
    } catch (caught) {
      setError(messageOf(caught));
    }
  }
  return (
    <div className="stack-form">
      <section className="journey-section">
        <div className="section-title">
          <div>
            <Heading size="5">Knowledge sources</Heading>
            <Text size="2" color="gray">Only administrator-approved, verified source content should support factual answers.</Text>
          </div>
          <Button size="1" variant="soft" onClick={() => void load().catch((caught) => setLoadError(messageOf(caught)))}>Refresh status</Button>
        </div>
        {loadingDocuments ? (
          <Text as="p" size="2" color="gray" role="status">Loading knowledge sources…</Text>
        ) : loadError ? (
          <div className="load-error" role="alert">
            <Text size="2">{loadError}</Text>
            <Button size="1" variant="soft" onClick={() => void load().catch((caught) => setLoadError(messageOf(caught)))}>Retry</Button>
          </div>
        ) : documents.length ? documents.map((document) => (
          <div className="journey-section" key={document.id}>
            <div className="document-row">
              <div>
                <Text weight="bold" size="2">{document.title}</Text>
                <Text as="p" size="1" color="gray">
                  {document.institution} / {document.category || "Uncategorized"} / version {document.version}
                  {` / ${document.chunks} chunks / updated ${dateLabel(document.updated_at)}`}
                </Text>
                {document.file && <Text as="p" size="1" color="gray">{document.file.filename} / {Math.ceil(document.file.size / 1024)} KiB</Text>}
              </div>
              <Flex gap="2" wrap="wrap" align="center">
                <Badge color={document.status === "published" ? "green" : document.status === "archived" ? "gray" : "amber"} variant="soft">{document.status}</Badge>
                {document.is_sample && <Badge color="amber" variant="soft">Sample</Badge>}
                {document.file && <Button size="1" variant="soft" onClick={() => void downloadFile(document)}>Download original</Button>}
                <Button size="1" variant="soft" onClick={() => startEditing(document)}>Edit</Button>
                {document.status !== "published" && <Button size="1" onClick={() => void updateDocumentStatus(document, "publish")} disabled={busy || document.chunks === 0}>Publish</Button>}
                {document.status === "published" && <Button size="1" variant="soft" onClick={() => void updateDocumentStatus(document, "archive")} disabled={busy}>Withdraw</Button>}
                <Button size="1" color="red" variant="soft" onClick={() => void deleteDocument(document)} disabled={busy}>Delete</Button>
              </Flex>
            </div>
            {editingId === document.id && (
              <>
              <form className="stack-form" onSubmit={saveDocument}>
                <Field label="Source title" id={`doc-edit-title-${document.id}`}><TextField.Root id={`doc-edit-title-${document.id}`} required minLength={2} maxLength={240} value={editDraft.title} onChange={(event) => setEditDraft({ ...editDraft, title: event.target.value })} /></Field>
                <Field label="Institution" id={`doc-edit-institution-${document.id}`}>
                  <Select.Root value={editDraft.institution} onValueChange={(institution) => {
                    if (institution === "IIT" || institution === "ISB") {
                      setEditDraft({ ...editDraft, institution });
                    }
                  }}>
                    <Select.Trigger id={`doc-edit-institution-${document.id}`} />
                    <Select.Content><Select.Item value="IIT">IIT</Select.Item><Select.Item value="ISB">ISB</Select.Item></Select.Content>
                  </Select.Root>
                </Field>
                <Field label="Category" id={`doc-edit-category-${document.id}`}><TextField.Root id={`doc-edit-category-${document.id}`} maxLength={80} value={editDraft.category} onChange={(event) => setEditDraft({ ...editDraft, category: event.target.value })} /></Field>
                <Field label="Verified source text" id={`doc-edit-content-${document.id}`}><TextArea id={`doc-edit-content-${document.id}`} required minLength={40} maxLength={30000} value={editDraft.content} onChange={(event) => setEditDraft({ ...editDraft, content: event.target.value })} rows={8} /></Field>
                <Field label="Official source URL" id={`doc-edit-url-${document.id}`}><TextField.Root id={`doc-edit-url-${document.id}`} type="url" value={editDraft.source_url} onChange={(event) => setEditDraft({ ...editDraft, source_url: event.target.value })} /></Field>
                <Field label="After indexing, use status" id={`doc-edit-status-${document.id}`}>
                  <select id={`doc-edit-status-${document.id}`} value={editDraft.status} onChange={(event) => {
                    const value = event.target.value;
                    if (value === "draft" || value === "published" || value === "archived") {
                      setEditDraft({ ...editDraft, status: value });
                    }
                  }}>
                    <option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option>
                  </select>
                </Field>
                <label className="consent-row"><Checkbox checked={editDraft.is_sample} onCheckedChange={(checked) => setEditDraft({ ...editDraft, is_sample: checked === true })} /><Text size="2">This document contains demonstration content.</Text></label>
                <Flex gap="2"><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save changes"}</Button><Button type="button" variant="soft" onClick={() => setEditingId(null)}>Cancel</Button></Flex>
              </form>
              <form className="stack-form" onSubmit={(event) => void replaceDocumentFile(event, document)}>
                <Field label="Replace with a new PDF or DOCX version" id={`doc-replace-file-${document.id}`}><input id={`doc-replace-file-${document.id}`} name="file" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required /></Field>
                <Button type="submit" variant="soft" disabled={busy}>{busy ? "Uploading…" : "Upload new version"}</Button>
              </form>
              </>
            )}
          </div>
        )) : <div className="empty-state"><Text size="2">No knowledge sources yet.</Text></div>}
        <Text size="1" color="gray">PDF and DOCX uploads are limited to 10 MiB. Scanned documents need OCR before indexing.</Text>
        <Text size="1" color="gray">The retrieval index uses pgvector when PostgreSQL is configured, and local vector similarity for a SQLite demo database.</Text>
      </section>

      <section className="journey-section">
        <Heading size="5">Indexing jobs</Heading>
        {jobs.length ? jobs.slice(0, 30).map((job) => (
          <div className="document-row" key={job.id}>
            <div>
              <Text weight="bold" size="2">{job.object_title} / {job.action}</Text>
              <Text as="p" size="1" color="gray">
                {job.status} / attempt {job.attempts} / {job.chunks} chunks / {dateLabel(job.updated_at)}
                {job.target_status ? ` / publish target: ${job.target_status}` : ""}
              </Text>
              {job.error && <Text as="p" size="1" color="red">{job.error}</Text>}
            </div>
            {job.status === "failed" && <Button size="1" variant="soft" onClick={() => void retryJob(job)} disabled={busy}>Retry</Button>}
          </div>
        )) : <div className="empty-state"><Text size="2">No indexing jobs recorded.</Text></div>}
      </section>

      <section className="journey-section">
        <Heading size="5">Document audit history</Heading>
        {audit.length ? audit.slice(0, 12).map((event) => (
          <div className="document-row" key={event.id}>
            <div>
              <Text weight="bold" size="2">{event.object_title} / {event.action}</Text>
              <Text as="p" size="1" color="gray">
                {Object.keys(event.changes).join(", ") || "No field changes"} / {dateLabel(event.created_at)}
              </Text>
            </div>
          </div>
        )) : <div className="empty-state"><Text size="2">No audit events recorded.</Text></div>}
      </section>

      <section className="catalog-layout">
        <aside className="journey-section">
          <Heading size="5">Import an official file</Heading>
          <form className="stack-form" onSubmit={submitUpload}>
            <Field label="File (PDF or DOCX)" id="doc-upload-file"><input id="doc-upload-file" name="file" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required /></Field>
            <Field label="Source title" id="doc-upload-title"><TextField.Root id="doc-upload-title" name="title" required minLength={2} maxLength={240} /></Field>
            <Field label="Institution" id="doc-upload-institution"><select id="doc-upload-institution" name="institution" defaultValue="IIT"><option value="IIT">IIT</option><option value="ISB">ISB</option></select></Field>
            <Field label="Category" id="doc-upload-category"><TextField.Root id="doc-upload-category" name="category" maxLength={80} /></Field>
            <Field label="Official source URL" id="doc-upload-url"><TextField.Root id="doc-upload-url" name="source_url" type="url" /></Field>
            <Field label="Publish after indexing" id="doc-upload-status"><select id="doc-upload-status" name="status" defaultValue="draft"><option value="draft">Keep as draft</option><option value="published">Publish after successful indexing</option><option value="archived">Archive after indexing</option></select></Field>
            <label className="consent-row"><input type="checkbox" name="is_sample" value="true" /><Text size="2">This file contains demonstration content.</Text></label>
            <Button type="submit" disabled={busy}>{busy ? "Uploading…" : "Upload and index"}</Button>
          </form>
        </aside>
        <aside className="journey-section">
          <Heading size="5">Add verified source text</Heading>
          <form className="stack-form" onSubmit={submitTextSource}>
            <Field label="Source title" id="doc-title"><TextField.Root id="doc-title" required minLength={2} maxLength={240} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></Field>
            <Field label="Institution" id="doc-institution"><Select.Root value={draft.institution} onValueChange={(institution) => setDraft({ ...draft, institution })}><Select.Trigger id="doc-institution" /><Select.Content><Select.Item value="IIT">IIT</Select.Item><Select.Item value="ISB">ISB</Select.Item></Select.Content></Select.Root></Field>
            <Field label="Category" id="doc-category"><TextField.Root id="doc-category" maxLength={80} value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })} /></Field>
            <Field label="Verified source text" id="doc-content"><TextArea id="doc-content" required minLength={40} maxLength={30000} value={draft.content} onChange={(event) => setDraft({ ...draft, content: event.target.value })} rows={8} /></Field>
            <Field label="Official source URL" id="doc-url"><TextField.Root id="doc-url" type="url" value={draft.source_url} onChange={(event) => setDraft({ ...draft, source_url: event.target.value })} /></Field>
            <label className="consent-row"><Checkbox checked={draft.is_sample} onCheckedChange={(checked) => setDraft({ ...draft, is_sample: checked === true })} /><Text size="2">This document contains demonstration content.</Text></label>
            <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Add source"}</Button>
          </form>
        </aside>
      </section>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}

function CandidateWorkspace({
  user,
  profile,
  programs,
  shortlistedIds,
  onToggleShortlist,
  registrations,
  equivalenceDossiers,
  appointments,
  notifications,
  onRefresh,
  onToast,
  onEditProfile,
  view,
}: {
  user: User;
  profile: Profile;
  programs: Program[];
  shortlistedIds: number[];
  onToggleShortlist: (programId: number) => void;
  registrations: Registration[];
  equivalenceDossiers: EquivalenceDossier[];
  appointments: Appointment[];
  notifications: { id: number; subject: string; delivery_status: string; error: string; created_at: string }[];
  onRefresh: () => Promise<void>;
  onToast: (message: string) => void;
  onEditProfile: () => void;
  view: View;
}) {
  const [programDetail, setProgramDetail] = useState<Program | null>(null);
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [recommendationError, setRecommendationError] = useState("");
  const [recommendationNote, setRecommendationNote] = useState("");
  const [recommendationNeedsProfile, setRecommendationNeedsProfile] = useState(false);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [summaryError, setSummaryError] = useState("");
  const reduceMotion = useReducedMotion();
  const shortlistedPrograms = programs.filter((program) => shortlistedIds.includes(program.id));
  const profileComplete = Boolean(
    (profile.diploma.trim() || profile.current_level.trim()) && profile.interests.length,
  );
  const hasConfirmedInterview = appointments.some((appointment) => appointment.status === "confirmed");
  const progressStages = [
    profileComplete,
    shortlistedPrograms.length > 0,
    registrations.length > 0,
    hasConfirmedInterview,
  ];
  const progressCount = progressStages.filter(Boolean).length;
  const progressPercent = Math.round((progressCount / progressStages.length) * 100);
  const nextStep = !profileComplete
    ? { title: "Complete your orientation profile", description: "A few details help make your adviser conversation more useful.", view: "profile" as const, label: "Update profile" }
    : shortlistedPrograms.length === 0
      ? { title: "Save programmes to compare", description: "Shortlist options that match your interests before choosing a next step.", view: "programmes" as const, label: "Explore programmes" }
      : registrations.length === 0
        ? { title: "Ask an adviser to review a programme", description: "Your shortlist is ready. Send a pre-registration when you feel comfortable.", view: "journey" as const, label: "Review next steps" }
        : !hasConfirmedInterview
          ? { title: "Check for updates from your adviser", description: "Your workspace will show any review updates or proposed meeting times.", view: "journey" as const, label: "View updates" }
          : { title: "Your interview is confirmed", description: "Review the appointment details and prepare any questions you would like to ask.", view: "journey" as const, label: "View appointment" };

  function getSummaryText() {
    const lines = [
      "SmartCampus orientation summary",
      "",
      `Interests: ${profile.interests.length ? profile.interests.join(", ") : "Not added yet"}`,
      `Current level: ${profile.current_level || "Not added yet"}`,
      "",
      "Programmes to explore:",
      ...(shortlistedPrograms.length ? shortlistedPrograms.map((program) => `- ${program.institution}: ${program.title}${program.is_sample ? " (sample information)" : ""}`) : ["- No programmes shortlisted yet"]),
      "",
      "This summary is for exploration only. Confirm programme details and academic decisions with an adviser.",
    ];
    return lines.join("\n");
  }

  async function shareSummary() {
    setSummaryError("");
    try {
      const text = getSummaryText();
      if (navigator.share) {
        await navigator.share({ title: "My SmartCampus orientation summary", text });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        onToast("Orientation summary copied to your clipboard.");
      } else {
        throw new Error("Sharing is unavailable in this browser. Download the summary instead.");
      }
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "AbortError") return;
      setSummaryError(messageOf(caught));
    }
  }

  function downloadSummary() {
    setSummaryError("");
    try {
      const file = new Blob([getSummaryText()], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = "smartcampus-orientation-summary.txt";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onToast("Orientation summary downloaded.");
    } catch (caught) {
      setSummaryError(messageOf(caught));
    }
  }

  async function getRecommendations() {
    setRecommendationError("");
    try {
      const result = await api<RecommendationsResponse>("/api/recommendations", { method: "POST" });
      setRecommendations(result.recommendations);
      setRecommendationNote(recommendationGuidance(result));
      setRecommendationNeedsProfile(!result.ready_for_recommendations);
    } catch (error) {
      setRecommendationError(messageOf(error));
    }
  }
  if (view === "conversation") {
    return (
      <ChatView
        programs={programs}
        profile={profile}
        registrations={registrations}
        appointments={appointments}
        onRefresh={onRefresh}
        onToast={onToast}
        onEditProfile={onEditProfile}
      />
    );
  }
  if (view === "programmes") {
    return (
      <>
        <section className="page-intro"><div><Text size="2" color="gray">Catalogue</Text><Heading size="7">Explore your options</Heading><Text as="p" size="3" color="gray">Review listed programmes and check details with an adviser before you decide.</Text></div><Button variant="soft" onClick={getRecommendations}>Find options for my interests</Button></section>
        <section className="shortlist-toolbar" aria-label="Programme shortlist">
          <div><Text size="2" weight="bold">{shortlistedPrograms.length} of 3 programmes saved</Text><Text as="p" size="1" color="gray">Saved in this browser. Compare up to three options; shared summaries omit your name and contact details.</Text></div>
          <div className="shortlist-actions">
            <Button variant="soft" disabled={shortlistedPrograms.length < 2} onClick={() => setComparisonOpen(true)}>Compare shortlist</Button>
            <Button variant="outline" disabled={!shortlistedPrograms.length} onClick={() => void shareSummary()}>Share summary</Button>
            <Button variant="outline" disabled={!shortlistedPrograms.length} onClick={downloadSummary}>Download summary</Button>
          </div>
        </section>
        {summaryError && <p className="inline-error" role="alert">{summaryError}</p>}
        {recommendationError && <p className="inline-error" role="alert">{recommendationError}</p>}
        {(recommendationNote || recommendations.length > 0) && <div className="recommendation-banner"><Text size="2" weight="bold">Exploratory suggestions</Text><Text size="2" color="gray">{recommendationNote || "Profile-to-catalogue keyword overlap only; not eligibility or admission advice. Sample entries are not official."}</Text>{recommendations.length > 0 && <div className="recommendation-list">{recommendations.map((item) => <div key={item.program.id}><b>{item.program.title}</b><span>{item.orientation_match}% profile overlap</span><small>{item.explanation}</small></div>)}</div>}{recommendationNeedsProfile && <Button variant="soft" onClick={onEditProfile}>Complete my orientation profile</Button>}</div>}
        <ProgramList programs={programs} onSelect={setProgramDetail} shortlistedIds={shortlistedIds} onToggleShortlist={onToggleShortlist} />
        <Dialog.Root open={comparisonOpen} onOpenChange={setComparisonOpen}>
          <Dialog.Content className="comparison-dialog" maxWidth="880px">
            <Dialog.Title>Compare your shortlist</Dialog.Title>
            <Text as="p" size="2" color="gray">Use this overview to guide a conversation. Sample details are not official.</Text>
            <div className="comparison-scroll">
              <table className="comparison-table">
                <thead><tr><th scope="col">Programme details</th>{shortlistedPrograms.map((program) => <th scope="col" key={program.id}>{program.title}{program.is_sample && <span className="comparison-sample">Sample information</span>}</th>)}</tr></thead>
                <tbody>
                  {comparisonFields.map(({ label, getValue }) => (
                    <tr key={label}>
                      <th scope="row">{label}</th>
                      {shortlistedPrograms.map((program) => {
                        const value = getValue(program);
                        return <td key={program.id}>{value || "Not provided"}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Dialog.Close><Button variant="soft">Close comparison</Button></Dialog.Close>
          </Dialog.Content>
        </Dialog.Root>
        <Dialog.Root open={Boolean(programDetail)} onOpenChange={(open) => { if (!open) setProgramDetail(null); }}>
          <Dialog.Content maxWidth="520px">
            <Dialog.Title>{programDetail?.title}</Dialog.Title>
            <Flex gap="2"><Badge color="blue" variant="soft">{programDetail?.institution}</Badge>{programDetail?.is_sample && <Badge color="amber" variant="soft">Sample, not official</Badge>}</Flex>
            <Text as="p" size="2">{programDetail?.summary}</Text>
            <Separator size="4" />
            <Text as="p" size="2"><b>Level:</b> {programDetail?.level || "Not provided"}</Text>
            <Text as="p" size="2"><b>Duration:</b> {programDetail?.duration || "Not provided"}</Text>
            <Text as="p" size="2"><b>Prerequisites:</b> {programDetail?.prerequisites || "Not provided"}</Text>
            <Text as="p" size="2"><b>Tuition:</b> {programDetail?.tuition || "Not provided"}</Text>
            <Text as="p" size="2"><b>Subjects:</b> {programDetail?.subjects.join(", ") || "Not provided"}</Text>
            <Text as="p" size="2"><b>Specialties:</b> {programDetail?.specialties.join(", ") || "Not provided"}</Text>
            {programDetail?.tuition_records.map((record) => (
              <Text as="p" size="2" key={`fee-${record.id}`}>
                <b>{record.fee_type}:</b> {record.amount.toFixed(2)} {record.currency_code}
                {record.billing_period_months ? ` / ${record.billing_period_months} months` : ""}
                {record.candidate_category ? ` / ${record.candidate_category}` : ""}
                {record.academic_year ? ` / ${record.academic_year}` : ""}
              </Text>
            ))}
            {programDetail?.admission_requirements.map((requirement) => (
              <Text as="p" size="2" key={`requirement-${requirement.id}`}>
                <b>{requirement.requirement_type} requirement:</b> {requirement.description}
                {requirement.candidate_category ? ` / ${requirement.candidate_category}` : ""}
                {requirement.academic_year ? ` / ${requirement.academic_year}` : ""}
              </Text>
            ))}
            <Text as="p" size="2"><b>Career outcomes:</b> {programDetail?.careers.join(", ") || "Not provided"}</Text>
            {programDetail?.source_url && <a className="source-link" href={programDetail.source_url} target="_blank" rel="noreferrer">Open official source</a>}
            <Dialog.Close><Button variant="soft">Close</Button></Dialog.Close>
          </Dialog.Content>
        </Dialog.Root>
      </>
    );
  }
  if (view === "journey") {
    return <><section className="page-intro"><div><Text size="2" color="gray">Candidate workspace</Text><Heading size="7">Your next steps</Heading><Text as="p" size="3" color="gray">Manage pre-registration, equivalence review, interview preparation, and updates in one place.</Text></div></section><CandidateJourney programs={programs} registrations={registrations} equivalenceDossiers={equivalenceDossiers} appointments={appointments} notifications={notifications} onRefresh={onRefresh} onToast={onToast} /></>;
  }
  if (view === "shortlist") {
    return (
      <>
        <section className="page-intro">
          <div><Text size="2" color="gray">Your choices</Text><Heading size="7">Programme shortlist</Heading><Text as="p" size="3" color="gray">Keep up to three options together while you compare their published details.</Text></div>
          <Button onClick={() => window.dispatchEvent(new CustomEvent("smartcampus:navigate", { detail: "programmes" }))}>Browse programmes</Button>
        </section>
        <section className="journey-section workspace-route-card">
          <div className="section-title"><div><Heading size="5">Saved programmes</Heading><Text size="2" color="gray">{shortlistedPrograms.length} of 3 saved in this browser</Text></div></div>
          {shortlistedPrograms.length ? (
            <ProgramList programs={shortlistedPrograms} onSelect={setProgramDetail} shortlistedIds={shortlistedIds} onToggleShortlist={onToggleShortlist} />
          ) : (
            <div className="workspace-empty-state">
              <Image src={siteImages.hero} alt="" width={300} height={180} loading="lazy" />
              <div><Heading size="4">Your shortlist is ready when you are</Heading><Text as="p" size="2" color="gray">Save programmes from the catalogue to compare options and share an orientation summary.</Text><Button onClick={() => window.dispatchEvent(new CustomEvent("smartcampus:navigate", { detail: "programmes" }))}>Explore programmes</Button></div>
            </div>
          )}
        </section>
      </>
    );
  }
  if (view === "appointments") {
    return (
      <>
        <section className="page-intro">
          <div><Text size="2" color="gray">Your schedule</Text><Heading size="7">Appointments</Heading><Text as="p" size="3" color="gray">Review proposed or confirmed conversations with the admissions team.</Text></div>
          <Button onClick={() => window.dispatchEvent(new CustomEvent("smartcampus:navigate", { detail: "journey" }))}>Explore interview options</Button>
        </section>
        <section className="journey-section workspace-route-card">
          <div className="section-title"><div><Heading size="5">Upcoming and recent appointments</Heading><Text size="2" color="gray">Appointment details are provided by your institution.</Text></div></div>
          {appointments.length ? appointments.map((appointment) => (
            <article className="document-row" key={appointment.id}>
              <div><Text size="2" weight="bold">{dateLabel(appointment.starts_at)}</Text><Text as="p" size="1" color="gray">{appointment.duration_minutes} minutes · {appointment.mode}{appointment.location ? ` · ${appointment.location}` : ""}</Text>{appointment.notes && <Text as="p" size="2">{appointment.notes}</Text>}</div>
              <StatusBadge value={appointment.status} />
            </article>
          )) : (
            <div className="workspace-empty-state">
              <Image src={siteImages.studentLife.campus} alt="" width={300} height={180} loading="lazy" />
              <div><Heading size="4">No appointments yet</Heading><Text as="p" size="2" color="gray">When your adviser proposes a meeting, it will appear here. You can review available interview options from your journey.</Text><Button onClick={() => window.dispatchEvent(new CustomEvent("smartcampus:navigate", { detail: "journey" }))}>Open my journey</Button></div>
            </div>
          )}
        </section>
      </>
    );
  }
  if (view === "documents") {
    return (
      <>
        <section className="page-intro"><div><Text size="2" color="gray">Application materials</Text><Heading size="7">Documents</Heading><Text as="p" size="3" color="gray">Follow the document instructions provided for your programme and application.</Text></div><Button onClick={() => window.dispatchEvent(new CustomEvent("smartcampus:navigate", { detail: "journey" }))}>Continue my application</Button></section>
        <section className="journey-section workspace-route-card">
          <div className="section-title"><div><Heading size="5">Document checklist</Heading><Text size="2" color="gray">Your institution will confirm which materials are required.</Text></div></div>
          <div className="workspace-empty-state">
            <Image src={siteImages.studentLife.engineering} alt="" width={300} height={180} loading="lazy" />
            <div><Heading size="4">No document requests to show</Heading><Text as="p" size="2" color="gray">There are no document uploads attached to your account yet. Start or review your application to see the next steps.</Text><Button onClick={() => window.dispatchEvent(new CustomEvent("smartcampus:navigate", { detail: "journey" }))}>View application journey</Button></div>
          </div>
        </section>
      </>
    );
  }
  if (view === "notifications") {
    return (
      <>
        <section className="page-intro"><div><Text size="2" color="gray">Workspace updates</Text><Heading size="7">Notifications</Heading><Text as="p" size="3" color="gray">See delivery updates related to your application and adviser communications.</Text></div><Button onClick={() => window.dispatchEvent(new CustomEvent("smartcampus:navigate", { detail: "journey" }))}>Review application</Button></section>
        <section className="journey-section workspace-route-card">
          <div className="section-title"><div><Heading size="5">Recent updates</Heading><Text size="2" color="gray">Updates are refreshed from your account.</Text></div><Button variant="soft" onClick={() => void onRefresh()}>Refresh</Button></div>
          {notifications.length ? notifications.map((notification) => (
            <article className="document-row" key={notification.id}>
              <div><Text size="2" weight="bold">{notification.subject}</Text><Text as="p" size="1" color="gray">{dateLabel(notification.created_at)}</Text>{notification.error && <Text as="p" size="2" color="gray">{notification.error}</Text>}</div>
              <StatusBadge value={notification.delivery_status} />
            </article>
          )) : (
            <div className="workspace-empty-state">
              <Image src={siteImages.studentLife.campus} alt="" width={300} height={180} loading="lazy" />
              <div><Heading size="4">You’re all caught up</Heading><Text as="p" size="2" color="gray">New application and adviser updates will appear here.</Text><Button onClick={() => window.dispatchEvent(new CustomEvent("smartcampus:navigate", { detail: "conversation" }))}>Ask the AI a question</Button></div>
            </div>
          )}
        </section>
      </>
    );
  }
  if (view === "help") {
    return (
      <>
        <section className="page-intro"><div><Text size="2" color="gray">Support</Text><Heading size="7">Help centre</Heading><Text as="p" size="3" color="gray">Find answers about your orientation workspace and where to get official guidance.</Text></div><Button onClick={() => window.dispatchEvent(new CustomEvent("smartcampus:navigate", { detail: "conversation" }))}>Ask SmartCampus AI</Button></section>
        <section className="journey-section workspace-route-card">
          <Heading size="5">Frequently asked questions</Heading>
          <div className="workspace-help-list">
            <details><summary>Are programme suggestions admission decisions?</summary><p>No. Suggestions help you explore published information. Only the relevant academic team can confirm eligibility or make an admission decision.</p></details>
            <details><summary>Can I save my progress?</summary><p>Your profile and application updates are associated with your account. Your shortlist is stored in this browser.</p></details>
            <details><summary>Where can I ask about requirements?</summary><p>Use the orientation chat to prepare questions, then contact the admissions team for official and current requirements.</p></details>
          </div>
          <a className="workspace-help-contact" href="mailto:info@nau.tn">Contact the NAU team</a>
        </section>
      </>
    );
  }
  if (
    view === "profile-personal" ||
    view === "profile-academic" ||
    view === "profile-preferences" ||
    view === "profile-privacy"
  ) {
    const profileSections = {
      "profile-personal": { title: "Personal profile", subtitle: "Manage the details you choose to share for your orientation." },
      "profile-academic": { title: "Academic background", subtitle: "Add your current level, qualification, and interests to guide your conversation." },
      "profile-preferences": { title: "Conversation preferences", subtitle: "Set a preferred conversation language and share topics that matter to you." },
      "profile-privacy": { title: "Privacy and consent", subtitle: "You control what you share. Official application and privacy questions should be discussed with your institution." },
    } as const;
    const section = profileSections[view];
    if (view === "profile-privacy") {
      return (
        <>
          <section className="page-intro"><div><Text size="2" color="gray">Your profile</Text><Heading size="7">{section.title}</Heading><Text as="p" size="3" color="gray">{section.subtitle}</Text></div><Button onClick={() => window.dispatchEvent(new CustomEvent("smartcampus:navigate", { detail: "profile-personal" }))}>Review profile details</Button></section>
          <section className="journey-section workspace-route-card"><Heading size="5">Your information</Heading><Text as="p" size="2" color="gray">Only share details that help you explore your study options. Your adviser confirms how application information is used and retained.</Text><div className="document-row"><div><Text size="2" weight="bold">Consent record</Text><Text as="p" size="1" color="gray">{profile.consent_at ? `Recorded ${dateLabel(profile.consent_at)}` : "No consent record is shown in this profile."}</Text></div><StatusBadge value={profile.consent_at ? "recorded" : "not recorded"} /></div><a className="workspace-help-contact" href="mailto:info@nau.tn">Contact NAU about your information</a></section>
        </>
      );
    }
    return (
      <>
        <section className="page-intro"><div><Text size="2" color="gray">Your profile</Text><Heading size="7">{section.title}</Heading><Text as="p" size="3" color="gray">{section.subtitle}</Text></div></section>
        <section className="journey-section workspace-route-card"><ProfileForm profile={profile} onSave={async (value) => { await api("/api/profile", { method: "PUT", body: jsonBody(value) }); await onRefresh(); onToast("Profile saved successfully."); }} /></section>
      </>
    );
  }
  return (
    <ScrollStory className="candidate-overview scroll-story">
      <section className="welcome-banner" data-scroll-story-item>
        <div><Text size="2" color="gray">Your orientation workspace</Text><Heading size="7">Welcome, {user.name.split(" ")[0]}.</Heading><Text as="p" size="3" color="gray">Start with what interests you. The next steps can wait until you are ready.</Text><Flex gap="3" wrap="wrap"><Button onClick={() => window.dispatchEvent(new CustomEvent("smartcampus:navigate", { detail: "conversation" }))}>Talk through my options</Button><Button variant="soft" onClick={() => window.dispatchEvent(new CustomEvent("smartcampus:navigate", { detail: "programmes" }))}>Browse programmes</Button></Flex></div>
        <aside className="welcome-side">
          <div className="progress-heading"><Text size="1" weight="bold" color="gray">YOUR PROGRESS</Text><strong>{progressPercent}%</strong></div>
          <div className="progress-ring" role="progressbar" aria-label="Orientation progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPercent}>
            <svg viewBox="0 0 72 72" aria-hidden="true">
              <circle className="progress-ring-track" cx="36" cy="36" r="30" />
              <motion.circle
                className="progress-ring-value"
                cx="36"
                cy="36"
                r="30"
                initial={reduceMotion ? false : { strokeDashoffset: 188.5 }}
                animate={{ strokeDashoffset: 188.5 * (1 - progressPercent / 100) }}
                transition={{ duration: reduceMotion ? 0 : 0.35, ease: "easeOut" }}
              />
            </svg>
            <span>{progressPercent}%</span>
          </div>
          <div className="progress-milestones">
            {["Profile", "Shortlist", "Review", "Interview"].map((stage, index) => <span className={progressStages[index] ? "complete" : ""} key={stage}>{stage}</span>)}
          </div>
          <div className="next-action-card">
            <Text size="1" weight="bold" color="gray">YOUR NEXT STEP</Text>
            <Heading size="4">{nextStep.title}</Heading>
            <Text size="2" color="gray">{nextStep.description}</Text>
            <Button size="2" variant="soft" onClick={() => {
              if (nextStep.view === "profile") onEditProfile();
              else window.dispatchEvent(new CustomEvent("smartcampus:navigate", { detail: nextStep.view }));
            }}>{nextStep.label}</Button>
          </div>
          <Text size="1" color="gray">Your adviser confirms official academic decisions.</Text>
        </aside>
      </section>
      <div className="overview-lower" data-scroll-story-item>
        <section className="journey-section">
          <div className="section-title"><div><Heading size="5">A path that stays yours</Heading><Text size="2" color="gray">Take one step now or come back later.</Text></div></div>
          <div className="next-step-grid">
            <button className="next-step" onClick={() => window.dispatchEvent(new CustomEvent("smartcampus:navigate", { detail: "conversation" }))}><span className="step-number">01</span><b>Explore a direction</b><span>Talk about subjects, interests, and goals.</span></button>
            <button className="next-step" onClick={() => window.dispatchEvent(new CustomEvent("smartcampus:navigate", { detail: "programmes" }))}><span className="step-number">02</span><b>Compare programmes</b><span>See available options and source details.</span></button>
            <button className="next-step" onClick={() => window.dispatchEvent(new CustomEvent("smartcampus:navigate", { detail: "journey" }))}><span className="step-number">03</span><b>Prepare with an adviser</b><span>Pre-register when you are ready.</span></button>
          </div>
        </section>
        <aside className="journey-section">
          <Heading size="4">Your latest updates</Heading>
          {registrations.length ? registrations.slice(0, 2).map((item) => <div className="overview-update" key={item.id}><Text size="2" weight="bold">{item.program.title}</Text><StatusBadge value={item.status} sample={item.program.is_sample} /></div>) : <div className="empty-state"><Text size="2" color="gray">You have not sent a pre-registration request.</Text><Button variant="soft" onClick={() => window.dispatchEvent(new CustomEvent("smartcampus:navigate", { detail: "journey" }))}>Review next steps</Button></div>}
          {appointments.filter((appointment) => appointment.status === "proposed" || appointment.status === "confirmed").slice(0, 1).map((appointment) => <div className="overview-update" key={appointment.id}><Text size="2" weight="bold">Interview / {dateLabel(appointment.starts_at)}</Text><StatusBadge value={appointment.status} /></div>)}
        </aside>
      </div>
      <section className="profile-editor" id="profile-editor" data-scroll-story-item>
        <div><Heading size="4">Your orientation profile</Heading><Text size="2" color="gray">Share only what helps your conversation.</Text></div>
        <ProfileForm profile={profile} onSave={async (value) => { await api("/api/profile", { method: "PUT", body: jsonBody(value) }); await onRefresh(); }} />
      </section>
    </ScrollStory>
  );
}

function EquivalenceReviewCard({
  dossier,
  onRefresh,
}: {
  dossier: EquivalenceDossier;
  onRefresh: () => Promise<void>;
}) {
  type SubjectReviewDraft = {
    outcome: EquivalenceOutcome;
    targetSubjectId: number | "";
    notes: string;
  };
  const [status, setStatus] = useState<"needs_information" | "approved" | "rejected">("needs_information");
  const [reviewerNotes, setReviewerNotes] = useState("");
  const [subjectReviews, setSubjectReviews] = useState<Record<number, SubjectReviewDraft>>(() =>
    dossier.subjects.reduce<Record<number, SubjectReviewDraft>>((reviews, subject) => {
      reviews[subject.id] = {
        outcome: subject.comparison_outcome,
        targetSubjectId: subject.matched_subject_id ?? "",
        notes: subject.reviewer_notes,
      };
      return reviews;
    }, {}),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submitReview(event: FormEvent) {
    event.preventDefault();
    setError("");
    const reviewedSubjects = dossier.subjects.filter(
      (subject) => subjectReviews[subject.id]?.outcome !== "unreviewed",
    );
    if (status !== "needs_information" && reviewedSubjects.length !== dossier.subjects.length) {
      setError("Record a human comparison for every submitted subject before a final decision.");
      return;
    }
    if (
      reviewedSubjects.some(
        (subject) => !subjectReviews[subject.id]?.notes.trim(),
      )
    ) {
      setError("Add a note for each subject comparison.");
      return;
    }
    setBusy(true);
    try {
      await api(`/api/equivalence-dossiers/${dossier.id}/review`, {
        method: "PATCH",
        body: jsonBody({
          status,
          reviewer_notes: reviewerNotes,
          subject_reviews: reviewedSubjects.map((subject) => ({
            subject_id: subject.id,
            matched_subject_id: subjectReviews[subject.id].targetSubjectId || null,
            outcome: subjectReviews[subject.id].outcome,
            notes: subjectReviews[subject.id].notes,
          })),
        }),
      });
      await onRefresh();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="review-block stack-form" onSubmit={submitReview}>
      <div>
        <Text size="2" weight="bold">{dossier.candidate.name} / {dossier.program.title}</Text>
        <Text as="p" size="1" color="gray">{dossier.candidate.email} / {dossier.previous_qualification} from {dossier.previous_institution}{dossier.award_year ? ` / ${dossier.award_year}` : ""}</Text>
        {dossier.candidate_notes && <Text as="p" size="2">{dossier.candidate_notes}</Text>}
      </div>
      {dossier.subjects.map((subject) => {
        const review = subjectReviews[subject.id];
        return (
          <div className="review-block stack-form" key={subject.id}>
            <Text size="2" weight="bold">{subject.previous_subject}</Text>
            <Text size="1" color="gray">
              {subject.description || "No description provided"}
              {subject.credits !== null ? ` / ${subject.credits} credits` : ""}
              {subject.grade ? ` / grade ${subject.grade}` : ""}
            </Text>
            <Field label="Catalogue subject (optional)" id={`equivalence-match-${dossier.id}-${subject.id}`}>
              <Select.Root
                value={review.targetSubjectId === "" ? "none" : String(review.targetSubjectId)}
                onValueChange={(value) =>
                  setSubjectReviews((current) => ({
                    ...current,
                    [subject.id]: {
                      ...review,
                      targetSubjectId: value === "none" ? "" : Number(value),
                    },
                  }))
                }
              >
                <Select.Trigger id={`equivalence-match-${dossier.id}-${subject.id}`} />
                <Select.Content>
                  <Select.Item value="none">No catalogue subject selected</Select.Item>
                  {dossier.target_subjects.map((target) => (
                    <Select.Item key={target.id} value={String(target.id)}>{target.name}</Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </Field>
            <Field label="Human comparison" id={`equivalence-outcome-${dossier.id}-${subject.id}`}>
              <Select.Root
                value={review.outcome}
                onValueChange={(value) => {
                  if (
                    value !== "unreviewed" &&
                    value !== "equivalent" &&
                    value !== "partially_equivalent" &&
                    value !== "not_equivalent" &&
                    value !== "not_comparable"
                  ) return;
                  setSubjectReviews((current) => ({
                    ...current,
                    [subject.id]: { ...review, outcome: value },
                  }));
                }}
              >
                <Select.Trigger id={`equivalence-outcome-${dossier.id}-${subject.id}`} />
                <Select.Content>
                  <Select.Item value="unreviewed">Choose comparison</Select.Item>
                  <Select.Item value="equivalent">Equivalent</Select.Item>
                  <Select.Item value="partially_equivalent">Partially equivalent</Select.Item>
                  <Select.Item value="not_equivalent">Not equivalent</Select.Item>
                  <Select.Item value="not_comparable">Not comparable</Select.Item>
                </Select.Content>
              </Select.Root>
            </Field>
            <Field label="Comparison notes" id={`equivalence-review-notes-${dossier.id}-${subject.id}`}>
              <TextArea
                id={`equivalence-review-notes-${dossier.id}-${subject.id}`}
                rows={2}
                maxLength={2000}
                value={review.notes}
                onChange={(event) =>
                  setSubjectReviews((current) => ({
                    ...current,
                    [subject.id]: { ...review, notes: event.target.value },
                  }))
                }
              />
            </Field>
          </div>
        );
      })}
      <Field label="Dossier decision" id={`equivalence-status-${dossier.id}`}>
        <Select.Root
          value={status}
          onValueChange={(value) => {
            if (
              value === "needs_information" ||
              value === "approved" ||
              value === "rejected"
            ) setStatus(value);
          }}
        >
          <Select.Trigger id={`equivalence-status-${dossier.id}`} />
          <Select.Content>
            <Select.Item value="needs_information">Request more information</Select.Item>
            <Select.Item value="approved">Approve after human review</Select.Item>
            <Select.Item value="rejected">Reject after human review</Select.Item>
          </Select.Content>
        </Select.Root>
      </Field>
      <Field label="Notes for the candidate" id={`equivalence-dossier-notes-${dossier.id}`}>
        <TextArea
          id={`equivalence-dossier-notes-${dossier.id}`}
          rows={3}
          maxLength={2000}
          value={reviewerNotes}
          onChange={(event) => setReviewerNotes(event.target.value)}
        />
      </Field>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <Button type="submit" disabled={busy || !reviewerNotes.trim()}>
        {busy ? "Saving…" : "Save human review"}
      </Button>
    </form>
  );
}

function AppointmentSlotManager() {
  const [slots, setSlots] = useState<AppointmentSlot[]>([]);
  const [draft, setDraft] = useState({
    starts_at: "",
    duration_minutes: "30",
    mode: "online",
    location: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function loadSlots() {
    setSlots(await api<AppointmentSlot[]>("/api/appointment-slots"));
  }

  useEffect(() => {
    void loadSlots().catch((caught) => setError(messageOf(caught)));
  }, []);

  async function publishSlot(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api<AppointmentSlot>("/api/appointment-slots", {
        method: "POST",
        body: jsonBody({
          starts_at: new Date(draft.starts_at).toISOString(),
          duration_minutes: Number(draft.duration_minutes),
          mode: draft.mode,
          location: draft.location,
        }),
      });
      setDraft({ starts_at: "", duration_minutes: "30", mode: "online", location: "" });
      await loadSlots();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  async function withdrawSlot(slotId: number) {
    setBusy(true);
    setError("");
    try {
      await api(`/api/appointment-slots/${slotId}`, { method: "DELETE" });
      await loadSlots();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="journey-section">
      <div className="section-title">
        <div><Heading size="5">Published interview slots</Heading><Text size="2" color="gray">Candidates can book an open slot directly. Publishing reserves that time in the shared schedule.</Text></div>
      </div>
      <form className="form-grid" onSubmit={(event) => void publishSlot(event)}>
        <Field label="Date and time" id="slot-start"><TextField.Root id="slot-start" type="datetime-local" required value={draft.starts_at} onChange={(event) => setDraft({ ...draft, starts_at: event.target.value })} /></Field>
        <Field label="Duration in minutes" id="slot-duration"><TextField.Root id="slot-duration" type="number" min={15} max={120} step={15} required value={draft.duration_minutes} onChange={(event) => setDraft({ ...draft, duration_minutes: event.target.value })} /></Field>
        <Field label="Meeting format" id="slot-mode">
          <Select.Root value={draft.mode} onValueChange={(mode) => setDraft({ ...draft, mode })}>
            <Select.Trigger id="slot-mode" />
            <Select.Content><Select.Item value="online">Online</Select.Item><Select.Item value="on_campus">On campus</Select.Item></Select.Content>
          </Select.Root>
        </Field>
        <Field label="Meeting link or location" id="slot-location"><TextField.Root id="slot-location" maxLength={500} value={draft.location} onChange={(event) => setDraft({ ...draft, location: event.target.value })} /></Field>
        <Button type="submit" disabled={busy || !draft.starts_at}>{busy ? "Saving…" : "Publish slot"}</Button>
      </form>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {slots.length ? slots.map((slot) => (
        <div className="document-row" key={slot.id}>
          <div>
            <Text weight="bold" size="2">{dateLabel(slot.starts_at)} / {slot.duration_minutes} min</Text>
            <Text as="p" size="1" color="gray">{slot.mode === "online" ? "Online" : slot.location || "On campus"} / {slot.status}</Text>
          </div>
          {slot.status === "published" && <Button size="1" variant="soft" color="gray" onClick={() => void withdrawSlot(slot.id)} disabled={busy}>Withdraw</Button>}
        </div>
      )) : <Text size="2" color="gray">No slots have been published.</Text>}
    </section>
  );
}

function StaffWorkspace({
  user,
  view,
  programs,
  candidates,
  registrations,
  equivalenceDossiers,
  stats,
  quizzes,
  appointments,
  onRefresh,
}: {
  user: User;
  view: View;
  programs: Program[];
  candidates: CandidateRecord[];
  registrations: Registration[];
  equivalenceDossiers: EquivalenceDossier[];
  stats: Stats | null;
  quizzes: Questionnaire[];
  appointments: Appointment[];
  onRefresh: () => Promise<void>;
}) {
  const [selectedCandidate, setSelectedCandidate] = useState<CandidateRecord | null>(null);
  const [reviewStatus, setReviewStatus] = useState("needs_information");
  const [reviewNotes, setReviewNotes] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [conversations, setConversations] = useState<Array<{ id: number; messages: Message[] }>>([]);
  const [appointmentForm, setAppointmentForm] = useState({ starts_at: "", duration_minutes: "30", mode: "online", location: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [candidateSearch, setCandidateSearch] = useState("");
  const [candidateRequestFilter, setCandidateRequestFilter] = useState("all");

  async function selectCandidate(candidate: CandidateRecord) {
    setSelectedCandidate(candidate);
    setReviewError("");
    try {
      const result = await api<Array<{ id: number; messages: Message[] }>>(`/api/staff/conversations/${candidate.user.id}`);
      setConversations(result);
    } catch (caught) {
      setReviewError(messageOf(caught));
    }
  }

  async function review(registration: Registration) {
    setBusy(true);
    setReviewError("");
    try {
      await api(`/api/preregistrations/${registration.id}`, { method: "PATCH", body: jsonBody({ status: reviewStatus, notes: reviewNotes }) });
      await onRefresh();
    } catch (caught) {
      setReviewError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  async function proposeAppointment(event: FormEvent) {
    event.preventDefault();
    if (!selectedCandidate || !appointmentForm.starts_at) return;
    setBusy(true);
    setActionError("");
    try {
      await api("/api/appointments", {
        method: "POST",
        body: jsonBody({
          candidate_id: selectedCandidate.user.id,
          starts_at: new Date(appointmentForm.starts_at).toISOString(),
          duration_minutes: Number(appointmentForm.duration_minutes),
          mode: appointmentForm.mode,
          location: appointmentForm.location,
          notes: appointmentForm.notes,
        }),
      });
      setAppointmentForm({ starts_at: "", duration_minutes: "30", mode: "online", location: "", notes: "" });
      await onRefresh();
    } catch (caught) {
      setActionError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  if (view === "appointments") {
    return (
      <>
        <section className="page-intro"><div><Text size="2" color="gray">Admissions workspace</Text><Heading size="7">Appointments</Heading><Text as="p" size="3" color="gray">Review upcoming candidate interviews and scheduled conversations.</Text></div><Button onClick={() => void onRefresh()}>Refresh schedule</Button></section>
        <section className="journey-section workspace-route-card"><Heading size="5">Interview schedule</Heading>{appointments.length ? appointments.map((appointment) => <div className="document-row" key={appointment.id}><div><Text size="2" weight="bold">Candidate #{appointment.user_id}</Text><Text as="p" size="1" color="gray">{dateLabel(appointment.starts_at)} · {appointment.duration_minutes} min · {appointment.mode}{appointment.location ? ` · ${appointment.location}` : ""}</Text></div><StatusBadge value={appointment.status} /></div>) : <div className="workspace-empty-state"><Image src={siteImages.studentLife.campus} alt="" width={300} height={180} loading="lazy" /><div><Heading size="4">No appointments scheduled</Heading><Text as="p" size="2" color="gray">New interviews will appear here after they are arranged with candidates.</Text><Button onClick={() => void onRefresh()}>Refresh schedule</Button></div></div>}</section>
      </>
    );
  }
  if (view === "notifications") {
    return (
      <>
        <section className="page-intro"><div><Text size="2" color="gray">Admissions workspace</Text><Heading size="7">Notifications</Heading><Text as="p" size="3" color="gray">Staff communication updates for this account.</Text></div><Button onClick={() => void onRefresh()}>Refresh updates</Button></section>
        <section className="journey-section workspace-route-card"><div className="workspace-empty-state"><Image src={siteImages.studentLife.campus} alt="" width={300} height={180} loading="lazy" /><div><Heading size="4">No notifications to display</Heading><Text as="p" size="2" color="gray">There are no staff notifications available in this workspace right now.</Text><Button onClick={() => void onRefresh()}>Refresh updates</Button></div></div></section>
      </>
    );
  }
  if (view === "help") {
    return <section className="journey-section workspace-route-card"><div className="page-intro"><div><Text size="2" color="gray">{roleLabel(user.role)}</Text><Heading size="7">Help centre</Heading><Text as="p" size="3" color="gray">Support for admissions and workspace workflows.</Text></div></div><div className="workspace-help-list"><details><summary>Who confirms academic decisions?</summary><p>Academic decisions remain with the relevant institution’s academic team.</p></details><details><summary>Where can I manage source documents?</summary><p>Platform administrators can open Knowledge sources from the sidebar.</p></details></div><a className="workspace-help-contact" href="mailto:info@nau.tn">Contact the NAU team</a></section>;
  }
  if (view === "programmes") return <CatalogManager programs={programs} onRefresh={onRefresh} canEdit={user.role === "admin"} />;
  if (view === "knowledge") return user.role === "admin" ? <KnowledgeManager /> : <div className="journey-section"><Heading size="5">Knowledge sources</Heading><Text color="gray">Source documents are managed by the platform administrator.</Text></div>;
  if (view === "candidates") {
    const canReviewEquivalence = user.role === "admin" || user.role === "academic_iit" || user.role === "academic_isb";
    const searchTerm = candidateSearch.trim().toLocaleLowerCase();
    const visibleCandidates = candidates.filter((candidate) => {
      const requestMatches = candidateRequestFilter === "all"
        || (candidateRequestFilter === "no_request" && candidate.preregistrations.length === 0)
        || candidate.preregistrations.some((registration) => registration.status === candidateRequestFilter);
      const searchableText = [
        candidate.user.name,
        candidate.user.email,
        candidate.profile?.interests?.join(" "),
        candidate.preregistrations.map((registration) => `${registration.program.title} ${registration.status}`).join(" "),
      ].filter(Boolean).join(" ").toLocaleLowerCase();
      return requestMatches && searchableText.includes(searchTerm);
    });
    return (
      <div className="staff-layout">
        {canReviewEquivalence && (
          <section className="journey-section">
            <div className="section-title">
              <div><Heading size="5">Equivalence dossiers</Heading><Text size="2" color="gray">Review previous-study subjects manually. Final decisions require a human comparison for every subject.</Text></div>
              <Badge color="gray" variant="soft">{equivalenceDossiers.filter((dossier) => dossier.status === "pending_review").length} awaiting review</Badge>
            </div>
            {equivalenceDossiers.filter((dossier) => dossier.status === "pending_review").map((dossier) => (
              <EquivalenceReviewCard key={dossier.id} dossier={dossier} onRefresh={onRefresh} />
            ))}
            {!equivalenceDossiers.some((dossier) => dossier.status === "pending_review") && <div className="empty-state"><Text size="2" color="gray">No equivalence dossiers are awaiting review.</Text></div>}
          </section>
        )}
        {(user.role === "interviewer" || user.role === "admin") && <AppointmentSlotManager />}
        <section className="journey-section candidate-table-section">
          <div className="section-title"><div><Heading size="5">Candidate applications</Heading><Text size="2" color="gray">Review profiles, source conversations, questionnaires, requests, and scheduled interviews.</Text></div><Badge color="gray" variant="soft">{visibleCandidates.length} of {candidates.length} candidates</Badge></div>
          {candidates.length > 0 && (
            <div className="candidate-filter-controls">
              <Field label="Find a candidate" id="candidate-search">
                <TextField.Root id="candidate-search" type="search" value={candidateSearch} onChange={(event) => setCandidateSearch(event.target.value)} placeholder="Name, email, or programme" />
              </Field>
              <Field label="Request status" id="candidate-request-filter">
                <Select.Root value={candidateRequestFilter} onValueChange={setCandidateRequestFilter}>
                  <Select.Trigger id="candidate-request-filter" />
                  <Select.Content>
                    <Select.Item value="all">All requests</Select.Item>
                    <Select.Item value="no_request">No request</Select.Item>
                    <Select.Item value="pending_review">Awaiting review</Select.Item>
                    <Select.Item value="needs_information">More information requested</Select.Item>
                    <Select.Item value="approved">Academic review complete</Select.Item>
                    <Select.Item value="rejected">Closed requests</Select.Item>
                  </Select.Content>
                </Select.Root>
              </Field>
            </div>
          )}
          {visibleCandidates.length ? (
            <Table.Root variant="surface">
              <Table.Header><Table.Row><Table.ColumnHeaderCell>Candidate</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Interests</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Request</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Upcoming interview</Table.ColumnHeaderCell></Table.Row></Table.Header>
              <Table.Body>{visibleCandidates.map((candidate) => {
                const upcomingAppointment = appointments
                  .filter((appointment) => appointment.user_id === candidate.user.id
                    && (appointment.status === "proposed" || appointment.status === "confirmed")
                    && Date.parse(appointment.starts_at) >= Date.now())
                  .sort((left, right) => left.starts_at.localeCompare(right.starts_at))[0];
                return (
                <Table.Row key={candidate.user.id} className={selectedCandidate?.user.id === candidate.user.id ? "selected-row" : ""}>
                  <Table.Cell><button className="table-link" onClick={() => void selectCandidate(candidate)}>{candidate.user.name}<span>{candidate.user.email}</span></button></Table.Cell>
                  <Table.Cell>{candidate.profile?.interests?.join(", ") || "Not shared"}</Table.Cell>
                  <Table.Cell>{candidate.preregistrations.length ? candidate.preregistrations.map((registration) => <div key={registration.id}><Text as="span" size="1">{registration.program.title}</Text><StatusBadge value={registration.status} sample={registration.program.is_sample} /></div>) : "No request"}</Table.Cell>
                  <Table.Cell>{upcomingAppointment ? <><Text as="span" size="1">{dateLabel(upcomingAppointment.starts_at)}</Text><StatusBadge value={upcomingAppointment.status} /></> : "None scheduled"}</Table.Cell>
                </Table.Row>
                );
              })}</Table.Body>
            </Table.Root>
          ) : candidates.length ? (
            <div className="empty-state"><Text weight="bold">No matching candidates</Text><Text size="2" color="gray">Try another name, email, programme, or request status.</Text><Button variant="soft" onClick={() => { setCandidateSearch(""); setCandidateRequestFilter("all"); }}>Clear filters</Button></div>
          ) : <div className="empty-state"><Text weight="bold">No applications to review</Text><Text size="2" color="gray">Candidate records will appear here after they create an account or submit a request.</Text></div>}
        </section>
        {selectedCandidate && (
          <section className="journey-section candidate-detail">
            <div className="section-title"><div><Text size="1" color="gray">CANDIDATE SUMMARY</Text><Heading size="5">{selectedCandidate.user.name}</Heading><Text size="2" color="gray">{selectedCandidate.user.email}</Text></div><Button variant="soft" size="1" onClick={() => { setSelectedCandidate(null); setConversations([]); }}>Close</Button></div>
            <div className="profile-summary">
              <Text size="2"><b>Level</b><br />{selectedCandidate.profile?.current_level || "Not shared"}</Text>
              <Text size="2"><b>Interests</b><br />{selectedCandidate.profile?.interests?.join(", ") || "Not shared"}</Text>
              <Text size="2"><b>Goals</b><br />{selectedCandidate.profile?.goals || "Not shared"}</Text>
              <Text size="2"><b>Constraints</b><br />{selectedCandidate.profile?.constraints || "Not shared"}</Text>
            </div>
            {selectedCandidate.preregistrations.map((registration) => (
              <div className="review-block" key={registration.id}>
                <div><Text size="2" weight="bold">{registration.program.title}</Text><StatusBadge value={registration.status} sample={registration.program.is_sample} /></div>
                <Field label="Review status" id={`review-status-${registration.id}`}>
                  <Select.Root value={reviewStatus} onValueChange={setReviewStatus}><Select.Trigger id={`review-status-${registration.id}`} /><Select.Content><Select.Item value="needs_information">Request more information</Select.Item><Select.Item value="approved">Academic review complete</Select.Item><Select.Item value="rejected">Close request</Select.Item></Select.Content></Select.Root>
                </Field>
                <Field label="Notes for the candidate" id={`review-notes-${registration.id}`}><TextArea id={`review-notes-${registration.id}`} value={reviewNotes} onChange={(event) => setReviewNotes(event.target.value)} rows={2} /></Field>
                <Button size="2" onClick={() => void review(registration)} disabled={busy}>{busy ? "Saving…" : "Save human review"}</Button>
              </div>
            ))}
            {quizzes.filter((quiz) => quiz.candidate_id === selectedCandidate.user.id).map((quiz) => (
              <div className="review-block" key={quiz.id}>
                <Text size="2" weight="bold">Interview questionnaire / {quiz.program.title}</Text>
                <Text size="1" color="gray">{quiz.submitted_at ? `Answered ${dateLabel(quiz.submitted_at)}` : "Not yet submitted"} / completion only, not a knowledge or admission score</Text>
                <Text as="p" size="2">{quiz.summary || "Interview prompts available when the candidate completes the questionnaire."}</Text>
                <Text size="1" color="gray">Advisory response report only. It does not infer strengths, weaknesses, or unreliable answers.</Text>
                {quiz.questions.filter((question) => question.id in quiz.answers).map((question) => (
                  <div className="conversation-snippet candidate" key={question.id}>
                    <Text size="1" weight="bold">{question.category.replace(/_/g, " ")}</Text>
                    <Text as="p" size="2">{Array.isArray(quiz.answers[question.id]) ? (quiz.answers[question.id] as string[]).join(", ") : String(quiz.answers[question.id] ?? "")}</Text>
                  </div>
                ))}
              </div>
            ))}
            <div className="review-block">
              <Text size="2" weight="bold">Conversation notes</Text>
              {conversations.length ? conversations.flatMap((conversation) => conversation.messages).slice(-8).map((message) => <div className={`conversation-snippet ${message.sender}`} key={message.id}><Text size="1" weight="bold">{message.sender === "assistant" ? "Guide" : "Candidate"}</Text><Text as="p" size="2">{message.content}</Text></div>) : <Text size="2" color="gray">No conversation history is available for this candidate.</Text>}
            </div>
            {user.role === "interviewer" || user.role === "admin" ? (
              <form className="review-block stack-form" onSubmit={proposeAppointment}>
                <Text size="2" weight="bold">Propose an interview time</Text>
                <Field label="Date and time" id="appointment-start"><TextField.Root id="appointment-start" type="datetime-local" required value={appointmentForm.starts_at} onChange={(event) => setAppointmentForm({ ...appointmentForm, starts_at: event.target.value })} /></Field>
                <Field label="Meeting format" id="appointment-mode"><Select.Root value={appointmentForm.mode} onValueChange={(mode) => setAppointmentForm({ ...appointmentForm, mode })}><Select.Trigger id="appointment-mode" /><Select.Content><Select.Item value="online">Online</Select.Item><Select.Item value="on_campus">On campus</Select.Item></Select.Content></Select.Root></Field>
                <Field label="Meeting link or location" id="appointment-location"><TextField.Root id="appointment-location" value={appointmentForm.location} onChange={(event) => setAppointmentForm({ ...appointmentForm, location: event.target.value })} /></Field>
                <Button type="submit" disabled={busy}>{busy ? "Sending…" : "Propose time"}</Button>
              </form>
            ) : null}
            {reviewError && <p className="inline-error" role="alert">{reviewError}</p>}
            {actionError && <p className="inline-error" role="alert">{actionError}</p>}
          </section>
        )}
      </div>
    );
  }
  if (view === "overview") {
    const metrics = stats ? [
      ["Candidate accounts", stats.candidates],
      ["Conversations", stats.conversations],
      ["Pre-registration requests", stats.preregistrations],
      ["Interview appointments", stats.appointments],
    ] as const : [];
    return (
      <ScrollStory className="staff-overview scroll-story">
        <section className="page-intro" data-scroll-story-item><div><Text size="2" color="gray">{roleLabel(user.role)}</Text><Heading size="7">Admissions overview</Heading><Text as="p" size="3" color="gray">A live view of records in this workspace. Academic decisions remain with your team.</Text></div></section>
        <div className="metric-row" data-scroll-story-item>{metrics.map(([label, value]) => <Card className="metric-card" key={label}><Text size="2" color="gray">{label}</Text><Heading size="7">{value}</Heading></Card>)}</div>
        <div className="overview-lower" data-scroll-story-item>
          <section className="journey-section">
            <div className="section-title"><div><Heading size="5">Needs attention</Heading><Text size="2" color="gray">Requests awaiting a human review.</Text></div><Button variant="soft" onClick={() => window.dispatchEvent(new CustomEvent("smartcampus:navigate", { detail: "candidates" }))}>Open candidates</Button></div>
            {registrations.filter((registration) => registration.status === "pending_review" || registration.status === "needs_information").slice(0, 6).map((registration) => (
              <div className="document-row" key={registration.id}><div><Text weight="bold" size="2">{registration.program.title}</Text><Text as="p" size="1" color="gray">Candidate #{registration.candidate_id} / received {dateLabel(registration.created_at)}</Text></div><StatusBadge value={registration.status} sample={registration.program.is_sample} /></div>
            ))}
            {!registrations.some((registration) => registration.status === "pending_review" || registration.status === "needs_information") && <div className="empty-state"><Text size="2" color="gray">No requests are waiting for review.</Text></div>}
          </section>
          <section className="journey-section">
            <Heading size="5">Current pipeline</Heading>
            {Object.entries(stats?.registrations_by_status ?? {}).length ? Object.entries(stats?.registrations_by_status ?? {}).map(([status, count]) => <div className="pipeline-row" key={status}><Text size="2">{statusNames[status] ?? status}</Text><Badge color="blue" variant="soft">{count}</Badge></div>) : <div className="empty-state"><Text size="2" color="gray">Pipeline counts will appear when requests are submitted.</Text></div>}
            <Text size="1" color="gray">{stats?.data_note}</Text>
          </section>
        </div>
        {appointments.length > 0 && <section className="journey-section" data-scroll-story-item><Heading size="5">Interview schedule</Heading>{appointments.slice(0, 6).map((appointment) => <div className="document-row" key={appointment.id}><div><Text weight="bold" size="2">Candidate #{appointment.user_id}</Text><Text as="p" size="1" color="gray">{dateLabel(appointment.starts_at)} / {appointment.mode}</Text></div><StatusBadge value={appointment.status} /></div>)}</section>}
      </ScrollStory>
    );
  }
  return null;
}

function AppWorkspace() {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [guestMode, setGuestMode] = useState(false);
  const [view, setView] = useState<View>("overview");
  const [programs, setPrograms] = useState<Program[]>([]);
  const [shortlistedIds, setShortlistedIds] = useState<number[]>([]);
  const [shortlistOwner, setShortlistOwner] = useState("");
  const [shortlistError, setShortlistError] = useState("");
  const [profile, setProfile] = useState<Profile>(emptyProfile);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [equivalenceDossiers, setEquivalenceDossiers] = useState<EquivalenceDossier[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [notifications, setNotifications] = useState<Array<{ id: number; subject: string; delivery_status: string; error: string; created_at: string }>>([]);
  const [candidates, setCandidates] = useState<CandidateRecord[]>([]);
  const [quizzes, setQuizzes] = useState<Questionnaire[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [pageError, setPageError] = useState("");
  const [toast, setToast] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const isStaff = user !== null && user.role !== "candidate";
  const reduceMotion = useReducedMotion();
  const shortlistKey = user?.role === "candidate" ? `smartcampus_shortlist_${user.id}` : "";

  const navigateTo = useCallback((requestedView: View | "profile") => {
    const nextView = requestedView === "profile" ? "profile-personal" : requestedView;
    setView(nextView);
    router.push(viewPaths[nextView]);
  }, [router]);

  const refresh = useCallback(async () => {
    if (!user) return;
    setRefreshing(true);
    setPageError("");
    try {
      const [programData, registrationData, appointmentData] = await Promise.all([
        api<Program[]>("/api/programs"),
        api<Registration[]>("/api/preregistrations"),
        api<Appointment[]>("/api/appointments"),
      ]);
      setPrograms(programData);
      setRegistrations(registrationData);
      setAppointments(appointmentData);
      if (user.role === "candidate") {
        const [profileData, notificationData, dossierData] = await Promise.all([
          api<{ profile: Profile }>("/api/profile"),
          api<typeof notifications>("/api/notifications"),
          api<EquivalenceDossier[]>("/api/equivalence-dossiers"),
        ]);
        setProfile(profileData.profile);
        setNotifications(notificationData);
        setEquivalenceDossiers(dossierData);
      } else {
        const dossierRequest =
          user.role === "admin" || user.role === "academic_iit" || user.role === "academic_isb"
            ? api<EquivalenceDossier[]>("/api/equivalence-dossiers")
            : Promise.resolve([]);
        const [statsData, candidateData, quizData, dossierData] = await Promise.all([
          api<Stats>("/api/stats"),
          api<CandidateRecord[]>("/api/staff/candidates"),
          api<Questionnaire[]>("/api/quizzes"),
          dossierRequest,
        ]);
        setStats(statsData);
        setCandidates(candidateData);
        setQuizzes(quizData);
        setEquivalenceDossiers(dossierData);
      }
    } catch (caught) {
      setPageError(messageOf(caught));
    } finally {
      setRefreshing(false);
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    let active = true;
    const token = sessionStorage.getItem("smartcampus_token");
    const requestedGuestChat = new URLSearchParams(window.location.search).get("mode") === "guest";
    if (!token) {
      const savedGuestSession = Boolean(
        sessionStorage.getItem("smartcampus_guest_id") &&
          sessionStorage.getItem("smartcampus_guest_token"),
      );
      setGuestMode(requestedGuestChat || savedGuestSession);
      setLoading(false);
      return () => { active = false; };
    }
    void api<User>("/api/auth/me", {}, token)
      .then((authenticatedUser) => {
        if (active) {
          setUser(authenticatedUser);
          if (requestedGuestChat && authenticatedUser.role === "candidate") {
            setView("conversation");
          } else if (requestedGuestChat) {
            setGuestMode(true);
          }
        }
      })
      .catch(() => {
        sessionStorage.removeItem("smartcampus_token");
        if (active) {
          setGuestMode(requestedGuestChat);
          setLoading(false);
        }
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (user) void refresh();
  }, [user, refresh]);

  useEffect(() => {
    setView(viewForPath(pathname));
  }, [pathname]);

  useEffect(() => {
    if (!shortlistKey) {
      setShortlistOwner("");
      setShortlistedIds([]);
      return;
    }

    setShortlistOwner("");
    setShortlistError("");
    try {
      setShortlistedIds(readShortlist(shortlistKey));
      setShortlistOwner(shortlistKey);
    } catch (caught) {
      setShortlistedIds([]);
      setShortlistError(`Could not load your saved programme shortlist: ${messageOf(caught)}`);
    }
  }, [shortlistKey]);

  useEffect(() => {
    if (!shortlistKey || shortlistOwner !== shortlistKey) return;
    try {
      localStorage.setItem(shortlistKey, JSON.stringify(shortlistedIds));
    } catch (caught) {
      setShortlistError(`Could not save your programme shortlist: ${messageOf(caught)}`);
    }
  }, [shortlistKey, shortlistOwner, shortlistedIds]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
  }, [view, reduceMotion]);

  useEffect(() => {
    function onNavigate(event: Event) {
      const requested = (event as CustomEvent<View | "profile">).detail;
      if (requested) navigateTo(requested);
    }
    window.addEventListener("smartcampus:navigate", onNavigate);
    return () => window.removeEventListener("smartcampus:navigate", onNavigate);
  }, [navigateTo]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  function login(authenticatedUser: User, token: string) {
    sessionStorage.setItem("smartcampus_token", token);
    sessionStorage.removeItem("smartcampus_guest_token");
    sessionStorage.removeItem("smartcampus_guest_id");
    setGuestMode(false);
    setUser(authenticatedUser);
    setView("overview");
    router.replace(viewPaths.overview);
    setLoading(true);
  }

  function logout() {
    sessionStorage.removeItem("smartcampus_token");
    setUser(null);
    setPrograms([]);
    setShortlistedIds([]);
    setShortlistOwner("");
    setRegistrations([]);
    setAppointments([]);
    setView("overview");
    router.replace("/workspace");
    setLoading(false);
  }

  function startGuest() {
    sessionStorage.removeItem("smartcampus_guest_id");
    sessionStorage.removeItem("smartcampus_guest_token");
    setGuestMode(true);
    router.replace("/workspace?mode=guest");
  }

  function toggleShortlist(programId: number) {
    const current = shortlistedIds.filter((id) => programs.some((program) => program.id === id));
    if (current.includes(programId)) {
      setShortlistedIds(current.filter((id) => id !== programId));
      return;
    }
    if (current.length >= 3) {
      setToast("Compare up to three programmes at a time.");
      return;
    }
    setShortlistedIds([...current, programId]);
  }

  function retryShortlist() {
    try {
      const saved = readShortlist(shortlistKey);
      localStorage.setItem(shortlistKey, JSON.stringify(saved));
      setShortlistedIds(saved);
      setShortlistOwner(shortlistKey);
      setShortlistError("");
    } catch (caught) {
      setShortlistError(`Could not load your saved programme shortlist: ${messageOf(caught)}`);
    }
  }

  if (loading) {
    return <WorkspaceSkeleton />;
  }
  if (guestMode) {
    return (
      <GuestChat
        user={user}
        onCreateAccount={() => setGuestMode(false)}
        onSignOut={logout}
      />
    );
  }
  if (!user) return <AuthScreen onLogin={login} onStartGuest={startGuest} onBackToGuest={() => { setGuestMode(true); router.replace("/workspace?mode=guest"); }} hasGuestConversation={Boolean(sessionStorage.getItem("smartcampus_guest_id"))} />;

  return (
    <main className="app-shell" id="main-content" data-workspace-shell>
      <a className="skip-link" href="#page-content">Skip to content</a>
      <WorkspaceChrome pathname={pathname || "/workspace/overview"} user={user} notificationCount={notifications.length} onSignOut={logout}>
        <div id="page-content">
          {pageError && <div className="page-alert" role="alert"><Text size="2">{pageError}</Text><Button size="1" variant="soft" onClick={() => void refresh()}>Retry</Button></div>}
          {shortlistError && <div className="page-alert" role="alert"><Text size="2">{shortlistError}</Text><Button size="1" variant="soft" onClick={retryShortlist}>Retry saved programmes</Button></div>}
          {refreshing && <div className="refresh-indicator"><Spinner size="1" /><Text size="1" color="gray">Updating workspace…</Text></div>}
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              className="page-transition"
              key={view}
              initial={reduceMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
              transition={{ duration: reduceMotion ? 0 : 0.2, ease: "easeOut" }}
            >
              {user.role === "candidate" ? (
                <CandidateWorkspace
                  user={user}
                  profile={profile}
                  programs={programs}
                  shortlistedIds={shortlistedIds}
                  onToggleShortlist={toggleShortlist}
                  registrations={registrations}
                  equivalenceDossiers={equivalenceDossiers}
                  appointments={appointments}
                  notifications={notifications}
                  onRefresh={refresh}
                  onToast={setToast}
                  onEditProfile={() => navigateTo("profile-personal")}
                  view={view}
                />
              ) : (
                <StaffWorkspace
                  user={user}
                  view={view}
                  programs={programs}
                  candidates={candidates}
                  registrations={registrations}
                  equivalenceDossiers={equivalenceDossiers}
                  stats={stats}
                  quizzes={quizzes}
                  appointments={appointments}
                  onRefresh={refresh}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </WorkspaceChrome>
      {toast && <div className="toast-message" role="status">{toast}<button onClick={() => setToast("")} aria-label="Dismiss notification">×</button></div>}
    </main>
  );
}

export default function WorkspacePage() {
  return <AppWorkspace />;
}
