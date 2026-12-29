import { useEffect, useRef } from "react";

type AuroraWash = {
  baseX: number;
  baseY: number;
  ampX: number;
  ampY: number;
  speedX: number;
  speedY: number;
  phase: number;
  radius: number;
  color: string;
  depth: number;
};

type FlowThread = {
  leftYFrac: number;
  rightYFrac: number;
  ctrl1YFrac: number;
  ctrl2YFrac: number;
  beadCore: string;
  beadGlow: string;
  beadPos: number;
  beadSpeed: number;
};

type DustMote = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  depth: number;
};

export default function LiveWorkspaceBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let rafId = 0;
    let elapsed = 0;
    let lastTime = performance.now();
    let pointerX = width * 0.5;
    let pointerY = height * 0.5;
    let targetX = pointerX;
    let targetY = pointerY;
    let pointerActive = false;

    const motionQuery =
      typeof window !== "undefined" && window.matchMedia
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    let reducedMotion = motionQuery ? motionQuery.matches : false;

    // Four gentle organic watercolor washes matching the light editorial frontpage
    const washes: AuroraWash[] = [
      {
        baseX: 0.22,
        baseY: 0.2,
        ampX: 0.045,
        ampY: 0.035,
        speedX: 0.19,
        speedY: 0.14,
        phase: 0.2,
        radius: 0.38,
        color: "rgba(99, 102, 241, 0.085)",
        depth: 16,
      },
      {
        baseX: 0.84,
        baseY: 0.22,
        ampX: 0.04,
        ampY: 0.04,
        speedX: 0.16,
        speedY: 0.21,
        phase: 1.7,
        radius: 0.36,
        color: "rgba(16, 185, 129, 0.105)",
        depth: 20,
      },
      {
        baseX: 0.26,
        baseY: 0.82,
        ampX: 0.05,
        ampY: 0.035,
        speedX: 0.15,
        speedY: 0.18,
        phase: 3.1,
        radius: 0.34,
        color: "rgba(245, 158, 11, 0.105)",
        depth: 14,
      },
      {
        baseX: 0.82,
        baseY: 0.82,
        ampX: 0.04,
        ampY: 0.045,
        speedX: 0.18,
        speedY: 0.15,
        phase: 4.5,
        radius: 0.32,
        color: "rgba(244, 63, 94, 0.065)",
        depth: 18,
      },
    ];

    // 7 "Chaos -> Clarity" graphite cubic Bezier ribbons with jewel-toned signal beads
    const threads: FlowThread[] = [
      {
        leftYFrac: 0.1,
        rightYFrac: 0.32,
        ctrl1YFrac: 0.24,
        ctrl2YFrac: 0.32,
        beadCore: "#059669",
        beadGlow: "#10B981",
        beadPos: 0.08,
        beadSpeed: 0.075,
      },
      {
        leftYFrac: 0.24,
        rightYFrac: 0.38,
        ctrl1YFrac: 0.14,
        ctrl2YFrac: 0.38,
        beadCore: "#059669",
        beadGlow: "#10B981",
        beadPos: 0.72,
        beadSpeed: 0.062,
      },
      {
        leftYFrac: 0.42,
        rightYFrac: 0.44,
        ctrl1YFrac: 0.56,
        ctrl2YFrac: 0.44,
        beadCore: "#D97706",
        beadGlow: "#F59E0B",
        beadPos: 0.22,
        beadSpeed: 0.068,
      },
      {
        leftYFrac: 0.58,
        rightYFrac: 0.5,
        ctrl1YFrac: 0.44,
        ctrl2YFrac: 0.5,
        beadCore: "#059669",
        beadGlow: "#10B981",
        beadPos: 0.86,
        beadSpeed: 0.058,
      },
      {
        leftYFrac: 0.72,
        rightYFrac: 0.56,
        ctrl1YFrac: 0.86,
        ctrl2YFrac: 0.56,
        beadCore: "#D97706",
        beadGlow: "#F59E0B",
        beadPos: 0.15,
        beadSpeed: 0.065,
      },
      {
        leftYFrac: 0.84,
        rightYFrac: 0.62,
        ctrl1YFrac: 0.7,
        ctrl2YFrac: 0.62,
        beadCore: "#E11D48",
        beadGlow: "#F43F5E",
        beadPos: 0.78,
        beadSpeed: 0.06,
      },
      {
        leftYFrac: 0.94,
        rightYFrac: 0.68,
        ctrl1YFrac: 0.8,
        ctrl2YFrac: 0.68,
        beadCore: "#E11D48",
        beadGlow: "#F43F5E",
        beadPos: 0.93,
        beadSpeed: 0.055,
      },
    ];

    const motePalette = [
      "rgba(71, 85, 105, 0.18)",
      "rgba(5, 150, 105, 0.17)",
      "rgba(217, 119, 6, 0.16)",
      "rgba(71, 85, 105, 0.13)",
    ];

    // 30 sparse paper-dust motes with gentle depth parallax
    const motes: DustMote[] = Array.from({ length: 30 }, (_, idx) => ({
      x: ((idx * 37 + 11) % 100) / 100,
      y: ((idx * 53 + 7) % 100) / 100,
      vx: ((idx % 5) - 2) * 0.0014,
      vy: -0.0012 - (idx % 4) * 0.0008,
      r: 0.95 + (idx % 3) * 0.5,
      color: motePalette[idx % motePalette.length],
      depth: 7 + (idx % 4) * 4.5,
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

      if (animate) {
        elapsed += dt;
      }

      pointerX += (targetX - pointerX) * Math.min(1, dt * 6);
      pointerY += (targetY - pointerY) * Math.min(1, dt * 6);
      const normPX = (pointerX / Math.max(1, width) - 0.5) * 2;
      const normPY = (pointerY / Math.max(1, height) - 0.5) * 2;

      // 1. Warm porcelain/alabaster editorial paper base
      ctx.fillStyle = "#FAF9F6";
      ctx.fillRect(0, 0, width, height);

      // 2. Drifting watercolor aurora washes along gentle organic sine/cosine loops
      const baseDim = Math.max(width, height);
      for (const orb of washes) {
        const ox = orb.baseX + Math.sin(elapsed * orb.speedX + orb.phase) * orb.ampX;
        const oy = orb.baseY + Math.cos(elapsed * orb.speedY + orb.phase) * orb.ampY;
        const cx = ox * width + normPX * orb.depth;
        const cy = oy * height + normPY * orb.depth;
        const rad = orb.radius * baseDim;

        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        grad.addColorStop(0, orb.color);
        grad.addColorStop(1, "rgba(250, 249, 246, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Architectural drafting grid + subtle cursor-reactive emerald radial lens
      const gridSize = width < 768 ? 46 : 56;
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

      if (pointerActive && !reducedMotion) {
        const lensRadius = 220;
        const lensGrad = ctx.createRadialGradient(pointerX, pointerY, 0, pointerX, pointerY, lensRadius);
        lensGrad.addColorStop(0, "rgba(16, 185, 129, 0.08)");
        lensGrad.addColorStop(0.55, "rgba(5, 150, 105, 0.03)");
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
              const intensity = (1 - dist / lensRadius) * 0.25;
              ctx.fillStyle = `rgba(5, 150, 105, ${intensity.toFixed(3)})`;
              ctx.beginPath();
              ctx.arc(gx + 0.5, gy + 0.5, 1.5, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }

      // 4. "Chaos -> Clarity" flowing graphite cubic Bezier ribbons
      // Shift effective center slightly right on desktop to account for the 256px sidebar
      const sidebarOffset = width >= 768 ? 256 : 0;
      const paneWidth = Math.max(1, width - sidebarOffset);
      const centerX = sidebarOffset + paneWidth * 0.5;

      for (const thread of threads) {
        if (animate) {
          thread.beadPos = (thread.beadPos + thread.beadSpeed * dt) % 1;
        }

        const x0 = sidebarOffset - paneWidth * 0.03;
        const y0 = thread.leftYFrac * height + normPY * 8;
        const x1 = sidebarOffset + paneWidth * 0.27;
        const y1 = thread.ctrl1YFrac * height - normPY * 10;
        const x2 = sidebarOffset + paneWidth * 0.68;
        const y2 = thread.ctrl2YFrac * height;
        const x3 = width + paneWidth * 0.03;
        const y3 = thread.rightYFrac * height;

        const ribbonGrad = ctx.createLinearGradient(sidebarOffset, 0, width, 0);
        ribbonGrad.addColorStop(0, "rgba(15, 23, 42, 0.14)");
        ribbonGrad.addColorStop(0.18, "rgba(15, 23, 42, 0.08)");
        ribbonGrad.addColorStop(0.34, "rgba(15, 23, 42, 0.008)");
        ribbonGrad.addColorStop(0.66, "rgba(15, 23, 42, 0.008)");
        ribbonGrad.addColorStop(0.82, "rgba(15, 23, 42, 0.085)");
        ribbonGrad.addColorStop(1, "rgba(15, 23, 42, 0.14)");

        ctx.strokeStyle = ribbonGrad;
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.bezierCurveTo(x1, y1, x2, y2, x3, y3);
        ctx.stroke();

        // Jewel-toned signal bead visible primarily around open margins flanking the main card
        const pt = cubicPoint(thread.beadPos, x0, y0, x1, y1, x2, y2, x3, y3);
        const distFromCenter = Math.abs(pt.x - centerX) / (paneWidth * 0.5);
        const marginVisibility = Math.min(1, Math.max(0.06, (distFromCenter - 0.36) * 2.1));

        const glow = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, 12);
        glow.addColorStop(0, thread.beadGlow);
        glow.addColorStop(1, "rgba(250, 249, 246, 0)");

        ctx.save();
        ctx.globalAlpha = 0.32 * marginVisibility;
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 12, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = 0.88 * marginVisibility;
        ctx.fillStyle = thread.beadCore;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 5. Sparse paper-dust motes with gentle depth parallax
      for (const mote of motes) {
        if (animate) {
          mote.x = (mote.x + mote.vx * dt + 1) % 1;
          mote.y = (mote.y + mote.vy * dt + 1) % 1;
        }
        const sx = sidebarOffset + mote.x * paneWidth + normPX * mote.depth;
        const sy = mote.y * height + normPY * mote.depth;
        ctx.fillStyle = mote.color;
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

    function stopLoop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function loop(now: number) {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      if (reducedMotion || document.hidden) {
        stopLoop();
        return;
      }
      drawFrame(dt, true);
      rafId = window.requestAnimationFrame(loop);
    }

    function startLoopIfAllowed() {
      stopLoop();
      if (!reducedMotion && !document.hidden) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(loop);
      } else {
        drawFrame(0.016, false);
      }
    }

    function onVisibilityChange() {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoopIfAllowed();
      }
    }

    function onResize() {
      resize();
      if (reducedMotion || document.hidden) {
        drawFrame(0.016, false);
      }
    }

    function onMotionPreferenceChange(e: MediaQueryListEvent) {
      reducedMotion = e.matches;
      startLoopIfAllowed();
    }

    resize();
    drawFrame(0.016, false);
    startLoopIfAllowed();

    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerleave", onPointerLeave);
    document.addEventListener("visibilitychange", onVisibilityChange);
    if (motionQuery) {
      motionQuery.addEventListener("change", onMotionPreferenceChange);
    }

    return () => {
      stopLoop();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerleave", onPointerLeave);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (motionQuery) {
        motionQuery.removeEventListener("change", onMotionPreferenceChange);
      }
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#FAF9F6]"
    >
      {/* 60fps Light Editorial Watercolor, Drafting Grid & Chaos->Clarity Canvas */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none block h-full w-full"
      />

      {/* Ultra-subtle Paper-Grain Overlay */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.03] mix-blend-multiply"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`,
        }}
      />

      {/* Whisper-Soft Slate Edge Vignette so white workspace cards pop gently */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse at 55% 48%, transparent 54%, rgba(203, 213, 225, 0.34) 100%)",
        }}
      />
    </div>
  );
}