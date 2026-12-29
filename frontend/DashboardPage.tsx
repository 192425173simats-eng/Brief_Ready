import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { deleteBrief, listBriefs } from "./api";
import type { Brief, BriefState } from "./brief";
import { getCachedBriefs, setCachedBriefs } from "./dataCache";
import StatusBadge from "./StatusBadge";

type FilterStatus = "All" | BriefState;

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(date);
}

export default function DashboardPage() {
  const initialBriefs = getCachedBriefs();
  const [briefs, setBriefs] = useState<Brief[]>(initialBriefs ?? []);
  const [loading, setLoading] = useState(initialBriefs === null);
  const [error, setError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<FilterStatus>("All");

  const load = useCallback(async () => {
    if (getCachedBriefs() === null) setLoading(true);
    setError("");
    try {
      const fresh = await listBriefs();
      setCachedBriefs(fresh);
      setBriefs(fresh);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t load saved briefs. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function remove(id: string) {
    if (!window.confirm("Delete this brief? This can’t be undone.")) return;
    setError("");
    try {
      await deleteBrief(id);
      setBriefs((current) => {
        const next = current.filter((brief) => brief.id !== id);
        setCachedBriefs(next);
        return next;
      });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t delete this brief. Please try again.");
    }
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredBriefs = briefs.filter((brief) => {
    const matchesStatus = statusFilter === "All" || brief.state === statusFilter;
    const matchesText =
      !normalizedQuery ||
      (brief.title || "").toLowerCase().includes(normalizedQuery) ||
      brief.originalRequest.toLowerCase().includes(normalizedQuery);
    return matchesStatus && matchesText;
  });

  return (
    <div>
      <header className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-moss">Your workspace</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">Saved briefs</h1>
          <p className="mt-2 text-sm text-slate-500">Review confirmed scope, answer open questions, and keep projects clear.</p>
        </div>
        <Link
          to="/chat"
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-ink px-4 py-3 text-sm font-semibold text-white transition hover:bg-moss"
        >
          <span aria-hidden="true">＋</span>New brief
        </Link>
      </header>

      {error && (
        <div
          role="alert"
          className="mt-7 flex items-center justify-between gap-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <span>{error}</span>
          <button onClick={() => void load()} className="shrink-0 font-semibold underline">
            Retry
          </button>
        </div>
      )}

      {!loading && briefs.length > 0 && (
        <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search briefs by title or request text…"
            aria-label="Search saved briefs"
            className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-ink outline-none focus:border-violet-400 sm:max-w-sm"
          />
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
            {(["All", "Needs client input", "Ready"] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  statusFilter === status
                    ? "border-ink bg-ink text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>
      )}

      <section className="mt-6" aria-label="Saved briefs">
        {loading ? (
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="h-14 animate-pulse rounded-xl bg-slate-100" />
            <div className="h-14 animate-pulse rounded-xl bg-slate-100" />
            <div className="h-14 animate-pulse rounded-xl bg-slate-100" />
          </div>
        ) : briefs.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center shadow-sm sm:px-12">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#f1f4eb] text-2xl">✳</div>
            <h2 className="mt-5 text-xl font-semibold text-ink">A clear brief starts with a request</h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">
              Paste the original ask and we’ll surface what’s clear, what needs a follow-up, and what to do next.
            </p>
            <Link
              to="/chat"
              className="mt-6 inline-flex rounded-xl bg-ink px-4 py-3 text-sm font-semibold text-white hover:bg-moss"
            >
              Analyze your first request <span className="ml-2">→</span>
            </Link>
          </div>
        ) : filteredBriefs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            No briefs match your search or filter.{" "}
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setStatusFilter("All");
              }}
              className="font-semibold text-moss underline"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
            <div className="hidden grid-cols-[minmax(0,1fr)_170px_140px_100px] gap-4 border-b border-slate-100 bg-[#fbfcfa] px-6 py-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400 sm:grid">
              <span>Brief</span>
              <span>Status</span>
              <span>Updated</span>
              <span className="text-right">Actions</span>
            </div>
            <ul className="divide-y divide-slate-100">
              {filteredBriefs.map((brief) => {
                const confirmedCount = brief.requirements.filter((item) => item.status === "Confirmed").length;
                return (
                  <li
                    key={brief.id}
                    className="grid gap-3 px-5 py-5 sm:grid-cols-[minmax(0,1fr)_170px_140px_100px] sm:items-center sm:gap-4 sm:px-6"
                  >
                    <div className="min-w-0">
                      <Link
                        to={`/briefs/${brief.id}`}
                        className="block truncate text-sm font-semibold text-ink hover:text-moss"
                      >
                        {brief.title || "Untitled request"}
                      </Link>
                      <p className="mt-1 truncate text-xs text-slate-400">{brief.originalRequest}</p>
                      <p className="mt-1 text-[11px] font-medium text-slate-500">
                        {confirmedCount} of {brief.requirements.length} confirmed · {brief.questions.length}{" "}
                        {brief.questions.length === 1 ? "open question" : "open questions"}
                      </p>
                    </div>
                    <div>
                      <span className="mr-2 text-[10px] text-slate-400 sm:hidden">STATUS</span>
                      <StatusBadge status={brief.state} />
                    </div>
                    <p className="text-xs text-slate-500">
                      <span className="mr-2 text-[10px] text-slate-400 sm:hidden">UPDATED</span>
                      {formatDate(brief.updatedAt)}
                    </p>
                    <div className="flex items-center gap-4 text-xs sm:justify-end">
                      <Link to={`/briefs/${brief.id}`} className="font-semibold text-moss hover:underline">
                        Review
                      </Link>
                      <button
                        onClick={() => void remove(brief.id)}
                        className="rounded-lg px-2 py-1 font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>
      <p className="mt-5 text-xs text-slate-400">
        Showing {filteredBriefs.length} of {briefs.length} {briefs.length === 1 ? "brief" : "briefs"}
      </p>
    </div>
  );
}