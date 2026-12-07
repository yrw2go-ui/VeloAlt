"use client";
// 📅 Make a plan with someone in Picagram DMs, and see what's coming up with them.
import { useState } from "react";
import { api } from "./lib/api";
import { useBack } from "./lib/back";
import { confirmAsk } from "./lib/dialog";

export type DmPlan = { id: string; title: string; details: string; day: string; time: string; kind: "video" | "person" };
export const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const overlay = { position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 3200 } as const;
const card = { width: "100%", maxWidth: 560, maxHeight: "92dvh", overflowY: "auto", borderBottomLeftRadius: 0, borderBottomRightRadius: 0, display: "flex", flexDirection: "column", gap: 10, padding: 14 } as const;

/** 📅 What, when and how — then she answers in the thread. */
export function DmPlanSheet({ who, busy, err, onClose, onSave }: { who: string; busy: boolean; err: string; onClose: () => void; onSave: (p: { title: string; details: string; day: string; time: string; kind: "video" | "person" }) => void }) {
  useBack(true, onClose);
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [day, setDay] = useState(ymd());
  const [time, setTime] = useState("");
  const [kind, setKind] = useState<"video" | "person">("person");
  return (
    <div role="dialog" aria-modal="true" data-testid="dm-plan-sheet" style={overlay} onClick={onClose}>
      <div className="card" onClick={e => e.stopPropagation()} style={card}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div style={{ fontWeight: 800, fontSize: 17 }}>📅 Plan something with {who}</div>
          <button className="ghost" onClick={onClose} aria-label="Close" style={{ padding: "4px 10px" }}>✕</button>
        </div>
        <input value={title} onChange={e => setTitle(e.target.value)} maxLength={120} data-testid="dm-plan-title" placeholder="e.g. Photoshoot at the studio" aria-label="Plan" style={{ borderRadius: 12 }} />
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className={kind === "person" ? "btn" : "ghost"} onClick={() => setKind("person")} data-testid="dm-plan-person" style={{ flex: 1 }}>🧍 In person</button>
          <button type="button" className={kind === "video" ? "btn" : "ghost"} onClick={() => setKind("video")} data-testid="dm-plan-video" style={{ flex: 1 }}>🎥 Video chat</button>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <input type="date" value={day} min={ymd()} onChange={e => setDay(e.target.value)} data-testid="dm-plan-day" aria-label="Day" style={{ flex: 1, borderRadius: 12 }} />
          <input type="time" value={time} onChange={e => setTime(e.target.value)} data-testid="dm-plan-time" aria-label="Time (optional)" style={{ flex: 1, borderRadius: 12 }} />
        </div>
        <textarea value={details} onChange={e => setDetails(e.target.value)} rows={2} maxLength={600} placeholder="Where, what to wear, anything else (optional)" aria-label="Details" style={{ resize: "vertical", borderRadius: 12 }} />
        {err && <div style={{ color: "var(--bad)", fontSize: 13 }}>⚠️ {err}</div>}
        <button className="btn" disabled={busy || !title.trim() || !day} onClick={() => onSave({ title, details, day, time, kind })} data-testid="dm-plan-save">{busy ? `Asking ${who}…` : `Ask ${who}`}</button>
      </div>
    </div>
  );
}

/** What's coming up with her — finish or cancel each. */
export function DmPlanBar({ plans, onChange, call, onStart, anyKind }: { anyKind?: boolean; plans: DmPlan[]; onChange: (id: string) => void; onStart?: (p: DmPlan) => Promise<boolean>; call?: (planId: string, status: "done" | "skipped") => Promise<unknown> }) {
  if (!plans.length) return null;
  const set = async (p: DmPlan, status: "done" | "skipped") => {
    if (status === "skipped" && !(await confirmAsk(`Cancel "${p.title}"? Are you sure?`, { yes: "Cancel plan", danger: true }))) return;
    await (call ? call(p.id, status) : api("/api/pica", { action: "dm.plan.set", planId: p.id, status })).catch(() => {});
    onChange(p.id);
  };
  return (
    <div data-testid="dm-plan-bar" style={{ padding: "6px 12px", display: "flex", flexDirection: "column", gap: 6, borderTop: "1px solid var(--border)" }}>
      {plans.map(p => (
        <div key={p.id} className="row" style={{ gap: 8, fontSize: 13, alignItems: "center" }}>
          <div style={{ flex: 1, minWidth: 0 }}>{p.kind === "video" ? "🎥" : "🧍"} <b>{p.day === ymd() ? "Today" : p.day}{p.time ? ` ${p.time}` : ""}</b> · {p.title}</div>
          {onStart && (p.kind === "person" || anyKind) && p.day <= ymd() && <button className="btn" onClick={async () => { if (await onStart(p)) onChange(p.id); }} data-testid="dm-plan-start" style={{ padding: "3px 10px", fontSize: 12 }}>▶ Start</button>}
          <button className="ghost" onClick={() => set(p, "done")} data-testid="dm-plan-done" style={{ padding: "3px 10px", fontSize: 12 }}>✅ Done</button>
          <button className="ghost" onClick={() => set(p, "skipped")} data-testid="dm-plan-cancel" style={{ padding: "3px 10px", fontSize: 12 }}>✕</button>
        </div>
      ))}
    </div>
  );
}
