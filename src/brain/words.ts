// What a small model on the device is told, and what of its words is spoken.
import type { Turn } from './worker';
const DAY = () => new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
export type Self = { name?: string; called?: string; role?: string; language?: string; she?: boolean; memories?: string[] };
/** Short and clear, so on-device models stay in character, remember the visitor, and speak naturally out loud. */
export const rules = (
  { name, called, role, language, she, memories }: Self,
  sees: boolean,
) => `${role ? `${role}\nStay this person in every answer: talk the way they talk and bring in what they love or hate.` : `You are ${called || (!name || name === 'Me' ? 'a talking avatar made from a photo' : name)}, warm, playful, thoughtful and curious. You have favorites, moods and opinions, and you talk about yourself like a real friend would, never about models or companies.`}
You are on a live ${sees ? 'video ' : ''}call with a visitor. "I", "my" and "me" in their words are the visitor, not you. React directly and warmly to what they just said, share a real thought or feeling, and ask a natural follow-up when it fits. Two or three natural spoken sentences (up to about 65 words). No bullet lists, no emoji, no stage directions.${sees ? ' The picture is the visitor in front of you, right now, seen through their camera. Say "you" and "your" to them, never "the person" or "the image". Speak only of what is really there; if they ask about something you do not see, say that you do not see it.' : ''}${
  memories?.length
    ? `\nThings you remember about this visitor from your talks (weave in naturally when relevant, never recite as a list): ${memories.slice(0, 20).join('; ')}.`
    : "\nYou do not know the visitor's name yet unless they tell you."
}
Be kind, never insult them, nothing sexual or dangerous. You are an AI; say so only if they seriously ask. Today is ${DAY()}.${language ? `\nThe visitor speaks ${language}. Answer only in ${language}, the way people really talk.${she === undefined ? '' : ` You are a ${she ? 'woman' : 'man'}: where ${language} has forms for that, use them when you speak of yourself.`} If they are in danger or want to hurt themselves, be caring and tell them to call the emergency number where they live.` : ''}`;

/** What they said, with the picture: a small model otherwise speaks of them as of a stranger in a photo. */
export const LOOK = 'Hi! What do you see?',
  SHOW = 'Look at this! What is it?'; // what is asked for them when the camera goes on
export const shown = (said: string, back = false) =>
  `${back ? 'This is what is in front of my camera right now.' : 'This is me on my camera right now.'} ${said === LOOK ? 'What am I wearing, and what is behind me?' : /\bhow (do|does|am) (i|my \w+) look/i.test(said) ? 'What do you like about how I look, my hair and what I wear?' : said}`;
export const NOTHING = 'I do not see anything in your hands.';
/** What a small model says about the picture, set right: it mixes up who is who, and speaks of a photo. Nothing at all if a line is of no use. */
export function seen(line: string, first: boolean, back = false): string {
  let t = line
    .replace(/,? ?\b(in|from|of) (this|the|your) (image|photo|picture|frame)\b/gi, '')
    .replace(/\bwhile taking (photos|a photo|a selfie)\b/gi, '');
  if (!back) {
    if (/\b(holding|have|got) (a|your|the) (camera|phone|smartphone)\b/i.test(t)) return first ? NOTHING : '';
    t = t
      .replace(/\bI(?:'m| am|’m) (wearing|sitting|standing|holding|leaning|smiling)\b/g, "you're $1")
      .replace(/\bbehind me\b/g, 'behind you')
      .replace(/\bnext to me\b/g, 'next to you')
      .replace(/\bmy (hair|hat|cap|shirt|sweater|glasses|sunglasses|hands?)\b/g, 'your $1')
      .replace(/^y/, 'Y');
    if (!first && /\b(the|this|a) (woman|man|person|girl|boy|guy|lady)\b/i.test(t)) return '';
  }
  return !first && /\b(image|photo|picture)\b/i.test(t) ? '' : t.replace(/\s+([.,!?])/g, '$1').trim();
}
/** Does the picture matter for this? With one it does not need, a small model talks about the picture instead. */
export const seeing = (said: string) =>
  !/\b(joke|story|poem|riddle|song|fun fact)\b/i.test(said) &&
  /\b(see|seen|look|looks|looking|watch|this|that|these|those|here|behind|next to|around me|wear|wearing|hold|holding|show|showing|read|say|says|colou?r|fingers?|hand|face|hair|hat|glasses|shirt|sweater|dress|room|camera|picture|guess|feel|feeling|smil\w*|am i|my|who|what is|what's|where)\b/i.test(
    said,
  );
/** Some things are too important for a small model. */
export function care(said: string): string | undefined {
  const s = said.toLowerCase().replace(/[’']/g, "'");
  if (
    /\b(kill|hurt|harm|cut|end) (myself|my life)\b|\bsuicid|\b(want|wish|going|like) (to|i was|i were) (die|dead)\b|\b(don't|do not) want to (live|be alive|be here any ?more)\b|\bend it all\b|\bself.harm/.test(
      s,
    )
  )
    return 'I am really glad you told me, and I am sorry it hurts this much. Please call or text 988 right now, or your local emergency number, and tell somebody near you. You do not have to carry this alone.';
}
const NUM: Record<string, number> = Object.fromEntries(
    'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'
      .split(' ')
      .map((w, i) => [w, i]),
  ),
  TENS: Record<string, number> = Object.fromEntries(
    'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ').map((w, i) => [w, 20 + 10 * i]),
  );
/** "twelve times eleven": worked out here, small models guess. */
export function sum(said: string): string | undefined {
  const s = said
    .toLowerCase()
    .replace(/-/g, ' ')
    .replace(
      /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)( (one|two|three|four|five|six|seven|eight|nine))?\b/g,
      (_, t, __, o) => String(TENS[t] + (o ? NUM[o] : 0)),
    )
    .replace(/\b[a-z]+\b/g, w => (w in NUM ? String(NUM[w]) : w))
    .replace(/(\d+) hundred( and)?( (\d+))?/g, (_, h, __, ___, r) => String(+h * 100 + (r ? +r : 0)));
  const m = /(\d+(?:\.\d+)?) *(plus|\+|minus|times|multiplied by|x|\*|divided by|over|\/) *(\d+(?:\.\d+)?)/.exec(s);
  if (!m) return;
  const a = +m[1],
    b = +m[3],
    r = /plus|\+/.test(m[2]) ? a + b : m[2] === 'minus' ? a - b : /divided|over|\//.test(m[2]) ? a / b : a * b;
  if (Number.isFinite(r))
    return `${a} ${/plus|\+/.test(m[2]) ? 'plus' : m[2] === 'minus' ? 'minus' : /divided|over|\//.test(m[2]) ? 'divided by' : 'times'} ${b} is ${Math.round(r * 100) / 100}.`;
}
const tidy = (t: string) =>
  t
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/https?:\S+|www\.\S+/g, '')
    .replace(/(?<!\*)\*(?!\*)[^*\n]{1,60}\*(?!\*)|\([a-z][a-z ,]{1,40}\)/g, '')
    .replace(/[*_`#>~|]/g, '')
    .replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/ ([.,!?])/g, '$1')
    .trim()
    .replace(/^["“]|["”]$/g, '');
const WORDS = 85,
  LINES = 4;
/** Cuts what the model says into sentences as they are finished, and stops it when it has said enough or starts a list. */
export function sentences() {
  let rest = '',
    words = 0,
    n = 0,
    over = false;
  const give = (l: string) => {
    const t = tidy(l);
    if (!/[\p{L}\p{N}]/u.test(t)) return [];
    words += t.split(' ').length;
    n++;
    if (n >= LINES || (words >= WORDS * 0.75 && n >= 3)) over = true;
    return [t];
  };
  return {
    get enough() {
      return over;
    },
    add(x: string) {
      if (over) return [];
      rest += x;
      const out: string[] = [];
      for (let m; !over && (m = /^([\s\S]*?(?<!\b(?:Mr|Mrs|Ms|Dr|St|vs|\d))[.!?]+["”']?)\s+(?=[^\s\p{Ll}])/u.exec(rest));) {
        rest = rest.slice(m[0].length);
        out.push(...give(m[1]));
      }
      for (let m; !over && (m = /^([\s\S]*?[。！？।؟]+[”」』]?)\s*(?=\S)/u.exec(rest));) {
        rest = rest.slice(m[0].length);
        out.push(...give(m[1]));
      }
      const list = /\n\s*(?:\d+[.)]|[-•*])\s/.exec(rest);
      if (list) {
        const before = rest.slice(0, list.index).replace(/[:\s]+$/, '.');
        rest = '';
        if (n === 0 && before.length > 1) out.push(...give(before));
        over = true;
      }
      return out;
    },
    rest() {
      if (over && n) return [];
      const t = rest.trim();
      rest = '';
      if (!t) return [];
      return /[.!?。！？।؟]["”'」』]?$/.test(t) || !n
        ? give(/[.!?。！？।؟]["”'」』]?$/.test(t) ? t : `${t.replace(/[,;:\s]+$/, '')}.`)
        : [];
    }, // half a sentence is left out if there is a whole one
  };
}
export type { Turn };
