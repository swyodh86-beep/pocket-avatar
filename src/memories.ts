// Persistent per-avatar memories: remembers personal facts and recent conversation turns across visits, stored privately in IndexedDB.
export type MemoryTurn = { q: string; a: string };
export type Memory = {
  id: string;
  notes: string[];
  turns: MemoryTurn[];
  at: number;
};

export const MAX_NOTES = 25;
export const MAX_TURNS = 12;

/** Words after "I'm / I am" or a first name that are conjunctions, pronouns, or temporary states rather than a person's name. */
const NOT_NAMES = new Set(
  [
    'a', 'an', 'the', 'and', 'or', 'but', 'so', 'because', 'since', 'while', 'when', 'where', 'who', 'that', 'which',
    'i', 'im', "i'm", 'my', 'me', 'we', 'us', 'you', 'your', 'yours', 'he', 'she', 'they', 'it', 'this', 'these',
    'very', 'really', 'pretty', 'quite', 'just', 'still', 'also', 'too', 'not', 'never', 'today', 'now', 'tonight',
    'here', 'there', 'back', 'home', 'away', 'out', 'in', 'up', 'down', 'on', 'off', 'online', 'offline', 'around',
    'good', 'great', 'fine', 'okay', 'ok', 'well', 'alright', 'bad', 'sad', 'happy', 'glad', 'mad', 'angry',
    'tired', 'sleepy', 'exhausted', 'bored', 'busy', 'free', 'ready', 'done', 'finished', 'late', 'early',
    'hungry', 'thirsty', 'full', 'sick', 'ill', 'cold', 'hot', 'warm', 'cool', 'new', 'old', 'young', 'sure',
    'sorry', 'afraid', 'scared', 'worried', 'nervous', 'excited', 'curious', 'confused', 'lost', 'stuck', 'lucky',
    'going', 'doing', 'trying', 'looking', 'watching', 'listening', 'talking', 'speaking', 'asking', 'telling',
    'working', 'playing', 'making', 'building', 'learning', 'studying', 'reading', 'writing', 'eating', 'drinking',
    'wearing', 'holding', 'showing', 'sitting', 'standing', 'walking', 'running', 'driving', 'flying', 'traveling',
    'thinking', 'wondering', 'hoping', 'wishing', 'feeling', 'having', 'getting', 'taking', 'coming', 'leaving',
    'from', 'at', 'with', 'into', 'about', 'for', 'like',
  ],
);

const clean = (s: string) =>
  s
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[,;:.!?\-\s]+|[,;:.!?\-\s]+$/g, '')
    .slice(0, 140)
    .trim();

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Trim trailing clauses like "and what about you" so extracted facts stay crisp. */
const trimClause = (s: string) =>
  clean(
    s
      .split(/\b(?:and what about|what about you|how about you|right now|today because|so what|do you)\b|[.!?]/i)[0] ?? s,
  );

/** Normalizes a manually typed note into a clean memory line. */
export function normalizeNote(raw: string): string {
  const s = clean(raw);
  if (!s) return '';
  const fromSpeech = extractFacts(s);
  if (fromSpeech.length === 1 && s.length < 70) return fromSpeech[0];
  return cap(s);
}

/** Extracts crisp, reliable personal facts about the visitor from what they said out loud, without LLM hallucination. */
export function extractFacts(said: string): string[] {
  const text = said.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  if (!text || text.length < 4) return [];
  const out: string[] = [];

  // Split into clauses on sentence boundaries
  const parts = text
    .split(/(?<=[.!?])\s+|\s+—\s+/)
    .map(p => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    const isQuestion = /\?$/.test(part) || /^(what|who|where|when|why|how|can|could|would|will|do|does|did|are|is|am|have|has)\b/i.test(part);

    // 1. Explicit "remember (that) ..." / "don't forget (that) ..."
    const rem = /\b(?:please\s+)?(?:remember|don't forget|do not forget|keep in mind)\s+(?:that\s+)?(.{3,120})/i.exec(part);
    if (rem) {
      const fact = clean(
        rem[1]
          .replace(/\bmy\b/gi, "visitor's")
          .replace(/\bi am\b|\bi'm\b/gi, 'visitor is')
          .replace(/\bi\b/gi, 'visitor'),
      );
      if (fact.length >= 4) out.push(cap(fact));
      continue;
    }

    if (isQuestion) continue;

    // 2. Visitor's name: "My name is Sam", "Call me Sam", "I'm Sam"
    const explicitName = /\b(?:my name is|my name's|people call me|(?:please\s+)?call me)\s+([A-ZÀ-ÖØ-Þa-zà-öø-ÿ][A-ZÀ-ÖØ-Þa-zà-öø-ÿ'-]{1,22})(?:\s+([A-ZÀ-ÖØ-Þa-zà-öø-ÿ][A-ZÀ-ÖØ-Þa-zà-öø-ÿ'-]{1,22}))?(?=$|[,.!?\s])/i.exec(
      part,
    );
    if (explicitName) {
      const first = explicitName[1],
        second = explicitName[2];
      if (!NOT_NAMES.has(first.toLowerCase())) {
        const hasLast = second && /^[A-ZÀ-ÖØ-Þ]/.test(second) && !NOT_NAMES.has(second.toLowerCase());
        const full = hasLast ? `${cap(first)} ${cap(second)}` : cap(first);
        out.push(`Visitor's name is ${full}`);
      }
    } else {
      const imName = /^(?:hi[,!\s]+|hey[,!\s]+|hello[,!\s]+)?(?:i am|i'm)\s+([A-Z][a-z'-]{1,20})(?=$|[,.!]| and\b)/i.exec(part);
      if (imName && !NOT_NAMES.has(imName[1].toLowerCase()) && !/^\d/.test(imName[1])) {
        out.push(`Visitor's name is ${cap(imName[1])}`);
      }
    }

    // 3. Age / Birthday
    const age = /\b(?:i am|i'm)\s+(\d{1,2})\s+years?\s+old\b/i.exec(part);
    if (age && +age[1] >= 4 && +age[1] <= 115) out.push(`Age: ${age[1]} years old`);
    const bday = /\bmy birthday is\s+(?:on\s+)?([A-Za-z0-9 ,]{3,32})/i.exec(part);
    if (bday) {
      const v = trimClause(bday[1]);
      if (v) out.push(`Birthday is ${v}`);
    }

    // 4. Location / Hometown
    const live = /\b(?:i live in|i'm living in|i am living in|i moved to)\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ .,'-]{2,45})/i.exec(part);
    if (live) {
      const v = trimClause(live[1]);
      if (v && !/^(a|the|my|this|that)\b/i.test(v)) out.push(`Lives in ${v}`);
    }
    const from = /\b(?:i am from|i'm from|i come from)\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ .,'-]{2,45})/i.exec(part);
    if (from) {
      const v = trimClause(from[1]);
      if (v && !/^(here|there)\b/i.test(v)) out.push(`From ${v}`);
    }

    // 5. Work / School / Role
    const work = /\b(?:i work as|i'm working as|i work at|i work for|my job is)\s+(.{3,55})/i.exec(part);
    if (work) {
      const v = trimClause(work[1]);
      if (v) out.push(`Works ${/^(a|an)\b/i.test(v) ? `as ${v}` : v}`);
    }
    const role = /\b(?:i am|i'm)\s+(a|an)\s+([a-z][a-z -]{2,36}?(?:teacher|engineer|developer|designer|nurse|doctor|student|artist|writer|musician|driver|chef|cook|parent|mom|dad|gamer|mechanic|builder|carpenter|retired|vet|pilot|farmer|photographer))\b/i.exec(
      part,
    );
    if (role) out.push(`Is ${role[1].toLowerCase()} ${clean(role[2])}`);

    // 6. Pets & Family
    const petNamed = /\bmy\s+(dog|cat|puppy|kitten|pet|bird|horse|rabbit|hamster|wife|husband|partner|son|daughter|brother|sister|kid)(?:'s name)?\s+(?:is|is named|is called)\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'-]{1,24})/i.exec(
      part,
    );
    if (petNamed && !NOT_NAMES.has(petNamed[2].toLowerCase())) {
      out.push(`Visitor's ${petNamed[1].toLowerCase()} is ${cap(petNamed[2])}`);
    }
    const havePet = /\bi have\s+(a|an|two|three|four|\d+)\s+([a-z ]{2,25}?(?:dogs?|cats?|kids?|children|sons?|daughters?|brothers?|sisters?|pets?))(?:\s+(?:named|called)\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' and,-]{1,30}))?/i.exec(
      part,
    );
    if (havePet) {
      const named = havePet[3] ? ` named ${trimClause(havePet[3])}` : '';
      out.push(`Has ${havePet[1]} ${clean(havePet[2])}${named}`);
    }

    // 7. Favorites, Likes, Dislikes & Allergies
    const fav = /\bmy favou?rite\s+([a-z ]{2,24})\s+is\s+(.{2,50})/i.exec(part);
    if (fav) {
      const what = clean(fav[1]),
        val = trimClause(fav[2]);
      if (what && val) out.push(`Favorite ${what} is ${val}`);
    }
    const love = /\bi\s+(?:really\s+|absolutely\s+)?(love|like|enjoy|hate|dislike|can't stand)\s+(.{3,55})/i.exec(part);
    if (love) {
      const verb = love[1].toLowerCase(),
        obj = trimClause(love[2]);
      if (obj && !/^(you|it|this|that|talking to you|to ask|when that)\b/i.test(obj)) {
        const tag = verb === 'hate' || verb === 'dislike' || verb === "can't stand" ? 'Dislikes' : verb === 'love' ? 'Loves' : 'Likes';
        out.push(`${tag} ${obj}`);
      }
    }
    const allergy = /\b(?:i am|i'm)\s+allergic to\s+(.{2,45})/i.exec(part);
    if (allergy) {
      const v = trimClause(allergy[1]);
      if (v) out.push(`Allergic to ${v}`);
    }
  }

  return [...new Set(out)];
}

/** Slot key so updated single-valued facts (like name, age, birthday, or a specific favorite) replace older ones cleanly. */
function slotOf(note: string): string | undefined {
  const l = note.toLowerCase();
  if (l.startsWith("visitor's name is ")) return 'name';
  if (l.startsWith('age: ')) return 'age';
  if (l.startsWith('birthday is ')) return 'birthday';
  if (l.startsWith('lives in ')) return 'lives';
  if (l.startsWith('from ')) return 'from';
  const fav = /^favorite ([a-z ]+) is /.exec(l);
  if (fav) return `fav:${fav[1].trim()}`;
  const rel = /^visitor's (wife|husband|partner|dog|cat) is /.exec(l);
  if (rel) return `rel:${rel[1]}`;
  return undefined;
}

/** Merges new memory notes into an existing list, deduplicating and updating single-slot facts. */
export function mergeNotes(existing: string[], incoming: string[]): { notes: string[]; changed: boolean } {
  if (!incoming.length) return { notes: existing, changed: false };
  const next = [...existing];
  let changed = false;

  for (const raw of incoming) {
    const note = clean(raw);
    if (!note) continue;
    const lower = note.toLowerCase();
    if (next.some(x => x.toLowerCase() === lower)) continue;

    const slot = slotOf(note);
    if (slot) {
      const idx = next.findIndex(x => slotOf(x) === slot);
      if (idx >= 0) {
        next[idx] = note;
        changed = true;
        continue;
      }
    }
    next.push(note);
    changed = true;
  }

  if (next.length > MAX_NOTES) {
    // Keep the visitor's name if present, plus the newest notes
    const nameIdx = next.findIndex(x => slotOf(x) === 'name');
    const nameNote = nameIdx >= 0 ? next[nameIdx] : undefined;
    const trimmed = next.slice(-MAX_NOTES);
    if (nameNote && !trimmed.includes(nameNote)) trimmed[0] = nameNote;
    return { notes: trimmed, changed: true };
  }

  return { notes: next, changed };
}
