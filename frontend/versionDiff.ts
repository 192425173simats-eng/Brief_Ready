import type { BriefAnalysis, Requirement, RequirementStatus } from "./brief";

export type BriefVersionSource =
  | "initial"
  | "file_upload"
  | "request_edit"
  | "summary_edit"
  | "client_merge"
  | "restore";

export type BriefVersionSnapshot = {
  id: string;
  versionNumber: number;
  label: string;
  source: BriefVersionSource;
  createdAt: string;
  originalRequest: string;
  analysis: BriefAnalysis;
  clarityScore: number;
};

export type RequirementDiffKind = "resolved" | "added" | "updated" | "removed" | "unchanged";

export type RequirementDiffItem = {
  key: string;
  label: string;
  kind: RequirementDiffKind;
  beforeStatus?: RequirementStatus;
  afterStatus?: RequirementStatus;
  beforeDetail?: string;
  afterDetail?: string;
};

export type BriefVersionDiff = {
  fromVersion: BriefVersionSnapshot;
  toVersion: BriefVersionSnapshot;
  clarityDelta: number;
  confirmedDelta: number;
  openQuestionsDelta: number;
  requirements: RequirementDiffItem[];
  counts: {
    resolved: number;
    added: number;
    updated: number;
    removed: number;
    unchanged: number;
  };
  addedDeliverables: string[];
  removedDeliverables: string[];
  resolvedQuestions: string[];
  addedQuestions: string[];
};

function normalizeKey(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function countConfirmed(requirements: Requirement[]): number {
  return requirements.filter((item) => item.status === "Confirmed").length;
}

export function computeBriefVersionDiff(
  fromVersion: BriefVersionSnapshot,
  toVersion: BriefVersionSnapshot,
): BriefVersionDiff {
  const beforeMap = new Map<string, Requirement>();
  for (const req of fromVersion.analysis.requirements) {
    beforeMap.set(normalizeKey(req.label), req);
  }

  const afterMap = new Map<string, Requirement>();
  for (const req of toVersion.analysis.requirements) {
    afterMap.set(normalizeKey(req.label), req);
  }

  const requirements: RequirementDiffItem[] = [];
  const counts = {
    resolved: 0,
    added: 0,
    updated: 0,
    removed: 0,
    unchanged: 0,
  };

  for (const [key, afterReq] of afterMap.entries()) {
    const beforeReq = beforeMap.get(key);
    if (!beforeReq) {
      counts.added += 1;
      requirements.push({
        key,
        label: afterReq.label,
        kind: "added",
        afterStatus: afterReq.status,
        afterDetail: afterReq.detail,
      });
    } else if (beforeReq.status !== "Confirmed" && afterReq.status === "Confirmed") {
      counts.resolved += 1;
      requirements.push({
        key,
        label: afterReq.label,
        kind: "resolved",
        beforeStatus: beforeReq.status,
        afterStatus: afterReq.status,
        beforeDetail: beforeReq.detail,
        afterDetail: afterReq.detail,
      });
    } else if (
      beforeReq.status !== afterReq.status ||
      normalizeKey(beforeReq.detail) !== normalizeKey(afterReq.detail)
    ) {
      counts.updated += 1;
      requirements.push({
        key,
        label: afterReq.label,
        kind: "updated",
        beforeStatus: beforeReq.status,
        afterStatus: afterReq.status,
        beforeDetail: beforeReq.detail,
        afterDetail: afterReq.detail,
      });
    } else {
      counts.unchanged += 1;
      requirements.push({
        key,
        label: afterReq.label,
        kind: "unchanged",
        beforeStatus: beforeReq.status,
        afterStatus: afterReq.status,
        beforeDetail: beforeReq.detail,
        afterDetail: afterReq.detail,
      });
    }
  }

  for (const [key, beforeReq] of beforeMap.entries()) {
    if (!afterMap.has(key)) {
      counts.removed += 1;
      requirements.push({
        key,
        label: beforeReq.label,
        kind: "removed",
        beforeStatus: beforeReq.status,
        beforeDetail: beforeReq.detail,
      });
    }
  }

  const order: Record<RequirementDiffKind, number> = {
    resolved: 0,
    added: 1,
    updated: 2,
    removed: 3,
    unchanged: 4,
  };
  requirements.sort((a, b) => order[a.kind] - order[b.kind]);

  const beforeChecklistKeys = new Set(fromVersion.analysis.checklist.map(normalizeKey));
  const afterChecklistKeys = new Set(toVersion.analysis.checklist.map(normalizeKey));
  const addedDeliverables = toVersion.analysis.checklist.filter(
    (item) => !beforeChecklistKeys.has(normalizeKey(item)),
  );
  const removedDeliverables = fromVersion.analysis.checklist.filter(
    (item) => !afterChecklistKeys.has(normalizeKey(item)),
  );

  const beforeQuestionKeys = new Set(fromVersion.analysis.questions.map(normalizeKey));
  const afterQuestionKeys = new Set(toVersion.analysis.questions.map(normalizeKey));
  const resolvedQuestions = fromVersion.analysis.questions.filter(
    (q) => !afterQuestionKeys.has(normalizeKey(q)),
  );
  const addedQuestions = toVersion.analysis.questions.filter(
    (q) => !beforeQuestionKeys.has(normalizeKey(q)),
  );

  return {
    fromVersion,
    toVersion,
    clarityDelta: toVersion.clarityScore - fromVersion.clarityScore,
    confirmedDelta:
      countConfirmed(toVersion.analysis.requirements) - countConfirmed(fromVersion.analysis.requirements),
    openQuestionsDelta: toVersion.analysis.questions.length - fromVersion.analysis.questions.length,
    requirements,
    counts,
    addedDeliverables,
    removedDeliverables,
    resolvedQuestions,
    addedQuestions,
  };
}