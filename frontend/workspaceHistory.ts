import type { Brief, BriefAnalysis } from "./brief";
import type { BriefVersionSnapshot } from "./versionDiff";

export const WORKSPACE_HISTORY_EVENT = "briefready:workspace-history-updated";
const MAX_STORED_SESSIONS = 40;

export type WorkspaceChatSession = {
  id: string;
  title: string;
  originalRequest: string;
  analysis: BriefAnalysis;
  conversationId: string;
  savedBrief: Brief | null;
  sourceFileName: string;
  versions: BriefVersionSnapshot[];
  currentVersionId: string | null;
  checkedDeliverables: Record<number, boolean>;
  updatedAt: string;
};

function storageKey(userId: string): string {
  return `briefready:workspace-chats:${userId || "guest"}`;
}

export function loadWorkspaceSessions(userId: string): WorkspaceChatSession[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is WorkspaceChatSession => Boolean(item && typeof item.id === "string" && item.analysis))
      .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  } catch {
    return [];
  }
}

export function getWorkspaceSession(userId: string, sessionId: string): WorkspaceChatSession | null {
  return loadWorkspaceSessions(userId).find((item) => item.id === sessionId) ?? null;
}

export function upsertWorkspaceSession(userId: string, session: WorkspaceChatSession): void {
  if (typeof window === "undefined" || !session.id) return;
  try {
    const existing = loadWorkspaceSessions(userId).filter((item) => item.id !== session.id);
    const next = [session, ...existing].slice(0, MAX_STORED_SESSIONS);
    window.localStorage.setItem(storageKey(userId), JSON.stringify(next));
    window.dispatchEvent(new Event(WORKSPACE_HISTORY_EVENT));
  } catch {
    // Fallback: trim older entries if localStorage quota is tight
    try {
      const existing = loadWorkspaceSessions(userId).filter((item) => item.id !== session.id);
      const trimmed = [session, ...existing].slice(0, 12);
      window.localStorage.setItem(storageKey(userId), JSON.stringify(trimmed));
      window.dispatchEvent(new Event(WORKSPACE_HISTORY_EVENT));
    } catch {
      // Ignore storage errors if blocked
    }
  }
}

export function deleteWorkspaceSession(userId: string, sessionId: string): void {
  if (typeof window === "undefined") return;
  try {
    const next = loadWorkspaceSessions(userId).filter((item) => item.id !== sessionId);
    window.localStorage.setItem(storageKey(userId), JSON.stringify(next));
    window.dispatchEvent(new Event(WORKSPACE_HISTORY_EVENT));
  } catch {
    // Ignore storage errors
  }
}