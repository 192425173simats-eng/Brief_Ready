import type { Brief } from "./brief";

export type ExportableBrief = Pick<
  Brief,
  "title" | "problemStatement" | "expectedOutput" | "originalRequest" | "requirements" | "checklist" | "questions"
> & {
  state?: Brief["state"];
};

function formatEvidence(evidence: Brief["requirements"][number]["evidence"]): string {
  if (!evidence) return "";
  return Array.isArray(evidence) ? evidence.join("; ") : evidence;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function slugifyTitle(title: string): string {
  const cleaned = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return cleaned || "project-brief";
}

function triggerDownload(content: string, fileName: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatBriefAsPlainText(brief: ExportableBrief, checkedItems: Record<number, boolean> = {}): string {
  const confirmed = brief.requirements.filter((item) => item.status === "Confirmed");
  const unresolved = brief.requirements.filter((item) => item.status !== "Confirmed");

  return [
    brief.title || "Untitled Project Brief",
    brief.state ? `Status: ${brief.state}` : "",
    "",
    "PROBLEM STATEMENT",
    brief.problemStatement,
    "",
    "EXPECTED OUTPUT",
    brief.expectedOutput,
    "",
    "CONFIRMED DETAILS",
    ...(confirmed.length
      ? confirmed.map((item) => {
          const ev = formatEvidence(item.evidence);
          return `- ${item.label}: ${item.detail}${ev ? ` (Evidence: "${ev}")` : ""}`;
        })
      : ["- To be confirmed"]),
    "",
    "UNRESOLVED ITEMS (TO BE CONFIRMED)",
    ...(unresolved.length
      ? unresolved.map((item) => {
          const ev = formatEvidence(item.evidence);
          return `- ${item.label} [${item.status} — To be confirmed]: ${item.detail}${ev ? ` (Quoted: "${ev}")` : ""}`;
        })
      : ["- None"]),
    "",
    "DELIVERABLES CHECKLIST",
    ...(brief.checklist.length
      ? brief.checklist.map((item, idx) => `${idx + 1}. [${checkedItems[idx] ? "x" : " "}] ${item}`)
      : ["- To be confirmed"]),
    "",
    "QUESTIONS FOR THE CLIENT (PRIORITIZED)",
    ...(brief.questions.length
      ? brief.questions.map((q, idx) => `${idx + 1}. ${q}`)
      : ["- No follow-up questions needed."]),
    "",
    "ORIGINAL CLIENT REQUEST",
    brief.originalRequest,
  ]
    .filter((line, index) => !(index === 1 && line === ""))
    .join("\n");
}

export function formatClientQuestions(brief: ExportableBrief): string {
  return [
    `Hi, thanks for sharing your request for "${brief.title || "this project"}".`,
    "Before we begin, could you please clarify the following points?",
    "",
    ...(brief.questions.length
      ? brief.questions.map((q, idx) => `${idx + 1}. ${q}`)
      : ["No open questions — everything needed to start is confirmed."]),
  ].join("\n");
}

export function formatBriefAsMarkdown(brief: ExportableBrief, checkedItems: Record<number, boolean> = {}): string {
  const confirmed = brief.requirements.filter((item) => item.status === "Confirmed");
  const unresolved = brief.requirements.filter((item) => item.status !== "Confirmed");

  return [
    `# ${brief.title || "Untitled Project Brief"}`,
    brief.state ? `\n**Status:** ${brief.state}` : "",
    "",
    "## Problem Statement",
    brief.problemStatement,
    "",
    "## Expected Output",
    brief.expectedOutput,
    "",
    "## Confirmed Details",
    ...(confirmed.length
      ? confirmed.map((item) => {
          const ev = formatEvidence(item.evidence);
          return `- **${item.label}:** ${item.detail}${ev ? ` *(Evidence: "${ev}")*` : ""}`; }) : ["- To be confirmed"]), "", "## Unresolved Items (To Be Confirmed)", ...(unresolved.length ? unresolved.map((item) => { const ev = formatEvidence(item.evidence); return `- **${item.label}** \`${item.status}\`: ${item.detail}${ev ? ` *(Quoted: "${ev}")*` : ""}`;
        })
      : ["- None"]),
    "",
    "## Deliverables Checklist",
    ...(brief.checklist.length
      ? brief.checklist.map((item, idx) => `- [${checkedItems[idx] ? "x" : " "}] ${item}`)
      : ["- [ ] To be confirmed"]),
    "",
    "## Prioritized Questions for the Client",
    ...(brief.questions.length
      ? brief.questions.map((q, idx) => `${idx + 1}. ${q}`)
      : ["- No follow-up questions needed."]),
    "",
    "## Original Client Request",
    ...brief.originalRequest.split("\n").map((line) => `> ${line}`),
  ].join("\n");
}

function buildPrintableHtml(brief: ExportableBrief, checkedItems: Record<number, boolean> = {}): string {
  const confirmed = brief.requirements.filter((item) => item.status === "Confirmed");
  const unresolved = brief.requirements.filter((item) => item.status !== "Confirmed");

  const renderReqList = (items: Brief["requirements"], emptyText: string) =>
    items.length
      ? `<ul>${items
          .map((item) => {
            const ev = formatEvidence(item.evidence);
            return `<li><strong>${escapeHtml(item.label)}</strong> (${escapeHtml(item.status)}): ${escapeHtml(item.detail)}${
              ev ? `<br/><span class="muted">Quoted: &ldquo;${escapeHtml(ev)}&rdquo;</span>` : ""
            }</li>`;
          })
          .join("")}</ul>`
      : `<p class="muted">${escapeHtml(emptyText)}</p>`;

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(brief.title || "Project Brief")}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #1e293b; line-height: 1.6; max-width: 780px; margin: 32px auto; padding: 0 24px; }
    h1 { font-size: 24px; margin: 0 0 6px; color: #0f172a; }
    h2 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.08em; color: #4f46e5; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin: 24px 0 10px; }
    p, li { font-size: 13.5px; margin: 6px 0; }
    ul, ol { padding-left: 20px; }
    .badge { display: inline-block; font-size: 12px; font-weight: 600; padding: 3px 10px; border-radius: 999px; background: #f1f5f9; color: #334155; margin-bottom: 14px; }
    .muted { color: #64748b; font-size: 12.5px; }
    blockquote { margin: 8px 0; padding: 12px 16px; background: #f8fafc; border-left: 3px solid #6366f1; white-space: pre-wrap; font-size: 13px; }
    @media print { body { margin: 0; max-width: none; } }
  </style>
</head>
<body>
  <h1>${escapeHtml(brief.title || "Untitled Project Brief")}</h1>
  ${brief.state ? `<div class="badge">${escapeHtml(brief.state)}</div>` : ""}  <h2>Problem Statement</h2> <p>${escapeHtml(brief.problemStatement).replaceAll("\n", "<br/>")}</p>  <h2>Expected Output</h2> <p>${escapeHtml(brief.expectedOutput).replaceAll("\n", "<br/>")}</p>  <h2>Confirmed Details</h2> ${renderReqList(confirmed, "To be confirmed")}  <h2>Unresolved Items (To Be Confirmed)</h2> ${renderReqList(unresolved, "All extracted fields are confirmed.")}  <h2>Deliverables Checklist</h2> ${ brief.checklist.length ? `<ul>${brief.checklist
          .map((item, idx) => `<li>${checkedItems[idx] ? "&#9745;" : "&#9744;"} ${escapeHtml(item)}</li>`)
          .join("")}</ul>`
      : `<p class="muted">To be confirmed</p>`
  }

  <h2>Prioritized Questions for the Client</h2>
  ${
    brief.questions.length
      ? `<ol>${brief.questions.map((q) => `<li>${escapeHtml(q)}</li>`).join("")}</ol>`
      : `<p class="muted">No follow-up questions needed.</p>`
  }

  <h2>Original Client Request</h2>
  <blockquote>${escapeHtml(brief.originalRequest)}</blockquote>
</body>
</html>`;
}

export function exportBriefAsMarkdown(brief: ExportableBrief, checkedItems: Record<number, boolean> = {}): void {
  triggerDownload(formatBriefAsMarkdown(brief, checkedItems), `${slugifyTitle(brief.title)}.md`, "text/markdown;charset=utf-8");
}

export function exportBriefAsText(brief: ExportableBrief, checkedItems: Record<number, boolean> = {}): void {
  triggerDownload(formatBriefAsPlainText(brief, checkedItems), `${slugifyTitle(brief.title)}.txt`, "text/plain;charset=utf-8");
}

export function exportBriefAsJson(brief: ExportableBrief, checkedItems: Record<number, boolean> = {}): void {
  const payload = {
    ...brief,
    checklistWithStatus: brief.checklist.map((item, idx) => ({ item, completed: Boolean(checkedItems[idx]) })),
    exportedAt: new Date().toISOString(),
  };
  triggerDownload(JSON.stringify(payload, null, 2), `${slugifyTitle(brief.title)}.json`, "application/json;charset=utf-8");
}

export function exportBriefAsWord(brief: ExportableBrief, checkedItems: Record<number, boolean> = {}): void {
  const html = buildPrintableHtml(brief, checkedItems);
  triggerDownload(`\ufeff${html}`, `${slugifyTitle(brief.title)}.doc`, "application/msword;charset=utf-8");
}

export function exportBriefAsPdf(brief: ExportableBrief, checkedItems: Record<number, boolean> = {}): void {
  const html = buildPrintableHtml(brief, checkedItems);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const printWindow = window.open(url, "_blank", "width=900,height=700");
  if (!printWindow) {
    URL.revokeObjectURL(url);
    window.alert("Please allow pop-ups in your browser to save this brief as PDF.");
    return;
  }
  printWindow.addEventListener("load", () => {
    printWindow.focus();
    printWindow.print();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  });
}