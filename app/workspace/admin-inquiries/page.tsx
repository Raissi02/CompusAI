"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, Trash2 } from "lucide-react";
import { Button, Heading, Select, Spinner, Text } from "@radix-ui/themes";
import { ApiError, PublicSubmissionRecord, api } from "@/lib/api";

type SubmissionFilter = "all" | PublicSubmissionRecord["kind"];

function isSubmissionFilter(value: string): value is SubmissionFilter {
  return value === "all" || value === "admission" || value === "contact" || value === "newsletter";
}

function displayDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export default function AdminInquiriesPage() {
  const [filter, setFilter] = useState<SubmissionFilter>("all");
  const [items, setItems] = useState<PublicSubmissionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const query = filter === "all" ? "" : `?kind=${filter}`;
    void api<PublicSubmissionRecord[]>(`/api/public-submissions${query}`)
      .then((result) => {
        if (active) setItems(result);
      })
      .catch((caught: unknown) => {
        if (active) {
          setError(caught instanceof ApiError ? caught.message : "Could not load public requests.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [filter]);

  async function removeSubmission(item: PublicSubmissionRecord) {
    if (!window.confirm(`Delete the ${item.kind} request from ${item.email}?`)) return;
    setBusyId(item.id);
    setError("");
    try {
      await api(`/api/public-submissions/${item.id}`, { method: "DELETE" });
      setItems((current) => current.filter((entry) => entry.id !== item.id));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete the request.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <main className="admin-inquiries-page page-wrap">
      <div className="admin-inquiries-heading">
        <div>
          <Link className="admin-inquiries-back" href="/workspace"><ArrowLeft size={15} />Back to workspace</Link>
          <Text as="p" size="1" color="gray">ADMIN · PUBLIC FORMS</Text>
          <Heading size="7">Public requests</Heading>
          <Text as="p" size="2" color="gray">Only administrators can view these consented submissions. Delete records when they are no longer needed.</Text>
        </div>
        <Select.Root
          value={filter}
          onValueChange={(value) => {
            if (isSubmissionFilter(value)) setFilter(value);
          }}
        >
          <Select.Trigger aria-label="Filter public requests" />
          <Select.Content>
            <Select.Item value="all">All requests</Select.Item>
            <Select.Item value="admission">Pre-registration</Select.Item>
            <Select.Item value="contact">Contact</Select.Item>
            <Select.Item value="newsletter">Newsletter</Select.Item>
          </Select.Content>
        </Select.Root>
      </div>
      {error && <p className="page-alert" role="alert">{error}</p>}
      {loading ? (
        <div className="admin-inquiries-empty" role="status"><Spinner /><Text size="2" color="gray">Loading requests…</Text></div>
      ) : items.length === 0 ? (
        <div className="admin-inquiries-empty"><Heading size="4">No requests found</Heading><Text size="2" color="gray">New submissions will appear here.</Text></div>
      ) : (
        <div className="admin-inquiries-list">
          {items.map((item) => (
            <article className="admin-inquiry-card" key={item.id}>
              <div className="admin-inquiry-title">
                <div><span className="admin-inquiry-kind">{item.kind}</span><strong>{item.name || item.email}</strong></div>
                <Button variant="soft" color="red" disabled={busyId === item.id} onClick={() => void removeSubmission(item)} aria-label={`Delete ${item.kind} request from ${item.email}`}>
                  {busyId === item.id ? <Spinner /> : <Trash2 size={15} />}Delete
                </Button>
              </div>
              <a href={`mailto:${item.email}`}>{item.email}</a>
              {item.phone && <a href={`tel:${item.phone}`}>{item.phone}</a>}
              {item.institution && <Text size="2">{item.institution}{item.program ? ` · ${item.program}` : ""}</Text>}
              {item.message && <p className="admin-inquiry-message">{item.message}</p>}
              <Text size="1" color="gray">Submitted {displayDate(item.created_at)} · Consent recorded {displayDate(item.consent_at)}</Text>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
