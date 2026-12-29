# BriefReady: Beginner Setup Guide (VS Code)

Follow these steps in order to run BriefReady on your computer. The project has three main folders:
- `frontend/` — React + Vite website
- `backend/` — Python FastAPI server + NVIDIA NIM AI pipeline
- `database/` — SQL migration files to run in Supabase

## 1. Install Required Tools

1. Install **Python 3.11 or newer** (check "Add Python to PATH" during installation).
2. Install **Node.js 22.12 or newer** (includes `npm`).
3. Open **VS Code**, click **File → Open Folder…**, and select the `BriefReady` folder.

## 2. Set Up Supabase

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** in your Supabase dashboard and run each SQL file inside `database/migrations/` in order (`001` through `009`).
3. Go to **Authentication → URL Configuration**, set **Site URL** to `http://localhost:5173`, and add `http://localhost:5173/**` under **Redirect URLs**.
4. Copy your **Project URL** and **Publishable Key** from **Project Settings → API**.

## 3. Configure & Run the Backend

Open a terminal in VS Code and run:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

Generate a 32-byte encryption key:

```powershell
python -c "import os, base64; print(base64.b64encode(os.urandom(32)).decode())"
```

Open `backend/.env` and set:
- `SUPABASE_URL` — your Supabase project URL
- `SUPABASE_PUBLISHABLE_KEY` — your Supabase publishable key
- `DATA_ENCRYPTION_MASTER_KEYS` — `{"v1":"PASTE_GENERATED_KEY_HERE"}`
- `DATA_ENCRYPTION_ACTIVE_KEY_VERSION` — `v1`
- `NVIDIA_API_KEY` — your NVIDIA NIM API key from [build.nvidia.com](https://build.nvidia.com)
- `NVIDIA_MODEL` — `nvidia/nemotron-3.5-lightning-30b-a3b`
- `CLIENT_ORIGIN` — `http://localhost:5173`

Start the backend server:

```powershell
uvicorn app.main:app --reload --host 127.0.0.1 --port 4000
```

Visit `http://localhost:4000/health` to confirm you see `{"status":"ok"}`.

## 4. Configure & Run the Frontend

Open a **second** terminal in VS Code and run:

```powershell
cd frontend
npm ci
Copy-Item .env.example .env
```

Open `frontend/.env` and set:
- `VITE_SUPABASE_URL` — your Supabase project URL
- `VITE_SUPABASE_PUBLISHABLE_KEY` — your Supabase publishable key
- `VITE_API_BASE_URL` — `http://localhost:4000/api`

Start the frontend:

```powershell
npm run dev
```

Open `http://localhost:5173` in your browser—you're ready to go!