"use client";
// 🎭 Characters: a row of chips above the chat (Velo + each character, and New for admins),
// and the admin editor: personality, backstory, relation to the user, call voice, and a
// portrait (Atlas Cloud Seedream). Every character follows Velo's safety rules.
import { useEffect, useRef, useState } from "react";
import { useBack, hold as holdBack } from "./lib/back";
import { api, data, uploadCharacterPicture } from "./lib/api";
import { confirmAsk } from "./lib/dialog";
import { localConflict } from "./lib/local";
import { VeloAvatar } from "./avatar";
import { CHARACTER_VOICES } from "./lib/voices";
import { TRAITS, PRESETS, DEFAULT_TRAITS, cleanTraits, type TraitKey } from "./lib/traits";
import { CHARACTER_ZONES } from "./lib/states";
import { GroupFaces, type Group } from "./groups";
import { BRAIN_OPTIONS } from "./lib/brainOptions";
import { PLACES } from "./lib/places";

type VoiceOption = { id: string; name: string; kind: "female" | "male"; about: string; preview: string; owner?: string };

export type Character = { id: string; name: string; personality: string; backstory: string; relation: string; appearance: string; job: string; casual_wear: string; hobbies: string; voice: string; voice_name: string; voice_kind: "female" | "male"; romantic: boolean; romance_arc: string; reference_ids: string[]; time_zone: string; traits: Record<string, number>; preset: string; birthday: string; brain?: string; standing?: string; work_attire?: string; works_at?: string; work_days?: number[]; work_start?: string; work_end?: string; part_time?: boolean; school?: string; class_days?: number[]; class_start?: string; class_end?: string; poly_ok?: boolean; sapphic?: boolean; explicit_ok?: boolean; live_in?: boolean; neighbor?: boolean; local?: boolean; lives_in?: string; attached?: "single" | "dating" | "married"; sees_others?: boolean; lesbian?: boolean; lesbian_personality?: string; partner?: string; speech?: string; speech_on?: boolean; big_following?: boolean; busy?: "work" | "class" | null; ditched?: boolean; home?: boolean; together?: boolean; on_call?: boolean; in_person?: boolean; at_yours?: boolean; hinting?: boolean; pica_handle?: string | null; portrait_url: string | null; portrait_job: string | null };

/** A character's picture in a circle (their initial until a portrait exists). */
export function CharacterFace({ c, size }: { c: Pick<Character, "name" | "portrait_url">; size: number }) {
  if (c.portrait_url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={c.portrait_url} alt={c.name} width={size} height={size} style={{ display: "block", flexShrink: 0, width: size, height: size, borderRadius: "50%", objectFit: "cover", objectPosition: "top" }} />;
  }
  return <span aria-label={c.name} style={{ display: "flex", flexShrink: 0, width: size, height: size, borderRadius: "50%", alignItems: "center", justifyContent: "center", background: "linear-gradient(135deg, var(--accent), var(--accent2))", color: "#fff", fontWeight: 800, fontSize: size * 0.42 }}>{c.name.slice(0, 1).toUpperCase()}</span>;
}

/** 🏷️ On a chip: her first name, and her surname down to its initial, so more of them fit. */
const shortName = (full: string) => {
  const bits = String(full || "").trim().split(/\s+/);
  if (bits.length < 2) return bits[0] || "";
  const last = bits[bits.length - 1];
  return `${bits.slice(0, -1).join(" ")} ${last.slice(0, 1).toUpperCase()}.`;
};

const chip = (on: boolean, busy?: "work" | "class" | null, home?: boolean, together?: boolean) => ({ display: "flex", alignItems: "center", gap: 6, flexShrink: 0, padding: "4px 10px 4px 4px", borderRadius: 999, cursor: "pointer", fontSize: 12, fontWeight: 700,
  // 🎓 in class: yellow. 💼 at work: orange. The ring stays when she's ditched it — she gets a 😏 instead.
  // 🧍🎥 together right now (in person or on a video chat): a faint blue hue, over everything else.
  // 🏠 home (someone who lives with you): faint green.
  border: `${busy || home || together ? 2 : 1}px solid ${together ? "rgba(96,165,250,0.65)" : busy === "class" ? "#facc15" : busy === "work" ? "#f97316" : home ? "rgba(74,222,128,0.5)" : on ? "var(--accent)" : "var(--border)"}`,
  background: together ? "rgba(96,165,250,0.18)" : on ? "rgba(124,140,255,0.15)" : "var(--surface2)", color: "var(--text)" } as const);

/** The chips above the chat. Tap a chip to switch chats; admins tap the open one again to edit it. */
/** 🔴 A small number on a chip: their unread messages there. */
const Badge = ({ n }: { n?: number }) => (n ? <span data-testid="unread-badge" aria-label={`${n} unread`} style={{ flexShrink: 0, minWidth: 18, height: 18, padding: "0 5px", borderRadius: 999, background: "#ef4444", color: "#fff", fontSize: 11, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{n > 99 ? "99+" : n}</span> : null);

/** 🔴 They've dropped a hint lately: a red dot until you do something about it (or two days pass). */
const Hinting = ({ c }: { c: Character }) =>
  c.hinting ? <span data-testid="hint-dot" title={`${c.name} has hinted at something — have a look in 🎁 Gifts`} aria-label="has hinted at something"
    style={{ width: 8, height: 8, borderRadius: "50%", background: "#ef4444", display: "inline-block", flexShrink: 0 }} /> : null;

/** 🩷 A neighbor (the box is ticked on her card): a small pink dot just before her name. */
const NeighborDot = ({ c }: { c: Character }) =>
  c.neighbor ? <span data-testid="neighbor-dot" title={`${c.name} is a neighbor`} aria-label="neighbor"
    style={{ width: 8, height: 8, borderRadius: "50%", background: "#ec4899", display: "inline-block", flexShrink: 0, marginRight: 5 }} /> : null;

/** ⭐ At your place right now — round at yours, or living with you and in. */
/** 😏 She should be in class or at work, and she's skipped it — for you. */
/** 👀 Where she is, at a glance: on a call, with you, at yours, at work, in class, or home. */
const Where = ({ c }: { c: Character }) => {
  const bits: { icon: string; what: string }[] = [];
  if (c.on_call) bits.push({ icon: "🎥", what: `On a video chat with ${c.name}` });
  if (c.in_person) bits.push({ icon: "🧍", what: `You're with ${c.name} right now` });
  if (c.at_yours) bits.push({ icon: "🏠", what: `${c.name} is at your place` });
  if (!c.together && c.busy === "work") bits.push({ icon: "💼", what: `${c.name} is at work` });
  if (!c.together && c.busy === "class") bits.push({ icon: "📚", what: `${c.name} is in class` });
  if (!c.together && !c.busy && c.home) bits.push({ icon: "🛋️", what: `${c.name} is home` });
  if (!bits.length) return null;
  return <>{bits.map(b => <span key={b.icon} data-testid={`where-${b.icon}`} title={b.what} aria-label={b.what} style={{ fontSize: 11, marginLeft: 1 }}>{b.icon}</span>)}</>;
};

const Ditched = ({ c }: { c: Character }) =>
  c.ditched ? <span data-testid="ditched" title={`${c.voice_kind === "male" ? "He's" : "She's"} ${c.busy === "class" ? "skipped class" : "called off work"} today`} aria-label="skipped it today" style={{ fontSize: 11, marginLeft: 1 }}>😏</span> : null;

/** 💍 Married. ⚢ Into women (until you win her round). */
const Attached = ({ c }: { c: Character }) => (
  <>
    {c.attached === "married" && <span data-testid="is-married" title={c.partner ? `Married to ${c.partner}` : "Married"} aria-label="married" style={{ fontSize: 11, marginLeft: 1 }}>💍</span>}
    {c.lesbian && <span data-testid="is-sapphic" title="Into women — win her round and this goes" aria-label="into women" style={{ fontSize: 11, marginLeft: 1 }}>⚢</span>}
  </>
);

/** 💞🤫 Where the romance stands, on her chip: official, or kept secret. */
const STANDING_BADGE: Record<string, { icon: string; title: string }> = {
  gf: { icon: "💞", title: "Officially together" },
  secret: { icon: "🤫", title: "Seeing each other, kept quiet" },
  "gf+secret": { icon: "💞🤫", title: "Your girlfriend — and nobody knows" },
};
const Standing = ({ c }: { c: Character }) => {
  const b = c.romantic && c.standing ? STANDING_BADGE[c.standing] : null;
  return b ? <span data-testid={`standing-${c.standing}`} title={b.title} aria-label={b.title} style={{ fontSize: 11, marginLeft: 1 }}>{b.icon}</span> : null;
};

/**
 * 🎂 Her birthday, in her own time zone: a cake on the day itself, and a faded one the day before
 * so you have a moment's warning.
 */
function Cake({ c }: { c: Pick<Character, "name" | "birthday" | "time_zone"> }) {
  if (!c.birthday || !/^\d{4}-\d{2}-\d{2}$/.test(c.birthday)) return null;
  const when = (ms: number) => {
    try { return new Intl.DateTimeFormat("en-CA", { timeZone: c.time_zone || undefined, month: "2-digit", day: "2-digit" }).format(new Date(ms)); }
    catch { return new Intl.DateTimeFormat("en-CA", { month: "2-digit", day: "2-digit" }).format(new Date(ms)); }
  };
  const hers = c.birthday.slice(5, 10);
  const now = Date.now();
  const today = when(now) === hers, eve = !today && when(now + 86_400_000) === hers;
  if (!today && !eve) return null;
  return <span data-testid={`cake-${c.name}`} aria-label={today ? `${c.name}'s birthday is today` : `${c.name}'s birthday is tomorrow`}
    title={today ? `It's ${c.name}'s birthday today` : `${c.name}'s birthday is tomorrow`}
    style={{ opacity: today ? 1 : 0.35, marginRight: 4 }}>🎂</span>;
}

export function CharacterStrip({ characters, active, admin, openTick = 0, onPick, onNew, onEdit, onGallery, onTheirGallery, onVeloGallery, onAllPictures, unread = {}, newest = {}, groups = [], activeGroup = null, onPickGroup, onNewGroup, onGroupGallery }: {
  characters: Character[]; active: string | null; admin: boolean; openTick?: number; onPick: (id: string | null) => void; onNew: () => void; onEdit: (c: Character) => void; onGallery: () => void; unread?: Record<string, number>; newest?: Record<string, string>;
  onTheirGallery?: (c: Character) => void; onVeloGallery?: () => void; onAllPictures?: () => void; onGroupGallery?: (g: Group) => void;
  groups?: Group[]; activeGroup?: string | null; onPickGroup?: (id: string) => void; onNewGroup?: () => void;
}) {
  // 📋 One line at the top: who you're talking to, and everything else behind a tap. A row of chips
  // was fine with four of them and unreadable with twenty.
  const [open, setOpen] = useState(false);
  useBack(open, () => setOpen(false)); // the phone's back button closes the list first
  // 👆👆 Opened from outside (two taps on the Chat tab), not only by the bar itself.
  useEffect(() => { if (openTick) setOpen(true); }, [openTick]);
  const inGroup = groups.find(g => g.id === activeGroup) || null;
  const here = characters.find(c => c.id === active) || null;
  // 🔤 Alphabetical, always — except that anyone you're actually with right now (in person or on
  // video) sits at the very top, then whoever has something unread; both newest first, and both
  // drop back into place the moment it's over or you've read it.
  const recent = (a: { id: string }, b: { id: string }) => (newest[b.id] || "").localeCompare(newest[a.id] || "");
  const order = [...characters].sort((a, b) => {
    if (!!a.together !== !!b.together) return a.together ? -1 : 1;
    if (a.together && b.together) return recent(a, b) || a.name.localeCompare(b.name);
    const ua = unread[a.id] || 0, ub = unread[b.id] || 0;
    if (!!ua !== !!ub) return ua ? -1 : 1;
    if (ua && ub) return recent(a, b) || a.name.localeCompare(b.name);
    return a.name.localeCompare(b.name);
  });
  // 👥 Same for groups: the one you're in right now first, then unread, then by name.
  const live = (g: Group) => !!g.scene_title || g.in_person_place != null;
  const groupOrder = [...groups].sort((a, b) => {
    if (live(a) !== live(b)) return live(a) ? -1 : 1;
    const ua = unread[a.id] || 0, ub = unread[b.id] || 0;
    if (!!ua !== !!ub) return ua ? -1 : 1;
    return recent(a, b) || a.title.localeCompare(b.title);
  });
  const pick = (go: () => void) => { setOpen(false); go(); };
  const row = (on: boolean) => ({ display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left" as const, padding: "8px 10px", borderRadius: 12, cursor: "pointer",
    border: `1px solid ${on ? "var(--accent)" : "transparent"}`, background: on ? "rgba(124,140,255,.15)" : "transparent", color: "var(--text)", fontSize: 14, fontWeight: 700 });
  const pic = { flexShrink: 0, padding: "4px 8px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface2)", cursor: "pointer", fontSize: 13 } as const;

  return (
    <div data-testid="character-strip" style={{ position: "relative", width: "100%", minWidth: 0, flexShrink: 0, padding: "10px 12px 8px", borderBottom: "1px solid var(--border)" }}>
      <div className="row" style={{ gap: 8 }}>
        <button data-testid="who-open" aria-expanded={open} onClick={() => setOpen(o => !o)}
          style={{ ...chip(true, here?.busy, here?.home, here?.together), flex: 1, minWidth: 0, justifyContent: "flex-start", fontSize: 14, padding: "5px 12px 5px 5px" }}>
          {inGroup ? <GroupFaces g={inGroup} chars={characters} size={26} /> : here ? <CharacterFace c={here} size={26} /> : <VeloAvatar size={26} />}
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{inGroup ? inGroup.title : here ? here.name : "Velo"}</span>
          <Badge n={Object.entries(unread).reduce((n, [id, x]) => n + (id === (active || "velo") ? 0 : x), 0)} />
          <span aria-hidden style={{ opacity: 0.7 }}>{open ? "▴" : "▾"}</span>
        </button>
        {/* ✏️ The card of whoever you're talking to. A group has no card, so it greys out. */}
        {admin && <button style={{ ...pic, opacity: here ? 1 : 0.4, cursor: here ? "pointer" : "default" }} disabled={!here}
          onClick={() => here && onEdit(here)} data-testid="card-edit" aria-label={here ? `Edit ${here.name}'s card` : "No card to edit"}
          title={here ? `${here.name}'s card` : inGroup ? "A group has no card" : "Pick someone to open their card"}>✏️</button>}
        {/* 🖼️ Everything you have, always one tap away. */}
        {onAllPictures && <button style={pic} onClick={onAllPictures} data-testid="gallery-all" aria-label="All pictures" title="All pictures">🖼️</button>}
      </div>

      {open && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 40 }} />
          <div data-testid="who-list" style={{ position: "absolute", left: 12, right: 12, top: "100%", zIndex: 41, maxHeight: "60dvh", overflowY: "auto", display: "flex", flexDirection: "column", gap: 4,
            padding: 8, borderRadius: 14, background: "var(--surface)", border: "1px solid var(--border)", boxShadow: "0 10px 30px rgba(0,0,0,.45)" }}>
            <div className="row" style={{ gap: 6 }}>
              <button style={{ ...row(active === null && !activeGroup), flex: 1, minWidth: 0 }} onClick={() => pick(() => onPick(null))} data-testid="who-velo">
                <VeloAvatar size={26} /><span style={{ flex: 1 }}>Velo</span><Badge n={active === null ? 0 : unread.velo} />
              </button>
              {onVeloGallery && <button style={pic} onClick={() => pick(() => onVeloGallery())} data-testid="who-gallery-velo" aria-label="Velo's pictures" title="Velo's pictures">🖼️</button>}
            </div>
            {order.map(c => (
              <div key={c.id} className="row" style={{ gap: 6 }}>
                <button style={{ ...row(active === c.id), flex: 1, minWidth: 0 }} data-testid={`who-${c.name}`} data-busy={c.busy || undefined} data-ditched={c.ditched ? "yes" : undefined}
                  data-home={c.home ? "yes" : undefined} data-together={c.together ? "yes" : undefined}
                  title={c.together ? `You're with ${c.name} right now` : c.ditched ? `${c.name} should be ${c.busy === "class" ? "in class" : "at work"} — ${c.voice_kind === "male" ? "he's" : "she's"} not` : c.busy === "work" ? `${c.name} is at work` : c.busy === "class" ? `${c.name} is in class` : undefined}
                  onClick={() => pick(() => (active !== c.id ? onPick(c.id) : admin ? onEdit(c) : undefined))}>
                  <span style={{ ...chip(false, c.busy, c.home, c.together), padding: 0, border: "none", background: "none" }}><CharacterFace c={c} size={26} /></span>
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    <NeighborDot c={c} /><Cake c={c} /><Hinting c={c} />{c.name}<Where c={c} /><Ditched c={c} /><Attached c={c} /><Standing c={c} />
                  </span>
                  <Badge n={active === c.id ? 0 : unread[c.id]} />
                </button>
                {onTheirGallery && <button style={pic} onClick={() => pick(() => onTheirGallery(c))} data-testid={`who-gallery-${c.name}`} aria-label={`${c.name}'s pictures`} title={`${c.name}'s pictures`}>🖼️</button>}
              </div>
            ))}
            {!!groups.length && <div className="muted" style={{ fontSize: 11, fontWeight: 700, padding: "8px 10px 2px" }}>Groups</div>}
            {groupOrder.map(g => (
              <div key={g.id} className="row" style={{ gap: 6 }}>
                <button style={{ ...row(activeGroup === g.id), flex: 1, minWidth: 0 }} data-testid={`who-group-${g.title}`} onClick={() => pick(() => onPickGroup?.(g.id))}
                  data-together={g.scene_title || g.in_person_place != null ? "yes" : undefined} title={g.scene_title || g.in_person_place != null ? `You're with ${g.title} right now` : undefined}>
                  <GroupFaces g={g} chars={characters} size={22} />
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.title}</span>
                  <Badge n={activeGroup === g.id ? 0 : unread[g.id]} />
                </button>
                {onGroupGallery && <button style={pic} onClick={() => pick(() => onGroupGallery(g))} data-testid={`who-group-gallery-${g.title}`} aria-label={`${g.title} pictures`} title={`${g.title} pictures`}>🖼️</button>}
              </div>
            ))}
            {onNewGroup && characters.length >= 2 && <button style={row(false)} onClick={() => pick(() => onNewGroup())} data-testid="group-new">👥 New group</button>}
            {admin && <button style={row(false)} onClick={() => pick(() => onNew())} data-testid="character-new">＋ New character</button>}
            <button style={row(false)} onClick={() => pick(() => onGallery())} data-testid="gallery-open">🖼️ This chat&apos;s pictures</button>
          </div>
        </>
      )}
    </div>
  );
}

/** Create or edit a character, and generate their portrait. */
export function CharacterEditor({ initial, draft, portraits, brains = [], brainModels = [], onClose, onSaved, onDeleted, onDuplicated, onSocial }: {
  initial: Character | null; draft?: Partial<Character> | null; portraits: boolean; brains?: string[]; brainModels?: { id: string; model: string }[]; onClose: () => void; onSaved: (c: Character) => void; onDeleted: (id: string) => void; onDuplicated?: (c: Character) => void; onSocial?: (accountId: string) => void;
}) {
  // ✋ Closing with changes that aren't saved yet asks first: "Close anyway" drops them, "Keep editing" stays.
  const unsaved = useRef(false);
  const tryClose = async () => {
    if (unsaved.current && !(await confirmAsk("You have changes that aren't saved yet. Close anyway and lose them?", { yes: "Close anyway" }))) { holdBack(); return; }
    onClose();
  };
  useBack(true, tryClose); // the phone's back button closes her card (the same way)
  const [c, setC] = useState<Character | null>(initial);
  // ✨ A "make one for me" draft fills everything in; nothing is saved until Save.
  const seed: Partial<Character> | null = initial || draft || null;
  const [name, setName] = useState(seed?.name || "");
  const [personality, setPersonality] = useState(seed?.personality || "");
  const [backstory, setBackstory] = useState(seed?.backstory || "");
  const [relation, setRelation] = useState(seed?.relation || "");
  const [appearance, setAppearance] = useState(seed?.appearance || "");
  const [job, setJob] = useState(seed?.job || "");
  // 💼 Her work week.
  const [attire, setAttire] = useState(seed?.work_attire || "");
  const [workDays, setWorkDays] = useState<number[]>(seed?.work_days || []);
  // 🗺️ Where she works, when it's one of the local spots — her job can stay "server".
  const [worksAt, setWorksAt] = useState(seed?.works_at || "");
  const [workStart, setWorkStart] = useState(seed?.work_start || "");
  const [workEnd, setWorkEnd] = useState(seed?.work_end || "");
  const [partTime, setPartTime] = useState(!!seed?.part_time);
  // 🎓 Her classes: their own days and hours, and where she studies.
  const [school, setSchool] = useState(seed?.school || "");
  const [classDays, setClassDays] = useState<number[]>(seed?.class_days || []);
  const [classStart, setClassStart] = useState(seed?.class_start || "");
  const [classEnd, setClassEnd] = useState(seed?.class_end || "");
  // 💞🌈 Romance options.
  const [polyOk, setPolyOk] = useState(!!seed?.poly_ok);
  // 💞🤫 Where it stands: official girlfriend, or together but kept quiet (one or the other).
  const [liveIn, setLiveIn] = useState(!!seed?.live_in);
  const [local, setLocal] = useState(!!seed?.local);
  const [livesIn, setLivesIn] = useState(seed?.lives_in || "");
  // 🏘️ A few doors down: she knows it, and she can stop by when you're marked home.
  const [neighbor, setNeighbor] = useState(!!seed?.neighbor);
  // 💍 Where else her heart is, and whether she might start something of her own.
  const [attached, setAttached] = useState<"single" | "dating" | "married">(seed?.attached || "single");
  const [partner, setPartner] = useState(seed?.partner || "");
  const [seesOthers, setSeesOthers] = useState(!!seed?.sees_others);
  const [lesbian, setLesbian] = useState(!!seed?.lesbian);
  // ⚢ The version of her that's used while that tick is on — usually her usual self, a clause or two different.
  const [lesbianWho, setLesbianWho] = useState(seed?.lesbian_personality || "");
  const [gf, setGf] = useState(!!seed?.standing?.includes("gf"));
  const [secret, setSecret] = useState(!!seed?.standing?.includes("secret"));
  const [sapphic, setSapphic] = useState(!!seed?.sapphic);
  const [explicitOk, setExplicitOk] = useState(!!seed?.explicit_ok);
  const [bigFollowing, setBigFollowing] = useState(!!seed?.big_following);
  const [wear, setWear] = useState(seed?.casual_wear || "");
  const [hobbies, setHobbies] = useState(seed?.hobbies || "");
  const first = CHARACTER_VOICES[0];
  const [romantic, setRomantic] = useState(!!seed?.romantic);
  const [arc, setArc] = useState(seed?.romance_arc || "");
  // 🗣️ How she talks: habits of her voice, learned from her own messages and yours to edit.
  const [speech, setSpeech] = useState(seed?.speech || "");
  const [speechOn, setSpeechOn] = useState(seed?.speech_on !== false);
  const [learning, setLearning] = useState(false);
  const [traits, setTraits] = useState<Record<TraitKey, number>>(cleanTraits(seed?.traits && Object.keys(seed.traits).length ? seed.traits : DEFAULT_TRAITS));
  const [preset, setPreset] = useState(seed?.preset || "");
  const [zone, setZone] = useState(seed?.time_zone || "");
  const [bday, setBday] = useState(seed?.birthday || "");
  const [brain, setBrain] = useState(seed?.brain || "");
  // 📄 Duplicate: a copy under a new name (her pictures stay with her).
  const [copying, setCopying] = useState(false);
  const [copyName, setCopyName] = useState("");
  const [copyErr, setCopyErr] = useState("");
  const duplicate = async () => {
    if (!c) return;
    setCopyErr("");
    try { const r = await api<{ character: Character }>("/api/characters", { action: "duplicate", id: c.id, name: copyName.trim() }); setCopying(false); onDuplicated?.(r.character); }
    catch (e) { setCopyErr(e instanceof Error ? e.message : `Couldn't copy ${G.them}.`); }
  };
  // Switching ♀/♂ moves the voice to one that matches (and clears the woman-only options).
  const switchGender = (g: "female" | "male") => {
    setGender(g);
    if (voice.kind === g) return;
    const v = CHARACTER_VOICES.find(x => x.kind === g) || CHARACTER_VOICES[0];
    setVoice({ id: v.voiceId, name: v.name, kind: v.kind, about: v.about, preview: "" });
    if (g === "male") { setGf(false); setSecret(false); setSapphic(false); setBigFollowing(false); }
  };
  // 🎚️ A preset sets the sliders (and the personality, if it's empty or still another preset's text).
  const applyPreset = (id: string) => {
    setPreset(id);
    const p = PRESETS.find(x => x.id === id);
    if (!p) return;
    setTraits({ ...p.traits });
    if (!personality.trim() || PRESETS.some(x => x.about === personality)) setPersonality(p.about);
  };
  const [shots, setShots] = useState(0);
  const [pending, setPending] = useState<{ files: File[]; headshot: boolean; fictional: boolean }>({ files: [], headshot: true, fictional: false }); // finished portraits (refreshes the reference picker)
  const [refIds, setRefIds] = useState<string[]>(initial?.reference_ids || []);
  // ♀♂ Which they are. The voice follows it, and it decides the woman-only bits of the card.
  const [gender, setGender] = useState<"female" | "male">(seed?.voice_kind === "male" ? "male" : "female");
  // 🗣️ His card says he, hers says she.
  const male = gender === "male";
  const G = male
    ? { They: "He", they: "he", them: "him", Their: "His", their: "his", theirs: "his" }
    : { They: "She", they: "she", them: "her", Their: "Her", their: "her", theirs: "hers" };
  const [voice, setVoice] = useState<VoiceOption>(seed?.voice ? { id: seed.voice, name: seed.voice_name || "Voice", kind: seed.voice_kind || "female", about: "", preview: "" } : { id: first.voiceId, name: first.name, kind: first.kind, about: first.about, preview: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const working = !!c?.portrait_job;
  const dirty = !c || gender !== (c.voice_kind === "male" ? "male" : "female") || name !== c.name || personality !== c.personality || backstory !== c.backstory || relation !== c.relation || appearance !== c.appearance || job !== (c.job || "") || wear !== (c.casual_wear || "") || hobbies !== (c.hobbies || "") || voice.id !== c.voice || JSON.stringify(traits) !== JSON.stringify(cleanTraits(c.traits && Object.keys(c.traits).length ? c.traits : DEFAULT_TRAITS)) || preset !== (c.preset || "") || zone !== (c.time_zone || "") || bday !== (c.birthday || "") || romantic !== !!c.romantic || (romantic ? arc : "") !== (c.romance_arc || "") || refIds.join() !== (c.reference_ids || []).join() || brain !== (c.brain || "")
    || attire !== (c.work_attire || "") || worksAt !== (c.works_at || "") || [...workDays].sort().join() !== [...(c.work_days || [])].sort().join() || workStart !== (c.work_start || "") || workEnd !== (c.work_end || "") || partTime !== !!c.part_time || school !== (c.school || "") || [...classDays].sort().join() !== [...(c.class_days || [])].sort().join() || classStart !== (c.class_start || "") || classEnd !== (c.class_end || "")
    || (romantic ? [gf ? "gf" : "", secret ? "secret" : ""].filter(Boolean).join("+") : "") !== (c.standing || "") || (romantic && polyOk) !== !!c.poly_ok || (romantic && sapphic) !== !!c.sapphic || (romantic && explicitOk) !== !!c.explicit_ok || bigFollowing !== !!c.big_following || liveIn !== !!c.live_in || neighbor !== !!c.neighbor || local !== !!c.local || livesIn.trim() !== (c.lives_in || "").trim() || attached !== (c.attached || "single") || partner !== (c.partner || "") || seesOthers !== !!c.sees_others || lesbian !== !!c.lesbian || lesbianWho !== (c.lesbian_personality || "") || speech.trim() !== (c.speech || "").trim() || speechOn !== (c.speech_on !== false);
  unsaved.current = c ? dirty : dirty && !!name.trim();

  // A portrait in progress: check back every few seconds until it's ready.
  useEffect(() => {
    if (!c?.portrait_job) return;
    const t = setInterval(async () => {
      try {
        const r = await api<{ status: string; character: Character }>("/api/characters", { action: "portrait.check", id: c.id });
        if (r.status !== "working") { setC(r.character); onSaved(r.character); setShots(n => n + 1); if (r.status === "failed") setMsg("The portrait didn't work out — try again or change the description."); }
      } catch { /* keep checking */ }
    }, 4000);
    return () => clearInterval(t);
  }, [c?.id, c?.portrait_job]); // eslint-disable-line react-hooks/exhaustive-deps

  // 📸 Not on Picagram yet: one button makes the account from their card and opens it.
  const [handle, setHandle] = useState<string | null>(initial?.pica_handle || null);
  const [socialBusy, setSocialBusy] = useState(false);
  const makeSocial = async () => {
    if (!c || socialBusy) return;
    setSocialBusy(true); setMsg("");
    try {
      const r = await api<{ account: { id: string; handle: string } }>("/api/pica", { action: "profile", id: c.id });
      setHandle(r.account.handle);
      onSocial?.(r.account.id);
    }
    catch (e) { setMsg(e instanceof Error ? e.message : `Couldn't make ${G.their} account.`); }
    finally { setSocialBusy(false); }
  };

  // 🗣️ Read back the messages they rewrote by hand and jot down the voice in them. Nothing is saved until Save.
  const learnSpeech = async () => {
    if (!c || learning) return;
    setLearning(true); setMsg("");
    try {
      const r = await api<{ speech: string }>("/api/characters", { action: "speech.learn", id: c.id });
      setSpeech(r.speech);
      setSpeechOn(true);
    }
    catch (e) { setMsg(e instanceof Error ? e.message : `Couldn't work out how ${G.they} talks.`); }
    finally { setLearning(false); }
  };

  const payload = () => ({ gender, name, personality, backstory, relation, appearance, job, casualWear: wear, hobbies, workAttire: attire,
    romantic, romanceArc: romantic ? arc : "", worksAt, workDays, workStart, workEnd, partTime, school, classDays, classStart, classEnd,
    liveIn, neighbor, local: local || neighbor, livesIn: livesIn.trim(), attached, partner, seesOthers, lesbian: romantic && lesbian, bigFollowing,
    gf: romantic && gf, secret: romantic && secret, polyOk: romantic && polyOk, sapphic: romantic && sapphic, explicitOk: romantic && explicitOk, timeZone: zone });

  const save = async () => {
    setBusy(true); setMsg("");
    try {
      const fields = { name, personality, backstory, relation, appearance, job, casualWear: wear, hobbies, voice: { id: voice.id, name: voice.name, kind: voice.kind, owner: voice.owner }, romantic, romanceArc: romantic ? arc : "", traits, preset, timeZone: zone, birthday: bday, brain,
        workAttire: attire, worksAt, workDays, workStart: workStart && workEnd ? workStart : "", workEnd: workStart && workEnd ? workEnd : "", partTime, school, classDays, classStart: classStart && classEnd ? classStart : "", classEnd: classStart && classEnd ? classEnd : "", polyOk: romantic && polyOk, sapphic: romantic && sapphic, explicitOk: romantic && explicitOk, bigFollowing, liveIn, neighbor, local: local || neighbor, livesIn: livesIn.trim(), attached, partner, seesOthers, lesbian: romantic && lesbian, lesbianPersonality: lesbianWho, gf: romantic && gf, secret: romantic && secret, speech: speech.trim(), speechOn };
      const r = await api<{ character: Character }>("/api/characters", { action: c ? "update" : "create", id: c?.id, ...fields, referenceIds: refIds });
      // 🖼️ Pictures picked while making a new character: upload them now (first one as headshot), as references.
      if (!c && pending.files.length && pending.fictional) {
        const ids: string[] = [];
        for (const [i, f] of pending.files.entries()) {
          try { ids.push((await uploadCharacterPicture(f, r.character.id, i === 0 && pending.headshot)).mediaId); }
          catch (e) { setMsg(e instanceof Error ? e.message : "A picture didn't upload."); }
        }
        if (ids.length) {
          const r2 = await api<{ character: Character }>("/api/characters", { action: "update", id: r.character.id, ...fields, voice: { id: r.character.voice, name: r.character.voice_name, kind: r.character.voice_kind }, referenceIds: ids.slice(0, 4) });
          r.character = r2.character; setRefIds(r2.character.reference_ids || []);
        }
        setPending({ files: [], headshot: true, fictional: false });
        setShots(n => n + 1);
      }
      setC(r.character); onSaved(r.character);
      // A library voice is saved as a copy in their ElevenLabs account: follow its new id.
      setVoice(v => ({ ...v, id: r.character.voice, owner: undefined }));
      return r.character;
    } catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't save."); return null; }
    finally { setBusy(false); }
  };
  // 📍 Marked local, but her story puts her somewhere else: say so (a warning, never a block).
  // 📍 Where she lives now is its own field: when it's filled in, that alone decides — a backstory
  // that says she grew up in Arizona and a job in Chicago no longer trip the warning.
  const clash = local ? localConflict(livesIn.trim() || `${backstory} ${relation} ${job} ${personality}`) : "";

  // 💾 Autosave: three seconds after you stop changing things, an existing character saves itself.
  // Every change restarts the clock — typing a sentence saves once, at the end, not halfway through.
  // (A new one still needs Create — it has to pass the safety check and be given a name first.)
  const [saved, setSaved] = useState(false);
  const saving = useRef(false);
  const edited = JSON.stringify([worksAt, gender, name, personality, backstory, relation, appearance, job, wear, hobbies, voice.id, traits, preset, zone, bday, romantic, arc, refIds, brain,
    attire, workDays, workStart, workEnd, partTime, school, classDays, classStart, classEnd, gf, secret, polyOk, sapphic, explicitOk, bigFollowing, liveIn, neighbor, local, livesIn, attached, partner, seesOthers, lesbian, lesbianWho]);
  // 🔁 …and it only ever saves the same thing once. A field whose saved form doesn't come back
  // looking identical (references in another order, a date, a tidied-up flag) leaves this screen
  // "changed" for good: it saved every three seconds for ever and the button sat on "Saving…".
  // So what went to the server last time is remembered, and nothing is sent again until it differs.
  const [sent, setSent] = useState("");
  useEffect(() => {
    if (!c || !dirty || busy || working || !name.trim() || edited === sent) return;
    const t = setTimeout(async () => {
      if (saving.current) return;
      saving.current = true;
      const snap = edited;
      const r = await save();
      saving.current = false;
      if (r) { setSent(snap); setSaved(true); setTimeout(() => setSaved(false), 2000); }
    }, 3000);
    return () => clearTimeout(t);
  }, [edited, dirty, busy, working, sent, c?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // 🛡️ Checked when you ask, never on save: a second opinion on the card, nothing more.
  const [scanning, setScanning] = useState("");
  const [scanned, setScanned] = useState<{ findings: { what: "location" | "job" | "boxes"; note: string }[] } | { error: string } | null>(null);
  const scan = async () => {
    setScanning("…"); setScanned(null);
    try { setScanned(await api<{ findings: { what: "location" | "job" | "boxes"; note: string }[] }>("/api/characters", { action: "screen", ...payload() })); }
    catch (e) { setScanned({ error: e instanceof Error ? e.message : "Couldn't check it." }); }
    setScanning("");
  };

  const portrait = async () => {
    const saved = dirty ? await save() : c;
    if (!saved) return;
    setBusy(true); setMsg("");
    try { await api("/api/characters", { action: "portrait.start", id: saved.id }); const next = { ...saved, portrait_job: "working" }; setC(next); onSaved(next); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't start the portrait."); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!c || !(await confirmAsk(`Delete ${c.name}? Are you sure? Everyone's chats and memories with them, and their portrait, are deleted too.`))) return;
    setBusy(true);
    try { await api("/api/characters", { action: "delete", id: c.id }); onDeleted(c.id); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't delete."); setBusy(false); }
  };

  return (
    <div role="dialog" aria-modal="true" data-testid="character-editor" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 2500 }}>
      <div className="card" style={{ width: "100%", maxWidth: 560, maxHeight: "92dvh", overflowY: "auto", borderBottomLeftRadius: 0, borderBottomRightRadius: 0, display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="row" style={{ justifyContent: "space-between", gap: 8, position: "sticky", top: -16, zIndex: 5, background: "var(--surface)", margin: "-16px 0 0", padding: "16px 0 8px" }}>
          <div style={{ fontWeight: 800, fontSize: 18 }}>{c ? `Edit ${c.name}` : "New character"}</div>
          <button className="ghost" onClick={scan} disabled={!!scanning || !name.trim()} data-testid="character-scan" title={`Check where ${G.they} lives, ${G.their} job and the ticks against ${G.their} description — it never blocks saving`} style={{ padding: "4px 10px", fontSize: 12 }}>{scanning || "🛡️ Check"}</button>
          <button className="ghost" onClick={tryClose} aria-label="Close" data-testid="character-close" style={{ padding: "4px 10px" }}>✕</button>
        </div>
        {c && !handle && (
          <button type="button" data-testid="character-social" onClick={makeSocial} disabled={socialBusy}
            title={`${G.They} has no Picagram account — make one from ${G.their} card`}
            style={{ width: "100%", borderRadius: 10, padding: "9px 12px", fontSize: 13, fontWeight: 700, cursor: socialBusy ? "default" : "pointer",
              color: "var(--text)", background: "rgba(96,165,250,.16)", border: "1px solid rgba(96,165,250,.5)" }}>
            {socialBusy ? "Making it…" : "📸 Create social"}
          </button>
        )}
        {scanned && (() => {
          const bad = "error" in scanned ? [{ what: "boxes" as const, note: scanned.error }] : scanned.findings;
          const clear = !bad.length;
          return (
            <div data-testid="character-scan-result" style={{ padding: "8px 10px", borderRadius: 10, fontSize: 13,
              background: clear ? "rgba(74,222,128,.14)" : "rgba(245,158,11,.15)", border: `1px solid ${clear ? "rgba(74,222,128,.45)" : "rgba(245,158,11,.45)"}` }}>
              {clear ? `✓ Where ${G.they} lives, ${G.their} job and the ticks all line up.` : (
                <>
                  <div style={{ fontWeight: 700, marginBottom: 4 }}>A few things don&apos;t line up — save it anyway if you disagree:</div>
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {bad.map((f, i) => <li key={i} style={{ marginBottom: 2 }}><b>{checkLabel(f.what, male)}</b> — {f.note}</li>)}
                  </ul>
                </>
              )}
            </div>
          );
        })()}
        <div className="row" style={{ gap: 14, alignItems: "center" }}>
          {working ? <div style={{ width: 84, height: 84, borderRadius: "50%", border: "2px dashed var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, textAlign: "center" }} className="muted">Painting…<br />up to a minute</div>
            : <CharacterFace c={{ name: name || "?", portrait_url: c?.portrait_url || null }} size={84} />}
          <div style={{ flex: 1, fontSize: 13 }} className="muted">
            {portraits ? "Describe what they look like, then generate a portrait." : "Portraits aren't set up yet — you can still create and chat."}
          </div>
        </div>
        <label style={{ fontSize: 13, fontWeight: 700 }}>Name
          <input value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="e.g. Captain Mira" aria-label="Character name" style={{ marginTop: 4 }} />
        </label>
        <div data-testid="gender" className="row" style={{ gap: 8 }}>
          {([["female", "♀ Woman"], ["male", "♂ Man"]] as const).map(([id, label]) => (
            <button key={id} type="button" data-testid={`gender-${id}`} aria-pressed={gender === id} onClick={() => switchGender(id)}
              style={{ flex: 1, borderRadius: 999, padding: "8px 12px", fontSize: 13, fontWeight: 700, cursor: "pointer", color: "var(--text)",
                border: `1px solid ${gender === id ? "var(--accent)" : "var(--border)"}`, background: gender === id ? "rgba(124,140,255,0.15)" : "var(--surface2)" }}>{label}</button>
          ))}
        </div>
        {gender === "female" && (
          <div data-testid="standing" className="row" style={{ gap: 14, flexWrap: "wrap", padding: "8px 12px", borderRadius: 12, border: "1px solid var(--border)", background: "var(--surface2)" }}>
            <label className="row" style={{ gap: 6, fontSize: 13, fontWeight: 700, cursor: "pointer" }} title="Officially together — everyone knows">
              <input type="checkbox" checked={gf} data-testid="is-gf" onChange={e => setGf(e.target.checked)} style={{ width: 20, height: 20 }} />💞 gf
            </label>
            <label className="row" style={{ gap: 6, fontSize: 13, fontWeight: 700, cursor: "pointer" }} title="Together, but kept private in front of others">
              <input type="checkbox" checked={secret} data-testid="is-secret" onChange={e => setSecret(e.target.checked)} style={{ width: 20, height: 20 }} />🤫 secret
            </label>
            <span className="muted" style={{ fontSize: 11, flexBasis: "100%" }}>
              {!romantic ? "Turn on 💕 Romantic below for these to mean anything."
                : gf && secret ? "Your girlfriend, and nobody knows: official between you two, discreet in front of everyone else."
                : gf ? "Official: she talks about you as her boyfriend, and everyone you both know knows."
                : secret ? "Seeing each other, quietly — nothing official, and discreet in front of others."
                : "Neither ticked: nobody knows anything either way, as before."}
              {(gf || secret) && romantic ? " How she feels about it is hers — some love it, some want more, some hate being hidden." : ""}
            </span>
          </div>
        )}
        {(
          <div data-testid="hers" style={{ padding: "8px 12px", borderRadius: 12, border: "1px solid var(--border)", background: "var(--surface2)", display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
              <label style={{ fontSize: 13, fontWeight: 700 }}>{G.Their} own love life
                <select value={attached} onChange={e => setAttached(e.target.value as typeof attached)} data-testid="attached" aria-label={`${G.Their} own love life`} style={{ marginTop: 4, display: "block" }}>
                  <option value="single">Single</option>
                  <option value="dating">Seeing someone</option>
                  <option value="married">💍 Married</option>
                </select>
              </label>
              {attached !== "single" && (
                <label style={{ fontSize: 13, fontWeight: 700, flex: 1, minWidth: 140 }}>His or her name <span className="muted" style={{ fontWeight: 500 }}>· optional</span>
                  <input value={partner} onChange={e => setPartner(e.target.value)} maxLength={120} data-testid="partner" aria-label="Partner" placeholder="e.g. Marcus" style={{ marginTop: 4 }} />
                </label>
              )}
            </div>
            <label className="row" style={{ gap: 6, fontSize: 13, fontWeight: 700, cursor: "pointer" }} title={`${G.They} might start something of ${G.their} own — short-term only`}>
              <input type="checkbox" checked={seesOthers} data-testid="sees-others" onChange={e => setSeesOthers(e.target.checked)} style={{ width: 20, height: 20 }} />💘 {G.They} may see other people
            </label>
            {romantic && !male && (
              <label className="row" style={{ gap: 6, fontSize: 13, fontWeight: 700, cursor: "pointer" }} title="Into women — she flirts with other women more than with you until you win her round">
                <input type="checkbox" checked={lesbian} data-testid="is-lesbian" onChange={e => setLesbian(e.target.checked)} style={{ width: 20, height: 20 }} />⚢ Into women
              </label>
            )}
            {romantic && lesbian && !male && (
              <label style={{ fontSize: 13, fontWeight: 700 }}>⚢ Her personality while that&apos;s true <span className="muted" style={{ fontWeight: 500 }}>· used instead of the one below, only while the tick is on</span>
                <textarea value={lesbianWho} onChange={e => setLesbianWho(e.target.value)} maxLength={2000} rows={4} aria-label="Personality while into women" data-testid="lesbian-personality"
                  placeholder="Usually the same as her normal personality, with a clause or two different: friendly and funny with you and other men but plainly not interested that way, and she's the one doing the looking with women."
                  style={{ marginTop: 4, resize: "vertical" }} />
                <span className="muted" style={{ fontWeight: 500, fontSize: 11, display: "block", marginTop: 2 }}>
                  {lesbianWho.trim() ? "Win her round and the tick comes off — she goes back to the personality below, unchanged." : "Empty, and her usual personality is used as it is."}
                  {!lesbianWho.trim() && personality.trim() ? <> <button type="button" className="ghost" onClick={() => setLesbianWho(personality)} data-testid="copy-personality" style={{ padding: "2px 8px", fontSize: 11 }}>Copy her usual one to start from</button></> : null}
                </span>
              </label>
            )}
            <span className="muted" style={{ fontSize: 11 }}>
              {male
                ? attached === "married" ? `Married. ${G.They} can send you pictures of ${G.their} wife, and ${G.they} keeps the same face every time. Put ${G.their} name in above.`
                  : attached === "dating" ? `Seeing someone. ${G.They} can send you pictures of ${G.them}, and ${G.they} keeps the same face every time. Put ${G.their} name in above.`
                  : seesOthers ? "Single for now — he may meet someone; put her name in once he does." :
                  "Single, and staying that way — nothing with anyone else."
                : attached === "married" ? "Married: a 💍 on her chip and her Picagram bio. Anything with you stays quiet, and she's slower to fall — it means more when she does. Marriages end now and then." :
               attached === "dating" ? "Seeing someone: short-term, a few weeks or months. She keeps on with you, more quietly, and the odd night she's not free." :
               seesOthers ? "Single for now — she may meet someone, always short-term, and she'll still be yours while it lasts." :
               "Single, and staying that way — nothing with anyone else."}
              {romantic && lesbian && !male ? " ⚢ She flirts with women far more than with you to start with; win her round over time and the tick comes off by itself." : ""}
              {!romantic && lesbian && !male ? " (Turn on 💕 Romantic below for ⚢ to mean anything.)" : ""}
            </span>
          </div>
        )}
        <div data-testid="live-in" style={{ padding: "8px 12px", borderRadius: 12, border: "1px solid var(--border)", background: "var(--surface2)" }}>
          <label style={{ display: "block", marginBottom: 10 }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>📍 Currently lives in</span>
            <input value={livesIn} onChange={e => setLivesIn(e.target.value)} data-testid="lives-in" maxLength={120}
              aria-label="Currently lives in" placeholder="Munster, IN" style={{ width: "100%", marginTop: 4 }} />
            <span className="muted" style={{ fontSize: 11, display: "block", marginTop: 3 }}>Where {G.they} is NOW — not where {G.they} grew up or where {G.they} works. Everything else reads this.</span>
          </label>
          <div className="row" style={{ gap: 16, flexWrap: "wrap" }}>
            <label className="row" style={{ gap: 6, fontSize: 13, fontWeight: 700, cursor: "pointer" }} title={`${G.They} lives with you — when ${G.they}'s home you're in the same house`}>
              <input type="checkbox" checked={liveIn} data-testid="is-live-in" onChange={e => setLiveIn(e.target.checked)} style={{ width: 20, height: 20 }} />🏠 Lives with me
            </label>
            <label className="row" style={{ gap: 6, fontSize: 13, fontWeight: 700, cursor: "pointer" }} title={`${G.They} lives within about an hour — close enough to see on a weeknight`}>
              <input type="checkbox" checked={local} data-testid="is-local" onChange={e => setLocal(e.target.checked)} style={{ width: 20, height: 20 }} />📍 Local
            </label>
            <label className="row" style={{ gap: 6, fontSize: 13, fontWeight: 700, cursor: "pointer" }} title={`${G.They} lives a few doors down — ${G.they} can stop by when you're home`}>
              <input type="checkbox" checked={neighbor} data-testid="is-neighbor" onChange={e => { setNeighbor(e.target.checked); if (e.target.checked) setLocal(true); }} style={{ width: 20, height: 20 }} />🏘️ Neighbour
            </label>
          </div>
          {local && clash && (
            <div data-testid="local-clash" style={{ marginTop: 6, padding: "6px 10px", borderRadius: 10, background: "rgba(245,158,11,.15)", border: "1px solid rgba(245,158,11,.45)", fontSize: 12, fontWeight: 500 }}>
              ⚠️ {livesIn.trim() ? `${G.They} lives in` : `${G.Their} card says`} <b>{clash}</b> — that isn&apos;t within an hour. Change where {G.they} lives, or untick Local.
            </div>
          )}
          <span className="muted" style={{ fontSize: 11, display: "block", marginTop: 4 }}>
            {liveIn
              ? `When ${G.they}'s home you're in the same house: ${G.they} talks to you face to face instead of texting, 👁️ ICU works, and ${G.their} chip goes faint green. A 🏠 Home / Out toggle sits above the message box. Say how you two came to live together in ${G.their} description or backstory.`
              : neighbor
                ? `${G.They} lives a few doors down and knows it: ${G.they} sees your car come and go. While you're marked 🏠 home ${G.they} might knock, or spot your car and ask you over — only if you two are close, and only now and then. Leaving it costs you nothing with ${G.them}.`
                : `Tick this if ${G.they} lives at your place.`}
          </span>
        </div>
        <label style={{ fontSize: 13, fontWeight: 700 }}>Personality preset <span className="muted" style={{ fontWeight: 500 }}>· optional starting point</span>
          <select value={preset} onChange={e => applyPreset(e.target.value)} aria-label="Personality preset" style={{ marginTop: 4, display: "block", width: "100%" }}>
            <option value="">— Custom —</option>
            {PRESETS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          {preset && <span className="muted" style={{ fontWeight: 500, display: "block", marginTop: 4 }}>{PRESETS.find(p => p.id === preset)?.about}</span>}
        </label>
        <label style={{ fontSize: 13, fontWeight: 700 }}>Personality
          <textarea value={personality} onChange={e => setPersonality(e.target.value)} maxLength={2000} rows={3} placeholder="How do they talk and act? e.g. gruff but kind, loves bad puns, never gives up" aria-label="Personality" style={{ marginTop: 4, resize: "vertical" }} />
        </label>
        <label style={{ fontSize: 13, fontWeight: 700 }}>Backstory
          <textarea value={backstory} onChange={e => setBackstory(e.target.value)} maxLength={3000} rows={4} placeholder="Where they come from, what they've been through, what they care about. Type @Name to have them know another character (e.g. 'Her best friend since college is @Mia')." aria-label="Backstory" style={{ marginTop: 4, resize: "vertical" }} />
        </label>
        <label style={{ fontSize: 13, fontWeight: 700 }}>Relation to the user
          <textarea value={relation} onChange={e => setRelation(e.target.value)} maxLength={600} rows={2} placeholder="Who they are to the person chatting, e.g. an old friend from the navy, a mentor, a big sister" aria-label="Relation to the user" style={{ marginTop: 4, resize: "vertical" }} />
        </label>
        <div data-testid="character-life" style={{ display: "flex", flexDirection: "column", gap: 10, padding: 12, borderRadius: 12, border: "1px solid var(--border)", background: "var(--surface2)" }}>
          <div style={{ fontWeight: 800, fontSize: 14 }}>💼 Their everyday life</div>
          <label style={{ fontSize: 13, fontWeight: 700 }}>Job
            <input value={job} onChange={e => setJob(e.target.value)} maxLength={300} placeholder="e.g. Yoga instructor at a small studio downtown, teaches mornings" aria-label="Job" style={{ marginTop: 4 }} />
          </label>
          <WorkWeek male={male} attire={attire} setAttire={setAttire} days={workDays} setDays={setWorkDays} start={workStart} setStart={setWorkStart} end={workEnd} setEnd={setWorkEnd} part={partTime} setPart={setPartTime} worksAt={worksAt} setWorksAt={setWorksAt} />
          <ClassWeek male={male} school={school} setSchool={setSchool} days={classDays} setDays={setClassDays} start={classStart} setStart={setClassStart} end={classEnd} setEnd={setClassEnd} />
          {c && <ActivitiesSection characterId={c.id} />}
          <label style={{ fontSize: 13, fontWeight: 700 }}>Preferred casual wear
            <textarea value={wear} onChange={e => setWear(e.target.value)} maxLength={400} rows={2} placeholder="e.g. Oversized hoodies, high-waisted jeans, white sneakers, gold hoops" aria-label="Preferred casual wear" style={{ marginTop: 4, resize: "vertical" }} />
          </label>
          <label style={{ fontSize: 13, fontWeight: 700 }}>Favorite hobbies
            <textarea value={hobbies} onChange={e => setHobbies(e.target.value)} maxLength={600} rows={2} placeholder="e.g. Hiking on weekends, baking sourdough, thrift shopping, horror movies" aria-label="Favorite hobbies" style={{ marginTop: 4, resize: "vertical" }} />
          </label>
          <span className="muted" style={{ fontSize: 12 }}>They&apos;ll talk about their work and hobbies, and usually wear their casual style in everyday photos.</span>
        </div>
        <BrainPick value={brain} onChange={setBrain} available={brains} models={brainModels} male={male} />
        {c && <FriendsCard id={c.id} male={male} />}
        <TraitSliders value={traits} romantic={romantic} onChange={(k, v) => { setTraits(t => ({ ...t, [k]: v })); }} />
        <label style={{ fontSize: 13, fontWeight: 700 }}>Where they live (time zone)
          <select value={zone} onChange={e => setZone(e.target.value)} aria-label="Character time zone" style={{ marginTop: 4, display: "block", width: "100%" }}>
            {CHARACTER_ZONES.map(([id, label]) => <option key={id || "same"} value={id}>{label}</option>)}
          </select>
          <span className="muted" style={{ fontWeight: 500, display: "block", marginTop: 4 }}>They always know your local time too — and notice when it&apos;s late for one of you.</span>
        </label>
        <div style={{ fontSize: 13, fontWeight: 700 }}>🎂 Their birthday <span className="muted" style={{ fontWeight: 500 }}>· optional</span>
          <div className="row" style={{ gap: 8, marginTop: 4 }}>
            <select value={bday.slice(0, 2)} aria-label="Birthday month" onChange={e => setBday(e.target.value ? `${e.target.value}-${bday.slice(3) || "01"}` : "")} style={{ flex: 2 }}>
              <option value="">— Month —</option>
              {["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].map((mo, i) => <option key={mo} value={String(i + 1).padStart(2, "0")}>{mo}</option>)}
            </select>
            <select value={bday.slice(3)} aria-label="Birthday day" disabled={!bday} onChange={e => setBday(`${bday.slice(0, 2)}-${e.target.value}`)} style={{ flex: 1 }}>
              {Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, "0")).map(d => <option key={d} value={d}>{Number(d)}</option>)}
            </select>
          </div>
        </div>
        <VoicePicker value={voice} onChange={setVoice} only={gender} />
        <label className="row" style={{ gap: 10, fontSize: 13, fontWeight: 700, alignItems: "flex-start" }}>
          <input type="checkbox" checked={romantic} onChange={e => setRomantic(e.target.checked)} aria-label="Romantic" style={{ width: 20, height: 20, marginTop: 1, flexShrink: 0 }} />
          <span>💕 Romantic (unrated) <span className="muted" style={{ fontWeight: 500, display: "block" }}>{gender === "male"
            ? "He can have a love life of his own: flirting, dating and falling for the women in your world. It never points at you — with you he stays a friend."
            : "Romance becomes possible with adults who confirmed they\u2019re 18+  — but their personality still leads. Others get a friendly, platonic version."}</span></span>
        </label>
        {romantic && (
          <label style={{ fontSize: 13, fontWeight: 700 }}>💕 Romance arc
            <textarea value={arc} onChange={e => setArc(e.target.value)} maxLength={1500} rows={3} aria-label="Romance arc"
              placeholder="How their feelings start and can grow, e.g. Not interested in them at first and a bit cold — but if they're patient and kind, she slowly starts to care and could fall for them."
              style={{ marginTop: 4, resize: "vertical" }} />
            <span className="muted" style={{ fontWeight: 500, display: "block", marginTop: 4 }}>Each person&apos;s relationship develops on its own from here, a little after every chat and call. Edit this any time to add new turns.</span>
          </label>
        )}
        {/* 🗣️ How she talks: habits of her voice only. Her personality and description still lead. */}
        <div data-testid="speech" style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
          <div className="row" style={{ justifyContent: "space-between", gap: 8, alignItems: "center" }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>\uD83D\uDDE3\uFE0F How {G.they} talks</div>
            <label className="row" style={{ gap: 6, fontSize: 12, fontWeight: 700, alignItems: "center" }}>
              <input type="checkbox" checked={speechOn} onChange={e => setSpeechOn(e.target.checked)} data-testid="speech-on"
                aria-label={`Use how ${G.they} talks`} style={{ width: 18, height: 18 }} />
              <span className="muted" style={{ fontWeight: 600 }}>{speechOn ? "On" : "Off"}</span>
            </label>
          </div>
          <textarea value={speech} onChange={e => setSpeech(e.target.value)} maxLength={1200} rows={4} data-testid="speech-text"
            aria-label={`How ${G.they} talks`} disabled={!speechOn}
            placeholder={`Habits of ${G.their} voice \u2014 short lines, e.g.\nTexts in lowercase, barely any full stops.\nUsually two short messages instead of one long one.\nSays \u201Cugh\u201D and \u201Chonestly\u201D a lot. Never uses emoji.`}
            style={{ marginTop: 6, resize: "vertical", opacity: speechOn ? 1 : 0.5 }} />
          <div className="row" style={{ gap: 8, marginTop: 6, alignItems: "center" }}>
            <button type="button" className="ghost" onClick={learnSpeech} disabled={!c || learning} data-testid="speech-learn"
              title={c ? `Read back the messages of ${G.theirs} you rewrote yourself, and jot down how ${G.they} talks` : "Save them first, then rewrite a few messages"}
              style={{ padding: "5px 12px", fontSize: 12 }}>{learning ? "Reading\u2026" : "\u2728 Learn from my edits"}</button>
            {speech.trim() && <button type="button" className="ghost" onClick={() => setSpeech("")} style={{ padding: "5px 12px", fontSize: 12 }}>Clear</button>}
          </div>
          <span className="muted" style={{ fontWeight: 500, display: "block", marginTop: 6, fontSize: 12 }}>
            Rewrite a few of {G.their} messages (double-tap a bubble), then <b>Learn from my edits</b> reads them back and writes down the voice in them. Only how {G.they} says things \u2014 never what {G.they} says or who {G.they} is. {G.Their} personality and description always win where they disagree, and the switch turns this off without losing what&apos;s written.
          </span>
        </div>
        {gender === "female" && <label className="row" style={{ gap: 10, fontSize: 13, fontWeight: 700, alignItems: "flex-start" }}>
          <input type="checkbox" checked={bigFollowing} onChange={e => setBigFollowing(e.target.checked)} data-testid="big-following" style={{ width: 20, height: 20, marginTop: 1, flexShrink: 0 }} />
          <span>📸 Big Picagram following <span className="muted" style={{ fontWeight: 500, display: "block" }}>Her posts get 200–1,500 likes (otherwise 20–300).</span></span>
        </label>}
        {romantic && (
          <div style={{ display: "grid", gap: 8 }}>
            <label className="row" style={{ gap: 10, fontSize: 13, fontWeight: 700, alignItems: "flex-start" }}>
              <input type="checkbox" checked={polyOk} onChange={e => setPolyOk(e.target.checked)} data-testid="poly-ok" style={{ width: 20, height: 20, marginTop: 1, flexShrink: 0 }} />
              <span>{male ? "💞 Open to sharing" : "💞 Polyamory possible"} <span className="muted" style={{ fontWeight: 500, display: "block" }}>{male
                ? "A woman he's seeing or interested in can be close with you too — he's fine sharing her rather than competing for her. Unchecked: she's his, and he doesn't share."
                : "Open to sharing you with others over time — possible, never guaranteed. More likely if you keep gently nudging that way. Unchecked: she isn\u2019t into sharing you."}</span></span>
            </label>
            {gender === "female" && <label className="row" style={{ gap: 10, fontSize: 13, fontWeight: 700, alignItems: "flex-start" }}>
              <input type="checkbox" checked={sapphic} onChange={e => setSapphic(e.target.checked)} data-testid="sapphic" style={{ width: 20, height: 20, marginTop: 1, flexShrink: 0 }} />
              <span>🌈 Kinda lesbian leaning <span className="muted" style={{ fontWeight: 500, display: "block" }}>Men always stay her main attraction and she never goes fully lesbian — but with another romantic character who has this checked too, something could slowly develop, and it can become explicit if the conversation goes there.</span></span>
            </label>}
            <label className="row" style={{ gap: 10, fontSize: 13, fontWeight: 700, alignItems: "flex-start" }}>
              <input type="checkbox" checked={explicitOk} onChange={e => setExplicitOk(e.target.checked)} data-testid="explicit-ok" style={{ width: 20, height: 20, marginTop: 1, flexShrink: 0 }} />
              <span>🔞 Can send explicit <span className="muted" style={{ fontWeight: 500, display: "block" }}>She can send nudes or explicit pics on her own. Off = suggestive only.</span></span>
            </label>
          </div>
        )}
        {c && <ReferencePicker characterId={c.id} value={refIds} onChange={setRefIds} refresh={shots} male={male}
          onPortrait={ch => { setC(ch); onSaved(ch); }} />}
        {!c && <PendingPictures value={pending} onChange={setPending} male={male} />}
        <label style={{ fontSize: 13, fontWeight: 700 }}>Appearance (for the portrait)
          <textarea value={appearance} onChange={e => setAppearance(e.target.value)} maxLength={600} rows={2} placeholder="e.g. weathered sea captain, silver braid, navy coat, warm smile" aria-label="Appearance" style={{ marginTop: 4, resize: "vertical" }} />
        </label>
        <div className="muted" style={{ fontSize: 12 }}>Everyone can chat with and call this character. Each person gets their own chats and memories with them. Characters are fictional: no real people, and every one of them is an adult. Romantic characters, for someone who has confirmed they&apos;re 18+, can be explicit. A quick safety check runs when you save.</div>
        {msg && <div style={{ color: "var(--bad)", fontSize: 13 }}>⚠️ {msg}</div>}
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button className="btn" disabled={busy || !name.trim() || (!dirty && !!c)} onClick={save} data-testid="character-save">{busy ? "…" : c ? "Save" : "Create"}</button>
          {c && <span data-testid="autosave" className="muted" style={{ fontSize: 12, alignSelf: "center" }}>{busy ? "Saving…" : saved ? "✓ Saved" : dirty && edited !== sent ? "Saves on its own…" : ""}</span>}
          {portraits && <button className="ghost" disabled={busy || working || !name.trim() || !appearance.trim()} onClick={portrait} data-testid="character-portrait">{c?.portrait_url ? "🎨 New portrait" : "🎨 Generate portrait"}</button>}
          {c && onDuplicated && <button className="ghost" disabled={busy || dirty} onClick={() => { setCopyName(`${c.name} 2`); setCopying(true); }} data-testid="duplicate-open" title={dirty ? "Save first" : "Make a copy under a new name"}>📄 Duplicate</button>}
          {c && <button className="ghost" disabled={busy} onClick={remove} style={{ marginLeft: "auto", color: "var(--bad)" }}>Delete</button>}
        </div>
        {copying && c && (
          <div className="card" data-testid="duplicate-sheet" style={{ display: "grid", gap: 8, padding: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>📄 Copy {c.name} — everything except {G.their} pictures</div>
            <input value={copyName} onChange={e => { setCopyName(e.target.value); setCopyErr(""); }} onKeyDown={e => { if (e.key === "Enter" && copyName.trim()) duplicate(); }} maxLength={60} autoFocus aria-label="Name for the copy" placeholder="New name" data-testid="duplicate-name" />
            {copyErr && <div style={{ color: "var(--bad)", fontSize: 13 }}>⚠️ {copyErr}</div>}
            <div className="row">
              <button className="btn" disabled={!copyName.trim()} onClick={duplicate} data-testid="duplicate-go">Make copy</button>
              <button className="ghost" onClick={() => { setCopying(false); setCopyErr(""); }}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** 🔊 Pick a call voice: their ElevenLabs voices plus a search of ElevenLabs' shared library, with ▶ samples. */
function VoicePicker({ value, onChange, only }: { value: VoiceOption; onChange: (v: VoiceOption) => void; only?: "female" | "male" }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [list, setList] = useState<VoiceOption[] | null>(null);
  const [provider, setProvider] = useState<"elevenlabs" | "fish">(value.id.startsWith("fish:") ? "fish" : "elevenlabs");
  const [err, setErr] = useState("");
  const [playing, setPlaying] = useState("");
  const audio = useRef<HTMLAudioElement | null>(null);
  const search = async (text: string) => {
    setErr("");
    try { const all = (await api<{ voices: VoiceOption[] }>("/api/voices", { provider, q: text })).voices; setList(only ? all.filter(v => v.kind === only) : all); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't load voices."); setList([]); }
  };
  useEffect(() => { if (open) { setList(null); search(q); } }, [open, provider]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { audio.current?.pause(); }, []);
  const playCurrent = async () => {
    if (playing === value.id) { audio.current?.pause(); setPlaying(""); return; }
    let url = value.preview || list?.find(x => x.id === value.id)?.preview || "";
    if (!url && !value.id.startsWith("fish:")) { try { url = (await api<{ preview: string }>("/api/voices", { provider: "preview", id: value.id })).preview; } catch { /* no demo */ } }
    if (!url) { setErr("This voice has no demo clip."); return; }
    setErr(""); play({ ...value, preview: url });
  };
  const play = (v: VoiceOption) => {
    audio.current?.pause();
    if (playing === v.id) { setPlaying(""); return; }
    const a = new Audio(v.preview); audio.current = a; setPlaying(v.id);
    a.onended = () => setPlaying(""); a.play().catch(() => setPlaying(""));
  };
  return (
    <div style={{ fontSize: 13, fontWeight: 700 }}>
      Voice on calls
      <div className="row" style={{ marginTop: 4, gap: 8 }}>
        <div data-testid="voice-current" style={{ flex: 1, fontWeight: 600, padding: "10px 12px", borderRadius: 12, background: "var(--surface2)", border: "1px solid var(--border)" }}>
          {value.name} <span className="muted" style={{ fontWeight: 500 }}>· {value.kind}</span>
        </div>
        <button type="button" className="ghost" onClick={playCurrent} aria-label={`Play ${value.name}`} style={{ padding: "4px 10px" }} data-testid="voice-current-play">{playing === value.id ? "⏸" : "▶"}</button>
        <button type="button" className="ghost" onClick={() => setOpen(o => !o)} data-testid="voice-change">{open ? "Done" : "Change"}</button>
      </div>
      {open && (
        <div style={{ marginTop: 8, border: "1px solid var(--border)", borderRadius: 12, padding: 8 }}>
          <div role="tablist" className="row" style={{ gap: 6, marginBottom: 8 }}>
            {([["elevenlabs", "ElevenLabs"], ...(only === "male" ? [] : [["fish", "🐟 Fish Audio (female)"] as const])] as const).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={provider === id} onClick={() => setProvider(id)} data-testid={`voices-${id}`}
                style={{ borderRadius: 999, padding: "6px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer", border: `1px solid ${provider === id ? "var(--accent)" : "var(--border)"}`, background: provider === id ? "rgba(124,140,255,0.15)" : "transparent", color: "var(--text)" }}>{label}</button>
            ))}
          </div>
          <form onSubmit={e => { e.preventDefault(); search(q); }} className="row" style={{ gap: 8 }}>
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search voices: deep, British, old, cheerful…" aria-label="Search voices" />
            <button className="ghost" type="submit">Search</button>
          </form>
          {err && <div style={{ color: "var(--bad)", fontWeight: 500, marginTop: 6 }}>⚠️ {err}</div>}
          <div data-testid="voice-list" style={{ maxHeight: 260, overflowY: "auto", marginTop: 8, display: "flex", flexDirection: "column", gap: 4 }}>
            {!list ? <div className="muted" style={{ fontWeight: 500 }}>Loading voices…</div>
              : !list.length ? <div className="muted" style={{ fontWeight: 500 }}>No voices found.</div>
              : list.map(v => {
                const on = v.id === value.id;
                return (
                  <div key={v.id} className="row" style={{ gap: 8, padding: "6px 8px", borderRadius: 10, background: on ? "rgba(124,140,255,0.15)" : "transparent" }}>
                    {v.preview ? <button type="button" className="ghost" onClick={() => play(v)} aria-label={`Play ${v.name}`} style={{ padding: "4px 10px" }}>{playing === v.id ? "⏸" : "▶"}</button> : <span style={{ width: 38 }} />}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div>{v.name} <span className="muted" style={{ fontWeight: 500 }}>· {v.kind}{v.owner ? " · library" : v.id.startsWith("fish:") ? " · Fish Audio" : ""}</span></div>
                      {v.about && <div className="muted" style={{ fontWeight: 500, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{v.about}</div>}
                    </div>
                    <button type="button" className={on ? "btn" : "ghost"} onClick={() => onChange(v)} disabled={on} style={{ padding: "4px 12px" }}>{on ? "✓" : "Use"}</button>
                  </div>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
}

/** 🖼️ Pick 2–4 pictures of this character (portraits or photos it sent you) that keep it looking the same in new photos and videos. */
function ReferencePicker({ characterId, value, onChange, refresh, onPortrait, male = false }: { characterId: string; value: string[]; onChange: (ids: string[]) => void; refresh: number; onPortrait: (c: Character) => void; male?: boolean }) {
  const their = male ? "his" : "her", them = male ? "him" : "her";
  const [items, setItems] = useState<{ id: string; thumb: string | null; url: string }[] | null>(null);
  const [reload, setReload] = useState(0);
  const [fictional, setFictional] = useState(false);
  const [asHeadshot, setAsHeadshot] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  // 🖼️ The pictures already picked as hers come with the list, wherever they live, so every one
  // that's counted is also on screen.
  const picked = useRef(value);
  useEffect(() => {
    api<{ items: { id: string; thumb: string | null; url: string }[] }>("/api/characters", { action: "gallery", id: characterId, ids: picked.current })
      .then(r => setItems(r.items)).catch(() => setItems([]));
  }, [characterId, refresh, reload]);
  const upload = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setErr("");
    try {
      const r = await uploadCharacterPicture(f, characterId, asHeadshot);
      setReload(n => n + 1);
      if (value.length < 4) onChange([...value, r.mediaId]);
      if (asHeadshot) { const g = await api<{ character: Character }>("/api/characters", { action: "portrait.set", id: characterId, mediaId: r.mediaId }); onPortrait(g.character); }
    } catch (e) { setErr(e instanceof Error ? e.message : "Upload didn't go through."); }
    finally { setBusy(false); if (input.current) input.current.value = ""; }
  };
  const makeHeadshot = async (mediaId: string) => {
    setBusy(true); setErr("");
    try { const g = await api<{ character: Character }>("/api/characters", { action: "portrait.set", id: characterId, mediaId }); onPortrait(g.character); setSelected(null); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't set it."); }
    finally { setBusy(false); }
  };
  const uploader = (
    <div data-testid="char-upload" style={{ marginTop: 8, padding: 10, borderRadius: 12, border: "1px dashed var(--border)", display: "flex", flexDirection: "column", gap: 6, fontWeight: 500 }}>
      <label className="row" style={{ gap: 8, alignItems: "flex-start" }}>
        <input type="checkbox" checked={fictional} onChange={e => setFictional(e.target.checked)} aria-label="AI-made or fictional" style={{ width: 18, height: 18, marginTop: 1, flexShrink: 0 }} />
        <span>This picture is AI-made or fictional (e.g. from Atlas Cloud) — not a photo of a real person.</span>
      </label>
      <label className="row" style={{ gap: 8 }}>
        <input type="checkbox" checked={asHeadshot} onChange={e => setAsHeadshot(e.target.checked)} aria-label="Use as headshot" style={{ width: 18, height: 18, flexShrink: 0 }} />
        <span>Also make it {their} main headshot</span>
      </label>
      <button type="button" className="ghost" disabled={!fictional || busy} onClick={() => input.current?.click()} data-testid="char-upload-btn" style={{ alignSelf: "flex-start", padding: "6px 12px", fontSize: 13 }}>{busy ? "Uploading…" : "⬆️ Upload a picture"}</button>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => upload(e.target.files?.[0])} data-testid="char-upload-input" />
      {err && <div style={{ color: "var(--bad)", fontSize: 12 }}>⚠️ {err}</div>}
    </div>
  );
  const gone = items ? value.filter(id => !items.some(x => x.id === id)) : [];
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter(x => x !== id) : value.length >= 4 ? value : [...value, id]);
  return (
    <div style={{ fontSize: 13, fontWeight: 700 }}>
      Reference pictures <span className="muted" style={{ fontWeight: 500 }}>· {items ? value.filter(id => items.some(x => x.id === id)).length : value.length}/4 picked (2–4 keeps them looking the same)</span>
      {gone.length > 0 && (
        <div data-testid="refs-gone" style={{ fontWeight: 500, marginTop: 6, padding: "6px 10px", borderRadius: 10, background: "rgba(245,158,11,.15)", border: "1px solid rgba(245,158,11,.45)", fontSize: 12 }}>
          ⚠️ {gone.length === 1 ? `One of ${their} reference pictures is gone` : `${gone.length} of ${their} reference pictures are gone`} — deleted since they were picked.{" "}
          <button type="button" className="ghost" data-testid="refs-drop-gone" onClick={() => onChange(value.filter(id => !gone.includes(id)))} style={{ padding: "2px 8px", fontSize: 12 }}>Drop {gone.length === 1 ? "it" : "them"}</button>
        </div>
      )}
      {!items ? <div className="muted" style={{ fontWeight: 500, marginTop: 6 }}>Loading…</div>
        : !items.length ? <div className="muted" style={{ fontWeight: 500, marginTop: 6 }}>Upload pictures you made (e.g. in Atlas Cloud), generate a few portraits, or ask them for selfies in chat — then pick the best 2–4 here.</div>
        : (
          <div data-testid="reference-picker" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginTop: 6, maxHeight: 230, overflowY: "auto" }}>
            {items.map(it => {
              const on = value.includes(it.id);
              return (
                <button key={it.id} type="button" onClick={() => { toggle(it.id); setSelected(it.id); }} aria-pressed={on} data-testid="reference-item"
                  style={{ position: "relative", padding: 0, borderRadius: 10, overflow: "hidden", aspectRatio: "2 / 3", cursor: "pointer", border: `3px solid ${on ? "var(--accent)" : "transparent"}`, background: "var(--surface2)" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={it.thumb || it.url} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", opacity: on ? 1 : 0.75 }} />
                  {on && <span style={{ position: "absolute", top: 3, right: 3, background: "var(--accent)", color: "#fff", borderRadius: 999, width: 20, height: 20, fontSize: 12, display: "flex", alignItems: "center", justifyContent: "center" }}>{value.indexOf(it.id) + 1}</span>}
                </button>
              );
            })}
          </div>
        )}
      {selected && items?.some(x => x.id === selected) && (
        <button type="button" className="ghost" disabled={busy} onClick={() => makeHeadshot(selected)} data-testid="make-headshot" style={{ marginTop: 6, padding: "6px 12px", fontSize: 13 }}>⭐ Make the last one I tapped {their} headshot</button>
      )}
      {uploader}
    </div>
  );
}

/** 🎚️ Nine temperament sliders (0–10). Their mix makes each character unique; Flirty and Suggestive only count when Romantic is on. */
const checkLabel = (what: "location" | "job" | "boxes", male: boolean) =>
  what === "location" ? `📍 Where ${male ? "he" : "she"} lives` : what === "job" ? `💼 ${male ? "His" : "Her"} job` : "☑️ The ticks";

export function TraitSliders({ value, romantic, onChange }: { value: Record<TraitKey, number>; romantic: boolean; onChange: (k: TraitKey, v: number) => void }) {
  // 🎚️ Closed to begin with — nine sliders is a wall of them, and most visits don't touch any.
  const [open, setOpen] = useState(false);
  return (
    <div data-testid="trait-sliders" style={{ fontSize: 13, fontWeight: 700 }}>
      <button type="button" className="ghost" onClick={() => setOpen(o => !o)} aria-expanded={open} data-testid="traits-toggle"
        style={{ textAlign: "left", fontWeight: 700, padding: 0, border: "none", background: "none", color: "var(--text)", cursor: "pointer", fontSize: 13 }}>
        {/* 🎚️ Bigger and in a warm orange, so the sliders are easy to find on a long card. */}
        <span style={{ fontSize: 17, color: "#fdba74" }}>{open ? "▾" : "▸"} Temperament</span> <span className="muted" style={{ fontWeight: 500 }}>· tendencies, not a script — the personality text still leads</span>
      </button>
      <div hidden={!open} style={{ display: open ? "flex" : "none", flexDirection: "column", gap: 8, marginTop: 8 }}>
        {TRAITS.map(t => {
          const off = "romantic" in t && !romantic;
          return (
            <div key={t.key} style={{ opacity: off ? 0.5 : 1 }}>
              <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
                <span>{t.icon} {t.label} <span className="muted" style={{ fontWeight: 500, fontSize: 12 }}>· {off ? "only with Romantic on" : t.hint}</span></span>
                <span style={{ minWidth: 36, textAlign: "right" }}>{value[t.key]}/10</span>
              </div>
              <input type="range" min={0} max={10} step={1} value={value[t.key]} onChange={e => onChange(t.key, Number(e.target.value))} aria-label={t.label}
                style={{ width: "100%", accentColor: "var(--accent)", padding: 0, border: "none", background: "transparent" }} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 🖼️ New character: pick pictures (e.g. made in Atlas Cloud) now; they're uploaded when you tap Create. */
function PendingPictures({ value, onChange, male = false }: { value: { files: File[]; headshot: boolean; fictional: boolean }; onChange: (v: { files: File[]; headshot: boolean; fictional: boolean }) => void; male?: boolean }) {
  const their = male ? "his" : "her", them = male ? "him" : "her";
  const input = useRef<HTMLInputElement>(null);
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const u = value.files.map(f => URL.createObjectURL(f));
    setUrls(u);
    return () => u.forEach(x => URL.revokeObjectURL(x));
  }, [value.files]);
  const add = (list: FileList | null) => {
    const picked = Array.from(list || []).filter(f => /^image\/(jpeg|png|webp)$/.test(f.type));
    onChange({ ...value, files: [...value.files, ...picked].slice(0, 4) });
    if (input.current) input.current.value = "";
  };
  return (
    <div data-testid="pending-pictures" style={{ fontSize: 13, fontWeight: 700 }}>
      Pictures of {them} <span className="muted" style={{ fontWeight: 500 }}>· optional, up to 4 — uploaded when you tap Create</span>
      {urls.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginTop: 6 }}>
          {urls.map((u, i) => (
            <div key={u} style={{ position: "relative", aspectRatio: "2 / 3", borderRadius: 10, overflow: "hidden", border: `3px solid ${i === 0 && value.headshot ? "var(--accent)" : "transparent"}` }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
              <button type="button" aria-label="Remove picture" onClick={() => onChange({ ...value, files: value.files.filter((_, j) => j !== i) })}
                style={{ position: "absolute", top: 3, right: 3, width: 22, height: 22, borderRadius: 999, border: "none", background: "rgba(0,0,0,.6)", color: "#fff", fontSize: 12, cursor: "pointer" }}>✕</button>
              {i === 0 && value.headshot && <span style={{ position: "absolute", bottom: 3, left: 3, fontSize: 10, padding: "2px 6px", borderRadius: 999, background: "var(--accent)", color: "#fff" }}>Headshot</span>}
            </div>
          ))}
        </div>
      )}
      <div style={{ marginTop: 8, padding: 10, borderRadius: 12, border: "1px dashed var(--border)", display: "flex", flexDirection: "column", gap: 6, fontWeight: 500 }}>
        <label className="row" style={{ gap: 8, alignItems: "flex-start" }}>
          <input type="checkbox" checked={value.fictional} onChange={e => onChange({ ...value, fictional: e.target.checked })} aria-label="AI-made or fictional" style={{ width: 18, height: 18, marginTop: 1, flexShrink: 0 }} />
          <span>These pictures are AI-made or fictional (e.g. from Atlas Cloud) — not photos of a real person.</span>
        </label>
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={value.headshot} onChange={e => onChange({ ...value, headshot: e.target.checked })} aria-label="Use as headshot" style={{ width: 18, height: 18, flexShrink: 0 }} />
          <span>Use the first one as {their} main headshot</span>
        </label>
        <button type="button" className="ghost" disabled={!value.fictional || value.files.length >= 4} onClick={() => input.current?.click()} data-testid="pending-add" style={{ alignSelf: "flex-start", padding: "6px 12px", fontSize: 13 }}>⬆️ Add pictures</button>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={e => add(e.target.files)} data-testid="pending-input" />
      </div>
    </div>
  );
}

type Link = { id: string; name: string; kind: string; story: string };
/** 👭 Friends & family: other characters this one knows firsthand (one way — the other knows her only
 *  once linked from her side too). She can talk about them, but never learns how close the person is
 *  with them (only that they're friends, and any family tie). */
function FriendsCard({ id, male = false }: { id: string; male?: boolean }) {
  const they = male ? "he" : "she", their = male ? "his" : "her", them = male ? "him" : "her";
  const [links, setLinks] = useState<Link[]>([]);
  const [knownBy, setKnownBy] = useState<Link[]>([]);
  const [backing, setBacking] = useState<string | null>(null);
  const show = (r: { links: Link[]; knownBy: Link[] }) => { setLinks(r.links); setKnownBy(r.knownBy || []); };
  const [others, setOthers] = useState<{ id: string; name: string }[]>([]);
  const [other, setOther] = useState("");
  const [kind, setKind] = useState("");
  const [story, setStory] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    api<{ links: Link[]; knownBy: Link[] }>("/api/characters", { action: "links", id }).then(show).catch(() => {});
    api<{ characters: { id: string; name: string }[] }>("/api/characters", { action: "list" }).then(r => setOthers(r.characters.filter(x => x.id !== id).map(x => ({ id: x.id, name: x.name })))).catch(() => {});
  }, [id]);
  const add = async (otherId = other, k = kind.trim() || "friends") => {
    if (!otherId) return;
    setBusy(true); setErr("");
    try {
      show(await api<{ links: Link[]; knownBy: Link[] }>("/api/characters", { action: "link.set", id, otherId, kind: k, story: otherId === other ? story : "" }));
      if (otherId === other) { setOther(""); setKind(""); setStory(""); }
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't link them."); }
    setBusy(false);
  };
  const remove = async (l: Link) => {
    if (!(await confirmAsk(`Unlink ${l.name}? Are you sure? ${male ? "He" : "She"}'ll no longer know ${l.name} (unless an @mention in ${their} backstory links them).`, { yes: "Yes, unlink", danger: true }))) return;
    try { show(await api<{ links: Link[]; knownBy: Link[] }>("/api/characters", { action: "link.remove", id, otherId: l.id })); } catch { /* keep */ }
  };
  const free = others.filter(o => !links.some(l => l.id === o.id));
  return (
    <div data-testid="friends-card" style={{ display: "grid", gap: 8, border: "1px solid var(--border)", borderRadius: 12, padding: 12 }}>
      <b style={{ fontSize: 13 }}>👭 Friends &amp; family</b>
      <span className="muted" style={{ fontSize: 12 }}>Who {they} knows firsthand (one way: they only know {them} back if linked from their side too). {they === "he" ? "He" : "She"} can talk about them with you, but only knows you&apos;re friends with them, not how close you are (unless you tell {them}). Family ties to you are shared.</span>
      {links.map(l => (
        <div key={l.id} data-testid={`friend-${l.name}`} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
          <div style={{ flex: 1, fontSize: 13 }}><b>{l.name}</b> · {l.kind}{l.story && <div className="muted" style={{ fontSize: 12 }}>{l.story}</div>}</div>
          <button className="ghost" style={{ padding: "2px 10px" }} onClick={() => remove(l)} aria-label={`Unlink ${l.name}`}>✕</button>
        </div>
      ))}
      {knownBy.map(l => (
        <div key={l.id} data-testid={`knownby-${l.name}`} style={{ display: "grid", gap: 6, fontSize: 13 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <span className="muted" style={{ flex: 1 }}>{l.name} knows {them} ({l.kind}), but {they} doesn&apos;t know {l.name} yet.</span>
            {backing !== l.id && <button className="ghost" style={{ padding: "2px 10px" }} disabled={busy} onClick={() => setBacking(l.id)}>Link back</button>}
          </div>
          {backing === l.id && <LinkBackForm id={id} other={l} onLinked={r => { show(r); setBacking(null); }} onCancel={() => setBacking(null)} />}
        </div>
      ))}
      {free.length > 0 && (
        <div style={{ display: "grid", gap: 6 }}>
          <div style={{ display: "flex", gap: 6 }}>
            <select value={other} onChange={e => setOther(e.target.value)} aria-label="Character to link" data-testid="friend-pick" style={{ flex: 1 }}>
              <option value="">Add someone…</option>
              {free.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            <input value={kind} onChange={e => setKind(e.target.value)} maxLength={60} placeholder="friends, sister…" aria-label="How they're related" data-testid="friend-kind" style={{ flex: 1 }} />
          </div>
          {other && <textarea value={story} onChange={e => setStory(e.target.value)} maxLength={600} rows={2} placeholder="How they know each other (optional — left blank, it's written for you)" aria-label="How they know each other" style={{ resize: "vertical" }} />}
          {other && <button disabled={busy} onClick={() => add()} data-testid="friend-add">{busy ? "Linking…" : "Link them"}</button>}
        </div>
      )}
      {err && <span style={{ color: "var(--bad)", fontSize: 12 }}>{err}</span>}
    </div>
  );
}

/** ✍️ Linking back (she gets to know someone who already knows her): how they're related and their
 *  story are filled in (from the other side, or written for you) — edit or rewrite them, then link. */
export function LinkBackForm({ id, other, who, onLinked, onCancel, cancelLabel = "Cancel" }: {
  id: string; other: { id: string; name: string; kind: string; story: string }; who?: string;
  onLinked: (r: { links: Link[]; knownBy: Link[] }) => void; onCancel: () => void; cancelLabel?: string;
}) {
  const [kind, setKind] = useState(other.kind || "friends");
  const [story, setStory] = useState(other.story || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const write = async () => {
    setBusy(true); setErr("");
    try { setStory((await api<{ story: string }>("/api/characters", { action: "link.draft", id, otherId: other.id, kind })).story); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't write it."); }
    setBusy(false);
  };
  useEffect(() => { if (!other.story) write(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const link = async () => {
    setBusy(true); setErr("");
    try { onLinked(await api<{ links: Link[]; knownBy: Link[] }>("/api/characters", { action: "link.set", id, otherId: other.id, kind: kind.trim() || "friends", story: story.trim() })); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't link them."); setBusy(false); }
  };
  return (
    <div data-testid="link-back-form" style={{ display: "grid", gap: 6, padding: 8, borderRadius: 10, border: "1px solid var(--border)" }}>
      <label style={{ fontSize: 12, fontWeight: 700 }}>{other.name} is {who ? `${who}'s` : "her"}…
        <input value={kind} onChange={e => setKind(e.target.value)} maxLength={60} aria-label="How they're related" style={{ marginTop: 4, display: "block", width: "100%" }} />
      </label>
      <label style={{ fontSize: 12, fontWeight: 700 }}>How they know each other
        <textarea value={story} onChange={e => setStory(e.target.value)} maxLength={600} rows={3} aria-label="How they know each other" disabled={busy && !story}
          placeholder={busy ? "Writing it…" : "How they met, what they do together"} style={{ marginTop: 4, resize: "vertical", width: "100%" }} />
      </label>
      {err && <span style={{ color: "var(--bad)", fontSize: 12 }}>{err}</span>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button onClick={link} disabled={busy} data-testid="link-back-save">Link them</button>
        <button className="ghost" onClick={write} disabled={busy} data-testid="link-back-rewrite">✍️ Rewrite it</button>
        <button className="ghost" onClick={onCancel} data-testid="link-back-cancel">{cancelLabel}</button>
      </div>
    </div>
  );
}

/** 🧠 Her brain: Claude, Qwen (fast), Qwen (big) or DeepSeek — check one, or none to use the same as Velo. */
function BrainPick({ value, onChange, available, models = [], male = false }: { value: string; onChange: (v: string) => void; available: string[]; models?: { id: string; model: string }[]; male?: boolean }) {
  const their = male ? "His" : "Her", them = male ? "him" : "her", theirLower = male ? "his" : "her";
  return (
    <div data-testid="brain-pick" style={{ display: "grid", gap: 6, border: "1px solid var(--border)", borderRadius: 12, padding: 12 }}>
      <b style={{ fontSize: 13 }}>🧠 {their} brain</b>
      <span className="muted" style={{ fontSize: 12 }}>Check one to have it handle everything for {them}: chats, texts, calls, check-ins, {theirLower} memories and peek descriptions. Leave all unchecked to use the same brain as Velo.</span>
      <div style={{ display: "grid", gap: 6 }}>
        {BRAIN_OPTIONS.map(o => {
          const ready = !o.atlas || available.includes(o.id), model = models.find(m => m.id === o.id)?.model;
          return (
            <label key={o.id} style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 14, fontWeight: 600, opacity: ready || value === o.id ? 1 : 0.5 }}>
              <input type="checkbox" checked={value === o.id} disabled={!ready && value !== o.id} onChange={e => onChange(e.target.checked ? o.id : "")} data-testid={`brain-${o.id}`} style={{ width: 18, height: 18, marginTop: 2 }} />
              <span>{o.label} <span className="muted" style={{ fontWeight: 400, fontSize: 12, display: "block" }}>{o.about}{model ? ` (${model})` : ""}{!ready ? " · not set up yet" : ""}</span></span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

/** 💼 Work clothes, which days, what hours (8 hours, or 5 for part-time — editable). */
function WorkWeek({ male = false, attire, setAttire, days, setDays, start, setStart, end, setEnd, part, setPart, worksAt, setWorksAt }: { male?: boolean;
  attire: string; setAttire: (v: string) => void; days: number[]; setDays: (v: number[]) => void; start: string; setStart: (v: string) => void; end: string; setEnd: (v: string) => void; part: boolean; setPart: (v: boolean) => void;
  worksAt: string; setWorksAt: (v: string) => void;
}) {
  // ➕ The places you added yourself (Settings → Admin → Place photos) can be a workplace too.
  const [spots, setSpots] = useState<{ id: string; name: string; emoji: string }[]>(() => PLACES.filter(p => !p.away).map(p => ({ id: p.id, name: p.name, emoji: p.emoji })));
  useEffect(() => { data<{ places: { id: string; name: string; emoji: string; builtin?: boolean; custom?: boolean; away?: boolean; hidden?: boolean }[] }>("places.get").then(r => setSpots([{ id: "home", name: "My house", emoji: "🏠" }, ...(r.places || []).filter(p => (p.builtin || p.custom) && !p.away && !p.hidden)])).catch(() => {}); }, []);
  const plus = (hhmm: string, h: number) => { if (!hhmm) return ""; const [a, b] = hhmm.split(":").map(Number); const t = (a * 60 + b + h * 60) % 1440; return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };
  const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return (
    <div data-testid="work-week" style={{ display: "grid", gap: 8 }}>
      {/* 🗺️ Where she works, if it's one of the local spots — that's how she turns up there on shift. */}
      <label style={{ fontSize: 13, fontWeight: 700 }}>Works at
        <select value={worksAt} onChange={e => setWorksAt(e.target.value)} aria-label="Works at" data-testid="works-at" style={{ marginTop: 4, width: "100%" }}>
          <option value="">Somewhere else</option>
          {spots.map(p => <option key={p.id} value={p.id}>{p.emoji} {p.name}</option>)}
        </select>
      </label>
      <label style={{ fontSize: 13, fontWeight: 700 }}>Work attire
        <textarea value={attire} onChange={e => setAttire(e.target.value)} maxLength={400} rows={2} aria-label="Work attire" placeholder="e.g. Black scrubs and white sneakers, hair in a bun" style={{ marginTop: 4, resize: "vertical" }} />
      </label>
      <div style={{ fontSize: 13, fontWeight: 700 }}>Work days
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
          {DAY.map((d, i) => (
            <label key={d} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 13, padding: "4px 8px", borderRadius: 999, border: `1px solid ${days.includes(i) ? "var(--accent)" : "var(--border)"}`, background: days.includes(i) ? "rgba(124,140,255,0.15)" : "transparent" }}>
              <input type="checkbox" checked={days.includes(i)} onChange={e => setDays(e.target.checked ? [...days, i].sort() : days.filter(x => x !== i))} data-testid={`work-day-${d}`} aria-label={`Works ${d}`} />{d}
            </label>
          ))}
        </div>
      </div>
      <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
        <label style={{ fontSize: 13, fontWeight: 700, flex: "1 1 110px" }}>Starts
          <input type="time" value={start} onChange={e => { setStart(e.target.value); setEnd(plus(e.target.value, part ? 5 : 8)); }} aria-label="Work starts" data-testid="work-start" style={{ marginTop: 4 }} />
        </label>
        <label style={{ fontSize: 13, fontWeight: 700, flex: "1 1 110px" }}>Ends
          <input type="time" value={end} onChange={e => setEnd(e.target.value)} aria-label="Work ends" data-testid="work-end" style={{ marginTop: 4 }} />
        </label>
        <label className="row" style={{ gap: 6, fontSize: 13, fontWeight: 700, paddingBottom: 10 }}>
          <input type="checkbox" checked={part} onChange={e => { setPart(e.target.checked); if (start) setEnd(plus(start, e.target.checked ? 5 : 8)); }} data-testid="part-time" style={{ width: 18, height: 18 }} /> Part-time
        </label>
      </div>
      <span className="muted" style={{ fontSize: 12 }}>{male ? "He" : "She"} knows when {male ? "he" : "she"}&apos;s at work (&quot;at work till 6&quot;) or off (&quot;I&apos;m off Tuesdays&quot;), texts like it, and wears {male ? "his" : "her"} work clothes in photos taken at work. Times are in {male ? "his" : "her"} time zone.</span>
    </div>
  );
}

/** 🎓 Her classes: where she studies, which days and what hours (alongside any job). */
function ClassWeek({ male = false, school, setSchool, days, setDays, start, setStart, end, setEnd }: { male?: boolean;
  school: string; setSchool: (v: string) => void; days: number[]; setDays: (v: number[]) => void; start: string; setStart: (v: string) => void; end: string; setEnd: (v: string) => void;
}) {
  const plus = (hhmm: string, h: number) => { if (!hhmm) return ""; const [a, b] = hhmm.split(":").map(Number); const t = (a * 60 + b + h * 60) % 1440; return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };
  const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return (
    <div data-testid="class-week" style={{ display: "grid", gap: 8 }}>
      <label style={{ fontSize: 13, fontWeight: 700 }}>🎓 School / college <span className="muted" style={{ fontWeight: 500 }}>· if {male ? "he" : "she"} studies</span>
        <input value={school} onChange={e => setSchool(e.target.value)} maxLength={200} aria-label="School" data-testid="school" placeholder="e.g. Nursing at Ivy Tech" style={{ marginTop: 4 }} />
      </label>
      <div style={{ fontSize: 13, fontWeight: 700 }}>Class days
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
          {DAY.map((d, i) => (
            <label key={d} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 13, padding: "4px 8px", borderRadius: 999, border: `1px solid ${days.includes(i) ? "var(--accent2, var(--accent))" : "var(--border)"}`, background: days.includes(i) ? "rgba(249,115,22,0.15)" : "transparent" }}>
              <input type="checkbox" checked={days.includes(i)} onChange={e => setDays(e.target.checked ? [...days, i].sort() : days.filter(x => x !== i))} data-testid={`class-day-${d}`} aria-label={`Has class ${d}`} />{d}
            </label>
          ))}
        </div>
      </div>
      <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
        <label style={{ fontSize: 13, fontWeight: 700, flex: "1 1 110px" }}>First class
          <input type="time" value={start} onChange={e => { setStart(e.target.value); if (!end) setEnd(plus(e.target.value, 4)); }} aria-label="Class starts" data-testid="class-start" style={{ marginTop: 4 }} />
        </label>
        <label style={{ fontSize: 13, fontWeight: 700, flex: "1 1 110px" }}>Last class ends
          <input type="time" value={end} onChange={e => setEnd(e.target.value)} aria-label="Class ends" data-testid="class-end" style={{ marginTop: 4 }} />
        </label>
      </div>
      <span className="muted" style={{ fontSize: 12 }}>{male ? "He" : "She"} knows when {male ? "he" : "she"}&apos;s in class (phone under the desk) and when {male ? "he" : "she"}&apos;s out, talks about assignments and tests, and {male ? "his" : "her"} chip gets an orange ring while {male ? "he" : "she"}&apos;s there. Times are in {male ? "his" : "her"} time zone.</span>
    </div>
  );
}

/** 🏐 Practices and events: each has a start and an end, and is sporadic (now and then) or recurring on set days each week. */
type Activity = { kind: "practice" | "event"; name: string; start: string; end: string; recurring: boolean; days: number[] };
function ActivitiesSection({ characterId }: { characterId: string }) {
  const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const [items, setItems] = useState<Activity[] | null>(null);
  const saved = useRef("[]");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    let live = true;
    api<{ items: Activity[] }>("/api/characters", { action: "activities", id: characterId })
      .then(r => { if (!live) return; saved.current = JSON.stringify(r.items); setItems(r.items); })
      .catch(() => { if (live) setItems([]); });
    return () => { live = false; };
  }, [characterId]);
  const dirty = items !== null && JSON.stringify(items) !== saved.current;
  const set = (i: number, patch: Partial<Activity>) => setItems(list => (list || []).map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const save = async () => {
    if (!items || busy || !dirty) return;
    setBusy(true); setErr("");
    try {
      const r = await api<{ items: Activity[] }>("/api/characters", { action: "activities.save", id: characterId, items });
      saved.current = JSON.stringify(r.items); setItems(r.items);
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save."); }
    finally { setBusy(false); }
  };
  const remove = async (i: number) => {
    if (!(await confirmAsk(`Remove "${items?.[i]?.name || "this"}"? Are you sure?`, { yes: "Remove" }))) return;
    setItems(list => (list || []).filter((_, j) => j !== i));
  };
  return (
    <div data-testid="activities" style={{ display: "grid", gap: 8 }}>
      <div style={{ fontSize: 13, fontWeight: 700 }}>🏐 Practices &amp; events</div>
      {items === null && <span className="muted" style={{ fontSize: 12 }}>Loading…</span>}
      {(items || []).map((a, i) => (
        <div key={i} data-testid={`activity-${i}`} style={{ display: "grid", gap: 6, padding: 8, borderRadius: 10, border: "1px solid var(--border)" }}>
          <div className="row" style={{ gap: 6 }}>
            <select value={a.kind} onChange={e => set(i, { kind: e.target.value === "event" ? "event" : "practice" })} aria-label="Practice or event" style={{ width: "auto" }}>
              <option value="practice">Practice</option><option value="event">Event</option>
            </select>
            <input value={a.name} onChange={e => set(i, { name: e.target.value })} maxLength={80} placeholder="e.g. Volleyball practice, choir, game night" aria-label="Name" style={{ flex: 1, minWidth: 0 }} />
            <button type="button" className="ghost" onClick={() => remove(i)} aria-label="Remove" style={{ padding: "4px 10px" }}>✕</button>
          </div>
          <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
            <label style={{ fontSize: 12, fontWeight: 700, flex: "1 1 100px" }}>Starts
              <input type="time" value={a.start} onChange={e => set(i, { start: e.target.value })} aria-label="Starts" style={{ marginTop: 2 }} />
            </label>
            <label style={{ fontSize: 12, fontWeight: 700, flex: "1 1 100px" }}>Ends
              <input type="time" value={a.end} onChange={e => set(i, { end: e.target.value })} aria-label="Ends" style={{ marginTop: 2 }} />
            </label>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
            <input type="checkbox" checked={!a.recurring} onChange={e => set(i, { recurring: !e.target.checked, days: e.target.checked ? [] : a.days })} aria-label="Sporadic" /> Sporadic — now and then, no fixed day
          </label>
          {a.recurring && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }} aria-label="Recurring days">
              {DAY.map((d, k) => (
                <label key={d} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 13, padding: "4px 8px", borderRadius: 999, border: `1px solid ${a.days.includes(k) ? "var(--accent)" : "var(--border)"}`, background: a.days.includes(k) ? "rgba(124,140,255,0.15)" : "transparent" }}>
                  <input type="checkbox" checked={a.days.includes(k)} onChange={e => set(i, { days: e.target.checked ? [...a.days, k].sort() : a.days.filter(x => x !== k) })} aria-label={`Every ${d}`} />{d}
                </label>
              ))}
            </div>
          )}
        </div>
      ))}
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="ghost" onClick={() => setItems(list => [...(list || []), { kind: "practice", name: "", start: "", end: "", recurring: true, days: [] }])} data-testid="activity-add" style={{ padding: "6px 12px" }}>＋ Add practice or event</button>
        <button type="button" className="btn" onClick={save} disabled={!dirty || busy} data-testid="activities-save" style={{ padding: "6px 12px" }}>{busy ? "Saving…" : "Save"}</button>
      </div>
      {err && <span style={{ color: "var(--bad)", fontSize: 12 }}>⚠️ {err}</span>}
      <span className="muted" style={{ fontSize: 12 }}>They know when they&apos;re at one, what&apos;s coming up today, and bring them up naturally. Saved with this button, apart from the rest of the card. Times are in their own time zone.</span>
    </div>
  );
}

/** ✨ ＋ New: make one for me (from a few optional hints), or start from scratch. */
export function NewCharacterSheet({ onDraft, onBlank, onClose }: { onDraft: (d: Partial<Character>) => void; onBlank: () => void; onClose: () => void }) {
  useBack(true, onClose); // the phone's back button closes this, one step at a time
  const [name, setName] = useState("");
  const [vibe, setVibe] = useState("");
  const [job, setJob] = useState("");
  const [romantic, setRomantic] = useState(false);
  const [male, setMale] = useState(false);
  const [local, setLocal] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // 🧠 If the brain that tried couldn't manage her, these are the others you could try instead —
  // the same second chance a new face on Picagram gets, rather than a dead end saying "try again".
  const [retry, setRetry] = useState<{ tried: string; list: { id: string; label: string; cost: string }[] } | null>(null);
  const make = async (brain = "") => {
    setBusy(true); setErr(""); setRetry(null);
    try {
      const r = await api<{ draft: Partial<Character> | null; why?: string; tried?: string; retry?: { id: string; label: string; cost: string }[] }>(
        "/api/characters", { action: "generate", name, vibe, job, romantic, male, local, brain });
      if (r.draft) { onDraft(r.draft); return; }
      setErr(r.why || "Couldn't come up with one.");
      if (r.retry?.length) setRetry({ tried: r.tried || "", list: r.retry });
      setBusy(false);
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't come up with one — try again."); setBusy(false); }
  };
  return (
    <div role="dialog" aria-modal="true" data-testid="new-character" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 2500 }} onClick={onClose}>
      <div className="card" onClick={e => e.stopPropagation()} style={{ width: "100%", maxWidth: 560, maxHeight: "85vh", overflowY: "auto", borderBottomLeftRadius: 0, borderBottomRightRadius: 0, display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div style={{ fontWeight: 800, fontSize: 17 }}>✨ New character</div>
          <button className="ghost" onClick={onClose} aria-label="Close" style={{ padding: "4px 10px" }}>✕</button>
        </div>
        <div className="muted" style={{ fontSize: 13 }}>Give a few details (all optional) and Velo makes up the rest — personality, backstory, look, job and work week, hobbies, voice, sliders. You&apos;ll see it all in the editor to change anything before you save.</div>
        <input value={name} onChange={e => setName(e.target.value)} maxLength={40} placeholder="Name (optional)" aria-label="Name" data-testid="gen-name" />
        <textarea value={vibe} onChange={e => setVibe(e.target.value)} maxLength={300} rows={2} placeholder="Vibe (optional) — e.g. shy bookworm with a wild side, Texas girl, loves horror movies" aria-label="Vibe" data-testid="gen-vibe" style={{ resize: "vertical" }} />
        <input value={job} onChange={e => setJob(e.target.value)} maxLength={120} placeholder="Job (optional) — e.g. nurse, barista, real estate agent" aria-label="Job" data-testid="gen-job" />
        <div className="row" style={{ gap: 16, flexWrap: "wrap", fontSize: 14, fontWeight: 600 }}>
          <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={romantic} onChange={e => setRomantic(e.target.checked)} data-testid="gen-romantic" style={{ width: 18, height: 18 }} /> 💕 Romantic (unrated)</label>
          <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={male} onChange={e => setMale(e.target.checked)} data-testid="gen-male" style={{ width: 18, height: 18 }} /> Male</label>
          <label className="row" style={{ gap: 6 }} title="A real town within about an hour of you"><input type="checkbox" checked={local} onChange={e => setLocal(e.target.checked)} data-testid="gen-local" style={{ width: 18, height: 18 }} /> 📍 Local</label>
        </div>
        {retry && (
          <div data-testid="new-character-retry" style={{ padding: 12, border: "1px solid var(--border)", borderRadius: 12, background: "var(--surface2)" }}>
            <b style={{ fontSize: 14 }}>Couldn&apos;t come up with her</b>
            <div className="muted" style={{ fontSize: 12, margin: "2px 0 10px" }}>{retry.tried ? `${retry.tried} didn't manage it.` : ""} Try again with another AI? Costs are rough estimates for the writing.</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {retry.list.map(o => (
                <button key={o.id} type="button" className="ghost" disabled={busy} onClick={() => make(o.id)} data-testid={`new-character-retry-${o.id}`}
                  style={{ textAlign: "left", padding: "10px 12px", borderRadius: 10, border: "1px solid var(--border)" }}>
                  <b>{o.label}</b> <span className="muted" style={{ fontSize: 12 }}>· {o.cost}</span>
                </button>
              ))}
              <button type="button" className="ghost" onClick={() => setRetry(null)} style={{ padding: "6px 10px", fontSize: 13 }}>Not now</button>
            </div>
          </div>
        )}
        {err && <div style={{ color: "var(--bad)", fontSize: 13 }}>⚠️ {err}</div>}
        <button className="btn" onClick={() => make()} disabled={busy} data-testid="gen-make">{busy ? "Dreaming one up…" : "✨ Make one for me"}</button>
        <button className="ghost" onClick={onBlank} disabled={busy} data-testid="gen-blank">Start from scratch instead</button>
      </div>
    </div>
  );
}
