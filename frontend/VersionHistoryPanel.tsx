import { useEffect, useMemo, useState } from "react";
import StatusBadge from "./StatusBadge";
import {
  computeBriefVersionDiff,
  type BriefVersionSnapshot,
  type RequirementDiffKind,
} from "./versionDiff";

type VersionHistoryPanelProps = {
  versions: BriefVersionSnapshot[];
  currentVersionId: string | null;
  onRestoreVersion: (version: BriefVersionSnapshot) => void;
};

type DiffFilter = "changes" | "resolved" | "added" | "updated" | "removed" | "all";

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function formatDelta(value: number, suffix = ""): string {
  if (value > 0) return `+${value}${suffix}`;
  if (value < 0) return `${value}${suffix}`;
  return `0${suffix}`;
}

const DIFF_BADGE_STYLES: Record<RequirementDiffKind, { label: string; classes: string }> = {
  resolved: {
    label: "Resolved",
    classes: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  added: {
    label: "Added",
    classes: "border-blue-200 bg-blue-50 text-blue-800",
  },
  updated: {
    label: "Updated",
    classes: "border-amber-200 bg-amber-50 text-amber-900",
  },
  removed: {
    label: "Removed",
    classes: "border-rose-200 bg-rose-50 text-rose-800",
  },
  unchanged: {
    label: "Unchanged",
    classes: "border-slate-200 bg-slate-50 text-slate-600",
  },
};

export default function VersionHistoryPanel({
  versions,
  currentVersionId,
  onRestoreVersion,
}: VersionHistoryPanelProps) {
  const [fromId, setFromId] = useState<string>("");
  const [toId, setToId] = useState<string>("");
  const [filter, setFilter] = useState<DiffFilter>("changes");

  useEffect(() => {
    if (versions.length === 0) return;
    const latest = versions[versions.length - 1];
    const previous = versions.length >= 2 ? versions[versions.length - 2] : latest;
    setFromId(previous.id);
    setToId(latest.id);
  }, [versions]);

  const diff = useMemo(() => {
    if (versions.length < 2) return null;
    const fromVersion = versions.find((v) => v.id === fromId) ?? versions[0];
    const toVersion = versions.find((v) => v.id === toId) ?? versions[versions.length - 1];
    return computeBriefVersionDiff(fromVersion, toVersion);
  }, [versions, fromId, toId]);

  const filteredRequirements = useMemo(() => {
    if (!diff) return [];
    if (filter === "all") return diff.requirements;
    if (filter === "changes") return diff.requirements.filter((item) => item.kind !== "unchanged");
    return diff.requirements.filter((item) => item.kind === filter);
  }, [diff, filter]);

  if (versions.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-sm text-slate-500">
        No version snapshots recorded yet. Analyze a brief to start tracking scope changes.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      {/* Version Timeline */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Version Timeline ({versions.length})
          </h3>
          <span className="text-xs text-slate-500">
            Auto-saved on every analysis, edit, or client reply merge
          </span>
        </div>

        <div className="mt-3 space-y-2">
          {[...versions].reverse().map((version) => {
            const isCurrent = version.id === currentVersionId;
            return (
              <div
                key={version.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 transition ${
                  isCurrent
                    ? "border-[#2f5d50] bg-[#f6f7f2] shadow-xs"
                    : "border-slate-200/80 bg-white hover:border-slate-300"
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={`inline-flex h-7 shrink-0 items-center justify-center rounded-lg px-2.5 text-xs font-bold ${
                      isCurrent
                        ? "bg-[#141e1c] text-[#d8f06a]"
                        : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    v{version.versionNumber}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#141e1c]">{version.label}</p>
                    <p className="text-xs text-slate-500">
                      Clarity {version.clarityScore}% · {version.analysis.requirements.length} reqs ·{" "}
                      {version.analysis.questions.length} open Qs · {formatTimestamp(version.createdAt)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {isCurrent ? (
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
                      Active
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onRestoreVersion(version)}
                      className="rounded-xl border border-[#2f5d50]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#2f5d50] transition hover:bg-[#e9f0ec]"
                    >
                      Restore v{version.versionNumber}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Visual Scope Diff Comparator */}
      {versions.length < 2 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-[#f6f7f2]/70 p-5 text-sm text-slate-600">
          <p className="font-semibold text-[#141e1c]">Visual Scope Diff activates on v2</p>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            Edit the brief, update the summary, or merge client replies from the{" "}
            <strong>Client Questions</strong> tab to compare versions side-by-side and see Clarity score gains.
          </p>
        </div>
      ) : (
        diff && (
          <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-[#f6f7f2]/60 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#141e1c]">Visual Scope Diff</h3>
                <p className="text-xs text-slate-500">
                  Compare any two versions to verify resolved gaps and scope drift.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  aria-label="From version"
                  value={diff.fromVersion.id}
                  onChange={(event) => setFromId(event.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-[#141e1c]"
                >
                  {versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      v{v.versionNumber} — {v.label.slice(0, 26)}
                    </option>
                  ))}
                </select>
                <span className="font-bold text-slate-400">→</span>
                <select
                  aria-label="To version"
                  value={diff.toVersion.id}
                  onChange={(event) => setToId(event.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-[#141e1c]"
                >
                  {versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      v{v.versionNumber} — {v.label.slice(0, 26)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* KPI Delta Cards */}
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Clarity Change
                </p>
                <p
                  className={`mt-1 text-lg font-bold ${
                    diff.clarityDelta > 0
                      ? "text-emerald-700"
                      : diff.clarityDelta < 0
                        ? "text-rose-700"
                        : "text-slate-700"
                  }`}
                >
                  {formatDelta(diff.clarityDelta, "%")}
                </p>
                <p className="text-[11px] text-slate-500">
                  {diff.fromVersion.clarityScore}% → {diff.toVersion.clarityScore}%
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Confirmed Reqs
                </p>
                <p
                  className={`mt-1 text-lg font-bold ${
                    diff.confirmedDelta > 0
                      ? "text-emerald-700"
                      : diff.confirmedDelta < 0
                        ? "text-rose-700"
                        : "text-slate-700"
                  }`}
                >
                  {formatDelta(diff.confirmedDelta)}
                </p>
                <p className="text-[11px] text-slate-500">
                  {diff.counts.resolved} resolved · {diff.counts.added} added
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Open Questions
                </p>
                <p
                  className={`mt-1 text-lg font-bold ${
                    diff.openQuestionsDelta < 0
                      ? "text-emerald-700"
                      : diff.openQuestionsDelta > 0
                        ? "text-amber-700"
                        : "text-slate-700"
                  }`}
                >
                  {formatDelta(diff.openQuestionsDelta)}
                </p>
                <p className="text-[11px] text-slate-500">
                  {diff.resolvedQuestions.length} answered/removed
                </p>
              </div>
            </div>

            {/* Diff Filter Pills */}
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  {
                    id: "changes",
                    label: `Changes (${diff.counts.resolved + diff.counts.added + diff.counts.updated + diff.counts.removed})`,
                  },
                  { id: "resolved", label: `Resolved (${diff.counts.resolved})` },
                  { id: "added", label: `Added (${diff.counts.added})` },
                  { id: "updated", label: `Updated (${diff.counts.updated})` },
                  { id: "removed", label: `Removed (${diff.counts.removed})` },
                  { id: "all", label: `All (${diff.requirements.length})` },
                ] as Array<{ id: DiffFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                    filter === tab.id
                      ? "border-[#141e1c] bg-[#141e1c] text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Requirement Diff List */}
            {filteredRequirements.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 bg-white p-4 text-xs text-slate-500">
                No requirement changes match this filter between v{diff.fromVersion.versionNumber} and v
                {diff.toVersion.versionNumber}.
              </p>
            ) : (
              <div className="space-y-2.5">
                {filteredRequirements.map((item) => {
                  const badge = DIFF_BADGE_STYLES[item.kind];
                  return (
                    <div
                      key={`${item.kind}-${item.key}`}
                      className="rounded-xl border border-slate-200 bg-white p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${badge.classes}`}
                          >
                            {badge.label}
                          </span>
                          <span className="text-sm font-semibold text-[#141e1c]">{item.label}</span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {item.beforeStatus && <StatusBadge status={item.beforeStatus} />}
                          {item.beforeStatus && item.afterStatus && item.beforeStatus !== item.afterStatus && (
                            <span className="text-xs font-bold text-slate-400">→</span>
                          )}
                          {item.afterStatus &&
                            (!item.beforeStatus || item.beforeStatus !== item.afterStatus) && (
                              <StatusBadge status={item.afterStatus} />
                            )}
                        </div>
                      </div>

                      {item.afterDetail && (
                        <p className="mt-2 text-xs leading-5 text-slate-700">{item.afterDetail}</p>
                      )}
                      {item.kind === "removed" && item.beforeDetail && (
                        <p className="mt-2 text-xs leading-5 text-rose-700 line-through">
                          {item.beforeDetail}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Deliverables & Questions Diff Summary */}
            {(diff.addedDeliverables.length > 0 || diff.resolvedQuestions.length > 0) && (
              <div className="grid gap-3 pt-1 sm:grid-cols-2">
                {diff.addedDeliverables.length > 0 && (
                  <div className="rounded-xl border border-blue-200/80 bg-blue-50/50 p-3">
                    <p className="text-xs font-bold text-blue-900">
                      + {diff.addedDeliverables.length} New Deliverable
                      {diff.addedDeliverables.length === 1 ? "" : "s"}
                    </p>
                    <ul className="mt-1.5 space-y-1 text-xs text-blue-950">
                      {diff.addedDeliverables.map((item) => (
                        <li key={item}>• {item}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {diff.resolvedQuestions.length > 0 && (
                  <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3">
                    <p className="text-xs font-bold text-emerald-900">
                      ✓ {diff.resolvedQuestions.length} Question
                      {diff.resolvedQuestions.length === 1 ? "" : "s"} Resolved
                    </p>
                    <ul className="mt-1.5 space-y-1 text-xs text-emerald-950">
                      {diff.resolvedQuestions.map((q) => (
                        <li key={q}>• {q}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )
      )}
    </div>
  );
}