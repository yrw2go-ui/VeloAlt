"use client";
// 👥 Group chats: you and 2–8 characters in one thread. Each one answers as herself and keeps her own
// memory of it. Characters who didn't know each other meet here and get closer the more you all chat.
import { useEffect, useRef, useState } from "react";
import { useBack } from "./lib/back";
import { api } from "./lib/api";
import { hideSecrets } from "./lib/secrets";
import { dropThoughts, noJargon } from "./lib/text";
import { timeZone } from "./lib/tz";
import { confirmAsk } from "./lib/dialog";
import { PlacePhotoPick } from "./placepick";
import { ShootBizSheet } from "./shootbiz";
import { EditSheet } from "./edit";
import { CharacterFace, type Character } from "./characters";
import { stamp } from "./lib/when";
import { BRAIN_OPTIONS } from "./lib/brainOptions";
import { SceneSheet, Selectable, GalleryPicker, StudioKeepBoxes, type StudioKeep, type SceneClockChoice } from "./chat";
import { MediaView, PromptCopy, ReactionBar, type Media } from "./media";
import { MentionPicker, putName } from "./mention";
import { StarButton, tapStar } from "./star";
import { DmPlanSheet, DmPlanBar, ymd, type DmPlan } from "./dmplan";
import { useOlder, mergeNewest, prependOlder } from "./lib/older";
import { useDictation } from "./dictate";

export type Group = { id: string; title: string; member_ids: string[]; updated_at: string; scene_title?: string | null; scene_details?: string | null; in_person_place?: string | null };
type Msg = { id: string; speaker_id: string | null; content: string; created_at: string; cur?: string; pending?: boolean; peek?: boolean; media?: Media | null; reaction?: string | null; their_reactions?: Record<string, string>; private_to?: string | null };
const PEEK = /^\s*\*?\s*pe(e|a)k\s*\*?\s*[.!]?\s*$/i;

// 😍 What someone reacted with, only if it's something we can actually show. Anything else in
// there — an empty object, a number, whatever — is skipped: React refuses to render an object
// as text and takes the whole app down with it, which turned a group with one odd reaction on
// one message into a chat that could never be opened again.
const asEmoji = (v: unknown): string => (typeof v === "string" ? v.slice(0, 8) : "");
const shownReactions = (v: unknown): [string, string][] =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.entries(v as Record<string, unknown>).map(([id, e]) => [id, asEmoji(e)] as [string, string]).filter(([, e]) => !!e)
    : [];

/** Up to three faces, overlapping, for a group's chip. */
export function GroupFaces({ g, chars, size }: { g: Group; chars: Character[]; size: number }) {
  const list = g.member_ids.map(id => chars.find(c => c.id === id)).filter((c): c is Character => !!c).slice(0, 3);
  return <span style={{ display: "flex" }}>{list.map((c, i) => <span key={c.id} style={{ marginLeft: i ? -size * 0.4 : 0, borderRadius: "50%", border: "2px solid var(--surface2)" }}><CharacterFace c={c} size={size} /></span>)}</span>;
}

/** 🕒 When it was said — small and quiet under the bubble. */
const When = ({ at, align }: { at?: string; align?: "left" | "right" | "center" }) => {
  const t = stamp(at);
  return t ? <div data-testid="when" style={{ fontSize: 10, lineHeight: 1.6, opacity: 0.55, color: "var(--text)", padding: "2px 2px 0", textAlign: align || "left" }}>{t}</div> : null;
};

export function GroupChat({ group: initial, chars, name, brains = [], onDeleted, onSwitch }: { group: Group; chars: Character[]; name: string; brains?: string[]; onDeleted: (id: string) => void; onSwitch?: (g: Group) => void }) {
  const [group, setGroup] = useState(initial);
  const [sceneSheet, setSceneSheet] = useState(false);
  // 🔒 A message meant for one of them only, and the row for choosing who.
  const [privateTo, setPrivateTo] = useState<Character | null>(null);
  const [pickingPrivate, setPickingPrivate] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false); // ➕ the composer's menu
  const [studioMode, setStudioMode] = useState(false); // 📷 the photo set
  const [photoSheet, setPhotoSheet] = useState(false); // 📸 a photo in the group
  const [pickGallery, setPickGallery] = useState(false); // 🖼️ a picture out of your gallery
  // 🧍 Together in person: the same thing a one-to-one does, for everyone here at once.
  const [togetherSheet, setTogetherSheet] = useState<{ place: string; busy: boolean; error?: string } | null>(null);
  // 👥 Bringing someone else along to this lot.
  const [bringSheet, setBringSheet] = useState<{ ids: string[]; place: string; busy: boolean; error?: string } | null>(null);
  const [peek, setPeek] = useState(false);
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [more, setMore] = useState(false); // 📜 older messages still waiting on the server
  const [text, setText] = useState("");
  // 🗣️ Where the caret is, so "@…" is picked up as you type it.
  const [caret, setCaret] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const unsaved = useRef(0);
  const [wrapUp, setWrapUp] = useState(false); // 🎬 the end of a shoot: post, pay, then leave
  const [shotsN, setShotsN] = useState(0);
  const inStudio = group.in_person_place != null && /\bstudio\b/i.test(group.in_person_place || "");
  useEffect(() => { if (inStudio) api<{ shots: number }>("/api/groups", { action: "studio.state", id: group.id }).then(r => setShotsN(r.shots)).catch(() => {}); }, [inStudio, group.id, photoSheet, wrapUp]); // eslint-disable-line react-hooks/exhaustive-deps
  // 📅 Plans for the whole group.
  const [planOpen, setPlanOpen] = useState(false);
  const [plans, setPlans] = useState<DmPlan[]>([]);
  const [planBusy, setPlanBusy] = useState(false);
  const [planErr, setPlanErr] = useState("");
  useEffect(() => { api<{ plans: DmPlan[] }>("/api/groups", { action: "plans", id: group.id }).then(r => setPlans(r.plans)).catch(() => {}); }, [group.id]);
  const savePlan = async (p: { title: string; details: string; day: string; time: string; kind: "video" | "person" }) => {
    setPlanBusy(true); setPlanErr("");
    try {
      const r = await api<{ plan: DmPlan }>("/api/groups", { action: "plan.add", id: group.id, today: ymd(), timeZone: timeZone(), name, ...p });
      setPlans(l => [...l, r.plan].sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time)));
      await api<{ messages: Msg[] }>("/api/groups", { action: "messages", id: group.id }).then(x => setMsgs(m => mergeNewest(m, x.messages))).catch(() => {});
      setPlanOpen(false); unsaved.current++;
    } catch (e) { setPlanErr(e instanceof Error ? e.message : "Couldn't save it."); }
    setPlanBusy(false);
  };
  // 💬 The characters talking among themselves now and then; anything they send stops it.
  const run = useRef(0);
  const [chatting, setChatting] = useState(false);
  const banter = async () => {
    const me = ++run.current;
    setChatting(true);
    try {
      for (let i = 0; i < 6; i++) {
        await new Promise(r => setTimeout(r, 1200 + Math.random() * 1500));
        if (run.current !== me) return;
        const r = await api<{ message: Msg | null; more: boolean }>("/api/groups", { action: "banter", id: group.id, timeZone: timeZone(), name });
        if (run.current !== me) return;
        if (r.message) { setMsgs(m => [...(m || []), r.message!]); unsaved.current++; }
        if (!r.more) break;
      }
    } catch { /* they'll pick it up next time */ }
    finally { if (run.current === me) setChatting(false); }
  };
  useEffect(() => () => { run.current++; }, []);
  const log = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null); // the message box, for putting the caret back after a *
  const mic = useDictation(setText); // 🎙️ talking instead of typing
  const members = group.member_ids.map(id => chars.find(c => c.id === id)).filter((c): c is Character => !!c);
  const byId = new Map(members.map(c => [c.id, c]));
  // 🧑‍🤝‍🧑 …and who the server says is in it, for anyone the characters list doesn't have. That list
  // is loaded by a separate request, and when it failed or hadn't arrived every speaker here was
  // called "Someone" — their own messages, with their name missing.
  const [said, setSaid] = useState<Map<string, { name: string; portrait_url: string | null }>>(new Map());
  const nameOf = (id: string | null) => (id ? byId.get(id)?.name || said.get(id)?.name || null : null);

  useEffect(() => {
    api<{ messages: Msg[]; more?: boolean; members?: { id: string; name: string; portrait_url: string | null }[] }>("/api/groups", { action: "messages", id: group.id })
      .then(r => { setMsgs(r.messages); setMore(!!r.more); if (r.members?.length) setSaid(new Map(r.members.map(m => [m.id, { name: m.name, portrait_url: m.portrait_url }]))); })
      .catch(e => { setMsgs([]); setErr(e instanceof Error ? e.message : "Couldn't load the group."); });
  }, [group.id]);
  // 📜 Newest 25 up front; scrolling to the top brings the next older 25.
  const firstId = msgs?.find(m => !m.id.startsWith("tmp-"))?.id;
  const { top, skip } = useOlder(more, firstId, async () => {
    const first = msgs?.find(m => !m.id.startsWith("tmp-"));
    if (!first?.cur) return;
    const r = await api<{ messages: Msg[]; more?: boolean }>("/api/groups", { action: "messages", id: group.id, before: first.cur });
    skip.current = true; setMsgs(m => prependOlder(m, r.messages)); setMore(!!r.more);
  }, log);
  useEffect(() => { if (skip.current) { skip.current = false; return; } log.current?.scrollTo({ top: log.current.scrollHeight }); }, [msgs, busy]);

  // 🧠 Leaving the group chat: each character saves her own memory of it.
  useEffect(() => {
    const memo = () => {
      if (unsaved.current < 1) return;
      unsaved.current = 0;
      api("/api/groups", { action: "memo", id: group.id, timeZone: timeZone(), name }).catch(() => {});
    };
    const onHide = () => { if (document.visibilityState === "hidden") memo(); };
    document.addEventListener("visibilitychange", onHide);
    return () => { document.removeEventListener("visibilitychange", onHide); memo(); };
  }, [group.id, name]);

  // 🧍 Everyone here, together in person: the server reuses this very group (same members),
  // sets where you are and drops a marker in, exactly as bringing them together from a
  // one-to-one does. Nothing new is created.
  const startTogether = async (place: string) => {
    setTogetherSheet(t => (t ? { ...t, busy: true, error: undefined } : t));
    try {
      const r = await api<{ group: Group }>("/api/groups", { action: "bring", fromId: members[0]?.id, ids: members.slice(1).map(c => c.id), place, name });
      setGroup(g => ({ ...g, ...r.group }));
      setTogetherSheet(null);
      run.current++; setChatting(false);
      const m = await api<{ messages: Msg[] }>("/api/groups", { action: "messages", id: group.id });
      setMsgs(m.messages);
    } catch (e) { setTogetherSheet(t => (t ? { ...t, busy: false, error: e instanceof Error ? e.message : "Try again." } : t)); }
  };

  // 👥 Someone else joins this lot: the server takes everyone who is already here plus whoever
  // you have picked, and puts them together in person — each newcomer bringing their own recent
  // chat with you. With different people in it, it is a different group, so the chat moves there.
  const bringAlong = async () => {
    if (!bringSheet?.ids.length) return;
    setBringSheet(s => (s ? { ...s, busy: true, error: undefined } : s));
    try {
      const r = await api<{ group: Group }>("/api/groups", { action: "bring", fromId: members[0]?.id,
        ids: [...members.slice(1).map(c => c.id), ...bringSheet.ids], place: bringSheet.place.trim(), name });
      setBringSheet(null);
      run.current++; setChatting(false);
      if (r.group.id !== group.id && onSwitch) { onSwitch(r.group); return; }
      setGroup(g => ({ ...g, ...r.group }));
      const m = await api<{ messages: Msg[] }>("/api/groups", { action: "messages", id: r.group.id });
      setMsgs(m.messages);
    } catch (e) { setBringSheet(s => (s ? { ...s, busy: false, error: e instanceof Error ? e.message : "Try again." } : s)); }
  };

  const send = async () => {
    // 🔒 Passwords and codes are hidden right here, before anything leaves the phone.
    const t = hideSecrets(text.trim()).text;
    if (!t || busy || !msgs) return;
    // 👀 "*peek*" in a scene: pick who's in it, check the description, then it's made. Nobody knows.
    if (group.scene_title && PEEK.test(t)) { setText(""); setPeek(true); return; }
    // 👁️ "ICU" when you're all together in person: the same pop-up.
    if (/^\s*\*?\s*icu\s*\*?\s*[.!]?\s*$/i.test(t)) {
      if (group.in_person_place == null || group.scene_title) { setErr("ICU works when you're all together in person."); return; }
      setText(""); setPeek(true); return;
    }
    run.current++; setChatting(false);
    // 🔒 Just for one of them: whoever is on the chip above the box. Typing @ never does this —
    // it only names someone.
    const to = privateTo;
    const mine: Msg = { id: `tmp-${Date.now()}`, speaker_id: null, content: t, created_at: new Date().toISOString(), pending: true, ...(to ? { private_to: to.id } : {}) };
    setMsgs(m => [...(m || []), mine]); setText(""); setBusy(true); setErr("");
    try {
      const r = await api<{ replies: Msg[]; banter?: boolean; mine?: { id: string; their_reactions: Record<string, string>; private_to?: string } }>("/api/groups", { action: "send", id: group.id, text: t, timeZone: timeZone(), name, ...(to ? { privateTo: to.id } : {}) }, { retry: false });
      setMsgs(m => [...(m || []).map(x => (x === mine ? { ...x, pending: false, ...(r.mine ? { id: r.mine.id, their_reactions: r.mine.their_reactions } : {}) } : x)), ...r.replies]);
      unsaved.current++;
      setPrivateTo(null); // 🔒 one message at a time: the next one goes to everybody again
      if (r.banter) banter();
    } catch (e) {
      // 📵 The connection died — but they may have answered anyway, so look at what's really in the
      // group rather than sending again, which would have everyone answer the same message twice.
      if (e instanceof TypeError || /fetch|network|load failed/i.test(String((e as Error)?.message))) {
        const back = await api<{ messages: Msg[] }>("/api/groups", { action: "messages", id: group.id }).catch(() => null);
        if (back?.messages?.length) { setMsgs(m => mergeNewest(m, back.messages)); unsaved.current++; }
        else { setMsgs(m => (m || []).filter(x => x !== mine)); setText(t); setErr("That didn't go — send it again."); }
      } else setErr(e instanceof Error ? e.message : "No one answered.");
    }
    setBusy(false);
  };
  const startScene = async (kind: "live" | "past", title: string, details: string, clock?: SceneClockChoice) => {
    const r = await api<{ marker: Msg; group: Group }>("/api/groups", { action: "scene.start", id: group.id, kind, title, details, ...(clock || {}) });
    setGroup(r.group); setMsgs(m => [...(m || []), r.marker]); setSceneSheet(false); unsaved.current++;
  };
  const endScene = async () => {
    if (!(await confirmAsk(`End the scene "${group.scene_title}"? It'll become a memory you all share.`, { yes: "End scene" }))) return;
    try { const r = await api<{ marker: Msg | null }>("/api/groups", { action: "scene.end", id: group.id }); setGroup(g => ({ ...g, scene_title: null, scene_details: null })); if (r.marker) setMsgs(m => [...(m || []), r.marker!]); unsaved.current++; }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't end it."); }
  };
  // 🧍 Everyone heads off: back to a group text.
  const endTogether = async () => {
    try { const r = await api<{ marker: Msg | null }>("/api/groups", { action: "inperson.end", id: group.id }); setGroup(g => ({ ...g, in_person_place: null })); if (r.marker) setMsgs(m => [...(m || []), r.marker!]); unsaved.current++; }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't end it."); }
  };
  // 🗑 Long-press to select up to 10 messages; they're deleted and forgotten (and your latest gets re-answered).
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [deleting, setDeleting] = useState(false);
  const toggleSelect = (id: string) => setSelected(sel => {
    if (!sel) return sel;
    const next = new Set(sel);
    if (next.has(id)) next.delete(id); else if (next.size < 10) next.add(id);
    return next.size ? next : null;
  });
  const deleteSelected = async () => {
    if (!selected?.size) return;
    const n = selected.size;
    if (!(await confirmAsk(`Delete ${n === 1 ? "this message" : `these ${n} messages`}? Are you sure? Everyone forgets what was in ${n === 1 ? "it" : "them"}.`, { yes: "Delete", danger: true }))) return;
    const gone = selected;
    setDeleting(true); setErr(""); setBusy(true);
    try {
      setMsgs(m => (m || []).filter(x => !gone.has(x.id))); setSelected(null);
      const r = await api<{ replies: Msg[] }>("/api/groups", { action: "messages.delete", id: group.id, ids: [...gone], timeZone: timeZone(), name });
      if (r.replies.length) setMsgs(m => [...(m || []), ...r.replies]);
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't delete."); }
    setDeleting(false); setBusy(false);
  };
  // ✏️ Double-tap a line to reword it — yours or one of theirs. What each of them wrote down
  // from the old wording is put right behind the scenes; nothing else about the group changes.
  const [editing, setEditing] = useState<{ id: string; who: string; text: string } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const lastTap = useRef(0);
  const editable = (m: Msg) => !!m.id && !m.id.startsWith("tmp-") && !m.media && !m.peek
    && !(!m.speaker_id && /^(🎬|🎥|🧍)/.test(m.content));
  const startEdit = (m: Msg) => { if (editable(m)) setEditing({ id: m.id, who: m.speaker_id ? byId.get(m.speaker_id)?.name || "Her message" : "Your message", text: m.content }); };
  // Phones send two clicks before dblclick: the second mustn't also toggle the reactions.
  const tapped = (m: Msg) => { const now = Date.now(), quick = now - lastTap.current < 400; lastTap.current = now; if (quick) { startEdit(m); setPicking(null); } return quick; };
  const saveEdit = async () => {
    const text = (editing?.text || "").trim();
    if (!text || !editing) return;
    setSavingEdit(true);
    try {
      const r = await api<{ id: string; content: string }>("/api/groups", { action: "messages.edit", id: group.id, msgId: editing.id, text, name });
      setMsgs(list => (list || []).map(x => (x.id === r.id ? { ...x, content: r.content } : x)));
      setEditing(null); unsaved.current++;
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save that."); }
    setSavingEdit(false);
  };
  // 😮 Tap one of their messages to react (tap the same reaction again to take it back).
  const [picking, setPicking] = useState<string | null>(null);
  const react = async (id: string, emoji: string) => {
    const cur = (msgs || []).find(x => x.id === id);
    const next = cur?.reaction === emoji ? null : emoji;
    const set = (r: string | null) => setMsgs(list => (list || []).map(x => (x.id === id ? { ...x, reaction: r } : x)));
    set(next); setPicking(null);
    try { await api("/api/groups", { action: "react", id: group.id, msgId: id, reaction: next }); unsaved.current++; } catch { set(cur?.reaction || null); }
  };
  const remove = async () => {
    if (!(await confirmAsk(`Delete the group "${group.title}"? Are you sure? The group's messages are deleted (what each of them remembers stays).`))) return;
    try { await api("/api/groups", { action: "delete", id: group.id }); onDeleted(group.id); } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't delete it."); }
  };

  return (
    <div data-testid="group-chat" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
      <div className="row" style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)", gap: 8 }}>
        <GroupFaces g={group} chars={chars} size={26} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{group.title}</div>
          <div className="muted" style={{ fontSize: 11 }}>{members.map(c => c.name).join(", ")} &amp; you · each remembers it in her own way</div>
        </div>
        <button className="ghost" onClick={remove} aria-label="Delete group" data-testid="group-delete" style={{ padding: "4px 10px", color: "var(--bad)" }}>🗑</button>
      </div>
      {group.scene_title && (
        <div data-testid="group-scene-banner" className="row" style={{ padding: "6px 12px", gap: 8, background: "rgba(124,140,255,0.12)", borderBottom: "1px solid var(--border)", fontSize: 13 }}>
          <span style={{ flex: 1 }}>🎥 <b>{group.scene_title}</b> <span className="muted">· say *peek* to see them on screen</span></span>
          <button className="ghost" onClick={endScene} data-testid="group-scene-end" style={{ padding: "2px 10px", fontSize: 12 }}>End</button>
        </div>
      )}
      {wrapUp && <ShootBizSheet scope={{ groupId: group.id }} onClose={() => setWrapUp(false)} onLeave={() => { setWrapUp(false); endTogether(); }} />}
      {!group.scene_title && group.in_person_place != null && (
        <div data-testid="group-inperson-banner" className="row" style={{ padding: "6px 12px", gap: 8, background: "linear-gradient(90deg, rgba(16,185,129,.16), rgba(124,140,255,.12))", borderBottom: "1px solid var(--border)", fontSize: 13 }}>
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>🧍 <b>Together in person</b>{group.in_person_place ? <span className="muted"> · {group.in_person_place}</span> : null}</span>
          <button type="button" className="ghost" onClick={() => setPeek(true)} aria-label="ICU" data-testid="group-icu-open" style={{ padding: "2px 10px", fontSize: 14 }}>👁️</button>
          {inStudio && shotsN > 0 && <button className="ghost" onClick={() => setWrapUp(true)} data-testid="group-studio-wrap" style={{ padding: "2px 10px", fontSize: 12 }}>📸 Pay / post</button>}
          <button className="ghost" onClick={() => (inStudio && shotsN > 0 ? setWrapUp(true) : endTogether())} data-testid="group-inperson-end" style={{ padding: "2px 10px", fontSize: 12 }}>{inStudio && shotsN > 0 ? "Finish shoot" : "Leave"}</button>
        </div>
      )}
      <div ref={log} data-testid="group-log" style={{ flex: 1, overflowY: "auto", padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
        {more && <div ref={top} className="muted" style={{ textAlign: "center", fontSize: 12 }}>Loading earlier messages…</div>}
        {msgs && !msgs.length && <div className="muted" style={{ textAlign: "center", fontSize: 14, marginTop: 24 }}>Say hi to everyone 👋<br /><span style={{ fontSize: 12 }}>Mention someone by name to hear from her, or say &quot;you guys&quot; for everyone.</span></div>}
        {(msgs || []).map(m => <Selectable key={m.id} id={m.id.startsWith("tmp-") ? undefined : m.id} selecting={selected} onStart={id => setSelected(new Set([id]))} onToggle={toggleSelect}>{(() => {
          const c = m.speaker_id ? byId.get(m.speaker_id) : null;
          if (m.peek && m.media) return (
            <div key={m.id} data-testid="group-peek-media" style={{ alignSelf: "center", maxWidth: "85%", display: "flex", flexDirection: "column", gap: 4 }}>
              <MediaView media={m.media} who={group.title} />
              {inStudio && <PromptCopy media={m.media} />}
              <div className="muted" style={{ fontSize: 11, textAlign: "center" }}>👀 Peek · they don&apos;t know</div>
              <When at={m.created_at} align="center" />
            </div>
          );
          // 📸 A photo in the group — everyone can see this one, unlike a peek. It comes from
          // whoever was named as sending it, so it sits on her side with her face beside it.
          if (m.media && !m.peek) return (
            <div key={m.id} data-testid="group-photo" className="row" style={{ alignItems: "flex-end", gap: 8, maxWidth: "85%", alignSelf: c ? "flex-start" : "flex-end" }}>
              {c ? <CharacterFace c={c} size={28} /> : null}
              <div style={{ display: "flex", flexDirection: "column", alignItems: c ? "flex-start" : "flex-end", gap: 2 }}>
                {c && <div className="muted" style={{ fontSize: 11, fontWeight: 700, margin: "0 0 2px 6px" }}>{c.name}</div>}
                <div style={{ maxWidth: 380 }}><MediaView media={m.media} who={c?.name || group.title} />{inStudio && <PromptCopy media={m.media} />}</div>
                {m.content && <div className="muted" style={{ fontSize: 11 }}>{m.content}</div>}
                <When at={m.created_at} align={c ? "left" : "right"} />
              </div>
            </div>
          );
          if (m.peek) return <div key={m.id} className="muted" style={{ alignSelf: "flex-end", fontSize: 12, padding: "4px 10px", borderRadius: 999, border: "1px dashed var(--border)" }}>👀 you peeked</div>;
          if (!m.speaker_id && (m.content.startsWith("🎬") || m.content.startsWith("🎥") || m.content.startsWith("🧍"))) return <div key={m.id} data-testid="group-scene-note" className="muted" style={{ alignSelf: "center", maxWidth: "90%", textAlign: "center", fontSize: 12, padding: "6px 12px", borderRadius: 999, background: "var(--surface2)", border: "1px solid var(--border)" }}>{m.content}</div>;
          if (!m.speaker_id) return (
            <div key={m.id} style={{ alignSelf: "flex-end", maxWidth: "80%", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
              {m.private_to && <div data-testid="group-private-label" style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)" }}>🔒 Private · @{byId.get(m.private_to)?.name || nameOf(m.private_to) || "someone"}</div>}
              <div data-testid={m.private_to ? "group-private-mine" : undefined} onClick={() => tapped(m)} onDoubleClick={() => startEdit(m)} style={{ cursor: "pointer", padding: "10px 14px", borderRadius: 18, background: m.private_to ? "var(--surface)" : "linear-gradient(135deg, var(--accent), var(--accent2))", border: m.private_to ? "1.5px dashed var(--accent)" : undefined, whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 15, opacity: m.pending ? 0.75 : 1 }}>{m.content}</div>
              {shownReactions(m.their_reactions).length > 0 && (
                <div data-testid="group-their-reactions" style={{ display: "flex", gap: 4 }}>
                  {shownReactions(m.their_reactions).map(([id, e]) => (
                    <span key={id} title={`${byId.get(id)?.name || nameOf(id) || "Someone"} reacted`} style={{ display: "flex", alignItems: "center", gap: 3, fontSize: 13, padding: "2px 6px", borderRadius: 999, background: "var(--surface)", border: "1px solid var(--border)" }}>
                      {e}{byId.get(id) && <CharacterFace c={byId.get(id)!} size={14} />}
                    </span>
                  ))}
                </div>
              )}
              <When at={m.created_at} align="right" />
            </div>
          );
          return (
            <div key={m.id} data-testid="group-reply" className="row" style={{ alignItems: "flex-end", gap: 8, maxWidth: "85%" }}>
              {c ? <CharacterFace c={c} size={28} /> : <span style={{ width: 28 }} />}
              <div>
                <div className="muted" style={{ fontSize: 11, fontWeight: 700, margin: "0 0 2px 6px" }}>{c?.name || nameOf(m.speaker_id) || "Someone"}{m.private_to ? <span data-testid="group-private-label"> · 🔒 Private, to you</span> : null}</div>
                <div data-testid={m.private_to ? "group-private-reply" : undefined} onClick={() => { tapped(m); }} onDoubleClick={() => startEdit(m)} style={{ position: "relative", cursor: "pointer", padding: "10px 14px", borderRadius: 18, background: "var(--surface2)", border: m.private_to ? "1.5px dashed var(--accent)" : undefined, whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 15, lineHeight: 1.45 }}>
                  {noJargon(dropThoughts(m.content))}
                  {asEmoji(m.reaction) && <span data-testid="group-reaction" onClick={e => { e.stopPropagation(); setPicking(p => (p === m.id ? null : m.id)); }} title="Tap to change it" style={{ cursor: "pointer", position: "absolute", bottom: -12, right: -6, fontSize: 15, lineHeight: 1, padding: "3px 5px", borderRadius: 999, background: "var(--surface)", border: "1px solid var(--border)" }}>{asEmoji(m.reaction)}</span>}
                </div>
                {/* 😮 A few to hand under her message. Once you have picked one the row goes
                    entirely and the badge on the corner brings it back — it never opens from
                    tapping the words, which is what made double-tapping to edit so hard. */}
                {(picking === m.id || !asEmoji(m.reaction)) && <ReactionBar value={m.reaction} onPick={r => react(m.id, r)} />}
                <When at={m.created_at} />
              </div>
            </div>
          );
        })()}</Selectable>)}
        {(busy || chatting) && <div className="muted" style={{ fontSize: 14 }} data-testid={chatting && !busy ? "group-banter-typing" : undefined}>💬 typing…{chatting && !busy ? <span style={{ fontSize: 12 }}> (they&apos;re chatting — jump in anytime)</span> : null}</div>}
        {err && <div style={{ color: "var(--bad)", fontSize: 14 }}>⚠️ {err}</div>}
      </div>
      {/* 🔒 Who the next message is just for: picked here, never guessed from an @ in the words. */}
      {pickingPrivate && (
        <div data-testid="group-private-picks" className="row" style={{ gap: 6, padding: "8px 12px 0", flexWrap: "wrap" }}>
          <span className="muted" style={{ fontSize: 12 }}>🔒 Private to:</span>
          {members.map(c => (
            <button type="button" key={c.id} className="ghost" data-testid="group-private-pick" onClick={() => { setPrivateTo(c); setPickingPrivate(false); }} style={{ padding: "4px 10px", fontSize: 13 }}>{c.name.split(/\s+/)[0]}</button>
          ))}
          <button type="button" className="ghost" onClick={() => setPickingPrivate(false)} style={{ padding: "4px 10px", fontSize: 13 }}>✕</button>
        </div>
      )}
      {privateTo && !pickingPrivate && (
        <div data-testid="group-private-chip" className="row" style={{ gap: 6, padding: "8px 12px 0" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 10px", borderRadius: 999, fontSize: 13, fontWeight: 700, color: "var(--text)", border: "1px solid var(--accent)", background: "rgba(124,140,255,0.15)" }}>
            🔒 Only {privateTo.name.split(/\s+/)[0]} sees this
            <button type="button" aria-label="Send to everyone instead" onClick={() => setPrivateTo(null)} style={{ background: "none", border: "none", color: "var(--text)", cursor: "pointer", fontSize: 13, padding: 0 }}>✕</button>
          </span>
        </div>
      )}
      {editing && <EditSheet testid="group-edit" who={editing.who} value={editing.text} busy={savingEdit}
        onChange={v => setEditing(e => (e ? { ...e, text: v } : e))} onSave={() => void saveEdit()} onClose={() => setEditing(null)} />}
      {selected && (
        <div data-testid="select-bar" className="row" style={{ padding: "10px 12px", borderTop: "1px solid var(--border)", gap: 8 }}>
          <span style={{ flex: 1, fontSize: 14 }}><b>{selected.size}</b> selected <span className="muted" style={{ fontSize: 12 }}>(up to 10)</span></span>
          <button className="ghost" onClick={() => setSelected(null)} data-testid="select-cancel">Cancel</button>
          <button className="btn" onClick={deleteSelected} disabled={!selected.size || deleting} data-testid="select-delete" style={{ background: "var(--bad)" }}>{deleting ? "…" : `🗑 Delete${selected.size > 1 ? ` ${selected.size}` : ""}`}</button>
        </div>
      )}
      <form onSubmit={e => { e.preventDefault(); send(); }} className="row" style={{ position: "relative", flexWrap: "nowrap", padding: "10px 12px", borderTop: "1px solid var(--border)", ...(selected ? { display: "none" } : {}) }}>
        {/* 🗣️ "@" offers the people you could name here too. */}
        <MentionPicker testid="group-mention" text={text} caret={caret} onPick={(name, at) => setText(t => putName(t, at, caret, name))} />
        {/* ➕ Everything you can do here, behind one button — the same menu a one-to-one text has,
            so the box, the menu and Send sit on one line instead of the row growing a button each. */}
        <div style={{ position: "relative", flexShrink: 0 }}>
          <button type="button" onClick={() => setMoreOpen(o => !o)} disabled={!msgs || busy} aria-label={moreOpen ? "Close menu" : "More: video chat, ICU"} aria-expanded={moreOpen} data-testid="group-more"
            style={{ position: "relative", zIndex: 42, borderRadius: 999, width: 40, height: 46, padding: 0, cursor: "pointer", fontSize: 24, lineHeight: 1, border: "none", background: "transparent", color: "var(--muted)" }}>＋</button>
          {moreOpen && (
            <>
              <div onClick={() => setMoreOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 40 }} />
              <div role="menu" data-testid="group-more-menu" className="card" style={{ position: "absolute", bottom: 52, left: 0, zIndex: 41, minWidth: 220, padding: 6, display: "flex", flexDirection: "column", gap: 2 }}>
                {!group.scene_title && <button type="button" role="menuitem" data-testid="group-scene-open" onClick={() => { setMoreOpen(false); setSceneSheet(true); }}
                  style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", padding: "10px 12px", border: "none", borderRadius: 10, background: "transparent", color: "var(--text)", cursor: "pointer", fontSize: 14 }}>🎥 Video chat</button>}
                {!group.scene_title && group.in_person_place != null && <button type="button" role="menuitem" data-testid="group-menu-icu" onClick={() => { setMoreOpen(false); setPeek(true); }}
                  style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", padding: "10px 12px", border: "none", borderRadius: 10, background: "transparent", color: "var(--text)", cursor: "pointer", fontSize: 14 }}>👁️ ICU — see everyone</button>}
                {group.scene_title && <button type="button" role="menuitem" data-testid="group-menu-peek" onClick={() => { setMoreOpen(false); setPeek(true); }}
                  style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", padding: "10px 12px", border: "none", borderRadius: 10, background: "transparent", color: "var(--text)", cursor: "pointer", fontSize: 14 }}>👀 Peek — see them on screen</button>}
                {/* 🧍 All of you in one place: she talks face to face instead of texting. */}
                {!group.scene_title && group.in_person_place == null && <button type="button" role="menuitem" data-testid="group-inperson-open" onClick={() => { setMoreOpen(false); setTogetherSheet({ place: "", busy: false }); }}
                  style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", padding: "10px 12px", border: "none", borderRadius: 10, background: "transparent", color: "var(--text)", cursor: "pointer", fontSize: 14 }}>🧍 Together in person</button>}
                {/* 🎙️ Say it instead of typing it — the words land in the box to send yourself. */}
                {/* 👥 Someone else comes along: everyone here plus whoever you pick, together in person. */}
                {!group.scene_title && chars.some(c => !members.some(m => m.id === c.id)) && <button type="button" role="menuitem" data-testid="group-bring-open"
                  onClick={() => { setMoreOpen(false); setBringSheet({ ids: [], place: group.in_person_place || "", busy: false }); }}
                  style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", padding: "10px 12px", border: "none", borderRadius: 10, background: "transparent", color: "var(--text)", cursor: "pointer", fontSize: 14 }}>👥 Bring someone along</button>}
                <button type="button" role="menuitem" data-testid="group-plan-open" onClick={() => { setMoreOpen(false); setPlanErr(""); setPlanOpen(true); }}
                  style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", padding: "10px 12px", border: "none", borderRadius: 10, background: "transparent", color: "var(--text)", cursor: "pointer", fontSize: 14 }}>📅 Make a plan</button>
                {/* 🔒 A line only one of them sees — and only you see her answer. */}
                <button type="button" role="menuitem" data-testid="group-private-open" onClick={() => { setMoreOpen(false); setPickingPrivate(true); }}
                  style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", padding: "10px 12px", border: "none", borderRadius: 10, background: "transparent", color: "var(--text)", cursor: "pointer", fontSize: 14 }}>🔒 Private message…</button>
                {/* 📸 A photo of some of them, or of them and you. */}
                <button type="button" role="menuitem" data-testid="group-photo-open" onClick={() => { setMoreOpen(false); setStudioMode(false); setPhotoSheet(true); }}
                  style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", padding: "10px 12px", border: "none", borderRadius: 10, background: "transparent", color: "var(--text)", cursor: "pointer", fontSize: 14 }}>📸 A photo</button>
                {/* 📷 The photo set: only when you're all in the studio together. */}
                {/\bstudio\b/i.test(group.in_person_place || "") && <button type="button" role="menuitem" data-testid="group-studio-open" onClick={() => { setMoreOpen(false); setStudioMode(true); setPhotoSheet(true); }}
                  style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", padding: "10px 12px", border: "none", borderRadius: 10, background: "transparent", color: "var(--text)", cursor: "pointer", fontSize: 14 }}>📷 Photo set</button>}
                {/* 🖼️ A picture you already have: it goes in with the words it was saved with, so they know what it is. */}
                <button type="button" role="menuitem" data-testid="group-gallery-open" onClick={() => { setMoreOpen(false); setPickGallery(true); }}
                  style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", padding: "10px 12px", border: "none", borderRadius: 10, background: "transparent", color: "var(--text)", cursor: "pointer", fontSize: 14 }}>🖼️ Share a picture</button>
                {mic.supported && <button type="button" role="menuitem" data-testid="group-mic" aria-pressed={mic.listening} onClick={() => { setMoreOpen(false); if (mic.listening) mic.stop(); else mic.start(text); }}
                  style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", padding: "10px 12px", border: "none", borderRadius: 10, background: "transparent", color: mic.listening ? "var(--bad)" : "var(--text)", cursor: "pointer", fontSize: 14 }}>{mic.listening ? "⏹ Stop listening" : "🎙️ Talk instead of typing"}</button>}
              </div>
            </>
          )}
        </div>
        <textarea ref={box} rows={1} value={text} onChange={e => { setText(e.target.value); setCaret(e.target.selectionStart ?? e.target.value.length); }}
          onSelect={e => setCaret((e.target as HTMLTextAreaElement).selectionStart ?? 0)}
          placeholder={msgs ? `Message ${group.title}…` : "Loading…"} aria-label="Message the group" disabled={!msgs}
          onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} style={{ resize: "none", maxHeight: 140, borderRadius: 20, flex: 1, minWidth: 0, width: "auto" }} />
        <StarButton testid="group-star" disabled={!msgs} onTap={() => tapStar(box, text, caret, setText, setCaret)} />
        <button className="btn" disabled={!text.trim() || busy || !msgs} aria-label="Send" style={{ borderRadius: 999, width: 46, height: 46, padding: 0, flexShrink: 0 }}>➤</button>
      </form>
      {/* 🎙️ While it's listening, so you know the box is filling itself. */}
      {(mic.listening || mic.error) && (
        <div style={{ padding: "0 14px 8px", fontSize: 12, color: mic.error ? "var(--bad)" : "var(--muted)" }}>
          {mic.error ? `⚠️ ${mic.error}` : "Listening… tap ＋ then ⏹ when you're done, and Send."}
        </div>
      )}
      {togetherSheet && (
        <div role="dialog" aria-modal="true" data-testid="group-inperson-sheet" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 3000 }} onClick={() => setTogetherSheet(null)}>
          <form className="card" onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); startTogether(togetherSheet.place.trim()); }} style={{ width: "100%", maxWidth: 520, margin: 10, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <div style={{ fontWeight: 800, fontSize: 17 }}>🧍 Together with {members.map(c => c.name).join(" & ")}</div>
              <button type="button" className="ghost" onClick={() => setTogetherSheet(null)} aria-label="Close" style={{ padding: "4px 10px" }}>✕</button>
            </div>
            <div className="muted" style={{ fontSize: 12 }}>You&apos;re all in one place — they&apos;ll talk face to face instead of texting, and 👁️ ICU shows what you&apos;d see.</div>
            <input value={togetherSheet.place} onChange={e => setTogetherSheet(t => (t ? { ...t, place: e.target.value } : t))} maxLength={120} autoFocus aria-label="Where are you all?" placeholder="Where are you? (the kitchen, the pub…)" data-testid="group-inperson-place" style={{ borderRadius: 12 }} />
            {togetherSheet.error && <div style={{ color: "var(--bad)", fontSize: 13 }}>⚠️ {togetherSheet.error}</div>}
            <button className="btn" disabled={togetherSheet.busy} data-testid="group-inperson-go">{togetherSheet.busy ? "…" : "🧍 We're together"}</button>
          </form>
        </div>
      )}
      {bringSheet && (
        <div role="dialog" aria-modal="true" data-testid="group-bring-sheet" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 3000 }} onClick={() => setBringSheet(null)}>
          <form className="card" onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); void bringAlong(); }} style={{ width: "100%", maxWidth: 520, margin: 10, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <div style={{ fontWeight: 800, fontSize: 17 }}>👥 Bring someone along</div>
              <button type="button" className="ghost" onClick={() => setBringSheet(null)} aria-label="Close" style={{ padding: "4px 10px" }}>✕</button>
            </div>
            <div className="muted" style={{ fontSize: 12 }}>Who else is coming? They join {members.map(c => c.name).join(" & ")} in person, each picking up from their own recent chat with you. Six at most.</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {chars.filter(c => !members.some(m => m.id === c.id)).map(c => {
                const on = bringSheet.ids.includes(c.id);
                const full = !on && members.length + bringSheet.ids.length >= 8;
                return (
                  <button key={c.id} type="button" disabled={full} data-testid={`bring-who-${c.name}`} aria-pressed={on}
                    onClick={() => setBringSheet(s => (s ? { ...s, ids: on ? s.ids.filter(x => x !== c.id) : [...s.ids, c.id] } : s))}
                    style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 10px 4px 4px", borderRadius: 999, cursor: full ? "default" : "pointer", fontSize: 13, fontWeight: 700, color: "var(--text)", opacity: full ? 0.4 : 1,
                      border: `1px solid ${on ? "var(--accent)" : "var(--border)"}`, background: on ? "rgba(124,140,255,0.15)" : "var(--surface2)" }}>
                    <CharacterFace c={c} size={24} /> {c.name}{on ? " ✓" : ""}
                  </button>
                );
              })}
            </div>
            <input value={bringSheet.place} onChange={e => setBringSheet(s => (s ? { ...s, place: e.target.value } : s))} maxLength={120} aria-label="Where are you all?" placeholder="Where are you? (the kitchen, the pub…)" data-testid="group-bring-place" style={{ borderRadius: 12 }} />
            {bringSheet.error && <div style={{ color: "var(--bad)", fontSize: 13 }}>⚠️ {bringSheet.error}</div>}
            <button className="btn" disabled={bringSheet.busy || !bringSheet.ids.length} data-testid="group-bring-go">{bringSheet.busy ? "…" : "👥 They're here"}</button>
          </form>
        </div>
      )}
      {sceneSheet && <SceneSheet who={members.map(c => c.name).join(" & ")} onClose={() => setSceneSheet(false)} onStart={startScene} />}
      {pickGallery && <GalleryPicker onClose={() => setPickGallery(false)} onPick={async f => {
        setPickGallery(false);
        if (!f.mediaId) return;
        setBusy(true); setErr("");
        try {
          let r = await api<{ shared: boolean; messages?: Msg[]; answers?: { id: string; name: string; ok: boolean; line: string }[] }>("/api/groups", { action: "photo.share", id: group.id, mediaId: f.mediaId });
          if (!r.shared) {
            // 🙋 She said no. You can still share it — it can hurt her trust and happiness, depending on the picture.
            const no = (r.answers || []).filter(a => !a.ok);
            if (!(await confirmAsk(`${no.map(a => a.name).join(", ")} said no: "${no[0]?.line || ""}" If you share it anyway it can really hurt ${no.length > 1 ? "their" : "her"} trust and happiness — some won't mind, some will, depending on the picture. Share it anyway?`, { yes: "Share anyway", danger: true }))) { setBusy(false); return; }
            r = await api("/api/groups", { action: "photo.share", id: group.id, mediaId: f.mediaId, overrideIds: no.map(a => a.id), theirLines: Object.fromEntries(no.map(a => [a.id, a.line])) });
          }
          setMsgs(m => [...(m || []), ...(r.messages || [])]); unsaved.current++;
        } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't share that."); }
        setBusy(false);
      }} />}
      {planOpen && <DmPlanSheet who="the group" busy={planBusy} err={planErr} onClose={() => setPlanOpen(false)} onSave={savePlan} />}
      <DmPlanBar onStart={async p => {
        try {
          const r = await api<{ group: Group }>("/api/groups", { action: "plan.start", id: group.id, planId: p.id, today: ymd(), name });
          setGroup(g => ({ ...g, ...r.group }));
          await api<{ messages: Msg[] }>("/api/groups", { action: "messages", id: group.id }).then(x => setMsgs(m => mergeNewest(m, x.messages))).catch(() => {});
          unsaved.current++; return true;
        } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't start it."); return false; }
      }} plans={plans} onChange={pid => setPlans(l => l.filter(x => x.id !== pid))} call={(pid, status) => api("/api/groups", { action: "plan.set", id: group.id, planId: pid, status })} />
      {photoSheet && <GroupPhotoSheet studio={studioMode} group={group} members={members} name={name} brains={brains} onClose={() => setPhotoSheet(false)}
        onMade={added => { setMsgs(m => [...(m || []), ...added]); setPhotoSheet(false); unsaved.current++; }} />}
      {peek && <GroupPeekSheet group={group} members={members} name={name} brains={brains} onClose={() => setPeek(false)} onMade={added => { setMsgs(m => [...(m || []), ...added]); setPeek(false); }} />}
    </div>
  );
}

/** Pick 2–8 characters (and an optional name) for a new group. */
export function GroupMaker({ chars, name, onClose, onMade }: { chars: Character[]; name: string; onClose: () => void; onMade: (g: Group) => void }) {
  useBack(true, onClose); // the phone's back button closes this, one step at a time
  const [pick, setPick] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const toggle = (id: string) => setPick(p => (p.includes(id) ? p.filter(x => x !== id) : p.length >= 8 ? p : [...p, id]));
  const make = async () => {
    setBusy(true); setErr("");
    try { onMade((await api<{ group: Group }>("/api/groups", { action: "create", memberIds: pick, title, name })).group); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't make the group."); setBusy(false); }
  };
  return (
    <div role="dialog" aria-modal="true" data-testid="group-maker" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 2500 }} onClick={onClose}>
      <div className="card" onClick={e => e.stopPropagation()} style={{ width: "100%", maxWidth: 560, maxHeight: "85vh", overflowY: "auto", borderBottomLeftRadius: 0, borderBottomRightRadius: 0, display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div style={{ fontWeight: 800, fontSize: 17 }}>👥 New group chat</div>
          <button className="ghost" onClick={onClose} aria-label="Close" style={{ padding: "4px 10px" }}>✕</button>
        </div>
        <div className="muted" style={{ fontSize: 12 }}>Pick 2–8 characters. Anyone who doesn&apos;t know each other yet meets here and starts as an acquaintance; the more you all chat, the closer they get.</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {chars.map(c => (
            <button key={c.id} type="button" onClick={() => toggle(c.id)} aria-pressed={pick.includes(c.id)} data-testid={`group-pick-${c.name}`}
              style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 10px 4px 4px", borderRadius: 999, cursor: "pointer", fontSize: 13, fontWeight: 700, color: "var(--text)",
                border: `1px solid ${pick.includes(c.id) ? "var(--accent)" : "var(--border)"}`, background: pick.includes(c.id) ? "rgba(124,140,255,0.15)" : "var(--surface2)" }}>
              <CharacterFace c={c} size={26} /> {c.name}{pick.includes(c.id) ? " ✓" : ""}
            </button>
          ))}
        </div>
        <input value={title} onChange={e => setTitle(e.target.value)} maxLength={60} placeholder="Group name (optional)" aria-label="Group name" />
        {err && <div style={{ color: "var(--bad)", fontSize: 13 }}>⚠️ {err}</div>}
        <button className="btn" disabled={pick.length < 2 || busy} onClick={make} data-testid="group-create">{busy ? "Introducing everyone…" : `Start group${pick.length ? ` (${pick.length})` : ""}`}</button>
      </div>
    </div>
  );
}

/** 👀 Peek in a group scene: pick who's in the picture (one or more), check the description, then it's made. */
function GroupPeekSheet({ group, members, name, brains, onClose, onMade }: { group: Group; members: Character[]; name: string; brains: string[]; onClose: () => void; onMade: (added: Msg[]) => void }) {
  useBack(true, onClose); // the phone's back button closes this, one step at a time
  const [ids, setIds] = useState<string[]>(members.map(c => c.id));
  // 🙋 You in the picture as well, for when it's a photo of all of you rather than a look at them.
  const [withMe, setWithMe] = useState(false);
  const [desc, setDesc] = useState("");
  const [forIds, setForIds] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  // Who writes it: Claude, or one of the Atlas brains this server has — the first picked character's by default.
  const [writer, setWriter] = useState(() => { const b = members[0]?.brain; return b && b !== "claude" ? b : ""; });
  const draft = async (pick: string[]) => {
    if (!pick.length) return;
    setLoading(true); setErr("");
    try { setDesc((await api<{ description: string }>("/api/groups", { action: "peek.draft", id: group.id, ids: pick, name, writer, withMe })).description); setForIds(`${pick.join()}|${withMe}`); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't peek right now."); }
    setLoading(false);
  };
  // Nothing is written until they tap ✍️ Write (and again to redo it).
  const toggle = (id: string) => setIds(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));
  const stale = !!desc && forIds !== `${ids.join()}|${withMe}`;
  const go = async () => {
    setLoading(true); setErr("");
    try { onMade((await api<{ added: Msg[] }>("/api/groups", { action: "peek", id: group.id, ids, description: desc, withMe, name })).added); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't make it."); setLoading(false); }
  };
  return (
    <div role="dialog" aria-modal="true" data-testid="group-peek-sheet" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 2500 }} onClick={onClose}>
      <div className="card" onClick={e => e.stopPropagation()} style={{ width: "100%", maxWidth: 560, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div style={{ fontWeight: 800, fontSize: 17 }}>👀 Peek</div>
          <button className="ghost" onClick={onClose} aria-label="Close" style={{ padding: "4px 10px" }}>✕</button>
        </div>
        <div className="muted" style={{ fontSize: 12 }}>Who&apos;s in the picture? Add 🙋 Me for a photo of all of you together. Then fix anything that&apos;s off in the description. Nobody knows you peeked.</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {members.map(c => (
            <button key={c.id} type="button" onClick={() => toggle(c.id)} aria-pressed={ids.includes(c.id)} data-testid={`peek-who-${c.name}`}
              style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 10px 4px 4px", borderRadius: 999, cursor: "pointer", fontSize: 13, fontWeight: 700, color: "var(--text)",
                border: `1px solid ${ids.includes(c.id) ? "var(--accent)" : "var(--border)"}`, background: ids.includes(c.id) ? "rgba(124,140,255,0.15)" : "var(--surface2)" }}>
              <CharacterFace c={c} size={24} /> {c.name}{ids.includes(c.id) ? " ✓" : ""}
            </button>
          ))}
          <button type="button" onClick={() => setWithMe(v => !v)} aria-pressed={withMe} data-testid="peek-who-me"
            style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 10px", borderRadius: 999, cursor: "pointer", fontSize: 13, fontWeight: 700, color: "var(--text)",
              border: `1px solid ${withMe ? "var(--accent)" : "var(--border)"}`, background: withMe ? "rgba(124,140,255,0.15)" : "var(--surface2)" }}>
            🙋 Me{withMe ? " ✓" : ""}
          </button>
        </div>
        <textarea value={desc} onChange={e => setDesc(e.target.value)} maxLength={1500} rows={5} aria-label="Peek description" disabled={loading && !desc}
          placeholder={loading ? "Writing what you'd see…" : "What you see right now"} style={{ resize: "vertical" }} />
        <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
          <label className="row muted" style={{ gap: 4, fontSize: 12 }} title="Who writes it">🧠
            <select value={writer} aria-label="Who writes it" data-testid="peek-writer" disabled={loading} onChange={e => setWriter(e.target.value)} style={{ padding: "4px 6px", fontSize: 12, width: "auto", borderRadius: 8 }}>
              {[{ id: "", label: "Claude (same as Velo)" }, ...BRAIN_OPTIONS.filter(o => o.atlas && (brains.includes(o.id) || o.id === writer)).map(o => ({ id: o.id as string, label: o.label as string }))]
                .map(o => <option key={o.id || "same"} value={o.id}>{o.label}</option>)}
            </select>
          </label>
          <button className="ghost" onClick={() => draft(ids)} disabled={loading || !ids.length} data-testid="peek-rewrite" style={{ flexShrink: 0 }}>{loading ? "…" : desc.trim() && !stale ? "✍️ Rewrite" : `✍️ Write for ${members.filter(c => ids.includes(c.id)).map(c => c.name).join(" & ") || "…"}`}</button>
        </div>
        {err && <div style={{ color: "var(--bad)", fontSize: 13 }}>⚠️ {err}</div>}
        <button className="btn" onClick={go} disabled={loading || !ids.length || desc.trim().length < 10} data-testid="peek-go">{loading ? "…" : "👀 Peek"}</button>
      </div>
    </div>
  );
}

/**
 * 📸 A photo in a group: pick who's in it — up to three faces, counting you — then the
 * description. It starts blank: tap ✍️ Write it for one written from the chat, or just type your
 * own. Whatever the box says is what the picture is made from, word for word.
 */
function GroupPhotoSheet({ studio, group, members, name, brains, onClose, onMade }: { studio?: boolean; group: Group; members: Character[]; name: string; brains: string[]; onClose: () => void; onMade: (added: Msg[]) => void }) {
  useBack(true, onClose); // the phone's back button closes this, one step at a time
  const [ids, setIds] = useState<string[]>(members[0] ? [members[0].id] : []);
  // 📨 Whose photo it is when it lands in the chat — one of the ones in it, so the others have
  // someone to answer. Follows your first pick unless you say otherwise.
  const [from, setFrom] = useState<string>(members[0]?.id || "");
  const [withMe, setWithMe] = useState(false);
  const [about, setAbout] = useState("");
  const [desc, setDesc] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [writer, setWriter] = useState(() => { const b = members[0]?.brain; return b && b !== "claude" ? b : ""; });
  // 📷 On set: after the first shot, keep its background / attire / look — each can be turned off.
  const [keep, setKeep] = useState<StudioKeep>({ bg: true, attire: true, look: true });
  const [shots, setShots] = useState(0);
  const [place, setPlace] = useState(""); // 📍 this shot's location
  const [biz, setBiz] = useState(false); // 📸 post to Pica / pay the models
  useEffect(() => { if (studio) api<{ shots: number }>("/api/groups", { action: "studio.state", id: group.id }).then(r => setShots(r.shots)).catch(() => {}); }, [studio, group.id]);
  const picked = ids.length + (withMe ? 1 : 0);
  const full = picked >= 3;
  const toggle = (id: string) => setIds(p => {
    const next = p.includes(id) ? p.filter(x => x !== id) : full ? p : [...p, id];
    setFrom(f => (next.includes(f) ? f : next[0] || ""));
    return next;
  });
  const write = async () => {
    setLoading(true); setErr("");
    try { setDesc((await api<{ description: string }>("/api/groups", { action: "photo.draft", id: group.id, ids, withMe, about, name, writer, studio: !!studio })).description); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't write one."); }
    setLoading(false);
  };
  const go = async () => {
    setLoading(true); setErr("");
    try { onMade((await api<{ added: Msg[] }>("/api/groups", { action: "photo", id: group.id, ids, withMe, from, description: desc, ...(studio ? { studio: keep, ...(place ? { placePhotoId: place } : {}) } : {}) })).added); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't make it."); setLoading(false); }
  };
  const chip = (on: boolean) => ({ display: "flex", alignItems: "center", gap: 6, padding: "4px 10px 4px 4px", borderRadius: 999, cursor: "pointer", fontSize: 13, fontWeight: 700,
    color: "var(--text)", border: `1px solid ${on ? "var(--accent)" : "var(--border)"}`, background: on ? "rgba(124,140,255,0.15)" : "var(--surface2)" } as const);
  return (
    <div role="dialog" aria-modal="true" data-testid="group-photo-sheet" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 3000 }} onClick={onClose}>
      <div className="card" onClick={e => e.stopPropagation()} style={{ width: "100%", maxWidth: 560, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, display: "flex", flexDirection: "column", gap: 10, padding: 14 }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div style={{ fontWeight: 800, fontSize: 17 }}>{studio ? "📷 Photo set" : "📸 A photo"}</div>
          <div className="row" style={{ gap: 6 }}>
            {studio && shots > 0 && <button className="ghost" onClick={() => setBiz(true)} data-testid="group-studio-biz" style={{ padding: "4px 10px", fontSize: 12 }}>📸 Post / pay</button>}
            <button className="ghost" onClick={onClose} aria-label="Close" style={{ padding: "4px 10px" }}>✕</button>
          </div>
          {biz && <ShootBizSheet scope={{ groupId: group.id }} onClose={() => setBiz(false)} />}
        </div>
        <div className="muted" style={{ fontSize: 12 }}>
          Who&apos;s in it? Up to three, counting you. {group.in_person_place != null
            ? "You're all together, so it's the lot of you where you are now."
            : "You're not together, so it's one of them where she is now — or an older photo from a day they were."}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {members.map(c => {
            const on = ids.includes(c.id);
            return (
              <button key={c.id} type="button" onClick={() => toggle(c.id)} aria-pressed={on} disabled={!on && full} data-testid={`group-photo-who-${c.name}`}
                style={{ ...chip(on), opacity: !on && full ? 0.5 : 1 }}>
                <CharacterFace c={c} size={24} /> {c.name}{on ? " ✓" : ""}
              </button>
            );
          })}
          <button type="button" onClick={() => setWithMe(v => !v)} aria-pressed={withMe} disabled={!withMe && full} data-testid="group-photo-me"
            style={{ ...chip(withMe), opacity: !withMe && full ? 0.5 : 1, padding: "6px 12px" }}>🙋 Me{withMe ? " ✓" : ""}</button>
        </div>
        {!studio && ids.length > 1 && (
          <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <span className="muted" style={{ fontSize: 12 }}>📨 Sent by</span>
            {members.filter(c => ids.includes(c.id)).map(c => (
              <button key={c.id} type="button" onClick={() => setFrom(c.id)} aria-pressed={from === c.id} data-testid={`group-photo-from-${c.name}`}
                style={{ ...chip(from === c.id), padding: "4px 10px" }}>{c.name}{from === c.id ? " ✓" : ""}</button>
            ))}
          </div>
        )}
        <div className="row" style={{ gap: 8 }}>
          <input value={about} onChange={e => setAbout(e.target.value)} maxLength={300} aria-label="What photo" data-testid="group-photo-about"
            placeholder="e.g. at the pub last Friday" style={{ flex: 1, minWidth: 0, borderRadius: 12 }} />
          <button className="ghost" onClick={write} disabled={loading || !picked} data-testid="group-photo-write" style={{ flexShrink: 0 }}>{loading && !desc ? "…" : "✍️ Write it"}</button>
        </div>
        <textarea value={desc} onChange={e => setDesc(e.target.value)} maxLength={1500} rows={5} aria-label="Photo description" data-testid="group-photo-desc"
          placeholder="…or write the photo yourself: where they are, what they're wearing, what's happening" style={{ resize: "vertical", borderRadius: 12 }} />
        {studio && <PlacePhotoPick value={place} onChange={setPlace} prefer={shots === 0 ? group.in_person_place || "" : ""} title="📍 Shoot location" />}
        {studio && shots > 0 && <StudioKeepBoxes keep={place ? { ...keep, bg: false } : keep} onChange={k => { if (place && k.bg) setPlace(""); setKeep(k); }} />}
        {err && <div style={{ color: "var(--bad)", fontSize: 13 }}>⚠️ {err}</div>}
        <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
          <label className="row muted" style={{ gap: 4, fontSize: 12 }} title="Who writes it">🧠
            <select value={writer} aria-label="Who writes it" data-testid="group-photo-writer" disabled={loading} onChange={e => setWriter(e.target.value)} style={{ padding: "4px 6px", fontSize: 12 }}>
              {[{ id: "", label: "Claude (same as Velo)" }, ...BRAIN_OPTIONS.filter(o => o.atlas && (brains.includes(o.id) || o.id === writer)).map(o => ({ id: o.id as string, label: o.label }))]
                .map(o => <option key={o.id || "same"} value={o.id}>{o.label}</option>)}
            </select>
          </label>
          <button className="btn" onClick={go} disabled={loading || !picked || desc.trim().length < 10} data-testid="group-photo-go">{loading && desc ? "Making it…" : "📸 Make this photo"}</button>
        </div>
      </div>
    </div>
  );
}
