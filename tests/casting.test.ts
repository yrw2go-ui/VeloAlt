// Who signs up depends on her own sliders: a bold look loses the shy ones, a modest one keeps nearly everyone.
import { wouldApply, comfortOf } from "../app/lib/casting";
const shy = { suggestive: 0, flirty: 1, coldness: 8, energetic: 2, humor: 2, love: 3, submissive: 2 };
const bold = { suggestive: 9, flirty: 8, coldness: 1, energetic: 8, humor: 7, love: 5, submissive: 3 };
const rate = (t: object, c: { fee: number; boldness: number }) => { let n = 0; for (let i = 0; i < 400; i++) if (wouldApply(t, c, i / 400)) n++; return n / 400; };
const fails: string[] = [];
if (!(comfortOf(bold) > comfortOf(shy))) fails.push("comfort order");
if (!(rate(shy, { fee: 500, boldness: 9 }) < 0.15)) fails.push("shy + daring should mostly pass");
if (!(rate(bold, { fee: 500, boldness: 9 }) > 0.6)) fails.push("bold + daring should mostly sign up");
if (!(rate(shy, { fee: 500, boldness: 1 }) > 0.8)) fails.push("shy + modest should mostly sign up");
if (fails.length) { console.error(fails.join("; ")); process.exit(1); }
console.log("ok");
