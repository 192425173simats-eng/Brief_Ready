# BriefReady — Project Brief Review

**BriefReady** turns messy, ambiguous client messages (emails, WhatsApp threads, RFPs, PDFs, or DOCX files) into verified, developer-ready project briefs—separating **Confirmed** scope from **Unclear** wording and **Missing** blockers with exact verbatim proof.

- **Team:** Team Edith (L. Manideep Kumar & R. Asif) — Saveetha Institute of Medical and Technical Sciences
- **Live Frontend (Vercel):** https://brief-ready-omega-five.vercel.app
- **Live Backend API (Render):** https://briefready-zbe7.onrender.com/health

---

## Key Features (Round 3)

- **Sub-5-Second AI Brief Analysis (`backend/app/services/nvidia_service.py`):** Single-shot parallel non-thinking inference on NVIDIA NIM (`nvidia/nemotron-3.5-lightning-30b-a3b`), `<5ms` LRU repeat cache, non-blocking background history persistence, and an automatic `<1ms` verbatim-quoted fallback so analysis never stalls.
- **Mandatory Commercial & Delivery Audits:** Every project automatically checks **Budget & Pricing** and **Submission Date & Launch Timeline** (`Confirmed`, `Unclear`, or `Missing`) and generates blocking client questions whenever either is missing or vague.
- **Negation-Aware Evidence Verification (`backend/app/services/verify_evidence.py`):** Verifies every quote against the client's original text and automatically downgrades `Confirmed` items to `Unclear` if surrounding wording negates or excludes them (e.g., *"we do NOT want a mobile app"*).
- **High-Contrast Resilient Quote Highlighter (`frontend/quoteHighlighter.tsx`):** Highlights all Confirmed (emerald) and Unclear/vague (amber) quotes directly inside the **Client Request** panel—tolerant of line breaks, curly quotes, and dashes—with click-to-jump navigation to each requirement.
- **Live Animated Scope Readiness Bar (`frontend/WorkspacePage.tsx`, `frontend/styles.css`):** Real-time clarity percentage, pulsing `LIVE` status indicator, animated segmented bar, and clickable Confirmed/Unclear/Missing counters.
- **Interactive Client Q&A Reply Link + Auto-Merge (`backend/app/routes/client_reply_routes.py`, `frontend/clientReplyPage.tsx`):** Generates a shareable `/reply/:token` link in `<20ms` (cached `<5ms` reads) with smart quick-reply chips; client answers merge directly back into the brief and recalculate clarity.
- **Developer Handoff Blueprint (`frontend/DevBlueprintCard.tsx`):** Splits work into *Safe to Start Coding Today* vs. *Wait for Client Reply*, maps Suggested Screens/Routes, Core Data Models, Integrations, and Engineering Edge Cases, and provides 1-click **Copy GitHub / Jira Tasks** and **Copy AI Coding Spec**.
- **Version History & Visual Scope Diff (`frontend/VersionHistoryPanel.tsx`, `frontend/versionDiff.ts`):** Tracks `v1 → v2 → v3` revisions and highlights added, resolved, and changed requirements side by side.
- **Domain Scope & Effort Breakdown (`frontend/DomainBreakdownCard.tsx`, `frontend/interpretability.ts`):** Classifies project domain and estimates effort hours with an uncertainty buffer that shrinks as ambiguities are resolved.
- **Workspace UX & Account Isolation (`frontend/App.tsx`, `frontend/workspaceHistory.ts`):** Centered **Try New Sample** random brief picker (6 real-world briefs), 3-dot (`⋮`) Delete menu on every sidebar chat, strict per-account isolation, and automatic Guest-to-Email session migration on sign-in.

---

## Security & Reliability Architecture

- **Application-Layer Encryption at Rest (AES-256-GCM):** Saved briefs and chat transcripts are encrypted by the FastAPI backend using per-user Data Encryption Keys (DEKs) wrapped by a server-held master key (`DATA_ENCRYPTION_MASTER_KEYS`) with authenticated AAD binding (`user_id`, `record_id`, `key_version`) and 5-minute in-memory DEK caching. *(Application-layer encryption at rest protecting Supabase/PostgreSQL storage, not zero-knowledge client-side E2E encryption.)*
- **Server-Side Rate Limiting (`backend/app/services/rate_limit.py`):** Sliding-window IP and user rate limits protect `/api/briefs/analyze`, `/api/briefs/analyze-file`, and `/api/public/analyze` against client-side/Incognito bypasses.
- **Hardened File Upload Guards (`backend/app/services/file_extract_service.py`):** Validates `.pdf`, `.docx`, `.txt`, and `.md` uploads (max 10 MB), rejects corrupted/empty/password-protected/scanned image-only PDFs with clean `400` errors, and truncates oversized text cleanly at 12,000 characters.
- **Render Cold-Start Handling (`frontend/api.ts`):** Pings `/health` automatically on app boot (`warmUpBackend()`) and retries cold-start `502`/`503`/`504` responses seamlessly.

---

## Project Structure

```text
BriefReady/
├── backend/
│   ├── app/
│   │   ├── routes/
│   │   │   ├── brief_routes.py          # Brief analysis, file upload, CRUD & export
│   │   │   ├── client_reply_routes.py   # Instant <20ms Client Q&A links & Auto-Merge
│   │   │   ├── chat_routes.py           # Encrypted chat history routes
│   │   │   └── public_routes.py         # Rate-limited guest trial endpoint
│   │   └── services/
│   │       ├── nvidia_service.py        # Fast parallel NVIDIA NIM + mandatory checks
│   │       ├── verify_evidence.py       # Verbatim & negation-aware verifier
│   │       ├── file_extract_service.py  # Safe PDF/DOCX/TXT/MD extraction
│   │       ├── encryption_service.py    # AES-256-GCM application-layer encryption
│   │       └── rate_limit.py            # Server-side IP/user sliding-window limiter
│   └── tests/
│       └── test_briefready.py           # 14 automated unit & security tests
├── frontend/
│   ├── App.tsx                          # Sidebar navigation, 3-dot delete, guest migration
│   ├── WorkspacePage.tsx                # Main studio, live readiness bar, random sample
│   ├── BriefDetailPage.tsx              # Saved brief editor, proof & version history
│   ├── DevBlueprintCard.tsx             # Developer Handoff Blueprint & spec exports
│   ├── quoteHighlighter.tsx             # Resilient high-contrast quote highlighter
│   ├── clientReplyPage.tsx              # Public /reply/:token client Q&A page
│   ├── DomainBreakdownCard.tsx          # Domain classification & effort estimator
│   ├── VersionHistoryPanel.tsx          # Visual v1->v2 scope diff tracker
│   ├── workspaceHistory.ts              # Account-isolated storage & guest migration
│   ├── api.ts                           # Backend client with cold-start wake-up
│   └── styles.css                       # Theme & live animated readiness bar styles
├── ROUND3_VERIFICATION.md               # Security framing & test verification log
├── BEGINNER_SETUP.md                    # Step-by-step local setup guide
└── README.md