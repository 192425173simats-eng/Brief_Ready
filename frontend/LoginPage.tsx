import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useNavigate } from "react-router-dom";
import BrandLogo from "./BrandLogo";
import {
  isSupabaseConfigured,
  loadGuestSessionBackup,
  saveGuestSessionBackup,
  setGuestSignedOut,
  setRememberSession,
  supabase,
} from "./supabase";

type WashOrb = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  depth: number;
};

type RibbonThread = {
  leftYFrac: number;
  rightYFrac: number;
  ctrl1YFrac: number;
  ctrl2YFrac: number;
  beadColor: string;
  beadPos: number;
  beadSpeed: number;
};

type PaperMote = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  depth: number;
};

export default function LoginPage() {
  const navigate = useNavigate();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctaRef = useRef<HTMLButtonElement | null>(null);

  const [paused, setPaused] = useState<boolean>(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ctaGlow, setCtaGlow] = useState({ x: 50, y: 50, active: false });

  // Live 60fps light-theme watercolor & drafting canvas (capped at 2x DPR)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let rafId = 0;
    let lastTime = performance.now();
    let pointerX = width * 0.5;
    let pointerY = height * 0.5;
    let targetX = pointerX;
    let targetY = pointerY;
    let pointerActive = false;

    const washes: WashOrb[] = [
      { x: 0.16, y: 0.22, vx: 0.007, vy: 0.005, radius: 0.36, color: "rgba(99, 102, 241, 0.085)", depth: 16 },
      { x: 0.84, y: 0.26, vx: -0.006, vy: 0.007, radius: 0.34, color: "rgba(16, 185, 129, 0.095)", depth: 22 },
      { x: 0.24, y: 0.82, vx: 0.005, vy: -0.006, radius: 0.3, color: "rgba(245, 158, 11, 0.075)", depth: 14 },
      { x: 0.78, y: 0.8, vx: -0.005, vy: -0.005, radius: 0.28, color: "rgba(244, 63, 94, 0.065)", depth: 18 },
    ];

    const threads: RibbonThread[] = [
      { leftYFrac: 0.14, rightYFrac: 0.36, ctrl1YFrac: 0.28, ctrl2YFrac: 0.35, beadColor: "#10B981", beadPos: 0.14, beadSpeed: 0.13 },
      { leftYFrac: 0.34, rightYFrac: 0.43, ctrl1YFrac: 0.19, ctrl2YFrac: 0.43, beadColor: "#10B981", beadPos: 0.61, beadSpeed: 0.1 },
      { leftYFrac: 0.62, rightYFrac: 0.5, ctrl1YFrac: 0.74, ctrl2YFrac: 0.5, beadColor: "#F59E0B", beadPos: 0.35, beadSpeed: 0.12 },
      { leftYFrac: 0.84, rightYFrac: 0.57, ctrl1YFrac: 0.68, ctrl2YFrac: 0.57, beadColor: "#F43F5E", beadPos: 0.78, beadSpeed: 0.11 },
      { leftYFrac: 0.48, rightYFrac: 0.64, ctrl1YFrac: 0.33, ctrl2YFrac: 0.64, beadColor: "#10B981", beadPos: 0.9, beadSpeed: 0.095 },
    ];

    const motes: PaperMote[] = Array.from({ length: 28 }, (_, idx) => ({
      x: ((idx * 41) % 100) / 100,
      y: ((idx * 59 + 13) % 100) / 100,
      vx: ((idx % 5) - 2) * 0.0018,
      vy: -0.0016 - (idx % 4) * 0.001,
      r: 1.0 + (idx % 3) * 0.55,
      alpha: 0.14 + (idx % 3) * 0.06,
      depth: 8 + (idx % 4) * 5,
    }));

    function resize() {
      if (!canvas || !ctx) return;
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function cubicPoint(
      t: number,
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      x3: number,
      y3: number,
    ) {
      const mt = 1 - t;
      const mt2 = mt * mt;
      const t2 = t * t;
      return {
        x: mt2 * mt * x0 + 3 * mt2 * t * x1 + 3 * mt * t2 * x2 + t2 * t * x3,
        y: mt2 * mt * y0 + 3 * mt2 * t * y1 + 3 * mt * t2 * y2 + t2 * t * y3,
      };
    }

    function drawFrame(dt: number, animate: boolean) {
      if (!ctx) return;

      pointerX += (targetX - pointerX) * Math.min(1, dt * 6);
      pointerY += (targetY - pointerY) * Math.min(1, dt * 6);
      const normPX = (pointerX / Math.max(1, width) - 0.5) * 2;
      const normPY = (pointerY / Math.max(1, height) - 0.5) * 2;

      // Warm porcelain alabaster paper base
      ctx.fillStyle = "#FAF9F6";
      ctx.fillRect(0, 0, width, height);

      // 1. Delicate pastel watercolor aurora washes
      const baseDim = Math.max(width, height);
      for (const orb of washes) {
        if (animate) {
          orb.x += orb.vx * dt;
          orb.y += orb.vy * dt;
          if (orb.x < 0.08 || orb.x > 0.92) orb.vx *= -1;
          if (orb.y < 0.1 || orb.y > 0.9) orb.vy *= -1;
        }
        const cx = orb.x * width + normPX * orb.depth;
        const cy = orb.y * height + normPY * orb.depth;
        const rad = orb.radius * baseDim;
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        grad.addColorStop(0, orb.color);
        grad.addColorStop(1, "rgba(250, 249, 246, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Fine slate architectural drafting grid + cursor-reactive soft emerald lens
      const gridSize = 54;
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(15, 23, 42, 0.042)";
      ctx.beginPath();
      for (let x = 0; x <= width; x += gridSize) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, height);
      }
      for (let y = 0; y <= height; y += gridSize) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(width, y + 0.5);
      }
      ctx.stroke();

      if (pointerActive) {
        const lensRadius = 200;
        const lensGrad = ctx.createRadialGradient(pointerX, pointerY, 0, pointerX, pointerY, lensRadius);
        lensGrad.addColorStop(0, "rgba(16, 185, 129, 0.09)");
        lensGrad.addColorStop(0.55, "rgba(52, 211, 153, 0.035)");
        lensGrad.addColorStop(1, "rgba(250, 249, 246, 0)");
        ctx.fillStyle = lensGrad;
        ctx.beginPath();
        ctx.arc(pointerX, pointerY, lensRadius, 0, Math.PI * 2);
        ctx.fill();

        const startX = Math.max(0, Math.floor((pointerX - lensRadius) / gridSize) * gridSize);
        const endX = Math.min(width, Math.ceil((pointerX + lensRadius) / gridSize) * gridSize);
        const startY = Math.max(0, Math.floor((pointerY - lensRadius) / gridSize) * gridSize);
        const endY = Math.min(height, Math.ceil((pointerY + lensRadius) / gridSize) * gridSize);

        for (let gx = startX; gx <= endX; gx += gridSize) {
          for (let gy = startY; gy <= endY; gy += gridSize) {
            const dist = Math.hypot(gx - pointerX, gy - pointerY);
            if (dist < lensRadius) {
              const intensity = (1 - dist / lensRadius) * 0.45;
              ctx.fillStyle = `rgba(4, 120, 87, ${intensity.toFixed(3)})`;
              ctx.beginPath();
              ctx.arc(gx + 0.5, gy + 0.5, 1.5, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }

      // 3. "Chaos -> Clarity" graphite cubic Bezier ribbons fading behind center text
      for (const thread of threads) {
        if (animate) {
          thread.beadPos = (thread.beadPos + thread.beadSpeed * dt) % 1;
        }
        const x0 = -width * 0.04;
        const y0 = thread.leftYFrac * height + normPY * 10;
        const x1 = width * 0.28;
        const y1 = thread.ctrl1YFrac * height - normPY * 12;
        const x2 = width * 0.68;
        const y2 = thread.ctrl2YFrac * height;
        const x3 = width * 1.04;
        const y3 = thread.rightYFrac * height;

        const ribbonGrad = ctx.createLinearGradient(0, 0, width, 0);
        ribbonGrad.addColorStop(0, "rgba(15, 23, 42, 0.11)");
        ribbonGrad.addColorStop(0.24, "rgba(15, 23, 42, 0.075)");
        ribbonGrad.addColorStop(0.41, "rgba(15, 23, 42, 0.012)");
        ribbonGrad.addColorStop(0.59, "rgba(15, 23, 42, 0.012)");
        ribbonGrad.addColorStop(0.76, "rgba(15, 23, 42, 0.085)");
        ribbonGrad.addColorStop(1, "rgba(15, 23, 42, 0.13)");

        ctx.strokeStyle = ribbonGrad;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.bezierCurveTo(x1, y1, x2, y2, x3, y3);
        ctx.stroke();

        // Traveling emerald/amber/rose signal bead
        const pt = cubicPoint(thread.beadPos, x0, y0, x1, y1, x2, y2, x3, y3);
        const centerDist = Math.abs(pt.x / Math.max(1, width) - 0.5);
        const centerFade = Math.min(1, Math.max(0.1, (centerDist - 0.1) * 3.5));

        const glow = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, 14);
        glow.addColorStop(0, thread.beadColor);
        glow.addColorStop(1, "rgba(250, 249, 246, 0)");

        ctx.save();
        ctx.globalAlpha = 0.35 * centerFade;
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 14, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = 0.9 * centerFade;
        ctx.fillStyle = thread.beadColor;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 4. Sparse airy floating paper-dust motes
      for (const mote of motes) {
        if (animate) {
          mote.x = (mote.x + mote.vx * dt + 1) % 1;
          mote.y = (mote.y + mote.vy * dt + 1) % 1;
        }
        const sx = mote.x * width + normPX * mote.depth;
        const sy = mote.y * height + normPY * mote.depth;
        ctx.fillStyle = `rgba(71, 85, 105, ${mote.alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, mote.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function onPointerMove(e: PointerEvent) {
      targetX = e.clientX;
      targetY = e.clientY;
      pointerActive = true;
    }

    function onPointerLeave() {
      pointerActive = false;
    }

    function loop(now: number) {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const shouldAnimate = !paused && !document.hidden;
      drawFrame(dt, shouldAnimate);
      if (shouldAnimate) {
        rafId = window.requestAnimationFrame(loop);
      }
    }

    function onVisibilityChange() {
      if (!document.hidden && !paused) {
        lastTime = performance.now();
        window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(loop);
      }
    }

    resize();
    drawFrame(0.016, false);

    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerleave", onPointerLeave);
    document.addEventListener("visibilitychange", onVisibilityChange);

    if (!paused && !document.hidden) {
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(loop);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerleave", onPointerLeave);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [paused]);

  function handleCtaMouseMove(event: MouseEvent<HTMLButtonElement>) {
    const rect = ctaRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = ((event.clientX - rect.left) / rect.width) * 100;
    const y = ((event.clientY - rect.top) / rect.height) * 100;
    setCtaGlow({ x, y, active: true });
  }

  async function handleGetStarted() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (!isSupabaseConfigured || !supabase) {
        navigate("/try", { replace: true });
        return;
      }
      setRememberSession(true);
      setGuestSignedOut(false);

      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session) {
        saveGuestSessionBackup(sessionData.session);
        navigate("/chat", { replace: true });
        return;
      }

      // Restore this device's saved guest account if local auth storage was cleared
      const savedGuest = loadGuestSessionBackup();
      if (savedGuest) {
        const { data: restored, error: restoreError } = await supabase.auth.setSession({
          access_token: savedGuest.access_token,
          refresh_token: savedGuest.refresh_token,
        });
        if (!restoreError && restored.session) {
          saveGuestSessionBackup(restored.session);
          navigate("/chat", { replace: true });
          return;
        }
      }

      const { data: anonData, error: anonError } = await supabase.auth.signInAnonymously();
      if (anonError) throw anonError;
      if (anonData.session) {
        saveGuestSessionBackup(anonData.session);
      }
      navigate("/chat", { replace: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.toLowerCase().includes("anonymous")) {
        setError("Enable Anonymous Sign-Ins in Supabase Auth settings, or try again.");
      } else {
        setError("Couldn’t start your workspace right now. Please try again.");
      }
      setBusy(false);
    }
  }

  return (
    <div
      style={{
        colorScheme: "light",
        fontFamily: '"Plus Jakarta Sans", Inter, ui-sans-serif, system-ui, sans-serif',
      }}
      className="relative h-dvh w-screen overflow-hidden bg-[#FAF9F6] text-[#0F172A] select-none"
    >
      {/* 60fps Light Watercolor & Architectural Drafting Canvas */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 h-full w-full"
      />

      {/* Ultra-subtle Paper-Grain Overlay */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-10 opacity-[0.03] mix-blend-multiply"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`,
        }}
      />

      {/* Whisper-Soft Warm Paper Edge Vignette */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-10"
        style={{
          background:
            "radial-gradient(ellipse at 50% 50%, transparent 52%, rgba(15, 23, 42, 0.045) 100%)",
        }}
      />

      {/* Far-Left Frosted-White Vellum Ghost Card (Unstructured / Chaos) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed left-[-2.5rem] top-1/2 z-10 hidden w-64 -translate-y-1/2 -rotate-6 rounded-2xl border border-slate-900/[0.06] bg-white/65 p-5 opacity-70 shadow-[0_18px_40px_rgba(15,23,42,0.05)] backdrop-blur-md xl:block"
        style={{ filter: "blur(0.6px)" }}
      >
        <div className="mb-3.5 flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-slate-300" />
          <span className="h-2 w-2 rounded-full bg-[#F59E0B]/60" />
          <span className="h-2 w-2 rounded-full bg-[#F43F5E]/60" />
        </div>
        <div className="space-y-2.5">
          <div className="h-2 w-full rounded-full bg-slate-200/90" />
          <div className="h-2 w-4/5 rounded-full bg-slate-200/80" />
          <div className="h-2 w-3/5 rounded-full bg-[#FDE68A]" />
          <div className="mt-4 h-2 w-11/12 rounded-full bg-slate-200/80" />
          <div className="h-2 w-2/3 rounded-full bg-rose-200/80" />
        </div>
      </div>

      {/* Far-Right Frosted-White Vellum Ghost Card (Aligned / Clarity) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed right-[-2.5rem] top-1/2 z-10 hidden w-64 -translate-y-1/2 rounded-2xl border border-slate-900/[0.07] bg-white/75 p-5 opacity-80 shadow-[0_18px_40px_rgba(15,23,42,0.06)] backdrop-blur-md xl:block"
        style={{ filter: "blur(0.4px)" }}
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="h-2 w-24 rounded-full bg-slate-300/80" />
          <div className="h-2 w-8 rounded-full bg-[#10B981]/50" />
        </div>
        <div className="space-y-2.5">
          <div className="flex items-center justify-between rounded-lg border border-slate-200/70 bg-white/80 px-2.5 py-2">
            <div className="h-1.5 w-24 rounded-full bg-slate-200" />
            <span className="rounded-full bg-[#A7F3D0]/70 px-2 py-0.5 font-mono text-[9px] font-medium text-[#047857]">
              Confirmed
            </span>
          </div>
          <div className="flex items-center justify-between rounded-lg border border-slate-200/70 bg-white/80 px-2.5 py-2">
            <div className="h-1.5 w-20 rounded-full bg-slate-200" />
            <span className="rounded-full bg-[#FDE68A]/80 px-2 py-0.5 font-mono text-[9px] font-medium text-[#B45309]">
              Unclear
            </span>
          </div>
          <div className="flex items-center justify-between rounded-lg border border-slate-200/70 bg-white/80 px-2.5 py-2">
            <div className="h-1.5 w-24 rounded-full bg-slate-200" />
            <span className="rounded-full bg-rose-100 px-2 py-0.5 font-mono text-[9px] font-medium text-[#BE123C]">
              Missing
            </span>
          </div>
        </div>
      </div>

      {/* Main Single-Viewport Foreground Layout */}
      <div className="relative z-20 flex h-full w-full flex-col justify-between px-5 py-5 sm:px-10 sm:py-7">
        {/* Top Bar: Geometric B + Checkmark Logo (Left) + Live/Paused Toggle (Right) */}
        <header className="flex items-center justify-between">
          <BrandLogo size={34} />

          <button
            type="button"
            onClick={() => setPaused((prev) => !prev)}
            aria-pressed={paused}
            aria-label={paused ? "Resume background motion" : "Pause background motion"}
            style={{ fontFamily: '"JetBrains Mono", ui-monospace, monospace' }}
            className="inline-flex items-center gap-2 rounded-full border border-slate-900/10 bg-white/80 px-3.5 py-1.5 text-[11px] font-medium tracking-wider text-[#475569] shadow-xs backdrop-blur-md transition hover:border-slate-900/20 hover:text-[#0F172A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#047857]"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                paused ? "bg-slate-400" : "animate-pulse bg-[#10B981]"
              }`}
            />
            {paused ? "Paused" : "Live"}
          </button>
        </header>

        {/* Centered Light Editorial Hero */}
        <main className="mx-auto flex w-full max-w-2xl flex-col items-center text-center">
          {/* Eyebrow Pill */}
          <div
            style={{ fontFamily: '"JetBrains Mono", ui-monospace, monospace' }}
            className="inline-flex items-center gap-2 rounded-full border border-slate-900/10 bg-white/85 px-3.5 py-1 text-[11px] font-medium uppercase tracking-[0.18em] text-[#475569] shadow-xs backdrop-blur-md"
          >
            <span className="relative flex h-2 w-2">
              {!paused && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#10B981] opacity-70" />
              )}
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[#10B981]" />
            </span>
            Project Brief Review
          </div>

          {/* Hero Headline */}
          <h1 className="mt-5 text-4xl font-bold leading-[1.06] tracking-[-0.03em] text-[#0F172A] sm:text-5xl md:text-[62px]">
            <span className="block">Turn vague requests into</span>
            <span className="mt-0.5 block">
              <span
                style={{
                  fontFamily: '"Instrument Serif", Georgia, serif',
                  backgroundImage: "linear-gradient(120deg, #047857 10%, #0F172A 95%)",
                  WebkitBackgroundClip: "text",
                  WebkitTextFillColor: "transparent",
                }}
                className="pr-1.5 font-normal italic"
              >
                honest
              </span>{" "}
              briefs.
            </span>
          </h1>

          {/* Highlighted Centerpiece Quotation Card */}
          <figure className="mt-6 w-full max-w-xl rounded-2xl border border-slate-900/[0.08] bg-white/85 px-6 py-4 shadow-[0_14px_38px_rgba(15,23,42,0.06)] backdrop-blur-md">
            <blockquote
              style={{ fontFamily: '"Instrument Serif", Georgia, serif' }}
              className="text-xl leading-snug italic text-[#0F172A] sm:text-2xl"
            >
              “Most project disasters begin with a{" "}
              <mark className="rounded bg-[#FDE68A] px-1.5 py-0.5 not-italic font-medium text-[#0F172A]">
                single sentence
              </mark>{" "}
              nobody{" "}
              <mark className="rounded bg-[#A7F3D0] px-1.5 py-0.5 not-italic font-medium text-[#0F172A]">
                questioned
              </mark>
              .”
            </blockquote>
            <figcaption className="mt-2 text-xs font-medium text-[#475569] sm:text-[13px]">
              Separate what’s confirmed from what’s assumed — before work begins.
            </figcaption>
          </figure>

          {/* Sole Primary CTA: Sculpted Dark-Ink Obsidian Pill */}
          <div className="relative mt-6">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-2.5 rounded-full opacity-55 blur-xl"
              style={{
                background:
                  "radial-gradient(circle, rgba(16, 185, 129, 0.24) 0%, rgba(15, 23, 42, 0.14) 65%, transparent 100%)",
              }}
            />
            <button
              ref={ctaRef}
              type="button"
              disabled={busy}
              onClick={() => void handleGetStarted()}
              onMouseMove={handleCtaMouseMove}
              onMouseLeave={() => setCtaGlow((prev) => ({ ...prev, active: false }))}
              className="group relative inline-flex items-center justify-center gap-2.5 overflow-hidden rounded-full bg-[#0F172A] px-8 py-3.5 text-[15px] font-semibold tracking-tight text-white shadow-[0_14px_34px_rgba(15,23,42,0.22)] transition duration-200 hover:-translate-y-0.5 hover:bg-[#1E293B] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#047857] disabled:cursor-wait disabled:opacity-75"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 transition-opacity duration-200"
                style={{
                  opacity: ctaGlow.active ? 1 : 0,
                  background: `radial-gradient(120px circle at ${ctaGlow.x}% ${ctaGlow.y}%, rgba(52, 211, 153, 0.28), transparent 65%)`,
                }}
              />
              <span className="relative z-10">
                {busy ? "Opening workspace…" : "Get Started"}
              </span>
              <span
                aria-hidden="true"
                className="relative z-10 transition-transform duration-200 group-hover:translate-x-1"
              >
                →
              </span>
            </button>
          </div>

          {error && (
            <p
              role="alert"
              className="mt-3 max-w-md rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-medium text-[#BE123C]"
            >
              {error}
            </p>
          )}

          {/* Two Quiet Supporting Editorial Quotations */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-[#475569]">
            <span>
              “
              <mark className="rounded bg-[#A7F3D0]/70 px-1 py-0.5 font-medium text-[#0F172A]">
                Clarity before code
              </mark>{" "}
              saves weeks after.”
            </span>
            <span className="hidden h-3 w-px bg-slate-300 sm:inline-block" aria-hidden="true" />
            <span>
              “Never let{" "}
              <mark className="rounded bg-[#FDE68A]/80 px-1 py-0.5 font-medium text-[#0F172A]">
                ‘we assumed’
              </mark>{" "}
              be your first bug.”
            </span>
          </div>
        </main>

        {/* Bottom-Center Quiet Status Legend (Distinct Shapes + Accessible Light-Mode Colors) */}
        <footer
          style={{ fontFamily: '"JetBrains Mono", ui-monospace, monospace' }}
          className="flex items-center justify-center"
        >
          <div className="inline-flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-[11px] font-medium tracking-wide text-[#475569]">
            <span className="inline-flex items-center gap-2 text-[#047857]">
              <span className="h-2 w-2 rounded-full bg-[#10B981]" aria-hidden="true" />
              <span>Confirmed</span>
            </span>
            <span className="text-slate-300" aria-hidden="true">•</span>
            <span className="inline-flex items-center gap-2 text-[#B45309]">
              <span className="h-2 w-2 rotate-45 bg-[#F59E0B]" aria-hidden="true" />
              <span>Unclear</span>
            </span>
            <span className="text-slate-300" aria-hidden="true">•</span>
            <span className="inline-flex items-center gap-2 text-[#BE123C]">
              <span className="h-2 w-2 rounded-full border-[1.75px] border-[#F43F5E]" aria-hidden="true" />
              <span>Missing</span>
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}