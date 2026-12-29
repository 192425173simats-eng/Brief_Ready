import type { Brief } from "./brief";
import type { ChatMessage, Conversation } from "./chat";

const STORAGE_PREFIX = "briefready_cache_v1:";

let briefsMemory: Brief[] | null = null;
let conversationsMemory: Conversation[] | null = null;
const messagesMemory = new Map<string, ChatMessage[]>();

function readSession<T>(key: string): T | null {
  try {
    const raw = window.sessionStorage.getItem(`${STORAGE_PREFIX}${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeSession(key: string, value: unknown): void {
  try {
    window.sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function getCachedBriefs(): Brief[] | null {
  if (briefsMemory !== null) return briefsMemory;
  const fromSession = readSession<Brief[]>("briefs");
  if (fromSession) briefsMemory = fromSession;
  return briefsMemory;
}

export function setCachedBriefs(briefs: Brief[]): void {
  briefsMemory = briefs;
  writeSession("briefs", briefs);
}

export function getCachedConversations(): Conversation[] | null {
  if (conversationsMemory !== null) return conversationsMemory;
  const fromSession = readSession<Conversation[]>("conversations");
  if (fromSession) conversationsMemory = fromSession;
  return conversationsMemory;
}

export function setCachedConversations(conversations: Conversation[]): void {
  conversationsMemory = conversations;
  writeSession("conversations", conversations);
}

export function getCachedMessages(conversationId: string): ChatMessage[] | null {
  const inMemory = messagesMemory.get(conversationId);
  if (inMemory) return inMemory;
  const fromSession = readSession<ChatMessage[]>(`messages:${conversationId}`);
  if (fromSession) messagesMemory.set(conversationId, fromSession);
  return fromSession;
}

export function setCachedMessages(conversationId: string, messages: ChatMessage[]): void {
  messagesMemory.set(conversationId, messages);
  writeSession(`messages:${conversationId}`, messages);
}

export function removeCachedConversation(conversationId: string): void {
  messagesMemory.delete(conversationId);
  try {
    window.sessionStorage.removeItem(`${STORAGE_PREFIX}messages:${conversationId}`);
  } catch {
    // Ignore storage errors
  }
  if (conversationsMemory) {
    setCachedConversations(conversationsMemory.filter((c) => c.id !== conversationId));
  }
}