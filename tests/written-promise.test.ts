// Run: node --experimental-strip-types tests/written-promise.test.ts
// ⏰ A promise's arguments written out as lines under her words.
import { writtenPromise, cleanReply } from "../app/lib/text.ts";

let bad = 0;
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) bad++; };

const real = `Impatient, huh? Fine. 📱\n\n- local_datetime: 2026-12-05T15:20\n- about: "tell him I'm almost off work"`;
ok(cleanReply(real) === "Impatient, huh? Fine. 📱", "the written-out lines never show");
const p = writtenPromise(real);
ok(!!p && p.local_datetime === "2026-12-05T15:20" && /almost off work/.test(p.about) && !p.about.includes('"'), "…but the promise is read from them");
ok(writtenPromise("I'll text you about it later, about 3?") === null, "ordinary words are left alone");
ok(cleanReply("Talking about: the weather") === "Talking about: the weather", "a sentence with 'about:' mid-line stays");
process.exit(bad ? 1 : 0);
