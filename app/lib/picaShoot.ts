// 📷 A photoshoot with someone on Picagram (a person who isn't one of your characters): start it, take shots of
// her (they land in the DM thread), pay her for the work, and end it. Money is the same pretend spending money.
import { sql } from "./db";
import { accountsFor } from "./giftsDb";
import { payModels, studioName, BizError } from "./shootBiz";

let ready: Promise<void> | null = null;
const ensure = () => (ready ??= (async () => {
  await sql()`create table if not exists pica_dm_shoots (id uuid primary key default gen_random_uuid(), user_id uuid not null, account_id uuid not null, started_at timestamptz not null default now(), ended_at timestamptz, paid int not null default 0)`;
})().catch(() => { ready = null; }));

export type DmShoot = { shoot: { id: string; paid: number } | null; shots: { mediaId: string; url: string }[]; wallet: number; agreed: number };

/** 🤝 The pay agreed with her on a casting call she's booked on and hasn't been paid for yet. */
async function agreedWith(userId: string, accountId: string): Promise<number> {
  const [r] = await sql()`select c.fee from pica_casting_apps a join pica_castings c on c.id = a.casting_id where a.user_id = ${userId} and a.account_id = ${accountId} and a.status = 'booked' and not a.paid and c.fee > 0 order by a.created_at desc limit 1`.catch(() => []);
  return Number(r?.fee || 0);
}

async function mine(userId: string, accountId: string) {
  const [a] = await sql()`select id, name from pica_accounts where id = ${accountId} and user_id = ${userId} and character_id is null`.catch(() => []);
  if (!a) throw new BizError("That account wasn't found.");
  return a;
}

export async function shootState(userId: string, accountId: string): Promise<DmShoot> {
  await ensure();
  await mine(userId, accountId);
  const [s] = await sql()`select id, started_at, paid from pica_dm_shoots where user_id = ${userId} and account_id = ${accountId} and ended_at is null order by started_at desc limit 1`;
  const wallet = (await accountsFor(userId)).spend;
  const agreed = await agreedWith(userId, accountId);
  if (!s) return { shoot: null, shots: [], wallet, agreed };
  const rows = await sql()`select d.media_id, f.url from pica_dms d join velo_media m on m.id = d.media_id and m.status = 'done' and m.kind = 'image' join velo_files f on f.id = m.file_id
    where d.user_id = ${userId} and d.account_id = ${accountId} and d.role = 'assistant' and d.created_at >= ${s.started_at} order by d.created_at`;
  return { shoot: { id: String(s.id), paid: Number(s.paid) }, shots: rows.map(r => ({ mediaId: String(r.media_id), url: String(r.url) })), wallet, agreed };
}

export async function startShoot(userId: string, accountId: string): Promise<DmShoot> {
  await ensure();
  await mine(userId, accountId);
  const [open] = await sql()`select id from pica_dm_shoots where user_id = ${userId} and account_id = ${accountId} and ended_at is null limit 1`;
  if (!open) await sql()`insert into pica_dm_shoots (user_id, account_id) values (${userId}, ${accountId})`;
  return shootState(userId, accountId);
}

/** 💵 Pay her for the shoot (out of your spending money) — she says thanks in the DM. */
export async function payShoot(userId: string, accountId: string, fee: number, personName: string): Promise<DmShoot> {
  await ensure();
  const a = await mine(userId, accountId);
  const [s] = await sql()`select id from pica_dm_shoots where user_id = ${userId} and account_id = ${accountId} and ended_at is null limit 1`;
  if (!s) throw new BizError("Start the photoshoot first.");
  const per = Math.max(0, Math.round(Number(fee) || 0));
  if (per <= 0) throw new BizError("Enter an amount to pay.");
  const deal = await agreedWith(userId, accountId);
  const total = await payModels(userId, [{ id: String(a.id), name: String(a.name) }], per, await studioName(userId), personName, true);
  await sql()`update pica_dm_shoots set paid = paid + ${total} where id = ${s.id}`;
  // 📣 If she's booked on a casting call and this covers its pay, "view signups" shows her as paid too.
  await sql()`update pica_casting_apps set paid = true where id = (select a.id from pica_casting_apps a join pica_castings c on c.id = a.casting_id
    where a.user_id = ${userId} and a.account_id = ${accountId} and a.status = 'booked' and not a.paid and c.fee > 0 and c.fee <= ${per} order by a.created_at desc limit 1)`.catch(() => {});
  await sql()`insert into pica_dms (user_id, account_id, role, content) values (${userId}, ${accountId}, 'assistant', ${deal && per > deal ? `Got the payment for the shoot — and the extra ${`$${(per - deal).toLocaleString("en-US")}`} on top?? That's a really nice bonus, thank you!! 🙏` : "Got the payment for the shoot — thank you!! 🙏"})`.catch(() => {});
  return shootState(userId, accountId);
}

/** ✅ That's a wrap. */
export async function endShoot(userId: string, accountId: string): Promise<void> {
  await ensure();
  await mine(userId, accountId);
  await sql()`update pica_dm_shoots set ended_at = now() where user_id = ${userId} and account_id = ${accountId} and ended_at is null`;
}

/** 🎬 What she's told while a shoot is on: it's a photoshoot, and what the shots so far are. */
export async function shootNote(userId: string, accountId: string): Promise<string> {
  await ensure();
  const [s] = await sql()`select started_at from pica_dm_shoots where user_id = ${userId} and account_id = ${accountId} and ended_at is null order by started_at desc limit 1`;
  if (!s) return "";
  const rows = await sql()`select m.description from pica_dms d join velo_media m on m.id = d.media_id where d.user_id = ${userId} and d.account_id = ${accountId} and d.role = 'assistant' and d.created_at >= ${s.started_at} order by d.created_at`;
  const shots = rows.map(r => String(r.description || "").replace(/\s+/g, " ").slice(0, 300)).filter(Boolean);
  return `YOU'RE IN THE MIDDLE OF A PHOTOSHOOT: they're photographing you right now. ${shots.length ? `Shots so far: ${shots.map((x, i) => `${i + 1}) ${x}`).join(" ")} If they mention "the shot" or "that photo", they mean the latest one — you know exactly what it is, so don't ask which.` : "No shots yet."} Talk like a model on a shoot.\n\n`;
}
