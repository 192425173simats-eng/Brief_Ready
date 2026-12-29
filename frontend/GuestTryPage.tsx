import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { analyzePublicBrief } from "./api";
import type { BriefAnalysis, BriefState } from "./brief";
import BrandLogo from "./BrandLogo";
import RequirementList from "./RequirementList";
import StatusBadge from "./StatusBadge";

const vagueSample =
  "Build a modern, simple website quickly for our studio. It should look clean and be ready ASAP.";
const detailedSample =
  "We need a 4-page booking website for independent yoga instructors (Home, Classes, Booking, Contact). Clients should reserve sessions online and receive email confirmation. Content and photos will be provided by our team by May 10. Target launch is June 15.";

type PublicResult = {
  analysis: BriefAnalysis;
  state: BriefState;
  originalRequest: string;
};

export default function GuestTryPage() {
  const [request, setRequest] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<PublicResult | null>(null);
  const [copyStatus, setCopyStatus] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = request.trim();
    if (trimmed.length < 8 || loading) return;

    setLoading(true);
    setError("");
    try {
      setResult(await analyzePublicBrief(trimmed));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t analyze this request. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function copyQuestions() {
    if (!result) return;
    const text = result.analysis.questions.map((q, idx) => `${idx + 1}. ${q}`).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("Copied");
    } catch {
      setCopyStatus("Copy failed");
    }
    window.setTimeout(() => setCopyStatus(""), 2200);
  }

  return (
    <div className="min-h-screen bg-paper px-4 py-8 text-ink sm:px-8">
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5">
          <BrandLogo subtitle="Guest preview · No sign-in required" />
          <Link
            to="/"
            className="rounded-xl bg-ink px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-700"
          >
            Sign in to save & upload files →
          </Link>
        </header>

        <section className="mt-8">
          <h1 className="text-3xl font-semibold tracking-tight text-ink">Turn a vague client request into a clear brief.</h1>
          <p className="mt-2 text-sm text-slate-600">
            Paste any project request below. BriefReady separates confirmed requirements from unclear wording and missing
            decisions—without inventing assumptions.
          </p>

          <form onSubmit={(e) => void submit(e)} className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <label htmlFor="guest-request" className="block text-sm font-semibold text-ink">
              Client project request
            </label>
            <textarea
              id="guest-request"
              required
              minLength={8}
              maxLength={250000}
              rows={5}
              value={request}
              onChange={(e) => setRequest(e.target.value)}
              placeholder="Paste the client's email or chat message…"
              className="mt-2 w-full resize-y rounded-xl border border-slate-200 p-4 text-sm leading-6 outline-none focus:border-violet-400"
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-3 text-xs">
                <button type="button" onClick={() => setRequest(vagueSample)} className="font-semibold text-amber-700 hover:underline">
                  Try vague request
                </button>
                <button type="button" onClick={() => setRequest(detailedSample)} className="font-semibold text-moss hover:underline">
                  Try detailed request
                </button>
              </div>
              <button
                type="submit"
                disabled={loading || request.trim().length < 8}
                className="rounded-xl bg-ink px-5 py-2.5 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
              >
                {loading ? "Analyzing…" : "Analyze request →"}
              </button>
            </div>
            {error && (
              <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                {error}
              </p>
            )}
          </form>
        </section>

        {result && (
          <section className="mt-8 space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-2xl font-semibold text-ink">{result.analysis.title}</h2>
                <StatusBadge status={result.state} />
              </div>
              <div className="mt-5 grid gap-4 md:grid-cols-2">
                <div className="rounded-xl bg-slate-50 p-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Problem statement</p>
                  <p className="mt-2 text-sm leading-6 text-slate-700">{result.analysis.problemStatement}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Expected output</p>
                  <p className="mt-2 text-sm leading-6 text-slate-700">{result.analysis.expectedOutput}</p>
                </div>
              </div>

              <div className="mt-6">
                <h3 className="mb-3 text-base font-semibold text-ink">Requirements & evidence</h3>
                <RequirementList requirements={result.analysis.requirements} />
              </div>

              <div className="mt-6 grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-slate-200 p-4">
                  <h3 className="font-semibold text-ink">Deliverables checklist</h3>
                  {result.analysis.checklist.length ? (
                    <ul className="mt-3 space-y-2 text-sm text-slate-700">
                      {result.analysis.checklist.map((item, idx) => (
                        <li key={`${idx}-${item}`}>
                          {idx + 1}. {item}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-sm text-slate-500">To be confirmed</p>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold text-ink">Questions for the client</h3>
                    {result.analysis.questions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void copyQuestions()}
                        className="rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1 text-xs font-semibold text-violet-800 hover:bg-violet-100"
                      >
                        {copyStatus || "Copy questions"}
                      </button>
                    )}
                  </div>
                  {result.analysis.questions.length ? (
                    <ul className="mt-3 space-y-2 text-sm text-slate-700">
                      {result.analysis.questions.map((q, idx) => (
                        <li key={`${idx}-${q}`}>
                          {idx + 1}. {q}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-sm text-slate-500">No blocking questions found.</p>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}