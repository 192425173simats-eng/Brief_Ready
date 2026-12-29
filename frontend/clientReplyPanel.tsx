import { useEffect, useState, type FormEvent } from "react";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "http://localhost:4000/api").replace(/\/+$/, "");

type ClientAnswer = {
  question: string;
  answer: string;
};

type ClientLinkRecord = {
  token: string;
  briefId?: string | null;
  title: string;
  problemStatement: string;
  originalRequest?: string;
  questions: string[];
  questionOptions?: string[][] | null;
  createdAt: string;
  expiresAt: string;
  status: "pending" | "submitted" | "merged" | "expired";
  clientName?: string;
  answers?: ClientAnswer[];
  mergedRequest?: string;
  submittedAt?: string | null;
  mergedAt?: string | null;
};

type ClientReplyPanelProps = {
  briefId?: string;
  title: string;
  problemStatement: string;
  originalRequest: string;
  questions: string[];
  questionOptions?: string[][];
  isMerging: boolean;
  onAutoMerge: (
    mergedRequest: string,
    meta: { clientName: string; answeredCount: number },
  ) => Promise<void>;
};

function buildFallbackMergedRequest(
  originalRequest: string,
  clientName: string,
  answers: ClientAnswer[],
): string {
  const clean = answers.filter((a) => a.question.trim() && a.answer.trim());
  if (clean.length === 0) return originalRequest.trim();

  const lines = [`--- CLIENT CLARIFICATIONS (from ${clientName.trim() || "Client"}) ---`];
  clean.forEach((item, idx) => {
    lines.push(`${idx + 1}. Q: ${item.question.trim()}`);
    lines.push(`   A: ${item.answer.trim()}`);
  });
  lines.push("--- END CLIENT CLARIFICATIONS ---");

  const base = originalRequest.trim();
  return base ? `${base}\n\n${lines.join("\n")}` : lines.join("\n");
}

function buildShareUrl(token: string): string {
  return `${window.location.origin}/reply/${encodeURIComponent(token)}`;
}

export default function ClientReplyPanel({
  briefId,
  title,
  problemStatement,
  originalRequest,
  questions,
  questionOptions,
  isMerging,
  onAutoMerge,
}: ClientReplyPanelProps) {
  const [link, setLink] = useState<ClientLinkRecord | null>(null);
  const [creating, setCreating] = useState(false);
  const [mergingLocal, setMergingLocal] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  // Inline "Preview as Client" drawer state
  const [showPreview, setShowPreview] = useState(false);
  const [previewName, setPreviewName] = useState("Client");
  const [previewAnswers, setPreviewAnswers] = useState<Record<number, string>>({});
  const [submittingPreview, setSubmittingPreview] = useState(false);

  // Poll every 3 seconds while waiting for client submission
  useEffect(() => {
    if (!link || link.status !== "pending") return;
    let active = true;

    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/client-links/${encodeURIComponent(link.token)}/status`);
        if (!res.ok) return;
        const data = (await res.json()) as { link?: ClientLinkRecord };
        if (active && data.link) {
          setLink(data.link);
        }
      } catch {
        // Keep polling silently
      }
    }, 3000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [link]);

  async function handleGenerateLink() {
    if (questions.length === 0 || creating) return;
    setCreating(true);
    setError("");
    try {
      const res = await fetch(`${API_BASE_URL}/client-links`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          briefId: briefId ?? null,
          title,
          problemStatement,
          originalRequest,
          questions,
          questionOptions: questionOptions ?? null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        link?: ClientLinkRecord;
        detail?: string;
        error?: string;
      };
      if (!res.ok || !data.link) {
        throw new Error(data.detail || data.error || "Could not generate client link.");
      }
      setLink(data.link);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate client link.");
    } finally {
      setCreating(false);
    }
  }

  async function handleCopyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(buildShareUrl(link.token));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy link automatically. Please copy it from the box.");
    }
  }

  async function handlePreviewSubmit(event: FormEvent) {
    event.preventDefault();
    if (!link || submittingPreview) return;

    const prepared: ClientAnswer[] = link.questions
      .map((q, idx) => ({ question: q, answer: (previewAnswers[idx] || "").trim() }))
      .filter((item) => item.answer.length > 0);

    if (prepared.length === 0) {
      setError("Enter or pick at least one answer in Preview mode.");
      return;
    }

    setSubmittingPreview(true);
    setError("");
    try {
      const res = await fetch(`${API_BASE_URL}/client-links/${encodeURIComponent(link.token)}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientName: previewName.trim() || "Client",
          answers: prepared,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        link?: ClientLinkRecord;
        mergedRequest?: string;
        detail?: string;
        error?: string;
      };
      if (!res.ok || !data.link) {
        throw new Error(data.detail || data.error || "Could not submit preview replies.");
      }
      setLink({
        ...link,
        ...data.link,
        status: "submitted",
        answers: prepared,
        clientName: previewName.trim() || "Client",
        mergedRequest:
          data.mergedRequest ||
          buildFallbackMergedRequest(originalRequest, previewName.trim() || "Client", prepared),
      });
      setShowPreview(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit preview replies.");
    } finally {
      setSubmittingPreview(false);
    }
  }

  async function handleAutoMergeClick() {
    if (!link || mergingLocal || isMerging) return;

    const answers = link.answers ?? [];
    const clientName = link.clientName?.trim() || "Client";
    const mergedText =
      link.mergedRequest && link.mergedRequest.trim().length > 0
        ? link.mergedRequest.trim()
        : buildFallbackMergedRequest(originalRequest, clientName, answers);

    if (!mergedText) {
      setError("No client answers found to merge.");
      return;
    }

    setMergingLocal(true);
    setError("");

    try {
      // 1. Run re-analysis immediately with merged brief
      await onAutoMerge(mergedText, {
        clientName,
        answeredCount: answers.length,
      });

      // 2. Mark link as merged (non-blocking)
      try {
        await fetch(`${API_BASE_URL}/client-links/${encodeURIComponent(link.token)}/mark-merged`, {
          method: "POST",
        });
      } catch {
        // Non-blocking
      }

      setLink((prev) => (prev ? { ...prev, status: "merged" } : prev));
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not merge and re-analyze brief.");
    } finally {
      setMergingLocal(false);
    }
  }

  if (questions.length === 0) return null;

  const shareUrl = link ? buildShareUrl(link.token) : "";
  const busyMerging = mergingLocal || isMerging;

  return (
    <div className="rounded-2xl border border-[#dce4de] bg-[#f6f9f7] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="inline-flex items-center rounded-full bg-[#141e1c] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#d8f06a]">
            Interactive Client Link
          </span>
          <h3 className="mt-1.5 text-sm font-bold text-[#141e1c]">
            Collect client answers &amp; auto-merge into this brief
          </h3>
          <p className="text-xs text-slate-600">
            Share one no-login link with your client—or click Preview as Client to test the full merge loop.
          </p>
        </div>

        {!link && (
          <button
            type="button"
            disabled={creating}
            onClick={() => void handleGenerateLink()}
            className="rounded-xl bg-[#141e1c] px-4 py-2 text-xs font-semibold text-[#d8f06a] shadow-xs transition hover:bg-[#1f2e2b] disabled:opacity-50"
          >
            {creating ? "Generating link..." : "Generate Client Link →"}
          </button>
        )}
      </div>

      {error && (
        <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}

      {/* Pending Link State */}
      {link && link.status === "pending" && (
        <div className="mt-4 space-y-3 rounded-xl border border-[#dfe5df] bg-white p-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              readOnly
              value={shareUrl}
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-[#f8f9f5] px-3 py-1.5 font-mono text-xs text-slate-700"
            />
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#141e1c] transition hover:bg-slate-50"
            >
              {copied ? "Copied ✓" : "Copy link"}
            </button>
            <a
              href={shareUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#141e1c] transition hover:bg-slate-50"
            >
              Open tab ↗
            </a>
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className="rounded-lg border border-[#2f5d50]/30 bg-[#eef5f1] px-3 py-1.5 text-xs font-semibold text-[#2f5d50] transition hover:bg-[#e1efe7]"
            >
              {showPreview ? "Close Preview" : "Preview as Client"}
            </button>
          </div>

          <p className="flex items-center gap-2 text-[11px] text-slate-500">
            <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-amber-500" />
            Waiting for client reply (auto-checking every 3 seconds)...
          </p>

          {showPreview && (
            <form onSubmit={handlePreviewSubmit} className="mt-3 space-y-3 border-t border-slate-100 pt-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Client Name</label>
                <input
                  type="text"
                  value={previewName}
                  onChange={(e) => setPreviewName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-[#141e1c]"
                />
              </div>

              {link.questions.map((q, idx) => (
                <div key={idx} className="space-y-1.5 rounded-lg bg-[#f8f9f5] p-3">
                  <p className="text-xs font-semibold text-[#141e1c]">
                    Q{idx + 1}. {q}
                  </p>
                  <input
                    type="text"
                    value={previewAnswers[idx] || ""}
                    onChange={(e) => setPreviewAnswers((prev) => ({ ...prev, [idx]: e.target.value }))}
                    placeholder="Type client reply..."
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-[#141e1c]"
                  />
                </div>
              ))}

              <button
                type="submit"
                disabled={submittingPreview}
                className="rounded-lg bg-[#2f5d50] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#24493f] disabled:opacity-50"
              >
                {submittingPreview ? "Submitting..." : "Submit Simulated Client Reply"}
              </button>
            </form>
          )}
        </div>
      )}

      {/* Client Replied State */}
      {link && (link.status === "submitted" || link.status === "merged") && (
        <div className="mt-4 space-y-3 rounded-xl border border-[#cfe0d5] bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[#d8f06a] px-2.5 py-0.5 text-[11px] font-bold text-[#141e1c]">
                {link.status === "merged" ? "Merged ✓" : "Client Replied!"}
              </span>
              <span className="text-xs font-semibold text-[#141e1c]">
                {link.clientName || "Client"} answered {(link.answers || []).length}{" "}
                {(link.answers || []).length === 1 ? "question" : "questions"}
              </span>
            </div>

            <button
              type="button"
              disabled={busyMerging}
              onClick={() => void handleAutoMergeClick()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#141e1c] px-4 py-2 text-xs font-semibold text-[#d8f06a] shadow-xs transition hover:bg-[#1f2e2b] disabled:cursor-wait disabled:opacity-70"
            >
              {busyMerging && (
                <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-[#d8f06a] border-t-transparent" />
              )}
              {busyMerging
                ? "Merging & Re-Analyzing..."
                : link.status === "merged"
                  ? "Re-Analyze Merged Brief →"
                  : "Auto-Merge & Re-Analyze Brief →"}
            </button>
          </div>

          {busyMerging && (
            <div className="rounded-lg border border-[#d4dfd9] bg-[#eef5f1] px-3 py-2 text-xs font-medium text-[#2f5d50]">
              Merging client answers into the project brief and running a fresh analysis...
            </div>
          )}

          {link.answers && link.answers.length > 0 && (
            <div className="space-y-2">
              {link.answers.map((item, idx) => (
                <div key={idx} className="rounded-lg border border-[#eceee5] bg-[#f8f9f5] px-3 py-2">
                  <p className="text-[11px] font-medium text-slate-500">{item.question}</p>
                  <p className="mt-0.5 text-xs font-semibold text-[#141e1c]">{item.answer}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}