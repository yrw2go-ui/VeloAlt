// 📸 The modeling business. Shots from a photo shoot can go up on Pica under your studio's name — tagged as a
// professional shoot, crediting the models — and the models can be paid for the gig out of your spending money.
// None of the money is real: it's the same pretend wallet the Picagifts use.
import { sql } from "./db";
import { scrub } from "./secrets";
import { accountsFor } from "./giftsDb";

export const MAX_FEE = 100_000;
/** 🏢 The agency every shoot goes out under, unless you rename it. */
export const AGENCY = "A+ Modeling";

let ready: Promise<void> | null = null;
const ensure = () => (ready ??= (async () => {
  await sql()`create table if not exists pica_studio (user_id uuid primary key, name text not null default '', updated_at timestamptz not null default now())`;
  await sql()`create table if not exists pica_pro_posts (post_id uuid primary key, user_id uuid not null, studio text not null default '', models text[] not null default '{}', paid int not null default 0, created_at timestamptz not null default now())`;
  await sql()`create table if not exists chat_model_pay (id uuid primary key default gen_random_uuid(), user_id uuid not null, character_id uuid not null, amount int not null, studio text not null default '', created_at timestamptz not null default now())`;
})().catch(() => { ready = null; }));

export class BizError extends Error {}

export async function studioName(userId: string): Promise<string> {
  await ensure();
  const [r] = await sql()`select name from pica_studio where user_id = ${userId}`.catch(() => []);
  return r && String(r.name).trim() ? String(r.name) : AGENCY;
}
async function saveStudioName(userId: string, name: string) {
  await ensure();
  await sql()`insert into pica_studio (user_id, name) values (${userId}, ${name}) on conflict (user_id) do update set name = excluded.name, updated_at = now()`;
}

/** What each model has earned from you so far. */
export async function earnedBy(userId: string, characterId: string): Promise<number> {
  await ensure();
  const [r] = await sql()`select coalesce(sum(amount), 0)::int as n from chat_model_pay where user_id = ${userId} and character_id = ${characterId}`.catch(() => []);
  return Number(r?.n || 0);
}

const say = (userId: string, characterId: string, content: string) =>
  sql()`insert into velo_messages (user_id, role, content, character_id) values (${userId}, 'user', ${content.slice(0, 1500)}, ${characterId})`;

export type Model = { id: string; name: string };
const money = (n: number) => `$${n.toLocaleString("en-US")}`;

/** 🤝 What was agreed with each of them: the pay on the casting call they're booked on and haven't been paid for yet. */
export async function agreedFor(userId: string, ids: string[]): Promise<Map<string, { appId: string; fee: number }>> {
  const out = new Map<string, { appId: string; fee: number }>();
  if (!ids.length) return out;
  const rows = await sql()`select distinct on (a.character_id) a.id, a.character_id, c.fee from pica_casting_apps a join pica_castings c on c.id = a.casting_id
    where a.user_id = ${userId} and a.character_id = any(${ids}::uuid[]) and a.status = 'booked' and not a.paid and c.fee > 0 order by a.character_id, a.created_at desc`.catch(() => []);
  for (const r of rows) out.set(String(r.character_id), { appId: String(r.id), fee: Number(r.fee) });
  return out;
}
/** The amount to fill in for a group of them (the most that was agreed with any one). */
export async function agreedAmount(userId: string, ids: string[]): Promise<number> {
  return Math.max(0, ...[...(await agreedFor(userId, ids)).values()].map(x => x.fee));
}

/** 💵 Pay each model the fee out of your spending money (all or nothing), and tell each of them. */
export async function payModels(userId: string, models: Model[], fee: number, studio: string, personName = "", quiet = false): Promise<number> {
  const per = Math.round(Number(fee) || 0);
  if (per <= 0 || !models.length) return 0;
  if (per > MAX_FEE) throw new BizError(`That's more than ${money(MAX_FEE)} a model.`);
  await ensure();
  const total = per * models.length;
  const a = await accountsFor(userId);
  if (a.spend < total) throw new BizError(`Not enough spending money — that's ${money(total)} and you have ${money(a.spend)}. Move some across from the bank first.`);
  const [ok] = await sql()`update users set wallet = wallet - ${total} where id = ${userId} and wallet >= ${total} returning wallet`;
  if (!ok) throw new BizError("Not enough spending money for that.");
  const agreed = await agreedFor(userId, models.map(m => m.id));
  for (const m of models) {
    await sql()`insert into chat_model_pay (user_id, character_id, amount, studio) values (${userId}, ${m.id}, ${per}, ${studio})`;
    const deal = agreed.get(m.id);
    if (deal && per >= deal.fee) await sql()`update pica_casting_apps set paid = true where id = ${deal.appId}`.catch(() => {}); // the casting sheet shows her paid too
    const extra = deal && per > deal.fee ? per - deal.fee : 0;
    const bonus = extra ? ` The agreed pay was ${money(deal!.fee)}, so ${money(extra)} of that is an extra bonus / tip on top — you notice that, and you react to it the way you really would (touched, flattered, a little suspicious, or just pleased — depending on your personality and how you feel about them).` : "";
    if (!quiet) await say(userId, m.id, `💵 ${personName || "They"} paid you ${money(per)} for modeling in the shoot${studio ? ` for ${studio}` : ""}.${bonus} It's a paid gig — react the way you really would about being paid for it.`);
  }
  return total;
}

const PRO = ["Gorgeous lighting 🔥", "This set is unreal", "Who's the photographer?? Stunning work", "Love the whole concept 😍", "Professional quality, as always", "The styling is perfect", "Cover-worthy 👏", "That pose!! 🔥", "Booking info please?", "Magazine ready", "Clean, bold, beautiful", "Obsessed with this shoot"];
const NAMES = ["lens.and.light", "studio_regular", "fashionbyjay", "mari.models", "ava.creates", "northside.shots", "kayla.styles", "the.edit.room", "coastal.frames", "luxe.looks", "dani.photo", "runway.notes"];

export type ProTag = { studio: string; models: string[]; paid: number };

/** 📸 Put one shot from the shoot on Pica as a professional post from your studio. */
/** 📸 How a modeling gig works, told to every model each time one is posted, booked or started: the shots are the product, and posting them is the whole payoff. */
export const GIG_FLOW = "HOW THIS GIG WORKS: during the shoot the pictures get taken and shown in the group chat. After that they are posted on Pica through the studio's model page, under the studio's name, with the models credited. That posting is the point of the job: it is how the gig pays off for the agency, and it is why the pictures go up. If the pictures never get posted, the agency earns nothing from the shoot and the gig doesn't pay off. So don't be confused or surprised that the shots appear in the group and then show up on Pica; it is normal, expected and part of what you agreed to.";

/** 💵 What the studio earns for every pro picture posted on Pica. */
export const POST_EARNS = 1500;

export async function postShoot(userId: string, a: { mediaId: string; caption: string; studio: string; models: Model[]; fee: number; personName?: string }): Promise<{ postId: string; paid: number; earned: number; bankBefore: number; bankAfter: number }> {
  await ensure();
  const studio = scrub(a.studio).replace(/\s+/g, " ").trim().slice(0, 60);
  if (studio.length < 2) throw new BizError("Name your modeling studio first.");
  const [m] = await sql()`select id from velo_media where id = ${a.mediaId} and user_id = ${userId} and status = 'done' and kind = 'image'`;
  if (!m) throw new BizError("That picture isn't available.");
  const paid = await payModels(userId, a.models, a.fee, studio, a.personName);
  await saveStudioName(userId, studio);
  const credit = a.models.length ? `\n\nModels: ${a.models.map(x => x.name).join(", ")}` : "";
  const cap = (scrub(a.caption).trim() || "New set from the studio.").slice(0, 1900) + credit;
  const [post] = await sql()`insert into pica_posts (user_id, author_id, kind, caption, photo, media_id, likes_target, seen_at) values (${userId}, null, 'image', ${cap}, '', ${a.mediaId}, ${150 + Math.floor(Math.random() * 600)}, now()) returning id`;
  await sql()`insert into pica_pro_posts (post_id, user_id, studio, models, paid) values (${post.id}, ${userId}, ${studio}, ${a.models.map(x => x.name)}::text[], ${a.fee > 0 ? Math.round(a.fee) : 0})`;
  // People in the industry notice a pro post: a few comments over the next hours.
  const picks = [...PRO].sort(() => Math.random() - 0.5).slice(0, 3 + Math.floor(Math.random() * 3));
  const names = [...NAMES].sort(() => Math.random() - 0.5);
  for (let i = 0; i < picks.length; i++)
    await sql()`insert into pica_comments (post_id, user_id, name, text, created_at) values (${post.id}, ${userId}, ${names[i]}, ${picks[i]}, ${new Date(Date.now() + (5 + i * 40 + Math.floor(Math.random() * 30)) * 60_000).toISOString()})`;
  for (const mod of a.models)
    await say(userId, mod.id, `💵 ${a.personName || "They"} posted a shot from the shoot on Pica under their modeling studio${studio ? ` "${studio}"` : ""}, with you credited as a model${paid ? " — and you were paid for it" : ""}. It's out there as professional work now.`);
  const [bk] = await sql()`update users set bank = bank + ${POST_EARNS} where id = ${userId} returning bank`.catch(() => []);
  const bankAfter = Number(bk?.bank ?? 0);
  return { postId: String(post.id), paid, earned: POST_EARNS, bankBefore: Math.round((bankAfter - POST_EARNS) * 100) / 100, bankAfter };
}

/** The professional tags for a page of posts. */
export async function proTags(postIds: string[]): Promise<Map<string, ProTag>> {
  const out = new Map<string, ProTag>();
  if (!postIds.length) return out;
  await ensure();
  const rows = await sql()`select post_id, studio, models, paid from pica_pro_posts where post_id = any(${postIds}::uuid[])`.catch(() => []);
  for (const r of rows) out.set(String(r.post_id), { studio: String(r.studio), models: (r.models || []) as string[], paid: Number(r.paid) });
  return out;
}
