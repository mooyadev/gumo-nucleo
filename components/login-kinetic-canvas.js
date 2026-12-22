"use client";

import { useEffect, useRef, useState } from "react";
import { RefreshIcon } from "@/components/icons";

// 4 peças oficiais exatas do 04A (Modular Engine) no sistema de coordenadas 0..100
const PIECES_04A = [
  {
    id: "tl-arc",
    accent: false,
    delay: 0.0,
    entryX: -26,
    entryY: -22,
    path: "M 0 45.50 A 45.50 45.50 0 0 1 45.50 0 L 45.50 18.50 A 27.00 27.00 0 0 0 18.50 45.50 Z",
    drawFallback(ctx) {
      ctx.beginPath();
      ctx.arc(45.5, 45.5, 45.5, Math.PI, Math.PI * 1.5, false);
      ctx.lineTo(45.5, 18.5);
      ctx.arc(45.5, 45.5, 27.0, Math.PI * 1.5, Math.PI, true);
      ctx.closePath();
    },
  },
  {
    id: "tr-inverted-arc",
    accent: false,
    delay: 0.14,
    entryX: 28,
    entryY: -20,
    path: "M 100 0 A 45.50 45.50 0 0 1 54.50 45.50 L 54.50 27.00 A 27.00 27.00 0 0 0 81.50 0 Z",
    drawFallback(ctx) {
      ctx.beginPath();
      ctx.arc(54.5, 0, 45.5, 0, Math.PI * 0.5, false);
      ctx.lineTo(54.5, 27.0);
      ctx.arc(54.5, 0, 27.0, Math.PI * 0.5, 0, true);
      ctx.closePath();
    },
  },
  {
    id: "bl-arc",
    accent: false,
    delay: 0.26,
    entryX: -26,
    entryY: 22,
    path: "M 0 54.50 A 45.50 45.50 0 0 1 45.50 100 L 27.00 100 A 27.00 27.00 0 0 0 0 73.00 Z",
    drawFallback(ctx) {
      ctx.beginPath();
      ctx.arc(0, 100, 45.5, Math.PI * 1.5, Math.PI * 2, false);
      ctx.lineTo(27.0, 100);
      ctx.arc(0, 100, 27.0, Math.PI * 2, Math.PI * 1.5, true);
      ctx.closePath();
    },
  },
  {
    id: "br-l90",
    accent: true,
    delay: 0.4,
    entryX: 26,
    entryY: 24,
    path: "M 81.50 54.50 L 100 54.50 L 100 100 L 54.50 100 L 54.50 81.50 L 81.50 81.50 Z",
    drawFallback(ctx) {
      ctx.beginPath();
      ctx.moveTo(81.5, 54.5);
      ctx.lineTo(100, 54.5);
      ctx.lineTo(100, 100);
      ctx.lineTo(54.5, 100);
      ctx.lineTo(54.5, 81.5);
      ctx.lineTo(81.5, 81.5);
      ctx.closePath();
    },
  },
];

function easeOutBack(t) {
  const c1 = 1.45;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export function LoginKineticCanvas() {
  const canvasRef = useRef(null);
  const startTimeRef = useRef(0);
  const pointerRef = useRef({ x: -9999, y: -9999, active: false });
  const [replayCount, setReplayCount] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const compiledPaths =
      typeof Path2D !== "undefined"
        ? PIECES_04A.map((piece) => new Path2D(piece.path))
        : null;

    let width = 0;
    let height = 0;
    let rafId = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    startTimeRef.current = performance.now();

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const renderFrame = (now) => {
      const elapsed = prefersReduced ? 3.5 : (now - startTimeRef.current) / 1000;
      ctx.clearRect(0, 0, width, height);

      // Fundo radial sutil no centro
      const cx = width * 0.5;
      const cy = height * 0.44;
      const glowRadius = Math.min(width, height) * 0.48;
      const bgGlow = ctx.createRadialGradient(cx, cy, 10, cx, cy, glowRadius);
      bgGlow.addColorStop(0, "rgba(124, 58, 237, 0.14)");
      bgGlow.addColorStop(0.55, "rgba(6, 182, 212, 0.05)");
      bgGlow.addColorStop(1, "rgba(9, 9, 15, 0)");
      ctx.fillStyle = bgGlow;
      ctx.fillRect(0, 0, width, height);

      // Dot-matrix cinético 60fps
      const spacing = width < 480 ? 24 : 28;
      const cols = Math.ceil(width / spacing) + 1;
      const rows = Math.ceil(height / spacing) + 1;
      const offsetX = (width - (cols - 1) * spacing) / 2;
      const offsetY = (height - (rows - 1) * spacing) / 2;

      const waveRadius = elapsed * 360;
      const waveWidth = 90;

      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const px = offsetX + c * spacing;
          const py = offsetY + r * spacing;
          const distCenter = Math.hypot(px - cx, py - cy);

          const shockDelta = Math.abs(distCenter - waveRadius);
          const shockBoost =
            elapsed < 2.2 && shockDelta < waveWidth
              ? (1 - shockDelta / waveWidth) * Math.max(0, 1 - elapsed / 2.2)
              : 0;

          const ambientWave =
            0.5 + 0.5 * Math.sin(distCenter * 0.025 - elapsed * 2.1 + (c - r) * 0.12);

          let pointerBoost = 0;
          if (pointerRef.current.active) {
            const dPointer = Math.hypot(px - pointerRef.current.x, py - pointerRef.current.y);
            if (dPointer < 130) {
              pointerBoost = (1 - dPointer / 130) * 0.85;
            }
          }

          const radius = 1.15 + ambientWave * 0.65 + shockBoost * 1.9 + pointerBoost * 1.3;
          const alpha = Math.min(
            0.95,
            0.16 + ambientWave * 0.16 + shockBoost * 0.65 + pointerBoost * 0.55
          );

          if (shockBoost > 0.25 || pointerBoost > 0.25) {
            ctx.fillStyle =
              (c + r) % 3 === 0
                ? `rgba(6, 182, 212, ${alpha})`
                : `rgba(124, 58, 237, ${alpha})`;
          } else {
            ctx.fillStyle = `rgba(148, 163, 184, ${alpha * 0.7})`;
          }

          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Anel orbital ao redor do símbolo 04A
      const markSize = Math.max(104, Math.min(148, Math.min(width, height) * 0.28));
      const unitScale = markSize / 100;

      const ringAlpha = Math.min(0.42, elapsed * 0.35);
      ctx.save();
      ctx.strokeStyle = `rgba(124, 58, 237, ${ringAlpha * 0.55})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.arc(cx, cy, markSize * 0.82 + Math.sin(elapsed * 1.5) * 2.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Desenho das 4 peças oficiais exatas da 04A (3 arcos brancos + L reto 90° em #7C3AED)
      for (let i = 0; i < PIECES_04A.length; i += 1) {
        const piece = PIECES_04A[i];
        const localT = Math.max(0, Math.min(1, (elapsed - piece.delay) / 0.62));
        const eased = prefersReduced ? 1 : easeOutBack(localT);
        const alpha = prefersReduced ? 1 : Math.min(1, localT * 1.6);

        const breath =
          localT >= 1 && !prefersReduced
            ? Math.sin(elapsed * 2.3 + i * 0.75) * (piece.accent ? 1.8 : 0.7)
            : 0;

        const shiftX = piece.entryX * (1 - eased);
        const shiftY = piece.entryY * (1 - eased) + breath;
        const pieceScale = unitScale * (0.82 + 0.18 * eased);

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(cx + shiftX, cy + shiftY);
        ctx.scale(pieceScale, pieceScale);
        ctx.translate(-50, -50);

        if (piece.accent) {
          ctx.shadowColor = "rgba(124, 58, 237, 0.78)";
          ctx.shadowBlur = 24 + Math.sin(elapsed * 3) * 6;
          ctx.fillStyle = "#7C3AED";
        } else {
          ctx.shadowColor = "rgba(255, 255, 255, 0.16)";
          ctx.shadowBlur = 12;
          ctx.fillStyle = "#FFFFFF";
        }

        if (compiledPaths) {
          ctx.fill(compiledPaths[i]);
          if (piece.accent) {
            ctx.shadowBlur = 0;
            ctx.strokeStyle = "rgba(6, 182, 212, 0.55)";
            ctx.lineWidth = 1.1;
            ctx.stroke(compiledPaths[i]);
          }
        } else {
          piece.drawFallback(ctx);
          ctx.fill();
          if (piece.accent) {
            ctx.shadowBlur = 0;
            ctx.strokeStyle = "rgba(6, 182, 212, 0.55)";
            ctx.lineWidth = 1.1;
            ctx.stroke();
          }
        }

        ctx.restore();
      }

      if (!prefersReduced) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [replayCount]);

  const handleReplay = () => {
    startTimeRef.current = performance.now();
    setReplayCount((prev) => prev + 1);
  };

  return (
    <div className="login-canvas-stage">
      <canvas
        ref={canvasRef}
        className="login-kinetic-canvas"
        onClick={handleReplay}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          pointerRef.current = {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
            active: true,
          };
        }}
        onPointerLeave={() => {
          pointerRef.current.active = false;
        }}
        aria-label="Animação cinética do símbolo 04A Gumô Núcleo. Clique para repetir."
      />
      <div className="login-canvas-overlay">
        <p className="login-slogan">Central operacional da Gumô Vibe Tech.</p>
        <button type="button" className="login-replay-hint" onClick={handleReplay}>
          <span>04A · Modular Engine</span>
          <span><RefreshIcon size={12} /> Clique para repetir</span>
        </button>
      </div>
    </div>
  );
}
