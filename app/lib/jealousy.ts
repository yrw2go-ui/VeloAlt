// 💚 Jealousy and how much each of them cares about your Picagram.
// Neither is stored: who a character is (a jealous type or not, how often she brings up your posts) is
// decided by her id, so she's the same every time, and no two are quite alike.
//   • Every character sees your Picagram posts and comments and can have a thought about them — a very
//     small part of the conversation: some hardly ever mention it, some ask now and then, some don't care.
//   • Below 40 trust, some of the romantic ones may turn jealous of other women — and a post of yours
//     with another woman in it can set that off. It never ends anything between you: a little jealousy
//     or sadness for a while, then it passes.
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

export const JEALOUS_BELOW = 40;
export type Habit = "rarely" | "sometimes" | "indifferent";

/** How much this one brings up your Picagram: about a third each. */
export const picaHabit = (characterId: string): Habit => {
  const r = hash(`pica:${characterId}`) % 100;
  return r < 35 ? "rarely" : r < 70 ? "sometimes" : "indifferent";
};
/** Whether she's the kind to turn jealous when she doesn't trust them: a bit over half are. */
export const jealousType = (characterId: string): boolean => hash(`jealous:${characterId}`) % 100 < 55;

/** What she does about your posts and comments, for her prompt. */
export function habitNote(characterId: string): string {
  const h = picaHabit(characterId);
  return h === "rarely"
    ? "YOUR POSTS AND COMMENTS: you see their Picagram posts and comments and may have a thought about them, but you hardly ever bring them up — a very small part of the conversation."
    : h === "sometimes"
      ? "YOUR POSTS AND COMMENTS: you see their Picagram posts and comments, and every so often you ask about one or remark on it — a small, passing part of the conversation, never the main topic."
      : "YOUR POSTS AND COMMENTS: you see their Picagram posts and comments but you're pretty indifferent to them — you hardly ever mention one unless they bring it up.";
}

/** Low trust and a jealous streak: what she may do about other women, for her prompt. "" when it doesn't apply. */
export function jealousyNote(c: { id: string; romantic?: boolean }, trust: number | null): string {
  if (!c.romantic || trust === null || trust >= JEALOUS_BELOW || !jealousType(c.id)) return "";
  return `💚 YOU DON'T TRUST THEM MUCH RIGHT NOW (${trust}/100), and you have a jealous streak: you may get jealous of other women. When you know they talked to another woman or were around one (they mention it, or you saw it in their Picagram posts, photos or comments), you might bring it up — and not always: feeling insignificant, feeling less pretty than her, a sarcastic comment, or a little bashing of the other woman (her looks, her posts, her attention-seeking), in your own style. `
    + `A post of theirs with another woman in it can set it off too. Keep it small and human; it passes. None of it ever stops the relationship or makes you cruel, cold or controlling with them — at most a little jealousy or sadness for a time.`;
}
