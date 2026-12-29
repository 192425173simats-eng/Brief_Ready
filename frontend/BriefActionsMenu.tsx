import { useEffect, useRef, useState } from "react";
import {
  exportBriefAsJson,
  exportBriefAsMarkdown,
  exportBriefAsPdf,
  exportBriefAsText,
  exportBriefAsWord,
  formatBriefAsPlainText,
  formatClientQuestions,
  type ExportableBrief,
} from "./briefExport";

type OpenMenu = "edit" | "copy" | "download" | null;

type BriefActionsMenuProps = {
  brief: ExportableBrief;
  checkedItems?: Record<number, boolean>;
  onEditBrief?: () => void;
  onEditRequest?: () => void;
  onDelete?: () => void;
  deleting?: boolean;
};

export default function BriefActionsMenu({
  brief,
  checkedItems = {},
  onEditBrief,
  onEditRequest,
  onDelete,
  deleting = false,
}: BriefActionsMenuProps) {
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [copyFeedback, setCopyFeedback] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpenMenu(null);
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  function toggleMenu(menu: Exclude<OpenMenu, null>) {
    setOpenMenu((current) => (current === menu ? null : menu));
  }

  async function handleCopy(text: string, label: string) {
    setOpenMenu(null);
    try {
      await navigator.clipboard.writeText(text);
      setCopyFeedback(label);
    } catch {
      setCopyFeedback("Copy failed");
    }
    window.setTimeout(() => setCopyFeedback(""), 2200);
  }

  const hasEditOptions = Boolean(onEditBrief || onEditRequest);

  return (
    <div ref={containerRef} className="flex flex-wrap items-center gap-2">
      {/* Edit dropdown */}
      {hasEditOptions && (
        <div className="relative">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={openMenu === "edit"}
            onClick={() => toggleMenu("edit")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-ink shadow-xs transition hover:bg-slate-50"
          >
            Edit
            <span className="text-[10px] text-slate-400" aria-hidden="true">▾</span>
          </button>

          {openMenu === "edit" && (
            <div
              role="menu"
              className="absolute right-0 z-30 mt-2 w-48 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10"
            >
              {onEditBrief && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpenMenu(null);
                    onEditBrief();
                  }}
                  className="flex w-full flex-col rounded-lg px-3 py-2 text-left transition hover:bg-blue-50"
                >
                  <span className="text-xs font-semibold text-ink">Edit brief</span>
                  <span className="text-[11px] text-slate-500">Title, summary, checklist &amp; Qs</span>
                </button>
              )}
              {onEditRequest && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpenMenu(null);
                    onEditRequest();
                  }}
                  className="flex w-full flex-col rounded-lg px-3 py-2 text-left transition hover:bg-blue-50"
                >
                  <span className="text-xs font-semibold text-ink">Edit request</span>
                  <span className="text-[11px] text-slate-500">Update source &amp; re-analyze</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Copy dropdown */}
      <div className="relative">
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={openMenu === "copy"}
          onClick={() => toggleMenu("copy")}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold shadow-xs transition ${
            copyFeedback
              ? "border-blue-600 bg-blue-600 text-white hover:bg-blue-700"
              : "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100"
          }`}
        >
          {copyFeedback || "Copy"}
          <span className={`text-[10px] ${copyFeedback ? "text-blue-100" : "text-blue-500"}`} aria-hidden="true">▾</span>
        </button>

        {openMenu === "copy" && (
          <div
            role="menu"
            className="absolute right-0 z-30 mt-2 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => void handleCopy(formatBriefAsPlainText(brief, checkedItems), "Brief copied ✓")}
              className="flex w-full flex-col rounded-lg px-3 py-2 text-left transition hover:bg-blue-50"
            >
              <span className="text-xs font-semibold text-ink">Copy brief</span>
              <span className="text-[11px] text-slate-500">Full brief, checklist &amp; quotes</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={brief.questions.length === 0}
              onClick={() => void handleCopy(formatClientQuestions(brief), "Questions copied ✓")}
              className="flex w-full flex-col rounded-lg px-3 py-2 text-left transition hover:bg-blue-50 disabled:opacity-50"
            >
              <span className="text-xs font-semibold text-ink">Copy client questions</span>
              <span className="text-[11px] text-slate-500">
                {brief.questions.length > 0
                  ? `${brief.questions.length} prioritized questions`
                  : "No open questions"}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Download dropdown */}
      <div className="relative">
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={openMenu === "download"}
          onClick={() => toggleMenu("download")}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-ink shadow-xs transition hover:bg-slate-50"
        >
          Download
          <span className="text-[10px] text-slate-400" aria-hidden="true">▾</span>
        </button>

        {openMenu === "download" && (
          <div
            role="menu"
            className="absolute right-0 z-30 mt-2 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenMenu(null);
                exportBriefAsPdf(brief, checkedItems);
              }}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left transition hover:bg-violet-50"
            >
              <div>
                <span className="block text-xs font-semibold text-ink">PDF document</span>
                <span className="text-[11px] text-slate-500">Print-ready layout</span>
              </div>
              <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">.pdf</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenMenu(null);
                exportBriefAsWord(brief, checkedItems);
              }}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left transition hover:bg-violet-50"
            >
              <div>
                <span className="block text-xs font-semibold text-ink">Word document</span>
                <span className="text-[11px] text-slate-500">Microsoft Word &amp; Docs</span>
              </div>
              <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">.doc</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenMenu(null);
                exportBriefAsMarkdown(brief, checkedItems);
              }}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left transition hover:bg-violet-50"
            >
              <div>
                <span className="block text-xs font-semibold text-ink">Markdown</span>
                <span className="text-[11px] text-slate-500">Notion, GitHub, Obsidian</span>
              </div>
              <span className="rounded bg-violet-50 px-1.5 py-0.5 text-[10px] font-bold text-violet-700">.md</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenMenu(null);
                exportBriefAsText(brief, checkedItems);
              }}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left transition hover:bg-violet-50"
            >
              <div>
                <span className="block text-xs font-semibold text-ink">Plain text</span>
                <span className="text-[11px] text-slate-500">Email &amp; chat friendly</span>
              </div>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">.txt</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenMenu(null);
                exportBriefAsJson(brief, checkedItems);
              }}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left transition hover:bg-violet-50"
            >
              <div>
                <span className="block text-xs font-semibold text-ink">Structured JSON</span>
                <span className="text-[11px] text-slate-500">Developer / tool export</span>
              </div>
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">.json</span>
            </button>
          </div>
        )}
      </div>

      {/* Delete kept separate to prevent accidental clicks */}
      {onDelete && (
        <button
          type="button"
          disabled={deleting}
          onClick={onDelete}
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
        >
          {deleting ? "Deleting…" : "Delete"}
        </button>
      )}
    </div>
  );
}