// Pocket Avatar: a talking face in the browser. Everything runs on the visitor's own device.
//
//   const mara = await createAvatar(document.querySelector('#face'), { character: 'mara' });
//   await mara.speak('Hello! Nice to meet you.');
import PEOPLE from './characters.json';
import VOICES from './speech/voices.json';
import { asset, crew } from './assets';
import type { Brain, Turn } from './brains';
import { credit } from './credit';
import { back, face, opened, packed } from './keep';
import type { Show } from './photo/light';
import { bodyFor } from './bodies';
import { ears, listen, type Ear } from './ear';
import { chipless, missing } from './photo/able';
import { possible } from './photo/pen';
import { own } from './photo/files';
import { PhotoLive } from './photo/live';
import { PhotoAvatar, type Step } from './photo/photo';
import nano_ from './speech/nano.ts?worker&url';
import world_ from './speech/world.ts?worker&url';
import { TEN, TONGUES, tongueOf } from './speech/tongues';
import type { Tell } from './speech/worker';
import { STYLE } from './style';

export { useAssets } from './assets';
export { ARRIVED, onDevice, openAI, persona, server, type Brain, type Turn, type Who } from './brains';
export { extractFacts, mergeNotes, normalizeNote, type Memory, type MemoryTurn } from './memories';
export { missing } from './photo/able';

export type Character = keyof typeof PEOPLE;
export const characters = Object.entries(PEOPLE).map(([id, p]) => ({
  id: id as Character,
  name: p.name,
  voice: p.voice,
  get picture() {
    return asset(`people/${id}-big.jpg`);
  },
}));
/** 41 English voices, and ten in each of 30 more languages: "hi:F1" speaks Hindi. `line` is something to say to try it. */
export const voices = [
  ...Object.entries(VOICES).map(([id, v]) => ({ id, name: v.name, group: v.group, language: 'en', line: v.line })),
  ...Object.entries(TONGUES)
    .filter(([l]) => l !== 'en')
    .flatMap(([language, { line }]) =>
      Object.entries(TEN).map(([v, name]) => ({ id: `${language}:${v}`, name, group: v[0] === 'F' ? 'w' : 'm', language, line })),
    ),
];
/** The languages, by their short names: what they call themselves (own), and their English name, which the brain wants to know (name). */
export const languages = Object.fromEntries(Object.entries(TONGUES).map(([id, { own, name }]) => [id, { own, name }]));

export type Options = {
  /** One of the ready-made invented people, see `characters`. */
  character?: Character;
  /** Or a photo: a file, or an address your page may read. Only of yourself, or of somebody who agreed. */
  photo?: Blob | string;
  /** One of `voices`, or two mixed: "af_heart+am_puck@0.3" has 30 % of the second. It also decides the language: "hi:F1" speaks and understands Hindi. */
  voice?: string;
  /** Hears how far the loading is. */
  progress?: (what: 'face' | 'voice' | 'ears', share: number) => void;
  /** The small round i that says who made this. If you switch it off, give the credit somewhere else, see CREDIT.md. */
  credit?: boolean;
  /** With a photo: a name under which what was worked out about it is kept in this browser, so that it is there at once the next time. */
  keep?: string;
  /** With a photo: what `packed()` gave for it before, so that nothing has to be worked out again. */
  made?: Blob;
  /** With a photo: hears what was worked out, as one file, before anything is shown; the memory for it is then given back. */
  learnt?: (made: Blob) => void;
  /** Uses less memory: no films, and no `packed()`. */
  thrifty?: boolean;
  /** Without a background, on whatever lies behind it on your page. It is not there until `appear()`. */
  clear?: boolean;
  /** With `clear`: only the head, head and shoulders ('bust'), down to the hips, or all there is in the photo. The body breathes and sways a little; who stands puts their weight from one foot to the other. */
  show?: Show;
  /** The words "Made with AI" on the picture. */
  label?: boolean;
  /** Leaves the graphics chip alone although there is one, for a game or a language model: the processor draws, learns photos, saves films and speaks. */
  processor?: boolean;
};
export type State = 'loading' | 'listening' | 'thinking' | 'speaking' | 'ended';
export type Talk = { stop(): void; readonly past: Turn[] };

const wait = (s: number) => new Promise(r => setTimeout(r, s * 1000)),
  PHONE = () => navigator.maxTouchPoints > 1 && matchMedia('(pointer: coarse)').matches;
/** iPhones refuse the microphone on a page that said it only plays, and are silent with the switch on silent if it did not. */
const audioFor = (type: string) => {
  const s = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (s)
    try {
      s.type = type;
    } catch {
      /* It stays as it is. */
    }
};

/** Makes an avatar inside this element, which gives it its size (it is square). Fails if the browser cannot do it: ask `missing()` first. */
export async function createAvatar(host: HTMLElement, options: Options = {}): Promise<Avatar> {
  const why = await missing(false);
  if (why) throw new Error(`This browser cannot run the avatar (${why}). The newest Chrome, Edge or Safari can.`);
  const a = new Avatar(host, options);
  try {
    await a.change(options);
  } catch (e) {
    a.destroy();
    throw e;
  }
  return a;
}

export class Avatar {
  private root: ShadowRoot;
  private still = new Image();
  private label = document.createElement('b');
  private about?: ReturnType<typeof credit>;
  private engine?: PhotoAvatar;
  private live?: PhotoLive;
  private canvas?: HTMLCanvasElement;
  private ctx?: AudioContext;
  private sources: AudioBufferSourceNode[] = [];
  private job = 0;
  private voicer?: Worker;
  private learnt = new Map<string, { done: Promise<void>; ok(): void; no(e: Error): void }>();
  private hear: (t: Tell) => void = () => {};
  private talk?: Talk;
  private watch = 0;
  private turn: Promise<unknown> = Promise.resolve();
  private gone = false;
  private asleep = false;
  voice = 'af_heart';
  /** True while it speaks. */
  speaking = false;

  constructor(
    host: HTMLElement,
    private options: Options,
  ) {
    this.root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    const style = Object.assign(document.createElement('style'), { textContent: STYLE }),
      box = Object.assign(document.createElement('div'), { className: 'box' });
    this.still.alt = '';
    Object.assign(this.label, { textContent: 'Made with AI', className: 'made', hidden: options.label === false });
    if (options.clear) this.still.hidden = true;
    host.classList.toggle('clear', !!options.clear);
    box.append(this.still, this.label);
    if (options.credit !== false) box.append(...(this.about = credit()).parts);
    this.root.replaceChildren(style, box);
    document.addEventListener('visibilitychange', this.seen);
  }
  /** For looking into it: pictures a second and so on. */
  get stats() {
    return this.live?.seen;
  }

  /** Somebody else, or another voice. What is already loaded stays. */
  change({
    character,
    photo,
    voice,
    keep,
    made: given,
    show,
    learnt,
  }: Pick<Options, 'character' | 'photo' | 'voice' | 'keep' | 'made' | 'show' | 'learnt'>): Promise<void> {
    const next = this.turn
      .catch(() => {})
      .then(async () => {
        if (voice) this.voice = voice;
        if (!character && !photo) {
          if (this.live || (!voice && !this.engine)) character = this.live ? undefined : 'mara';
        }
        if (!character && !photo) return;
        this.stop();
        if (character && !(character in PEOPLE)) throw new Error(`There is no character "${character}".`);
        if (character && !voice) this.voice = PEOPLE[character].voice;
        if (show) this.options.show = show;
        const ready =
            character && this.options.clear && (this.options.show === 'half' || this.options.show === 'whole')
              ? await bodyFor(character).catch(e => {
                  throw Object.assign(new Error('The body could not be loaded. Is there a connection?'), { cause: e });
                })
              : undefined,
          from = photo ?? ready?.shot ?? asset(`people/${character}-big.jpg`),
          shot =
            typeof from === 'string'
              ? await fetch(from).then(r => {
                  if (!r.ok) throw new Error(`picture ${r.status}`);
                  return r.blob();
                })
              : from;
        const picture = photo ? await (this.options.clear ? whole(shot) : square(shot)) : shot,
          old = this.still.src;
        this.still.src = URL.createObjectURL(picture);
        if (old.startsWith('blob:')) URL.revokeObjectURL(old);
        await this.still.decode().catch(() => {});
        if (!this.engine) {
          this.engine = new PhotoAvatar((step: Step, share) => {
            if (step === 'load') this.options.progress?.('face', share);
          });
          this.engine.cpu = (!!this.options.processor && possible()) || (await chipless());
          await this.engine.load();
        }
        this.engine.thrifty = !!this.options.thrifty;
        this.engine.clear = this.options.clear ? (this.options.show ?? 'head') : undefined;
        this.engine.shares =
          character && !ready ? () => fetch(asset(`people/${character}-share.webp`)).then(r => (r.ok ? r.blob() : undefined)) : undefined;
        const made = photo
          ? await (given ? opened(given) : keep ? back(keep) : Promise.resolve(undefined)).catch(() => undefined)
          : ready?.made;
        await this.engine.photo(picture, ready ? undefined : character && own(character), undefined, true, made).catch(e => {
          throw (e as Error).message === 'face'
            ? new Error('There is no clear face in this photo. One from the front, in good light, works best.')
            : (e as Error).message === 'two'
              ? new Error('There is more than one person in this photo. Take one with only one person in it, or crop it.')
              : e;
        });
        if (photo && keep && !made && this.engine.made) await face(keep, this.engine.made).catch(console.warn);
        if (learnt && photo && !made && this.engine.made) await packed(this.engine.made).then(learnt, console.warn);
        await this.wake();
      });
    this.turn = next;
    return next;
  }
  /** What was worked out about a photo, as one file (about 7 MB): `made` takes it back. Nothing for the ready-made people. */
  async packed(): Promise<Blob | undefined> {
    await this.turn.catch(() => {});
    return this.engine?.made && packed(this.engine.made);
  }
  private fell = 0;
  private async wake() {
    const live = new PhotoLive(),
      c = document.createElement('canvas'),
      before = [this.live, this.canvas] as const;
    this.engine!.free();
    if (PHONE()) {
      before[0]?.stop();
      before[1]?.remove();
    } // a phone has no memory for two
    c.style.opacity = '0';
    this.still.after(c);
    try {
      await live.start(this.engine!, c, PHONE());
    } catch (e) {
      live.stop();
      c.remove();
      throw e;
    }
    if (this.gone) return live.stop();
    if (this.shown) live.appear(true, 1);
    c.style.opacity = '1';
    before[0]?.stop();
    before[1]?.remove();
    [this.live, this.canvas] = [live, c];
    clearInterval(this.watch);
    this.watch = window.setInterval(() => {
      if (this.live?.gone && !document.hidden && !this.asleep) {
        this.live = undefined;
        if (++this.fell > 1 && this.engine && possible()) this.engine.cpu = true; // the graphics chip gave up twice: the processor goes on
        if (this.fell > 3) return clearInterval(this.watch);
        this.turn = this.turn
          .catch(() => {})
          .then(() => this.wake())
          .catch(console.warn);
      }
    }, 1000);
  }
  /** Nobody looks: no power is used. It wakes by itself. */
  private seen = () => {
    if (document.hidden && !this.speaking && !this.talk && this.live) {
      this.asleep = true;
      this.live.stop();
    } else if (!document.hidden) this.asleep = false;
  };

  /** Says a text, or pieces of one as they come (from a language model, for example). Settles when the last word is spoken. Call it the first time from a click: browsers stay silent before that. */
  async speak(text: string | AsyncIterable<string>, { voice = this.voice }: { voice?: string } = {}): Promise<void> {
    this.stop();
    const id = this.job,
      c = this.sound(),
      pieces =
        typeof text === 'string'
          ? (async function* () {
              yield text;
            })()
          : text;
    this.speaking = true;
    try {
      await Promise.all([this.turn, this.learn(voice)]);
      if (id === this.job) await this.voiced(pieces, voice, id, c);
    } finally {
      if (id === this.job) this.speaking = false;
    }
  }
  /** Speaks a recording: a file, an address, or samples of its own. The lips follow any voice in any language. */
  async play(sound: Blob | ArrayBuffer | string | AudioBuffer): Promise<void> {
    this.stop();
    const id = this.job,
      c = this.sound();
    this.speaking = true;
    try {
      const x = await mono(sound);
      await this.turn;
      const live = this.live;
      if (id !== this.job || !live) return;
      live.speech(x);
      const when = await new Promise<number>(r => {
        live.go(r);
        live.over();
        setTimeout(() => r(0), 6000);
      });
      if (id !== this.job || !when) return;
      const buffer = c.createBuffer(1, x.length, 24000),
        s = new AudioBufferSourceNode(c, { buffer });
      buffer.copyToChannel(x, 0);
      s.connect(c.destination);
      s.start(Math.max(0, moment(c, when)));
      this.sources.push(s);
      for (const end = when + buffer.duration * 1000 + 150; id === this.job && performance.now() < end;) await wait(0.05);
    } finally {
      if (id === this.job) this.speaking = false;
    }
  }
  /** Speaks along with a sound that something else is playing: `piece` (24,000 a second) is heard at `at`, in milliseconds since 1970. Piece after piece, then `followed()`; `stop()` if it was cut off. */
  follow(piece: Float32Array, at: number) {
    this.speaking = true;
    this.live?.follow(piece, at);
  }
  followed() {
    this.speaking = false;
    this.live?.over();
  }
  /** With `clear`: comes together out of nothing, or goes again. Settles when it is there, or gone. */
  async appear(there = true, ms = there ? 900 : 700) {
    await this.turn;
    this.shown = there;
    this.live?.appear(there, ms);
    await wait(ms / 1000);
  }
  private shown = false;
  /** Quiet, right now. */
  stop() {
    this.job++;
    for (const s of this.sources.splice(0)) s.stop();
    this.live?.hush();
    this.voicer?.postMessage({ stop: true });
    this.speaking = false;
  }
  /** Makes an MP4 of it saying this (up to about 15 seconds), faster than it takes to watch. */
  async film(text: string, { voice = this.voice }: { voice?: string } = {}): Promise<Blob> {
    this.stop();
    const id = this.job,
      parts: Float32Array[] = [];
    await Promise.all([this.turn, this.learn(voice)]);
    await new Promise<void>((ok, no) => {
      this.hear = t => {
        if (!('job' in t) || t.job !== id) return;
        if ('failed' in t) no(new Error(t.failed));
        else if ('sound' in t) parts.push(t.sound);
        else if ('end' in t) ok();
      };
      this.voicer!.postMessage({ say: text, voice, job: id });
    });
    const all = new Float32Array(parts.reduce((a, p) => a + p.length, 0));
    parts.reduce((at, p) => (all.set(p, at), at + p.length), 0);
    this.live?.stop();
    this.asleep = true;
    try {
      return await this.engine!.say(all, 24000);
    } finally {
      this.asleep = false;
    }
  }

  /** A conversation by voice: it listens, asks the brain and speaks the answer; it can be interrupted. Call it from a click, the browser then asks for the microphone. */
  async converse({
    brain,
    greeting,
    past: prior = [],
    state = () => {},
    heard = () => {},
    said = () => {},
  }: {
    brain: Brain;
    greeting?: string;
    past?: Turn[];
    state?: (s: State) => void;
    heard?: (words: string) => void;
    said?: (words: string) => void;
  }): Promise<Talk> {
    this.talk?.stop();
    this.stop();
    state('loading');
    audioFor('play-and-record');
    const early = new AudioContext(),
      from = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    let c = new AudioContext(); // a phone changes its way to the loudspeaker when the microphone opens
    void c.resume().catch(() => {});
    for (let i = 0; i < 12 && c.state !== 'running'; i++) await wait(0.05);
    if (c.state === 'running') void early.close();
    else {
      void c.close();
      c = early;
      await c.resume();
    }
    void this.ctx?.close().catch(() => {});
    this.ctx = c;
    const past: Turn[] = [...prior];
    let on = true,
      ear: Ear | undefined,
      thinking: AbortController | undefined,
      own_ = '',
      echoes = 0,
      echo = false,
      able = 0;
    const words = (t: string) => t.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
    const talk: Talk = {
      past,
      stop: () => {
        if (!on) return;
        on = false;
        thinking?.abort();
        this.stop();
        ear?.stop();
        for (const t of from.getTracks()) t.stop();
        audioFor('playback');
        if (this.talk === talk) this.talk = undefined;
        state('ended');
      },
    };
    this.talk = talk;
    try {
      await new Promise<void>((ok, no) =>
        ears(
          part => {
            able = part;
            this.options.progress?.('ears', part);
            if (part === 1) ok();
          },
          why => no(new Error(why)),
          tongueOf(this.voice),
        ),
      );
      await Promise.all([this.turn, this.learn(this.voice)]);
      if (!on) return talk;
      const answer = async (q: string) => {
        const stop = (thinking = new AbortController()),
          say = said,
          me = this;
        let a = '';
        state('thinking');
        this.live?.react('think');
        heard(q);
        async function* lines() {
          const out = await brain(q, past, stop.signal);
          for await (const l of typeof out === 'string' ? [out] : out) {
            if (stop.signal.aborted) return;
            if (thinking === stop) {
              thinking = undefined;
              state('speaking');
            }
            a += (a && ' ') + l;
            own_ = a;
            say(a);
            yield l;
          }
        }
        try {
          await me.speak(lines());
        } catch (e) {
          if (!stop.signal.aborted) console.warn(e);
        }
        if (thinking === stop) thinking = undefined;
        if (a) past.push({ q, a });
        if (on && !this.speaking && !thinking) state('listening');
      };
      ear = await listen(c, from, {
        bar: () => (able < 1 ? 0 : this.speaking && !thinking ? (echo ? 0 : 2.5) : 1),
        loud: () => {},
        start: () => {
          thinking?.abort();
          thinking = undefined;
          if (this.speaking) this.stop();
          this.live?.react('listen');
          state('listening');
        },
        pause: () => this.live?.react('nod'),
        real: w => {
          // somebody else, or only the avatar itself out of the loudspeaker
          const mine = new Set(words(own_)),
            l = words(w);
          if (!l.length) return false;
          const other = l.filter(x => !mine.has(x)).length > 0.4 * l.length;
          if (!other && ++echoes > 2) echo = true;
          return other;
        },
        failed: why => console.warn('ears', why),
        words: w => {
          if (!on) return;
          if (w) void answer(w);
          else {
            this.live?.react('rest');
            state('listening');
          }
        },
      });
      if (!on) {
        ear.stop();
        return talk;
      }
      if (greeting) {
        own_ = greeting;
        state('speaking');
        said(greeting);
        await this.speak(greeting);
      }
      if (on && !this.speaking && !thinking) state('listening');
    } catch (e) {
      talk.stop();
      throw e;
    }
    return talk;
  }
  /** Takes everything away again and frees the memory. */
  destroy() {
    this.gone = true;
    this.talk?.stop();
    this.stop();
    clearInterval(this.watch);
    document.removeEventListener('visibilitychange', this.seen);
    this.about?.remove();
    this.live?.stop();
    this.engine?.free();
    this.voicer?.terminate();
    void this.ctx?.close().catch(() => {});
    this.root.replaceChildren();
  }

  /** The way to the loudspeaker. */
  private sound() {
    if (!this.talk) audioFor('playback');
    const c = (this.ctx ??= new AudioContext());
    void c.resume().catch(() => {});
    return c;
  }
  private far = false;
  private learn(voice: string): Promise<void> {
    const before = this.learnt.get(voice);
    if (before) return before.done;
    const far = tongueOf(voice) !== 'en';
    if (this.voicer && far !== this.far) {
      this.voicer.terminate(); // one voice engine at a time: memory
      this.voicer = undefined;
      this.learnt.clear();
    }
    if (!this.voicer) {
      this.far = far;
      const w = (this.voicer = crew(far ? world_ : nano_)),
        fail = (why: string) => {
          for (const l of this.learnt.values()) l.no(new Error(why));
          this.learnt.clear();
          this.voicer?.terminate();
          this.voicer = undefined;
        };
      if (far && this.options.processor) w.postMessage({ spare: true });
      w.onmessage = ({ data }: MessageEvent<Tell>) => {
        if ('share' in data) this.options.progress?.('voice', data.share);
        else if ('voice' in data) this.learnt.get(data.voice)?.ok();
        else if ('failed' in data && data.job === undefined) fail(data.failed);
        else this.hear(data);
      };
      w.onerror = e => {
        this.hear({ failed: e.message || 'voice', job: this.job });
        fail(e.message || 'voice');
      };
    }
    let ok = () => {},
      no = (_: Error) => {};
    const done = new Promise<void>((a, b) => {
      ok = a;
      no = b;
    });
    done.catch(() => {});
    this.learnt.set(voice, { done, ok, no });
    this.voicer.postMessage({ voice, known: new Float32Array(0) });
    return done;
  }
  /** Speaks the pieces, each as soon as it is there; the lips begin with the sound. */
  private voiced(pieces: AsyncIterable<string>, voice: string, id: number, c: AudioContext) {
    const live = this.live;
    if (!live) return Promise.reject(new Error('The face is not there.'));
    const held: Float32Array[] = [];
    let made = 0,
      due = 0,
      began = 0,
      at = 0,
      asked = false,
      started = false,
      ended = false;
    return new Promise<void>((ok, no) => {
      const gone = setInterval(() => {
          if (id !== this.job) end();
        }, 80),
        end = () => {
          clearInterval(gone);
          ok();
        };
      const last = () => {
        live.over();
        setTimeout(end, Math.max(0, at - c.currentTime) * 1000 + 150);
      };
      const put = (x: Float32Array) => {
        const buffer = c.createBuffer(1, x.length, 24000),
          s = new AudioBufferSourceNode(c, { buffer }),
          soon = c.currentTime + 0.03;
        buffer.copyToChannel(x as Float32Array<ArrayBuffer>, 0);
        s.connect(c.destination);
        if (started) {
          if (at < soon) live.pause(soon - at);
          live.speech(x);
        }
        at = Math.max(at, soon);
        s.start(at);
        at += buffer.duration;
        this.sources.push(s);
      };
      const go = () => {
        if (asked) return;
        asked = true;
        if (!held.length) return end();
        let begun = false;
        const start = (when: number) => {
          if (begun || id !== this.job) return;
          begun = true;
          at = moment(c, when);
          for (const x of held.splice(0)) put(x);
          started = true;
          if (ended) last();
        };
        // A face that does not answer must not keep the voice back.
        setTimeout(() => {
          if (begun || id !== this.job) return;
          live.hush();
          start(performance.now() + 60);
        }, 8000);
        live.go(start);
        if (ended) live.over();
      };
      this.hear = t => {
        if (id !== this.job || !('job' in t) || t.job !== id) return;
        if ('failed' in t) {
          clearInterval(gone);
          return no(new Error(t.failed));
        }
        if ('sound' in t) {
          const x = t.sound,
            rate = (made += x.length / 24000) / ((performance.now() - began) / 1000);
          if (started) return put(x);
          live.speech(x);
          held.push(x);
          if (made < 0.8 + due * Math.max(0, 1.08 - rate) && made < due) return; // a slow device makes some first
          return go();
        }
        if ('end' in t) {
          ended = true;
          if (started) last();
          else go();
        }
      };
      void (async () => {
        for await (const piece of pieces) {
          if (id !== this.job) return;
          began ||= performance.now();
          due += piece.length / 15;
          this.voicer!.postMessage({ say: piece, voice, job: id, more: true });
        }
        if (id === this.job) this.voicer!.postMessage({ say: '', voice, job: id });
      })().catch(e => {
        clearInterval(gone);
        no(e as Error);
      });
    });
  }
}

/** The time in the sound of a moment on the page. What the browser says about it is not believed when it is far off. */
function moment(c: AudioContext, when: number) {
  const plain = c.currentTime + (when - performance.now()) / 1000,
    o = c.getOutputTimestamp(),
    told = o.performanceTime ? o.contextTime! + (when - o.performanceTime) / 1000 : plain;
  return Math.abs(told - plain) < 0.5 ? told : plain;
}
/** 24 kHz, one channel. */
async function mono(from: Blob | ArrayBuffer | string | AudioBuffer) {
  const heard =
    from instanceof AudioBuffer
      ? from
      : await new OfflineAudioContext(1, 1, 24000).decodeAudioData(
          await (typeof from === 'string'
            ? fetch(from).then(r => {
                if (!r.ok) throw new Error(`sound ${r.status}`);
                return r.arrayBuffer();
              })
            : from instanceof ArrayBuffer
              ? from.slice(0)
              : from.arrayBuffer()),
        );
  const c = new OfflineAudioContext(1, Math.ceil(heard.duration * 24000), 24000),
    s = new AudioBufferSourceNode(c, { buffer: heard });
  s.connect(c.destination);
  s.start();
  return (await c.startRendering()).getChannelData(0).slice() as Float32Array<ArrayBuffer>;
}
/** All of a photo, not too big, and without what a camera writes into it: without a background, who is in it may be shown down to the feet. */
async function whole(from: Blob): Promise<Blob> {
  const shot = await createImageBitmap(from),
    k = Math.min(1, 1920 / Math.max(shot.width, shot.height)),
    c = document.createElement('canvas');
  if (Math.min(shot.width, shot.height) < 256) throw new Error('This picture is too small, it needs 256 pixels or more.');
  c.width = Math.round(shot.width * k);
  c.height = Math.round(shot.height * k);
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(shot, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('picture'))), 'image/jpeg', 0.95));
}
/** A photo as the engine likes it: square, not too big, and without what a camera writes into it (place, time). */
async function square(from: Blob): Promise<Blob> {
  const shot = await createImageBitmap(from),
    side = Math.min(shot.width, shot.height),
    c = document.createElement('canvas');
  if (side < 256) throw new Error('This picture is too small, it needs 256 pixels or more.');
  c.width = c.height = Math.min(1280, side);
  c.getContext('2d')!.drawImage(
    shot,
    (shot.width - side) / 2,
    shot.height > shot.width ? (shot.height - side) * 0.3 : 0,
    side,
    side,
    0,
    0,
    c.width,
    c.height,
  );
  return new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('picture'))), 'image/jpeg', 0.92));
}
