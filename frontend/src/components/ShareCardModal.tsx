import React, { useEffect, useRef, useState } from "react";
import { Download, Share2, X } from "lucide-react";

export interface ShareMilestonePayload {
  kind: "run" | "pb" | "summary";
  kicker: string;
  headline: string;
  subheadline: string;
  stats: { label: string; value: string }[];
  athleteName: string;
  footerNote?: string;
}

interface ShareCardModalProps {
  payload: ShareMilestonePayload | null;
  onClose: () => void;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export const ShareCardModal: React.FC<ShareCardModalProps> = ({ payload, onClose }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [styleMode, setStyleMode] = useState<"midnight" | "frost">("midnight");
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    if (!payload) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const W = 1080;
    const H = 1350;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const isDark = styleMode === "midnight";

    // Background Gradient
    const grad = ctx.createLinearGradient(0, 0, W, H);
    if (isDark) {
      grad.addColorStop(0, "#0b1326");
      grad.addColorStop(0.55, "#192d55");
      grad.addColorStop(1, "#0d172c");
    } else {
      grad.addColorStop(0, "#edf2f9");
      grad.addColorStop(0.55, "#dce6f5");
      grad.addColorStop(1, "#eef3fa");
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle atmospheric radial glow
    const orb1 = ctx.createRadialGradient(W * 0.85, H * 0.18, 20, W * 0.85, H * 0.18, 420);
    orb1.addColorStop(0, isDark ? "rgba(125,162,227,0.28)" : "rgba(34,54,97,0.12)");
    orb1.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = orb1;
    ctx.fillRect(0, 0, W, H);

    const orb2 = ctx.createRadialGradient(W * 0.15, H * 0.82, 20, W * 0.15, H * 0.82, 380);
    orb2.addColorStop(0, isDark ? "rgba(52,211,153,0.16)" : "rgba(22,163,74,0.09)");
    orb2.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = orb2;
    ctx.fillRect(0, 0, W, H);

    // Outer Glass Card
    drawRoundedRect(ctx, 72, 84, W - 144, H - 168, 56);
    ctx.fillStyle = isDark ? "rgba(255,255,255,0.07)" : "rgba(255,255,255,0.72)";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = isDark ? "rgba(255,255,255,0.18)" : "rgba(255,255,255,0.95)";
    ctx.stroke();

    // Brand Header
    ctx.fillStyle = isDark ? "rgba(255,255,255,0.72)" : "#405881";
    ctx.font = "600 28px Inter, -apple-system, sans-serif";
    ctx.fillText("STRIDELAB", 132, 180);

    // Pill tag
    drawRoundedRect(ctx, W - 330, 144, 198, 50, 25);
    ctx.fillStyle = isDark ? "rgba(125,162,227,0.2)" : "rgba(34,54,97,0.1)";
    ctx.fill();
    ctx.fillStyle = isDark ? "#a7c3f4" : "#223661";
    ctx.font = "600 22px Inter, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(payload.kicker.toUpperCase().slice(0, 16), W - 231, 177);
    ctx.textAlign = "left";

    // Hairline
    ctx.strokeStyle = isDark ? "rgba(255,255,255,0.14)" : "rgba(34,54,97,0.12)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(132, 232);
    ctx.lineTo(W - 132, 232);
    ctx.stroke();

    // Hero Headline
    ctx.fillStyle = isDark ? "#ffffff" : "#16233e";
    ctx.font = "300 124px Inter, -apple-system, sans-serif";
    const headlineText = payload.headline;
    if (headlineText.length > 10) {
      ctx.font = "300 92px Inter, -apple-system, sans-serif";
    }
    ctx.fillText(headlineText, 132, 415);

    // Subheadline
    ctx.fillStyle = isDark ? "rgba(244,247,252,0.76)" : "#4f6282";
    ctx.font = "500 36px Inter, -apple-system, sans-serif";
    ctx.fillText(payload.subheadline.slice(0, 38), 132, 488);

    // Stats Grid (2x2 glass tiles)
    const stats = payload.stats.slice(0, 4);
    const tileW = (W - 264 - 36) / 2;
    const tileH = 200;
    const startY = 580;

    stats.forEach((st, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const tx = 132 + col * (tileW + 36);
      const ty = startY + row * (tileH + 36);

      drawRoundedRect(ctx, tx, ty, tileW, tileH, 34);
      ctx.fillStyle = isDark ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.78)";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = isDark ? "rgba(255,255,255,0.14)" : "rgba(34,54,97,0.1)";
      ctx.stroke();

      ctx.fillStyle = isDark ? "rgba(244,247,252,0.58)" : "#6e7f9c";
      ctx.font = "500 24px Inter, -apple-system, sans-serif";
      ctx.fillText(st.label.toUpperCase(), tx + 34, ty + 68);

      ctx.fillStyle = isDark ? "#ffffff" : "#182644";
      ctx.font = "600 54px Inter, -apple-system, sans-serif";
      ctx.fillText(st.value, tx + 34, ty + 146);
    });

    // Footer Athlete Signature
    ctx.strokeStyle = isDark ? "rgba(255,255,255,0.14)" : "rgba(34,54,97,0.12)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(132, H - 220);
    ctx.lineTo(W - 132, H - 220);
    ctx.stroke();

    ctx.fillStyle = isDark ? "#ffffff" : "#182644";
    ctx.font = "600 32px Inter, -apple-system, sans-serif";
    ctx.fillText(payload.athleteName, 132, H - 152);

    ctx.fillStyle = isDark ? "rgba(244,247,252,0.62)" : "#6e7f9c";
    ctx.font = "400 24px Inter, -apple-system, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(payload.footerNote || "StrideLab Analytics · UTC+8", W - 132, H - 152);
    ctx.textAlign = "left";

    setPreviewUrl(canvas.toDataURL("image/png"));
  }, [payload, styleMode]);

  if (!payload) return null;

  const handleDownload = () => {
    if (!previewUrl) return;
    const a = document.createElement("a");
    a.href = previewUrl;
    a.download = `stridelab-${payload.kind}-${Date.now()}.png`;
    a.click();
  };

  const handleNativeShare = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setSharing(true);
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/png")
      );
      if (blob && navigator.share) {
        const file = new File([blob], `stridelab-${payload.kind}.png`, { type: "image/png" });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: `StrideLab · ${payload.headline}`,
            text: `${payload.headline} — ${payload.subheadline}`,
            files: [file],
          });
          return;
        }
      }
      handleDownload();
    } catch {
      // User cancelled share sheet
    } finally {
      setSharing(false);
    }
  };

  return (
    <div
      className="animate-modal-backdrop fixed inset-0 z-50 flex flex-col items-center justify-end bg-[#182748]/45 p-3 backdrop-blur-md sm:justify-center sm:p-4"
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close Share Card"
        className="glass-circle-btn animate-modal-sheet mb-3 flex h-10 w-10 items-center justify-center rounded-full"
      >
        <X className="h-4 w-4" />
      </button>

      <div
        className="glass-surface animate-modal-sheet max-h-[85vh] w-full max-w-md overflow-y-auto rounded-[28px] p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-[var(--text-primary)]">
              Share Milestone Card
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Save or share a high-res StrideLab card
            </p>
          </div>
          <div
            className="inline-flex rounded-full p-0.5 text-[11px]"
            style={{
              backgroundColor: "var(--glass-bg-subtle)",
              border: "1px solid var(--glass-border)",
            }}
          >
            {(["midnight", "frost"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setStyleMode(m)}
                className={`rounded-full px-2.5 py-1 font-medium capitalize transition ${
                  styleMode === m
                    ? "glass-pill-active text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <canvas ref={canvasRef} className="hidden" />

        {previewUrl && (
          <div className="mt-4 overflow-hidden rounded-[22px] border border-[var(--glass-border)] shadow-lg">
            <img src={previewUrl} alt="StrideLab Milestone Card" className="w-full object-contain" />
          </div>
        )}

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={handleNativeShare}
            disabled={sharing}
            className="btn-accent flex flex-1 items-center justify-center gap-2 rounded-full py-3 text-xs font-semibold disabled:opacity-50"
          >
            <Share2 className="h-3.5 w-3.5" />
            <span>{sharing ? "Preparing..." : "Share Image"}</span>
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="btn-subtle inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-3 text-xs font-medium"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download</span>
          </button>
        </div>
      </div>
    </div>
  );
};
