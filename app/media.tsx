"use client";
// 🎨 A photo or video Velo or a character sent. While it's being made it shows a
// placeholder and keeps checking (never gives up on its own — the server decides).
// Once ready the chat shows a small thumbnail (fast, light on data) that fits on
// screen; the full photo or the video loads only when tapped (full screen).
import { useEffect, useRef, useState } from "react";
import { useBack } from "./lib/back";
import { stamp } from "./lib/when";
import { data } from "./lib/api";

export type Media = { id: string; kind: "image" | "video"; status: "offered" | "declined" | "working" | "done" | "failed"; url: string | null; thumb?: string | null; caption?: string | null; reaction?: string | null; description?: string | null; kept?: boolean; subject?: string | null; social?: boolean; created_at?: string | null };

// ❤️ Reactions they can leave on a photo/video.
import { REACTIONS } from "./lib/reactions";
export { REACTIONS };

/** 😮 How many are offered before you ask for the rest. All twenty at once is a wall of faces
 *  that pushes the message about while you are trying to tap it. */
const FEW = 6;

/** The reaction row under a message, photo or video: a few to hand, ➕ for the rest, and tapping
 *  the one you chose takes it back. */
export function ReactionBar({ value, onPick }: { value: string | null | undefined; onPick: (r: string) => void }) {
  const [all, setAll] = useState(false);
  // The one you picked is always shown, even when it is further down the list.
  const shown = all ? [...REACTIONS] : [...new Set([...REACTIONS.slice(0, FEW), ...(value ? [value] : [])])];
  return (
    <div role="group" aria-label="React" data-testid="reactions" style={{ display: "flex", gap: 4, marginTop: 6, flexWrap: "wrap" }}>
      {shown.map(r => {
        const on = value === r;
        return (
          <button key={r} type="button" onClick={e => { e.stopPropagation(); onPick(r); }} aria-pressed={on} aria-label={`React ${r}`}
            style={{ fontSize: 18, lineHeight: 1, padding: "6px 8px", borderRadius: 999, cursor: "pointer", border: `1px solid ${on ? "var(--accent)" : "var(--border)"}`,
              background: on ? "rgba(124,140,255,0.22)" : "var(--surface2)", transform: on ? "scale(1.12)" : "none", transition: "transform .15s" }}>{r}</button>
        );
      })}
      {!all && (
        <button type="button" onClick={e => { e.stopPropagation(); setAll(true); }} data-testid="reactions-more" aria-label="More reactions"
          style={{ fontSize: 16, lineHeight: 1, padding: "6px 10px", borderRadius: 999, cursor: "pointer", border: "1px solid var(--border)", background: "var(--surface2)", color: "var(--muted)" }}>＋</button>
      )}
    </div>
  );
}

/**
 * 😍 Reacting to a photo. The row of faces is for choosing; once you've chosen, it gets out of
 * the way and leaves your pick sitting on the photo's corner, the way it does on a written
 * message. Tapping that pick brings the row back, so you can change it or take it off.
 */
export function PhotoReaction({ value, onPick, side = "left" }: { value: string | null | undefined; onPick: (r: string) => void; side?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  // Chosen, and not being changed: just the one you picked.
  if (value && !open) return (
    <div style={{ display: "flex", justifyContent: side === "right" ? "flex-end" : "flex-start", marginTop: -13, position: "relative", zIndex: 1 }}>
      <button type="button" data-testid="photo-reaction" aria-label={`You reacted ${value} — tap to change`} title="Tap to change"
        onClick={e => { e.stopPropagation(); setOpen(true); }}
        style={{ [side === "right" ? "marginRight" : "marginLeft"]: 6, fontSize: 15, lineHeight: 1, padding: "3px 5px", borderRadius: 999, cursor: "pointer",
          background: "var(--surface)", border: "1px solid var(--border)", boxShadow: "0 1px 3px rgba(0,0,0,.3)" }}>{value}</button>
    </div>
  );
  return <ReactionBar value={value} onPick={r => { setOpen(false); onPick(r); }} />;
}

/** 📋 The prompt a shoot picture was made from, with a copy button to its left. */
export function PromptCopy({ media }: { media: Media }) {
  const [done, setDone] = useState(false);
  const text = (media.description || "").trim();
  if (!text || media.kind !== "image" || media.status !== "done") return null;
  const copy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try { await navigator.clipboard.writeText(text); }
    catch {
      const t = document.createElement("textarea"); t.value = text; t.style.position = "fixed"; t.style.opacity = "0"; document.body.appendChild(t); t.select();
      try { document.execCommand("copy"); } catch { /* nothing more to try */ }
      document.body.removeChild(t);
    }
    setDone(true); setTimeout(() => setDone(false), 1500);
  };
  return (
    <div data-testid="prompt-copy" style={{ display: "flex", gap: 6, alignItems: "flex-start", marginTop: 4 }}>
      <button type="button" onClick={copy} aria-label="Copy the prompt" title="Copy the prompt" data-testid="prompt-copy-btn"
        style={{ flexShrink: 0, padding: "2px 8px", fontSize: 12, borderRadius: 8, cursor: "pointer", border: "1px solid var(--border)", background: "var(--surface2)", color: "var(--text)" }}>{done ? "✓ Copied" : "📋 Copy"}</button>
      <div className="muted" style={{ fontSize: 12, fontStyle: "italic", lineHeight: 1.35, display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden", wordBreak: "break-word" }}>{text}</div>
    </div>
  );
}

/** Keeps checking a photo/video until it's done (backs off from 4s to 15s; retries through errors). */
export function useMedia(initial: Media, onReady?: (m: Media) => void, onFailed?: () => void): Media {
  const [m, setM] = useState(initial);
  useEffect(() => {
    if (m.status !== "working") return;
    let stop = false, wait = 4000, t: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const r = await data<{ media: Media }>("media.check", { id: m.id });
        if (stop) return;
        if (r.media.status !== "working") { setM(r.media); if (r.media.status === "done") onReady?.(r.media); if (r.media.status === "failed") onFailed?.(); return; }
      } catch { /* offline or a hiccup: try again */ }
      if (!stop) { wait = Math.min(15000, wait * 1.4); t = setTimeout(tick, wait); }
    };
    t = setTimeout(tick, wait);
    return () => { stop = true; clearTimeout(t); };
  }, [m.id, m.status]); // eslint-disable-line react-hooks/exhaustive-deps
  return m;
}

const fit = { display: "block", width: "100%", maxHeight: "min(62dvh, 560px)", height: "auto", objectFit: "contain", borderRadius: 14, margin: "0 auto", background: "#000" } as const;

/** The photo/video itself (or its placeholder). */
export function MediaView({ media, onReady, onFailed, onAnswer, big = false, who = "Velo", choose = false }: { media: Media; onReady?: (m: Media) => void; onFailed?: () => void; onAnswer?: (m: Media) => void; big?: boolean; who?: string; choose?: boolean }) {
  const [cur, setCur] = useState(media);
  // 📸 Offered on their own: nothing is made until they accept.
  if (cur.status === "offered" || cur.status === "declined") return <OfferCard m={cur} who={who} big={big} choose={choose} onAnswer={x => { setCur(x); onAnswer?.(x); }} />;
  return <MediaShown key={cur.id + cur.status} media={cur} onRetried={setCur} onReady={onReady} onFailed={onFailed} big={big} />;
}

/** "Mira wants to send you a photo: 'my view from the balcony'" — Accept / No thanks. */
function OfferCard({ m, who, big, onAnswer, choose }: { m: Media; who: string; big: boolean; onAnswer: (m: Media) => void; choose?: boolean }) {
  // ☑️ "Use reference photos": ticked when the picture carries some (of her, or of someone she knows), unticked when it's made from words alone.
  const [info, setInfo] = useState<{ choice: boolean; on: boolean } | null>(null);
  const [useRefs, setUseRefs] = useState(true);
  useEffect(() => {
    if (!choose || m.status !== "offered") return;
    data<{ choice: boolean; on: boolean }>("media.offerinfo", { id: m.id }).then(r => { setInfo(r); setUseRefs(r.on); }).catch(() => {});
  }, [choose, m.id, m.status]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const what = m.kind === "image" ? "photo" : "video";
  const answer = async (yes: boolean) => {
    setBusy(true); setErr("");
    try { onAnswer((await data<{ media: Media }>(yes ? "media.accept" : "media.decline", yes && info?.choice ? { id: m.id, useRefs } : { id: m.id })).media); }
    catch (e) { setErr(e instanceof Error ? e.message : "Try again."); setBusy(false); }
  };
  return (
    <div data-testid={m.status === "offered" ? "media-offer" : "media-declined"} onClick={e => e.stopPropagation()}
      style={{ width: big ? "min(86vw, 360px)" : "min(72vw, 300px)", borderRadius: 14, padding: 14, display: "flex", flexDirection: "column", gap: 10, border: "1px solid var(--border, #374151)",
        background: m.status === "offered" ? "linear-gradient(135deg, rgba(124,140,255,.16), rgba(236,72,153,.12))" : "var(--surface2, #1f2937)", color: big ? "#fff" : "var(--text)" }}>
      <div style={{ fontWeight: 700, fontSize: 14 }}>{m.kind === "image" ? "📸" : "🎬"} {who} wants to send you a {what}</div>
      {m.description && <div style={{ fontSize: 13, opacity: 0.85, fontStyle: "italic" }}>“{m.description}”</div>}
      {m.status === "offered" && info?.choice && (
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }} data-testid="offer-use-refs">
          <input type="checkbox" checked={useRefs} onChange={e => setUseRefs(e.target.checked)} disabled={busy} style={{ width: 18, height: 18, accentColor: "var(--accent)" }} />
          Use reference photos
        </label>
      )}
      {m.status === "offered" ? (
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" disabled={busy} onClick={() => answer(true)} data-testid="offer-accept" style={{ flex: 1, padding: "8px 12px" }}>Accept</button>
          <button className="ghost" disabled={busy} onClick={() => answer(false)} data-testid="offer-decline" style={{ flex: 1, padding: "8px 12px" }}>No thanks</button>
        </div>
      ) : <div className="muted" style={{ fontSize: 12 }}>You said no thanks to this one.</div>}
      {err && <div style={{ color: "var(--bad)", fontSize: 12 }}>⚠️ {err}</div>}
    </div>
  );
}

/** 📵 Didn't send — and ↻ Try again starts it over from the same prompt (say, once the picture
 *  service has credits again). */
function Failed({ m, onRetried }: { m: Media; onRetried?: (m: Media) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [stopped, setStopped] = useState(false);
  const stop = async () => {
    setBusy(true); setErr("");
    try { await data("media.cancel", { id: m.id }); setStopped(true); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't stop it."); }
    setBusy(false);
  };
  // ✏️ ↻ Try again first shows the prompt (photos only), to send as it is or change; its reference pictures stay attached.
  const [edit, setEdit] = useState<string | null>(null);
  const send = async (prompt?: string) => {
    setBusy(true); setErr("");
    try { const r = await data<{ media: Media }>("media.retry", { id: m.id, ...(prompt !== undefined ? { prompt } : {}) }); setEdit(null); onRetried?.(r.media); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't try again."); setBusy(false); }
  };
  const retry = async () => {
    if (m.kind !== "image") return send();
    setBusy(true); setErr("");
    try { setEdit((await data<{ prompt: string }>("media.retry.draft", { id: m.id })).prompt); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't open it."); }
    setBusy(false);
  };
  return (
    <div className="muted" data-testid="media-failed" onClick={e => e.stopPropagation()} style={{ fontSize: 13, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <span>📵 That {m.kind === "image" ? "photo" : "video"} didn&apos;t send.{stopped ? " It won't be tried again." : ""}</span>
      {!stopped && <button type="button" className="ghost" onClick={stop} disabled={busy} aria-label="Stop trying to send it" title="Stop trying" data-testid="media-stop" style={{ padding: "2px 8px", fontSize: 13 }}>✕</button>}
      {onRetried && <button type="button" className="ghost" onClick={retry} disabled={busy} data-testid="media-retry" style={{ padding: "4px 10px", fontSize: 13 }}>{busy ? "Trying…" : "↻ Try again"}</button>}
      {err && <span style={{ color: "var(--bad)" }}>{err}</span>}
      {edit !== null && (
        <div style={{ flexBasis: "100%", display: "grid", gap: 6 }}>
          <span style={{ fontSize: 12 }}>This is the prompt that didn&apos;t go through. Send it as it is, or change it — it goes to the picture service exactly as written, with the same reference pictures.</span>
          <textarea value={edit} onChange={e => setEdit(e.target.value)} disabled={busy} rows={6} maxLength={1500} aria-label="The prompt" data-testid="media-retry-prompt" style={{ resize: "vertical", fontSize: 13, lineHeight: 1.45 }} />
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn" disabled={busy || edit.trim().length < 10} onClick={() => send(edit)} data-testid="media-retry-send" style={{ padding: "6px 14px", fontSize: 13 }}>{busy ? "Sending…" : "↻ Send it"}</button>
            <button type="button" className="ghost" disabled={busy} onClick={() => setEdit(null)} style={{ padding: "6px 12px", fontSize: 13 }}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

function MediaShown({ media, onReady, onFailed, onRetried, big = false }: { media: Media; onReady?: (m: Media) => void; onFailed?: () => void; onRetried?: (m: Media) => void; big?: boolean }) {
  const m = useMedia(media, onReady, onFailed);
  const [full, setFull] = useState(false);
  // 🖼️ The picture is there but didn't come down — a flaky moment on the way, not a failed photo.
  // It used to leave a blank space under the message with no way to ask for it again.
  const [broken, setBroken] = useState(false);
  const [tries, setTries] = useState(0);
  const [cancelling, setCancelling] = useState(false);
  if (m.status === "failed") return <Failed m={m} onRetried={onRetried} />;
  if (m.status !== "done" || !m.url) return (
    <div data-testid="media-working" style={{ width: big ? "min(80vw, 320px)" : 220, aspectRatio: "2 / 3", maxHeight: "min(50dvh, 420px)", borderRadius: 14, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6, textAlign: "center", fontSize: 13, background: "linear-gradient(135deg, rgba(124,140,255,.18), rgba(236,72,153,.14))", animation: "mediaPulse 1.8s ease-in-out infinite" }}>
      <span style={{ fontSize: 28 }}>{m.kind === "image" ? "📸" : "🎬"}</span>
      <span>{m.kind === "image" ? "Sending a photo…" : "Making a video…"}</span>
      <span className="muted" style={{ fontSize: 11 }}>{m.kind === "image" ? "about a minute" : "a few minutes"}</span>
      {onRetried && <button type="button" className="ghost" aria-label="Stop and cancel retries" title="Stop" data-testid="media-cancel" disabled={cancelling}
        onClick={async () => { setCancelling(true); try { onRetried((await data<{ media: Media }>("media.cancel", { id: m.id })).media); } catch { setCancelling(false); } }}
        style={{ padding: "2px 10px", fontSize: 13 }}>✕ Stop</button>}
      <style>{`@keyframes mediaPulse { 0%,100% { opacity: .75 } 50% { opacity: 1 } }`}</style>
    </div>
  );
  const st = big ? { ...fit, maxHeight: "min(58dvh, 620px)" } : fit;
  // Small screens show the thumbnail; the call pop-up shows the photo itself.
  const src = m.kind === "image" ? (big ? m.url : m.thumb || m.url) : null;
  if (m.kind === "image" && broken) return (
    <div className="muted" data-testid="media-broken" onClick={e => e.stopPropagation()} style={{ fontSize: 13, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <span>🖼️ That photo didn&apos;t load.</span>
      <button type="button" className="ghost" data-testid="media-reload" onClick={() => { setBroken(false); setTries(n => n + 1); }}
        style={{ padding: "4px 10px", fontSize: 13 }}>↻ Try again</button>
    </div>
  );
  const el = m.kind === "image"
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={tries ? `${src!}${src!.includes("?") ? "&" : "?"}r=${tries}` : src!} alt="Photo" data-testid="media-image" style={st} onError={() => setBroken(true)} />
    : big ? <video src={m.url} data-testid="media-video" style={st} controls playsInline loop autoPlay muted />
    : <VideoTile poster={m.thumb || null} />;
  return (
    <>
      <div style={{ width: big ? "min(86vw, 420px)" : "min(72vw, 320px)", cursor: "zoom-in" }} onClick={e => { e.stopPropagation(); setFull(true); }}>{el}</div>
      {full && <Viewer m={m} onClose={() => setFull(false)}><SaveButton m={m} /></Viewer>}
    </>
  );
}

/** A video before it's played: its picture (or 🎬) with a play button. The video loads only on tap. */
export function VideoTile({ poster, fill }: { poster: string | null; fill?: boolean }) {
  return (
    <div data-testid="media-video-tile" style={{ position: "relative", width: "100%", ...(fill ? { height: "100%" } : { aspectRatio: "2 / 3", maxHeight: "min(62dvh, 560px)" }), borderRadius: 14, overflow: "hidden", background: "linear-gradient(135deg, #1e293b, #312e81)", display: "flex", alignItems: "center", justifyContent: "center" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {poster && <img src={poster} alt="" loading="lazy" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", opacity: 0.85 }} />}
      <span style={{ position: "relative", width: fill ? 30 : 56, height: fill ? 30 : 56, borderRadius: 999, background: "rgba(0,0,0,.55)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: fill ? 14 : 24 }}>▶</span>
    </div>
  );
}

// 👆 Swiping between pictures while one is open, and the arrow keys for a keyboard. A swipe that
// ends on the dark background mustn't also be read as a tap outside, so it's remembered and the
// close is skipped that once.
export function useSwipeNav(onPrev?: () => void, onNext?: () => void) {
  const from = useRef<{ x: number; y: number; t: number } | null>(null);
  const swiped = useRef(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") { e.preventDefault(); onPrev?.(); }
      if (e.key === "ArrowRight") { e.preventDefault(); onNext?.(); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onPrev, onNext]);
  const bind = {
    onPointerDown: (e: React.PointerEvent) => { swiped.current = false; from.current = { x: e.clientX, y: e.clientY, t: Date.now() }; },
    onPointerUp: (e: React.PointerEvent) => {
      const a = from.current; from.current = null;
      if (!a || (!onPrev && !onNext)) return;
      const dx = e.clientX - a.x, dy = e.clientY - a.y;
      // A real sideways swipe: far enough, quick enough, and more across than down.
      if (Date.now() - a.t < 900 && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        swiped.current = true;
        (dx < 0 ? onNext : onPrev)?.();
      }
    },
  };
  /** Did the finger just swipe? Then this tap isn't a tap outside. */
  const tapped = () => { if (!swiped.current) return true; swiped.current = false; return false; };
  return { bind, tapped };
}

/** ‹ › while more than one picture is open. */
export function SwipeArrow({ side, onGo }: { side: "left" | "right"; onGo: () => void }) {
  return (
    <button aria-label={side === "left" ? "Previous photo" : "Next photo"} data-testid={`viewer-${side}`}
      onClick={e => { e.stopPropagation(); onGo(); }}
      style={{ position: "fixed", top: "50%", transform: "translateY(-50%)", [side]: 6, width: 44, height: 64, borderRadius: 12, border: "none",
        background: "rgba(255,255,255,.12)", color: "#fff", fontSize: 24, cursor: "pointer", zIndex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
      {side === "left" ? "\u2039" : "\u203A"}
    </button>
  );
}

/** Full screen: centered, the whole picture visible, no scrolling. Loads the full photo / the video now. */
export function Viewer({ m, onClose, onPrev, onNext, children }: { m: { kind: "image" | "video"; url: string | null; created_at?: string | null }; onClose: () => void; onPrev?: () => void; onNext?: () => void; children?: React.ReactNode }) {
  useBack(true, onClose); // the phone's back button closes this, one step at a time
  const { bind, tapped } = useSwipeNav(onPrev, onNext); // 👆 swipe (or ← →) between them
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const style = { display: "block", maxWidth: "calc(100vw - 32px)", maxHeight: children ? "calc(100dvh - 150px)" : "calc(100dvh - 96px)", objectFit: "contain", borderRadius: 12 } as const;
  return (
    // 👆 A long press on the big picture is the phone's own save-and-share, not whatever the thing
    // underneath would have done with it: expanded over a Picagram post, the press used to carry on
    // down to the post and offer to delete it instead. Nothing is prevented here — only kept in.
    <div role="dialog" aria-label="Photo" data-testid="media-viewer" {...bind}
      onPointerDown={e => { e.stopPropagation(); bind.onPointerDown(e); }}
      onPointerUp={e => { e.stopPropagation(); bind.onPointerUp(e); }}
      onContextMenu={e => e.stopPropagation()}
      onClick={e => { e.stopPropagation(); if (tapped()) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 4000, background: "rgba(0,0,0,.92)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, padding: 16 }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {m.kind === "image" ? <img src={m.url!} alt="Photo" data-testid="viewer-full" style={style} onClick={e => e.stopPropagation()} /> : <video src={m.url!} data-testid="viewer-video" style={style} controls playsInline autoPlay loop onClick={e => e.stopPropagation()} />}
      {stamp(m.created_at) && <div data-testid="when" style={{ fontSize: 11, opacity: 0.6, color: "#fff" }}>{stamp(m.created_at)}</div>}
      {onPrev && <SwipeArrow side="left" onGo={onPrev} />}
      {onNext && <SwipeArrow side="right" onGo={onNext} />}
      {children && <div className="row" style={{ gap: 10 }} onClick={e => e.stopPropagation()}>{children}</div>}
      <button aria-label="Close" onClick={onClose} style={{ position: "fixed", top: "max(14px, env(safe-area-inset-top))", right: 14, width: 40, height: 40, borderRadius: 999, border: "none", background: "rgba(255,255,255,.15)", color: "#fff", fontSize: 18, cursor: "pointer" }}>✕</button>
    </div>
  );
}

/** 📞 On a call: every photo/video they send is tracked (not just the newest). Each one pops up in the
 *  middle of the screen as soon as it's ready, one at a time in the order they arrive; the call keeps going. */
export function CallMedia({ items, name }: { items: Media[]; name: string }) {
  const [ready, setReady] = useState<Media[]>([]);
  const [gone, setGone] = useState<Set<string>>(new Set()); // closed, declined or failed
  const [answered, setAnswered] = useState<Record<string, Media>>({});
  const close = (id: string) => setGone(s => new Set(s).add(id));
  const all = items.map(m => answered[m.id] || m).filter(m => !gone.has(m.id));
  // 📸 An offer waits for Accept / No thanks; everything accepted or asked for is tracked until ready.
  const offer = all.find(m => m.status === "offered" || m.status === "declined") || null;
  const pending = all.filter(m => (m.status === "working" || m.status === "done") && !ready.some(r => r.id === m.id));
  const open = ready.find(r => !gone.has(r.id)) || null;
  const images = pending.filter(m => m.kind === "image").length, videos = pending.length - images;
  return (
    <>
      {pending.map(m => <Watch key={m.id + m.status} m={m} onReady={x => setReady(r => (r.some(y => y.id === x.id) ? r : [...r, x]))} onFail={() => close(m.id)} />)}
      {offer && !open && (
        <div data-testid="call-offer" onClick={e => e.stopPropagation()} onPointerDownCapture={e => e.stopPropagation()}
          style={{ position: "fixed", left: 0, right: 0, bottom: "max(130px, calc(env(safe-area-inset-bottom) + 120px))", zIndex: 2100, display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
          <MediaView key={offer.id} media={offer} who={name} big onAnswer={x => { setAnswered(a => ({ ...a, [x.id]: x })); if (x.status === "declined") setTimeout(() => close(x.id), 1200); }} />
        </div>
      )}
      {pending.length > 0 && !open && (
        <div data-testid="call-media-working" style={{ position: "fixed", top: "max(70px, calc(env(safe-area-inset-top) + 56px))", left: "50%", transform: "translateX(-50%)", zIndex: 2050, background: "rgba(59,130,246,.2)", border: "1px solid rgba(59,130,246,.4)", color: "#dbeafe", borderRadius: 999, padding: "6px 14px", fontSize: 13, fontWeight: 700, whiteSpace: "nowrap" }}>
          {images ? "📸" : "🎬"} {name} is sending {images && videos ? `${images} photo${images > 1 ? "s" : ""} and ${videos} video${videos > 1 ? "s" : ""}` : images > 1 ? `${images} photos` : videos > 1 ? `${videos} videos` : images ? "a photo" : "a video"}…
        </div>
      )}
      {open && (
        <div data-testid="call-media" onClick={e => e.stopPropagation()} onPointerDownCapture={e => e.stopPropagation()}
          style={{ position: "fixed", inset: 0, zIndex: 2100, background: "rgba(0,0,0,.78)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "max(20px, env(safe-area-inset-top)) 16px max(20px, env(safe-area-inset-bottom))", gap: 12 }}>
          <div style={{ color: "#fff", fontWeight: 700, fontSize: 15, textAlign: "center" }}>{name}: {open.caption || `sent you a ${open.kind === "image" ? "photo" : "video"}`}</div>
          <MediaView key={open.id} media={open} big />
          <CallReactions m={open} />
          <SaveButton m={open} />
          <button onClick={() => close(open.id)} style={{ background: "#1f2937", color: "#fff", border: "1px solid #374151", borderRadius: 999, padding: "10px 22px", fontWeight: 700, cursor: "pointer" }}>
            {ready.filter(r => !gone.has(r.id)).length > 1 ? "Next" : "Back to call"}
          </button>
        </div>
      )}
    </>
  );
}
/** Keeps checking one photo/video until it's ready (no screen of its own). */
function Watch({ m, onReady, onFail }: { m: Media; onReady: (m: Media) => void; onFail: () => void }) {
  const cur = useMedia(m, onReady);
  useEffect(() => { if (m.status === "done") onReady(m); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (cur.status === "failed") onFail(); }, [cur.status]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// ⭐ What's saved, remembered for this session: the same picture opened again (or shown somewhere
// else) reads the same answer, instead of every button starting from whatever it was first handed.
export const KEPT = new Map<string, boolean>();
const keptWatchers = new Set<() => void>();
export const setKeptEverywhere = (id: string, v: boolean) => { KEPT.set(id, v); keptWatchers.forEach(f => f()); };

/** ⭐ Save to their gallery favorites (everything is in the gallery already; Saved ones are kept and easy to find). */
export function SaveButton({ m }: { m: Media }) {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump(x => x + 1); keptWatchers.add(f); return () => { keptWatchers.delete(f); }; }, []);
  // What the server last told us, unless this session has since changed it.
  useEffect(() => { if (!KEPT.has(m.id) && m.kept !== undefined) KEPT.set(m.id, !!m.kept); }, [m.id, m.kept]);
  const kept = KEPT.get(m.id) ?? !!m.kept;
  const toggle = async () => {
    const next = !kept; setKeptEverywhere(m.id, next);
    try { await data("gallery.keep", { id: m.id, kept: next }); } catch { setKeptEverywhere(m.id, !next); }
  };
  return (
    <button type="button" onClick={e => { e.stopPropagation(); toggle(); }} data-testid="media-save" aria-pressed={kept}
      style={{ background: kept ? "#f59e0b" : "rgba(255,255,255,.12)", color: "#fff", border: "1px solid rgba(255,255,255,.25)", borderRadius: 999, padding: "8px 16px", fontWeight: 700, cursor: "pointer" }}>
      {kept ? "⭐ Saved to gallery" : "☆ Save to gallery"}
    </button>
  );
}

/** ❤️ React to a photo/video right on the call pop-up (saved like in chat; she sees it). */
function CallReactions({ m }: { m: Media }) {
  const [r, setR] = useState<string | null>(m.reaction || null);
  const pick = async (e: string) => {
    const next = r === e ? null : e; setR(next);
    try { await data("media.react", { id: m.id, reaction: next }); } catch { setR(r); }
  };
  return <div onClick={e => e.stopPropagation()} style={{ display: "flex", justifyContent: "center" }}><ReactionBar value={r} onPick={pick} /></div>;
}
