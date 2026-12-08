"use client";
// 📷 A photoshoot with someone on Picagram: take shots, pay her, end it.
import { useEffect, useState } from "react";
import { api } from "./lib/api";
import { useBack } from "./lib/back";
import { confirmAsk } from "./lib/dialog";
import { PlacePhotoPick } from "./placepick";

type State = { shoot: { id: string; paid: number } | null; shots: { mediaId: string; url: string }[]; wallet: number; agreed?: number };
type Added = { id: string; role: "user" | "assistant"; content: string; created_at: string; media: unknown };
const money = (n: number) => `$${n.toLocaleString("en-US")}`;
const FEES = [100, 250, 500, 1000];

const overlay = { position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 3200 } as const;
const card = { width: "100%", maxWidth: 560, maxHeight: "92dvh", overflowY: "auto", borderBottomLeftRadius: 0, borderBottomRightRadius: 0, display: "flex", flexDirection: "column", gap: 10, padding: 14 } as const;

export function DmShootSheet({ id, who, onClose, onShots }: { id: string; who: string; onClose: () => void; onShots: (added: Added[]) => void }) {
  useBack(true, onClose);
  const [st, setSt] = useState<State | null>(null);
  const [desc, setDesc] = useState("");
  const [fee, setFee] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [place, setPlace] = useState(""); // 📍 the studio backdrop for this shot
  const [sameBg, setSameBg] = useState(false); // same background as the first shot
  const [withMe, setWithMe] = useState(false); // 🙋 me in the shot too
  const [calls, setCalls] = useState<{ id: string; title: string; when: string; fee: number }[]>([]); // 📣 my open casting calls
  const [callId, setCallId] = useState("");
  useEffect(() => {
    api<{ castings: { id: string; title: string; when: string; fee: number; closed: boolean; cancelled: boolean }[] }>("/api/pica", { action: "casting.list" })
      .then(r => setCalls(r.castings.filter(c => !c.closed && !c.cancelled))).catch(() => {});
  }, []);
  const signUp = () => run("signup", async () => {
    await api("/api/pica", { action: "casting.signup", id, castingId: callId });
    const c = calls.find(x => x.id === callId);
    setMsg(`✅ ${who} is signed up and booked${c ? ` for “${c.title}”` : ""}.`);
    setCallId(""); await load(); // the agreed pay fills in below
  });
  const load = () => api<State>("/api/pica", { action: "dm.shoot.state", id }).then(r => { setSt(r); setFee(f => (f === "" && r.agreed && !(r.shoot?.paid) ? String(r.agreed) : f)); }) // 🤝 the agreed amount fills in
    .catch(e => setErr(e instanceof Error ? e.message : "Couldn't load it."));
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const run = async (what: string, fn: () => Promise<void>) => { setBusy(what); setErr(""); setMsg(""); try { await fn(); } catch (e) { setErr(e instanceof Error ? e.message : "That didn't go through."); } setBusy(""); };
  const start = () => run("start", async () => setSt(await api<State>("/api/pica", { action: "dm.shoot.start", id })));
  const shoot = () => run("shot", async () => {
    const r = await api<{ added: Added[]; note?: string }>("/api/pica", { action: "dm.photo.make", id, description: desc, shoot: true, sameBg, withMe, ...(place && !sameBg ? { placePhotoId: place } : {}) });
    if (r.note) { setErr(r.note); return; }
    onShots(r.added); setDesc(""); await load();
  });
  const pay = () => run("pay", async () => { setSt(await api<State>("/api/pica", { action: "dm.shoot.pay", id, fee: Number(fee) || 0 })); setMsg(`✅ Paid ${money(Number(fee) || 0)}.`); setFee(""); });
  const end = async () => {
    const unpaid = !st?.shoot?.paid;
    if (!(await confirmAsk(unpaid ? `You haven't paid ${who} yet. End the photoshoot anyway? Are you sure?` : "End the photoshoot? Are you sure?", { yes: "End photoshoot", danger: true }))) return;
    await run("end", async () => { await api("/api/pica", { action: "dm.shoot.end", id }); onClose(); });
  };
  return (
    <div role="dialog" aria-modal="true" data-testid="dm-shoot-sheet" style={overlay} onClick={onClose}>
      <div className="card" onClick={e => e.stopPropagation()} style={card}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div style={{ fontWeight: 800, fontSize: 17 }}>📷 Photoshoot with {who}</div>
          <button className="ghost" onClick={onClose} aria-label="Close" style={{ padding: "4px 10px" }}>✕</button>
        </div>
        {!st && !err && <div className="muted">Loading…</div>}
        {st && !st.shoot && (
          <>
            <div className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>Start a shoot, take as many shots of {who} as you like (they land in your chat), pay her for the work, then end it.</div>
            <button className="btn" onClick={start} disabled={!!busy} data-testid="dm-shoot-start">{busy === "start" ? "…" : "▶ Start photoshoot"}</button>
          </>
        )}
        {st?.shoot && (
          <>
            <div className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}><b>1</b> Describe a shot and tap Take shot · <b>2</b> pay {who} · <b>3</b> End photoshoot. {st.shots.length} shot{st.shots.length === 1 ? "" : "s"} so far{st.shoot.paid ? ` · paid ${money(st.shoot.paid)}` : ""}.</div>
            {st.shots.length > 0 && <div style={{ display: "flex", gap: 8, overflowX: "auto" }}>{st.shots.map((s, i) => /* eslint-disable-next-line @next/next/no-img-element */ <img key={s.mediaId} src={s.url} alt={`Shot ${i + 1}`} style={{ height: 80, width: 60, objectFit: "cover", borderRadius: 8, flexShrink: 0 }} />)}</div>}
            <textarea value={desc} onChange={e => setDesc(e.target.value)} rows={3} maxLength={1500} data-testid="dm-shoot-desc" placeholder={`What's the shot? e.g. ${who} in a white dress against a plain backdrop, over-the-shoulder pose`} style={{ resize: "vertical", borderRadius: 12 }} />
            <label className="row" style={{ gap: 10, fontSize: 13 }}>
              <input type="checkbox" checked={withMe} onChange={e => setWithMe(e.target.checked)} data-testid="dm-shoot-withme" style={{ width: 20, height: 20, flexShrink: 0 }} />
              <span>🙋 Me in the shot too</span>
            </label>
            <PlacePhotoPick value={sameBg ? "" : place} onChange={p => { setPlace(p); if (p) setSameBg(false); }} title="📍 Studio backdrop" />
            {st.shots.length > 0 && <label className="row" style={{ gap: 10, fontSize: 13 }}>
              <input type="checkbox" checked={sameBg} onChange={e => { setSameBg(e.target.checked); if (e.target.checked) setPlace(""); }} data-testid="dm-shoot-samebg" style={{ width: 20, height: 20, flexShrink: 0 }} />
              <span>Same background as the first shot</span>
            </label>}
            <button className="btn" onClick={shoot} disabled={!!busy || desc.trim().length < 5} data-testid="dm-shoot-take">{busy === "shot" ? `Shooting… about a minute` : "📸 Take shot"}</button>
            {calls.length > 0 && <div style={{ fontSize: 13, fontWeight: 700 }}>📣 Sign {who} up for a casting call
              <div className="row" style={{ gap: 6, marginTop: 6 }}>
                <select value={callId} onChange={e => setCallId(e.target.value)} aria-label="Casting call" data-testid="dm-shoot-call" style={{ flex: 1, minWidth: 0, borderRadius: 12 }}>
                  <option value="">Pick a casting call…</option>
                  {calls.map(c => <option key={c.id} value={c.id}>{c.title}{c.when ? ` · ${c.when}` : ""}{c.fee ? ` · ${money(c.fee)}` : ""}</option>)}
                </select>
                <button type="button" className="btn" onClick={signUp} disabled={!!busy || !callId} data-testid="dm-shoot-signup">{busy === "signup" ? "Signing up…" : "Sign up"}</button>
              </div>
            </div>}
            <div style={{ fontSize: 13, fontWeight: 700 }}>💵 Pay {who} <span className="muted" style={{ fontWeight: 500 }}>· you have {money(st.wallet)}</span>
              {!!st.agreed && <div className="muted" style={{ fontWeight: 500, fontSize: 12, marginTop: 2 }}>🤝 Agreed pay: {money(st.agreed)}. Pay more and it counts as a bonus she&apos;ll notice.</div>}
              <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                <input value={fee} onChange={e => setFee(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))} inputMode="numeric" placeholder="0" aria-label="Amount" data-testid="dm-shoot-fee" style={{ width: 110, borderRadius: 12 }} />
                {FEES.map(f => <button key={f} type="button" className="ghost" onClick={() => setFee(String(f))} style={{ padding: "4px 10px", fontSize: 12 }}>{money(f)}</button>)}
                <button className="btn" onClick={pay} disabled={!!busy || !(Number(fee) > 0)} data-testid="dm-shoot-pay" style={{ padding: "6px 14px" }}>{busy === "pay" ? "…" : "Pay"}</button>
              </div>
            </div>
            <button className="ghost" onClick={end} disabled={!!busy} data-testid="dm-shoot-end" style={{ color: "var(--bad)" }}>✅ End photoshoot</button>
          </>
        )}
        {msg && <div style={{ fontSize: 13 }}>{msg}</div>}
        {err && <div style={{ color: "var(--bad)", fontSize: 13 }}>⚠️ {err}</div>}
      </div>
    </div>
  );
}
