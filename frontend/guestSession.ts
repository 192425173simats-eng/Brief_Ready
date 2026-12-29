import type { BriefAnalysis, BriefState } from "./brief";

const GUEST_ACTIVE_KEY = "briefready:guest-active";
const GUEST_ID_KEY = "briefready:guest-id";
const GUEST_BRIEF_KEY = "briefready:guest-pending-brief";

export interface GuestSavedBrief {
  originalRequest: string;
  analysis: BriefAnalysis;
  state: BriefState;
  createdAt: string;
}

export function getGuestId(): string {
  try {
    let id = window.localStorage.getItem(GUEST_ID_KEY);
    if (!id) {
      id = typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `guest-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      window.localStorage.setItem(GUEST_ID_KEY, id);
    }
    return id;
  } catch {
    return "guest-fallback";
  }
}

export function isGuestMode(): boolean {
  try {
    return window.localStorage.getItem(GUEST_ACTIVE_KEY) === "true";
  } catch {
    return false;
  }
}

export function enterGuestMode(): void {
  try {
    getGuestId();
    window.localStorage.setItem(GUEST_ACTIVE_KEY, "true");
  } catch {
    // ignore storage errors
  }
}

export function exitGuestMode(): void {
  try {
    window.localStorage.removeItem(GUEST_ACTIVE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getGuestBrief(): GuestSavedBrief | null {
  try {
    const raw = window.localStorage.getItem(GUEST_BRIEF_KEY);
    return raw ? (JSON.parse(raw) as GuestSavedBrief) : null;
  } catch {
    return null;
  }
}

export function saveGuestBrief(entry: GuestSavedBrief): void {
  try {
    window.localStorage.setItem(GUEST_BRIEF_KEY, JSON.stringify(entry));
  } catch {
    // ignore storage errors
  }
}

export function clearGuestBrief(): void {
  try {
    window.localStorage.removeItem(GUEST_BRIEF_KEY);
  } catch {
    // ignore storage errors
  }
}