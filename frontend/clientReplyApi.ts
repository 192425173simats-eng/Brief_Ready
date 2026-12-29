const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || "http://localhost:4000/api").replace(/\/+$/, "");

export type ClientAnswerItem = {
  question: string;
  answer: string;
};

export type ClientReplyLinkStatus = "pending" | "submitted" | "merged";

export type ClientReplyLink = {
  token: string;
  briefId?: string | null;
  title: string;
  problemStatement: string;
  questions: string[];
  questionOptions: string[][];
  senderName?: string | null;
  status: ClientReplyLinkStatus;
  clientName?: string | null;
  answers: ClientAnswerItem[];
  extraNotes: string;
  createdAt?: string | null;
  expiresAt?: string | null;
  submittedAt?: string | null;
  mergedAt?: string | null;
};

export type CreateClientReplyInput = {
  briefId?: string;
  title: string;
  problemStatement: string;
  originalRequest: string;
  questions: string[];
  questionOptions?: string[][];
  senderName?: string;
};

export type ClientReplyStatusResponse = {
  link: ClientReplyLink;
  mergedRequest: string | null;
};

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}${path}`, { ...init, headers });
  } catch {
    throw new Error("Couldn’t reach the BriefReady server. Make sure the backend is running and try again.");
  }

  const text = await response.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = {};
    }
  }

  if (!response.ok) {
    const errPayload = data as { error?: string; detail?: string; message?: string };
    throw new Error(errPayload.error || errPayload.detail || errPayload.message || "Request failed. Please try again.");
  }

  return data as T;
}

export async function createClientReplyLink(input: CreateClientReplyInput): Promise<ClientReplyLink> {
  const data = await requestJson<{ link: ClientReplyLink }>("/client-links", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return data.link;
}

export async function getClientReplyLink(token: string): Promise<ClientReplyLink> {
  const data = await requestJson<{ link: ClientReplyLink }>(`/client-links/${encodeURIComponent(token)}`);
  return data.link;
}

export async function submitClientReply(
  token: string,
  payload: { clientName?: string; answers: ClientAnswerItem[]; extraNotes?: string },
): Promise<{ link: ClientReplyLink; answeredCount: number }> {
  return requestJson<{ link: ClientReplyLink; answeredCount: number }>(
    `/client-links/${encodeURIComponent(token)}/submit`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function getClientReplyStatus(token: string): Promise<ClientReplyStatusResponse> {
  return requestJson<ClientReplyStatusResponse>(`/client-links/${encodeURIComponent(token)}/status`);
}

export async function markClientReplyMerged(token: string): Promise<ClientReplyLink> {
  const data = await requestJson<{ link: ClientReplyLink }>(
    `/client-links/${encodeURIComponent(token)}/mark-merged`,
    { method: "POST" },
  );
  return data.link;
}

export function buildClientReplyUrl(token: string): string {
  return `${window.location.origin}/reply/${encodeURIComponent(token)}`;
}

export function buildMergedRequestFallback(originalRequest: string, link: ClientReplyLink): string {
  const base = originalRequest.trim();
  const label = (link.clientName || "Client").trim() || "Client";
  const lines = link.answers
    .filter((item) => item.question.trim() && item.answer.trim())
    .map((item, index) => `${index + 1}. ${item.question.trim()} -> ${item.answer.trim()}`);
  if (link.extraNotes.trim()) {
    lines.push(`Additional client notes: ${link.extraNotes.trim()}`);
  }
  if (lines.length === 0) return base;
  return `${base}\n\nClient clarification replies (${label}):\n${lines.join("\n")}`;
}