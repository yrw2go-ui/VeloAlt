"use client";
// 📸 Your modeling business: post a shot from the shoot on Pica as professional work, and pay the models.
import { showEarned } from "./earned";
import { useEffect, useState } from "react";
import { api, data } from "./lib/api";
import { useBack } from "./lib/back";

type State = { studio: string; wallet: number; agreed?: number; models: { id: string; name: string }[]; shots: { n: number; mediaId: string; url: string; description: string }[] };
const money = (n: number) => `$${n.toLocaleString("en-US")}`;
const FEES = [100, 250, 500, 1000];

export function ShootBizSheet({ scope, onClose, onLeave }: { scope: { characterId?: string; groupId?: string }; onClose: () => void; onLeave?: () => void }) {
  useBack(true, onClose); // the phone's back button closes this, one step at a time
  const [st, setSt] = useState<State | null>(null);
  const [studio, setStudio] = useState("");
  const [shot, setShot] = useState("");
  const [caption, setCaption] = useState("");
  const [who, setWho] = useState<string[]>([]);
  const [fee, setFee] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [calls, setCalls] = useState<{ id: string; title: string; when: string; fee: number }[]>([]); // 📣 my open casting calls
  const [callId, setCallId] = useState("");
  useEffect(() => {
    api<{ castings: { id: string; title: string; when: string; fee: number; closed: boolean; cancelled: boolean }[] }>("/api/pica", { action: "casting.list" })
      .then(r => setCalls(r.castings.filter(c => !c.closed && !c.cancelled))).catch(() => {});
  }, []);
  useEffect(() => {
    data<State>("studio.biz.state", scope).then(r => {
      setSt(r); setStudio(r.studio); setWho(r.models.map(m => m.id)); setShot(r.shots.at(-1)?.mediaId || "");
      if (r.agreed) setFee(String(r.agreed)); // 🤝 what was agreed, filled in — change it or clear it
    }).catch(e => setErr(e instanceof Error ? e.message : "Couldn't load the shoot."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const feeN = Math.max(0, Math.round(Number(fee) || 0));
  const total = feeN * who.length;
  const run = async (action: "studio.biz.post" | "studio.biz.pay") => {
    setBusy(true); setErr(""); setMsg("");
    try {
      const r = await data<{ paid?: number; earned?: number; bankBefore?: number; bankAfter?: number; wallet: number }>(action, { ...scope, mediaId: shot, caption, studio, modelIds: who, fee: feeN });
      if (action === "studio.biz.post") showEarned({ earned: r.earned || 0, before: r.bankBefore || 0, after: r.bankAfter || 0 });
      setSt(s => (s ? { ...s, wallet: r.wallet, studio: studio.trim() || s.studio } : s));
      setMsg(action === "studio.biz.post" ? `✅ Posted on Pica${r.paid ? ` — paid ${money(r.paid)}` : ""}${r.earned ? ` · +${money(r.earned)} to your bank` : ""}.` : `✅ Paid ${money(r.paid || 0)}.`);
    } catch (e) { setErr(e instanceof Error ? e.message : "That didn't go through."); }
    setBusy(false);
  };
  const toggle = (id: string) => setWho(w => (w.includes(id) ? w.filter(x => x !== id) : [...w, id]));
  return (
    <div role="dialog" aria-modal="true" data-testid="shootbiz-sheet" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 3200 }} onClick={onClose}>
      <div className="card" onClick={e => e.stopPropagation()} style={{ width: "100%", maxWidth: 560, maxHeight: "92dvh", overflowY: "auto", borderBottomLeftRadius: 0, borderBottomRightRadius: 0, display: "flex", flexDirection: "column", gap: 10, padding: 14 }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div className="row" style={{ gap: 8, fontWeight: 800, fontSize: 17 }}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src="/a-plus-modeling.png" alt="A+ Modeling" width={32} height={32} style={{ borderRadius: "50%" }} /> Studio business</div>
          <button className="ghost" onClick={onClose} aria-label="Close" style={{ padding: "4px 10px" }}>✕</button>
        </div>
        <div className="muted" style={{ fontSize: 12, lineHeight: 1.5 }} data-testid="biz-help">
          <b>How a shoot works:</b> take as many shots as you like. Here you can <b>post</b> a shot to Pica under your studio and <b>pay</b> the models (it comes out of your spending money). When you&apos;re finished, tap <b>Finish &amp; leave the studio</b> — that ends the shoot. Pay before you leave: once it&apos;s over, you can still post any picture from the gallery, but paying happens here.
        </div>
        {!st && !err && <div className="muted">Loading…</div>}
        {st && (
          <>
            <label style={{ fontSize: 13, fontWeight: 700 }}>Your modeling studio&apos;s name
              <input value={studio} onChange={e => setStudio(e.target.value)} maxLength={60} data-testid="biz-studio" placeholder="e.g. Rivera Studio Models" style={{ marginTop: 4, display: "block", width: "100%", borderRadius: 12 }} />
            </label>
            <div style={{ fontSize: 13, fontWeight: 700 }}>Pick the shot
              {!st.shots.length && <div className="muted" style={{ fontWeight: 500 }}>No shots from this shoot yet — take one first.</div>}
              <div style={{ display: "flex", gap: 8, overflowX: "auto", marginTop: 6 }}>
                {st.shots.map(s => (
                  <img key={s.mediaId} src={s.url} alt={`Shot ${s.n}`} onClick={() => setShot(s.mediaId)} data-testid={`biz-shot-${s.n}`}
                    style={{ height: 96, width: 72, objectFit: "cover", borderRadius: 10, cursor: "pointer", border: `2px solid ${shot === s.mediaId ? "var(--accent)" : "transparent"}`, flexShrink: 0 }} />
                ))}
              </div>
            </div>
            <textarea value={caption} onChange={e => setCaption(e.target.value)} rows={3} maxLength={1800} data-testid="biz-caption" placeholder="Caption — the models are credited under it automatically" style={{ resize: "vertical", borderRadius: 12 }} />
            <div style={{ fontSize: 13, fontWeight: 700 }}>Models in it
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
                {st.models.map(m => (
                  <label key={m.id} className="row" style={{ gap: 6, fontSize: 13, fontWeight: 600 }}>
                    <input type="checkbox" checked={who.includes(m.id)} onChange={() => toggle(m.id)} style={{ width: 18, height: 18 }} data-testid={`biz-model-${m.name}`} /> {m.name}
                  </label>
                ))}
              </div>
            </div>
            {calls.length > 0 && who.length > 0 && <div style={{ fontSize: 13, fontWeight: 700 }}>📣 Sign {who.length === 1 ? "her" : "the ticked models"} up for a casting call
              <div className="row" style={{ gap: 6, marginTop: 6 }}>
                <select value={callId} onChange={e => setCallId(e.target.value)} aria-label="Casting call" data-testid="biz-call" style={{ flex: 1, minWidth: 0, borderRadius: 12 }}>
                  <option value="">Pick a casting call…</option>
                  {calls.map(c => <option key={c.id} value={c.id}>{c.title}{c.when ? ` · ${c.when}` : ""}{c.fee ? ` · ${money(c.fee)}` : ""}</option>)}
                </select>
                <button type="button" className="btn" disabled={busy || !callId} data-testid="biz-signup" onClick={async () => {
                  setBusy(true); setErr(""); setMsg("");
                  try {
                    const r = await api<{ signed: number; failed: string[] }>("/api/pica", { action: "casting.signupChars", castingId: callId, characterIds: who });
                    setMsg(`✅ Signed up and booked ${r.signed}.${r.failed.length ? ` ${r.failed.join(" ")}` : ""}`);
                    setCallId("");
                    const s = await data<State>("studio.biz.state", scope); setSt(s); if (s.agreed) setFee(String(s.agreed)); // the agreed pay fills in
                  } catch (e) { setErr(e instanceof Error ? e.message : "That didn't go through."); }
                  setBusy(false);
                }}>Sign up</button>
              </div>
            </div>}
            <div style={{ fontSize: 13, fontWeight: 700 }}>💵 Pay each model <span className="muted" style={{ fontWeight: 500 }}>· optional · you have {money(st.wallet)}</span>
              <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                <input value={fee} onChange={e => setFee(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))} inputMode="numeric" data-testid="biz-fee" placeholder="0" aria-label="Fee per model" style={{ width: 110, borderRadius: 12 }} />
                {FEES.map(f => <button key={f} type="button" className="ghost" onClick={() => setFee(String(f))} style={{ padding: "4px 10px", fontSize: 12 }}>{money(f)}</button>)}
              </div>
              {!!st.agreed && <div className="muted" style={{ fontWeight: 500, fontSize: 12, marginTop: 4 }}>🤝 Agreed pay: {money(st.agreed)}. Pay more and it counts as a bonus they&apos;ll notice.</div>}
              {feeN > 0 && who.length > 0 && <div className="muted" style={{ fontWeight: 500, fontSize: 12, marginTop: 4 }}>{money(feeN)} × {who.length} = {money(total)}</div>}
            </div>
            {err && <div style={{ color: "var(--bad)", fontSize: 13 }}>⚠️ {err}</div>}
            {msg && <div style={{ fontSize: 13 }}>{msg}</div>}
            <div className="row" style={{ gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
              <button className="ghost" onClick={() => run("studio.biz.pay")} disabled={busy || !who.length || feeN <= 0} data-testid="biz-pay">💵 Pay only</button>
              {onLeave && <button className="ghost" onClick={onLeave} disabled={busy} data-testid="biz-leave">✅ Finish &amp; leave the studio</button>}
              <button className="btn" onClick={() => run("studio.biz.post")} disabled={busy || !shot || studio.trim().length < 2} data-testid="biz-post">{busy ? "…" : feeN > 0 ? "📸 Post & pay" : "📸 Post to Pica"}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
