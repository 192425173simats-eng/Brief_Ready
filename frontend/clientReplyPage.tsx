import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import BrandLogo from "./BrandLogo";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "http://localhost:4000/api").replace(/\/+$/, "");

type SubmittedAnswer = {
  question: string;
  answer: string;
};

type PublicClientLink = {
  token: string;
  title: string;
  problemStatement: string;
  questions: string[];
  questionOptions?: string[][] | null;
  createdAt: string;
  expiresAt: string;
  status: "pending" | "submitted" | "merged" | "expired";
  clientName?: string;
  answers?: SubmittedAnswer[];
  submittedAt?: string | null;
};

function fallbackQuickOptions(question: string): string[] {
  const lower = question.toLowerCase();
  if (/(timeline|deadline|launch|date|when|week|month)/.test(lower)) {
    return ["Within 2 weeks", "3–4 weeks", "Flexible timeline"];
  }
  if (/(budget|cost|price|payment|fee)/.test(lower)) {
    return ["Fixed budget", "Open to estimate", "Milestone-based"];
  }
  if (/(logo|brand|asset|media|content|copy|image)/.test(lower)) {
    return ["We will provide all assets", "Need help creating assets", "Use placeholders for now"];
  }
  return ["Yes, include this", "Defer to phase 2", "Not required"];
}

function formatExpiryDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "7 days";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(date);
}

export default function ClientReplyPage() {
  const { token = "" } = useParams<{ token: string }>();
  const [linkData, setLinkData] = useState<PublicClientLink | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [clientName, setClientName] = useState("");
  const [answersByIndex, setAnswersByIndex] = useState<Record<number, string>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    async function loadLink() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(`${API_BASE_URL}/client-links/${encodeURIComponent(token)}`, {
          signal: controller.signal,
        });
        const payload = (await response.json().catch(() => ({}))) as {
          link?: PublicClientLink;
          detail?: string;
          error?: string;
        };
        if (!response.ok || !payload.link) {
          throw new Error(payload.detail || payload.error || "This link is invalid or has expired.");
        }
        if (active) {
          setLinkData(payload.link);
          setClientName(payload.link.clientName || "");
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load this clarification link.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    if (token) {
      void loadLink();
    } else {
      setLoading(false);
      setError("Invalid client clarification link.");
    }

    return () => {
      active = false;
      controller.abort();
    };
  }, [token]);

  const answeredCount = useMemo(() => {
    if (!linkData) return 0;
    return linkData.questions.filter((_, idx) => Boolean((answersByIndex[idx] || "").trim())).length;
  }, [linkData, answersByIndex]);

  const progressPct = useMemo(() => {
    if (!linkData || linkData.questions.length === 0) return 0;
    return Math.round((answeredCount / linkData.questions.length) * 100);
  }, [linkData, answeredCount]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!linkData || submitting) return;

    const preparedAnswers: SubmittedAnswer[] = linkData.questions
      .map((question, idx) => ({
        question,
        answer: (answersByIndex[idx] || "").trim(),
      }))
      .filter((item) => item.answer.length > 0);

    if (preparedAnswers.length === 0) {
      setError("Please answer at least one question before submitting.");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const response = await fetch(`${API_BASE_URL}/client-links/${encodeURIComponent(token)}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientName: clientName.trim() || "Client",
          answers: preparedAnswers,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        link?: PublicClientLink;
        detail?: string;
        error?: string;
      };
      if (!response.ok || !payload.link) {
        throw new Error(payload.detail || payload.error || "Could not submit your answers. Please try again.");
      }
      setLinkData(payload.link);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit your answers.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="briefready-drafting-grid min-h-screen px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-2xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <BrandLogo size={36} />
            <div>
              <p className="text-sm font-bold tracking-tight text-[#141e1c]">
                Brief<span className="text-[#2f5d50]">Ready</span>
              </p>
              <p className="text-xs text-slate-500">Client Clarification Portal · No sign-in required</p>
            </div>
          </div>

          <span className="rounded-full border border-[#dfe2d7] bg-white px-3 py-1 text-xs font-semibold text-[#2f5d50]">
            Direct Brief Sync
          </span>
        </header>

        {loading && (
          <div className="rounded-3xl border border-[#e2e5da] bg-white p-6 shadow-xs sm:p-8">
            <div className="animate-pulse space-y-4">
              <div className="flex items-center justify-between">
                <div className="h-6 w-32 rounded-full bg-[#eef0e8]" />
                <div className="h-4 w-28 rounded-full bg-[#eef0e8]" />
              </div>
              <div className="h-7 w-2/3 rounded-xl bg-[#eef0e8]" />
              <div className="h-4 w-full rounded-lg bg-[#f3f4ee]" />
              <div className="space-y-3 pt-2">
                <div className="h-24 rounded-2xl bg-[#f6f7f2]" />
                <div className="h-24 rounded-2xl bg-[#f6f7f2]" />
              </div>
            </div>
          </div>
        )}

        {!loading && !linkData && (
          <div className="rounded-3xl border border-rose-200 bg-white p-8 text-center shadow-xs">
            <span className="inline-flex rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">
              Link unavailable
            </span>
            <h1 className="mt-3 text-lg font-bold text-[#141e1c]">Could not open clarification link</h1>
            <p className="mt-1.5 text-sm text-slate-600">{error || "This link may have expired or been removed."}</p>
          </div>
        )}

        {!loading && linkData && (linkData.status === "submitted" || linkData.status === "merged") && (
          <section className="rounded-3xl border border-[#e2e5da] bg-white p-6 shadow-xs sm:p-8">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e9f5be] px-3 py-1 text-xs font-semibold text-[#141e1c]">
              ✓ Your answers have been submitted
            </span>

            <h1 className="mt-4 text-2xl font-bold tracking-tight text-[#141e1c]">{linkData.title}</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Thank you{linkData.clientName ? `, ${linkData.clientName}` : ""}. Your clarifications have been safely
              recorded and sent directly to your project team so they can finalize your project brief.
            </p>

            {linkData.answers && linkData.answers.length > 0 && (
              <div className="mt-6 rounded-2xl border border-[#eceee5] bg-[#f8f9f5] p-4 sm:p-5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Submitted Answers ({linkData.answers.length})
                </p>
                <div className="mt-3 space-y-3">
                  {linkData.answers.map((item, idx) => (
                    <div key={idx} className="rounded-xl border border-[#eceee5] bg-white p-3.5">
                      <p className="text-xs font-medium text-[#4a6275]">
                        Q{idx + 1}. {item.question}
                      </p>
                      <p className="mt-1.5 text-sm font-semibold text-[#141e1c]">{item.answer}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-[#eceee5] pt-4 text-xs text-slate-500">
              <span>You&apos;re all set — you can safely close this tab.</span>
              <span className="font-semibold text-[#2f5d50]">Status: Submitted ✓</span>
            </div>
          </section>
        )}

        {!loading && linkData && linkData.status === "pending" && (
          <form
            onSubmit={handleSubmit}
            className="rounded-3xl border border-[#e2e5da] bg-white p-6 shadow-xs sm:p-8"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full border border-[#d4dfd9] bg-[#eef5f1] px-3 py-1 text-xs font-semibold text-[#2f5d50]">
                {linkData.questions.length} Quick {linkData.questions.length === 1 ? "Question" : "Questions"}
              </span>
              <span className="text-xs text-slate-500">Valid until {formatExpiryDate(linkData.expiresAt)}</span>
            </div>

            <h1 className="mt-3 text-2xl font-bold tracking-tight text-[#141e1c]">{linkData.title}</h1>
            {linkData.problemStatement && (
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{linkData.problemStatement}</p>
            )}

            <div className="mt-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-600">
                <span>
                  {answeredCount} of {linkData.questions.length} answered
                </span>
                <span>{progressPct}%</span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#eef0e8]">
                <div
                  style={{ width: `${progressPct}%` }}
                  className="h-full bg-[#2f5d50] transition-all duration-300"
                />
              </div>
            </div>

            <div className="mt-5">
              <label className="mb-1.5 block text-xs font-semibold text-[#141e1c]">Your name (optional)</label>
              <input
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="e.g., Priya Sharma"
                className="w-full rounded-xl border border-[#d6dad0] bg-[#fcfcf9] px-3.5 py-2.5 text-sm text-[#141e1c] focus:border-[#2f5d50] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="mt-6 space-y-5">
              {linkData.questions.map((question, idx) => {
                const options =
                  linkData.questionOptions &&
                  Array.isArray(linkData.questionOptions[idx]) &&
                  linkData.questionOptions[idx].length > 0
                    ? linkData.questionOptions[idx]
                    : fallbackQuickOptions(question);
                const currentAnswer = answersByIndex[idx] || "";

                return (
                  <div key={idx} className="rounded-2xl border border-[#eceee5] bg-[#f8f9f5] p-4">
                    <p className="text-sm font-semibold text-[#141e1c]">
                      <span className="mr-1.5 text-[#2f5d50]">Q{idx + 1}.</span>
                      {question}
                    </p>

                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {options.map((opt) => {
                        const selected = currentAnswer === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() =>
                              setAnswersByIndex((prev) => ({
                                ...prev,
                                [idx]: opt,
                              }))
                            }
                            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                              selected
                                ? "border-[#141e1c] bg-[#141e1c] text-[#d8f06a]"
                                : "border-[#d8ddd0] bg-white text-slate-700 hover:border-[#2f5d50]"
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>

                    <textarea
                      rows={2}
                      value={currentAnswer}
                      onChange={(e) =>
                        setAnswersByIndex((prev) => ({
                          ...prev,
                          [idx]: e.target.value,
                        }))
                      }
                      placeholder="Or type your own answer..."
                      className="mt-3 w-full resize-y rounded-xl border border-[#d6dad0] bg-white p-3 text-sm text-[#141e1c] placeholder:text-slate-400 focus:border-[#2f5d50] focus:outline-none"
                    />
                  </div>
                );
              })}
            </div>

            {error && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#eceee5] pt-4">
              <span className="text-xs text-slate-500">Your answers sync directly to the project brief.</span>
              <button
                type="submit"
                disabled={submitting || answeredCount === 0}
                className="inline-flex items-center gap-2 rounded-xl bg-[#141e1c] px-5 py-2.5 text-sm font-semibold text-[#d8f06a] shadow-xs transition hover:bg-[#1f2e2b] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? "Submitting..." : "Submit Answers →"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}