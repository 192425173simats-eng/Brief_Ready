import type { Brief, BriefAnalysis, BriefState } from "./brief";
import { supabase } from "./supabase";

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || "http://localhost:4000/api").replace(/\/+$/, "");
const healthUrl = apiBaseUrl.endsWith("/api") ? `${apiBaseUrl.slice(0, -4)}/health` : `${apiBaseUrl}/health`;

type ApiErrorPayload = { error?: string; message?: string };

let warmupStarted = false;

/**
 * Quietly wakes up the Render free-tier backend in the background as soon as the app loads
 * so judges do not hit a 30-50s cold-start error on their first click.
 */
export function warmUpBackend(): void {
  if (warmupStarted || typeof window === "undefined") return;
  warmupStarted = true;
  void fetch(healthUrl, { method: "GET", cache: "no-store" }).catch(() => {
    // Ignore background wake-up network errors
  });
}

// Kick off background wake-up immediately when the frontend boots
warmUpBackend();

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function getAccessToken(forceRefresh = false): Promise<string | null> {
  if (!supabase) return null;
  if (forceRefresh) {
    const { data, error } = await supabase.auth.refreshSession();
    if (error) return null;
    return data.session?.access_token ?? null;
  }
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error("Couldn’t verify your sign-in. Please log in again.");
  return data.session?.access_token ?? null;
}

async function executeFetch(path: string, init: RequestInit, token: string | null): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return fetch(`${apiBaseUrl}${path}`, { ...init, headers });
}

function isColdStartStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

async function request<T>(path: string, init: RequestInit = {}, authenticated = true): Promise<T> {
  const method = (init.method || "GET").toUpperCase();
  const canRetryColdStart =
    method === "GET" ||
    path === "/briefs/analyze" ||
    path === "/briefs/analyze-file" ||
    path === "/public/analyze";

  let token = authenticated ? await getAccessToken(false) : null;

  let response: Response;
  try {
    response = await executeFetch(path, init, token);
    if (canRetryColdStart && isColdStartStatus(response.status)) {
      await wait(3000);
      response = await executeFetch(path, init, token);
    }
  } catch {
    if (canRetryColdStart) {
      await wait(3000);
      try {
        response = await executeFetch(path, init, token);
      } catch {
        throw new Error(
          "The server is waking up from idle (free-tier cold start). Please wait a few seconds and try again.",
        );
      }
    } else {
      throw new Error("Couldn’t reach the brief service. Check that the backend is running and try again.");
    }
  }

  if (authenticated && response.status === 401 && supabase) {
    const refreshedToken = await getAccessToken(true);
    if (refreshedToken && refreshedToken !== token) {
      token = refreshedToken;
      try {
        response = await executeFetch(path, init, token);
      } catch {
        throw new Error("Couldn’t reach the brief service. Check that the backend is running and try again.");
      }
    }
  }

  const responseText = await response.text();
  let payload: unknown = {};
  if (responseText) {
    try {
      payload = JSON.parse(responseText);
    } catch {
      payload = { message: responseText };
    }
  }

  if (!response.ok) {
    const details = payload as ApiErrorPayload;
    if (isColdStartStatus(response.status)) {
      throw new Error(
        "The server is waking up from idle. Please wait a few seconds and click again.",
      );
    }
    throw new Error(details.error || details.message || `The request failed (${response.status}). Please try again.`);
  }

  return payload as T;
}

function pickCleanAnalysis(analysis: BriefAnalysis): BriefAnalysis {
  return {
    title: analysis.title,
    problemStatement: analysis.problemStatement,
    expectedOutput: analysis.expectedOutput,
    requirements: analysis.requirements.map((item) => ({
      ...item,
      evidence: Array.isArray(item.evidence) ? item.evidence[0] ?? null : item.evidence,
    })),
    checklist: analysis.checklist,
    questions: analysis.questions,
  };
}

export async function listBriefs(): Promise<Brief[]> {
  const payload = await request<{ briefs: Brief[] }>("/briefs");
  return payload.briefs;
}

export async function getBrief(id: string): Promise<Brief> {
  const payload = await request<{ brief: Brief }>(`/briefs/${encodeURIComponent(id)}`);
  return payload.brief;
}

export async function createBrief(originalRequest: string): Promise<Brief> {
  const payload = await request<{ brief: Brief }>("/briefs", {
    method: "POST",
    body: JSON.stringify({ originalRequest }),
  });
  return payload.brief;
}

export async function analyzeBrief(originalRequest: string): Promise<{ analysis: BriefAnalysis; conversationId: string }> {
  return request<{ analysis: BriefAnalysis; conversationId: string }>("/briefs/analyze", {
    method: "POST",
    body: JSON.stringify({ originalRequest }),
  });
}

export async function analyzeBriefFile(
  file: File,
): Promise<{ originalRequest: string; analysis: BriefAnalysis; conversationId: string; fileName: string }> {
  const formData = new FormData();
  formData.append("file", file);
  return request<{ originalRequest: string; analysis: BriefAnalysis; conversationId: string; fileName: string }>(
    "/briefs/analyze-file",
    {
      method: "POST",
      body: formData,
    },
  );
}

export async function analyzePublicBrief(
  originalRequest: string,
): Promise<{ analysis: BriefAnalysis; state: BriefState; originalRequest: string }> {
  return request<{ analysis: BriefAnalysis; state: BriefState; originalRequest: string }>(
    "/public/analyze",
    {
      method: "POST",
      body: JSON.stringify({ originalRequest }),
    },
    false,
  );
}

export async function saveAnalyzedBrief(
  originalRequest: string,
  analysis: BriefAnalysis,
  conversationId: string,
): Promise<Brief> {
  const payload = await request<{ brief: Brief }>("/briefs/save", {
    method: "POST",
    body: JSON.stringify({ originalRequest, analysis: pickCleanAnalysis(analysis), conversationId }),
  });
  return payload.brief;
}

export async function updateBrief(id: string, originalRequest: string, conversationId?: string): Promise<Brief> {
  const payload = await request<{ brief: Brief }>(`/briefs/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ originalRequest, conversationId }),
  });
  return payload.brief;
}

export async function updateBriefContent(id: string, analysis: BriefAnalysis): Promise<Brief> {
  const payload = await request<{ brief: Brief }>(`/briefs/${encodeURIComponent(id)}/content`, {
    method: "PUT",
    body: JSON.stringify({ analysis: pickCleanAnalysis(analysis) }),
  });
  return payload.brief;
}

export async function submitClientAnswers(
  id: string,
  answers: Array<{ question: string; answer: string }>,
): Promise<Brief> {
  const payload = await request<{ brief: Brief }>(`/briefs/${encodeURIComponent(id)}/answers`, {
    method: "POST",
    body: JSON.stringify({ answers }),
  });
  return payload.brief;
}

export async function downloadBriefMarkdown(id: string, title: string): Promise<void> {
  let token = await getAccessToken(false);
  let response = await executeFetch(`/briefs/${encodeURIComponent(id)}/export`, { method: "GET" }, token);

  if (response.status === 401 && supabase) {
    const refreshed = await getAccessToken(true);
    if (refreshed && refreshed !== token) {
      token = refreshed;
      response = await executeFetch(`/briefs/${encodeURIComponent(id)}/export`, { method: "GET" }, token);
    }
  }

  if (!response.ok) {
    throw new Error("Couldn’t export this brief. Please try again.");
  }

  const blob = await response.blob();
  const url = window.URL.createObjectURL(blob);
  const slug =
    (title || "brief")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 50) || "brief";

  const link = document.createElement("a");
  link.href = url;
  link.download = `${slug}.md`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

export async function deleteBrief(id: string): Promise<void> {
  await request<{ success: boolean }>(`/briefs/${encodeURIComponent(id)}`, { method: "DELETE" });
}