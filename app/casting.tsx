"use client";
// 📣 Casting calls: post one from your agency, then see who signed up (and why or why not), book them and pay them.
// After posting you can change the pay (everyone reconsiders) and set how many models you need (1–8; blank = up to 8).
import { useEffect, useState } from "react";
import { api } from "./lib/api";
import { useBack } from "./lib/back";
import { confirmAsk } from "./lib/dialog";

const LOOKS = ["Swimwear", "Athletic / fitness", "Evening gown / formal", "Casual / streetwear", "Editorial / high fashion", "Business / corporate", "Other"];
// Keep in sync with BOLD_LABELS in app/lib/casting.ts — top end is explicit.
const BOLD = ["fully modest", "modest", "casual and covered", "everyday fashion", "fitted and stylish", "swimwear / athletic", "swimwear, a bit daring", "daring", "very daring, partial nudity possible", "bold / nude possible", "boldest (explicit nudity and sexuality possible)"];
const money = (n: number) => `$${n.toLocaleString("en-US")}`;
const FEES = [0, 250, 500, 1000, 2000];
const SLOTS = [0, 1, 2, 3, 4, 5, 6, 7, 8]; // 0 = no fixed limit (up to 8)

const overlay = { position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 3200 } as const;
const card = { width: "100%", maxWidth: 560, maxHeight: "92dvh", overflowY: "auto", borderBottomLeftRadius: 0, borderBottomRightRadius: 0, display: "flex", flexDirection: "column", gap: 10, padding: 14 } as const;
const logo = { borderRadius: "50%" } as const;

/** 📣 Write the casting call and post it.
 *  pic (optional): example-look photo from the gallery — sent as mediaId. */
export function CastingSheet({ pic, onClose, onPosted }: { pic?: { mediaId: string; url: string }; onClose: () => void; onPosted: (postId: string) => void }) {
  useBack(true, onClose);
  const [title, setTitle] = useState("");
  const [look, setLook] = useState(LOOKS[0]);
  const [other, setOther] = useState("");
  const [details, setDetails] = useState("");
  const [fee, setFee] = useState("500");
  const [bold, setBold] = useState(5);
  const [day, setDay] = useState(""); // 🗓️ when the shoot is, so they know if they need to call off work or skip class
  const [time, setTime] = useState("");
  const [slots, setSlots] = useState(0); // 0 = open up to 8
  const [who, setWho] = useState<"any" | "female" | "male">("any");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<{ postId: string; signed: number; passed: number } | null>(null);
  const post = async () => {
    if (busy || done) return; // no double-post
    setBusy(true); setErr("");
    try {
      setDone(await api<{ postId: string; signed: number; passed: number }>("/api/pica", {
        action: "casting.create",
        title,
        attire: look === "Other" ? other : look,
        details,
        fee: Number(fee) || 0,
        boldness: bold,
        day, time,
        slots,
        who,
        ...(pic?.mediaId ? { mediaId: pic.mediaId } : {}),
      }));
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
            <div className="muted" style={{ fontSize: 12 }}>Open the post to see who signed up, why the others passed, and to book and pay. You can change the pay later — everyone will reconsider.</div>
            <button className="btn" onClick={() => onPosted(done.postId)} data-testid="casting-done">Done</button>
          </>
        ) : (
          <>
            {pic?.url && (
              <div className="row" style={{ gap: 10, alignItems: "center" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={pic.url} alt="Example look" width={56} height={72} style={{ width: 56, height: 72, objectFit: "cover", borderRadius: 8, objectPosition: "top" }} />
                <span className="muted" style={{ fontSize: 12 }}>Example look from your gallery — models will see this as the reference.</span>
              </div>
            )}
            <input value={title} onChange={e => setTitle(e.target.value)} maxLength={100} data-testid="casting-title" placeholder="e.g. Swimsuit magazine cover shoot" aria-label="Casting call title" style={{ borderRadius: 12 }} />
            <label style={{ fontSize: 13, fontWeight: 700 }}>Attire
              <select value={look} onChange={e => setLook(e.target.value)} data-testid="casting-look" style={{ marginTop: 4, display: "block", width: "100%" }}>
                {LOOKS.map(l => <option key={l}>{l}</option>)}
              </select>
            </label>
            {look === "Other" && <input value={other} onChange={e => setOther(e.target.value)} maxLength={80} placeholder="What will they wear?" aria-label="Attire" style={{ borderRadius: 12 }} />}
            <label style={{ fontSize: 13, fontWeight: 700 }}>How daring is the look? <span className="muted" style={{ fontWeight: 500 }}>· {BOLD[bold]}</span>
              <input type="range" min={0} max={10} value={bold} onChange={e => setBold(Number(e.target.value))} data-testid="casting-bold" style={{ width: "100%", marginTop: 4 }} />
              <span className="muted" style={{ fontWeight: 500, fontSize: 11 }}>Each of them decides from her own personality — a bolder look means fewer say yes. At the top end, the shoot can be fully explicit (nudity / sexual content).</span>
            </label>
            <div style={{ fontSize: 13, fontWeight: 700 }}>🗓️ When is the shoot?
              <div className="row" style={{ gap: 8, marginTop: 4 }}>
                <input type="date" value={day} min={new Date().toLocaleDateString("en-CA")} onChange={e => setDay(e.target.value)} aria-label="Shoot day" data-testid="casting-day" style={{ flex: 1 }} />
                <input type="time" value={time} onChange={e => setTime(e.target.value)} aria-label="Start time" data-testid="casting-time" style={{ flex: 1 }} />
              </div>
              <span className="muted" style={{ fontWeight: 500, fontSize: 11 }}>They see this, so they know if they&apos;d have to call off work, skip class, or can&apos;t make it. Booked ones land on your Today list as one group shoot.</span>
            </div>
            <textarea value={details} onChange={e => setDetails(e.target.value)} rows={3} maxLength={600} data-testid="casting-details" placeholder="What's the shoot, where, when, what you're looking for…" style={{ resize: "vertical", borderRadius: 12 }} />
            <label style={{ fontSize: 13, fontWeight: 700 }}>Open to
              <select value={who} onChange={e => setWho(e.target.value as "any" | "female" | "male")} data-testid="casting-who" style={{ marginTop: 4, display: "block", width: "100%" }}>
                <option value="any">Anyone</option>
                <option value="female">Women only</option>
                <option value="male">Men only</option>
              </select>
            </label>
            <label style={{ fontSize: 13, fontWeight: 700 }}>Models needed
              <select value={slots} onChange={e => setSlots(Number(e.target.value))} data-testid="casting-slots" style={{ marginTop: 4, display: "block", width: "100%" }}>
                {SLOTS.map(n => <option key={n} value={n}>{n === 0 ? "No fixed limit (up to 8)" : `${n}`}</option>)}
              </select>
              <span className="muted" style={{ fontWeight: 500, fontSize: 11 }}>If more people sign up than you need, you choose who to book.</span>
            </label>
            <div style={{ fontSize: 13, fontWeight: 700 }}>💵 Pay per model
              <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                <input value={fee} onChange={e => setFee(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))} inputMode="numeric" data-testid="casting-fee" aria-label="Pay per model" style={{ width: 110, borderRadius: 12 }} />
                {FEES.map(f => <button key={f} type="button" className="ghost" onClick={() => setFee(String(f))} style={{ padding: "4px 10px", fontSize: 12 }}>{f ? money(f) : "Unpaid"}</button>)}
              </div>
            </div>
            {err && <div style={{ color: "var(--bad)", fontSize: 13 }}>⚠️ {err}</div>}
            <button className="btn" onClick={post} disabled={busy || title.trim().length < 3 || !day || !time} data-testid="casting-post">{busy ? "Posting… they're deciding" : "📣 Post casting call"}</button>
          </>
        )}
      </div>
    </div>
  );
}

type App = { id: string; characterId: string | null; accountId: string | null; name: string; portrait: string | null; decision: "yes" | "no"; reason: string; status: string; paid: boolean };
type Got = { casting: { id: string; title: string; attire: string; fee: number; boldness: number; slots: number; signed: number; booked: number }; apps: App[]; wallet: number };

/** 👀 Who signed up, who passed and why — book the ones you want (up to slots / 8), change pay to resend reconsider, then pay them. */
export function ApplicantsSheet({ postId, onClose, onReach }: { postId: string; onClose: () => void; onReach?: (a: { characterId: string | null; accountId: string | null }) => void }) {
  useBack(true, onClose);
  const [g, setG] = useState<Got | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [editFee, setEditFee] = useState("");
  const [adding, setAdding] = useState(false);
  const [pool, setPool] = useState<{ kind: "character" | "person"; id: string; name: string }[]>([]);
  const [pick, setPick] = useState(""); // "character:<id>" or "person:<id>"
  const openAdd = () => { setAdding(true); api<{ people: typeof pool }>("/api/pica", { action: "casting.candidates" }).then(r => setPool(r.people)).catch(() => {}); };
  const addHer = async () => {
    if (!g || !pick) return;
    const [kind, who] = pick.split(":");
    setBusy("add"); setErr("");
    try {
      if (kind === "character") await api("/api/pica", { action: "casting.signupChars", castingId: g.casting.id, characterIds: [who] });
      else await api("/api/pica", { action: "casting.signup", id: who, castingId: g.casting.id });
      setPick(""); setAdding(false); await load();
    } catch (e) { setErr(e instanceof Error ? e.message : "That didn't go through."); }
    setBusy("");
  };
  const load = () => api<Got>("/api/pica", { action: "casting.get", id: postId }).then(r => { setG(r); setEditFee(String(r.casting.fee)); }).catch(e => setErr(e instanceof Error ? e.message : "Couldn't load it."));
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const act = async (a: App, action: "casting.book" | "casting.pay") => {
    setBusy(a.id); setErr("");
    try { await api("/api/pica", { action, appId: a.id }); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : "That didn't go through."); }
    setBusy("");
  };
  const saveFee = async () => {
    if (!g) return;
    const n = Number(editFee) || 0;
    if (n === g.casting.fee) return;
    setBusy("fee"); setErr("");
    try {
      await api("/api/pica", { action: "casting.updateFee", castingId: g.casting.id, fee: n });
      await load();
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't update pay."); }
    setBusy("");
  };
  const slots = g?.casting.slots ?? 0;
  const limit = slots > 0 ? slots : 8;
  const booked = g?.casting.booked ?? 0;
  const full = booked >= limit;
  const row = (a: App) => (
    <div key={a.id} data-testid={`applicant-${a.name}`} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "8px 0", borderTop: "1px solid var(--border)" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {a.portrait ? <img src={a.portrait} alt={a.name} width={40} height={40} style={{ width: 40, height: 40, borderRadius: "50%", objectFit: "cover", objectPosition: "top", flexShrink: 0 }} /> : <span style={{ width: 40, height: 40, borderRadius: "50%", background: "var(--surface2)", flexShrink: 0 }} />}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 800, fontSize: 14 }}>{a.name} <span className="muted" style={{ fontWeight: 500, fontSize: 12 }}>{a.decision === "yes" ? (a.status === "booked" ? "· ✅ booked" : "· signed up") : "· passed"}{a.paid ? " · 💵 paid" : ""}</span></div>
        <div className="muted" style={{ fontSize: 13 }}>&ldquo;{a.reason}&rdquo;</div>
      </div>
      {a.decision === "yes" && onReach && <button className="ghost" onClick={() => { onReach({ characterId: a.characterId, accountId: a.accountId }); onClose(); }} data-testid={`reach-${a.name}`} style={{ padding: "4px 10px", fontSize: 13 }}>💬 Reach out</button>}
      {a.decision === "yes" && a.status === "applied" && (
        <button className="btn" disabled={!!busy || full} onClick={() => act(a, "casting.book")} data-testid={`book-${a.name}`} style={{ padding: "4px 12px", fontSize: 13 }} title={full ? `Already booked ${booked}/${limit}` : undefined}>
          {busy === a.id ? "…" : full ? "Full" : "Book"}
        </button>
      )}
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
        {g && (
          <div className="muted" style={{ fontSize: 12 }}>
            {g.casting.attire}
            {" · "}
            {slots > 0 ? `need ${slots}` : "up to 8"}
            {" · "}
            booked {booked}/{limit}
            {" · "}
            you have {money(g.wallet)}
          </div>
        )}
        {g && (
          <div style={{ fontSize: 13, fontWeight: 700 }}>
            💵 Pay per model
            <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap", alignItems: "center" }}>
              <input value={editFee} onChange={e => setEditFee(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))} inputMode="numeric" data-testid="casting-edit-fee" aria-label="Pay per model" style={{ width: 110, borderRadius: 12 }} />
              {FEES.map(f => <button key={f} type="button" className="ghost" onClick={() => setEditFee(String(f))} style={{ padding: "4px 10px", fontSize: 12 }}>{f ? money(f) : "Unpaid"}</button>)}
              <button className="btn" disabled={busy === "fee" || (Number(editFee) || 0) === g.casting.fee} onClick={saveFee} data-testid="casting-save-fee" style={{ padding: "4px 12px", fontSize: 13 }}>
                {busy === "fee" ? "Sending…" : "Update pay & resend"}
              </button>
            </div>
            <div className="muted" style={{ fontWeight: 500, fontSize: 11, marginTop: 4 }}>Changing pay only re-asks people who passed. Anyone already signed up stays in.</div>
          </div>
        )}
        {g && full && g.apps.some(a => a.decision === "yes" && a.status === "applied") && (
          <div className="muted" style={{ fontSize: 12 }}>Slots are full ({booked}/{limit}). Pick carefully — book only who you want.</div>
        )}
        {g && g.apps.some(a => a.status === "booked") && (
          <div style={{ fontWeight: 700, fontSize: 13, marginTop: 4 }}>✅ Booked for the shoot ({booked}/{limit})</div>
        )}
        {g && (adding
          ? <div style={{ fontSize: 13, fontWeight: 700 }}>➕ Add someone you talked into it
            <div className="row" style={{ gap: 6, marginTop: 6 }}>
              <select value={pick} onChange={e => setPick(e.target.value)} aria-label="Who" data-testid="casting-add-pick" style={{ flex: 1, minWidth: 0, borderRadius: 12 }}>
                <option value="">Pick who…</option>
                {pool.filter(p => !g.apps.some(a => a.status === "booked" && (a.characterId === p.id || a.accountId === p.id))).map(p => <option key={`${p.kind}:${p.id}`} value={`${p.kind}:${p.id}`}>{p.name}{p.kind === "person" ? " (Pica)" : ""}</option>)}
              </select>
              <button className="btn" disabled={!!busy || !pick} onClick={addHer} data-testid="casting-add-go" style={{ padding: "4px 12px", fontSize: 13 }}>{busy === "add" ? "Adding…" : "Sign up & book"}</button>
              <button className="ghost" onClick={() => setAdding(false)} style={{ padding: "4px 10px" }}>✕</button>
            </div>
          </div>
          : <button className="ghost" onClick={openAdd} data-testid="casting-add" style={{ alignSelf: "flex-start", padding: "6px 12px", fontSize: 13 }}>➕ Add someone I talked into it</button>)}
        {g && g.apps.filter(a => a.status === "booked").map(row)}
        {g && g.apps.some(a => a.decision === "yes" && a.status !== "booked") && (
          <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>Signed up — not booked yet</div>
        )}
        {g && g.apps.filter(a => a.decision === "yes" && a.status !== "booked").map(row)}
        {g && g.apps.some(a => a.decision === "no") && <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>Passed</div>}
        {g && g.apps.filter(a => a.decision === "no").map(row)}
        {g && !g.apps.length && <div className="muted">Nobody has responded yet.</div>}
        {err && <div style={{ color: "var(--bad)", fontSize: 13 }}>⚠️ {err}</div>}
      </div>
    </div>
  );
}

type Row = { id: string; postId: string | null; title: string; attire: string; fee: number; when: string; signed: number; booked: number; unpaid: number; closed: boolean; cancelled: boolean };

/** 📋 All your casting calls in one place, with a way to close each one. */
export function CastingList({ onClose, onReach }: { onClose: () => void; onReach?: (a: { characterId: string | null; accountId: string | null }) => void }) {
  useBack(true, onClose);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [wallet, setWallet] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const load = () => api<{ castings: Row[]; wallet: number }>("/api/pica", { action: "casting.list" }).then(r => { setRows(r.castings); setWallet(r.wallet); }).catch(e => setErr(e instanceof Error ? e.message : "Couldn't load them."));
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const close = async (r: Row) => {
    const owe = r.unpaid > 0 && r.fee > 0 ? ` It pays everyone booked who hasn't been paid (${r.unpaid} × ${money(r.fee)}).` : "";
    if (!(await confirmAsk(`Close "${r.title}"? It's treated as done, even if the shoot didn't happen.${owe} Are you sure?`, { yes: "Close it" }))) return;
    setBusy(r.id); setErr(""); setMsg("");
    try { const x = await api<{ paid: number; people: number }>("/api/pica", { action: "casting.close", id: r.id }); setMsg(`✅ Closed "${r.title}"${x.paid ? ` — paid ${money(x.paid)}` : ""}.`); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : "That didn't go through."); }
    setBusy("");
  };
  const cancel = async (r: Row) => {
    const paidN = r.booked - r.unpaid;
    const warn = r.booked === 0 ? "Nobody is booked, so nobody will be told." : `${r.booked} booked will be told it was cancelled by a third party, not by you (they don't have to answer).${paidN > 0 && r.fee > 0 ? ` ${paidN} already paid owe back half (${money(Math.floor(r.fee / 2))} each) — it comes back to your spending money.` : ""}`;
    if (!(await confirmAsk(`Cancel the "${r.title}" shoot? ${warn} Are you sure?`, { yes: "Cancel shoot", danger: true }))) return;
    setBusy(r.id); setErr(""); setMsg("");
    try { const x = await api<{ told: number; refund: number }>("/api/pica", { action: "casting.cancel", id: r.id }); setMsg(`🚫 Cancelled "${r.title}"${x.refund ? ` — ${money(x.refund)} paid back to you` : ""}.`); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : "That didn't go through."); }
    setBusy("");
  };
  return (
    <div role="dialog" aria-modal="true" data-testid="casting-list" style={overlay} onClick={onClose}>
      <div className="card" onClick={e => e.stopPropagation()} style={card}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div style={{ fontWeight: 800, fontSize: 17 }}>📣 Casting calls <span className="muted" style={{ fontWeight: 500, fontSize: 12 }}>· you have {money(wallet)}</span></div>
          <button className="ghost" onClick={onClose} aria-label="Close" style={{ padding: "4px 10px" }}>✕</button>
        </div>
        {!rows && !err && <div className="muted">Loading…</div>}
        {rows && !rows.length && <div className="muted">No casting calls yet. Post one with the 📣 button.</div>}
        {(rows || []).map(r => (
          <div key={r.id} data-testid="casting-row" style={{ borderTop: "1px solid var(--border)", paddingTop: 8, opacity: r.closed ? 0.55 : 1 }}>
            <div style={{ fontWeight: 700 }}>{r.title} {r.closed && <span className="muted" style={{ fontWeight: 500, fontSize: 12 }}>· {r.cancelled ? "cancelled" : "closed"}</span>}</div>
            <div className="muted" style={{ fontSize: 12 }}>{[r.when, r.attire, r.fee ? `${money(r.fee)} per model` : "unpaid"].filter(Boolean).join(" · ")}</div>
            <div className="muted" style={{ fontSize: 12 }}>{r.signed} signed up · {r.booked} booked{r.unpaid ? ` · ${r.unpaid} unpaid` : ""}</div>
            <div className="row" style={{ gap: 6, marginTop: 6 }}>
              {r.postId && <button className="ghost" onClick={() => setOpen(r.postId)} style={{ padding: "4px 10px", fontSize: 13 }} data-testid="casting-row-open">See who signed up</button>}
              {!r.closed && <button className="btn" disabled={!!busy} onClick={() => void close(r)} data-testid="casting-row-close" style={{ padding: "4px 12px", fontSize: 13 }}>{busy === r.id ? "…" : "✅ Close"}</button>}
              {!r.closed && <button className="ghost" disabled={!!busy} onClick={() => void cancel(r)} data-testid="casting-row-cancel" style={{ padding: "4px 12px", fontSize: 13, color: "var(--bad)" }}>🚫 Cancel shoot</button>}
            </div>
          </div>
        ))}
        {msg && <div style={{ fontSize: 13 }}>{msg}</div>}
        {err && <div style={{ color: "var(--bad)", fontSize: 13 }}>⚠️ {err}</div>}
      </div>
      {open && <ApplicantsSheet postId={open} onReach={onReach} onClose={() => { setOpen(null); void load(); }} />}
    </div>
  );
}
