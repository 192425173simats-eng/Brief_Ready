import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import BriefEditor from "./BriefEditor";
import StatusBadge from "./StatusBadge";
import DevBlueprintCard from "./DevBlueprintCard";
import { renderHighlightedClientRequest } from "./quoteHighlighter";
import DomainBreakdownCard from "./DomainBreakdownCard";
import VersionHistoryPanel from "./VersionHistoryPanel";
import ClientReplyPanel from "./clientReplyPanel";
import { buildInterpretabilityReport } from "./interpretability";
import type { BriefVersionSnapshot, BriefVersionSource } from "./versionDiff";
import {
  deleteBrief,
  downloadBriefMarkdown,
  getBrief,
  submitClientAnswers,
  updateBrief,
  updateBriefContent,
} from "./api";
import type { Brief, Requirement } from "./brief";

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

function cleanQuote(quote: string): string {
  return quote.trim().replace(/^['"“”‘’]+|['"“”‘’]+$/g, "").trim();
}

function getEvidenceList(evidence: Requirement["evidence"]): string[] {
  if (!evidence) return [];
  return (Array.isArray(evidence) ? evidence : [evidence]).map(cleanQuote).filter(Boolean);
}

function findVagueTerms(text: string): string[] {
  return VAGUE_TERMS.filter((term) => new RegExp(`\\b${term.replace("-", "[-\\s]")}\\b`, "i").test(text));
}

function priorityLabel(index: number): { text: string; className: string } {
  if (index < 2) return { text: "High priority", className: "bg-rose-50 text-rose-700 border-rose-200" };
  if (index < 4) return { text: "Medium", className: "bg-amber-50 text-amber-800 border-amber-200" };
  return { text: "Clarifying", className: "bg-slate-100 text-slate-600 border-slate-200" };
}

function buildDetailVersionSnapshot(
  versionNumber: number,
  label: string,
  source: BriefVersionSource,
  brief: Brief,
): BriefVersionSnapshot {
  const report = buildInterpretabilityReport(brief);
  return {
    id: `detail-v${versionNumber}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    versionNumber,
    label,
    source,
    createdAt: new Date().toISOString(),
    originalRequest: brief.originalRequest,
    analysis: {
      title: brief.title,
      problemStatement: brief.problemStatement,
      expectedOutput: brief.expectedOutput,
      requirements: brief.requirements,
      checklist: brief.checklist,
      questions: brief.questions,
    },
    clarityScore: report.clarityScore,
  };
}

export default function BriefDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const sourceSectionRef = useRef<HTMLElement | null>(null);

  const [brief, setBrief] = useState<Brief | null>(null);
  const [request, setRequest] = useState("");
  const [editingRequest, setEditingRequest] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [activeEvidenceQuote, setActiveEvidenceQuote] = useState<string | null>(null);
  const [checkedItems, setCheckedItems] = useState<Record<number, boolean>>({});
  const [briefCopyStatus, setBriefCopyStatus] = useState("");
  const [questionsCopyStatus, setQuestionsCopyStatus] = useState("");

  const [editingResult, setEditingResult] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftProblem, setDraftProblem] = useState("");
  const [draftExpected, setDraftExpected] = useState("");
  const [draftChecklist, setDraftChecklist] = useState("");
  const [draftQuestions, setDraftQuestions] = useState("");
  const [clientAnswers, setClientAnswers] = useState<Record<number, string>>({});
  const [versions, setVersions] = useState<BriefVersionSnapshot[]>([]);
  const [currentVersionId, setCurrentVersionId] = useState<string | null>(null);
  const [mergingClientReply, setMergingClientReply] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await getBrief(id);
      setBrief(result);
      setRequest(result.originalRequest);
      const initialSnap = buildDetailVersionSnapshot(1, "Saved brief loaded", "initial", result);
      setVersions([initialSnap]);
      setCurrentVersionId(initialSnap.id);
      setActiveEvidenceQuote(null);
      setClientAnswers({});
      setCheckedItems({});
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t load this brief. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  function recordVersion(label: string, source: BriefVersionSource, updated: Brief) {
    setVersions((prev) => {
      const snap = buildDetailVersionSnapshot(prev.length + 1, label, source, updated);
      setCurrentVersionId(snap.id);
      return [...prev, snap];
    });
  }

  async function handleClientReplyAutoMerge(
    mergedRequest: string,
    meta: { clientName?: string; answeredCount: number },
  ) {
    if (!brief) return;
    setMergingClientReply(true);
    setError("");
    setNotice("");
    try {
      const updated = await updateBrief(id, mergedRequest, brief.historyConversationId);
      setBrief(updated);
      setRequest(updated.originalRequest);
      recordVersion(
        `Client reply merged (${meta.answeredCount} answered${meta.clientName ? ` by ${meta.clientName}` : ""})`,
        "client_merge",
        updated,
      );
      setNotice("Client reply merged and brief re-analyzed.");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t merge client reply. Please try again.");
    } finally {
      setMergingClientReply(false);
    }
  }

  function handleRestoreVersion(version: BriefVersionSnapshot) {
    if (!brief) return;
    setBrief({
      ...brief,
      title: version.analysis.title,
      problemStatement: version.analysis.problemStatement,
      expectedOutput: version.analysis.expectedOutput,
      requirements: version.analysis.requirements,
      checklist: version.analysis.checklist,
      questions: version.analysis.questions,
      originalRequest: version.originalRequest,
    });
    setRequest(version.originalRequest);
    setCurrentVersionId(version.id);
    setNotice(`Viewing v${version.versionNumber} (${version.label}). Save edits if you want to persist this snapshot.`);
  }

  async function saveOriginalRequest() {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const updated = await updateBrief(id, request.trim(), brief?.historyConversationId);
      setBrief(updated);
      setRequest(updated.originalRequest);
      setEditingRequest(false);
      setEditingResult(false);
      setActiveEvidenceQuote(null);
      setClientAnswers({});
      recordVersion("Edited original request", "request_edit", updated);
      setNotice("Original request updated and brief re-analyzed.");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t save your changes. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function reanalyzeWithClientAnswers() {
    if (!brief || saving) return;
    const answered = brief.questions
      .map((question, idx) => ({ question, answer: (clientAnswers[idx] ?? "").trim() }))
      .filter((entry) => entry.answer.length > 0);
    if (!answered.length) return;

    setSaving(true);
    setError("");
    setNotice("");
    try {
      const updated = await submitClientAnswers(id, answered);
      setBrief(updated);
      setRequest(updated.originalRequest);
      setClientAnswers({});
      setActiveEvidenceQuote(null);
      recordVersion(`Applied ${answered.length} client answer(s)`, "client_merge", updated);
      setNotice("Client answers applied while preserving unaffected confirmed requirements.");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t apply client answers. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  function openResultEditor() {
    if (!brief) return;
    setDraftTitle(brief.title);
    setDraftProblem(brief.problemStatement);
    setDraftExpected(brief.expectedOutput);
    setDraftChecklist(brief.checklist.join("\n"));
    setDraftQuestions(brief.questions.join("\n"));
    setEditingResult(true);
    setEditingRequest(false);
  }

  async function saveDirectBriefEdits() {
    if (!brief || saving) return;
    const nextChecklist = draftChecklist
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const nextQuestions = draftQuestions
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

    setSaving(true);
    setError("");
    setNotice("");
    try {
      const updated = await updateBriefContent(id, {
        title: draftTitle.trim() || brief.title,
        problemStatement: draftProblem.trim() || brief.problemStatement,
        expectedOutput: draftExpected.trim() || brief.expectedOutput,
        requirements: brief.requirements,
        checklist: nextChecklist,
        questions: nextQuestions,
      });
      setBrief(updated);
      setEditingResult(false);
      recordVersion("Manual brief edit", "summary_edit", updated);
      setNotice("Manual edits saved to your encrypted brief.");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t save your edits. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function flagUnsupportedRequirement(requirementId: string) {
    if (!brief || saving) return;
    const updatedRequirements = brief.requirements.map((item) =>
      item.id === requirementId
        ? {
            ...item,
            status: "Unclear" as const,
            evidence: null,
            detail: item.detail.includes("[Flagged by reviewer]")
              ? item.detail
              : `${item.detail} [Flagged by reviewer]`,
          }
        : item,
    );

    setSaving(true);
    setError("");
    setNotice("");
    try {
      const updated = await updateBriefContent(id, {
        title: brief.title,
        problemStatement: brief.problemStatement,
        expectedOutput: brief.expectedOutput,
        requirements: updatedRequirements,
        checklist: brief.checklist,
        questions: brief.questions,
      });
      setBrief(updated);
      recordVersion("Flagged unsupported requirement", "summary_edit", updated);
      setNotice("Requirement flagged as unsupported and saved as Unclear (To be confirmed).");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t save flag. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  function jumpToEvidence(quote: string) {
    setActiveEvidenceQuote(quote);
    setEditingRequest(false);
    window.setTimeout(() => {
      sourceSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 30);
  }

  async function handleExportMarkdown() {
    if (!brief || exporting) return;
    setExporting(true);
    setError("");
    try {
      await downloadBriefMarkdown(brief.id, brief.title);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t export this brief.");
    } finally {
      setExporting(false);
    }
  }

  async function copyToClipboard(text: string, setStatus: (value: string) => void) {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Copied");
    } catch {
      setStatus("Copy failed");
    }
    window.setTimeout(() => setStatus(""), 2200);
  }

  function handleCopyBrief() {
    if (!brief) return;
    const confirmed = brief.requirements.filter((item) => item.status === "Confirmed");
    const unresolved = brief.requirements.filter((item) => item.status !== "Confirmed");

    const content = [
      brief.title || "Untitled Project Brief",
      "",
      "Problem statement",
      brief.problemStatement,
      "",
      "Expected output",
      brief.expectedOutput,
      "",
      "Confirmed details",
      ...(confirmed.length
        ? confirmed.map((item) => {
            const ev = getEvidenceList(item.evidence).join("; ");
            return `- ${item.label}: ${item.detail}${ev ? ` (Evidence: “${ev}”)` : ""}`;
          })
        : ["- To be confirmed"]),
      "",
      "Unresolved items (To be confirmed)",
      ...(unresolved.length
        ? unresolved.map((item) => `- ${item.label} [${item.status} — To be confirmed]: ${item.detail}`)
        : ["- None"]),
      "",
      "Deliverables checklist",
      ...(brief.checklist.length
        ? brief.checklist.map((item, idx) => `${idx + 1}. [${checkedItems[idx] ? "x" : " "}] ${item}`)
        : ["- To be confirmed"]),
      "",
      "Questions for the client (prioritized)",
      ...(brief.questions.length
        ? brief.questions.map((q, idx) => `${idx + 1}. ${q}`)
        : ["- No follow-up questions needed."]),
      "",
      "Original request",
      brief.originalRequest,
    ].join("\n");

    void copyToClipboard(content, setBriefCopyStatus);
  }

  function handleCopyQuestions() {
    if (!brief) return;
    const content = [
      `Hi, thanks for sharing your request for "${brief.title || "this project"}".`,
      "Before we begin, could you please clarify the following points?",
      "",
      ...(brief.questions.length
        ? brief.questions.map((q, idx) => `${idx + 1}. ${q}`)
        : ["No open questions — everything needed to start is confirmed."]),
    ].join("\n");

    void copyToClipboard(content, setQuestionsCopyStatus);
  }

  async function remove() {
    if (!window.confirm("Delete this brief? This can’t be undone.")) return;
    setError("");
    try {
      await deleteBrief(id);
      navigate("/dashboard", { replace: true });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t delete this brief. Please try again.");
    }
  }

  const interpretabilityReport = useMemo(
    () => (brief ? buildInterpretabilityReport(brief) : null),
    [brief],
  );

  if (loading) {
    return <div className="rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">Loading brief…</div>;
  }

  if (!brief) {
    return (
      <div>
        <Link to="/dashboard" className="text-sm font-medium text-slate-500 hover:text-ink">
          ← Saved briefs
        </Link>
        <div role="alert" className="mt-6 rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
          {error || "Brief not found."}
          <button onClick={() => void load()} className="ml-3 font-semibold underline">
            Retry
          </button>
        </div>
      </div>
    );
  }

  const vagueTerms = findVagueTerms(brief.originalRequest);
  const confirmedRequirements = brief.requirements.filter((item) => item.status === "Confirmed");
  const unresolvedRequirements = brief.requirements.filter((item) => item.status !== "Confirmed");
  const hasAnyClientAnswer = Object.values(clientAnswers).some((val) => val.trim().length > 0);

  return (
    <div>
      <Link to="/dashboard" className="text-sm font-medium text-slate-500 hover:text-ink">
        ← Saved briefs
      </Link>

      <header className="mt-7 flex flex-col justify-between gap-5 lg:flex-row lg:items-start">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-moss">Brief review</p>
            <StatusBadge status={brief.state} />
          </div>
          <h1 className="mt-2 max-w-3xl wrap-break-word text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            {brief.title || "Untitled request"}
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Click any quote to highlight it in the original request, flag unsupported claims, edit and save, or export.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap gap-2">
          <Link
            to={`/chat?brief=${encodeURIComponent(brief.id)}`}
            className="rounded-xl bg-ink px-4 py-2.5 text-sm font-semibold text-white hover:bg-moss"
          >
            Open in workspace →
          </Link>
          <button
            type="button"
            onClick={openResultEditor}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-ink hover:bg-slate-50"
          >
            Edit brief
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingRequest((value) => !value);
              setEditingResult(false);
              setRequest(brief.originalRequest);
              setError("");
            }}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-ink hover:bg-slate-50"
          >
            {editingRequest ? "Cancel edit" : "Edit request"}
          </button>
          <button
            type="button"
            onClick={handleCopyBrief}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-ink hover:bg-slate-50"
          >
            {briefCopyStatus || "Copy brief"}
          </button>
          <button
            type="button"
            onClick={() => void handleExportMarkdown()}
            disabled={exporting}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-ink hover:bg-slate-50 disabled:opacity-50"
          >
            {exporting ? "Exporting…" : "Download .md"}
          </button>
          {brief.questions.length > 0 && (
            <button
              type="button"
              onClick={handleCopyQuestions}
              className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-2.5 text-sm font-semibold text-violet-800 hover:bg-violet-100"
            >
              {questionsCopyStatus || "Copy client questions"}
            </button>
          )}
          <button
            type="button"
            onClick={() => void remove()}
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-700 transition hover:border-rose-300 hover:bg-rose-100"
          >
            Delete
          </button>
        </div>
      </header>

      {error && (
        <p role="alert" className="mt-6 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </p>
      )}

      {editingResult && (
        <section className="mt-8 rounded-2xl border border-violet-200 bg-white p-5 shadow-md sm:p-6">
          <h2 className="text-base font-semibold text-ink">Edit generated brief & deliverables checklist</h2>
          <p className="mt-1 text-xs text-slate-500">Saves directly to your encrypted brief without re-running the AI.</p>
          <div className="mt-4 space-y-4">
            <div>
              <label htmlFor="detail-draft-title" className="block text-xs font-semibold text-slate-600">
                Brief title
              </label>
              <input
                id="detail-draft-title"
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-ink outline-none focus:border-violet-400"
              />
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label htmlFor="detail-draft-problem" className="block text-xs font-semibold text-slate-600">
                  Problem statement
                </label>
                <textarea
                  id="detail-draft-problem"
                  rows={4}
                  value={draftProblem}
                  onChange={(e) => setDraftProblem(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-sm text-ink outline-none focus:border-violet-400"
                />
              </div>
              <div>
                <label htmlFor="detail-draft-expected" className="block text-xs font-semibold text-slate-600">
                  Expected output
                </label>
                <textarea
                  id="detail-draft-expected"
                  rows={4}
                  value={draftExpected}
                  onChange={(e) => setDraftExpected(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-sm text-ink outline-none focus:border-violet-400"
                />
              </div>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label htmlFor="detail-draft-checklist" className="block text-xs font-semibold text-slate-600">
                  Deliverables checklist (one item per line)
                </label>
                <textarea
                  id="detail-draft-checklist"
                  rows={5}
                  value={draftChecklist}
                  onChange={(e) => setDraftChecklist(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-sm text-ink outline-none focus:border-violet-400"
                />
              </div>
              <div>
                <label htmlFor="detail-draft-questions" className="block text-xs font-semibold text-slate-600">
                  Client questions (one per line, highest priority first)
                </label>
                <textarea
                  id="detail-draft-questions"
                  rows={5}
                  value={draftQuestions}
                  onChange={(e) => setDraftQuestions(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-sm text-ink outline-none focus:border-violet-400"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void saveDirectBriefEdits()}
                disabled={saving}
                className="rounded-xl bg-ink px-4 py-2.5 text-sm font-semibold text-white hover:bg-moss disabled:opacity-50"
              >
                {saving ? "Saving…" : "Save edits"}
              </button>
              <button
                type="button"
                onClick={() => setEditingResult(false)}
                disabled={saving}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </section>
      )}

      <section className="mt-8 grid gap-4 lg:grid-cols-2" aria-label="Engineering summary">
        <article className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-moss">Problem statement</p>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-600">{brief.problemStatement}</p>
        </article>
        <article className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-moss">Expected output</p>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-600">{brief.expectedOutput}</p>
        </article>
      </section>

      {interpretabilityReport && (
        <div className="mt-8">
          <DomainBreakdownCard report={interpretabilityReport} />
        </div>
      )}

      <div className="mt-8">
        <DevBlueprintCard
          title={brief.title}
          problemStatement={brief.problemStatement}
          expectedOutput={brief.expectedOutput}
          originalRequest={brief.originalRequest}
          requirements={brief.requirements}
          checklist={brief.checklist}
          questions={brief.questions}
        />
      </div>

      {brief.questions.length > 0 && (
        <div className="mt-8">
          <ClientReplyPanel
            briefId={brief.id}
            title={brief.title}
            problemStatement={brief.problemStatement}
            originalRequest={brief.originalRequest}
            questions={brief.questions}
            isMerging={mergingClientReply}
            onAutoMerge={handleClientReplyAutoMerge}
          />
        </div>
      )}

      {versions.length > 0 && (
        <div className="mt-8">
          <VersionHistoryPanel
            versions={versions}
            currentVersionId={currentVersionId}
            onRestoreVersion={handleRestoreVersion}
          />
        </div>
      )}

      {editingRequest ? (
        <div className="mt-8">
          <BriefEditor
            value={request}
            saving={saving}
            onChange={setRequest}
            onSave={() => void saveOriginalRequest()}
            onCancel={() => {
              setRequest(brief.originalRequest);
              setEditingRequest(false);
              setError("");
            }}
          />
        </div>
      ) : (
        <section
          ref={sourceSectionRef}
          className={`mt-8 rounded-2xl border bg-white p-5 shadow-sm transition sm:p-7 ${
            activeEvidenceQuote ? "border-violet-400 ring-4 ring-violet-100" : "border-slate-200/80"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-ink">Original request</h2>
              {activeEvidenceQuote && (
                <span className="inline-flex items-center gap-2 rounded-full bg-violet-100 px-2.5 py-1 text-xs font-semibold text-violet-900">
                  Highlighting evidence
                  <button
                    type="button"
                    onClick={() => setActiveEvidenceQuote(null)}
                    className="underline hover:text-violet-700"
                  >
                    Clear
                  </button>
                </span>
              )}
            </div>
            <button type="button" onClick={() => setEditingRequest(true)} className="text-xs font-semibold text-moss hover:underline">
              Edit & re-analyze
            </button>
          </div>

          {vagueTerms.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-amber-800">Vague terms flagged:</span>
              {vagueTerms.map((term) => (
                <span
                  key={term}
                  className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900"
                >
                  “{term}”
                </span>
              ))}
            </div>
          )}

          <p className="mt-4 whitespace-pre-wrap text-sm leading-7 text-slate-600">
            {renderHighlightedClientRequest({
              text: brief.originalRequest,
              requirements: brief.requirements,
              activeQuoteText: activeEvidenceQuote,
            }).nodes}
          </p>
        </section>
      )}

      <section className="mt-8 rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-800">
              Draft brief (confirmed details only)
            </p>
            <h2 className="mt-1 text-lg font-semibold text-ink">Settled scope vs. To be confirmed</h2>
          </div>
          <p className="text-xs font-medium text-slate-500">
            {confirmedRequirements.length} confirmed · {unresolvedRequirements.length} to be confirmed
          </p>
        </div>
        <div className="mt-4 grid gap-5 md:grid-cols-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-800">Confirmed</h3>
            {confirmedRequirements.length ? (
              <ul className="mt-2 space-y-2 text-sm text-slate-700">
                {confirmedRequirements.map((item) => (
                  <li key={item.id}>
                    <span className="font-semibold text-ink">{item.label}:</span> {item.detail}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-slate-500">To be confirmed</p>
            )}
          </div>
          <div>
            <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-amber-800">To be confirmed</h3>
            {unresolvedRequirements.length ? (
              <ul className="mt-2 space-y-2 text-sm text-slate-700">
                {unresolvedRequirements.map((item) => (
                  <li key={item.id}>
                    <span className="font-semibold text-ink">{item.label}:</span>{" "}
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">
                      To be confirmed
                    </span>{" "}
                    <span className="text-slate-500">({item.status})</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-emerald-700">All extracted fields are confirmed.</p>
            )}
          </div>
        </div>
      </section>

      <section className="mt-10">
        <div className="mb-5 flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-moss">Evidence-linked review</p>
            <h2 className="mt-2 text-xl font-semibold text-ink">Requirement check</h2>
          </div>
          <p className="text-xs text-slate-400">
            {confirmedRequirements.length} of {brief.requirements.length} confirmed
          </p>
        </div>

        {!brief.requirements.length ? (
          <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-500">
            No requirement details were returned for this brief.
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {brief.requirements.map((requirement) => {
              const evidenceList = getEvidenceList(requirement.evidence);
              const isFlagged = requirement.detail.includes("[Flagged by reviewer]");

              return (
                <article
                  key={requirement.id}
                  className={`flex flex-col rounded-2xl border bg-white p-5 shadow-sm transition ${
                    isFlagged ? "border-amber-300 bg-amber-50/30" : "border-slate-200/80"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-semibold text-ink">{requirement.label}</h3>
                      <p className="mt-1 text-sm leading-5 text-slate-500">{requirement.detail}</p>
                    </div>
                    <StatusBadge status={requirement.status} />
                  </div>

                  <div className="mt-5 flex-1 border-t border-slate-100 pt-4">
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                      Evidence from request (click to highlight)
                    </p>
                    {evidenceList.length ? (
                      <ul className="mt-2 space-y-2">
                        {evidenceList.map((quote, index) => (
                          <li key={`${requirement.id}-${index}`}>
                            <button
                              type="button"
                              onClick={() => jumpToEvidence(quote)}
                              className={`w-full rounded-lg border-l-2 py-1.5 pl-3 pr-2 text-left text-sm leading-6 transition ${
                                activeEvidenceQuote === quote
                                  ? "border-violet-600 bg-violet-50 font-medium text-violet-950"
                                  : "border-moss/40 text-slate-600 hover:bg-slate-50 hover:text-ink"
                              }`}
                            >
                              “{quote}”
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-sm text-slate-400">No clear detail included yet.</p>
                    )}
                  </div>

                  {requirement.status === "Confirmed" && (
                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                      <span className="text-xs text-slate-400">Verify against source</span>
                      <button
                        type="button"
                        onClick={() => void flagUnsupportedRequirement(requirement.id)}
                        disabled={saving}
                        className="rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-500 transition hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                      >
                        Flag unsupported
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="mt-10 grid gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f1f4eb]">✓</span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">Confirmed scope</p>
              <h2 className="font-semibold text-ink">Deliverables checklist</h2>
            </div>
          </div>
          {brief.checklist.length ? (
            <ul className="mt-5 space-y-3">
              {brief.checklist.map((item, index) => (
                <li key={`${index}-${item}`} className="flex items-start gap-3 text-sm leading-5 text-slate-600">
                  <input
                    type="checkbox"
                    checked={Boolean(checkedItems[index])}
                    onChange={() => setCheckedItems((prev) => ({ ...prev, [index]: !prev[index] }))}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-moss"
                  />
                  <span className={checkedItems[index] ? "line-through text-slate-400" : ""}>{item}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-5 text-sm text-slate-500">To be confirmed — no confirmed deliverables yet.</p>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-amber-50">?</span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">Close the gaps</p>
              <h2 className="font-semibold text-ink">Prioritized questions for the client</h2>
            </div>
          </div>
          {brief.questions.length ? (
            <div className="mt-5 space-y-4">
              <ul className="space-y-4">
                {brief.questions.map((question, index) => {
                  const priority = priorityLabel(index);
                  return (
                    <li key={`${index}-${question}`} className="space-y-1.5 text-sm leading-5 text-slate-600">
                      <div className="flex items-start justify-between gap-2">
                        <span>
                          <span className="mr-1.5 font-semibold text-moss">{index + 1}.</span>
                          {question}
                        </span>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${priority.className}`}
                        >
                          {priority.text}
                        </span>
                      </div>
                      <input
                        type="text"
                        value={clientAnswers[index] ?? ""}
                        onChange={(e) => setClientAnswers((prev) => ({ ...prev, [index]: e.target.value }))}
                        placeholder="Paste client's answer here to update & preserve confirmed items…"
                        className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-xs text-ink outline-none focus:border-violet-400 focus:bg-white"
                      />
                    </li>
                  );
                })}
              </ul>
              <button
                type="button"
                onClick={() => void reanalyzeWithClientAnswers()}
                disabled={!hasAnyClientAnswer || saving}
                className="rounded-xl bg-ink px-4 py-2.5 text-xs font-semibold text-white hover:bg-moss disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? "Re-analyzing with answers…" : "Re-analyze with client answers"}
              </button>
            </div>
          ) : (
            <p className="mt-5 text-sm text-slate-500">No follow-up questions. The brief has the core details it needs.</p>
          )}
        </div>
      </section>

      <div className="mt-9 flex flex-col-reverse gap-3 border-t border-slate-200 pt-6 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={() => void remove()}
          className="self-start rounded-xl border border-rose-200 bg-white px-4 py-2.5 text-sm font-semibold text-rose-700 transition hover:bg-rose-50"
        >
          Delete brief
        </button>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleCopyBrief}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-ink transition hover:bg-slate-50"
          >
            {briefCopyStatus || "Copy brief"}
          </button>
          <button
            type="button"
            onClick={() => void handleExportMarkdown()}
            disabled={exporting}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-ink transition hover:bg-slate-50 disabled:opacity-50"
          >
            {exporting ? "Exporting…" : "Download .md"}
          </button>
          {brief.questions.length > 0 && (
            <button
              type="button"
              onClick={handleCopyQuestions}
              className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-2.5 text-sm font-semibold text-violet-800 transition hover:bg-violet-100"
            >
              {questionsCopyStatus || "Copy client questions"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}