import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import {
  BrowserRouter,
  Link,
  NavLink,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import type { Session, User } from "@supabase/supabase-js";
import { deleteBrief, listBriefs } from "./api";
import type { Brief } from "./brief";
import {
  GUEST_AUTH_CHANGE_EVENT,
  isGuestSignedOut,
  saveGuestSessionBackup,
  setGuestSignedOut,
  supabase,
} from "./supabase";
import {
  WORKSPACE_HISTORY_EVENT,
  deleteWorkspaceSession,
  loadWorkspaceSessions,
  type WorkspaceChatSession,
} from "./workspaceHistory";
import BrandLogo from "./BrandLogo";
import LiveWorkspaceBackground from "./LiveWorkspaceBackground";

const DashboardPage = lazy(() => import("./DashboardPage"));
const NewBriefPage = lazy(() => import("./NewBriefPage"));
const BriefDetailPage = lazy(() => import("./BriefDetailPage"));
const LoginPage = lazy(() => import("./LoginPage"));
const ChatPage = lazy(() => import("./ChatPage"));
const WorkspacePage = lazy(() => import("./WorkspacePage"));
const GuestTryPage = lazy(() => import("./GuestTryPage"));
const ClientReplyPage = lazy(() => import("./clientReplyPage"));

type SidebarChatItem = {
  key: string;
  title: string;
  updatedAt: string;
  to: string;
  isActive: boolean;
  sessionId?: string;
  briefId?: string;
};

function FullPageLoading() {
  return (
    <main className="grid min-h-screen place-items-center text-sm text-slate-500">
      <span className="inline-flex items-center gap-3">
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-moss" />
        Restoring your session…
      </span>
    </main>
  );
}

function AppLayout({ user }: { user: User }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const [localSessions, setLocalSessions] = useState<WorkspaceChatSession[]>(() =>
    loadWorkspaceSessions(user.id),
  );
  const [savedBriefs, setSavedBriefs] = useState<Brief[]>([]);
  const [showFilter, setShowFilter] = useState(false);
  const [filterText, setFilterText] = useState("");
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const isGuest = Boolean(user.is_anonymous);

  useEffect(() => {
    let active = true;
    const syncLocal = () => {
      if (active) setLocalSessions(loadWorkspaceSessions(user.id));
    };

    syncLocal();
    listBriefs()
      .then((briefs) => {
        if (active) setSavedBriefs(briefs);
      })
      .catch(() => {
        // Non-blocking: local analyzed sessions still show in the sidebar
      });

    window.addEventListener(WORKSPACE_HISTORY_EVENT, syncLocal);
    window.addEventListener("storage", syncLocal);
    return () => {
      active = false;
      window.removeEventListener(WORKSPACE_HISTORY_EVENT, syncLocal);
      window.removeEventListener("storage", syncLocal);
    };
  }, [user.id]);

  useEffect(() => {
    if (!openMenuKey) return;
    const closeMenu = () => setOpenMenuKey(null);
    window.addEventListener("click", closeMenu);
    return () => window.removeEventListener("click", closeMenu);
  }, [openMenuKey]);

  const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const activeSessionParam = location.pathname === "/chat" ? searchParams.get("session") : null;
  const activeBriefParam = location.pathname === "/chat" ? searchParams.get("brief") : null;
  const isNewAnalysisActive = location.pathname === "/chat" && !activeSessionParam && !activeBriefParam;

  const sidebarChats = useMemo<SidebarChatItem[]>(() => {
    const items: SidebarChatItem[] = [];
    const seenBriefIds = new Set<string>();

    for (const item of localSessions) {
      if (item.savedBrief?.id) seenBriefIds.add(item.savedBrief.id);
      items.push({
        key: `session:${item.id}`,
        title: item.title || item.analysis.title || "Untitled brief",
        updatedAt: item.updatedAt,
        to: `/chat?session=${encodeURIComponent(item.id)}`,
        isActive: activeSessionParam === item.id,
        sessionId: item.id,
        briefId: item.savedBrief?.id,
      });
    }

    for (const brief of savedBriefs) {
      if (seenBriefIds.has(brief.id)) continue;
      items.push({
        key: `brief:${brief.id}`,
        title: brief.title || "Untitled brief",
        updatedAt: brief.updatedAt || brief.createdAt || "",
        to: `/chat?brief=${encodeURIComponent(brief.id)}`,
        isActive: activeBriefParam === brief.id,
        briefId: brief.id,
      });
    }

    items.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));

    const q = filterText.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => item.title.toLowerCase().includes(q));
  }, [localSessions, savedBriefs, activeSessionParam, activeBriefParam, filterText]);

  async function handleDeleteSidebarChat(chat: SidebarChatItem) {
    if (deletingKey) return;
    setDeletingKey(chat.key);
    setOpenMenuKey(null);
    try {
      if (chat.sessionId) {
        deleteWorkspaceSession(user.id, chat.sessionId);
        setLocalSessions((prev) => prev.filter((item) => item.id !== chat.sessionId));
      }
      if (chat.briefId) {
        try {
          await deleteBrief(chat.briefId);
        } catch {
          // Non-blocking if brief was already deleted or guest-only
        }
        setSavedBriefs((prev) => prev.filter((item) => item.id !== chat.briefId));
      }
      if (chat.isActive) {
        navigate("/chat", { replace: true });
      }
    } finally {
      setDeletingKey(null);
    }
  }

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError("");
    try {
      if (!supabase) throw new Error("Sign-out is unavailable because Supabase is not configured.");
      const { data: currentData } = await supabase.auth.getSession();
      if (currentData.session?.user?.is_anonymous) {
        // Do NOT call supabase.auth.signOut() for guest accounts because that revokes the
        // anonymous refresh token on Supabase's server and permanently loses previous history.
        saveGuestSessionBackup(currentData.session);
        setGuestSignedOut(true);
        navigate("/", { replace: true });
        return;
      }
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (error) throw error;
      navigate("/", { replace: true });
    } catch {
      setSignOutError("We couldn’t sign you out. Check your connection and try again.");
    } finally {
      setSigningOut(false);
    }
  }

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `rounded-xl px-3 py-2.5 text-sm font-medium transition ${
      isActive ? "bg-[#eff2ec] text-ink" : "text-slate-500 hover:bg-slate-50 hover:text-ink"
    }`;

  return (
    <div className="relative isolate min-h-screen bg-paper text-ink md:flex">
      <LiveWorkspaceBackground />
      <aside className="relative z-10 flex w-full flex-col border-b border-black/5 bg-white/90 px-5 py-4 backdrop-blur-xl md:fixed md:inset-y-0 md:w-64 md:border-b-0 md:border-r md:px-5 md:py-6">
        <Link to="/dashboard" className="inline-flex items-center px-1">
          <BrandLogo />
        </Link>

        <p className="mt-8 hidden px-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400 md:block">
          Workspace
        </p>

        <nav className="mt-3 flex gap-2 md:flex-col" aria-label="Main navigation">
          <Link
            to="/chat"
            className={`rounded-xl px-3 py-2.5 text-sm font-medium transition ${
              isNewAnalysisActive ? "bg-[#eff2ec] text-ink" : "text-slate-600 hover:bg-slate-50 hover:text-ink"
            }`}
          >
            <span className="mr-3" aria-hidden="true">＋</span>New analysis
          </Link>
          <NavLink to="/dashboard" className={linkClass}>
            <span className="mr-3" aria-hidden="true">▦</span>Saved briefs
          </NavLink>
        </nav>

        {/* Recent Brief Chats List (replaces Chat history nav link) */}
        <div className="mt-6 hidden min-h-0 flex-1 flex-col md:flex">
          <div className="flex items-center justify-between px-2 pb-2">
            <span className="text-xs font-medium text-slate-500">All</span>
            <button
              type="button"
              onClick={() => {
                setShowFilter((prev) => !prev);
                if (showFilter) setFilterText("");
              }}
              aria-label="Filter recent briefs"
              title="Filter briefs"
              className={`rounded-lg p-1 transition ${
                showFilter || filterText
                  ? "bg-[#eff2ec] text-ink"
                  : "text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              }`}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 4h18l-7 8v6l-4 2v-8L3 4z" />
              </svg>
            </button>
          </div>

          {showFilter && (
            <div className="mb-2 px-1">
              <input
                type="search"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Search briefs…"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-ink outline-none focus:border-moss"
              />
            </div>
          )}

          <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1">
            {sidebarChats.length === 0 ? (
              <p className="px-2 py-2 text-xs text-slate-400">
                {filterText ? "No matching briefs." : "Analyzed briefs appear here."}
              </p>
            ) : (
              sidebarChats.map((chat) => {
                const menuOpen = openMenuKey === chat.key;
                const isDeleting = deletingKey === chat.key;
                return (
                  <div
                    key={chat.key}
                    className={`group relative flex items-center rounded-full transition ${
                      chat.isActive
                        ? "bg-[#eff2ec] font-semibold text-ink"
                        : "font-normal text-slate-700 hover:bg-slate-100/80 hover:text-ink"
                    }`}
                  >
                    <Link
                      to={chat.to}
                      title={chat.title}
                      className="min-w-0 flex-1 truncate py-2 pl-3 pr-1 text-[13.5px]"
                    >
                      {chat.title}
                    </Link>
                    <button
                      type="button"
                      aria-label={`More options for ${chat.title}`}
                      title="Chat options"
                      disabled={isDeleting}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setOpenMenuKey((prev) => (prev === chat.key ? null : chat.key));
                      }}
                      className={`mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition ${
                        menuOpen
                          ? "bg-slate-200/90 text-ink"
                          : "text-slate-400 hover:bg-slate-200/70 hover:text-ink"
                      }`}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <circle cx="12" cy="5" r="2" />
                        <circle cx="12" cy="12" r="2" />
                        <circle cx="12" cy="19" r="2" />
                      </svg>
                    </button>

                    {menuOpen && (
                      <div
                        onClick={(event) => event.stopPropagation()}
                        className="absolute right-2 top-9 z-40 w-32 rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
                      >
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => void handleDeleteSidebarChat(chat)}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-50"
                        >
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M3 6h18M8 6V4h8v2m-9 0v14a1 1 0 001 1h8a1 1 0 001-1V6" />
                          </svg>
                          {isDeleting ? "Deleting?" : "Delete"}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="mt-4 hidden border-t border-black/5 pt-4 md:block">
          <p className="truncate text-sm font-semibold">
            {isGuest ? "Guest workspace" : user.email || "Your workspace"}
          </p>
          <p className="text-xs text-slate-500">{isGuest ? "Guest session" : "Signed in"}</p>
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={signingOut}
            className="mt-3 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-60"
          >
            <span aria-hidden="true">↪ </span>
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
          {signOutError && (
            <p role="alert" className="mt-2 text-xs leading-5 text-rose-700">
              {signOutError}
            </p>
          )}
        </div>

        <div className="mt-4 border-t border-black/5 pt-4 md:hidden">
          <p className="truncate text-sm font-semibold">
            {isGuest ? "Guest workspace" : user.email || "Your workspace"}
          </p>
          <p className="text-xs text-slate-500">{isGuest ? "Guest session" : "Signed in"}</p>
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={signingOut}
            className="mt-3 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-60"
          >
            <span aria-hidden="true">↪ </span>
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
          {signOutError && (
            <p role="alert" className="mt-2 text-xs leading-5 text-rose-700">
              {signOutError}
            </p>
          )}
        </div>
      </aside>
      <main className="relative z-10 min-w-0 flex-1 px-4 py-7 sm:px-7 md:ml-64 md:px-10 md:py-10 lg:px-14">
        <div className="mx-auto w-full max-w-screen-2xl">
          <Outlet context={{ user }} />
        </div>
      </main>
    </div>
  );
}

function ProtectedLayout({ session }: { session: Session | null }) {
  if (!session) return <Navigate to="/" replace />;
  return <AppLayout user={session.user} />;
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [guestSignedOut, setGuestSignedOutState] = useState<boolean>(() => isGuestSignedOut());
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    const syncGuestFlag = () => setGuestSignedOutState(isGuestSignedOut());
    window.addEventListener(GUEST_AUTH_CHANGE_EVENT, syncGuestFlag);
    window.addEventListener("storage", syncGuestFlag);

    if (!supabase) {
      setAuthReady(true);
      return () => {
        window.removeEventListener(GUEST_AUTH_CHANGE_EVENT, syncGuestFlag);
        window.removeEventListener("storage", syncGuestFlag);
      };
    }

    let active = true;
    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (active) {
          setSession(data.session);
          setAuthReady(true);
        }
      })
      .catch(() => {
        if (active) setAuthReady(true);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
      window.removeEventListener(GUEST_AUTH_CHANGE_EVENT, syncGuestFlag);
      window.removeEventListener("storage", syncGuestFlag);
    };
  }, []);

  if (!authReady) return <FullPageLoading />;

  // If the guest clicked Sign Out, treat them as logged out in the UI without revoking their Supabase session.
  const effectiveSession = session?.user?.is_anonymous && guestSignedOut ? null : session;

  return (
    <BrowserRouter>
      <Suspense fallback={<FullPageLoading />}>
        <Routes>
          <Route path="/try" element={<GuestTryPage />} />
          <Route path="/reply/:token" element={<ClientReplyPage />} />
          <Route path="/" element={<LoginPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route element={<ProtectedLayout session={effectiveSession} />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/briefs/new" element={<NewBriefPage />} />
            <Route path="/briefs/:id" element={<BriefDetailPage />} />
            <Route path="/chat" element={<WorkspacePage />} />
            <Route path="/history" element={<ChatPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}