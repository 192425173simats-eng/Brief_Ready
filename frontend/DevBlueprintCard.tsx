import { useMemo, useState } from "react";
import type { Requirement } from "./brief";

export type DevBlueprintCardProps = {
  title: string;
  problemStatement: string;
  expectedOutput: string;
  originalRequest: string;
  requirements: Requirement[];
  checklist: string[];
  questions: string[];
  onOpenQuestions?: () => void;
};

type RouteSpec = {
  path: string;
  purpose: string;
  status: "ready" | "blocked";
};

type IntegrationSpec = {
  name: string;
  note: string;
  status: "ready" | "needs_choice" | "blocked";
};

type BlueprintModel = {
  readyItems: Requirement[];
  blockedItems: Requirement[];
  readinessPct: number;
  routes: RouteSpec[];
  dataModels: string[];
  integrations: IntegrationSpec[];
  edgeCases: string[];
};

function buildDevBlueprint(props: DevBlueprintCardProps): BlueprintModel {
  const readyItems = props.requirements.filter((r) => r.status === "Confirmed");
  const blockedItems = props.requirements.filter((r) => r.status !== "Confirmed");

  const total = props.requirements.length;
  const readinessPct =
    total > 0 ? Math.round((readyItems.length / total) * 100) : props.questions.length === 0 ? 100 : 0;

  const corpus = [
    props.title,
    props.problemStatement,
    props.expectedOutput,
    props.originalRequest,
    ...props.requirements.map((r) => `${r.label} ${r.detail}`),
    ...props.checklist,
  ]
    .join(" ")
    .toLowerCase();

  const blockedCorpus = [
    ...blockedItems.map((r) => `${r.label} ${r.detail}`),
    ...props.questions,
  ]
    .join(" ")
    .toLowerCase();

  const routes: RouteSpec[] = [];
  const dataModels: string[] = [];
  const integrations: IntegrationSpec[] = [];
  const edgeCases: string[] = [];

  const addRoute = (path: string, purpose: string, status: "ready" | "blocked" = "ready") => {
    if (!routes.some((r) => r.path === path)) {
      routes.push({ path, purpose, status });
    }
  };
  const addModel = (name: string) => {
    if (!dataModels.includes(name)) dataModels.push(name);
  };
  const addIntegration = (name: string, note: string, status: IntegrationSpec["status"]) => {
    if (!integrations.some((i) => i.name === name)) {
      integrations.push({ name, note, status });
    }
  };
  const addEdgeCase = (text: string) => {
    if (!edgeCases.includes(text)) edgeCases.push(text);
  };

  addRoute("/", "Primary landing / overview screen", "ready");

  if (/(store|shop|e-?commerce|product|catalog|cart|checkout|sku|skincare|retail|order)/.test(corpus)) {
    addRoute("/products", "Product catalog & detail view", "ready");
    addModel("Product");
  }
  if (/(cart|basket|checkout)/.test(corpus)) {
    addRoute("/cart", "Shopping cart & quantity updates", "ready");
    addRoute("/checkout", "Checkout & payment flow", /(payment|gateway|shipping)/.test(blockedCorpus) ? "blocked" : "ready");
    addModel("CartItem");
  }
  if (/(order|track|tracking|dispatch|delivery)/.test(corpus)) {
    addRoute("/orders/:id", "Customer order status & tracking", /(shipping|courier|track)/.test(blockedCorpus) ? "blocked" : "ready");
    addModel("Order");
  }

  if (/(admin|dashboard|inventory|stock|manage|analytics|report|back.?office)/.test(corpus)) {
    addRoute("/admin", "Admin dashboard & management panel", "ready");
    addModel("AdminUser");
    if (/(stock|inventory|catalog)/.test(corpus)) {
      addRoute("/admin/inventory", "Stock & SKU quantity management", "ready");
      addModel("InventoryLog");
      addEdgeCase("Prevent overselling if stock hits 0 while two users check out at the same time.");
    }
    addEdgeCase("Protect /admin routes with role-based auth so standard users cannot access management controls.");
  }

  if (/(book|booking|appointment|slot|calendar|schedule|class|session|salon|clinic|gym)/.test(corpus)) {
    addRoute("/book", "Slot picker & booking flow", /(duration|buffer|cancel)/.test(blockedCorpus) ? "blocked" : "ready");
    addRoute("/bookings", "Upcoming bookings & reschedule view", "ready");
    addModel("Booking");
    addModel("TimeSlot");
    addEdgeCase("Lock selected time slots during checkout to prevent double-booking.");
  }

  if (/(login|sign.?in|auth|account|user|member|team|role|profile|saas|workspace)/.test(corpus)) {
    addRoute("/login", "User sign-in & session handling", /(auth|login|otp|role)/.test(blockedCorpus) ? "blocked" : "ready");
    addModel("User");
    addIntegration(
      "Authentication",
      /(otp|google|social|sso|role)/.test(blockedCorpus)
        ? "Auth method (OTP / Google / Email) needs client confirmation"
        : "Email / session authentication",
      /(otp|google|social|sso|role)/.test(blockedCorpus) ? "needs_choice" : "ready",
    );
  }

  if (/(upi|card|stripe|razorpay|payment|pay|checkout|subscription|billing|cod|invoice)/.test(corpus)) {
    const gatewayBlocked = /(gateway|razorpay|stripe|cod|cash on delivery|payment)/.test(blockedCorpus);
    addModel("PaymentRecord");
    addIntegration(
      "Payment Gateway (UPI / Cards)",
      gatewayBlocked
        ? "Client confirmed online pay, but exact provider (Razorpay / Stripe / COD) is pending"
        : "Online payment checkout & webhook verification",
      gatewayBlocked ? "needs_choice" : "ready",
    );
    addEdgeCase("Verify payment status server-side via webhook in case the user closes the browser mid-UPI payment.");
  }

  if (/(shipping|courier|delivery|shiprocket|delhivery|logistics)/.test(corpus)) {
    const shipBlocked = /(shipping|courier|partner|delivery|charge|rate)/.test(blockedCorpus);
    addModel("Shipment");
    addIntegration(
      "Shipping / Courier Partner",
      shipBlocked ? "Courier provider & shipping rate rules not finalized yet" : "Automated shipping & tracking sync",
      shipBlocked ? "blocked" : "ready",
    );
  }
  if (/(return|refund|exchange|cancel)/.test(corpus)) {
    const retBlocked = /(return|refund|exchange|cancel|policy)/.test(blockedCorpus);
    addRoute("/returns", "Return & refund request flow", retBlocked ? "blocked" : "ready");
    addEdgeCase("Do not hardcode refund or return eligibility windows until the client signs off on return rules.");
  }

  if (/(email|sms|whatsapp|notification|alert|reminder|chat|message)/.test(corpus)) {
    const notifBlocked = /(whatsapp|sms|email|notification)/.test(blockedCorpus);
    addIntegration(
      "Notifications (Email / WhatsApp / SMS)",
      notifBlocked ? "Confirm preferred customer notification channel" : "Transactional alerts & updates",
      notifBlocked ? "needs_choice" : "ready",
    );
  }

  if (routes.length < 3) {
    addRoute("/workspace", "Core interactive workflow screen", "ready");
    addRoute("/settings", "Configuration & preferences", "ready");
  }
  if (dataModels.length === 0) {
    addModel("User");
    addModel("ProjectItem");
    addModel("ActivityLog");
  }
  if (integrations.length === 0) {
    addIntegration("Core Database & API", "Primary persistence & REST endpoints", "ready");
  }
  if (blockedItems.length > 0) {
    addEdgeCase(
      `Keep ${blockedItems.length} unconfirmed area${blockedItems.length === 1 ? "" : "s"} behind feature flags or TODO stubs until the client replies.`,
    );
  }
  if (edgeCases.length < 2) {
    addEdgeCase("Handle empty, loading, and network-retry states cleanly across mobile and desktop viewports.");
  }

  return {
    readyItems,
    blockedItems,
    readinessPct,
    routes: routes.slice(0, 8),
    dataModels: dataModels.slice(0, 8),
    integrations: integrations.slice(0, 6),
    edgeCases: edgeCases.slice(0, 5),
  };
}

function buildGitHubTasksMarkdown(props: DevBlueprintCardProps, model: BlueprintModel): string {
  const lines: string[] = [
    `# Dev Sprint Tasks — ${props.title || "Project Brief"}`,
    "",
    `> Build Readiness: **${model.readinessPct}%** (${model.readyItems.length} ready to code, ${model.blockedItems.length} waiting on client)`,
    "",
    "## Ready to Build Now",
  ];

  if (model.readyItems.length > 0) {
    model.readyItems.forEach((item) => {
      lines.push(`- [ ] [READY] **${item.label}** — ${item.detail}`);
    });
  } else {
    lines.push("- [ ] [READY] Set up base project scaffold & layout while awaiting client confirmation");
  }

  lines.push("", "## Blocked on Client Reply");
  if (model.blockedItems.length > 0) {
    model.blockedItems.forEach((item) => {
      lines.push(`- [ ] [BLOCKED-ON-CLIENT] (${item.status}) **${item.label}** — ${item.detail}`);
    });
  }
  if (props.questions.length > 0) {
    props.questions.forEach((q, idx) => {
      lines.push(`- [ ] [CLIENT-Q${idx + 1}] ${q}`);
    });
  }
  if (model.blockedItems.length === 0 && props.questions.length === 0) {
    lines.push("- None — all scope items are confirmed.");
  }

  lines.push(
    "",
    "## Screens & Data Models",
    `- **Routes:** ${model.routes.map((r) => `\`${r.path}\``).join(", ")}`,
    `- **Models:** ${model.dataModels.map((m) => `\`${m}\``).join(", ")}`,
  );

  return lines.join("\n");
}

function buildAiCodingSpec(props: DevBlueprintCardProps, model: BlueprintModel): string {
  const lines: string[] = [
    `# Evidence-Verified Engineering Spec: ${props.title || "Project Brief"}`,
    "",
    "## Goal",
    props.problemStatement || props.originalRequest.slice(0, 300),
    "",
    "## Confirmed Scope (Safe to Implement Now)",
  ];

  if (model.readyItems.length > 0) {
    model.readyItems.forEach((item) => {
      lines.push(`- ${item.label}: ${item.detail}`);
    });
  } else {
    lines.push("- Build core layout and placeholder flows only until client confirms requirements.");
  }

  lines.push(
    "",
    "## DO NOT ASSUME / Leave as TODO Stubs (Blocked on Client)",
  );
  if (model.blockedItems.length > 0 || props.questions.length > 0) {
    model.blockedItems.forEach((item) => {
      lines.push(`- [${item.status.toUpperCase()}] ${item.label}: ${item.detail}`);
    });
    props.questions.forEach((q) => {
      lines.push(`- Open Client Question: ${q}`);
    });
  } else {
    lines.push("- None. All requirements are confirmed.");
  }

  lines.push(
    "",
    "## Suggested Architecture",
    `- Routes: ${model.routes.map((r) => `${r.path} (${r.purpose})`).join("; ")}`,
    `- Data Models: ${model.dataModels.join(", ")}`,
    `- Integrations: ${model.integrations.map((i) => `${i.name} [${i.status}]`).join("; ")}`,
    "",
    "## Edge Cases to Handle",
    ...model.edgeCases.map((e) => `- ${e}`),
  );

  return lines.join("\n");
}

export default function DevBlueprintCard(props: DevBlueprintCardProps) {
  const model = useMemo(() => buildDevBlueprint(props), [
    props.title,
    props.problemStatement,
    props.expectedOutput,
    props.originalRequest,
    props.requirements,
    props.checklist,
    props.questions,
  ]);

  const [copiedMode, setCopiedMode] = useState<"" | "tasks" | "spec">("");
  const [previewMode, setPreviewMode] = useState<"" | "tasks" | "spec">("");

  const tasksMarkdown = useMemo(() => buildGitHubTasksMarkdown(props, model), [props, model]);
  const codingSpec = useMemo(() => buildAiCodingSpec(props, model), [props, model]);

  async function handleCopy(mode: "tasks" | "spec") {
    const content = mode === "tasks" ? tasksMarkdown : codingSpec;
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMode(mode);
      window.setTimeout(() => setCopiedMode((curr) => (curr === mode ? "" : curr)), 2200);
    } catch {
      setPreviewMode(mode);
    }
  }

  return (
    <div className="space-y-5">
      {/* Top Clarity Header */}
      <div className="rounded-2xl border border-[#dfe3d7] bg-[#f8f9f5] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl">
            <span className="inline-flex items-center rounded-full bg-[#141e1c] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#d8f06a]">
              Developer Handoff Blueprint
            </span>
            <h3 className="mt-2 text-base font-bold text-[#141e1c]">
              What you can code today vs. what needs client clarity
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Turns this client request into a clear engineering view — separating verified work from blocked areas so
              you never waste time building unapproved features.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-center">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Safe to Start</p>
              <p className="text-lg font-bold text-emerald-900">{model.readyItems.length}</p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-center">
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800">Blocked</p>
              <p className="text-lg font-bold text-amber-950">{model.blockedItems.length}</p>
            </div>
            <div className="rounded-xl border border-[#d4dfd9] bg-white px-3 py-2 text-center">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#2f5d50]">Build Ready</p>
              <p className="text-lg font-bold text-[#141e1c]">{model.readinessPct}%</p>
            </div>
          </div>
        </div>

        <div className="mt-4">
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#e5e8dd]">
            <div
              style={{ width: `${model.readinessPct}%` }}
              className="h-full rounded-full bg-[#2f5d50] transition-all duration-300"
            />
          </div>
        </div>
      </div>

      {/* 2-Column Action Split: Safe to Build Now vs Blocked on Client */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold uppercase tracking-[0.12em] text-emerald-900">
              Safe to Start Coding Today ({model.readyItems.length})
            </h4>
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
              Zero rework risk
            </span>
          </div>

          {model.readyItems.length > 0 ? (
            <ul className="mt-3 space-y-2.5">
              {model.readyItems.map((item) => (
                <li key={item.id} className="rounded-xl border border-emerald-200/70 bg-white p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-bold text-[#141e1c]">{item.label}</p>
                    <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                      Confirmed
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{item.detail}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 rounded-xl border border-dashed border-emerald-200 bg-white/80 p-3 text-xs text-slate-600">
              No fully confirmed requirements yet. Send the client clarification link before writing production code.
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-amber-200/90 bg-amber-50/40 p-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold uppercase tracking-[0.12em] text-amber-950">
              Wait for Client Reply ({model.blockedItems.length})
            </h4>
            {props.onOpenQuestions && props.questions.length > 0 && (
              <button
                type="button"
                onClick={props.onOpenQuestions}
                className="rounded-full border border-amber-300 bg-white px-2.5 py-0.5 text-[10px] font-semibold text-amber-900 transition hover:bg-amber-100"
              >
                Ask client ({props.questions.length}) →
              </button>
            )}
          </div>

          {model.blockedItems.length > 0 ? (
            <ul className="mt-3 space-y-2.5">
              {model.blockedItems.map((item) => (
                <li key={item.id} className="rounded-xl border border-amber-200/80 bg-white p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-bold text-[#141e1c]">{item.label}</p>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        item.status === "Missing"
                          ? "bg-rose-50 text-rose-700"
                          : "bg-amber-100 text-amber-900"
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{item.detail}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 rounded-xl border border-dashed border-emerald-200 bg-white/80 p-3 text-xs font-medium text-emerald-800">
              All extracted requirements are confirmed — nothing is blocking development.
            </p>
          )}
        </div>
      </div>

      {/* 4-Card Technical Architecture Breakdown */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-[#e5e8dd] bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#2f5d50]">
            Suggested Screens &amp; Routes ({model.routes.length})
          </p>
          <div className="mt-3 space-y-2">
            {model.routes.map((route) => (
              <div
                key={route.path}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-[#fafaf8] px-3 py-2"
              >
                <div className="min-w-0">
                  <code className="text-xs font-bold text-[#141e1c]">{route.path}</code>
                  <p className="truncate text-[11px] text-slate-500">{route.purpose}</p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    route.status === "blocked"
                      ? "bg-amber-100 text-amber-900"
                      : "bg-emerald-50 text-emerald-700"
                  }`}
                >
                  {route.status === "blocked" ? "Needs input" : "Ready"}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-2xl border border-[#e5e8dd] bg-white p-4">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#2f5d50]">
              Core Data Models ({model.dataModels.length})
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {model.dataModels.map((entity) => (
                <span
                  key={entity}
                  className="rounded-lg border border-[#dce2d8] bg-[#f6f8f4] px-2.5 py-1 font-mono text-xs font-semibold text-[#141e1c]"
                >
                  {entity}
                </span>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-[#e5e8dd] bg-white p-4">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#2f5d50]">
              Integrations &amp; External APIs ({model.integrations.length})
            </p>
            <div className="mt-3 space-y-2">
              {model.integrations.map((integ) => (
                <div key={integ.name} className="rounded-xl border border-slate-100 bg-[#fafaf8] px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#141e1c]">{integ.name}</p>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        integ.status === "ready"
                          ? "bg-emerald-50 text-emerald-700"
                          : integ.status === "needs_choice"
                            ? "bg-amber-100 text-amber-900"
                            : "bg-rose-50 text-rose-700"
                      }`}
                    >
                      {integ.status === "ready"
                        ? "Ready"
                        : integ.status === "needs_choice"
                          ? "Pick provider"
                          : "Blocked"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-600">{integ.note}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Edge Cases to Watch */}
      <div className="rounded-2xl border border-[#e5e8dd] bg-white p-4">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#2f5d50]">
          Engineering Edge Cases to Watch ({model.edgeCases.length})
        </p>
        <ul className="mt-2.5 space-y-1.5">
          {model.edgeCases.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2 text-xs leading-relaxed text-slate-700">
              <span className="mt-0.5 font-bold text-[#2f5d50]">•</span>
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* 1-Click Developer Exports */}
      <div className="rounded-2xl border border-[#dfe3d7] bg-[#f8f9f5] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-[#141e1c]">1-Click Developer Handoff Exports</p>
            <p className="text-[11px] text-slate-600">
              Copy clean sprint tickets or an evidence-locked coding spec for Cursor / Copilot.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy("tasks")}
              className="rounded-xl bg-[#141e1c] px-3.5 py-2 text-xs font-semibold text-[#d8f06a] transition hover:bg-[#1f2e2b]"
            >
              {copiedMode === "tasks" ? "Copied GitHub Tasks ✓" : "Copy GitHub / Jira Tasks"}
            </button>
            <button
              type="button"
              onClick={() => void handleCopy("spec")}
              className="rounded-xl border border-[#2f5d50] bg-white px-3.5 py-2 text-xs font-semibold text-[#2f5d50] transition hover:bg-[#eef5f1]"
            >
              {copiedMode === "spec" ? "Copied AI Coding Spec ✓" : "Copy AI Coding Spec"}
            </button>
            <button
              type="button"
              onClick={() => setPreviewMode((curr) => (curr === "" ? "tasks" : curr === "tasks" ? "spec" : ""))}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              {previewMode === "" ? "Preview" : previewMode === "tasks" ? "Preview Spec" : "Hide Preview"}
            </button>
          </div>
        </div>

        {previewMode !== "" && (
          <pre className="mt-3 max-h-64 overflow-auto rounded-xl border border-[#dfe3d7] bg-[#141e1c] p-3.5 font-mono text-[11px] leading-relaxed text-[#eef2e6] whitespace-pre-wrap">
            {previewMode === "tasks" ? tasksMarkdown : codingSpec}
          </pre>
        )}
      </div>
    </div>
  );
}