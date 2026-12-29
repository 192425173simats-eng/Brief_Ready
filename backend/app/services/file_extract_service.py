import io
import re
from fastapi import HTTPException, UploadFile
from docx import Document
from pypdf import PdfReader

MAX_FILE_BYTES = 10 * 1024 * 1024
MAX_ANALYSIS_CHARS = 12000
ALLOWED_EXTENSIONS = (".pdf", ".docx", ".txt", ".md")


def _clean_and_truncate(text: str) -> str:
    cleaned = re.sub(r"\r\n?", "\n", text)
    cleaned = re.sub(r"[ \t]+", " ", cleaned)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    if len(cleaned) <= MAX_ANALYSIS_CHARS:
        return cleaned

    # Trim cleanly at a sentence or newline boundary to avoid cutting mid-word
    cutoff = cleaned[:MAX_ANALYSIS_CHARS]
    last_break = max(cutoff.rfind("\n"), cutoff.rfind(". "))
    if last_break > MAX_ANALYSIS_CHARS * 0.7:
        cutoff = cutoff[: last_break + 1].strip()
    return f"{cutoff}\n\n[Truncated to first {MAX_ANALYSIS_CHARS:,} characters for reliable analysis.]"


async def extract_text_from_uploaded_file(file: UploadFile) -> str:
    filename = (file.filename or "").strip().lower()
    if not filename or not filename.endswith(ALLOWED_EXTENSIONS):
        raise HTTPException(
            status_code=400,
            detail="Unsupported file type. Please upload a .pdf, .docx, .txt, or .md file.",
        )

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(data) > MAX_FILE_BYTES:
        raise HTTPException(status_code=400, detail="File is too large. Please upload a file under 10 MB.")

    try:
        if filename.endswith((".txt", ".md")):
            text = data.decode("utf-8", errors="replace").strip()
        elif filename.endswith(".docx"):
            doc = Document(io.BytesIO(data))
            paragraphs = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
            table_cells = [
                cell.text.strip()
                for table in doc.tables
                for row in table.rows
                for cell in row.cells
                if cell.text.strip()
            ]
            text = "\n".join(paragraphs + table_cells).strip()
        else:  # .pdf
            reader = PdfReader(io.BytesIO(data))
            if getattr(reader, "is_encrypted", False):
                raise HTTPException(
                    status_code=400,
                    detail="This PDF is password-protected. Please upload an unlocked PDF or paste the text directly.",
                )
            page_texts = [(page.extract_text() or "").strip() for page in reader.pages]
            text = "\n".join(part for part in page_texts if part).strip()
            if len(reader.pages) > 0 and len(text) < 8:
                raise HTTPException(
                    status_code=400,
                    detail="This PDF appears to be a scanned image with no selectable text. Please paste the text directly or upload a text-based PDF/DOCX.",
                )
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            status_code=400,
            detail="We couldn't read this file—it may be corrupted or not a valid document. Please try re-exporting or pasting the text.",
        )

    if len(text) < 8:
        raise HTTPException(
            status_code=400,
            detail="The uploaded file does not contain enough readable text (minimum 8 characters).",
        )
    return _clean_and_truncate(text)