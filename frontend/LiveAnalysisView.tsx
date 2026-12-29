type LiveAnalysisViewProps = {
  inputText: string;
  stageIndex: number;
  stages: readonly string[];
  fileName?: string;
};

export default function LiveAnalysisView({
  inputText,
  stageIndex,
  stages,
  fileName,
}: LiveAnalysisViewProps) {
  const progressPercent = Math.min(94, Math.round(((stageIndex + 0.65) / Math.max(1, stages.length)) * 100));
  const wordCount = inputText.trim() ? inputText.trim().split(/\s+/).length : 0;

  return (
    <div className="space-y-5">
      {/* Main 2-Column Live Workspace — mirrors the post-analysis layout */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left Column: Submitted Client Request (shown live while analyzing) */}
        <aside className="lg:col-span-4">
          <div className="relative overflow-hidden rounded-3xl border border-ink/10 bg-white/95 p-5 shadow-sm backdrop-blur-sm">
            {/* Subtle top scan bar */}
            <div className="absolute inset-x-0 top-0 h-1 overflow-hidden bg-slate-100">
              <div
                style={{ width: `${progressPercent}%` }}
                className="h-full bg-gradient-to-r from-ink via-moss to-emerald-500 transition-all duration-500"
              />
            </div>

            <div className="flex items-start justify-between gap-2 pt-1">
              <div>
                <h2 className="text-sm font-bold text-ink">Client Request</h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {wordCount.toLocaleString()} words · reading &amp; grounding quotes
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                <span className="h-1.5 w-1.5 animate-ping rounded-full bg-emerald-500" />
                Scanning
              </span>
            </div>

            {fileName && (
              <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                File: {fileName}
              </div>
            )}

            <div className="mt-4 max-h-[420px] overflow-y-auto rounded-2xl border border-slate-100 bg-paper/80 p-4 text-sm leading-6 text-slate-700 whitespace-pre-wrap">
              {inputText.trim() || "Reading uploaded document..."}
            </div>
          </div>
        </aside>

        {/* Right Column: Live Analysis Engine Card */}
        <section className="lg:col-span-8">
          <div className="rounded-3xl border border-ink/10 bg-white/95 p-6 shadow-sm backdrop-blur-sm sm:p-7">
            {/* Header + Progress Pill */}
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 rounded-full border border-moss/25 bg-paper px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-moss">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-600" />
                  </span>
                  Live AI Brief Engine
                </div>
                <h2 className="text-lg font-bold tracking-tight text-ink sm:text-xl">
                  {stages[stageIndex] || stages[0]}
                </h2>
                <p className="text-xs text-slate-500">
                  Extracting verified requirements, checking domain watchouts, and building your brief.
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-paper px-4 py-2.5 text-right">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                  Progress
                </p>
                <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-ink">
                  {progressPercent}%
                </p>
              </div>
            </div>

            {/* Smooth Progress Track */}
            <div className="mt-5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                style={{ width: `${progressPercent}%` }}
                className="h-full rounded-full bg-gradient-to-r from-ink via-moss to-emerald-500 transition-all duration-500"
              />
            </div>

            {/* 4-Stage Pipeline */}
            <ol className="mt-6 space-y-2.5">
              {stages.map((stage, idx) => {
                const done = idx < stageIndex;
                const current = idx === stageIndex;
                return (
                  <li
                    key={stage}
                    className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs transition-all duration-300 ${
                      done
                        ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                        : current
                          ? "border-moss/40 bg-paper shadow-xs text-ink"
                          : "border-slate-100 bg-slate-50/60 text-slate-400"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      {done ? (
                        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-600 text-[11px] font-bold text-white">
                          ✓
                        </span>
                      ) : current ? (
                        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-ink/5">
                          <span className="h-4 w-4 animate-spin rounded-full border-2 border-moss/30 border-t-moss" />
                        </span>
                      ) : (
                        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-slate-200 bg-white font-mono text-[10px] font-bold text-slate-400">
                          0{idx + 1}
                        </span>
                      )}
                      <span className={current || done ? "font-semibold" : "font-medium"}>{stage}</span>
                    </div>

                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                        done
                          ? "bg-emerald-100 text-emerald-800"
                          : current
                            ? "bg-ink text-lime"
                            : "bg-slate-100 text-slate-400"
                      }`}
                    >
                      {done ? "Done" : current ? "Running" : "Queued"}
                    </span>
                  </li>
                );
              })}
            </ol>

            {/* Preview Skeleton Strip of Incoming Brief Sections */}
            <div className="mt-6 grid gap-3 border-t border-slate-100 pt-5 sm:grid-cols-3">
              {["Scope Readiness", "Verified Requirements", "Domain Effort Split"].map((label) => (
                <div
                  key={label}
                  className="rounded-2xl border border-slate-100 bg-paper/70 p-3.5"
                >
                  <p className="text-[11px] font-semibold text-slate-500">{label}</p>
                  <div className="mt-2.5 h-2 w-3/4 animate-pulse rounded-full bg-slate-200" />
                  <div className="mt-1.5 h-2 w-1/2 animate-pulse rounded-full bg-slate-200/70" />
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}