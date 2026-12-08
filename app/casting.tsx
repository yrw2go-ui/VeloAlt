"use client";
// 📣 Casting calls: post one from your agency, then see who signed up (and why or why not), book them and pay them.
import { useEffect, useState } from "react";
import { api } from "./lib/api";
import { useBack } from "./lib/back";
import { confirmAsk } from "./lib/dialog";

const LOOKS = ["Swimwear", "Athletic / fitness", "Evening gown / formal", "Casual / streetwear", "Editorial / high fashion", "Business / corporate", "Other"];
const BOLD = ["fully modest", "modest", "casual and covered", "everyday fashion", "fitted and stylish", "swimwear / athletic", "swimwear, a bit daring", "daring", "very daring", "bold", "boldest (still tasteful)"];
const money = (n: number) => `$${n.toLocaleString("en-US")}`;
const FEES = [0, 250, 500, 1000];

const overlay = { position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 3200 } as const;
const card = { width: "100%", maxWidth: 560, maxHeight: "92dvh", overflowY: "auto", borderBottomLeftRadius: 0, borderBottomRightRadius: 0, display: "flex", flexDirection: "column", gap: 10, padding: 14 } as const;
const logo = { borderRadius: "50%" } as const;

/** 📣 Write the casting call and post it. */
export function CastingSheet({ onClose, onPosted, pic }: { onClose: () => void; onPosted: (postId: string) => void; pic?: { mediaId: string; url: string } }) {
  useBack(true, onClose); // the phone's back button closes this, one step at a time
  const [title, setTitle] = useState("");
  const [look, setLook] = useState(LOOKS[0]);
  const [other, setOther] = useState("");
  const [details, setDetails] = useState("");
  const [fee, setFee] = useState("500");
  const [bold, setBold] = useState(5);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<{ postId: string; signed: number; passed: number } | null>(null);
  const post = async () => {
    setBusy(true); setErr("");
    try {
      const body = { action: "casting.create", title, attire: look === "Other" ? other : look, details, fee: Number(fee) || 0, boldness: bold, ...(pic ? { mediaId: pic.mediaId } : {}) };
      let r = await api<{ posted?: boolean; answers?: { id: string; name: string; ok: boolean; line: string }[]; postId: string; signed: number; passed: number }>("/api/pica", body);
      if (r.posted === false) {
        // 🙋 She said no to her picture going up. You can still post it — it can hurt her trust and happiness.
        const no = (r.answers || []).filter(a => !a.ok);
        if (!(await confirmAsk(`${no.map(a => a.name).join(", ")} said no: "${no[0]?.line || ""}" If you post it anyway it can really hurt ${no.length > 1 ? "their" : "her"} trust and happiness — some won't mind, some will, depending on the picture. Post it anyway?`, { yes: "Post anyway", danger: true }))) { setBusy(false); return; }
        r = await api("/api/pica", { ...body, overrideIds: no.map(a => a.id), theirLines: Object.fromEntries(no.map(a => [a.id, a.line])) });
      }
      setDone(r);
    }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't post it."); }
    setBusy(false);
  };
  return (
    <div role="dialog" aria-modal="true" data-testid="casting-sheet" style={overlay} onClick={onClose}>
      <div className="card" onClick={e => e.stopPropagation()} style={card}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div className="row" style={{ gap: 8, fontWeight: 800, fontSize: 17 }}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src="/a-plus-modeling.png" alt="A+ Modeling" width={32} height={32} style={logo} /> 📣 Casting call</div>
          <button className="ghost" onClick={onClose} aria-label="Close" style={{ padding: "4px 10px" }}>✕</button>
        </div>
        {done ? (
          <>
            <div style={{ fontSize: 15 }}>✅ Posted on Pica. <b>{done.signed}</b> signed up, <b>{done.passed}</b> passed.</div>
            <div className="muted" style={{ fontSize: 12 }}>Open the post to see who signed up, why the others passed, and to book and pay.</div>
            <button className="btn" onClick={() => onPosted(done.postId)} data-testid="casting-done">Done</button>
          </>
        ) : (
          <>
            {pic && <div className="row" style={{ gap: 10, fontSize: 13 }}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={pic.url} alt="Example look" style={{ width: 64, height: 64, objectFit: "cover", borderRadius: 10 }} /><span className="muted">This picture goes on the post as the example look.</span></div>}
            <input value={title} onChange={e => setTitle(e.target.value)} maxLength={100} data-testid="casting-title" placeholder="e.g. Swimsuit magazine cover shoot" aria-label="Casting call title" style={{ borderRadius: 12 }} />
            <label style={{ fontSize: 13, fontWeight: 700 }}>Attire
              <select value={look} onChange={e => setLook(e.target.value)} data-testid="casting-look" style={{ marginTop: 4, display: "block", width: "100%" }}>
                {LOOKS.map(l => <option key={l}>{l}</option>)}
              </select>
            </label>
            {look === "Other" && <input value={other} onChange={e => setOther(e.target.value)} maxLength={80} placeholder="What will they wear?" aria-label="Attire" style={{ borderRadius: 12 }} />}
            <label style={{ fontSize: 13, fontWeight: 700 }}>How daring is the look? <span className="muted" style={{ fontWeight: 500 }}>· {BOLD[bold]}</span>
              <input type="range" min={0} max={10} value={bold} onChange={e => setBold(Number(e.target.value))} data-testid="casting-bold" style={{ width: "100%", marginTop: 4 }} />
              <span className="muted" style={{ fontWeight: 500, fontSize: 11 }}>Each of them decides from her own personality — a bolder look means fewer say yes.</span>
            </label>
            <textarea value={details} onChange={e => setDetails(e.target.value)} rows={3} maxLength={600} data-testid="casting-details" placeholder="What's the shoot, where, when, what you're looking for…" style={{ resize: "vertical", borderRadius: 12 }} />
            <div style={{ fontSize: 13, fontWeight: 700 }}>💵 Pay per model
              <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                <input value={fee} onChange={e => setFee(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))} inputMode="numeric" data-testid="casting-fee" aria-label="Pay per model" style={{ width: 110, borderRadius: 12 }} />
                {FEES.map(f => <button key={f} type="button" className="ghost" onClick={() => setFee(String(f))} style={{ padding: "4px 10px", fontSize: 12 }}>{f ? money(f) : "Unpaid"}</button>)}
              </div>
            </div>
            {err && <div style={{ color: "var(--bad)", fontSize: 13 }}>⚠️ {err}</div>}
            <button className="btn" onClick={post} disabled={busy || title.trim().length < 3} data-testid="casting-post">{busy ? "Posting… they're deciding" : "📣 Post casting call"}</button>
          </>
        )}
      </div>
    </div>
  );
}

type App = { id: string; characterId: string | null; accountId: string | null; name: string; portrait: string | null; decision: "yes" | "no"; reason: string; status: string; paid: boolean };
type Got = { casting: { id: string; title: string; attire: string; fee: number; boldness: number; signed: number }; apps: App[]; wallet: number };

/** 👀 Who signed up, who passed and why — book the ones you want, then pay them. */
export function ApplicantsSheet({ postId, onClose, onReach }: { postId: string; onClose: () => void; onReach?: (a: { characterId: string | null; accountId: string | null }) => void }) {
  useBack(true, onClose); // the phone's back button closes this, one step at a time
  const [g, setG] = useState<Got | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const load = () => api<Got>("/api/pica", { action: "casting.get", id: postId }).then(setG).catch(e => setErr(e instanceof Error ? e.message : "Couldn't load it."));
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const act = async (a: App, action: "casting.book" | "casting.pay") => {
    setBusy(a.id); setErr("");
    try { await api("/api/pica", { action, appId: a.id }); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : "That didn't go through."); }
    setBusy("");
  };
  const row = (a: App) => (
    <div key={a.id} data-testid={`applicant-${a.name}`} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "8px 0", borderTop: "1px solid var(--border)" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {a.portrait ? <img src={a.portrait} alt={a.name} width={40} height={40} style={{ width: 40, height: 40, borderRadius: "50%", objectFit: "cover", objectPosition: "top", flexShrink: 0 }} /> : <span style={{ width: 40, height: 40, borderRadius: "50%", background: "var(--surface2)", flexShrink: 0 }} />}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 800, fontSize: 14 }}>{a.name} <span className="muted" style={{ fontWeight: 500, fontSize: 12 }}>{a.decision === "yes" ? (a.status === "booked" ? "· ✅ booked" : "· signed up") : "· passed"}{a.paid ? " · 💵 paid" : ""}</span></div>
        <div className="muted" style={{ fontSize: 13 }}>&ldquo;{a.reason}&rdquo;</div>
      </div>
      {a.decision === "yes" && onReach && <button className="ghost" onClick={() => { onReach({ characterId: a.characterId, accountId: a.accountId }); onClose(); }} data-testid={`reach-${a.name}`} style={{ padding: "4px 10px", fontSize: 13 }}>💬 Reach out</button>}
      {a.decision === "yes" && a.status === "applied" && <button className="btn" disabled={!!busy} onClick={() => act(a, "casting.book")} data-testid={`book-${a.name}`} style={{ padding: "4px 12px", fontSize: 13 }}>{busy === a.id ? "…" : "Book"}</button>}
      {a.status === "booked" && !a.paid && !!g && g.casting.fee > 0 && <button className="btn" disabled={!!busy} onClick={() => act(a, "casting.pay")} data-testid={`pay-${a.name}`} style={{ padding: "4px 12px", fontSize: 13 }}>{busy === a.id ? "…" : `Pay ${money(g.casting.fee)}`}</button>}
    </div>
  );
  return (
    <div role="dialog" aria-modal="true" data-testid="applicants-sheet" style={overlay} onClick={onClose}>
      <div className="card" onClick={e => e.stopPropagation()} style={card}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div style={{ fontWeight: 800, fontSize: 17 }}>📣 {g?.casting.title || "Casting call"}</div>
          <button className="ghost" onClick={onClose} aria-label="Close" style={{ padding: "4px 10px" }}>✕</button>
        </div>
        {!g && !err && <div className="muted">Loading…</div>}
        {g && <div className="muted" style={{ fontSize: 12 }}>{g.casting.attire} · {g.casting.fee ? `${money(g.casting.fee)} per model` : "unpaid"} · you have {money(g.wallet)}</div>}
        {g && g.apps.filter(a => a.decision === "yes").map(row)}
        {g && g.apps.some(a => a.decision === "no") && <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>Passed</div>}
        {g && g.apps.filter(a => a.decision === "no").map(row)}
        {g && !g.apps.length && <div className="muted">Nobody has responded yet.</div>}
        {err && <div style={{ color: "var(--bad)", fontSize: 13 }}>⚠️ {err}</div>}
      </div>
    </div>
  );
}
