import type { ReactNode } from "react";

export type HighlightableRequirement = {
  id: string;
  label: string;
  status: "Confirmed" | "Unclear" | "Missing" | string;
  evidence?: string | string[] | null;
};

type HighlightSpan = {
  start: number;
  end: number;
  kind: "confirmed" | "unclear" | "vague";
  reqId?: string;
  label: string;
  status: string;
  priority: number;
};

const VAGUE_FALLBACK_TERMS = [
  "modern",
  "clean",
  "simple",
  "fast",
  "properly",
  "quickly",
  "soon",
  "asap",
  "affordable",
  "reasonable",
  "intuitive",
  "scalable",
  "user-friendly",
  "minimal",
  "professional",
  "next month",
  "next week",
];

function cleanRawQuote(raw: string): string {
  return raw
    .trim()
    .replace(/^["'“”‘’`]+|["'“”‘’`]+$/g, "")
    .trim();
}

function splitQuoteSegments(raw: string): string[] {
  const cleaned = cleanRawQuote(raw);
  if (!cleaned) return [];
  // Split ellipsis-joined quotes ("first part ... second part") so each clause highlights
  return cleaned
    .split(/\s*(?:\.\.\.|…)\s*/)
    .map((part) => cleanRawQuote(part))
    .filter((part) => part.length >= 4);
}

/**
 * Builds a resilient regex that tolerates whitespace/newline differences,
 * curly vs straight quotes, and hyphen vs en/em-dash differences.
 */
function buildResilientQuoteRegex(quote: string): RegExp | null {
  const tokens = quote.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;

  const escapedTokens = tokens.map((token) =>
    token
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/['’‘]/g, "['’‘]")
      .replace(/["“”]/g, '["“”]')
      .replace(/[-–—]/g, "[-–—]"),
  );

  try {
    return new RegExp(escapedTokens.join("\\s+"), "gi");
  } catch {
    return null;
  }
}

export function findHighlightSpans(
  text: string,
  requirements: HighlightableRequirement[],
  options?: { includeVagueFallback?: boolean },
): HighlightSpan[] {
  if (!text) return [];
  const candidates: HighlightSpan[] = [];

  for (const req of requirements) {
    if (!req.evidence || req.status === "Missing") continue;
    const rawList = Array.isArray(req.evidence) ? req.evidence : [req.evidence];
    const kind: "confirmed" | "unclear" = req.status === "Confirmed" ? "confirmed" : "unclear";
    const priority = kind === "confirmed" ? 3 : 2;

    for (const raw of rawList) {
      for (const segment of splitQuoteSegments(raw)) {
        const regex = buildResilientQuoteRegex(segment);
        if (!regex) continue;

        let match: RegExpExecArray | null;
        let matchedAny = false;
        while ((match = regex.exec(text)) !== null) {
          if (match[0].length === 0) break;
          matchedAny = true;
          candidates.push({
            start: match.index,
            end: match.index + match[0].length,
            kind,
            reqId: req.id,
            label: req.label,
            status: req.status,
            priority,
          });
        }

        // Fallback: if a long quote had a minor punctuation mismatch, match its first 6 words
        if (!matchedAny) {
          const words = segment.split(/\s+/).filter((w) => w.length > 0);
          if (words.length >= 6) {
            const core = words.slice(0, 6).join(" ");
            const coreRegex = buildResilientQuoteRegex(core);
            if (coreRegex) {
              const coreMatch = coreRegex.exec(text);
              if (coreMatch && coreMatch[0].length > 0) {
                candidates.push({
                  start: coreMatch.index,
                  end: coreMatch.index + coreMatch[0].length,
                  kind,
                  reqId: req.id,
                  label: req.label,
                  status: req.status,
                  priority,
                });
              }
            }
          }
        }
      }
    }
  }

  if (options?.includeVagueFallback !== false) {
    const vaguePattern = new RegExp(
      `\\b(?:${VAGUE_FALLBACK_TERMS.map((t) => t.replace(/[- ]/g, "[-\\s]+")).join("|")})\\b`,
      "gi",
    );
    let m: RegExpExecArray | null;
    while ((m = vaguePattern.exec(text)) !== null) {
      if (m[0].length === 0) break;
      candidates.push({
        start: m.index,
        end: m.index + m[0].length,
        kind: "vague",
        label: "Vague / subjective wording",
        status: "Unclear",
        priority: 1,
      });
    }
  }

  // Prefer higher priority, then longer spans, then earlier start
  candidates.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const lenDiff = b.end - b.start - (a.end - a.start);
    if (lenDiff !== 0) return lenDiff;
    return a.start - b.start;
  });

  // Greedily select non-overlapping spans
  const accepted: HighlightSpan[] = [];
  for (const span of candidates) {
    const overlaps = accepted.some((existing) => span.start < existing.end && span.end > existing.start);
    if (!overlaps) accepted.push(span);
  }

  return accepted.sort((a, b) => a.start - b.start);
}

export function renderHighlightedClientRequest(params: {
  text: string;
  requirements: HighlightableRequirement[];
  activeRequirementId?: string | null;
  activeQuoteText?: string | null;
  onSelectRequirement?: (reqId: string) => void;
}): { nodes: ReactNode; matchCount: number } {
  const { text, requirements, activeRequirementId, activeQuoteText, onSelectRequirement } = params;
  const spans = findHighlightSpans(text, requirements, { includeVagueFallback: true });
  if (spans.length === 0) {
    return { nodes: text, matchCount: 0 };
  }

  const normalizedActiveQuote = activeQuoteText ? cleanRawQuote(activeQuoteText).toLowerCase() : "";
  const seenReqIds = new Set<string>();
  const nodes: ReactNode[] = [];
  let cursor = 0;

  spans.forEach((span, idx) => {
    if (span.start > cursor) {
      nodes.push(<span key={`plain-${idx}`}>{text.slice(cursor, span.start)}</span>);
    }

    const segmentText = text.slice(span.start, span.end);
    const isFirstAnchor = Boolean(span.reqId && !seenReqIds.has(span.reqId));
    if (span.reqId && isFirstAnchor) seenReqIds.add(span.reqId);

    const isActiveById = Boolean(activeRequirementId && span.reqId === activeRequirementId);
    const isActiveByQuote = Boolean(
      normalizedActiveQuote &&
        (segmentText.toLowerCase().includes(normalizedActiveQuote) ||
          normalizedActiveQuote.includes(segmentText.toLowerCase())),
    );
    const isActive = isActiveById || isActiveByQuote;

    const baseClasses =
      span.kind === "confirmed"
        ? "bg-emerald-200/95 text-emerald-950 border-b-2 border-emerald-500 shadow-[inset_0_-1px_0_rgba(16,185,129,0.28)]"
        : span.kind === "unclear"
          ? "bg-amber-200/95 text-amber-950 border-b-2 border-amber-500 shadow-[inset_0_-1px_0_rgba(245,158,11,0.28)]"
          : "bg-amber-100/90 text-amber-950 border-b-2 border-dashed border-amber-500";

    const activeClasses = isActive
      ? span.kind === "confirmed"
        ? "ring-2 ring-emerald-600 ring-offset-1 bg-emerald-300 font-bold"
        : "ring-2 ring-amber-600 ring-offset-1 bg-amber-300 font-bold"
      : "hover:brightness-95";

    const clickable = Boolean(span.reqId && onSelectRequirement);

    nodes.push(
      <mark
        key={`hl-${span.reqId ?? "vague"}-${idx}`}
        id={isFirstAnchor && span.reqId ? `quote-${span.reqId}` : undefined}
        onClick={clickable && span.reqId ? () => onSelectRequirement?.(span.reqId!) : undefined}
        title={
          clickable
            ? `${span.label} (${span.status}) — click to view requirement`
            : `${span.label} (${span.status})`
        }
        className={`inline rounded-md px-1.5 py-0.5 font-semibold transition-all ${
          clickable ? "cursor-pointer" : ""
        } ${baseClasses} ${activeClasses}`}
      >
        {segmentText}
      </mark>,
    );

    cursor = span.end;
  });

  if (cursor < text.length) {
    nodes.push(<span key="plain-tail">{text.slice(cursor)}</span>);
  }
 
  const requirementMatches = spans.filter((s) => s.kind !== "vague").length;
  return { nodes, matchCount: requirementMatches || spans.length };
}