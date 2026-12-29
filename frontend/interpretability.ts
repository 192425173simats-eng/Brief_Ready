import type { Brief, Requirement } from "./brief";

export type RequirementProof = Record<string, any>;

export type DomainId =
  | "booking"
  | "ecommerce"
  | "saas"
  | "mobile"
  | "ai"
  | "agency"
  | "general";

export type DomainProfileSummary = {
  id: DomainId;
  label: string;
  tagline: string;
  confidence: "High" | "Medium" | "General";
};

export type EffortPhaseItem = {
  id: "ui" | "backend" | "domain_qa" | "buffer";
  label: string;
  percent: number;
  hoursRange: string;
  notes: string;
  tone: "ink" | "moss" | "blue" | "amber";
};

export type DomainRiskDriver = {
  id: string;
  severity: "High" | "Medium" | "Low";
  title: string;
  reason: string;
};

export type DomainCoverage = {
  coveredTopics: string[];
  missingTopics: string[];
};

export type InterpretabilityReport = {
  clarityScore: number;
  riskLevel: "Low" | "Medium" | "High";
  effortBand: string;
  totalHoursRange: string;
  uncertaintyBufferPercent: number;
  domain: DomainProfileSummary;
  effortBreakdown: EffortPhaseItem[];
  domainRiskDrivers: DomainRiskDriver[];
  domainCoverage: DomainCoverage;
};

type DomainRuleConfig = {
  id: DomainId;
  label: string;
  tagline: string;
  keywords: RegExp[];
  baseHours: { min: number; max: number };
  phaseWeights: { ui: number; backend: number; domainQa: number };
  phaseNotes: { ui: string; backend: string; domainQa: string };
  criticalChecks: Array<{
    id: string;
    topic: string;
    pattern: RegExp;
    severity: "High" | "Medium";
    reason: string;
  }>;
};

const DOMAIN_CONFIGS: DomainRuleConfig[] = [
  {
    id: "booking",
    label: "Booking & Scheduling",
    tagline: "Slot availability, reservations, payments & cancellation rules",
    keywords: [
      /\b(booking|book|appointment|schedule|scheduling|class times|reserve|reservation|slot|coach|salon|clinic|calendar)\b/i,
    ],
    baseHours: { min: 70, max: 110 },
    phaseWeights: { ui: 0.34, backend: 0.42, domainQa: 0.24 },
    phaseNotes: {
      ui: "Class/slot calendar views, booking flow, coach & client dashboards",
      backend: "Availability engine, payment gateway webhooks, reminder triggers",
      domainQa: "Double-booking locks, timezone/DST handling, cancellation & no-show rules",
    },
    criticalChecks: [
      {
        id: "booking-payment",
        topic: "Payment Gateway",
        pattern: /\b(stripe|razorpay|paypal|cashfree|upi|pay at venue|pay-at-venue|free booking)\b/i,
        severity: "High",
        reason: "Unpicked payment gateway or settlement timing directly impacts checkout & webhook architecture.",
      },
      {
        id: "booking-cancel",
        topic: "Cancellation Policy",
        pattern: /\b(cancel|cancellation|reschedul|refund|no-show|hours? before|hours? prior)\b/i,
        severity: "High",
        reason: "Undefined cancellation/rescheduling windows create billing disputes and extra edge-case logic.",
      },
      {
        id: "booking-reminders",
        topic: "Reminder Channels",
        pattern: /\b(whatsapp|sms|email reminder|reminder|notification)\b/i,
        severity: "Medium",
        reason: "Reminder channels (Email vs. SMS/WhatsApp) require separate third-party APIs and opt-in flows.",
      },
      {
        id: "booking-slots",
        topic: "Slot Duration & Buffers",
        pattern: /\b(duration|buffer|interval|minutes?|30 ?min|45 ?min|60 ?min|capacity|spot)\b/i,
        severity: "Medium",
        reason: "Class duration, buffer gaps, and max capacity govern how the scheduling engine computes open slots.",
      },
    ],
  },
  {
    id: "ecommerce",
    label: "E-Commerce",
    tagline: "Storefront catalog, cart, UPI/card checkout, inventory & shipping",
    keywords: [
      /\b(e-?commerce|online store|shop|cart|checkout|sku|inventory|shipping|order tracking|products?|storefront|upi)\b/i,
    ],
    baseHours: { min: 100, max: 160 },
    phaseWeights: { ui: 0.32, backend: 0.44, domainQa: 0.24 },
    phaseNotes: {
      ui: "Product catalog, filters, cart drawer, checkout & order tracking UI",
      backend: "Payment gateway (UPI/cards), stock management, admin orders & shipping API",
      domainQa: "Stock race conditions, failed-payment retries, GST invoicing & return flows",
    },
    criticalChecks: [
      {
        id: "ecom-shipping",
        topic: "Shipping & Logistics",
        pattern: /\b(shiprocket|delhivery|bluedart|fedex|dhl|flat rate|courier|shipping partner|pickup)\b/i,
        severity: "High",
        reason: "Live courier API integration vs. flat-rate manual shipping changes backend scope significantly.",
      },
      {
        id: "ecom-returns",
        topic: "Returns & Refunds",
        pattern: /\b(return|refund|exchange|replacement|non-returnable|7-?day|14-?day)\b/i,
        severity: "Medium",
        reason: "Return and refund rules shape checkout disclosures, order states, and admin approval workflows.",
      },
      {
        id: "ecom-payment",
        topic: "Checkout & Payments",
        pattern: /\b(upi|razorpay|stripe|cod|cash on delivery|card|netbanking|payment)\b/i,
        severity: "High",
        reason: "Supporting UPI, cards, and/or COD requires different payment reconciliation and fraud checks.",
      },
      {
        id: "ecom-inventory",
        topic: "Inventory & Variants",
        pattern: /\b(stock|inventory|variant|size|sku|admin dashboard)\b/i,
        severity: "Medium",
        reason: "Variant SKUs and real-time stock sync add database schema and admin panel complexity.",
      },
    ],
  },
  {
    id: "saas",
    label: "SaaS & Web App",
    tagline: "Multi-tenant workspaces, roles, reporting & integrations",
    keywords: [
      /\b(saas|dashboard|workspace|roles?|rbac|multi-?tenant|subscription|billing|sso|slack|export reports?|team)\b/i,
    ],
    baseHours: { min: 110, max: 175 },
    phaseWeights: { ui: 0.32, backend: 0.46, domainQa: 0.22 },
    phaseNotes: {
      ui: "Workspace views, role-aware navigation, interactive tables & exports",
      backend: "Multi-tenant auth/RBAC, billing/tiers, webhooks & third-party integrations",
      domainQa: "Tenant data isolation, permission boundary tests & audit logging",
    },
    criticalChecks: [
      {
        id: "saas-rbac",
        topic: "Roles & Permissions",
        pattern: /\b(role|admin|manager|member|viewer|rbac|permission)\b/i,
        severity: "High",
        reason: "Unclear workspace role hierarchies create authorization rework across every API endpoint.",
      },
      {
        id: "saas-billing",
        topic: "Pricing & Billing Tiers",
        pattern: /\b(pricing|tier|plan|stripe billing|subscription|free trial|seat)\b/i,
        severity: "High",
        reason: "Seat-based vs. feature-gated plans determine entitlement checks and billing webhook flows.",
      },
      {
        id: "saas-sso",
        topic: "Authentication & SSO",
        pattern: /\b(sso|saml|oauth|google login|magic link|email login|2fa)\b/i,
        severity: "Medium",
        reason: "Enterprise SSO/SAML adds dedicated identity provider setup beyond standard login.",
      },
      {
        id: "saas-integrations",
        topic: "External Integrations",
        pattern: /\b(slack|jira|webhook|zapier|email notification|api|export)\b/i,
        severity: "Medium",
        reason: "Each third-party integration needs OAuth token refresh, retry queues, and rate-limit handling.",
      },
    ],
  },
  {
    id: "mobile",
    label: "Mobile App",
    tagline: "iOS/Android delivery, push notifications & store release",
    keywords: [
      /\b(mobile app|ios|android|react native|flutter|push notification|play store|app store|delivery app|campus)\b/i,
    ],
    baseHours: { min: 115, max: 180 },
    phaseWeights: { ui: 0.38, backend: 0.36, domainQa: 0.26 },
    phaseNotes: {
      ui: "Mobile navigation, responsive screens, gestures & offline states",
      backend: "Mobile APIs, push notification service (FCM/APNs) & live order/status updates",
      domainQa: "iOS & Android device matrix testing, store compliance & release packaging",
    },
    criticalChecks: [
      {
        id: "mobile-platforms",
        topic: "iOS vs. Android Target",
        pattern: /\b(android only|ios only|both ios and android|react native|flutter|cross-platform)\b/i,
        severity: "High",
        reason: "Undecided iOS vs. Android launch scope can increase QA and store-submission effort by 30–40%.",
      },
      {
        id: "mobile-push",
        topic: "Push Notifications",
        pattern: /\b(push notification|fcm|apns|realtime|real-time|alert)\b/i,
        severity: "Medium",
        reason: "Push notifications require device token management, background handling, and permission prompts.",
      },
      {
        id: "mobile-offline",
        topic: "Offline & Low-Network Mode",
        pattern: /\b(offline|cache|low network|sync)\b/i,
        severity: "Medium",
        reason: "Offline queueing and conflict resolution add client-side storage complexity.",
      },
    ],
  },
  {
    id: "ai",
    label: "AI / Automation",
    tagline: "LLM workflows, retrieval grounding, guardrails & escalation",
    keywords: [
      /\b(ai|llm|chatbot|assistant|rag|hallucination|help docs|zendesk|automation|prompt|agent|nlp)\b/i,
    ],
    baseHours: { min: 85, max: 140 },
    phaseWeights: { ui: 0.26, backend: 0.48, domainQa: 0.26 },
    phaseNotes: {
      ui: "Chat/assistant UX, citation display, feedback & human handoff triggers",
      backend: "Document ingestion, retrieval pipeline, model orchestration & ticket escalation API",
      domainQa: "Evaluation test set, hallucination guardrails, latency & data retention controls",
    },
    criticalChecks: [
      {
        id: "ai-accuracy",
        topic: "Accuracy & Eval Targets",
        pattern: /\b(accuracy|eval|benchmark|precision|hallucination|citation|grounding)\b/i,
        severity: "High",
        reason: "Without measurable accuracy targets or eval sets, AI quality sign-off becomes subjective.",
      },
      {
        id: "ai-retention",
        topic: "Data Privacy & Retention",
        pattern: /\b(retention|pii|privacy|gdpr|encrypt|delete|compliance|logging)\b/i,
        severity: "High",
        reason: "Conversation logging and PII retention rules must be locked before production deployment.",
      },
      {
        id: "ai-handoff",
        topic: "Human Escalation Flow",
        pattern: /\b(escalat|zendesk|freshdesk|human|handoff|ticket|fallback)\b/i,
        severity: "Medium",
        reason: "Clear confidence thresholds and ticket payload fields are required for smooth human handoff.",
      },
    ],
  },
  {
    id: "agency",
    label: "Agency / Portfolio",
    tagline: "Brand storytelling, case studies, SEO & lead capture",
    keywords: [
      /\b(portfolio|agency|studio|redesign|case stud|brochure|landing page|seo|copywriting|showcase|marketing site)\b/i,
    ],
    baseHours: { min: 45, max: 80 },
    phaseWeights: { ui: 0.52, backend: 0.2, domainQa: 0.28 },
    phaseNotes: {
      ui: "Visual direction, responsive layouts, case study templates & motion polish",
      backend: "CMS setup, inquiry form delivery, spam protection & analytics",
      domainQa: "Technical SEO, Lighthouse performance, cross-browser & copy/asset QA",
    },
    criticalChecks: [
      {
        id: "agency-copy",
        topic: "Copywriting & Brand Assets",
        pattern: /\b(copywriting|copy is ready|brand guideline|figma|assets|photos|images)\b/i,
        severity: "High",
        reason: "Incomplete copy or missing high-res case study assets are the #1 cause of launch delays.",
      },
      {
        id: "agency-cms",
        topic: "CMS & Editing Needs",
        pattern: /\b(cms|sanity|contentful|strapi|wordpress|webflow|edit content)\b/i,
        severity: "Medium",
        reason: "Deciding between static pages vs. a headless CMS directly changes setup and training effort.",
      },
      {
        id: "agency-seo",
        topic: "SEO & Analytics Targets",
        pattern: /\b(seo|google|analytics|sitemap|meta|search rank)\b/i,
        severity: "Medium",
        reason: "SEO migration redirects and metadata structure must be planned before launch.",
      },
    ],
  },
];

const GENERAL_CONFIG: DomainRuleConfig = {
  id: "general",
  label: "Custom Web Application",
  tagline: "Tailored software scope, integrations & acceptance criteria",
  keywords: [],
  baseHours: { min: 75, max: 120 },
  phaseWeights: { ui: 0.36, backend: 0.42, domainQa: 0.22 },
  phaseNotes: {
    ui: "Core screens, forms, responsive layouts & interactive states",
    backend: "API endpoints, database schema, auth & external integrations",
    domainQa: "Edge-case testing, validation rules & deployment readiness",
  },
  criticalChecks: [
    {
      id: "gen-auth",
      topic: "User Access & Roles",
      pattern: /\b(login|auth|user|admin|role|guest)\b/i,
      severity: "Medium",
      reason: "Clarifying who accesses the system prevents late authentication rework.",
    },
    {
      id: "gen-timeline",
      topic: "Launch Timeline",
      pattern: /\b(week|month|deadline|launch|milestone|date|asap)\b/i,
      severity: "Medium",
      reason: "A concrete target launch window determines MVP vs. Phase 2 scoping.",
    },
  ],
};

function detectDomain(text: string): { config: DomainRuleConfig; confidence: "High" | "Medium" | "General" } {
  let bestConfig: DomainRuleConfig = GENERAL_CONFIG;
  let bestScore = 0;

  for (const config of DOMAIN_CONFIGS) {
    let score = 0;
    for (const regex of config.keywords) {
      const globalRegex = new RegExp(regex.source, "gi");
      const matches = text.match(globalRegex);
      if (matches) score += matches.length;
    }
    if (score > bestScore) {
      bestScore = score;
      bestConfig = config;
    }
  }

  if (bestScore >= 3) return { config: bestConfig, confidence: "High" };
  if (bestScore >= 1) return { config: bestConfig, confidence: "Medium" };
  return { config: GENERAL_CONFIG, confidence: "General" };
}

function roundTo5(value: number): number {
  return Math.max(5, Math.round(value / 5) * 5);
}

function formatEffortBand(minHours: number, maxHours: number): string {
  const minWeeks = Math.max(1, Math.round(minHours / 30));
  const maxWeeks = Math.max(minWeeks + 1, Math.round(maxHours / 28));
  if (maxWeeks <= 2) return `Small (${minWeeks}–${maxWeeks} wks)`;
  if (maxWeeks <= 5) return `Medium (${minWeeks}–${maxWeeks} wks)`;
  return `Large (${minWeeks}–${maxWeeks} wks)`;
}

function buildCombinedScopeText(
  originalRequest: string,
  requirements: Requirement[],
  checklist: string[],
): string {
  const confirmedText = requirements
    .filter((r) => r.status === "Confirmed")
    .map((r) => `${r.label} ${r.detail}`)
    .join(" ");
  return `${originalRequest} ${confirmedText} ${checklist.join(" ")}`;
}

export function buildInterpretabilityReport(
  input: Pick<Brief, "originalRequest" | "requirements" | "checklist" | "questions">,
): InterpretabilityReport {
  const requirements = input.requirements ?? [];
  const checklist = input.checklist ?? [];
  const questions = input.questions ?? [];

  const totalReqs = requirements.length;
  const confirmedCount = requirements.filter((r) => r.status === "Confirmed").length;
  const unclearCount = requirements.filter((r) => r.status === "Unclear").length;
  const missingCount = requirements.filter((r) => r.status === "Missing").length;

  const verifiedEvidenceCount = requirements.filter((r) => { if (!r.evidence) return false; return Array.isArray(r.evidence) ? r.evidence.some((e) => e.trim().length > 0) : r.evidence.trim().length > 0; }).length;
  const requestWordCount = (input.originalRequest || "").trim().split(/\s+/).filter(Boolean).length;
  let rawClarity = 0;
  if (totalReqs === 0 || (confirmedCount === 0 && verifiedEvidenceCount === 0) || (confirmedCount === 0 && requestWordCount < 6)) { rawClarity = 0; } else if (confirmedCount === 0) { rawClarity = Math.min(15, Math.round(((unclearCount * 0.15) / totalReqs) * 100)); } else { rawClarity = Math.round(((confirmedCount + unclearCount * 0.35) / totalReqs) * 100); }
  const clarityScore = Math.max(0, Math.min(100, rawClarity));

  const { config, confidence } = detectDomain(
    `${input.originalRequest} ${requirements.map((r) => r.label).join(" ")}`,
  );

  // Domain-critical coverage & risk drivers
  const confirmedScopeText = buildCombinedScopeText(input.originalRequest, requirements, checklist);
  const coveredTopics: string[] = [];
  const missingTopics: string[] = [];
  const domainRiskDrivers: DomainRiskDriver[] = [];

  for (const check of config.criticalChecks) {
    const mentionedInConfirmed = check.pattern.test(confirmedScopeText);
    const flaggedMissingOrUnclear = requirements.some(
      (r) =>
        r.status !== "Confirmed" &&
        (check.pattern.test(r.label) || check.pattern.test(r.detail)),
    );

    if (mentionedInConfirmed && !flaggedMissingOrUnclear) {
      coveredTopics.push(check.topic);
    } else {
      missingTopics.push(check.topic);
      domainRiskDrivers.push({
        id: check.id,
        severity: check.severity,
        title: `${check.topic} not finalized`,
        reason: check.reason,
      });
    }
  }

  // Add a general risk driver if multiple questions remain open
  if (questions.length >= 4 && domainRiskDrivers.length < 4) {
    domainRiskDrivers.push({
      id: "open-questions-risk",
      severity: "Medium",
      title: `${questions.length} open client questions remaining`,
      reason: "Quoting before resolving open client questions can lead to unexpected scope revisions during delivery.",
    });
  }

  // Risk level factoring in both clarity and domain high-severity drivers
  const highSeverityCount = domainRiskDrivers.filter((d) => d.severity === "High").length;
  let riskLevel: "Low" | "Medium" | "High" = "Low";
  if (clarityScore < 50 || missingCount >= 3 || (highSeverityCount >= 2 && clarityScore < 75)) {
    riskLevel = "High";
  } else if (clarityScore < 80 || missingCount >= 1 || unclearCount >= 2 || highSeverityCount >= 1) {
    riskLevel = "Medium";
  }

  // Domain-weighted effort calculation
  const scopeScale = 1 + Math.max(0, totalReqs - 5) * 0.08 + Math.max(0, checklist.length - 4) * 0.05;
  const baseMin = config.baseHours.min * scopeScale;
  const baseMax = config.baseHours.max * scopeScale;

  // Uncertainty buffer grows with missing/unclear requirements & shrinks live when resolved
  const uncertaintyBufferPercent = Math.min(
    35,
    Math.max(4, missingCount * 6 + unclearCount * 3 + Math.min(questions.length, 5) * 1),
  );

  const nonBufferShare = 100 - uncertaintyBufferPercent;
  const uiPct = Math.round(nonBufferShare * config.phaseWeights.ui);
  const backendPct = Math.round(nonBufferShare * config.phaseWeights.backend);
  const domainQaPct = Math.max(5, nonBufferShare - uiPct - backendPct);

  const totalMin = roundTo5(baseMin * (1 + uncertaintyBufferPercent / 100));
  const totalMax = roundTo5(baseMax * (1 + uncertaintyBufferPercent / 100));

  const effortBreakdown: EffortPhaseItem[] = [
    {
      id: "ui",
      label: "Core UI & User Flows",
      percent: uiPct,
      hoursRange: `${roundTo5((totalMin * uiPct) / 100)}–${roundTo5((totalMax * uiPct) / 100)} hrs`,
      notes: config.phaseNotes.ui,
      tone: "ink",
    },
    {
      id: "backend",
      label: "Backend & Integrations",
      percent: backendPct,
      hoursRange: `${roundTo5((totalMin * backendPct) / 100)}–${roundTo5((totalMax * backendPct) / 100)} hrs`,
      notes: config.phaseNotes.backend,
      tone: "moss",
    },
    {
      id: "domain_qa",
      label: `${config.label.split(" ")[0]} Edge Cases & QA`,
      percent: domainQaPct,
      hoursRange: `${roundTo5((totalMin * domainQaPct) / 100)}–${roundTo5((totalMax * domainQaPct) / 100)} hrs`,
      notes: config.phaseNotes.domainQa,
      tone: "blue",
    },
    {
      id: "buffer",
      label: "Scope Uncertainty Buffer",
      percent: uncertaintyBufferPercent,
      hoursRange: `${roundTo5((totalMin * uncertaintyBufferPercent) / 100)}–${roundTo5((totalMax * uncertaintyBufferPercent) / 100)} hrs`,
      notes:
        missingCount + unclearCount > 0
          ? `Driven by ${missingCount} missing and ${unclearCount} unclear items—shrinks automatically as you confirm scope.`
          : "Minimal contingency buffer—all key requirements are confirmed.",
      tone: "amber",
    },
  ];

  return {
    clarityScore,
    riskLevel,
    effortBand: formatEffortBand(totalMin, totalMax),
    totalHoursRange: `${totalMin}–${totalMax} hrs`,
    uncertaintyBufferPercent,
    domain: {
      id: config.id,
      label: config.label,
      tagline: config.tagline,
      confidence,
    },
    effortBreakdown,
    domainRiskDrivers,
    domainCoverage: {
      coveredTopics,
      missingTopics,
    },
  };
}