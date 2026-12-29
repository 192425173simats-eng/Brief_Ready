import { useState } from "react";
import type { Brief } from "./brief";
import type { RequirementProof } from "./interpretability";
import StatusBadge from "./StatusBadge";

type RequirementItem = Brief["requirements"][number];
type FilterTab = "All" | "Confirmed" | "Unclear" | "Missing";

type RequirementListProps = {
  requirements: RequirementItem[];
  proofById?: Record<string, RequirementProof>;
  activeRequirementId?: string | null;
  onSelectQuote?: (requirementId: string) => void;
  onToggleStatus?: (requirementId: string) => void;
};

function formatEvidence(evidence: RequirementItem["evidence"]): string {
  if (!evidence) return "";
  return Array.isArray(evidence) ? evidence.join(" · ") : evidence;
}

const proofStyles: Record<RequirementProof["level"], string> = {
  exact: "border-emerald-200 bg-emerald-50/80 text-emerald-900",
  normalized: "border-teal-200 bg-teal-50/80 text-teal-900",
  vague: "border-amber-200 bg-amber-50/80 text-amber-900",
  missing: "border-rose-200 bg-rose-50/80 text-rose-900",
};

export default function RequirementList({
  requirements,
  proofById = {},
  activeRequirementId = null,
  onSelectQuote,
  onToggleStatus,
}: RequirementListProps) {
  const [activeFilter, setActiveFilter] = useState<FilterTab>("All");

  if (requirements.length === 0) {
    return (
      <p className="rounded-xl border border-slate-200 bg-paper p-4 text-sm text-slate-600">
        No requirements were extracted yet.
      </p>
    );
  }

  const counts: Record<FilterTab, number> = {
    All: requirements.length,
    Confirmed: requirements.filter((item) => item.status === "Confirmed").length,
    Unclear: requirements.filter((item) => item.status === "Unclear").length,
    Missing: requirements.filter((item) => item.status === "Missing").length,
  };

  const filtered =
    activeFilter === "All"
      ? requirements
      : requirements.filter((item) => item.status === activeFilter);

  return (
    <div className="space-y-4">
      <div
        className="flex flex-wrap items-center gap-2"
        role="tablist"
        aria-label="Filter requirements by status"
      >
        {(["All", "Confirmed", "Unclear", "Missing"] as FilterTab[]).map((tab) => {
          const isSelected = activeFilter === tab;
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveFilter(tab)}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                isSelected
                  ? "border-ink bg-ink text-white shadow-xs"
                  : "border-slate-200 bg-white text-slate-600 hover:border-moss/40 hover:text-ink"
              }`}
            >
              {tab}{" "}
              <span className={isSelected ? "text-lime" : "text-slate-400"}>
                ({counts[tab]})
              </span>
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 bg-paper p-4 text-sm text-slate-500">
          No requirements marked <strong>{activeFilter}</strong>.
        </p>
      ) : (
        <div className="grid gap-3">
          {filtered.map((item) => {
            const quote = formatEvidence(item.evidence);
            const proof = proofById[item.id];
            const isHighlighted = activeRequirementId === item.id;
            const isConfirmed = item.status === "Confirmed";

            return (
              <article
                key={item.id}
                id={`req-${item.id}`}
                className={`rounded-2xl border p-4 transition-all duration-200 ${
                  isHighlighted
                    ? "border-moss bg-lime/15 ring-2 ring-moss/30 shadow-sm"
                    : "border-slate-200/90 bg-white hover:border-moss/40"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-ink">{item.label}</h3>
                    {proof && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${proofStyles[proof.level]}`}
                      >
                        {proof.badge}
                      </span>
                    )}
                  </div>
                  <StatusBadge status={item.status} />
                </div>

                <p className="mt-2.5 text-sm leading-6 text-slate-700">{item.detail}</p>

                {proof && (
                  <p className="mt-2 text-xs leading-5 text-slate-500">
                    <span className="font-semibold text-slate-700">Why: </span>
                    {proof.reason}
                  </p>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  {quote ? (
                    <button
                      type="button"
                      onClick={() => onSelectQuote?.(item.id)}
                      className="group flex min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-paper px-3 py-2 text-left text-xs text-slate-700 transition hover:border-moss hover:bg-moss/5"
                    >
                      <span className="line-clamp-2 italic">“{quote}”</span>
                      {onSelectQuote && (
                        <span className="shrink-0 font-semibold text-moss group-hover:underline">
                          Highlight ↗
                        </span>
                      )}
                    </button>
                  ) : (
                    <span className="text-xs italic text-slate-400">
                      No direct quote in client request
                    </span>
                  )}

                  {onToggleStatus && (
                    <button
                      type="button"
                      onClick={() => onToggleStatus(item.id)}
                      className={`shrink-0 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                        isConfirmed
                          ? "border-slate-200 bg-white text-slate-600 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-900"
                          : "border-moss/30 bg-moss/10 text-moss hover:bg-moss hover:text-white"
                      }`}
                    >
                      {isConfirmed ? "Mark unclear" : "Confirm ✓"}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}