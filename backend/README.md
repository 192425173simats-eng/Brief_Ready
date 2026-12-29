# BriefReady Python Backend (FastAPI + NVIDIA NIM)

Drop-in Python replacement for the original Node.js/TypeScript backend.
Preserves all routes, Supabase Auth + RLS, per-user AES-256-GCM encryption, chat history, file uploads, Q&A re-analysis, and Markdown export—using **NVIDIA NIM** instead of Gemini.

## Quick Start (Windows PowerShell)
```powershell
cd backend
Copy-Item .env.example .env
# Edit .env with your SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, DATA_ENCRYPTION_MASTER_KEYS, and NVIDIA_API_KEY

python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 4000 --reload
```

Verify at: `http://localhost:4000/health`
