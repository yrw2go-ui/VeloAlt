"use client";
// 🎉 "You got paid!" — pops up after a paid picture is posted: what you earned, and your bank before and after.
import { useEffect, useState } from "react";

export type Earned = { earned: number; before: number; after: number };
let show: ((e: Earned) => void) | null = null;
/** Open the popup from anywhere (the composer closes itself right after posting, so this lives above it). */
export const showEarned = (e: Earned) => { if (e.earned > 0) show?.(e); };

const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export function EarnedHost() {
  const [e, setE] = useState<Earned | null>(null);
  useEffect(() => { show = setE; return () => { show = null; }; }, []);
  if (!e) return null;
  return (
    <div role="dialog" aria-modal="true" data-testid="earned-popup" onClick={() => setE(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.65)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 4000, padding: 16 }}>
      <div className="card" onClick={ev => ev.stopPropagation()} style={{ width: "100%", maxWidth: 380, textAlign: "center", display: "flex", flexDirection: "column", gap: 12, padding: 22 }}>
        <div style={{ fontSize: 54, lineHeight: 1 }} aria-hidden>🎉💰🎉</div>
        <div style={{ fontWeight: 900, fontSize: 22 }}>Congrats! You got paid</div>
        <div style={{ fontWeight: 900, fontSize: 34, color: "var(--good)" }}>+{money(e.earned)}</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontSize: 14 }}>
          <div style={{ padding: 10, borderRadius: 12, background: "var(--surface2)" }}><div className="muted" style={{ fontSize: 12 }}>Bank before</div><div style={{ fontWeight: 800, fontSize: 16 }}>{money(e.before)}</div></div>
          <div style={{ padding: 10, borderRadius: 12, background: "var(--surface2)" }}><div className="muted" style={{ fontSize: 12 }}>Bank now</div><div style={{ fontWeight: 800, fontSize: 16 }}>{money(e.after)}</div></div>
        </div>
        <button className="btn" onClick={() => setE(null)} data-testid="earned-close" style={{ padding: "14px 20px", fontSize: 18, fontWeight: 800, marginTop: 4 }}>🙌 Awesome!</button>
      </div>
    </div>
  );
}
