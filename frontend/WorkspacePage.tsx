import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type SyntheticEvent } from "react";
import { Link, useOutletContext, useSearchParams } from "react-router-dom";
import type { User } from "@supabase/supabase-js";
import { analyzeBrief, getBrief, listBriefs, saveAnalyzedBrief } from "./api";
import { getWorkspaceSession, upsertWorkspaceSession } from "./workspaceHistory";
import type { Brief, BriefAnalysis, BriefState } from "./brief";
import BriefActionsMenu from "./BriefActionsMenu";
import ClientReplyPanel from "./clientReplyPanel";
import DevBlueprintCard from "./DevBlueprintCard";
import { renderHighlightedClientRequest } from "./quoteHighlighter";
import DomainBreakdownCard from "./DomainBreakdownCard";
import LiveAnalysisView from "./LiveAnalysisView";
import FileUploadButton, { type FileAnalysisResult } from "./FileUploadButton";
import { buildInterpretabilityReport } from "./interpretability";
import RequirementList from "./RequirementList";
import StatusBadge from "./StatusBadge";
import type { BriefVersionSnapshot, BriefVersionSource } from "./versionDiff";
import VersionHistoryPanel from "./VersionHistoryPanel";

const MAX_REQUEST_LENGTH = 250000;

const ANALYSIS_STAGES = [
  "Reading and parsing the client request…",
  "Separating confirmed scope from vague wording…",
  "Verifying verbatim evidence quotes against source text…",
  "Building deliverables checklist and blocking questions…",
];

const DOMAIN_TEMPLATES = [
  {
    id: "booking",
    label: "Booking & Scheduling",
    text: "We need a booking website for independent fitness coaches. Clients should be able to view class times and reserve spots online. It should feel modern and fast. We want to launch next month and support online payments, but we have not picked a payment gateway yet.",
  },
  {
    id: "ecommerce",
    label: "E-Commerce",
    text: "We want an online store to sell handmade skincare products across India with cart, checkout, and order tracking. Customers should pay via UPI or cards. We need an admin dashboard for stock updates, though we haven't finalized shipping partners or return rules yet.",
  },
  {
    id: "saas",
    label: "SaaS & Web App",
    text: "Build a team dashboard SaaS where managers assign tasks, track weekly progress, and export reports. It should support workspace roles, email notifications, and Slack integration. Pricing tiers and SSO requirements are still being discussed.",
  },
  {
    id: "mobile",
    label: "Mobile App",
    text: "We need a mobile app for our campus food delivery startup. Students should browse hostel canteens, place orders, and get push notifications when food is ready. Not sure yet whether we need both iOS and Android at launch or Android first.",
  },
  {
    id: "ai",
    label: "AI / Automation",
    text: "Create an internal AI support assistant that answers customer questions from our help docs and escalates complex tickets to Zendesk. It must avoid hallucinations and log conversations, but we haven't defined accuracy targets or data retention rules.",
  },
  {
    id: "agency",
    label: "Agency / Portfolio",
    text: "We need a redesign of our architecture studio website to showcase 15 case studies, capture consultation inquiries, and rank well on Google. Copywriting is partially ready and we want to launch before our trade expo in 6 weeks.",
  },
] as const;

type WorkspaceTab = "requirements" | "deliverables" | "questions" | "blueprint" | "history";
type RequirementItem = Brief["requirements"][number];

type RiskAuditFlag = {
  id: string;
  tag: string;
  title: string;
  detail: string;
  tone: "amber" | "rose";
};

function deriveBriefState(analysis: BriefAnalysis): BriefState {
  const hasOpenScope =
    analysis.requirements.some((item) => item.status !== "Confirmed") || analysis.questions.length > 0;
  return hasOpenScope ? "Needs client input" : "Ready";
}

function suggestQuickAnswers(question: string): string[] {
  const q = question.toLowerCase();
  if (/(timeline|deadline|launch|date|when|week|month|asap|soon)/.test(q)) {
    return ["2 weeks (MVP)", "4–6 weeks", "Flexible timeline"];
  }
  if (/(budget|cost|price|pricing|fee)/.test(q)) {
    return ["Under ₹1.5L", "₹1.5L – ₹4L", "Open to estimate"];
  }
  if (/(payment|gateway|stripe|razorpay|upi|checkout|pay)/.test(q)) {
    return ["Razorpay (UPI + Cards)", "Stripe", "Pay at venue"];
  }
  if (/(cancel|reschedul|refund|no-show|policy)/.test(q)) {
    return ["Free cancel 12h prior", "Free cancel 24h prior", "Non-refundable"];
  }
  if (/(reminder|notification|sms|whatsapp|email|alert)/.test(q)) {
    return ["WhatsApp + Email", "Email only", "SMS + Email"];
  }
  if (/(platform|mobile|ios|android|web|app|device)/.test(q)) {
    return ["Web app (responsive)", "Web + Mobile", "Mobile only"];
  }
  if (/(design|style|brand|color|theme|look|ui|modern|calm|minimal)/.test(q)) {
    return ["Clean & minimal", "We have brand guidelines", "Designer to propose"];
  }
  if (/(user|audience|role|admin|customer|client|who)/.test(q)) {
    return ["Public customers + Admin", "Internal team only", "B2B clients"];
  }
  if (/(login|auth|account|sign|security|access)/.test(q)) {
    return ["Email + Google login", "No login needed", "Role-based access"];
  }
  return ["Include in v1", "Defer to phase 2", "Not required"];
}

function priorityLabel(index: number): { text: string; className: string } {
  if (index < 2) return { text: "High priority", className: "bg-rose-50 text-rose-700 border-rose-200" };
  if (index < 4) return { text: "Medium", className: "bg-amber-50 text-amber-800 border-amber-200" };
  return { text: "Clarifying", className: "bg-slate-100 text-slate-600 border-slate-200" };
}

function buildRiskAuditFlags(_originalRequest: string, _analysis: BriefAnalysis): RiskAuditFlag[] {
  return [];
}

export default function WorkspacePage() {
  const { user } = useOutletContext<{ user: User }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const sessionParam = searchParams.get("session");
  const briefParam = searchParams.get("brief");

  const [activeSessionId, setActiveSessionId] = useState("");
  const [requestInput, setRequestInput] = useState("");
  const [analyzedRequest, setAnalyzedRequest] = useState("");
  const [sourceFileName, setSourceFileName] = useState<string>("");
  const [analysis, setAnalysis] = useState<BriefAnalysis | null>(null);
  const [conversationId, setConversationId] = useState<string>("");
  const [savedBrief, setSavedBrief] = useState<Brief | null>(null);
  const [recentBriefs, setRecentBriefs] = useState<Brief[]>([]);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>("requirements");
  const [activeRequirementId, setActiveRequirementId] = useState<string | null>(null);
  const [checkedDeliverables, setCheckedDeliverables] = useState<Record<number, boolean>>({});
  const [clientAnswers, setClientAnswers] = useState<Record<number, string>>({});

  const [analyzing, setAnalyzing] = useState(false);
  const [analysisStage, setAnalysisStage] = useState(0);
  const [saving, setSaving] = useState(false);
  const [isMergingClientReply, setIsMergingClientReply] = useState(false);
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  // Inline client request edit state
  const [editingRequest, setEditingRequest] = useState(false);
  const [requestDraft, setRequestDraft] = useState("");

  // Full brief draft editor state (title, problem, expected output, checklist, questions)
  const [editingSummary, setEditingSummary] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [problemDraft, setProblemDraft] = useState("");
  const [expectedOutputDraft, setExpectedOutputDraft] = useState("");
  const [checklistDraft, setChecklistDraft] = useState("");
  const [questionsDraft, setQuestionsDraft] = useState("");

  // Version history state (Improvement #2)
  const [versions, setVersions] = useState<BriefVersionSnapshot[]>([]);
  const [currentVersionId, setCurrentVersionId] = useState<string | null>(null);

  const resultsTopRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let mounted = true;
    listBriefs()
      .then((briefs) => {
        if (mounted) setRecentBriefs(briefs.slice(0, 6));
      })
      .catch(() => {
        // Non-blocking: workspace works even if recent briefs list fails
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!analyzing) {
      setAnalysisStage(0);
      return;
    }
    const timer = window.setInterval(() => {
      setAnalysisStage((prev) => (prev < ANALYSIS_STAGES.length - 1 ? prev + 1 : prev));
    }, 1400);
    return () => window.clearInterval(timer);
  }, [analyzing]);

  // Persist every analyzed brief chat so it immediately appears in the left sidebar
  useEffect(() => {
    if (!analysis || !analyzedRequest || !activeSessionId || analyzing) return;
    upsertWorkspaceSession(user.id, {
      id: activeSessionId,
      title: analysis.title || "Untitled brief",
      originalRequest: analyzedRequest,
      analysis,
      conversationId,
      savedBrief,
      sourceFileName,
      versions,
      currentVersionId,
      checkedDeliverables,
      updatedAt: new Date().toISOString(),
    });
  }, [
    user.id,
    activeSessionId,
    analysis,
    analyzedRequest,
    conversationId,
    savedBrief,
    sourceFileName,
    versions,
    currentVersionId,
    checkedDeliverables,
    analyzing,
  ]);

  // Load full interactive analysis when clicking any brief chat in the left sidebar (or reset on + New analysis)
  useEffect(() => {
    if (analyzing) return;

    if (sessionParam) {
      if (sessionParam === activeSessionId && analysis) return;
      const stored = getWorkspaceSession(user.id, sessionParam);
      if (!stored) return;
      setActiveSessionId(stored.id);
      setRequestInput(stored.originalRequest);
      setAnalyzedRequest(stored.originalRequest);
      setSourceFileName(stored.sourceFileName || "");
      setAnalysis(stored.analysis);
      setConversationId(stored.conversationId || "");
      setSavedBrief(stored.savedBrief ?? null);
      setVersions(stored.versions || []);
      setCurrentVersionId(stored.currentVersionId ?? null);
      setCheckedDeliverables(stored.checkedDeliverables || {});
      setClientAnswers({});
      setActiveRequirementId(null);
      setEditingRequest(false);
      setEditingSummary(false);
      setError("");
      setStatusMessage("");
      setActiveTab("requirements");
      return;
    }

    if (briefParam) {
      const targetSessionId = `brief-${briefParam}`;
      if (activeSessionId === targetSessionId && analysis) return;
      let cancelled = false;
      getBrief(briefParam)
        .then((brief) => {
          if (cancelled) return;
          const loadedAnalysis: BriefAnalysis = {
            title: brief.title,
            problemStatement: brief.problemStatement,
            expectedOutput: brief.expectedOutput,
            requirements: brief.requirements,
            checklist: brief.checklist,
            questions: brief.questions,
          };
          const report = buildInterpretabilityReport({
            originalRequest: brief.originalRequest,
            requirements: loadedAnalysis.requirements,
            checklist: loadedAnalysis.checklist,
            questions: loadedAnalysis.questions,
          });
          const initialSnapshot: BriefVersionSnapshot = {
            id: `v1-${brief.id}`,
            versionNumber: 1,
            label: "Saved brief",
            source: "initial",
            createdAt: brief.updatedAt || brief.createdAt || new Date().toISOString(),
            originalRequest: brief.originalRequest,
            analysis: loadedAnalysis,
            clarityScore: report.clarityScore,
          };
          setActiveSessionId(targetSessionId);
          setRequestInput(brief.originalRequest);
          setAnalyzedRequest(brief.originalRequest);
          setSourceFileName("");
          setAnalysis(loadedAnalysis);
          setConversationId("");
          setSavedBrief(brief);
          setVersions([initialSnapshot]);
          setCurrentVersionId(initialSnapshot.id);
          setCheckedDeliverables({});
          setClientAnswers({});
          setActiveRequirementId(null);
          setEditingRequest(false);
          setEditingSummary(false);
          setError("");
          setStatusMessage("");
          setActiveTab("requirements");
        })
        .catch(() => {
          if (!cancelled) setError("Could not open that saved brief. Please try again.");
        });
      return () => {
        cancelled = true;
      };
    }

    // No query params -> user clicked "+ New analysis"
    if (analysis || activeSessionId) {
      setActiveSessionId("");
      setRequestInput("");
      setAnalyzedRequest("");
      setSourceFileName("");
      setAnalysis(null);
      setConversationId("");
      setSavedBrief(null);
      setVersions([]);
      setCurrentVersionId(null);
      setCheckedDeliverables({});
      setClientAnswers({});
      setActiveRequirementId(null);
      setEditingRequest(false);
      setEditingSummary(false);
      setError("");
      setStatusMessage("");
      setActiveTab("requirements");
    }
  }, [sessionParam, briefParam, user.id]);

  function recordVersionSnapshot(
    nextRequest: string,
    nextAnalysis: BriefAnalysis,
    label: string,
    source: BriefVersionSource,
    resetHistory = false,
  ) {
    const report = buildInterpretabilityReport({
      originalRequest: nextRequest,
      requirements: nextAnalysis.requirements,
      checklist: nextAnalysis.checklist,
      questions: nextAnalysis.questions,
    });

    setVersions((prev) => {
      const base = resetHistory ? [] : prev;
      const versionNumber = base.length + 1;
      const snapshot: BriefVersionSnapshot = {
        id: `v${versionNumber}-${Date.now()}`,
        versionNumber,
        label,
        source,
        createdAt: new Date().toISOString(),
        originalRequest: nextRequest,
        analysis: nextAnalysis,
        clarityScore: report.clarityScore,
      };
      setCurrentVersionId(snapshot.id);
      return [...base, snapshot];
    });
  }

  async function runAnalysis(
    textToAnalyze: string,
    options?: {
      versionLabel?: string;
      versionSource?: BriefVersionSource;
      resetHistory?: boolean;
      targetTab?: WorkspaceTab;
    },
  ) {
    const trimmed = textToAnalyze.trim();
    if (trimmed.length < 8) {
      setError("Paste at least a short sentence describing the client request, or pick a template.");
      return;
    }

    setAnalyzing(true);
    setError("");
    setStatusMessage("");
    setEditingRequest(false);
    setEditingSummary(false);
    setActiveRequirementId(null);

    try {
      const result = await analyzeBrief(trimmed);
      const nextSessionId = options?.resetHistory || !activeSessionId ? `ws-${Date.now()}` : activeSessionId;
      setActiveSessionId(nextSessionId);
      setSearchParams({ session: nextSessionId }, { replace: true });
      setAnalyzedRequest(trimmed);
      if (options?.resetHistory) setSourceFileName("");
      setAnalysis(result.analysis);
      setConversationId(result.conversationId);
      setSavedBrief(null);
      setCheckedDeliverables({});
      setClientAnswers({});

      recordVersionSnapshot(
        trimmed,
        result.analysis,
        options?.versionLabel ?? "Initial analysis",
        options?.versionSource ?? "initial",
        options?.resetHistory ?? false,
      );

      setActiveTab(options?.targetTab ?? "requirements");

      window.setTimeout(() => {
        resultsTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not analyze the brief. Please try again.");
    } finally {
      setAnalyzing(false);
    }
  }

  function handleFormSubmit(event: SyntheticEvent) {
    event.preventDefault();
    void runAnalysis(requestInput, {
      versionLabel: "Initial analysis",
      versionSource: "initial",
      resetHistory: true,
    });
  }

  function handleTextareaKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (!analyzing && requestInput.trim().length >= 8) {
        void runAnalysis(requestInput, {
          versionLabel: "Initial analysis",
          versionSource: "initial",
          resetHistory: true,
        });
      }
    }
  }

  function handleFileAnalyzed(result: FileAnalysisResult) {
    const nextSessionId = `ws-${Date.now()}`;
    setActiveSessionId(nextSessionId);
    setSearchParams({ session: nextSessionId }, { replace: true });
    setError("");
    setStatusMessage(`Analyzed ${result.fileName}`);
    setSourceFileName(result.fileName);
    setRequestInput(result.originalRequest);
    setAnalyzedRequest(result.originalRequest);
    setAnalysis(result.analysis);
    setConversationId(result.conversationId);
    setSavedBrief(null);
    setActiveRequirementId(null);
    setCheckedDeliverables({});
    setClientAnswers({});
    setEditingRequest(false);
    setEditingSummary(false);
    setActiveTab("requirements");

    recordVersionSnapshot(
      result.originalRequest,
      result.analysis,
      `Uploaded: ${result.fileName}`,
      "file_upload",
      true,
    );
  }

  async function handleSaveBrief() {
    if (!analysis || !analyzedRequest || saving) return;
    setSaving(true);
    setError("");
    try {
      const saved = await saveAnalyzedBrief(analyzedRequest, analysis, conversationId);
      setSavedBrief(saved);
      setRecentBriefs((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)].slice(0, 6));
      setStatusMessage("Brief saved to your workspace.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save brief. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  function handleJumpToQuote(requirementId: string) {
    setActiveRequirementId(requirementId);
    const el = document.getElementById(`quote-${requirementId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  function handleJumpToRequirement(requirementId: string) {
    setActiveRequirementId(requirementId);
    setActiveTab("requirements");
    window.setTimeout(() => {
      const el = document.getElementById(`req-${requirementId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 50);
  }

  function handleToggleRequirementStatus(requirementId: string) {
    setAnalysis((prev) => {
      if (!prev) return prev;
      const nextRequirements: RequirementItem[] = prev.requirements.map((item) => {
        if (item.id !== requirementId) return item;
        const nextStatus: RequirementItem["status"] = item.status === "Confirmed" ? "Unclear" : "Confirmed";
        return { ...item, status: nextStatus };
      });
      const allConfirmed =
        nextRequirements.length > 0 && nextRequirements.every((item) => item.status === "Confirmed");
      return {
        ...prev,
        requirements: nextRequirements,
        questions: allConfirmed ? [] : prev.questions,
      };
    });
    setSavedBrief(null);
  }

  function handleDismissQuestion(indexToRemove: number) {
    setAnalysis((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        questions: prev.questions.filter((_, idx) => idx !== indexToRemove),
      };
    });
    setClientAnswers((prev) => {
      const updated: Record<number, string> = {};
      Object.entries(prev).forEach(([key, val]) => {
        const num = Number(key);
        if (num < indexToRemove) updated[num] = val;
        else if (num > indexToRemove) updated[num - 1] = val;
      });
      return updated;
    });
    setSavedBrief(null);
  }

  async function handleApplyInlineClientAnswers() {
    if (!analysis || analyzing) return;
    const answeredPairs = analysis.questions
      .map((question, index) => ({ question, answer: (clientAnswers[index] ?? "").trim() }))
      .filter((entry) => entry.answer.length > 0);
    if (!answeredPairs.length) return;

    const clarificationBlock = answeredPairs
      .map((entry, idx) => `${idx + 1}. Q: ${entry.question}\n   Client answer: ${entry.answer}`)
      .join("\n");

    const combinedRequest = `${analyzedRequest}\n\n--- CLIENT CLARIFICATIONS ---\n${clarificationBlock}`;
    setRequestInput(combinedRequest);
    await runAnalysis(combinedRequest, {
      versionLabel: `Applied ${answeredPairs.length} client answer${answeredPairs.length === 1 ? "" : "s"}`,
      versionSource: "client_merge",
      resetHistory: false,
      targetTab: "history",
    });
    setStatusMessage("Client answers applied and re-analyzed. Review the scope diff in History & Diff.");
  }

  function handleStartEditRequest() {
    setRequestDraft(analyzedRequest);
    setEditingRequest(true);
  }

  async function handleApplyRequestEdit() {
    if (requestDraft.trim().length < 8) return;
    setRequestInput(requestDraft);
    await runAnalysis(requestDraft, {
      versionLabel: "Edited client request",
      versionSource: "request_edit",
      resetHistory: false,
      targetTab: "requirements",
    });
  }

  function handleStartEditSummary() {
    if (!analysis) return;
    setTitleDraft(analysis.title);
    setProblemDraft(analysis.problemStatement);
    setExpectedOutputDraft(analysis.expectedOutput);
    setChecklistDraft(analysis.checklist.join("\n"));
    setQuestionsDraft(analysis.questions.join("\n"));
    setEditingSummary(true);
  }

  function handleSaveSummaryEdit() {
    if (!analysis) return;
    const nextChecklist = checklistDraft
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const nextQuestions = questionsDraft
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

    const updated: BriefAnalysis = {
      ...analysis,
      title: titleDraft.trim() || analysis.title,
      problemStatement: problemDraft.trim() || analysis.problemStatement,
      expectedOutput: expectedOutputDraft.trim() || analysis.expectedOutput,
      checklist: nextChecklist,
      questions: nextQuestions,
    };
    setAnalysis(updated);
    setCheckedDeliverables({});
    setSavedBrief(null);
    setEditingSummary(false);
    recordVersionSnapshot(analyzedRequest, updated, "Edited brief draft", "summary_edit", false);
    setStatusMessage("Brief updated and saved as a new version.");
  }

  async function handleAutoMergeClientAnswers(
    mergedRequest: string,
    meta: { clientName?: string; answeredCount: number },
  ) {
    setIsMergingClientReply(true);
    setError("");
    try {
      const who = meta.clientName?.trim() ? ` (${meta.clientName.trim()})` : "";
      const label = `Merged ${meta.answeredCount} client answer${meta.answeredCount === 1 ? "" : "s"}${who}`;
      setRequestInput(mergedRequest);
      await runAnalysis(mergedRequest, {
        versionLabel: label,
        versionSource: "client_merge",
        resetHistory: false,
        targetTab: "history",
      });
      setStatusMessage("Client answers merged and re-analyzed. Review the scope diff in History & Diff.");
    } finally {
      setIsMergingClientReply(false);
    }
  }

  function handleRestoreVersion(version: BriefVersionSnapshot) {
    setRequestInput(version.originalRequest);
    setAnalyzedRequest(version.originalRequest);
    setAnalysis(version.analysis);
    setCurrentVersionId(version.id);
    setSavedBrief(null);
    setActiveRequirementId(null);
    setClientAnswers({});
    setEditingRequest(false);
    setEditingSummary(false);
    setStatusMessage(`Restored v${version.versionNumber}: ${version.label}`);
  }

  function handleResetWorkspace() {
    setActiveSessionId("");
    setSearchParams({}, { replace: true });
    setRequestInput("");
    setAnalyzedRequest("");
    setSourceFileName("");
    setAnalysis(null);
    setConversationId("");
    setSavedBrief(null);
    setVersions([]);
    setCurrentVersionId(null);
    setCheckedDeliverables({});
    setClientAnswers({});
    setActiveRequirementId(null);
    setEditingRequest(false);
    setEditingSummary(false);
    setError("");
    setStatusMessage("");
    setActiveTab("requirements");
  }

  function renderDynamicHighlightedRequest(text: string, requirements: RequirementItem[]) {
    return renderHighlightedClientRequest({
      text,
      requirements,
      activeRequirementId,
      onSelectRequirement: handleJumpToRequirement,
    }).nodes;
  }

  const interpretability = useMemo(() => {
    if (!analysis) return null;
    return buildInterpretabilityReport({
      originalRequest: analyzedRequest,
      requirements: analysis.requirements,
      checklist: analysis.checklist,
      questions: analysis.questions,
    });
  }, [analysis, analyzedRequest]);

  const riskFlags = useMemo(() => {
    if (!analysis) return [];
    return buildRiskAuditFlags(analyzedRequest, analysis);
  }, [analysis, analyzedRequest]);

  const scopeCounts = useMemo(() => {
    if (!analysis) {
      return { total: 0, confirmed: 0, unclear: 0, missing: 0 };
    }
    const confirmed = analysis.requirements.filter((item) => item.status === "Confirmed").length;
    const unclear = analysis.requirements.filter((item) => item.status === "Unclear").length;
    const missing = analysis.requirements.filter((item) => item.status === "Missing").length;
    return {
      total: analysis.requirements.length,
      confirmed,
      unclear,
      missing,
    };
  }, [analysis]);

  const confirmedRequirements = useMemo(
    () => (analysis ? analysis.requirements.filter((item) => item.status === "Confirmed") : []),
    [analysis],
  );
  const unresolvedRequirements = useMemo(
    () => (analysis ? analysis.requirements.filter((item) => item.status !== "Confirmed") : []),
    [analysis],
  );

  const deliverablesDoneCount = useMemo(() => {
    if (!analysis) return 0;
    return analysis.checklist.filter((_, idx) => Boolean(checkedDeliverables[idx])).length;
  }, [analysis, checkedDeliverables]);

  const hasAnyInlineAnswer = useMemo(
    () => Object.values(clientAnswers).some((val) => val.trim().length > 0),
    [clientAnswers],
  );

  const exportableBrief = useMemo(() => {
    if (!analysis) return null;
    return {
      title: analysis.title,
      state: deriveBriefState(analysis),
      problemStatement: analysis.problemStatement,
      expectedOutput: analysis.expectedOutput,
      originalRequest: analyzedRequest,
      requirements: analysis.requirements,
      checklist: analysis.checklist,
      questions: analysis.questions,
    };
  }, [analysis, analyzedRequest]);

  const latestVersionNumber = versions.length;

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-16">
      {/* Live Split-View Analysis Studio (Client Request on left + Live Timer & Pipeline on right) */}
      {analyzing && (
        <LiveAnalysisView
          inputText={requestInput || analyzedRequest}
          stageIndex={analysisStage}
          stages={ANALYSIS_STAGES}
          fileName={sourceFileName}
        />
      )}

      {/* Top Intake Composer */}
      {!analysis && !analyzing && (
        <section className="rounded-3xl border border-ink/10 bg-white/90 p-6 shadow-sm backdrop-blur-sm sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                Turn a messy client ask into a verified project brief
              </h1>
              <p className="mt-1.5 max-w-2xl text-sm text-slate-600">
                Paste an email, WhatsApp thread, or meeting notes—or upload a file. BriefReady extracts confirmed
                requirements with verbatim proof, flags missing scope, and generates a shareable client Q&amp;A link.
              </p>
            </div>
            {recentBriefs.length > 0 && (
              <Link
                to="/dashboard"
                className="rounded-xl border border-slate-200 bg-paper px-3.5 py-2 text-xs font-semibold text-ink transition hover:bg-slate-100"
              >
                Saved briefs ({recentBriefs.length}) →
              </Link>
            )}
          </div>

          {/* Centered Random Sample Picker */}
          <div className="mt-6 flex flex-col items-center justify-center gap-1.5">
            <button
              type="button"
              disabled={analyzing}
              onClick={() => {
                const pool = DOMAIN_TEMPLATES.filter((tpl) => tpl.text !== requestInput.trim());
                const list = pool.length > 0 ? pool : DOMAIN_TEMPLATES;
                const picked = list[Math.floor(Math.random() * list.length)];
                setRequestInput(picked.text);
                setError("");
              }}
              className="inline-flex items-center gap-2 rounded-full border border-moss/25 bg-paper px-5 py-2 text-xs font-semibold text-ink shadow-sm transition hover:border-moss hover:bg-[#e9f0ec] active:scale-[0.98] disabled:opacity-50"
            >
              <svg className="h-3.5 w-3.5 text-moss" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="16 3 21 3 21 8" />
                <line x1="4" y1="20" x2="21" y2="3" />
                <polyline points="21 16 21 21 16 21" />
                <line x1="15" y1="15" x2="21" y2="21" />
                <line x1="4" y1="4" x2="9" y2="9" />
              </svg>
              Try New Sample
            </button>
            <span className="text-[11px] text-slate-400">
              Loads a random real-world client brief ({DOMAIN_TEMPLATES.length} samples)
            </span>
          </div>

          <form onSubmit={handleFormSubmit} className="mt-5 space-y-4">
            <div className="relative">
              <textarea
                value={requestInput}
                onChange={(event) => setRequestInput(event.target.value.slice(0, MAX_REQUEST_LENGTH))}
                onKeyDown={handleTextareaKeyDown}
                rows={7}
                disabled={analyzing}
                placeholder="Paste the client's message, RFP notes, or project idea here… (Press Enter to analyze, Shift + Enter for a new line)"
                className="w-full rounded-2xl border border-slate-200 bg-[#fbfcf8] p-4 text-sm leading-6 text-ink placeholder:text-slate-400 focus:border-moss focus:bg-white focus:outline-none focus:ring-2 focus:ring-moss/20 disabled:opacity-60"
              />
              <span className="pointer-events-none absolute bottom-3 right-3 text-[11px] text-slate-400">
                {requestInput.length.toLocaleString()} / {MAX_REQUEST_LENGTH.toLocaleString()}
              </span>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
                {error}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <FileUploadButton
                  disabled={analyzing}
                  onAnalyzed={handleFileAnalyzed}
                  onError={(message) => setError(message)}
                />
                <span className="text-xs text-slate-500">PDF, DOCX, TXT, MD, or screenshot</span>
              </div>

              <button
                type="submit"
                disabled={analyzing || requestInput.trim().length < 8}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-ink px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-moss disabled:cursor-not-allowed disabled:opacity-50"
              >
                Analyze Brief →
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Analyzed Brief Workspace */}
      {!analyzing && analysis && interpretability && exportableBrief && (
        <div ref={resultsTopRef} className="space-y-5">
          {/* Top Header & Clarity Readiness Card (z-30 so Copy/Download menus never get clipped) */}
          <section className="relative z-30 rounded-3xl border border-ink/10 bg-white/95 p-5 shadow-sm backdrop-blur-sm sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={deriveBriefState(analysis)} />
                  <span className="rounded-full border border-moss/20 bg-paper px-2.5 py-0.5 text-xs font-semibold text-ink">
                    Clarity {interpretability.clarityScore}%
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                      interpretability.riskLevel === "Low"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : interpretability.riskLevel === "Medium"
                          ? "border-amber-200 bg-amber-50 text-amber-900"
                          : "border-rose-200 bg-rose-50 text-rose-800"
                    }`}
                  >
                    {interpretability.riskLevel === "Low"
                      ? "Low Uncertainty"
                      : interpretability.riskLevel === "Medium"
                        ? "Moderate Uncertainty"
                        : "High Uncertainty"}
                  </span>
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                    {interpretability.effortBand}
                  </span>
                  {sourceFileName && (
                    <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                      File: {sourceFileName}
                    </span>
                  )}
                  {latestVersionNumber > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab("history")}
                      className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
                    >
                      v{latestVersionNumber}
                    </button>
                  )}
                </div>

                <h1 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">
                  {analysis.title}
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetWorkspace}
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  + New brief
                </button>

                <button
                  type="button"
                  disabled={saving || Boolean(savedBrief)}
                  onClick={() => void handleSaveBrief()}
                  className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
                    savedBrief
                      ? "border border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "bg-ink text-white hover:bg-moss disabled:opacity-50"
                  }`}
                >
                  {saving ? "Saving..." : savedBrief ? "Saved ✓" : "Save brief"}
                </button>

                {savedBrief && (
                  <Link
                    to={`/briefs/${encodeURIComponent(savedBrief.id)}`}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-ink transition hover:bg-slate-50"
                  >
                    Open full brief →
                  </Link>
                )}

                <BriefActionsMenu brief={exportableBrief} checkedItems={checkedDeliverables} />
              </div>
            </div>

            {/* Live Animated Clarity & Scope Readiness Bar */}
            <div className="mt-5 rounded-2xl border border-ink/10 bg-white/90 p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2.5">
                  <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
                    <span
                      className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${
                        interpretability.clarityScore >= 80
                          ? "bg-emerald-500"
                          : scopeCounts.missing > 0
                            ? "bg-rose-500"
                            : "bg-amber-500"
                      }`}
                    />
                    <span
                      className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
                        interpretability.clarityScore >= 80
                          ? "bg-emerald-600"
                          : scopeCounts.missing > 0
                            ? "bg-rose-500"
                            : "bg-amber-500"
                      }`}
                    />
                  </span>
                  <span className="text-sm font-bold tracking-tight text-ink">
                    {interpretability.clarityScore}% Ready
                  </span>
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                    Live
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-700">
                  <button
                    type="button"
                    onClick={() => setActiveTab("requirements")}
                    className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50/70 px-2.5 py-1 text-[11px] text-emerald-900 transition hover:bg-emerald-100"
                  >
                    <span className="h-2 w-2 rounded-full bg-emerald-600" />
                    {scopeCounts.confirmed} Confirmed
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("requirements")}
                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/80 bg-amber-50/80 px-2.5 py-1 text-[11px] text-amber-900 transition hover:bg-amber-100"
                  >
                    <span className="h-2 w-2 rounded-full bg-amber-500" />
                    {scopeCounts.unclear} Unclear
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("requirements")}
                    className="inline-flex items-center gap-1.5 rounded-full border border-rose-200/80 bg-rose-50/80 px-2.5 py-1 text-[11px] text-rose-900 transition hover:bg-rose-100"
                  >
                    <span className="h-2 w-2 rounded-full bg-rose-500" />
                    {scopeCounts.missing} Missing
                  </button>
                </div>
              </div>

              <div className="briefready-live-sweep relative mt-3 flex h-3.5 w-full overflow-hidden rounded-full bg-slate-200/90 shadow-inner">
                {scopeCounts.total > 0 && (
                  <>
                    <div
                      style={{ width: `${(scopeCounts.confirmed / scopeCounts.total) * 100}%` }}
                      className="briefready-live-segment h-full bg-emerald-500 transition-all duration-700 ease-out"
                    />
                    <div
                      style={{ width: `${(scopeCounts.unclear / scopeCounts.total) * 100}%` }}
                      className="briefready-live-segment h-full bg-amber-400 transition-all duration-700 ease-out"
                    />
                    <div
                      style={{ width: `${(scopeCounts.missing / scopeCounts.total) * 100}%` }}
                      className="briefready-live-segment h-full bg-rose-500 transition-all duration-700 ease-out"
                    />
                  </>
                )}
              </div>
            </div>

            {/* Uncertainty Audit Banners */}
            {riskFlags.length > 0 && (
              <div className="mt-4 space-y-2.5">
                {riskFlags.map((flag) => (
                  <div
                    key={flag.id}
                    className={`rounded-2xl border px-4 py-3 text-xs ${
                      flag.tone === "rose"
                        ? "border-rose-200 bg-rose-50/80 text-rose-900"
                        : "border-amber-200 bg-amber-50/80 text-amber-950"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold tracking-wide ${
                          flag.tone === "rose"
                            ? "bg-rose-100 text-rose-800"
                            : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        {flag.tag}
                      </span>
                      <span className="font-semibold">{flag.title}</span>
                    </div>
                    <p className="mt-1 text-slate-700">{flag.detail}</p>
                  </div>
                ))}
              </div>
            )}

            {statusMessage && (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
                {statusMessage}
              </div>
            )}

            {error && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
                {error}
              </div>
            )}
          </section>

          {/* Improvement #3: Domain-Specific Scope & Effort Breakdown */}
          <DomainBreakdownCard report={interpretability} />

          {/* Main 2-Column Workspace (z-10 below dropdowns) */}
          <div className="relative z-10 grid gap-5 lg:grid-cols-12">
            {/* Left Column: Client Request Source with Live Multi-Quote Highlights */}
            <aside className="lg:col-span-4">
              <div className="rounded-3xl border border-ink/10 bg-white/95 p-5 shadow-sm backdrop-blur-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-ink">Client Request</h2>
                    <p className="text-xs text-slate-500">
                      Click any highlighted quote to jump to its requirement.
                    </p>
                  </div>
                  {!editingRequest && (
                    <button
                      type="button"
                      onClick={handleStartEditRequest}
                      className="rounded-xl border border-moss/20 bg-paper px-3 py-1.5 text-xs font-semibold text-moss transition hover:bg-[#e9f0ec]"
                    >
                      ✎ Edit Brief
                    </button>
                  )}
                </div>

                {!editingRequest && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                    <span className="rounded-md border-b-2 border-emerald-500 bg-emerald-200/95 px-2 py-0.5 text-emerald-950">
                      Confirmed quote
                    </span>
                    <span className="rounded-md border-b-2 border-amber-500 bg-amber-200/95 px-2 py-0.5 text-amber-950">
                      Unclear / vague quote
                    </span>
                  </div>
                )}

                {editingRequest ? (
                  <div className="mt-4 space-y-3">
                    <textarea
                      value={requestDraft}
                      onChange={(event) => setRequestDraft(event.target.value.slice(0, MAX_REQUEST_LENGTH))}
                      rows={10}
                      disabled={analyzing}
                      className="w-full rounded-2xl border border-slate-200 bg-[#fbfcf8] p-3 text-sm leading-6 text-ink focus:border-moss focus:bg-white focus:outline-none focus:ring-2 focus:ring-moss/20"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={analyzing || requestDraft.trim().length < 8}
                        onClick={() => void handleApplyRequestEdit()}
                        className="rounded-xl bg-ink px-4 py-2 text-xs font-semibold text-white transition hover:bg-moss disabled:opacity-50"
                      >
                        {analyzing ? "Analyzing Brief..." : "Analyze Brief →"}
                      </button>
                      <button
                        type="button"
                        disabled={analyzing}
                        onClick={() => setEditingRequest(false)}
                        className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 max-h-[540px] overflow-y-auto whitespace-pre-wrap rounded-2xl border border-slate-100 bg-paper/70 p-4 text-sm leading-6 text-slate-700">
                    {renderDynamicHighlightedRequest(analyzedRequest, analysis.requirements)}
                  </div>
                )}

                {activeRequirementId && !editingRequest && (
                  <button
                    type="button"
                    onClick={() => setActiveRequirementId(null)}
                    className="mt-3 text-xs font-semibold text-moss hover:underline"
                  >
                    Clear highlighted quote
                  </button>
                )}
              </div>
            </aside>

            {/* Right Column: Tabbed Scope Panels */}
            <section className="lg:col-span-8">
              <div className="rounded-3xl border border-ink/10 bg-white/95 p-5 shadow-sm backdrop-blur-sm">
                {/* Workspace Tabs */}
                <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-4">
                  <button
                    type="button"
                    onClick={() => setActiveTab("requirements")}
                    className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                      activeTab === "requirements"
                        ? "bg-ink text-white shadow-xs"
                        : "bg-paper text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    Requirements &amp; Proof ({analysis.requirements.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab("deliverables")}
                    className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                      activeTab === "deliverables"
                        ? "bg-ink text-white shadow-xs"
                        : "bg-paper text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    Deliverables &amp; Brief ({deliverablesDoneCount}/{analysis.checklist.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab("questions")}
                    className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                      activeTab === "questions"
                        ? "bg-ink text-white shadow-xs"
                        : "bg-paper text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    Client Questions ({analysis.questions.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab("blueprint")}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                      activeTab === "blueprint"
                        ? "bg-ink text-white shadow-xs"
                        : "border border-[#2f5d50]/25 bg-[#eef5f1] text-[#141e1c] hover:bg-[#e1efe8]"
                    }`}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    Dev Blueprint
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab("history")}
                    className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                      activeTab === "history"
                        ? "bg-ink text-white shadow-xs"
                        : "bg-paper text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    History &amp; Diff (v{latestVersionNumber || 1})
                  </button>
                </div>

                {/* Tab 1: Requirements & Proof */}
                {activeTab === "requirements" && (
                  <div className="mt-5">
                    <RequirementList
                      requirements={analysis.requirements}
                      activeRequirementId={activeRequirementId}
                      onSelectQuote={handleJumpToQuote}
                      onToggleStatus={handleToggleRequirementStatus}
                    />
                  </div>
                )}

                {/* Tab 2: Deliverables, Brief Summary & Live Settled vs. TBC */}
                {activeTab === "deliverables" && (
                  <div className="mt-5 space-y-5">
                    <div className="rounded-2xl border border-slate-200/80 bg-paper/70 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                          Brief Summary
                        </h3>
                        {!editingSummary && (
                          <button
                            type="button"
                            onClick={handleStartEditSummary}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-ink transition hover:bg-slate-50"
                          >
                            Edit summary
                          </button>
                        )}
                      </div>

                      {editingSummary ? (
                        <div className="mt-3 space-y-3">
                          <div>
                            <label className="block text-xs font-semibold text-slate-600">Title</label>
                            <input
                              type="text"
                              value={titleDraft}
                              onChange={(event) => setTitleDraft(event.target.value)}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-ink focus:border-moss focus:outline-none"
                            />
                          </div>
                          <div className="grid gap-3 md:grid-cols-2">
                            <div>
                              <label className="block text-xs font-semibold text-slate-600">
                                Problem Statement
                              </label>
                              <textarea
                                rows={4}
                                value={problemDraft}
                                onChange={(event) => setProblemDraft(event.target.value)}
                                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-ink focus:border-moss focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-600">
                                Expected Output
                              </label>
                              <textarea
                                rows={4}
                                value={expectedOutputDraft}
                                onChange={(event) => setExpectedOutputDraft(event.target.value)}
                                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-ink focus:border-moss focus:outline-none"
                              />
                            </div>
                          </div>
                          <div className="grid gap-3 md:grid-cols-2">
                            <div>
                              <label className="block text-xs font-semibold text-slate-600">
                                Deliverables checklist (one per line)
                              </label>
                              <textarea
                                rows={4}
                                value={checklistDraft}
                                onChange={(event) => setChecklistDraft(event.target.value)}
                                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-ink focus:border-moss focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-600">
                                Client questions (one per line)
                              </label>
                              <textarea
                                rows={4}
                                value={questionsDraft}
                                onChange={(event) => setQuestionsDraft(event.target.value)}
                                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-ink focus:border-moss focus:outline-none"
                              />
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={handleSaveSummaryEdit}
                              className="rounded-xl bg-ink px-4 py-2 text-xs font-semibold text-white hover:bg-moss"
                            >
                              Save changes
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingSummary(false)}
                              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-3 space-y-3">
                          <div>
                            <p className="text-xs font-semibold text-slate-500">Problem Statement</p>
                            <p className="mt-1 text-sm leading-6 text-ink">{analysis.problemStatement}</p>
                          </div>
                          <div>
                            <p className="text-xs font-semibold text-slate-500">Expected Output</p>
                            <p className="mt-1 text-sm leading-6 text-ink">{analysis.expectedOutput}</p>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Live Settled vs. To Be Confirmed Card */}
                    <div className="rounded-2xl border border-emerald-200/70 bg-emerald-50/40 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">
                            Draft brief (updates live as you confirm items)
                          </p>
                          <h3 className="mt-0.5 text-sm font-semibold text-ink">
                            What is settled vs. To be confirmed
                          </h3>
                        </div>
                        <span className="text-xs font-medium text-slate-500">
                          {confirmedRequirements.length} confirmed · {unresolvedRequirements.length} to be
                          confirmed
                        </span>
                      </div>
                      <div className="mt-3 grid gap-4 md:grid-cols-2">
                        <div>
                          <h4 className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                            Confirmed
                          </h4>
                          {confirmedRequirements.length > 0 ? (
                            <ul className="mt-2 space-y-1.5 text-xs leading-5 text-slate-700">
                              {confirmedRequirements.map((item) => (
                                <li key={item.id}>
                                  <span className="font-semibold text-ink">{item.label}:</span> {item.detail}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="mt-2 text-xs text-slate-500">No items confirmed yet.</p>
                          )}
                        </div>
                        <div>
                          <h4 className="text-xs font-bold uppercase tracking-wide text-amber-800">
                            To be confirmed
                          </h4>
                          {unresolvedRequirements.length > 0 ? (
                            <ul className="mt-2 space-y-1.5 text-xs leading-5 text-slate-700">
                              {unresolvedRequirements.map((item) => (
                                <li key={item.id}>
                                  <span className="font-semibold text-ink">{item.label}:</span>{" "}
                                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">
                                    {item.status}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="mt-2 text-xs font-medium text-emerald-700">
                              All extracted fields are confirmed.
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Deliverables Checklist */}
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                        Deliverables Checklist ({deliverablesDoneCount}/{analysis.checklist.length})
                      </h3>
                      {analysis.checklist.length === 0 ? (
                        <p className="mt-2 rounded-xl border border-dashed border-slate-200 p-4 text-sm text-slate-500">
                          No deliverables generated yet.
                        </p>
                      ) : (
                        <ul className="mt-3 space-y-2">
                          {analysis.checklist.map((item, idx) => {
                            const checked = Boolean(checkedDeliverables[idx]);
                            return (
                              <li key={`${idx}-${item}`}>
                                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200/80 bg-white px-3.5 py-3 text-sm transition hover:border-moss/40">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      setCheckedDeliverables((prev) => ({
                                        ...prev,
                                        [idx]: !prev[idx],
                                      }))
                                    }
                                    className="mt-1 h-4 w-4 rounded border-slate-300 accent-moss"
                                  />
                                  <span className={checked ? "text-slate-400 line-through" : "text-ink"}>
                                    {item}
                                  </span>
                                </label>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </div>
                )}

                {/* Tab 3: Client Questions (Interactive Reply Link + Inline Quick Answers) */}
                {activeTab === "questions" && (
                  <div className="mt-5 space-y-5">
                    <ClientReplyPanel
                      briefId={savedBrief?.id}
                      title={analysis.title}
                      problemStatement={analysis.problemStatement}
                      originalRequest={analyzedRequest}
                      questions={analysis.questions}
                      isMerging={isMergingClientReply || analyzing}
                      onAutoMerge={handleAutoMergeClientAnswers}
                    />

                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                        Prioritized Questions for Client ({analysis.questions.length})
                      </h3>
                      {analysis.questions.length === 0 ? (
                        <p className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-800">
                          ✓ No blocking client questions — this brief is ready to kick off.
                        </p>
                      ) : (
                        <div className="mt-3 space-y-3">
                          <ul className="space-y-3">
                            {analysis.questions.map((question, index) => {
                              const priority = priorityLabel(index);
                              const quickChips = suggestQuickAnswers(question);
                              return (
                                <li
                                  key={`${index}-${question}`}
                                  className="space-y-2 rounded-xl border border-slate-200/80 bg-paper/60 p-3.5 text-sm leading-6 text-slate-700"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <span className="text-ink">
                                      <span className="mr-1.5 font-bold text-moss">{index + 1}.</span>
                                      {question}
                                    </span>
                                    <div className="flex shrink-0 items-center gap-1.5">
                                      <span
                                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${priority.className}`}
                                      >
                                        {priority.text}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleDismissQuestion(index)}
                                        title="Dismiss question"
                                        className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                                      >
                                        ✕
                                      </button>
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap gap-1.5">
                                    {quickChips.map((chip) => {
                                      const selected = (clientAnswers[index] ?? "") === chip;
                                      return (
                                        <button
                                          key={chip}
                                          type="button"
                                          onClick={() =>
                                            setClientAnswers((prev) => ({
                                              ...prev,
                                              [index]: prev[index] === chip ? "" : chip,
                                            }))
                                          }
                                          className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                                            selected
                                              ? "border-ink bg-ink text-white"
                                              : "border-slate-200 bg-white text-slate-600 hover:border-moss hover:bg-paper"
                                          }`}
                                        >
                                          {chip}
                                        </button>
                                      );
                                    })}
                                  </div>

                                  <input
                                    type="text"
                                    value={clientAnswers[index] ?? ""}
                                    onChange={(event) =>
                                      setClientAnswers((prev) => ({ ...prev, [index]: event.target.value }))
                                    }
                                    placeholder="Pick a quick answer above or type the client's reply…"
                                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-ink outline-none focus:border-moss"
                                  />
                                </li>
                              );
                            })}
                          </ul>

                          <button
                            type="button"
                            onClick={() => void handleApplyInlineClientAnswers()}
                            disabled={!hasAnyInlineAnswer || analyzing}
                            className="rounded-xl bg-ink px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-moss disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {analyzing ? "Updating brief…" : "Apply answers & update brief"}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Tab 4: Developer Handoff Blueprint */}
                {activeTab === "blueprint" && (
                  <div className="mt-5">
                    <DevBlueprintCard
                      title={analysis.title}
                      problemStatement={analysis.problemStatement}
                      expectedOutput={analysis.expectedOutput}
                      originalRequest={analyzedRequest}
                      requirements={analysis.requirements}
                      checklist={analysis.checklist}
                      questions={analysis.questions}
                      onOpenQuestions={() => setActiveTab("questions")}
                    />
                  </div>
                )}

                {/* Tab 5: Version History & Visual Scope Diff */}
                {activeTab === "history" && (
                  <div className="mt-5">
                    <VersionHistoryPanel
                      versions={versions}
                      currentVersionId={currentVersionId}
                      onRestoreVersion={handleRestoreVersion}
                    />
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}