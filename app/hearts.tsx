"use client";

// 💗 Send hearts: $5 each, +1 trust each for 24 hours. Every full 20 hearts leave 1 point behind after that.
import { useEffect, useState } from "react";
import { data } from "./lib/api";
import { useBack } from "./lib/back";

type State = { on: boolean; trust: number | null; happy: number; boost: number; until: string | null; happyBoost: number; happyUntil: string | null; wallet: number; cost: number };
const money = (n: number) => `$${n.toLocaleString("en-US")}`;
const QUICK = [1, 5, 10, 20];

export function HeartsSheet({ characterId, name, onClose, onTrust }: { characterId: string; name: string; onClose: () => void; onTrust: (t: number) => void }) {
  useBack(true, onClose);
  const [st, setSt] = useState<State | null>(null);
  const [n, setN] = useState(5);
  const [kind, setKind] = useState<"trust" | "happy">("trust"); // 🤝 trust or 😊 happiness
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sent, setSent] = useState("");
  useEffect(() => {
    data<State>("hearts.state", { characterId }).then(r => { setSt(r); if (!r.on) setKind("happy"); }).catch(e => setErr(e instanceof Error ? e.message : "Couldn't load that."));
  }, [characterId]);
  const cost = n * (st?.cost || 5);
  const send = async () => {
    setBusy(true); setErr(""); setSent("");
    try {
      const r = await data<State & { hearts: number }>("hearts.send", { characterId, count: n, kind });
      setSt({ ...(st as State), ...r, on: true });
      if (kind === "trust") onTrust((r as unknown as { trust: number }).trust);
      setSent(`💗 ${r.hearts} ${r.hearts === 1 ? "heart" : "hearts"} sent to ${name}!`);
    } catch (e) { setErr(e instanceof Error ? e.message : "That didn't go through."); }
    setBusy(false);
  };
  const until = kind === "trust" ? st?.until : st?.happyUntil;
  const active = kind === "trust" ? st?.boost : st?.happyBoost;
  const left = until ? Math.max(0, new Date(until).getTime() - Date.now()) : 0;
  const hrs = Math.floor(left / 3600000), mins = Math.floor((left % 3600000) / 60000);
  const off = !!st && kind === "trust" && !st.on; // trust can be off for her; happiness never is
  return (
    <div role="dialog" aria-modal="true" data-testid="hearts-sheet" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 3200 }} onClick={onClose}>
      <div className="card" onClick={e => e.stopPropagation()} style={{ width: "100%", maxWidth: 560, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, display: "flex", flexDirection: "column", gap: 10, padding: 14 }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div style={{ fontWeight: 800, fontSize: 17 }}>💗 Send {name} hearts</div>
          <button className="ghost" onClick={onClose} aria-label="Close" style={{ padding: "4px 10px" }}>✕</button>
        </div>
        <div className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
          Each heart is {money(st?.cost || 5)} and lifts her {kind === "trust" ? "trust" : "happiness"} by 1 for 24 hours. When the day is up, every full 20 hearts leave 1 point behind for good.
        </div>
        <div className="row" style={{ gap: 6 }} role="tablist">
          <button type="button" role="tab" aria-selected={kind === "trust"} className={kind === "trust" ? "btn" : "ghost"} onClick={() => { setKind("trust"); setErr(""); setSent(""); }} data-testid="hearts-kind-trust" style={{ padding: "4px 12px", fontSize: 13, opacity: st && !st.on ? 0.5 : 1 }}>🤝 Trust{st?.trust != null ? ` · ${st.trust}%` : ""}</button>
          <button type="button" role="tab" aria-selected={kind === "happy"} className={kind === "happy" ? "btn" : "ghost"} onClick={() => { setKind("happy"); setErr(""); setSent(""); }} data-testid="hearts-kind-happy" style={{ padding: "4px 12px", fontSize: 13 }}>😊 Happiness{st ? ` · ${st.happy}%` : ""}</button>
        </div>
        {off && <div style={{ fontSize: 13 }}>🤝 Trust is turned off for {name}, so hearts can&apos;t be sent.</div>}
        {!!active && <div style={{ fontSize: 13 }} data-testid="hearts-active">💗 +{active} {kind === "trust" ? "trust" : "happiness"} active · {hrs}h {mins}m left</div>}
        <div className="row" style={{ gap: 6, flexWrap: "wrap", opacity: off ? 0.4 : 1 }}>
          <input value={n || ""} disabled={off} onChange={e => setN(Math.min(100, Number(e.target.value.replace(/[^0-9]/g, "").slice(0, 3)) || 0))} inputMode="numeric" placeholder="0" aria-label="Hearts" data-testid="hearts-count" style={{ width: 90, borderRadius: 12 }} />
          {QUICK.map(q => <button key={q} type="button" className="ghost" disabled={off} onClick={() => setN(q)} style={{ padding: "4px 10px", fontSize: 13 }}>{q} 💗</button>)}
        </div>
        <div className="muted" style={{ fontSize: 12 }}>{n > 0 ? `${n} × ${money(st?.cost || 5)} = ${money(cost)}` : "Pick how many"} · you have {money(st?.wallet || 0)}</div>
        {err && <div style={{ color: "var(--bad)", fontSize: 13 }}>⚠️ {err}</div>}
        {sent && <div style={{ fontSize: 14, fontWeight: 700 }} data-testid="hearts-sent">{sent}</div>}
        <button className="btn" onClick={send} disabled={busy || off || !st || n < 1} data-testid="hearts-send">{busy ? "Sending…" : n > 0 ? `💗 Buy & send ${n} for ${money(cost)}` : "💗 Buy & send"}</button>
      </div>
    </div>
  );
}
