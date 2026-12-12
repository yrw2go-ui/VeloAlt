// 🎁 Picagifts: send someone a present or a bit of money. Plenty to choose from, a handful
// in the shop each week, and everyone keeps a wishlist that moves on as the weeks do.
//
// It isn't only a nice gesture: for two days afterwards she's warmer (the Flirty slider nudges up),
// readier to meet up or get on video, and far more willing to sneak one in when she's meant to be
// at work or in class — even knowing she could get caught.

export type Gift = { id: string; name: string; brand: string; kind: Kind; price: number; emoji: string; always?: true; team?: true; theirs?: true; slot?: Slot; was?: number; off?: number };
/** 👙 A kind of thing the shop is never without. Which one it is changes week to week; that there
 *  is one does not. */
export type Slot = "bikini" | "leotard" | "necklace" | "heels";
export const SLOTS: Slot[] = ["bikini", "leotard", "necklace", "heels"];
/**
 * 🤫 "discreet" is the private, personal sort — something for her, and for the two of you, rather
 * than something anyone would show off. How it lands depends entirely on what you are to her.
 */
export type Kind = "bag" | "clothes" | "shoes" | "jewellery" | "beauty" | "tech" | "treat" | "home" | "discreet" | "mine";

/** 🤫 Is this one of the private ones? */
export const isDiscreetGift = (g?: { kind?: string } | null) => g?.kind === "discreet";

/** Everything there is. Prices are what the real thing costs, near enough. */
export const GIFTS: Gift[] = [
  { id: "gucci-purse", brand: "Gucci", name: "GG Marmont purse", kind: "bag", price: 2450, emoji: "👜" },
  { id: "prada-sunglasses", brand: "Prada", name: "Symbole sunglasses", kind: "beauty", price: 445, emoji: "🕶️" },
  { id: "coach-wallet", brand: "Coach", name: "leather wallet", kind: "bag", price: 195, emoji: "👛" },
  { id: "dior-hoodie", brand: "Dior", name: "embroidered hoodie", kind: "clothes", price: 1350, emoji: "🧥" },
  { id: "nike-shoes", brand: "Nike", name: "Air Max 270s", kind: "shoes", price: 160, emoji: "👟" },
  { id: "lv-tote", brand: "Louis Vuitton", name: "Neverfull tote", kind: "bag", price: 2030, emoji: "👜" },
  { id: "chanel-perfume", brand: "Chanel", name: "No.5 eau de parfum", kind: "beauty", price: 165, emoji: "🧴" },
  { id: "tiffany-necklace", brand: "Tiffany & Co.", name: "heart pendant necklace", kind: "jewellery", price: 425, emoji: "📿", slot: "necklace" },
  { id: "pandora-bracelet", brand: "Pandora", name: "charm bracelet", kind: "jewellery", price: 120, emoji: "💫" },
  { id: "apple-watch", brand: "Apple", name: "Watch Series 10", kind: "tech", price: 429, emoji: "⌚" },
  { id: "airpods", brand: "Apple", name: "AirPods Pro", kind: "tech", price: 249, emoji: "🎧" },
  { id: "ugg-boots", brand: "UGG", name: "Classic Mini boots", kind: "shoes", price: 150, emoji: "🥾" },
  { id: "lulu-leggings", brand: "Lululemon", name: "Align leggings", kind: "clothes", price: 98, emoji: "🩳" },
  { id: "ray-bans", brand: "Ray-Ban", name: "Wayfarers", kind: "beauty", price: 171, emoji: "🕶️" },
  { id: "mk-bag", brand: "Michael Kors", name: "shoulder bag", kind: "bag", price: 328, emoji: "👜" },
  { id: "sephora-set", brand: "Sephora", name: "makeup gift set", kind: "beauty", price: 85, emoji: "💄" },
  { id: "jo-malone", brand: "Jo Malone", name: "cologne and candle set", kind: "beauty", price: 210, emoji: "🕯️" },
  { id: "levis-jacket", brand: "Levi's", name: "sherpa trucker jacket", kind: "clothes", price: 128, emoji: "🧥" },
  { id: "north-face", brand: "The North Face", name: "Nuptse puffer", kind: "clothes", price: 320, emoji: "🧥" },
  { id: "doc-martens", brand: "Dr. Martens", name: "1460 boots", kind: "shoes", price: 170, emoji: "🥾" },
  { id: "kate-spade", brand: "Kate Spade", name: "crossbody bag", kind: "bag", price: 248, emoji: "👜" },
  { id: "dyson-airwrap", brand: "Dyson", name: "Airwrap styler", kind: "beauty", price: 599, emoji: "💨" },
  { id: "stanley-cup", brand: "Stanley", name: "40oz tumbler", kind: "treat", price: 45, emoji: "🥤" },
  { id: "lego-set", brand: "LEGO", name: "flower bouquet set", kind: "home", price: 60, emoji: "💐" },
  { id: "spa-day", brand: "Spa", name: "day at the spa", kind: "treat", price: 280, emoji: "💆" },
  { id: "dinner-out", brand: "Dinner", name: "dinner anywhere she likes", kind: "treat", price: 180, emoji: "🍽️" },
  { id: "concert-tickets", brand: "Tickets", name: "two concert tickets", kind: "treat", price: 340, emoji: "🎫" },
  { id: "flowers", brand: "Flowers", name: "a dozen roses, delivered", kind: "home", price: 75, emoji: "🌹" },
  { id: "bose-speaker", brand: "Bose", name: "SoundLink speaker", kind: "tech", price: 149, emoji: "🔊" },
  { id: "cartier-love", brand: "Cartier", name: "Love bracelet", kind: "jewellery", price: 7350, emoji: "💛" },
  { id: "hm-yoga-set", brand: "H&M", name: "cropped tank top and yoga shorts set (light colors)", kind: "clothes", price: 45, emoji: "🩳" },
  { id: "speedo-onepiece", brand: "Speedo", name: "iridescent backless high-cut one-piece swimsuit with cutouts", kind: "clothes", price: 220, emoji: "🩱" },
  { id: "prada-bodysuit", brand: "Prada", name: "high-cut tiger-print nylon bodysuit", kind: "clothes", price: 144, emoji: "🐯" },
  { id: "rl-peacoat", brand: "Ralph Lauren", name: "cropped plaid button-up peacoat", kind: "clothes", price: 318, emoji: "🧥" },
  { id: "ck-tee", brand: "Calvin Klein", name: "white baggy scoop-neck off-shoulder tee", kind: "clothes", price: 33, emoji: "👚" },
  { id: "vs-tankini", brand: "Victoria's Secret", name: "plaid tankini swimsuit", kind: "clothes", price: 98, emoji: "👙" },
  { id: "creed-vi-water", brand: "Creed", name: "Virgin Island Water perfume", kind: "beauty", price: 325, emoji: "🧴" },
  { id: "dior-minidress", brand: "Dior", name: "low-cut flared minidress in her favorite color", kind: "clothes", price: 600, emoji: "👗" },
  { id: "gucci-cap", brand: "Gucci", name: "ballcap with a plaid bill in her favorite color", kind: "clothes", price: 62, emoji: "🧢" },
  { id: "oakley-sport", brand: "Oakley", name: "Sport sunglasses", kind: "beauty", price: 210, emoji: "🕶️" },
  // 👙 One of each of these is in the shop every week — a different one each time, never none.
  { id: "triangl-bikini", brand: "Triangl", name: "neoprene bikini", kind: "clothes", price: 99, emoji: "👙", slot: "bikini" },
  { id: "frankies-bikini", brand: "Frankies Bikinis", name: "Marley triangle bikini", kind: "clothes", price: 150, emoji: "👙", slot: "bikini" },
  { id: "aerie-bikini", brand: "Aerie", name: "ribbed cheeky bikini", kind: "clothes", price: 60, emoji: "👙", slot: "bikini" },
  { id: "laperla-bikini", brand: "La Perla", name: "string bikini", kind: "clothes", price: 390, emoji: "👙", slot: "bikini" },
  { id: "skims-leotard", brand: "SKIMS", name: "high-cut bodysuit", kind: "clothes", price: 88, emoji: "🩱", slot: "leotard" },
  { id: "alo-leotard", brand: "Alo Yoga", name: "high-cut Airlift leotard", kind: "clothes", price: 128, emoji: "🩱", slot: "leotard" },
  { id: "wolford-leotard", brand: "Wolford", name: "high-cut leotard", kind: "clothes", price: 295, emoji: "🩱", slot: "leotard" },
  { id: "mejuri-necklace", brand: "Mejuri", name: "gold pendant necklace", kind: "jewellery", price: 130, emoji: "📿", slot: "necklace" },
  { id: "swarovski-necklace", brand: "Swarovski", name: "crystal necklace", kind: "jewellery", price: 150, emoji: "📿", slot: "necklace" },
  { id: "vca-necklace", brand: "Van Cleef & Arpels", name: "Alhambra pendant", kind: "jewellery", price: 3100, emoji: "📿", slot: "necklace" },
  { id: "madden-platforms", brand: "Steve Madden", name: "platform heels", kind: "shoes", price: 110, emoji: "👠", slot: "heels" },
  { id: "campbell-platforms", brand: "Jeffrey Campbell", name: "platform heels", kind: "shoes", price: 185, emoji: "👠", slot: "heels" },
  { id: "wolfe-platforms", brand: "Naked Wolfe", name: "platform heels", kind: "shoes", price: 230, emoji: "👠", slot: "heels" },
  { id: "ysl-platforms", brand: "Saint Laurent", name: "Tribute platform heels", kind: "shoes", price: 1095, emoji: "👠", slot: "heels" },
  // ☕ The small ones. Always in the shop, never rotated out: the everyday things you'd actually
  // send someone on an ordinary Tuesday.
  // 🤫 The private ones: between the two of you, never for showing off.
  { id: "lace-set", brand: "", name: "lace lingerie set", kind: "discreet", price: 120, emoji: "👙" },
  { id: "silk-slip", brand: "", name: "silk slip", kind: "discreet", price: 180, emoji: "👗" },
  { id: "satin-robe", brand: "", name: "satin robe", kind: "discreet", price: 95, emoji: "🧥" },
  { id: "silk-stockings", brand: "", name: "silk stockings", kind: "discreet", price: 45, emoji: "🧦" },
  { id: "massage-oil", brand: "", name: "warming massage oil", kind: "discreet", price: 35, emoji: "🧴" },
  { id: "silk-eye-mask", brand: "", name: "silk eye mask", kind: "discreet", price: 28, emoji: "🌙" },
  { id: "bath-soak-two", brand: "", name: "bath soak for two", kind: "discreet", price: 40, emoji: "🛁" },
  { id: "perfume-just-you", brand: "", name: "perfume only you get to smell", kind: "discreet", price: 150, emoji: "💫" },
  { id: "iced-latte", brand: "", name: "large iced latte", kind: "treat", price: 10, emoji: "🧋", always: true, theirs: true },
  { id: "ice-cream", brand: "", name: "ice cream or a shake", kind: "treat", price: 8, emoji: "🍦", always: true, theirs: true },
  { id: "food-delivery", brand: "", name: "dinner delivered", kind: "treat", price: 30, emoji: "🥡", always: true, theirs: true },
  { id: "gift-card", brand: "", name: "gift card", kind: "treat", price: 50, emoji: "🎟️", always: true },
  { id: "team-gear", brand: "", name: "team gear", kind: "clothes", price: 60, emoji: "🏟️", always: true, team: true },
  { id: "book", brand: "", name: "book they've been meaning to read", kind: "home", price: 25, emoji: "📖", always: true },
];

export const giftById = (id: string) => GIFTS.find(g => g.id === id) || null;

/** 🛍️ One of yours, added by hand. They carry a plain shopping bag rather than an emoji of their
 *  own, they never rotate out of the shop, and they're never on anyone's wishlist — a wishlist is
 *  what she came up with, and these are what you came up with. */
export const MY_GIFT_EMOJI = "🛍️";
export const MAX_MY_GIFTS = 5;
export const myGiftId = (rowId: string) => `mine:${rowId}`;
export const isMyGift = (id: string) => id.startsWith("mine:");
export const myGift = (row: { id: string; name: string; brand: string; price: number }): Gift =>
  ({ id: myGiftId(row.id), name: row.name, brand: row.brand, kind: "mine", price: Number(row.price), emoji: MY_GIFT_EMOJI });

/** Which week it is, counted from a Monday, so the shop and the wishlists move on together. */
export function weekOf(ms: number): number {
  return Math.floor((ms + 3 * 86_400_000) / (7 * 86_400_000)); // the epoch was a Thursday
}

// A steady shuffle: the same week always gives the same answer, and next week gives another.
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const order = (seed: string, items: Gift[]) => items.map(g => ({ g, k: hash(seed + g.id) })).sort((a, b) => a.k - b.k).map(x => x.g);

/** 🛍️ What the shop has this week: the staples always, plus a rotating handful of the rest. */
/** 🏷️ Two things are reduced every week, each by a different amount between a tenth and a
 *  quarter off. Which two, and by how much, is settled by the week itself, so the shop everyone
 *  opens on a Tuesday is the shop they opened on the Monday. */
export const SALE_COUNT = 2;
export const SALE_MIN = 10;
export const SALE_MAX = 25;
export const salePrice = (price: number, off: number) => Math.max(1, Math.round(price * (100 - off) / 100));

/** What is reduced this week, and by how much: gift id → percent off. */
export function salesFor(week: number, stock: Gift[]): Map<string, number> {
  const out = new Map<string, number>();
  const picks = order(`sale:${week}`, stock).slice(0, SALE_COUNT);
  const taken = new Set<number>();
  for (const g of picks) {
    // A different amount off each one: walk on from where the week lands until it is one of its own.
    const span = SALE_MAX - SALE_MIN + 1;
    let off = SALE_MIN + (hash(`off:${week}:${g.id}`) % span);
    while (taken.has(off)) off = SALE_MIN + ((off - SALE_MIN + 1) % span);
    taken.add(off);
    out.set(g.id, off);
  }
  return out;
}

/** The same gift with the sale on it: what it costs now, and what it cost before. */
export const reduced = (g: Gift, off?: number): Gift =>
  off ? { ...g, price: salePrice(g.price, off), was: g.price, off } : g;

/** 🛠️ Admin → Gifts: a price, brand or name changed by hand. Only the changed bits are kept. */
export type GiftEdit = { name?: string | null; brand?: string | null; price?: number | null; kind?: string | null; hidden?: boolean };

/** 🛠️ The kinds a gift can be relabelled as by hand. */
export const KIND_IDS = ["bag", "clothes", "shoes", "jewellery", "beauty", "tech", "treat", "home", "discreet"];

/** 🙈 Taken out of the shop by hand — still in the catalogue, so it can be put back. */
export const isHiddenGift = (id: string, edits?: Map<string, GiftEdit>) => !!edits?.get(id)?.hidden;

/** The gift as the shop should show it: the catalogue, with any hand-edit laid over the top. */
export function edited(g: Gift, e?: GiftEdit): Gift {
  if (!e) return g;
  const name = typeof e.name === "string" && e.name.trim() ? e.name.trim().slice(0, 80) : g.name;
  const brand = typeof e.brand === "string" ? e.brand.trim().slice(0, 60) : g.brand;
  const price = typeof e.price === "number" && Number.isFinite(e.price) && e.price >= 1 ? Math.round(e.price) : g.price;
  const kind = typeof e.kind === "string" && KIND_IDS.includes(e.kind) ? (e.kind as Gift["kind"]) : g.kind;
  return { ...g, name, brand, price, kind };
}

/** 🛠️ Up to twenty things you add to the catalogue yourself in Admin → Gifts. */
export const MAX_EXTRAS = 35;

/** The icons to pick from when you add one. */
export const GIFT_ICONS = ["🎁", "👜", "👛", "🧥", "👗", "👙", "🩱", "👠", "👟", "🥾", "👢", "🩴", "📿", "💍", "💫", "⌚", "🕶️", "💄", "🧴", "💅", "🛁", "💆", "🎧", "📱", "📷", "💻", "🎮", "🔊", "💡", "🧋", "☕", "🍦", "🥡", "🍫", "🍷", "🎟️", "🎫", "🌹", "💐", "🕯️", "🏨", "🏟️", "⚽", "🏀", "📖", "🎨", "🎸", "🧸", "🪴", "🧣"];

/**
 * 🛍️ Something you added to the catalogue yourself: your icon, your price, and your say on whether
 * it stays in the shop every week or takes its turn on the rotation with everything else.
 */
export type Extra = { id: string; name: string; brand: string; price: number; emoji: string; kind: Kind; always?: true };

/** One of yours, as a gift the shop understands. */
export const asGift = (e: Extra): Gift => ({ id: `extra:${e.id}`, name: e.name, brand: e.brand, price: e.price, emoji: e.emoji, kind: e.kind, ...(e.always ? { always: true as const } : {}) });
export const isExtra = (id: string) => id.startsWith("extra:");

/** 🔁 How many of the rotating things are in the shop in a week, unless Admin says otherwise. */
export const ROTATING = 10;

export function shopFor(week: number, rotating = ROTATING, edits?: Map<string, GiftEdit>, extra: Gift[] = []): Gift[] {
  // 🙈 Anything taken out by hand is simply not there to be stocked.
  const out = (g: Gift) => isHiddenGift(g.id, edits);
  // 🛠️ Anything you added yourself is in the catalogue alongside the rest, and takes its turn the
  // same way — unless you said it stays, in which case it is always there.
  const ALL = (extra.length ? [...GIFTS, ...extra] : GIFTS).filter(g => !out(g));
  // 👙 One bikini, one high-cut leotard, one necklace, one pair of platform heels — always there,
  // and a different one of each as the weeks go by.
  const picks = SLOTS.map(sl => order(`slot:${sl}:${week}`, ALL.filter(g => g.slot === sl))[0]).filter(Boolean);
  // 🤫 The private ones take their turn like everything else, however little they cost — they are
  // not an everyday small thing that is simply always in.
  const always = ALL.filter(g => !g.slot && (g.always || (g.price <= 200 && !isDiscreetGift(g))));
  const rest = ALL.filter(g => !g.slot && !g.always && (g.price > 200 || isDiscreetGift(g)));
  const picked = order(`shop:${week}`, rest).slice(0, Math.max(0, rotating));
  const keep = new Set<Gift>([...always, ...picked, ...picks]);
  const stock = ALL.filter(g => keep.has(g)).map(g => edited(g, edits?.get(g.id)));
  const sales = salesFor(week, stock);
  return stock.map(g => reduced(g, sales.get(g.id)));
}

/** 💭 What one person is hoping for this week: three things, their own, and they move on weekly. */
/** 💞 How close someone has to be before the things YOU listed start turning up on their wishlist.
 *  The thirty-five are what anyone might want; yours are yours, and wanting one of those is a
 *  closer thing to want. */
export const WANTS_YOURS_AT = 62;

/** 🤫 How close she has to be before a private present is something she'd openly hope for. */
export const DISCREET_WANTED_AT = 70;

export function wishlistFor(whoId: string, week: number, mine: Gift[] = [], closeness = 100, got: Set<string> = new Set()): Gift[] {
  // The everyday small ones aren't what anyone puts on a wishlist — a wishlist is for things people
  // hope for, not for a coffee. What you listed yourself only joins the pool once they're close.
  const yours = closeness >= WANTS_YOURS_AT ? mine : [];
  // 🎁 Once you've actually given them one, it stops being something they want and the next
  // thing down takes its place — so there are always three, and never one they already have.
  // 🤫 And the private ones are only ever hoped for by someone already close to you — a friend
  // doesn't put lingerie on a list she knows you can see.
  const pool = GIFTS.filter(g => !g.always && (!isDiscreetGift(g) || closeness >= DISCREET_WANTED_AT));
  const left = [...pool, ...yours].filter(g => !got.has(g.id));
  return order(`wish:${whoId}:${week}`, left).slice(0, 3);
}

export const onWishlist = (whoId: string, week: number, giftId: string, mine: Gift[] = [], closeness = 100, got: Set<string> = new Set()) =>
  wishlistFor(whoId, week, mine, closeness, got).some(g => g.id === giftId);

export type Sent = { amount: number; wished: boolean; money?: boolean; at: number };
export type Boost = { flirty: number; eager: number; until: number };

/** 💝 How much a present is still doing for you. It lasts 48 hours, it's worth more if it was
 *  something they actually wanted, and several presents don't stack up without limit. */
export const BOOST_MS = 48 * 3_600_000;

/** 💰 Money always lands: even a small amount is them choosing to hand you something. */
export const MONEY_FLOOR = 1.8;
/** 💭 Something off their own wishlist is worth far more than something that wasn't. */
export const WISHED_X = 1.7;

export function boostFrom(sent: Sent[], now: number): Boost | null {
  const live = sent.filter(s => now - s.at < BOOST_MS && now >= s.at);
  if (!live.length) return null;
  // What it was worth. A small treat barely registers and a Cartier bracelet lands; something they
  // actually asked for lands much harder than something they didn't; and cash always lands, because
  // it's never the wrong size, the wrong colour or the wrong thing.
  const worth = (s: Sent) => {
    const size = Math.min(3, Math.max(0.5, Math.log10(Math.max(10, s.amount)) - 1));
    if (s.money) return Math.min(3, Math.max(MONEY_FLOOR, size * 1.4));
    return Math.min(3, size * (s.wished ? WISHED_X : 1));
  };
  const best = Math.max(...live.map(worth));
  const extra = Math.min(1, (live.length - 1) * 0.25); // more presents help a little, never a lot
  const flirty = Math.min(3, Math.round((best + extra) * 10) / 10);
  const eager = Math.min(1, Math.round((best / 3 + extra / 4) * 100) / 100);
  return { flirty, eager, until: Math.max(...live.map(s => s.at)) + BOOST_MS };
}

/** What she's told about it while it lasts — never a transaction, just that it meant something.
 *  🎁 Handed over: it was given to her while the two of them were together, so it came out of
 *  their hands where they were — not through the door in a parcel. */
export function boostNote(boost: Boost | null, what: string, who: string, handed?: { where: string; mins: number }): string {
  if (!boost) return "";
  const at = handed?.where ? ` ${handed.where}` : "";
  // 🎁 In their hands, not in the post — and it matters whether it happened this second or an hour
  // ago, because she has to talk about it the way it is actually happening.
  const got = !handed ? `${who} sent you ${what} in the last couple of days`
    : handed.mins <= 3 ? `${who} has just this moment put ${what} in your hands,${at || " right here"} — it is happening NOW, in front of you: you are holding it, opening it, seeing it for the first time. Answer this moment and nothing else — look at it, react, say it to their face. Never talk about it as something that arrived, was delivered, was a surprise in the post, or happened earlier`
    : handed.mins <= 45 ? `${who} handed you ${what}${at} about ${handed.mins} minute${handed.mins === 1 ? "" : "s"} ago and you are still together — it is right there with you, so talk about it as part of what you two are doing now, not as something that turned up`
    : `${who} gave you ${what}${at} earlier on, while you have been together — it came from their hands, not through the door`;
  const face = handed ? ` You are face to face right now, so never thank them as if by text and never say it was sent, posted or delivered.` : "";
  return `🎁 ${got}, and it landed: you're warmer with them than usual, quicker to want to see them, and you'd bend your day around them — slip out of work, skip a class, take the call you shouldn't — more readily than you normally would. Bring it up the way anyone would (pleased, teasing, a bit spoiled), never as a transaction, and never as something that bought you.${face}`;
}

// 😊 Her face in the picture. The same present lands differently on different people: someone
// cold gives you the smallest smile she's got, someone daft is already laughing, someone flirty is
// looking at the camera over her shoulder. And how close you are changes it again — a woman who's
// mad about you looks at the lens like it's you; one who barely knows you is politer about it.
export function giftFace(t: { humor?: number; coldness?: number; flirty?: number; energetic?: number; moody?: number }, closeness: number, big = false): string {
  const n = (v: unknown) => Math.max(0, Math.min(10, Number(v) || 0));
  const humor = n(t.humor), cold = n(t.coldness), flirty = n(t.flirty), lively = n(t.energetic), moody = n(t.moody);
  const face = cold >= 7 ? "barely smiling — pleased, and not about to make a fuss of it"
    : humor >= 7 ? "mid-laugh, caught enjoying herself"
    : flirty >= 7 ? "a slow pleased smile, looking straight down the lens"
    : lively >= 7 ? "beaming, bright-eyed and plainly delighted"
    : moody >= 7 ? "a small, almost shy smile that doesn't quite reach the camera"
    : "a warm, genuine smile";
  const toward = closeness >= 70 ? "Looking right at the camera as though it's them."
    : closeness >= 45 ? "Half looking at the camera."
    : "Not quite looking at the camera — a little shy about it.";
  const more = big ? " Caught off guard by it — it's more than she expected." : "";
  return `Her expression: ${face}. ${toward}${more} She stays still, standing or sitting with both feet on the ground, never jumping, leaping or in mid-air.`;
}

/**
 * 👗 How likely she is to have the present ON rather than held up to the camera.
 *
 * Trying something on for someone is a familiar thing to do. A woman who barely knows you is far
 * likelier to hold the boots up and say look what you sent than to put them on and photograph
 * herself in them; someone you're close to does it without thinking. Who she is moves it again —
 * a flirt or a livewire will try anything on, someone cold or shy would rather just show you.
 */
export function wearOdds(t: { humor?: number; coldness?: number; flirty?: number; energetic?: number; moody?: number }, closeness: number): number {
  const n = (v: unknown) => Math.max(0, Math.min(10, Number(v) || 0));
  let p = 0.12 + Math.max(0, Math.min(100, closeness)) / 100 * 0.63;
  if (n(t.flirty) >= 7) p += 0.12;
  if (n(t.energetic) >= 7) p += 0.08;
  if (n(t.humor) >= 7) p += 0.05;
  if (n(t.coldness) >= 7) p -= 0.18;
  if (n(t.moody) >= 7) p -= 0.1;
  return Math.max(0.05, Math.min(0.9, p));
}

/** 📸 How often a thank-you comes with a photo: most of the time, not always. */
export const PHOTO_ODDS = 0.7;

/**
 * What the picture is of, when there is one.
 *
 * `wearing` says she has the present ON. When she has, nothing else is described for her to wear:
 * telling the picture she's in the new boots AND her usual white sneakers is how you get a photo of
 * someone holding boots. Whether she has it on at all is `wears` (see wearOdds): someone who hardly
 * knows you holds the boots up to the camera rather than putting them on for you.
 */
export function photoBrief(what: string, kind: "gift" | "money", g: Pick<Gift, "emoji" | "name" | "brand" | "kind"> & { team?: true; theirs?: true } | null, wears = 0.5, roll = Math.random()): { brief: string; wearing: boolean } {
  const hasOn = roll < wears;
  const held = (brief: string) => ({ brief, wearing: false });
  if (kind === "money") return held(`holding up a fan of cash — ${what} in notes — grinning at the camera`);
  // One of yours, or something we don't know: she holds it up. ("a present" reads as "the present".)
  if (!g || g.kind === "mine") return held(`holding up the ${what.replace(/^(?:an?|the)\s+/i, "") || "present"} they've just been sent, pleased with it`);
  // 🏟️ Team gear is whatever team is actually theirs — the one they follow, or the one they play for.
  const team = `their OWN team, the one they follow or play for (from their description: their college side, their city's team, the sport they play), in that team's real colours`;
  if (g.team) return hasOn
    ? { brief: `wearing the team gear they've just been sent — ${team} — showing it off to the camera`, wearing: true }
    : held(`holding up the team gear they've just been sent — ${team} — to the camera, pleased with it`);
  // ☕🍦🥡 A coffee, a pudding, dinner: whatever THIS person actually orders, not a stock answer.
  if (g.theirs) return held(`with the ${g.name} they've just been sent — their OWN usual, the drink or the food THIS person actually orders (from their description, where they live, what they're like), never a stock answer and never tacos unless tacos are genuinely theirs — holding it up to the camera, pleased`);
  // 👗 Something she can wear: on, or held up to the camera — how often depends on who she is and
  // how well she knows you (wearOdds).
  const canWear = ["clothes", "shoes", "jewellery", "bag", "discreet"].includes(g.kind);
  if (canWear && hasOn) return { brief: `wearing the ${g.brand} ${g.name} they've just been sent, showing it off to the camera`, wearing: true };
  return held(`holding up the ${g.brand} ${g.name} they've just been sent${canWear ? ", showing it off to the camera" : ", pleased with it"}`);
}
