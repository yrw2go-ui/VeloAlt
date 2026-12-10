// 👀 Words that point her at a Picagram post. Kept apart from picaLook.ts so it can be tested without a database.

/** Is this message sending her to a post? ("did you see my post", "look at my pica", "go check out Mia's new pic") */
export const pointsAtPost = (text: string) =>
  /\b(pica(gram)?|posts?|posted|story|stories)\b/i.test(text) && /\b(see|saw|seen|look|looked|check|checked|view|watch|open|read|tell me what you think|what do you think|thoughts)\b/i.test(text)
  || /\b(my|her|his|their|\w+'s)\s+(new|latest|last|recent)\s+(pic|photo|post|picture)\b/i.test(text);
