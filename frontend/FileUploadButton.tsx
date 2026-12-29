import { useRef, useState, type ChangeEvent } from "react";
import { analyzeBriefFile } from "./api";

export type FileAnalysisResult = Awaited<ReturnType<typeof analyzeBriefFile>>;

type FileUploadButtonProps = {
  disabled?: boolean;
  onAnalyzed: (result: FileAnalysisResult) => void;
  onError: (message: string) => void;
};

const ACCEPTED_TYPES = ".pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp";
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export default function FileUploadButton({ disabled = false, onAnalyzed, onError }: FileUploadButtonProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (file.size > MAX_FILE_SIZE_BYTES) {
      onError("File is too large. Please upload a file under 10 MB.");
      return;
    }

    setUploading(true);
    onError("");
    try {
      const result = await analyzeBriefFile(file);
      onAnalyzed(result);
    } catch (problem) {
      onError(problem instanceof Error ? problem.message : "Couldn’t analyze that file. Please try again.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED_TYPES}
        onChange={(event) => void handleFileChange(event)}
        className="hidden"
        aria-label="Upload client project file"
      />
      <button
        type="button"
        disabled={disabled || uploading}
        onClick={() => inputRef.current?.click()}
        className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-ink transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {uploading && (
          <span
            className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-violet-700"
            aria-hidden="true"
          />
        )}
        {uploading ? "Reading file…" : "Upload file"}
      </button>
    </>
  );
}