// Where the answers of a conversation come from. A brain is any function that gives text for text; here are three ready ones.
import { able, begin, end, say } from './brain/brain';
import { fill, MODELS, whole, type Kind } from './brain/stock';
import { care, rules, seeing, seen, shown, sum } from './brain/words';
export type Turn = { q: string; a: string };
/** said: what the visitor said; past: the last turns; stop: they began to speak again. Give lines as they come, the avatar speaks each at once. */
export type Brain = (said: string, past: Turn[], stop: AbortSignal) => AsyncIterable<string> | Promise<string> | string;

/** Who the avatar is. role: a personality in a few sentences, "You are Captain Brine, a grumpy pirate who secretly loves knitting." */
/** language: the English name of the language it answers in, such as 'Hindi'; English if there is none. she: whether it is a woman; many languages say things differently then. memories: facts remembered about the visitor across talks. */
export type Who = { name?: string; role?: string; language?: string; she?: boolean; memories?: string[] };
/** Say this to a brain and it says hello as whoever it is. */
export const ARRIVED =
  '(The visitor has just arrived. Greet them warmly in one or two spoken sentences, as who you are, using what you remember if you have talked before.)';
/** The instructions for a language model that is to be somebody. */
export const persona = ({ name, role, language, she, memories }: Who = {}) =>
  `You are ${name || 'a talking avatar'}. You are talking out loud with somebody. Answer naturally in two or three short spoken sentences. No lists, no emoji, no markup, no stage directions.${
    role
      ? `\nThis is who you are:\n"""\n${role.replace(/"{3,}/g, '"').slice(0, 600)}\n"""\nBe exactly that in every answer: its name, its way of talking, its moods, what it knows and cares about. Invent fitting details freely and never step out of it to be a polite assistant.`
      : ''
  }${
    memories?.length
      ? `\nThings you remember about this visitor from your talks (bring in naturally when relevant, never recite as a list): ${memories.slice(0, 25).join('; ')}.`
      : ''
  }
Whoever you are: always be on the side of the person you talk to, who may be a child. Never insult, mock or scare them, even if your part is to be mean; then you are only funny about it. Nothing sexual, hateful or dangerous. You are an AI and say so when somebody seriously asks. If someone may be in danger, answer with care and tell them to call their local emergency number.${
    language
      ? `\nThey speak ${language} and hear you through a ${language} voice. Answer only in ${language}, in its usual script, the way a native speaker really talks to a friend. Write numbers as ${language} words.${she === undefined ? '' : ` You are a ${she ? 'woman' : 'man'}: where ${language} has forms for that, use them when you speak of yourself.`}`
      : ''
  }`;

/** Your own small answer service, such as brain/worker.mjs: takes {name, role, said, past}, streams back plain text, one sentence per line. */
export const server = (url: string, who: string | Who = {}): Brain =>
  async function* (said, past, stop) {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Me', ...(typeof who === 'string' ? { name: who } : who), said, past: past.slice(-8) }),
      signal: stop,
    });
    if (!r.ok) throw new Error(`brain ${r.status}`);
    let rest = '';
    for await (const part of texts(r)) {
      const l = (rest + part).split('\n');
      rest = l.pop()!;
      for (const x of l) if (x.trim()) yield x.trim();
    }
    if (rest.trim()) yield rest.trim();
  };

/** Anything that speaks the OpenAI chat format: Ollama, LM Studio, llama.cpp, vLLM, OpenRouter, OpenAI. A key given here can be read by every visitor: use it for local models, and brain/worker.mjs for the rest. */
export const openAI = ({
  url,
  model,
  key,
  name,
  role,
  language,
  she,
  memories,
  rules = persona({ name, role, language, she, memories }),
}: { url: string; model: string; key?: string; rules?: string } & Who): Brain =>
  async function* (said, past, stop) {
    const messages = [
      { role: 'system', content: rules },
      ...past.slice(-10).flatMap(t => [
        { role: 'user', content: t.q },
        { role: 'assistant', content: t.a },
      ]),
      { role: 'user', content: said },
    ];
    const r = await fetch(`${url.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ model, messages, stream: true, max_tokens: 260 }),
      signal: stop,
    });
    if (!r.ok) throw new Error(`brain ${r.status}`);
    let raw = '',
      text = '';
    for await (const part of texts(r)) {
      const l = (raw + part).split('\n');
      raw = l.pop()!;
      for (const x of l)
        if (x.startsWith('data: {'))
          text += (JSON.parse(x.slice(6)) as { choices?: { delta?: { content?: string } }[] }).choices?.[0]?.delta?.content ?? '';
      for (let m; (m = /^([\s\S]*?[.!?…]["”)]?)\s+/.exec(text)); text = text.slice(m[0].length)) if (m[1].trim()) yield m[1].trim();
    }
    if (text.trim()) yield text.trim();
  };

/** Thinks on the visitor's own device, with no server at all. The model (0.3 GB to 1.6 GB) is downloaded once and kept in their
 *  browser; begin with a click that says so, and wait for `load` before the talk. Needs WebGPU: `ready()` tells whether it can run here.
 *  look: what the camera shows this moment, if the visitor switched one on; the picture stays on the device. */
export function onDevice({
  big = false,
  kind: chosen,
  look,
  ...who
}: { big?: boolean; kind?: Kind; look?: () => Promise<ImageBitmap | undefined> } & Who = {}) {
  const kind: Kind = chosen ?? (big ? 'big' : 'small');
  const brain: Brain = async function* (said, past, stop) {
    const hello = said === ARRIVED,
      fixed = hello ? undefined : (care(said) ?? sum(said));
    if (fixed) return void (yield fixed);
    await begin(kind);
    const picture = !hello && look && seeing(said) ? await look() : undefined;
    let first = true;
    for await (const line of say(
      {
        system: rules(who, !!picture),
        past: past.slice(kind === 'small' ? -6 : -8),
        said: hello ? 'Say hello to me warmly in one or two short sentences, as who you are.' : picture ? shown(said) : said,
        look: picture,
      },
      stop,
    )) {
      const l = picture ? seen(line, first) : line;
      if (l) yield l;
      first = false;
    }
  };
  return Object.assign(brain, {
    /** Can this browser run it, and is it downloaded already? */
    ready: async () => ({ able: await able(), here: await whole(kind) }),
    /** Downloads what is missing and starts it. A broken download goes on where it stopped. */
    async load(share: (part: number) => void = () => {}, stop: AbortSignal = new AbortController().signal) {
      if (!(await able())) throw new Error('This browser cannot run a language model: it has no WebGPU with 16-bit numbers.');
      await fill(kind, bytes => share(bytes / MODELS[kind].size), stop);
      await begin(kind);
    },
    /** Gives its memory back; the download stays. */
    end,
  });
}

async function* texts(r: Response) {
  const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
  for (let part; !(part = await reader.read()).done;) yield part.value;
}
