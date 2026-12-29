import { useState, type FormEvent } from "react";

const vagueExampleRequest =
  "Build a modern, simple website for our studio quickly. It should look clean and professional and be ready ASAP.";

const detailedExampleRequest =
  "We need a landing page for our new product, for small business owners. It should explain the benefits and encourage people to book a demo. The tone should be friendly and confident. We need it live by June 30.";

const VAGUE_TERMS = [
  "modern",
  "simple",
  "asap",
  "quickly",
  "fast",
  "soon",
  "clean",
  "nice",
  "easy",
  "basic",
  "good",
  "flexible",
  "user-friendly",
  "minimal",
  "professional",
];

type Props = {
  isLoading: boolean;
  error: string;
  onAnalyze: (request: string) => Promise<void>;
};

function detectVagueTerms(text: string): string[] {
  return VAGUE_TERMS.filter((term) => new RegExp(`\\b${term.replace("-", "[-\\s]")}\\b`, "i").test(text));
}

export default function RequestForm({ isLoading, error, onAnalyze }: Props) {
  const [request, setRequest] = useState("");
  const detectedVagueTerms = detectVagueTerms(request);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void onAnalyze(request.trim());
  }

  return (
    <form onSubmit={submit} className="mt-8 w-full max-w-none">
      <label htmlFor="original-request" className="mb-2 block text-sm font-semibold text-ink">
        Original request
      </label>
      <textarea
        id="original-request"
        required
        minLength={8}
        maxLength={250000}
        value={request}
        onChange={(event) => setRequest(event.target.value)}
        placeholder="Paste the email, message, or notes in the client’s own words…"
        rows={8}
        className="min-h-72 max-h-[50vh] w-full resize-y rounded-2xl border border-slate-200 bg-white/90 p-5 text-sm leading-7 outline-none transition placeholder:text-slate-400 focus:border-violet-400 focus:ring-4 focus:ring-violet-400/15"
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setRequest(vagueExampleRequest)}
            className="font-semibold text-amber-700 hover:underline"
          >
            Try vague request
          </button>
          <button
            type="button"
            onClick={() => setRequest(detailedExampleRequest)}
            className="font-semibold text-moss hover:underline"
          >
            Try detailed request
          </button>
        </div>
        <span>{request.length.toLocaleString()} / 250,000 characters</span>
      </div>

      {detectedVagueTerms.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900">
          <span className="font-semibold">Vague wording spotted before analysis:</span>
          {detectedVagueTerms.map((term) => (
            <span key={term} className="rounded-full border border-amber-200 bg-white px-2 py-0.5 font-semibold">
              “{term}”
            </span>
          ))}
        </div>
      )}

      {error && (
        <p role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-5 text-rose-800">
          {error}
        </p>
      )}
      <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:items-center">
        <button
          type="submit"
          disabled={isLoading || request.trim().length < 8}
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-ink px-5 py-3 text-sm font-semibold text-white transition hover:bg-moss disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isLoading && (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />
          )}
          {isLoading ? "Analyzing request…" : "Analyze request"}
          <span aria-hidden="true">→</span>
        </button>
        <p className="text-xs text-slate-400">Your analyzed brief will be saved automatically.</p>
      </div>
    </form>
  );
}