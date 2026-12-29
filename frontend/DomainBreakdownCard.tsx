import { useState } from "react";
import type { InterpretabilityReport } from "./interpretability";

type DomainBreakdownCardProps = {
  report: InterpretabilityReport;
};

const SEGMENT_COLORS = {
  ink: "bg-ink",
  moss: "bg-moss",
  blue: "bg-blue-600",
  amber: "bg-amber-400",
} as const;

const DOT_COLORS = {
  ink: "bg-ink",
  moss: "bg-moss",
  blue: "bg-blue-600",
  amber: "bg-amber-500",
} as const;

export default function DomainBreakdownCard({ report }: DomainBreakdownCardProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="relative z-10 rounded-3xl border border-ink/10 bg-white/95 p-5 shadow-sm backdrop-blur-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-moss/25 bg-paper px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-moss">
              Domain: {report.domain.label}
            </span>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
              Est. {report.totalHoursRange} ({report.effortBand})
            </span>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                report.uncertaintyBufferPercent <= 10
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : report.uncertaintyBufferPercent <= 20
                    ? "border-amber-200 bg-amber-50 text-amber-900"
                    : "border-rose-200 bg-rose-50 text-rose-800"
              }`}
            >
              +{report.uncertaintyBufferPercent}% Uncertainty Buffer
            </span>
          </div>
          <p className="text-xs text-slate-500">{report.domain.tagline}</p>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="rounded-xl border border-slate-200 bg-paper px-3 py-1.5 text-xs font-semibold text-ink transition hover:bg-slate-100"
        >
          {expanded ? "Hide breakdown ▴" : "Show Scope & Effort breakdown ▾"}
        </button>
      </div>

      {expanded && (
        <div className="mt-5 space-y-5">
          {/* Proportional 4-Phase Effort Split Bar */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-ink">Domain-Weighted Effort Breakdown</span>
              <span className="text-slate-500">Updates live as requirements are confirmed</span>
            </div>
            <div className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
              {report.effortBreakdown.map((phase) => (
                <div
                  key={phase.id}
                  style={{ width: `${phase.percent}%` }}
                  title={`${phase.label}: ${phase.percent}% (${phase.hoursRange})`}
                  className={`h-full transition-all duration-300 ${SEGMENT_COLORS[phase.tone]}`}
                />
              ))}
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {report.effortBreakdown.map((phase) => (
                <div
                  key={phase.id}
                  className="rounded-2xl border border-slate-200/80 bg-paper/60 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ink">
                      <span className={`h-2 w-2 rounded-full ${DOT_COLORS[phase.tone]}`} />
                      {phase.label}
                    </span>
                    <span className="text-xs font-bold text-moss">{phase.percent}%</span>
                  </div>
                  <p className="mt-1 text-xs font-semibold text-slate-700">{phase.hoursRange}</p>
                  <p className="mt-1.5 text-[11px] leading-4 text-slate-500">{phase.notes}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Domain Scope Watchouts & Topic Coverage */}
          <div className="grid gap-4 lg:grid-cols-12">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 lg:col-span-7">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Domain Scope Watchouts ({report.domainRiskDrivers.length})
              </h3>
              {report.domainRiskDrivers.length === 0 ? (
                <p className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                  ✓ All critical {report.domain.label.toLowerCase()} scope areas are covered in this brief.
                </p>
              ) : (
                <ul className="mt-3 space-y-2.5">
                  {report.domainRiskDrivers.map((driver) => (
                    <li
                      key={driver.id}
                      className="rounded-xl border border-slate-100 bg-paper/60 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            driver.severity === "High"
                              ? "bg-rose-100 text-rose-800"
                              : driver.severity === "Medium"
                                ? "bg-amber-100 text-amber-900"
                                : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {driver.severity} Impact
                        </span>
                        <span className="font-semibold text-ink">{driver.title}</span>
                      </div>
                      <p className="mt-1 leading-5 text-slate-600">{driver.reason}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 lg:col-span-5">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                {report.domain.label} Scope Checklist
              </h3>
              <p className="mt-1 text-[11px] text-slate-500">
                Key topics checked automatically for {report.domain.label.toLowerCase()} briefs.
              </p>

              <div className="mt-3 space-y-3">
                {report.domainCoverage.coveredTopics.length > 0 && (
                  <div>
                    <p className="text-[11px] font-semibold text-emerald-800">Covered</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {report.domainCoverage.coveredTopics.map((topic) => (
                        <span
                          key={topic}
                          className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800"
                        >
                          ✓ {topic}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {report.domainCoverage.missingTopics.length > 0 && (
                  <div>
                    <p className="text-[11px] font-semibold text-rose-700">Needs Clarification</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {report.domainCoverage.missingTopics.map((topic) => (
                        <span
                          key={topic}
                          className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-800"
                        >
                          ! {topic}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}