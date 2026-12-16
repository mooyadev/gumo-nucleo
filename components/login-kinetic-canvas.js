"use client";

import { useEffect, useRef, useState } from "react";

// 4 peças oficiais do 04A (Modular Engine) no espaço canônico 40x40
const PIECES_04A = [
  {
    id: "tl-arc",
    accent: false,
    delay: 0.0,
    entryX: -26,
    entryY: -22,
    draw(ctx) {
      // Arco superior esquerdo (centro 18.2, 18.2; R=15.2; r=8.0)
      ctx.beginPath();
      ctx.arc(18.2, 18.2, 15.2, Math.PI, Math.PI * 1.5, false);
      ctx.lineTo(18.2, 10.2);
      ctx.arc(18.2, 18.2, 8.0, Math.PI * 1.5, Math.PI, true);
      ctx.closePath();
    },
  },
  {
    id: "tr-arm",
    accent: false,
    delay: 0.14,
    entryX: 28,
    entryY: -18,
    draw(ctx) {
      // Braço modular superior direito (x: 21.8..37, y: 3..10.2, canto externo r=3.6)
      ctx.beginPath();
      ctx.moveTo(21.8, 3);
      ctx.lineTo(33.4, 3);
      ctx.arcTo(37, 3, 37, 6.6, 3.6);
      ctx.lineTo(37, 10.2);
      ctx.lineTo(21.8, 10.2);
      ctx.closePath();
    },
  },
  {
    id: "bl-arc",
    accent: false,
    delay: 0.26,
    entryX: -26,
    entryY: 22,
    draw(ctx) {
      // Arco inferior esquerdo (centro 18.2, 21.8; R=15.2; r=8.0)
      ctx.beginPath();
      ctx.arc(18.2, 21.8, 15.2, Math.PI * 0.5, Math.PI, false);
      ctx.lineTo(10.2, 21.8);
      ctx.arc(18.2, 21.8, 8.0, Math.PI, Math.PI * 0.5, true);
      ctx.closePath();
    },
  },
  {
    id: "br-l90",
    accent: true,
    delay: 0.4,
    entryX: 26,
    entryY: 24,
    draw(ctx) {
      // Peça em L reta de 90° no canto inferior direito (#7C3AED)
      ctx.beginPath();
      ctx.moveTo(21.8, 21.8);
      ctx.lineTo(37, 21.8);
      ctx.lineTo(37, 37);
      ctx.lineTo(29.8, 37);
      ctx.lineTo(29.8, 29);
      ctx.lineTo(21.8, 29);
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
      const markSize = Math.max(108, Math.min(156, Math.min(width, height) * 0.3));
      const unitScale = markSize / 40;

      const ringAlpha = Math.min(0.42, elapsed * 0.35);
      ctx.save();
      ctx.strokeStyle = `rgba(124, 58, 237, ${ringAlpha * 0.55})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.arc(cx, cy, markSize * 0.78 + Math.sin(elapsed * 1.5) * 2.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Desenho das 4 peças oficiais do 04A (Modular Engine) com entrada cinética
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
        ctx.translate(-20, -20);

        if (piece.accent) {
          ctx.shadowColor = "rgba(124, 58, 237, 0.78)";
          ctx.shadowBlur = 24 + Math.sin(elapsed * 3) * 6;
          ctx.fillStyle = "#7C3AED";
        } else {
          ctx.shadowColor = "rgba(255, 255, 255, 0.16)";
          ctx.shadowBlur = 12;
          ctx.fillStyle = "#FFFFFF";
        }

        piece.draw(ctx);
        ctx.fill();

        if (piece.accent) {
          ctx.shadowBlur = 0;
          ctx.strokeStyle = "rgba(6, 182, 212, 0.55)";
          ctx.lineWidth = 0.45;
          ctx.stroke();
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
          <span>↻ Clique para repetir</span>
        </button>
      </div>
    </div>
  );
}
