import type { BriefState, RequirementStatus } from "./brief";

type Status = RequirementStatus | BriefState;

const styles: Record<Status, { classes: string; icon: string }> = {
  Confirmed: { classes: "border-emerald-200 bg-emerald-50 text-emerald-800", icon: "✓" },
  Ready: { classes: "border-emerald-200 bg-emerald-50 text-emerald-800", icon: "●" },
  Unclear: { classes: "border-amber-200 bg-amber-50 text-amber-900", icon: "?" },
  "Needs client input": { classes: "border-amber-200 bg-amber-50 text-amber-900", icon: "◔" },
  Missing: { classes: "border-rose-200 bg-rose-50 text-rose-800", icon: "!" },
};

export default function StatusBadge({ status }: { status: Status }) {
  const config = styles[status] ?? { classes: "border-slate-200 bg-slate-100 text-slate-700", icon: "•" };
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${config.classes}`}
    >
      <span aria-hidden="true">{config.icon}</span>
      <span>{status}</span>
    </span>
  );
}