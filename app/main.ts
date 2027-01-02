// Talking avatars: ready-made invented people speak live in the browser (their mouths are mixed from a small video, see face2d.js).
// A visitor's own photo is turned into a talking video by ampixa-talkinghead, an existing photo model, on the visitor's own device (photo/photo.ts).
import { liveFace, signs, type Mouths } from '../src/face2d';
import { bodyFor } from '../src/bodies';
import { createAudioLipsync, type AudioLipsync } from '../src/lipsync/audio';
import type { VoiceModel } from '../src/lipsync/follow';
import type { Ask, Tell } from '../src/speech/worker';
import * as keep from '../src/keep';
import { extractFacts, MAX_TURNS, mergeNotes, normalizeNote, type Memory } from '../src/memories';
import * as device from '../src/speech/device';
import * as tempo from '../src/pace';
import { colour } from '../src/speech/match';
import * as own_brain from '../src/brain/brain';
import { choice as minds } from '../src/brain/choice';
import { care, LOOK, NOTHING, rules, seeing, seen, SHOW, shown, sum } from '../src/brain/words';
import { FILES as NANO } from '../src/speech/nano/files';
import { deafen, ears, listen, record, type Ear } from '../src/ear';
import CAST from '../src/characters.json';
import { asset, crew, runtime } from '../src/assets';
import { ARRIVED, openAI, server, type Brain, type Who } from '../src/brains';
import { route as direct, type Decision } from '../src/director';
import { credit } from '../src/credit';
import speaking_ from '../src/speech/worker.ts?worker&url';
import nano_ from '../src/speech/nano.ts?worker&url';
import world_ from '../src/speech/world.ts?worker&url';
import { TEN, TONGUES, tongueOf } from '../src/speech/tongues';
import READY from '../src/speech/voices.json';
import type { PhotoAvatar, Step } from '../src/photo/photo';
import type { PhotoLive } from '../src/photo/live';
import type { Show } from '../src/photo/light';
import { css, GROUNDS, paint, place, shadow, type Ground } from '../src/scene';
declare const __BUILD__: string;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const news = $('news'),
  sheet = document.querySelector<HTMLElement>('.sheet')!,
  base = import.meta.env.BASE_URL;
const tell = (text = '') => {
  if (news.textContent !== text) news.textContent = text;
};
const wait = (s: number) => new Promise(r => setTimeout(r, s * 1000));

/** Per-turn latency, kept rolling (last 20) so "laggy" becomes numbers: route, brain first line, face ready, first sound. */
type TurnLatency = {
  at: number;
  route: string;
  confidence?: number;
  brainFirstMs?: number;
  faceReadyMs?: number;
  firstSoundMs?: number;
  gaps?: number;
};
const LATENCY_KEY = 'mara-latency';
const latencyLog = (): TurnLatency[] => {
  try {
    const l = JSON.parse(localStorage.getItem(LATENCY_KEY) ?? '[]') as TurnLatency[];
    return Array.isArray(l) ? l : [];
  } catch {
    return [];
  }
};
const recordLatency = (turn: TurnLatency) => {
  try {
    localStorage.setItem(LATENCY_KEY, JSON.stringify([...latencyLog(), turn].slice(-20)));
  } catch {
    /* It works without. */
  }
};

// The four steps.
const tabs = [...document.querySelectorAll<HTMLButtonElement>('.steps [role=tab]')];
function step(id: string, focus = false) {
  for (const t of tabs) {
    const on = t.getAttribute('aria-controls') === id;
    t.ariaSelected = String(on);
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute('aria-controls')!).hidden = !on;
    if (on && focus) t.focus();
  }
  $('scroll').scrollTop = 0;
}
for (const t of tabs) {
  t.onclick = () => step(t.getAttribute('aria-controls')!);
  t.onkeydown = e => {
    const to = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (to) step(tabs.at((tabs.indexOf(t) + to) % tabs.length)!.getAttribute('aria-controls')!, true);
  };
}
/** Buttons of which one is chosen. */
function choice(at: HTMLElement, all: { id: string; label: string; draw(b: HTMLButtonElement): void }[], chosen: (id: string) => void) {
  const made = all.map(({ id, label, draw }) => {
    const b = Object.assign(document.createElement('button'), {
      type: 'button',
      role: 'radio',
      title: label,
      ariaLabel: label,
      onclick: () => chosen(id),
    });
    b.dataset.id = id;
    draw(b);
    return b;
  });
  at.replaceChildren(...made);
  return (id: string) => {
    for (const b of made) b.ariaChecked = String(b.dataset.id === id);
  };
}

const PEOPLE: Record<string, { name: string; voice: string; box?: [number, number] }> = CAST as never;
/** The hello of a talk. */
export const GREET = 'Hi there! What would you like to talk about?';
/** People made here from a photo, and voices copied here, have names of their own that begin like this. */
const isMe = (id: string) => id.startsWith('me-'),
  isOwn = (id: string) => id.startsWith('own-');
/** Where the answers come from: set when the page is built (VITE_BRAIN, the address of brain/worker.mjs), or by the visitor in "Answers". */
type Choice = { url: string; model?: string; key?: string };
const CHOICE = 'avatar-brain',
  chosen = (): Choice | undefined => {
    try {
      const c = JSON.parse(localStorage.getItem(CHOICE) ?? 'null') as Choice | null;
      if (c?.url) return c;
    } catch {
      /* None. */
    }
    return import.meta.env.VITE_BRAIN ? { url: import.meta.env.VITE_BRAIN as string } : undefined;
  };
const brain = (who: Who): Brain | undefined => {
  const c = chosen();
  return c && (c.model ? openAI({ ...who, url: c.url, model: c.model, key: c.key }) : server(c.url, who));
};

/** Safari refuses the microphone, without asking, on a page that said it only plays. */
const audioFor = (type: 'playback' | 'play-and-record') => {
  const s = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (s)
    try {
      s.type = type;
    } catch {
      /* It stays as it is. */
    }
};
/** Asks for the camera or the microphone; if that fails, says what to press. */
async function open(want: MediaStreamConstraints): Promise<MediaStream | string> {
  const what = want.video ? 'camera' : 'microphone',
    phone = /iPhone|iPad|Android/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent)),
    safari = /Safari/.test(navigator.userAgent) && !/Chrome|CriOS|FxiOS|EdgiOS|GSA|FBAN|FBAV|Instagram/.test(navigator.userAgent);
  if (!navigator.mediaDevices?.getUserMedia)
    return `This app cannot use the ${what}. Open it in ${phone ? 'Safari or Chrome' : 'your browser'}.`;
  if (want.audio) audioFor('play-and-record');
  try {
    return await navigator.mediaDevices.getUserMedia(want);
  } catch (e) {
    const { name } = e as Error;
    console.warn(what, name, (e as Error).message);
    if (/NotFound|Overconstrained/.test(name)) return `No ${what} found on this device.`;
    if (/NotReadable|Abort/.test(name)) return `Another app is using the ${what}. Close it and press the button again.`;
    if (name === 'NotAllowedError')
      return !safari
        ? `The ${what} is not allowed yet. Try again and choose Allow. If no question comes: tap the icon left of the address, switch the ${what} on, then try again.`
        : phone
          ? `The ${what} is not allowed yet. Try again and choose Allow. If no question comes: tap the icon left of the address, then the three dots, then Website Settings, and set ${what === 'camera' ? 'Camera' : 'Microphone'} to Allow. Then try again.`
          : `The ${what} is not allowed yet. Try again and choose Allow. If no question comes: in the menu bar choose Safari, Settings for This Website, and set ${what === 'camera' ? 'Camera' : 'Microphone'} to Allow. Then try again.`;
    return `The ${what} did not start. Reload the page and press the button again.`;
  }
}

async function main() {
  const canvas = $<HTMLCanvasElement>('stage'),
    loop = $<HTMLVideoElement>('loop'),
    still = $<HTMLImageElement>('still'),
    made = $<HTMLVideoElement>('made');
  const quietly = Object.assign(document.createElement('video'), {
    crossOrigin: 'anonymous', // a page with the headers for several cores (README) refuses what comes from elsewhere without it
    id: 'quietly',
    muted: true,
    loop: true,
    playsInline: true,
    hidden: true,
  });
  quietly.setAttribute('aria-hidden', 'true');
  still.after(quietly);
  const camera = $<HTMLButtonElement>('camera'),
    photo = $<HTMLButtonElement>('photo'),
    file = $<HTMLInputElement>('file'),
    save = $<HTMLButtonElement>('save');
  const face = liveFace(canvas, loop);
  if (!face) return tell('This browser cannot show the avatars. A newer one can.');
  let who_ = 'mara',
    picture: string | undefined; // picture: the photo of whoever of one's own is on the screen
  let mine_: keep.Person[] = [],
    owns: keep.Voice[] = [];
  const memories_ = new Map<string, Memory>(),
    memOf = (id = who_): Memory => memories_.get(id) ?? { id, notes: [], turns: [], at: 0 },
    hasMemory = (id: string) => {
      const m = memories_.get(id);
      return !!(m && (m.notes.length || m.turns.length));
    };
  const me_ = (id = who_) => mine_.find(p => p.id === id);
  const ROLES = 'avatar-roles',
    roles_: Record<string, keep.Role> = (() => {
      try {
        return JSON.parse(localStorage.getItem(ROLES) ?? '{}') as Record<string, keep.Role>;
      } catch {
        return {};
      }
    })();
  const mouths = (): Mouths | null => {
    const d = device.heard();
    if (d) return d.sounds.length ? face.mouth(face.plan(d.sounds), d.now) : null;
    if (!lips || !speaking || alive) return null;
    const { now, phones } = lips.heard();
    return phones.length ? face.mouth(face.plan(signs(phones)), now) : null;
  };
  let wide = false; // everybody is shown, not only the first few
  const FEW = 6;
  function people() {
    // Where the full face cannot run, only the first six have a simple mouth.
    const FIRST = 5,
      all = [
        ...mine_.map(p => p.id),
        ...Object.entries(PEOPLE)
          .filter(([, p]) => good || !asked_ || p.box)
          .map(([id]) => id),
      ],
      n = Math.min(mine_.length, FIRST) + FEW,
      few = wide || all.length <= n + 1 ? all : [...mine_.slice(0, FIRST).map(p => p.id), ...all.slice(mine_.length, mine_.length + FEW)];
    if (few !== all && !few.includes(who_)) few[isMe(who_) ? Math.min(mine_.length, FIRST) - 1 : few.length - 1] = who_;
    const face_ = (src: string) =>
        Object.assign(new Image(), { crossOrigin: 'anonymous', src, alt: '', decoding: 'async', draggable: false }),
      thumb = (id: string) => face_(me_(id)?.small ?? asset(`people/${id}.jpg`)),
      before = $('people').children.length;
    choice(
      $('people'),
      few.map(id => ({
        id,
        label: me_(id)?.name ?? PEOPLE[id].name,
        draw: (b: HTMLButtonElement) => {
          b.append(thumb(id), me_(id)?.name ?? PEOPLE[id].name);
          if (role_(id).role || hasMemory(id)) b.dataset.role = '';
          if (isMe(id)) mineToo(b);
        },
      })),
      id => {
        $('mine').hidden = true;
        void pick(id);
      },
    )(who_);
    const own_ = Object.assign(document.createElement('button'), {
      type: 'button',
      className: 'own',
      ariaExpanded: String(!$('mine').hidden),
      innerHTML:
        '<span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l1.5-2.5h7L17 8h3v11H4zM12 10.200v6M9 13.200h6"/></svg></span>',
      onclick: () => {
        $('mine').hidden = !$('mine').hidden;
        people();
        if (!$('mine').hidden) $('scroll').scrollTop = 0;
      },
    });
    own_.append(mine_.length ? 'New photo' : 'Your photo');
    $('people').prepend(own_);
    if (all.length > n + 1) {
      const more = Object.assign(document.createElement('button'), {
        type: 'button',
        className: 'all',
        ariaExpanded: String(wide),
        onclick: () => {
          wide = !wide;
          people();
          $('people').querySelector<HTMLElement>('.all')!.focus({ preventScroll: true });
          if (!wide) $('people').scrollIntoView({ block: 'nearest' });
        },
      });
      const rest_ = all.filter(x => !few.includes(x)),
        four = document.createElement('span');
      if (wide) four.append(...all.slice(0, 4).map(thumb));
      else four.append(...rest_.slice(0, 4).map(thumb));
      more.append(
        four,
        Object.assign(document.createElement('b'), { textContent: wide ? '−' : `+${rest_.length}` }),
        wide ? 'Fewer' : 'Show all',
      );
      $('people').append(more);
    }
    noted();
    const now = $('people').children;
    for (let i = 0; i < now.length; i++) {
      const at = i - (wide && before && before < now.length ? before - 1 : 0);
      if (before === now.length || at < 0) (now[i] as HTMLElement).style.animation = 'none';
      else (now[i] as HTMLElement).style.setProperty('--i', String(at));
    }
  }
  // How much of them is seen, and what is behind them. One choice for everybody, kept in this browser.
  type Size = 'head' | 'half' | 'whole';
  const VIEW = 'avatar-view',
    SIZES: Record<Size, string> = { head: 'Headshot', half: 'Half body', whole: 'Full body' },
    show_ = document.querySelector<HTMLElement>('.show')!,
    ground = $('ground'),
    shade = $('shade'),
    fits = matchMedia('(max-width: 759px)'),
    inside = document.documentElement.classList.contains('in'),
    pics = new Map<string, string>(); // pictures of one's own people, by their name in the store
  let size: Size = 'head',
    chose = false,
    behind = 'photo',
    ownGround: Blob | undefined;
  try {
    const v = JSON.parse(localStorage.getItem(VIEW) ?? '{}') as { size?: Size; behind?: string };
    if (!inside && v.size && v.size in SIZES) {
      size = v.size;
      chose = true;
    }
    if (!inside && v.behind) behind = v.behind;
  } catch {
    /* As it comes. */
  }
  const viewed = () => {
    try {
      localStorage.setItem(VIEW, JSON.stringify({ size: chose ? size : undefined, behind }));
    } catch {
      /* Only for this visit. */
    }
  };
  /** How much there is to show of somebody: a photo of one's own may end below the shoulders. */
  const sizeOf = (id = who_): Size => {
    const most = isMe(id) ? (me_(id)?.body ?? 'head') : 'whole';
    return size === 'head' || most === 'head' ? 'head' : most === 'half' ? 'half' : size;
  };
  /** How the face engine is to draw them; nothing: the headshot as it was taken. */
  const mode = (id = who_): Show | undefined => {
    if (!good || inside) return;
    const s = sizeOf(id);
    return s !== 'head' ? s : behind === 'photo' ? undefined : 'bust';
  };
  /** What has to be learnt for that. Half and all of somebody come from the same photo. */
  const kind = (id = who_) => {
    const m = mode(id);
    return m === 'half' || m === 'whole' ? 'body' : (m ?? '');
  };
  /** A picture of one's own from the store, as an address. */
  async function pic(key: string) {
    const there = pics.get(key);
    if (there) return there;
    const b = await keep.photo(key).catch(() => undefined);
    if (!b) return;
    const u = pics.get(key) ?? URL.createObjectURL(b);
    pics.set(key, u);
    return u;
  }
  const forget = (id: string) => {
    for (const [k, u] of pics)
      if (k.startsWith(`${id}/`)) {
        URL.revokeObjectURL(u);
        pics.delete(k);
      }
  };
  let standing: Show | undefined; // how they stand there now: cut out, or nothing for a photo as it was taken
  /** Everything that belongs in the picture before somebody moves, loaded; what comes back puts it there. */
  async function staged(id: string): Promise<() => void> {
    const m = mode(id);
    let as = m,
      src: string | undefined;
    if (!isMe(id)) src = asset(m ? `people/${id}-${m}.webp` : `people/${id}-big.jpg`);
    else if (m) {
      src = await pic(`${id}/${m}`);
      if (!src) {
        as = undefined; // not cut out yet: until then the photo itself
        src = m === 'bust' ? undefined : await pic(`${id}/body`);
      }
    }
    src ??= picture!;
    const there = await Object.assign(new Image(), { crossOrigin: 'anonymous', src })
      .decode()
      .then(
        () => true,
        () => false,
      );
    if (!there && as) {
      as = undefined; // without a connection, and never seen before
      src = isMe(id) ? picture! : asset(`people/${id}-big.jpg`);
    }
    const wall = as && (await wallOf(id));
    return () => {
      standing = as;
      still.src = src;
      still.classList.toggle('tall', !as && src !== picture && isMe(id)); // the whole photo: the head is at its top
      still.style.opacity = as && alive ? '0' : '1';
      show_.classList.toggle('cut', !!as);
      if (as && cutting) uncut();
      ground.style.background = wall ?? '';
      void still.decode().then(lay, lay);
      lay();
    };
  }
  const chosenGround = (): Ground => GROUNDS.find(g => g.id === behind) ?? { id: 'own', name: 'Your picture' };
  /** What is behind them, for the page. */
  async function wallOf(id: string) {
    const g = chosenGround();
    if (g.inner) return css(g);
    const u =
      g.id === 'own'
        ? await pic('ground')
        : g.id === 'photo'
          ? isMe(id)
            ? await pic(`${id}/room`)
            : asset(`people/${id}-room.jpg`)
          : undefined;
    if (u)
      await Object.assign(new Image(), { crossOrigin: 'anonymous', src: u })
        .decode()
        .catch(() => {});
    return u ? `center / cover no-repeat url("${u}")` : 'none';
  }
  /** Puts them where they belong: head and shoulders on the lower edge, a whole person with their feet on the floor. */
  function lay() {
    const live_ = document.getElementById('alive'),
      narrow = fits.matches,
      over = narrow && standing !== 'bust' && !document.documentElement.classList.contains('low') ? 34 : 0, // the title is up there
      box =
        standing && still.naturalWidth
          ? place(standing, still.naturalWidth, still.naturalHeight, show_.clientWidth, show_.clientHeight - (narrow ? 26 : 0) - over)
          : undefined;
    if (box) box[1] += over;
    const put = (e: HTMLElement | null, b?: readonly number[]) => {
      if (e) ['left', 'top', 'width', 'height'].forEach((k, i) => e.style.setProperty(k, b ? `${b[i].toFixed(1)}px` : ''));
    };
    put(still, box);
    put(live_, box);
    shade.hidden = !box || standing !== 'whole' || behind === 'off' || behind === 'green';
    put(shade, box && shadow(box));
  }
  new ResizeObserver(() => requestAnimationFrame(lay)).observe(show_);
  /** The same background for a video. */
  async function painted(w: number, h: number) {
    const e = await ready_!,
      c = new OffscreenCanvas(w, h),
      m = e.clear!,
      f = e.frame!,
      at = place(m, f.w, f.h, w, h),
      g = chosenGround(),
      u = g.inner
        ? undefined
        : g.id === 'own'
          ? await pic('ground')
          : g.id === 'photo'
            ? isMe(who_)
              ? await pic(`${who_}/room`)
              : asset(`people/${who_}-room.jpg`)
            : undefined,
      img = u ? await createImageBitmap(await (await fetch(u)).blob()).catch(() => undefined) : undefined;
    paint(c.getContext('2d')!, w, h, g, img, m === 'whole' ? at : undefined);
    return { ground: c.transferToImageBitmap(), at };
  }
  let sizes_: ((id: string) => void) | undefined, grounds_: ((id: string) => void) | undefined;
  /** Draws the choices, and says what somebody's photo does not have. */
  function views() {
    $('view').hidden = inside || !good;
    if ($('view').hidden) return;
    sizes_ ??= choice(
      $('sizes'),
      Object.entries(SIZES).map(([id, label]) => ({ id, label, draw: b => (b.textContent = label) })),
      id => {
        chose = true;
        look({ size: id as Size });
      },
    );
    grounds_ ??= choice(
      $('grounds'),
      [...GROUNDS.slice(0, 2), { id: 'own', name: 'Your own picture' } as Ground, ...GROUNDS.slice(2)].map(g => ({
        id: g.id,
        label: g.name,
        draw: b => {
          if (g.inner) b.style.background = css(g);
          else
            b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${
              {
                photo: 'M4 6h16v12H4zM4 16l5-5 4 4 3-3 4 4M15.500 9.500h.01',
                off: 'M6 18 18 6M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17Z',
                own: 'M12 6v12M6 12h12',
              }[g.id]
            }"/></svg>`;
        },
      })),
      id => {
        if (id === 'own' && (!ownGround || behind === 'own')) return $('ground-file').click(); // again: another one
        look({ behind: id });
      },
    );
    sizes_(size);
    grounds_(behind);
    $('ground-say').lastElementChild!.textContent = chosenGround().name;
    const own_ = $('grounds').querySelector<HTMLElement>('[data-id=own]')!;
    if (ownGround) void pic('ground').then(u => u && (own_.style.background = `center / cover url("${u}")`));
    else own_.style.background = '';
    own_.classList.toggle('has', !!ownGround);
    const note = $('view-note'),
      less = isMe(who_) && size !== sizeOf();
    note.hidden = !less && behind !== 'off';
    if (less) {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Add a photo', onclick: () => another() });
      note.replaceChildren(
        `This photo of ${me_()?.name ?? 'yours'} ${sizeOf() === 'half' ? 'ends above the feet' : 'shows only head and shoulders'}. For ${size === 'whole' ? 'full' : 'half'} body, add one that shows ${size === 'whole' ? 'you from head to toe' : 'you down to the hips'}. `,
        b,
      );
    } else
      note.textContent = 'A video cannot be see-through, so it gets a dark background. Green screen can be cut out later in any video app.';
  }
  let looked = 0;
  /** Another size or another background, at once. */
  function look(to: { size?: Size; behind?: string }, keep_ = true) {
    const was = mode();
    if (to.size) size = to.size;
    if (to.behind) behind = to.behind;
    if (keep_) viewed();
    views();
    const mine = ++looked;
    if (mode() !== was) {
      if (cutting) uncut();
      if (speaking) quiet();
      rest();
      made.pause();
      made.hidden = true;
      label.hidden = true;
      quietly.hidden = true;
      quietly.pause();
    }
    filmed();
    void staged(who_).then(put => {
      if (mine !== looked) return;
      put();
      if (mode() !== was) stirs();
    });
  }
  let cutting = '';
  const CUT = () => `Cutting ${isPlainName(me_()?.name) ? 'you' : me_()!.name} out of the photo…`,
    isPlainName = (n?: string) => !n || /^(me|you)$/i.test(n);
  /** Somebody of one's own who was never without their background: it is cut out now, and that is to be seen. */
  async function cut(id: string, m: Show) {
    const key = `${id}/${m}`,
      here = () => cutting === key;
    if (here() || speaking) return;
    cutting = key;
    show_.classList.add('cutting');
    load.hidden = false;
    load.removeAttribute('value');
    tell(CUT());
    let why = '';
    try {
      await wake();
      if (here() && who_ === id && mode() === m && !standing) (await staged(id))();
    } catch (e) {
      console.warn('cut', e);
      why = 'The background did not come off this time. Pick it once more, or try another photo.';
    }
    if (here()) uncut(why);
  }
  function uncut(why = '') {
    cutting = '';
    show_.classList.remove('cutting');
    load.hidden = true;
    tell(why);
  }
  /** Who stands there breathes as soon as the face engine is there; a headshot as it was taken has its quiet film for that. */
  function stirs() {
    const id = who_;
    if (weak && mode() && isMe(id) && !standing)
      tell('This phone ran short of memory last time. Reload the page, then pick the background again.');
    if (weak || asking) return;
    void asked.then(async () => {
      if (id !== who_) return;
      if (!mode() && !isMe(id)) {
        quietly.src = asset(`people/${id}-idle.mp4`);
        quietly.onplaying = () => {
          if (who_ === id && good && !mode()) quietly.hidden = false;
        };
        void quietly.play().catch(() => {});
        if (engine) void facing().catch(() => {});
        return;
      }
      const m = mode();
      if (m && isMe(id) && !standing && !alive && (navigator.userActivation?.hasBeenActive ?? true)) return cut(id, m);
      if (!engine && (phone || !(await (await import('../src/photo/files')).kept()))) return;
      if (id !== who_ || speaking) return;
      if (mode()) await (isMe(id) ? wake() : rouse()).catch(e => console.warn('stirs', e));
      else void facing().catch(() => {});
    });
  }
  const groundFile = $<HTMLInputElement>('ground-file');
  groundFile.onchange = async () => {
    const f = groundFile.files?.[0];
    groundFile.value = '';
    if (!f) return;
    try {
      const shot = await createImageBitmap(f),
        k = Math.min(1, 1920 / Math.max(shot.width, shot.height)),
        c = new OffscreenCanvas(Math.round(shot.width * k), Math.round(shot.height * k));
      c.getContext('2d')!.drawImage(shot, 0, 0, c.width, c.height);
      ownGround = await c.convertToBlob({ type: 'image/jpeg', quality: 0.88 });
    } catch {
      return tell('This picture cannot be opened here. A JPEG works.');
    }
    const old = pics.get('ground');
    if (old) URL.revokeObjectURL(old);
    pics.set('ground', URL.createObjectURL(ownGround));
    await keep.picture('ground', ownGround).catch(full);
    look({ behind: 'own' });
  };
  /** A second photo of somebody of one's own, with more of them in it. */
  let more_: string | undefined;
  function another() {
    more_ = who_;
    makeRoom();
    file.value = '';
    file.click();
  }
  /** Where the head is in a photo and how far down it goes. The first time this loads 10 MB; if it does not work the middle is taken. */
  async function framed(shot: ImageBitmap) {
    if (!good) return;
    tell('Looking at your photo…');
    try {
      return await Promise.race([import('../src/photo/frame').then(m => m.frame(shot)), wait(45).then(() => undefined)]);
    } catch (e) {
      console.warn('frame', e);
    } finally {
      tell();
    }
  }
  /** The whole photo, for half and full body. */
  async function bodily(id: string, shot: ImageBitmap) {
    const k = Math.min(1, 1920 / Math.max(shot.width, shot.height)),
      c = document.createElement('canvas');
    c.width = Math.round(shot.width * k);
    c.height = Math.round(shot.height * k);
    c.getContext('2d')!.drawImage(shot, 0, 0, c.width, c.height);
    const b = await new Promise<Blob>((ok, no) => c.toBlob(x => (x ? ok(x) : no(new Error('picture'))), 'image/jpeg', 0.92));
    forget(id);
    pics.set(`${id}/body`, URL.createObjectURL(b));
    await keep.picture(`${id}/body`, b).catch(e => console.warn('keep', e));
  }

  async function pick(id: string) {
    if (cutting) uncut();
    if (speaking) quiet();
    if (!ear) rest();
    soul();
    who_ = id;
    try {
      localStorage.setItem(LAST, id);
    } catch {
      /* It begins with Mara then. */
    }
    live.hidden = isMe(id) && weak;
    souls();
    people();
    // The old face stays until the new picture is there: no empty moment.
    if (isMe(id)) {
      const shot =
        shots.get(id) ??
        (await keep
          .photo(id)
          .then(b => b && address(b))
          .catch(() => undefined));
      if (who_ !== id) return;
      if (!shot) {
        if (me_(id)) {
          mine_ = mine_.filter(p => p.id !== id);
          void keep.take(id).catch(() => {});
        }
        tell('This photo is no longer in the browser.');
        return void pick('mara');
      }
      picture = shot;
    }
    await asked;
    looked++; // what was being put there for somebody else is not wanted any more
    const put = await staged(id);
    if (who_ !== id) return;
    views();
    made.pause();
    made.hidden = true;
    label.hidden = !alive;
    filmed();
    canvas.style.opacity = '0';
    quietly.hidden = true;
    quietly.pause();
    put();
    if (isMe(id)) {
      face!.stop();
      speak.textContent = 'Speak';
      tell();
      const v = me_(id)?.voice;
      if (v && v !== voice && (VOICES[v.split('@')[0].split('+')[0]] || owns.some(o => o.id === v))) {
        voice = v;
        mixing = v.includes('+');
        if (!isOwn(v)) group = groupOf(v);
        voices();
      }
      if (mode()) stirs();
      else if (engine || (me_(id)?.made && !phone)) void facing().catch(() => {});
      return;
    }
    speak.textContent = 'Speak';
    const p = PEOPLE[id];
    if (!isOwn(voice)) {
      voice = voiceOf(id);
      voices();
    }
    face!.stop();
    instead = '';
    if (!good) return simple(id);
    // The person waits in a short quiet film; it begins and ends in the pose of the picture.
    tell();
    stirs(); // if the face engine runs already, this face is ready before anybody presses Speak
  }
  /** The simple mouth until the full face is there. Only some have one; the others are heard and stand still. */
  async function meanwhile() {
    if (alive || instead === who_ || mode() || isMe(who_) || !PEOPLE[who_].box) return;
    const id = who_;
    await simple(id).catch(console.warn);
    if (who_ !== id) return;
    instead = id;
    how();
  }
  /** Where the full face cannot run: a simple mouth over a film. */
  let other = () => {}; // somebody else was tapped before this film was there: whoever waits for it goes on
  async function simple(id: string) {
    other();
    const p = PEOPLE[id];
    quietly.hidden = true;
    quietly.pause();
    tell('One moment…');
    still.src = asset(`people/${id}-plain.jpg`);
    loop.src = asset(`people/${id}.mp4`);
    if (!p.box) return void pick('mara');
    face!.box(...p.box);
    await new Promise<void>((ok, no) => {
      other = ok;
      loop.onloadeddata = () => ok();
      loop.onerror = () => no(new Error('video'));
      void loop.play().catch(() => {});
    }); // iPhones load it only when it is to play
    if (who_ !== id) return;
    face!.start(mouths);
    canvas.style.opacity = '1';
    tell();
  }

  // A photo of one's own. It is made smaller, and what a camera writes into it (place, time) is dropped.
  async function use(from: Blob) {
    makeRoom();
    let shot: ImageBitmap;
    try {
      shot = await createImageBitmap(from);
    } catch {
      return tell('This picture cannot be opened here. A JPEG works.');
    }
    if (Math.min(shot.width, shot.height) < 256) return tell('This picture is too small. Try a bigger one.');
    const to = more_;
    more_ = undefined;
    const f = await framed(shot);
    if (to && me_(to)) {
      if (!f?.body || (f.body === 'half' && size === 'whole' && me_(to)!.body))
        return tell(`This photo ${f?.body ? 'ends above the feet' : 'shows only head and shoulders'} too. Take a step back and try again.`);
      await bodily(to, shot);
      me_(to)!.body = f.body;
      await keep.person(me_(to)!).catch(console.warn);
      again_(to);
      return;
    }
    const mid = Math.min(shot.width, shot.height),
      [X, Y, side] = f?.head ?? [(shot.width - mid) / 2, shot.height > shot.width ? (shot.height - mid) * 0.3 : 0, mid],
      c = document.createElement('canvas');
    if (side < 130) return tell('The face is too small in this picture. Come closer, or use a sharper photo.');
    c.width = c.height = Math.max(512, Math.min(1280, Math.round(side)));
    c.getContext('2d')!.imageSmoothingQuality = 'high';
    c.getContext('2d')!.drawImage(shot, X, Y, side, side, 0, 0, c.width, c.height);
    const small = document.createElement('canvas'),
      id = `me-${Date.now().toString(36)}`,
      used = new Set(mine_.map(p => p.name));
    let n = 1,
      name = 'Me';
    while (used.has(name)) name = `Me ${++n}`;
    small.width = small.height = 160;
    small.getContext('2d')!.drawImage(c, 0, 0, 160, 160);
    shots.clear(); // the others are in the store
    shots.set(id, c.toDataURL('image/jpeg', 0.92));
    mine_.unshift({ id, name, small: small.toDataURL('image/jpeg', 0.85), at: Date.now(), made: 0, body: f?.body });
    if (f?.body) {
      await bodily(id, shot);
      if (!chose) size = f.body; // as much as there is, until they choose
    }
    views();
    $('mine').hidden = true;
    // Safe before anything heavy begins: a phone that runs out of memory now, and starts the page again, still has them.
    unfinished({ id, tries: 1 });
    try {
      await keep.person(mine_[0], await (await fetch(shots.get(id)!)).blob());
    } catch (e) {
      console.warn('keep', e);
    } // said later, once there is a face
    await pick(id);
    ask_(id);
    facing().catch(() => {});
  }
  /** Somebody's body is new: everything that was made of an older one goes, and they stand there again. */
  function again_(id: string) {
    ready_ = undefined;
    whose = '';
    void keep.unlearn(id).catch(console.warn);
    if (who_ === id) void pick(id).then(() => facing().catch(() => {}));
  }
  /** Learning a photo takes the most memory of all, so on a phone the voice, the ears and the face from before go first. They come back by themselves. */
  function makeRoom() {
    if (speaking) quiet();
    if (!phone || ear) return;
    rest();
    speech?.terminate();
    speech = undefined;
    learnt.clear();
    own_brain.end();
    parts_.brain = 0;
    if (!mind.busy) {
      deafen();
      parts_.ears = 0;
    }
    void engine?.then(
      e => e.free(),
      () => {},
    );
  }
  // Somebody new, until their face is made and they have a voice. What is left to do is remembered, in case the page is closed in between.
  type New = { id: string; tries: number; voiced?: boolean };
  const NEW = 'avatar-new',
    newBox = $('new'),
    picker = $('picker'),
    newSay = $('new-say'),
    newOk = $<HTMLButtonElement>('new-ok'),
    newNo = $<HTMLButtonElement>('new-no');
  let new_: New | undefined,
    asking = false;
  const unfinished = (n?: New) => {
    new_ = n;
    try {
      if (n) localStorage.setItem(NEW, JSON.stringify(n));
      else localStorage.removeItem(NEW);
    } catch {
      /* Only for this visit. */
    }
  };
  const newer_ = () => {
    if (new_ && new_.voiced && me_(new_.id)?.made) unfinished();
  };
  function sheetFor(on: boolean) {
    if (on) lower(false);
    asking = on;
    sheet.classList.toggle('new', on);
    newBox.hidden = !on;
    if (on) $('new-here').append(picker);
    else $('voice').querySelector('h2')!.after(picker);
  }
  /** The picture is there: which voice? */
  function ask_(id: string) {
    sheetFor(true);
    $('new-pic').hidden = true;
    $('new-h').textContent = 'Pick a voice for this photo';
    newSay.textContent = me_(id)?.made ? 'Tap one to hear it.' : 'Tap one to hear it. Your photo comes to life meanwhile.';
    newNo.textContent = 'Other photo';
    newOk.textContent = 'Use this voice';
    newNo.onclick = () => {
      if (speaking) quiet();
      unfinished();
      sheetFor(false);
      void drop(id).then(() => {
        tell();
        again();
      });
    };
    newOk.onclick = () => done_();
    voices();
    $('new-here').scrollTop = 0;
    $('new-h').focus({ preventScroll: true });
  }
  function done_() {
    if (speaking) quiet();
    sheetFor(false);
    theirVoice();
    if (new_) {
      unfinished({ ...new_, voiced: true });
      newer_();
    }
    step('face');
    if (weak) return tell('Saved. This phone is short of memory for a live talk, so make a video: press Say, then Make a video.');
    void introduce(isOwn(voice) ? HELLO : 'Hi! I’m your new avatar. Press Talk, and we can chat.');
  }
  /** Back to where a photo is taken; the camera opens at once if they have said that it is them. */
  function again(how: HTMLButtonElement = camera) {
    step('face');
    $('mine').hidden = false;
    people();
    $('scroll').scrollTop = 0;
    if (me.checked && !how.hidden) how.click();
  }
  /** No face was found: says so where they are looking, with the picture, instead of putting somebody else there without a word. */
  function faceless(shot: string) {
    unfinished();
    sheetFor(true);
    $('voice').querySelector('h2')!.after(picker);
    Object.assign($<HTMLImageElement>('new-pic'), { src: shot, hidden: false });
    $('new-h').textContent = 'I can’t find a clear face here';
    newSay.textContent = 'Look straight at the camera, in good light, with nothing in front of your face.';
    newNo.textContent = 'Upload another';
    newOk.textContent = 'Take a selfie';
    newNo.onclick = () => {
      sheetFor(false);
      again(photo);
    };
    newOk.onclick = () => {
      sheetFor(false);
      again();
    };
    $('new-h').focus({ preventScroll: true });
  }
  // What is one's own: kept in this browser, and taken out again by holding it.
  const LAST = 'avatar-last',
    shots = new Map<string, string>(); // the photo of somebody new, until it is in the store
  const address = (b: Blob) =>
    new Promise<string>((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok(r.result as string);
      r.onerror = () => no(r.error);
      r.readAsDataURL(b);
    });
  /** Why something could not be kept, in words. */
  const full = (e: unknown) => {
    console.warn('keep', e);
    tell(
      (e as Error)?.name === 'QuotaExceededError'
        ? 'This browser has no more room, so this one is gone when you close the page. Delete one you no longer need.'
        : 'This browser does not keep anything here (a private window, perhaps), so this one is gone when you close the page.',
    );
  };
  /** Puts a new person into the store once their face is there; before that nobody knows whether the photo shows one. */
  async function store(id: string, made?: keep.Made, already = 0) {
    const p = me_(id),
      shot = shots.get(id);
    if (!p) return;
    try {
      if (shot) {
        p.voice ??= voice;
        await keep.person(p, await (await fetch(shot)).blob());
      }
      if (!me_(id)) return void keep.take(id);
      if (made) {
        const size = await keep.face(id, made);
        if (me_(id)) p.made = size;
      } else if (already) p.made ||= already;
      if (new_?.id === id) newer_();
      shots.delete(id); // from now on it comes from the store
      if (me_(id)) await keep.person(p);
      void keep.stay();
      navigator.serviceWorker?.controller?.postMessage('all'); // and the rest of the files, so that it works without a connection
      noted();
    } catch (e) {
      full(e);
    }
  }
  let editing = false,
    held = 0,
    swallow = false;
  const mineToo = (b: HTMLButtonElement) => {
    b.dataset.mine = '';
    if (editing) b.ariaLabel = `Rename ${b.title}`;
    for (const [className, d] of [
      ['x', 'M7 7l10 10M17 7 7 17'],
      ['pen', 'm5 19 1-4L16.500 4.500l3 3L9 18l-4 1Zm9.500-12.500 3 3'],
    ])
      b.append(
        Object.assign(document.createElement('i'), {
          className,
          innerHTML: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`,
        }),
      );
  };
  function edit(on: boolean) {
    if (on === editing) return;
    editing = on;
    document.documentElement.classList.toggle('edit', on);
    for (const b of document.querySelectorAll<HTMLElement>('[data-mine]')) b.ariaLabel = `${on ? 'Rename ' : ''}${b.title}`;
    noted();
  }
  /** The line under the people and voices that are one's own. */
  function noted() {
    for (const [at, l] of [
      ['people-note', mine_],
      ['voices-note', owns],
    ] as const) {
      $(at).hidden = !l.length;
      $(at).querySelector('button')!.textContent = editing ? 'Done' : 'Edit';
    }
  }
  /** The little window in which a person or a voice of one's own gets another name. */
  const naming = $<HTMLDialogElement>('naming'),
    newName = $<HTMLInputElement>('new-name');
  function rename(id: string) {
    const v = isOwn(id),
      it = (v ? owns : mine_).find(o => o.id === id);
    if (!it) return;
    soul(); // what is being written about them is kept first
    $('naming-h').textContent = v ? 'Name this voice' : 'Name this avatar';
    const pic = $('naming-pic');
    pic.className = v ? 'voice' : '';
    if (v) pic.innerHTML = MIC_;
    else pic.replaceChildren(Object.assign(new Image(), { crossOrigin: 'anonymous', src: me_(id)!.small, alt: '' }));
    newName.value = it.name;
    naming.querySelector('form')!.onsubmit = () => {
      if (v) nameVoice(id, newName.value);
      else namePerson(id, newName.value);
    };
    naming.onclose = () => document.querySelector<HTMLElement>(`[data-mine][data-id="${id}"]`)?.focus({ preventScroll: true });
    naming.showModal();
    newName.focus(); // at once, or a phone does not open its keyboard
    newName.select();
  }
  $('naming-no').onclick = () => naming.close();
  for (const at of ['people-note', 'voices-note']) $(at).querySelector('button')!.onclick = () => edit(!editing);
  for (const at of ['people', 'owns']) {
    const box = $(at);
    let x = 0,
      y = 0,
      since = 0;
    const end = () => {
        clearTimeout(held);
        held = 0;
      },
      now = () => {
        held = 0;
        swallow = true;
        edit(true);
        try {
          navigator.vibrate?.(12);
        } catch {
          /* No buzz. */
        }
      };
    box.addEventListener('pointerdown', e => {
      swallow = false;
      if (editing || e.button || !(e.target as Element).closest('[data-mine]')) return;
      x = e.clientX;
      y = e.clientY;
      since = e.timeStamp;
      end();
      held = window.setTimeout(now, 480);
    });
    box.addEventListener('pointermove', e => {
      if (held && Math.hypot(e.clientX - x, e.clientY - y) > 9) end();
    });
    box.addEventListener('pointerup', e => {
      const long = held && e.timeStamp - since > 480;
      end();
      if (long) now();
    }); // while a face is being loaded the clock can be late
    for (const n of ['pointercancel', 'pointerleave']) box.addEventListener(n, end);
    box.addEventListener('contextmenu', e => {
      if ((e.target as Element).closest('[data-mine]')) {
        e.preventDefault();
        if ((e as PointerEvent).pointerType !== 'touch') edit(true);
      }
    });
    box.addEventListener(
      'click',
      e => {
        if (swallow) {
          swallow = false;
          e.stopPropagation();
          return;
        } // letting go after holding chooses nobody
        if (!editing) return;
        e.stopPropagation();
        const b = (e.target as Element).closest<HTMLElement>('[data-mine]');
        if (!b) return edit(false);
        if ((e.target as Element).closest('.x')) void drop(b.dataset.id!);
        else rename(b.dataset.id!);
      },
      true,
    );
    box.addEventListener('keydown', e => {
      const b = (e.target as Element).closest<HTMLElement>('[data-mine]');
      if (b && /^(Delete|Backspace)$/.test(e.key)) {
        e.preventDefault();
        void drop(b.dataset.id!);
      }
    });
  }
  document.addEventListener('pointerdown', e => {
    if (editing && !(e.target as Element).closest('#people,#owns,#naming,.mine-note,#news')) edit(false);
  });
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && !naming.open) edit(false);
  });
  /** Deletes a person or a voice, at once; for a few seconds it can be taken back. */
  async function drop(id: string) {
    const v = isOwn(id),
      name = (v ? owns : mine_).find(o => o.id === id)?.name,
      list = v ? owns : mine_,
      at = list.findIndex(o => o.id === id),
      [was] = list.splice(at, 1);
    if (!was) return;
    const on = v ? voice === id : who_ === id,
      shot = shots.get(id),
      known = heardBy.get(id);
    shots.delete(id);
    forget(id);
    heardBy.delete(id);
    learnt.delete(id);
    if (!list.length && !(v ? mine_ : owns).length) edit(false);
    if (v) {
      if (on) {
        if (speaking) quiet();
        voice = voiceOf(who_);
      }
      voices();
    } else if (on) await pick('mara');
    else people();
    let again: () => Promise<unknown> = async () => {};
    const hadMem = v ? undefined : memories_.get(id);
    if (!v) memories_.delete(id);
    try {
      if (v) again = await keep.takeVoice(id);
      else {
        const all = await keep.take(id);
        again = async () => {
          if (all.person) await keep.putBack(all);
        };
      }
    } catch (e) {
      console.warn(e);
    }
    const undo = Object.assign(document.createElement('button'), {
      type: 'button',
      textContent: 'Undo',
      onclick: async () => {
        tell();
        await again().catch(console.warn);
        if (shot) shots.set(id, shot);
        if (known) heardBy.set(id, known);
        if (hadMem) memories_.set(id, hadMem);
        list.splice(Math.min(at, list.length), 0, was as never);
        if (v) {
          if (on) voice = id;
          voices();
        } else if (on) void pick(id);
        else people();
      },
    });
    news.replaceChildren(`${name} deleted. `, undo);
    setTimeout(() => {
      if (undo.isConnected) tell();
    }, 6000);
  }
  const all_ = $<HTMLButtonElement>('all-gone');
  let sure = 0;
  all_.onclick = async () => {
    if (performance.now() - sure > 5000) {
      sure = performance.now();
      all_.textContent = 'Tap again to delete all of it';
      setTimeout(() => {
        all_.textContent = 'Delete everything of mine';
      }, 5000);
      return;
    }
    sure = 0;
    mine_ = [];
    owns = [];
    memories_.clear();
    past = [];
    shots.clear();
    for (const u of pics.values()) URL.revokeObjectURL(u);
    pics.clear();
    ownGround = undefined;
    if (behind === 'own') behind = 'photo';
    viewed();
    heardBy.clear();
    if (isOwn(voice)) voice = voiceOf('mara');
    for (const id of Object.keys(roles_)) delete roles_[id];
    try {
      localStorage.removeItem(ROLES);
    } catch {
      /* It was never kept. */
    }
    if (isOwn(voice)) voice = 'af_heart';
    edit(false);
    await keep.clear().catch(console.warn);
    voices();
    await pick('mara');
    tell('Your people, memories and voices are deleted from this browser.');
  };

  let clip: File | undefined,
    clipOf = '';
  /** Who says what in which voice: a video belongs to exactly that. */
  const scene = () =>
    [who_, voice, mode() ?? '', mode() ? behind + (behind === 'own' ? pics.get('ground') : '') : '', text.value.trim()].join('\n');
  /** The button for the video: makes it, and saves it once it is there. */
  function filmed() {
    save.hidden = !good && !isMe(who_);
    save.disabled = false;
    save.textContent = clipOf === scene() ? 'Save the video' : 'Make a video of it';
  }
  // The face engine starts to load as soon as there is a photo, while the visitor still picks a voice.
  let engine: Promise<PhotoAvatar> | undefined,
    ready_: Promise<PhotoAvatar> | undefined,
    whose = '',
    filming: '' | 'wake' | 'film' = '',
    began = 0;
  /** Whether loading really takes a while; what comes from the browser's own store is there before anybody could read about it. */
  const lasting = () => {
    let since = 0;
    return (share: number) => {
      if (share >= 0.99) {
        since = 0;
        return false;
      }
      since ||= performance.now();
      return performance.now() - since > 900;
    };
  };
  const slowFace = lasting(),
    slowVoice = lasting();
  const making = (what: Step, share: number) => {
    if (asking && new_ && what !== 'draw')
      newSay.textContent =
        what === 'load' && share < 0.995
          ? `Tap one to hear it. Loading the face engine meanwhile, only this once… ${Math.round(share * 100)}%`
          : `Tap one to hear it. Your photo comes to life meanwhile${what === 'learn' ? `… ${Math.round(share * 100)}%` : '.'}`;
    if (cutting) {
      load.hidden = false;
      if (what === 'load' && slowFace(share)) {
        load.value = share;
        return tell(`Loading what cuts out the background, only this once… ${Math.round(share * 100)}%`);
      }
      load.removeAttribute('value');
      if (what === 'learn') {
        load.value = share;
        return tell(`Learning your photo, only this once… ${Math.round(share * 100)}%`);
      }
      return tell(CUT());
    }
    if (!filming || (filming === 'wake' && (what !== 'load' || !slowFace(share)))) return; // to speak, only a real download is worth a word
    load.hidden = false;
    if (what === 'draw') {
      if (!began) began = performance.now();
      const left = Math.ceil((((performance.now() - began) / Math.max(share, 0.01)) * (1 - share)) / 1000);
      load.value = share;
      tell(share > 0.06 && left > 1 ? `Making the video… ${left} s left` : 'Making the video…');
    } else if (what === 'load') {
      load.value = share;
      tell(share < 0.995 ? `Loading the face engine, only this once… ${Math.round(share * 100)}%` : 'Starting the face engine…');
    } else if (what === 'learn') {
      load.value = share;
      tell(`Learning your photo, only this once… ${Math.round(share * 100)}%`);
    } else {
      load.removeAttribute('value');
      tell(what === 'face' ? (isMe(who_) ? 'Looking at your photo…' : 'One moment…') : 'Listening to the voice…');
    }
  };
  let turn_: Promise<void> = Promise.resolve();
  /** Whose face, and what of it. */
  const wanted = () => `${isMe(who_) ? picture! : asset(`people/${who_}-big.jpg`)}#${kind()}`;
  async function learnFace(): Promise<PhotoAvatar> {
    const id = who_,
      own_ = isMe(id),
      what = kind(id),
      m = mode(id),
      key = wanted(),
      mine = own_ ? picture! : asset(`people/${who_}-big.jpg`);
    whose = key;
    engine ??= import('../src/photo/photo').then(async m => {
      const e = new m.PhotoAvatar(making);
      e.cpu = cpu;
      Object.assign((window as any).avatar, { photo: e });
      await e.load();
      return e;
    });
    engine.catch(() => {
      engine = undefined;
    });
    const e = await engine;
    // One face after the other. Who is no longer wanted when their turn comes hands on to the one who is, and only after their turn:
    // the two waited for each other for ever when somebody else was chosen while the engine was still loading.
    const before = turn_;
    let over = () => {};
    turn_ = new Promise<void>(ok => {
      over = ok;
    });
    await before;
    if (key !== whose) {
      over();
      return ready_!;
    }
    let worked = true; // whether something new was found out about a photo of one's own
    e.clear = m;
    e.shares = undefined;
    try {
      if (what === 'body') await bodyOf(e, id);
      else {
        const shot = await (await fetch(mine)).blob();
        if (!own_) {
          if (m) e.shares = () => fetch(asset(`people/${id}-share.webp`)).then(r => (r.ok ? r.blob() : undefined));
          await e.photo(shot, (await import('../src/photo/files')).own(id));
        } else if (m && (await kept__(e, `${id}/clear`, shot))) worked = false;
        else if (
          me_(id)?.made &&
          (await keep
            .back(id)
            .then(async made => {
              if (made) await e.photo(shot, undefined, undefined, true, made);
              return !!made;
            })
            .catch(error => {
              console.warn('kept', error);
              return false;
            }))
        ) {
          worked = !!m; // it was made here before; without a background there is still the cutting out
        } else {
          e.clear = undefined; // first with the room around them, which is what is kept
          await e.photo(shot).catch(async error => {
            // the light painter first; where it does not run, the big networks
            if ((error as Error).message === 'face' || mine !== picture) throw error;
            console.warn('light', error);
            await e.photo(shot, undefined, undefined, false);
          });
          const made = e.made;
          if (me_(id) && made) await store(id, made); // it was not kept yet, or could not be read
          e.clear = m;
          if (m && made) await e.photo(shot, undefined, undefined, true, made);
        }
        if (own_ && m && worked && e.made) {
          void keep.face(`${id}/clear`, e.made).catch(error => console.warn('keep', error));
          await stands(e, id, ['bust']);
        }
      }
      if (asking && new_?.id === id) newSay.textContent = 'Your photo is ready. Tap a voice to hear it.';
    } catch (error) {
      if (what === 'body' && own_ && /^(face|two)$/.test((error as Error).message)) {
        // the whole photo is no use: only the head then
        const p = me_(id);
        if (p) {
          p.body = undefined;
          void keep.person(p).catch(console.warn);
        }
        over();
        if (who_ !== id) return ready_!;
        const two = (error as Error).message === 'two';
        views();
        void staged(id).then(put => who_ === id && put());
        const next = (ready_ = learnFace());
        void next.then(
          () =>
            tell(
              two
                ? 'There is more than one person in this photo, so only the head is used.'
                : 'The face is too small in this photo for that, so only the head is used.',
            ),
          () => {},
        );
        return next;
      }
      if (own_ && (error as Error).message === 'face') {
        mine_ = mine_.filter(p => p.id !== id);
        shots.delete(id);
        void keep.take(id).catch(() => {});
        if (who_ !== id) people();
      }
      if (own_ && mine === picture && (error as Error).message === 'face') {
        picture = undefined;
        await pick('mara');
        if (ear) hangUp();
        faceless(mine);
      }
      throw error;
    } finally {
      over();
    }
    return e;
  }
  /** A face that was made and kept before. */
  const kept__ = (e: PhotoAvatar, key: string, shot: Blob) =>
    keep
      .back(key)
      .then(async made => {
        if (made) await e.photo(shot, undefined, undefined, true, made);
        return !!made;
      })
      .catch(error => {
        console.warn('kept', error);
        return false;
      });
  /** Pictures of how somebody of one's own stands there before they move: with them the page is ready at once the next time. */
  async function stands(e: PhotoAvatar, id: string, all: Show[]) {
    const m = e.clear;
    for (const s of all) {
      e.clear = s;
      const b = await e.still();
      if (!b) continue;
      const old = pics.get(`${id}/${s}`);
      pics.set(`${id}/${s}`, URL.createObjectURL(b));
      if (old) setTimeout(() => URL.revokeObjectURL(old), 3000);
      await keep.picture(`${id}/${s}`, b).catch(error => console.warn('keep', error));
    }
    e.clear = m;
    if (who_ === id && !alive) {
      const put = await staged(id);
      if (who_ === id && !alive) put();
    }
  }
  /** Half and all of somebody. The ready-made ones were learnt before, and that comes from the net the first time (6 MB each). */
  async function bodyOf(e: PhotoAvatar, id: string) {
    if (!isMe(id)) {
      const { shot, made } = await bodyFor(id);
      return e.photo(shot, undefined, undefined, true, made);
    }
    const shot = await (await fetch((await pic(`${id}/body`))!)).blob();
    if (await kept__(e, `${id}/body`, shot)) return;
    await e.photo(shot);
    const p = me_(id);
    if (!p) return;
    if (e.made) {
      const size_ = await keep.face(`${id}/body`, e.made).catch(error => (full(error), 0));
      if (shots.has(id) || !p.made) await store(id, undefined, size_ || 1);
    }
    if (e.alone) {
      const room = await (await import('../src/scene')).room(shot, e.alone);
      pics.set(`${id}/room`, URL.createObjectURL(room));
      await keep.picture(`${id}/room`, room).catch(error => console.warn('keep', error));
    }
    await stands(e, id, p.body === 'whole' ? ['half', 'whole'] : ['half']);
  }
  /** The face of whoever is on the screen, learnt if it is not yet. */
  const facing = () => {
    if (!ready_ || whose !== wanted()) {
      const p = (ready_ = learnFace());
      p.catch(() => {
        if (ready_ === p) ready_ = undefined;
      });
    }
    return ready_;
  };
  // The ready-made people are drawn by the same networks as one's own photo. Where that cannot run, they have a simpler mouth over a video.
  let good = false,
    asked_ = false,
    gaveUp = false,
    cpu = false, // there is no graphics chip for the full face, or it gave up: the processor draws it (photo/pens.ts)
    instead = ''; // who speaks with the simple mouth until the full face is there
  const PLAIN = {
    graphics: 'This browser cannot draw the full face, so the mouth is a simple one. The newest Safari or Chrome can.',
    memory: 'This phone ran short of memory last time, so the mouth is a simple one for now. Reload the page for the full face.',
    data: 'Data saver is on, so the mouth is a simple one.',
    strict: `The extra security of this browser holds back our voices and the full face, so the computer’s own voice speaks, with a simple mouth.${/Edg\//.test(navigator.userAgent) ? ' To change that, click the lock next to the address, switch off “Enhance security for this site”, then reload.' : ''}`,
    held: `This browser runs the page about ten times slower than it could, so the computer’s own voice speaks, with a simple mouth.${/Edg\//.test(navigator.userAgent) ? ' That is what the extra security of Edge does: click the lock next to the address, switch off “Enhance security for this site”, then reload.' : ''}`,
    slow: 'This computer is a little slow for the full face, so the mouth is a simple one.',
    broken: 'The full face did not start here, so the mouth is a simple one.',
  };
  let why_: keyof typeof PLAIN | undefined;
  /** Says on the page which face is speaking, so that nobody takes the simple mouth for the good one. It stays the same while they speak. */
  const how = (why?: keyof typeof PLAIN) => {
    why_ = why;
    const said = `${why ? PLAIN[why] : instead ? 'A simple mouth for now, the full face is still waking up.' : cpu ? 'Full face, drawn without a graphics chip.' : 'Full face.'} `;
    for (const e of document.querySelectorAll<HTMLElement>('.how')) {
      if (e.dataset.said === said) continue;
      e.dataset.said = said;
      const b = (textContent: string, onclick: (b: HTMLButtonElement) => void) =>
        Object.assign(document.createElement('button'), {
          type: 'button',
          textContent,
          onclick: (v: MouseEvent) => onclick(v.currentTarget as HTMLButtonElement),
        });
      e.replaceChildren(
        said,
        ...(why === 'slow' || why === 'broken' ? [b('Try the full face', () => void full_()), ' '] : []),
        b('Copy details', async o => {
          const t = await details();
          await navigator.clipboard.writeText(t).then(
            () => (o.textContent = 'Copied'),
            () => prompt('Details', t),
          );
          setTimeout(() => (o.textContent = 'Copy details'), 2500);
        }),
      );
    }
  };
  /** The rolling latency log, as lines for Copy details: last turn in full, then averages over the last 20. */
  function latencyLines(): string[] {
    const log = latencyLog();
    if (!log.length) return ['latency: no turns recorded yet'];
    const s = (ms?: number) => (ms === undefined ? '-' : `${(ms / 1000).toFixed(2)} s`),
      avg = (pick: (t: TurnLatency) => number | undefined) => {
        const xs = log.map(pick).filter((x): x is number => x !== undefined);
        return xs.length ? s(xs.reduce((a, b) => a + b, 0) / xs.length) : '-';
      },
      last = log[log.length - 1];
    return [
      `last turn: route ${last.route}${last.confidence !== undefined ? ` (${last.confidence.toFixed(2)})` : ''}, brain first line ${s(last.brainFirstMs)}, face ready ${s(last.faceReadyMs)}, first sound ${s(last.firstSoundMs)}, waits ${last.gaps ?? '-'}`,
      `last ${log.length} turns avg: brain first line ${avg(t => t.brainFirstMs)}, face ready ${avg(t => t.faceReadyMs)}, first sound ${avg(t => t.firstSoundMs)}`,
    ];
  }
  /** For somebody who tells us that something is slow: what this device is and how it did. Nothing about them, and it goes nowhere by itself. */
  async function details() {
    const g = await (navigator as any).gpu?.requestAdapter().catch(() => null),
      n = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '-');
    return [
      `Pocket Avatar ${__BUILD__}, ${why_ ?? (instead ? 'waking' : 'full')}${slow_ ? ', device voice' : ''}`,
      navigator.userAgent.replace(/^Mozilla\/5.0 /, ''),
      `${navigator.hardwareConcurrency} cores${globalThis.crossOriginIsolated ? ' (several used)' : ''}, ${(navigator as any).deviceMemory ?? '?'} GB, speed ${n(tempo.steps(), 2)}`,
      `chip ${g ? `${g.info?.vendor} ${g.info?.architecture}` : 'none'}${cpu ? `, drawn by the ${alive?.seen.chip || 'processor'}` : ''}, ${n(alive?.seen.fps ?? NaN, 0)} pictures a second, ${n(alive?.seen.each ?? NaN, 0)} ms each`,
      `voice ${voice} ${n(stats.rate || NaN)}x, first sound ${n(stats.first / 1000)} s, waits ${stats.gaps}`,
      `page stuck ${n(tempo.stuck.most / 1000)} s at most, ${n(tempo.stuck.all / 1000)} s together`,
      ...latencyLines(),
    ].join('\n');
  }
  /** The visitor wants the full face although this device is slow. */
  async function full_() {
    tempo.note('face', false);
    tempo.note('chip', false);
    tempo.note('full');
    tempo.note('voice', false); // our voices get another chance too
    slow_ = tempo.held();
    voices();
    good = true;
    fell = 0;
    people();
    how();
    tell('Starting the full face. The page may stop for a moment…');
    await wait(0.1);
    await rouse();
    if (alive) {
      face!.stop();
      loop.pause();
      tell();
    }
  }
  /** Our voices are made slower than they are heard here: the device's own voice speaks instead. */
  let slow_ = tempo.held() || tempo.was('voice');
  let dumb = false; // the device's voice does not speak
  const mate = () => (slow_ && !dumb && !phone && !isMe(who_) ? device.find(tongue, woman(isOwn(voice) ? 'af_heart' : voice)) : undefined),
    has = (id: string) => learnt.has(id) || !!mate();
  const asked = import('../src/photo/able')
    .then(async m => {
      const no = await m.missing(false);
      cpu = !no && (tempo.was('chip', 3) || (await m.chipless()));
      return no;
    })
    .then(async no => {
      const why = no
        ? no === 'strict'
          ? 'strict'
          : 'graphics'
        : weak
          ? 'memory'
          : (navigator as { connection?: { saveData?: boolean } }).connection?.saveData
            ? 'data'
            : tempo.held()
              ? 'held'
              : !phone && (tempo.was('face') || (tempo.weary() && !tempo.was('full')))
                ? 'slow'
                : undefined;
      good = !why;
      asked_ = true;
      if (!good) people();
      how(why);
      // Somebody who was here before has the files; on a computer the face then wakes at once.
      if (good && !mode() && !phone && (await (await import('../src/photo/files')).kept()) && !isMe(who_)) void facing().catch(() => {});
    })
    .catch(e => {
      console.warn(e);
      how('broken');
    });
  /** The graphics chip did not do it: the processor may, if it is not that which failed. */
  async function patient(why?: unknown) {
    if (cpu || phone || (why as Error)?.name === 'AbortError' || !(await import('../src/photo/pen')).possible()) return false;
    console.warn('without the graphics chip from now on', why);
    cpu = gaveUp = true;
    fell = 0;
    const e = await engine?.catch(() => undefined);
    if (e) e.cpu = true;
    how(why_);
    return true;
  }
  /** Wakes the ready-made person for speaking; without it they speak with the simpler mouth. */
  async function rouse() {
    await asked;
    if (alive || !good || isMe(who_)) return;
    try {
      await wake();
    } catch (e) {
      console.warn(e);
      if ((e as Error).message === 'body') {
        // their body comes from the net the first time
        const name = PEOPLE[who_].name;
        look({ size: 'head' }, false);
        tell(`The body of ${name} is not on this device yet. That needs the internet once, so here is the headshot.`);
        return rouse();
      }
      rest();
      if (await patient(e)) return rouse();
      good = false;
      tempo.note('full', false);
      tempo.note('face');
      how((e as Error).message === 'slow' ? 'slow' : 'broken');
      tell();
      await simple(who_).catch(console.warn);
    }
  }
  void import('../src/photo/able')
    .then(m => m.missing())
    .then(no => {
      for (const e of $('mine').querySelectorAll<HTMLElement>('label, .two')) e.hidden = !!no;
      if (no)
        $('mine-say').textContent = 'Your own photo needs a newer browser: the latest Safari or Chrome on this device, or a computer.';
    });
  const me = $<HTMLInputElement>('me');
  me.onchange = () => {
    camera.disabled = photo.disabled = !me.checked;
  };
  camera.disabled = photo.disabled = !me.checked;
  photo.onclick = () => {
    makeRoom();
    file.value = '';
    file.click();
  };
  file.onchange = () => {
    if (file.files!.length) void use(file.files![0]);
  };

  // In a talk one's own photo is alive all the time, drawn as it goes.
  let alive: PhotoLive | undefined,
    waking = 0,
    faceReadyAt = 0; // when the full face last became ready, for latency records
  // A phone with too little memory reloads the page in the middle of it. The mark is still there then, and only the video is offered.
  const phone =
      (navigator.maxTouchPoints > 1 && matchMedia('(pointer: coarse)').matches) || (import.meta.env.DEV && location.search === '?phone'),
    FELL = 'avatar-photo-live';
  const mark = (on?: boolean) => {
    try {
      if (on === undefined) return !!localStorage.getItem(FELL);
      if (on) localStorage.setItem(FELL, '1');
      else localStorage.removeItem(FELL);
    } catch {
      /* It works without. */
    }
    return false;
  };
  const weak = phone && mark();
  if (weak) mark(false);
  // A phone may close a page that is not on the screen; that is no lack of memory of ours.
  document.addEventListener('visibilitychange', () => {
    if (phone && (waking || alive)) mark(!document.hidden);
  });
  document.querySelector('.show')!.append(...credit().parts);
  const label = Object.assign(document.createElement('b'), { id: 'made-by', textContent: 'Made with AI', hidden: true });
  still.after(label);
  let rising: { id: string; mine: number; as?: Show; it: Promise<void> } | undefined;
  /** Never two at the same time for the same person. */
  function wake(mine = visit): Promise<void> {
    if (rising?.id === who_ && rising.mine === mine && rising.as === mode()) return rising.it;
    const r = {
      id: who_,
      mine,
      as: mode(),
      it: wake_(mine).finally(() => {
        if (rising === r) rising = undefined;
      }),
    };
    return (rising = r).it;
  }
  async function wake_(mine: number) {
    if (alive?.gone) rest();
    if (alive) return; // never two: the second one was hidden behind the first, and a phone had no memory left
    const id = who_,
      as = mode(),
      gone = () => mine !== visit || id !== who_ || as !== mode(id);
    filming = 'wake';
    const e = await facing().finally(() => {
      filming = '';
      load.hidden = true;
    });
    if (gone()) return;
    tell();
    waking = 1;
    idle();
    if (phone) mark(true);
    e.free();
    const { PhotoLive } = await import('../src/photo/live'),
      c = Object.assign(document.createElement('canvas'), { id: 'alive' }),
      l = new PhotoLive();
    c.style.opacity = '0';
    quietly.after(c);
    e.clear = as;
    try {
      // a graphics driver may never answer
      await Promise.race([l.start(e, c, phone), wait(60).then(() => Promise.reject(new Error('the face did not start')))]);
      if (as) l.appear(true, 1);
    } catch (error) {
      l.stop();
      c.remove();
      throw error;
    }
    while (plainly && speaking && !gone()) await wait(0.1); // the sentence that has begun without it ends without it
    if (gone() || alive) {
      l.stop();
      c.remove();
      return;
    }
    made.pause();
    made.hidden = true;
    alive = l;
    faceReadyAt = performance.now();
    waited = false;
    if (instead) {
      face!.stop();
      loop.pause();
      instead = '';
      void staged(id).then(put => who_ === id && put());
    }
    waking = 2;
    if (gaveUp) tempo.note('chip'); // the processor did it: no second try with the chip for a few days
    lay();
    c.style.opacity = '1';
    if (as)
      setTimeout(() => {
        if (alive === l) still.style.opacity = '0'; // it would be seen beside them when they move
      }, 120);
    canvas.style.opacity = '0';
    setTimeout(() => {
      if (alive === l) quietly.pause();
    }, 500);
    usedAt = performance.now();
    label.hidden = false;
    idle();
  }
  let usedAt = 0; // a ready-made person goes back to the quiet video after a while, which costs no power
  let lost = 0,
    fell = 0;
  setInterval(() => {
    if (!alive?.gone) {
      return;
    }
    rest(); // its thread ended by itself: once more, and in a talk nobody listens until it is back
    fell++;
    if (fell > 1 && !cpu) void patient(new Error('it gave up twice'));
    else if (fell > 1 && !isMe(who_)) {
      // neither the graphics chip nor the processor: not again and again
      good = false;
      tempo.note('full', false);
      tempo.note('face');
      how('broken');
      void simple(who_).catch(console.warn);
      return idle();
    }
    if (!ear) return;
    const mine = visit;
    void (++lost > 2 ? Promise.reject(new Error('lost')) : wake(mine)).then(idle, e => {
      console.warn(e);
      if (mine === visit) hangUp('The face stopped, your device is short of memory. Close other tabs, then press Try again.');
    });
  }, 2000);
  setInterval(() => {
    if (speaking || ear) usedAt = performance.now();
    else if (alive && performance.now() - usedAt > (phone ? 60000 : 300000)) rest();
  }, 5000);
  function rest() {
    if (phone) mark(false);
    alive?.stop();
    alive = undefined;
    waking = 0;
    label.hidden = !!made.hidden || !!standing;
    still.style.opacity = '1';
    const c = document.getElementById('alive');
    if (!c) return;
    if (isMe(who_) || standing) return c.remove();
    c.id = 'was';
    if (good && !mode()) void quietly.play().catch(() => {});
    else canvas.style.opacity = '1';
    c.style.opacity = '0';
    setTimeout(() => c.remove(), 400);
  }

  // The camera leads through one good picture.
  const cam = $<HTMLDialogElement>('cam'),
    video = cam.querySelector('video')!,
    says = $('cam-say'),
    go = $<HTMLButtonElement>('cam-go'),
    count = $('count');
  let stream: MediaStream | undefined,
    taking = 0;
  const POSES = ['Look straight at the camera'];
  function off() {
    taking++;
    for (const t of stream?.getTracks() ?? []) t.stop();
    stream = video.srcObject = undefined as never;
    count.textContent = '';
  }
  cam.onclose = off;
  $('cam-end').onclick = () => cam.close();
  camera.onclick = async () => {
    makeRoom();
    const got = await open({ video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1440 } } });
    if (typeof got === 'string') return tell(got);
    stream = got;
    video.srcObject = stream;
    cam.showModal();
    await video.play().catch(() => {});
    says.textContent = 'Put your face in the oval. Good light, no glasses.';
    go.disabled = false;
    void sharp(stream.getVideoTracks()[0]);
  };
  /** Portrait on a Mac or an iPhone and the effects on Windows blur the room, and the edge of the hair with it. Windows lets a page switch that off; Apple only lets
   * the owner do it, so they are told where, and it goes away by itself once it is off. The photo can be taken either way: halo.ts cleans it. */
  async function sharp(track: MediaStreamTrack) {
    const now = () => (track.getSettings() as { backgroundBlur?: boolean }).backgroundBlur,
      tip = $('cam-blur'),
      ua = navigator.userAgent,
      touch = navigator.maxTouchPoints > 1;
    const show = (on: boolean) => {
      if (on)
        tip.lastElementChild!.textContent =
          /iPhone|iPad/.test(ua) || (/Mac/.test(ua) && touch)
            ? 'Your camera blurs the room. It looks better without: open Control Center, tap Video Effects, and turn off Portrait.'
            : /Mac/.test(ua)
              ? 'Your Mac blurs the room. It looks better without: click the green camera at the top of your screen and turn off Portrait.'
              : 'Your camera blurs the room. It looks better without, so turn that off in the camera settings.';
      else if (!tip.hidden) says.textContent = 'Blur is off. Much better!';
      tip.hidden = !on;
    };
    tip.hidden = true;
    let on = now();
    if (on && ((track.getCapabilities?.() as { backgroundBlur?: boolean[] })?.backgroundBlur ?? []).includes(false))
      await track.applyConstraints({ backgroundBlur: false } as MediaTrackConstraints).catch(() => {}); // a Mac says only [true] here
    if (stream?.getVideoTracks()[0] !== track) return;
    show((on = !!now()));
    track.addEventListener('configurationchange', () => {
      const n = !!now();
      on = n === on ? !on : n;
      show(on);
    }); // some Safaris tell that it changed, but not to what
  }
  go.onclick = async () => {
    const mine = ++taking,
      got: Blob[] = [];
    go.disabled = true;
    for (const pose of POSES) {
      says.textContent = pose;
      await wait(0.6);
      for (const n of [3, 2, 1]) {
        if (mine !== taking) return;
        count.textContent = String(n);
        await wait(0.8);
      }
      if (mine !== taking) return;
      count.textContent = '';
      const c = document.createElement('canvas');
      c.width = video.videoWidth;
      c.height = video.videoHeight;
      c.getContext('2d')!.drawImage(video, 0, 0);
      got.push(await new Promise(r => c.toBlob(b => r(b!), 'image/jpeg', 0.95)));
      video.animate([{ opacity: 0.2 }, { opacity: 1 }], 250);
    }
    if (mine !== taking) return;
    cam.close();
    void use(got[0]);
  };
  // The voice.
  const load = $<HTMLProgressElement>('load'),
    who = $('who'),
    speak = $<HTMLButtonElement>('speak'),
    text = $<HTMLTextAreaElement>('text');
  const VOICES: Record<string, { name: string; group: string; flag: string; line: string }> = { ...READY },
    GROUPS = { w: 'Women', m: 'Men', b: 'British', a: 'Accents' };
  for (const [t, { line }] of Object.entries(TONGUES))
    if (t !== 'en') for (const [v, name] of Object.entries(TEN)) VOICES[`${t}:${v}`] = { name, group: t, flag: '', line };
  /** The language everybody here speaks; kept for the next visit. */
  const saidIn = (() => {
    try {
      return localStorage.getItem('avatar-language');
    } catch {
      return null;
    }
  })();
  let tongue = saidIn && saidIn in TONGUES ? saidIn : 'en';
  const woman = (v: string) => (v.includes(':') ? v[3] === 'F' : v[1] === 'f');
  /** The voice a ready-made person has in the language that is chosen: always the same one. */
  const voiceOf = (id: string) => {
    const v = PEOPLE[id]?.voice ?? 'af_heart';
    if (tongue === 'en') return v;
    const same = Object.keys(PEOPLE).filter(p => woman(PEOPLE[p].voice) === woman(v));
    return `${tongue}:${woman(v) ? 'F' : 'M'}${(Math.max(0, same.indexOf(id)) % 5) + 1}`;
  };
  /** "af_heart+am_puck@0.3" is Heart with 30 % Puck. */
  const called = (id: string) =>
    isOwn(id)
      ? (owns.find(v => v.id === id)?.name ?? 'My voice')
      : id
          .split('@')[0]
          .split('+')
          .map(v => VOICES[v].name)
          .join(' + ');
  const hello = (id: string) =>
    id.includes('+')
      ? `Hi! I'm a bit of ${called(id).replace(' + ', ' and a bit of ')}. You won't find me anywhere else.`
      : VOICES[id].line;
  let voice = voiceOf(who_),
    own: Float32Array | undefined; // own: a recording that is being copied; gone once it is
  const learnt = new Set<string>();
  let speech: Worker | undefined,
    maker_ = '',
    hear: (t: Tell) => void = () => {};
  const learned = new Map<string, { ok(): void; no(e: Error): void }>();
  const ask = (a: Exclude<Ask, { stop: true } | { forget: string } | { hear: Float32Array }>) => {
    const by = isOwn(a.voice) ? 'own' : tongueOf(a.voice) === 'en' ? 'nano' : 'world',
      theirs = by === 'own';
    if (speech && maker_ !== by) {
      speech.terminate();
      speech = undefined;
      learnt.clear();
    } // one voice engine at a time: memory
    if (!speech) {
      maker_ = by;
      speech = crew(theirs ? speaking_ : by === 'world' ? world_ : nano_);
      speech.onmessage = ({ data }: MessageEvent<Tell>) => {
        if ('share' in data) {
          parts_.voice = data.share;
          if (theirs) far(0.6 + 0.35 * data.share);
          idle();
          if (slowVoice(data.share) && (speaking || sampling) && !learnt.has(voice)) {
            load.hidden = false;
            load.value = data.share;
            tell(`Loading the voice, only this once… ${Math.round(data.share * 100)}%`);
          }
        } else if ('ready' in data) load.hidden = true;
        else if ('voice' in data) {
          learnt.add(data.voice);
          if (data.voice === fresh && data.tone) freshTone = data.tone;
          learned.get(data.voice)?.ok();
        } else if ('failed' in data && data.job === undefined) for (const l of learned.values()) l.no(new Error(data.failed));
        else hear(data);
      };
      speech.onerror = () => {
        for (const l of learned.values()) l.no(new Error('worker'));
        hear({ failed: 'worker', job });
        speech = undefined;
        learnt.clear();
      };
    }
    speech.postMessage(a);
  };
  async function mono(data: ArrayBuffer) {
    const heard = await new OfflineAudioContext(1, 1, 24000).decodeAudioData(data);
    if (heard.sampleRate === 24000 && heard.numberOfChannels === 1) return heard.getChannelData(0).slice();
    const c = new OfflineAudioContext(1, Math.ceil(heard.duration * 24000), 24000),
      s = new AudioBufferSourceNode(c, { buffer: heard });
    s.connect(c.destination);
    s.start();
    return (await c.startRendering()).getChannelData(0).slice();
  }
  let far: (part: number) => void = () => {}; // hears how far the copy of a voice is, 0..1
  const heardBy = new Map<string, Promise<Float32Array>>();
  /** What makes up one's own voice: from the store, or found once per recording. */
  function heardOwn(id: string) {
    const before = heardBy.get(id);
    if (before) return before;
    const it = (async () => {
      const kept = own && fresh === id ? undefined : await keep.heard(id).catch(() => undefined);
      if (kept) return kept;
      if (!own) throw new Error('this voice is no longer here');
      if (speech) {
        speech.terminate();
        speech = undefined;
        learnt.clear();
      } // room for it
      const w = crew(speaking_);
      return new Promise<Float32Array>((ok, no) => {
        w.onmessage = ({ data }: MessageEvent<Tell>) => {
          if ('share' in data) far(0.4 * data.share);
          else if ('part' in data) far(0.4 + 0.2 * data.part);
          else if ('heard' in data) ok(data.heard);
          else if ('failed' in data) no(new Error(data.failed));
        };
        w.onerror = () => no(new Error('worker'));
        w.postMessage({ hear: own! } satisfies Ask);
      }).finally(() => w.terminate());
    })();
    heardBy.set(id, it);
    it.catch(() => {
      if (heardBy.get(id) === it) heardBy.delete(id);
    });
    return it;
  }
  let fresh = '',
    freshTone: Float32Array | undefined,
    like: { colour: Float32Array; text: string } | undefined; // the voice that is being copied, how its sound is corrected, and what it is compared with
  const learning = new Map<string, Promise<void>>();
  /** A voice is learnt once, however many wait for it. */
  function learn(id: string) {
    if (mate()) return Promise.resolve();
    const now = learning.get(id);
    if (now) return now;
    const it = learn_(id).finally(() => {
      if (learning.get(id) === it) learning.delete(id);
    });
    learning.set(id, it);
    return it;
  }
  async function learn_(id: string) {
    for (let turn = 0; !learnt.has(id); turn++) {
      try {
        const known = isOwn(id) ? await heardOwn(id) : new Float32Array(0);
        return await new Promise<void>((ok, no) => {
          learned.set(id, { ok, no });
          ask({ voice: id, known, tone: owns.find(v => v.id === id)?.tone, like: id === fresh ? like : undefined });
        });
      } catch (e) {
        // a phone gives memory back a little later than it is freed
        if (turn > 1 || !/memory|backend|worker/i.test(String(e))) throw e;
        console.warn('voice', e);
        speech?.terminate();
        speech = undefined;
        learnt.clear();
        await wait(1.5);
      }
    }
  }
  let group = 'w',
    mixing = false;
  const tongues = $<HTMLSelectElement>('tongue');
  tongues.disabled = true;
  tongues.append(...Object.entries(TONGUES).map(([id, t]) => new Option(id === 'en' ? t.own : `${t.own} · ${t.name}`, id)));
  /** Everybody speaks, understands and answers in this language from now on. */
  tongues.onchange = () => {
    if (speaking) quiet();
    const last = TONGUES[tongue].line;
    tongue = tongues.value;
    try {
      localStorage.setItem('avatar-language', tongue);
    } catch {
      /* Then it is only for this visit. */
    }
    for (const r of [...Object.values(roles_), ...mine_]) delete r.hi; // they said hello in the other language
    mixing = false;
    const before = isOwn(voice) ? 'af_heart' : voice;
    voice = isMe(who_)
      ? tongue === 'en'
        ? woman(before)
          ? 'af_heart'
          : 'am_michael'
        : `${tongue}:${woman(before) ? 'F1' : 'M1'}`
      : voiceOf(who_);
    if (!text.value.trim() || text.value === last || text.value === text.defaultValue)
      text.value = tongue === 'en' ? text.defaultValue : TONGUES[tongue].line;
    text.lang = tongue;
    speakAs(voice);
  };
  /** Somebody whose browser speaks another of the languages hears about it once. */
  const theirs_ = (navigator.languages ?? [navigator.language]).map(l => l.slice(0, 2).toLowerCase())[0];
  if (theirs_ !== 'en' && theirs_ in TONGUES && tongue === 'en' && !saidIn)
    setTimeout(() => {
      if (news.textContent || speaking || ear) return;
      const b = Object.assign(document.createElement('button'), {
        type: 'button',
        lang: theirs_,
        textContent: TONGUES[theirs_].own,
        onclick: () => {
          tell();
          tongues.value = theirs_;
          tongues.dispatchEvent(new Event('change'));
        },
      });
      news.replaceChildren('🌍 They also speak ', b);
    }, 1500);
  const MIC_ = $('clone').querySelector('svg')!.outerHTML,
    isPlain = (n: string) => /^My voice( \d+)?$/.test(n);
  /** Another name for a person of one's own. */
  function namePerson(id: string, to: string) {
    const p = me_(id),
      n = to.replace(/\s+/g, ' ').trim();
    if (!p || !n || n === p.name) return;
    p.name = n;
    if (!shots.has(id)) void keep.person(p).catch(full); // somebody new is kept with their name once the face is there
    people();
    if (id === who_) souls();
  }
  /** Another name for a voice of one's own. */
  function nameVoice(id: string, to: string) {
    const v = owns.find(o => o.id === id),
      n = to.replace(/\s+/g, ' ').trim();
    if (!v || !n || n === v.name) return;
    v.name = n;
    void keep
      .go<void>('readwrite', s => {
        s('voices').put(v);
      })
      .catch(full);
    voices();
  }
  const groupOf = (id: string) => VOICES[id.split('+')[0]]?.group ?? group;
  /** Chooses a voice and lets it introduce itself. */
  function speakAs(id: string) {
    voice = id;
    filmed();
    theirVoice();
    if (!id.includes('+')) mixing = false;
    voices();
    void sample(id);
  }
  /** One's own person keeps the voice they were given last. */
  function theirVoice() {
    const p = me_();
    if (p && p.voice !== voice) {
      p.voice = voice;
      if (!shots.has(p.id)) void keep.person(p).catch(console.warn);
    }
  }
  function voices() {
    tongue = tongueOf(voice); // somebody kept with another language brings it along; a copied voice speaks English
    const other = tongue !== 'en';
    if (other) group = tongue;
    else if (!(group in GROUPS)) group = groupOf(voice) in GROUPS ? groupOf(voice) : 'w';
    tongues.value = tongue;
    $('groups').hidden = other;
    $('tongue-note').hidden = !other;
    $('lines').hidden = other; // they are English
    choice(
      $('groups'),
      Object.entries(GROUPS).map(([id, label]) => ({
        id,
        label,
        draw: b => {
          b.textContent = label;
        },
      })),
      id => {
        group = id;
        voices();
      },
    )(group);
    choice(
      $('owns'),
      owns.map(v => ({
        id: v.id,
        label: v.name,
        draw: b => {
          b.innerHTML = MIC_;
          b.append(v.name);
          mineToo(b);
        },
      })),
      speakAs,
    )(voice);
    $('owns').hidden = !owns.length;
    choice(
      $('voices'),
      [
        ...Object.entries(VOICES)
          .filter(([, v]) => v.group === group)
          .map(([id, v]) => [id, v.name, v.flag]),
      ].map(([id, label, flag]) => ({
        id,
        label,
        draw: b => {
          b.textContent = flag ? `${label} ${flag}` : label;
        },
      })),
      speakAs,
    )(voice);
    noted();
    // Tense-neutral on purpose: this label outlives any one utterance, so it must never claim speech that ended.
    who.textContent = isOwn(voice)
      ? `Voice: the one you added${isPlain(called(voice)) ? '' : `, ${called(voice)}`}.`
      : mate()
        ? 'Voice: your computer’s own.'
        : `Voice: ${called(voice)}.`;
    $('clone').lastElementChild!.textContent = owns.length ? 'Add another voice' : 'Add your own voice';
    $('mixer').hidden = !mixing;
    $('mix').ariaExpanded = String(mixing);
    if (!mixing) return;
    const [two, much = '0.5'] = voice.split('@'),
      [a, b] = two.split('+');
    for (const [at, now] of [
      ['mix-a', a],
      ['mix-b', b],
    ] as const) {
      const box = $<HTMLSelectElement>(at);
      if (box.dataset.of !== tongue) {
        box.dataset.of = tongue;
        box.replaceChildren();
        for (const [g, label] of Object.entries(tongue === 'en' ? GROUPS : { [tongue]: TONGUES[tongue].own })) {
          const o = Object.assign(document.createElement('optgroup'), {
            label,
          });
          for (const [id, v] of Object.entries(VOICES)) if (v.group === g) o.append(new Option(v.name, id));
          box.append(o);
        }
      }
      box.value = now;
    }
    $<HTMLInputElement>('mix-much').value = much;
  }
  const any = (not = '') => {
    const l = Object.keys(VOICES).filter(v => v !== not);
    const same = l.filter(v => VOICES[v].group === group || (tongue === 'en' && !v.includes(':')));
    return same[Math.floor(Math.random() * same.length)];
  };
  $('mix').onclick = () => {
    if (mixing) {
      mixing = false;
      if (voice.includes('+')) voice = voice.split('+')[0];
      return voices();
    }
    const a = isOwn(voice) ? voiceOf(who_) : voice.split('+')[0];
    mixing = true;
    speakAs(`${a}+${any(a)}@0.5`);
  };
  for (const at of ['mix-a', 'mix-b', 'mix-much'])
    $(at).onchange = () => {
      const [a, b, much] = ['mix-a', 'mix-b', 'mix-much'].map(x => $<HTMLInputElement>(x).value);
      speakAs(`${a}+${a === b ? any(a) : b}@${much}`);
    };
  $('surprise').onclick = () => {
    const a = any(voice);
    group = groupOf(a);
    mixing = Math.random() < 0.6;
    speakAs(mixing ? `${a}+${any(a)}@${(0.3 + 0.4 * Math.random()).toFixed(2)}` : a);
  };
  voices();

  // Reading aloud for it.
  const mic = $<HTMLDialogElement>('mic'),
    start = $<HTMLButtonElement>('mic-go'),
    level = $<HTMLMeterElement>('mic-level'),
    mine = $<HTMLInputElement>('mic-own'),
    said = $('mic-news');
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  let taking_: { stop(): Promise<Float32Array>; readonly seconds: number } | undefined,
    taken = 0,
    give = () => {},
    stage: 'start' | 'recording' | 'again' | 'ready' = 'start';
  const LABEL = { start: 'Start recording', recording: 'Done', again: 'Try again', ready: 'Hear my voice' },
    whose_ = $<HTMLInputElement>('mic-name');
  whose_.onkeydown = e => {
    if (e.key === 'Enter') whose_.blur();
  };
  whose_.onchange = () => {
    if (stage === 'ready') nameVoice(fresh, whose_.value);
  };
  const at = (to: typeof stage, words: string) => {
    stage = to;
    start.textContent = to === 'ready' && asking ? 'Use this voice' : LABEL[to];
    start.disabled = !mine.checked;
    said.textContent = words;
    compare.hidden = to !== 'ready';
  };
  // The recording can be heard next to the copy until the window is closed; it is not kept.
  const compare = $('mic-compare'),
    HELLO = 'Hello! This is my new avatar, and this is my own voice. Pretty wild, right?';
  let recorded: Float32Array | undefined,
    hush = () => {};
  $('mic-mine').onclick = () => {
    hush();
    const c = new AudioContext({ sampleRate: 24000 }),
      b = c.createBuffer(1, recorded!.length, 24000),
      s = new AudioBufferSourceNode(c, { buffer: b });
    b.copyToChannel(recorded as Float32Array<ArrayBuffer>, 0);
    s.connect(c.destination);
    s.start();
    hush = () => {
      hush = () => {};
      void c.close().catch(() => {});
    };
    s.onended = () => hush();
  };
  $('mic-redo').onclick = () => {
    hush();
    void take(++taken);
  };
  $('clone').onclick = () => {
    if (speaking) quiet();
    $('mic-text').textContent =
      `This is my own voice, and I am happy to make a copy of it. Today is ${DAYS[new Date().getDay()]}. I just took a short walk by the water, and now I would like to hear what my new avatar has to say.`;
    whose_.value = '';
    mine.checked = false; // somebody else may be reading now
    at('start', 'Somewhere quiet works best. Takes about 12 seconds.');
    mic.showModal();
  };
  mine.onchange = () => {
    start.disabled = !mine.checked;
  };
  $('mic-end').onclick = () => mic.close();
  mic.onclose = () => {
    hush();
    recorded = undefined;
    taken++;
    give();
    far = () => {};
    level.classList.remove('far');
    level.value = 0;
  };
  start.onclick = () => {
    if (stage === 'recording') give();
    else if (stage === 'ready') {
      mic.close();
      if (asking) done_();
      else void first();
    } else if (stage === 'again' && own) void copy(++taken);
    else void take(++taken);
  };
  /** Records until Done is pressed. */
  async function take(now: number) {
    start.disabled = true;
    said.textContent = 'Your browser asks for the microphone now. Choose Allow.';
    mute();
    const c = new AudioContext(),
      from = await open({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
    const off = () => {
      if (typeof from !== 'string') for (const t of from.getTracks()) t.stop();
      audioFor('playback');
      void c.close().catch(() => {});
    };
    if (now !== taken) return off();
    if (typeof from === 'string') {
      off();
      return at('start', from);
    }
    let sound: Float32Array = new Float32Array(0);
    try {
      void c.resume().catch(() => {});
      taking_ = await record(c, from, x => {
        level.value = Math.min(1, 7 * x);
      }); // as it was heard: a cleaner here (30 Dec) made people sound like somebody else
      if (now !== taken) return off();
      at('recording', 'Recording… read the text, then press Done.');
      await Promise.race([
        new Promise<void>(ok => {
          give = ok;
        }),
        wait(20),
      ]);
      start.disabled = true;
      sound = await taking_.stop();
    } catch (e) {
      console.warn(e);
    }
    off();
    level.value = 0;
    if (now !== taken) return;
    const clear = tidy(sound);
    if (typeof clear === 'string') return at('start', clear);
    own = clear;
    fresh = `own-${Date.now().toString(36)}`;
    freshTone = undefined;
    like = {
      colour: colour(clear),
      text: $('mic-text')
        .textContent!.split(/(?<=\.) /)
        .filter((_, i) => i !== 1)
        .join(' ')
        .replace(/,[^,]*$/, '.'),
    }; // most of what was read, for the copy to read too
    await copy(now);
  }
  /** Makes the copy, and says how far it is. */
  async function copy(now: number) {
    start.disabled = true;
    start.textContent = 'Copying…';
    level.classList.add('far');
    let seen = performance.now(),
      most = 0;
    const slow = new Promise<never>((_, no) => {
      const i = setInterval(() => {
        if (now !== taken) {
          clearInterval(i);
          no(new Error('closed'));
        } else if (performance.now() - seen > 75000) {
          clearInterval(i);
          no(new Error('no answer'));
        }
      }, 300);
    });
    far = part => {
      seen = performance.now();
      level.value = most = Math.max(most, part);
      said.textContent = `Copying your voice… ${Math.round(100 * most)}%`;
    };
    far(0.01);
    try {
      if (phone) {
        // one heavy thing after the other: a photo that is being learnt is finished first
        const wait_ = setInterval(() => {
          seen = performance.now();
          said.textContent = 'Finishing your photo first…';
        }, 300);
        await ready_
          ?.then(
            e => e.free(),
            () => {},
          )
          .finally(() => clearInterval(wait_));
        clearInterval(wait_);
        if (now !== taken) return;
        rest(); // the face makes room; it comes back by itself
      }
      await Promise.race([learn(fresh), slow]);
      if (now !== taken) return;
      const used = new Set(owns.map(v => v.name));
      let n = 1;
      const base_ = whose_.value.replace(/\s+/g, ' ').trim() || 'My voice';
      let name = base_;
      while (used.has(name)) name = `${base_} ${++n}`;
      const it: keep.Voice = { id: fresh, name, at: Date.now(), tone: freshTone };
      recorded = own;
      owns.unshift(it);
      voice = fresh;
      own = like = undefined; // only the copy stays
      theirVoice();
      {
        const p = me_();
        if (asking && p && base_ !== 'My voice' && /^Me( \d+)?$/.test(p.name)) {
          p.name = base_;
          void keep.person(p).catch(console.warn);
          souls();
          people();
        }
      } // the photo is most likely theirs too
      voices();
      void heardBy
        .get(it.id)!
        .then(x => keep.voice(it, x))
        .then(() => keep.stay(), full);
      level.value = 1;
      at('ready', 'Your voice is ready. Compare it with your recording. If they are not alike, record it again a bit closer.');
    } catch (e) {
      console.warn(e);
      if (now !== taken) return;
      heardBy.delete(fresh);
      speech?.terminate();
      speech = undefined;
      learnt.clear();
      at(
        'again',
        `The copy did not work this time. Press Try again, you need not read it again. (${String((e as Error)?.message ?? e).slice(0, 70)}, ${__BUILD__})`,
      );
    }
    level.classList.remove('far');
  }
  /** The first words in one's own voice, from whoever is on the screen. */
  async function first() {
    step('talk');
    await introduce((text.value = HELLO));
  }
  /** Without the silence around it and at a steady loudness; or what is wrong with it. */
  function tidy(x: Float32Array): Float32Array | string {
    const n = 480,
      loud: number[] = [];
    for (let i = 0; i + n <= x.length; i += n) loud.push(Math.sqrt(x.subarray(i, i + n).reduce((a, v) => a + v * v, 0) / n));
    const top = [...loud].sort((a, b) => b - a)[Math.floor(loud.length * 0.1)] ?? 0,
      on = loud.map(v => v > top * 0.12);
    const talk = on.filter(Boolean).length * 0.02;
    if (top < 0.0008) return 'The microphone gave no sound. Check that no other app is using it, then try again.'; // how loud it is matters little: phones differ, and it is made louder below
    if (talk < 4) return `I only heard ${Math.round(talk)} seconds of your voice. Read the whole text, a bit closer to the microphone.`;
    const y = x
        .slice(Math.max(0, on.indexOf(true) * n - 1200), Math.min(x.length, (on.lastIndexOf(true) + 1) * n + 2400))
        .subarray(0, 24000 * 14)
        .slice(),
      most = y.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
    return y.map(v => (v * 0.8) / most);
  }

  const kept_ = (x: Float32Array) => {
    const y = tidy(x);
    return typeof y === 'string' ? undefined : y;
  };

  // Talking.
  let ctx: AudioContext | undefined,
    lips: AudioLipsync | undefined,
    job = 0,
    speaking = false,
    sampling = false,
    sources: AudioBufferSourceNode[] = [],
    stats = { ask: 0, first: 0, rate: 0, gaps: 0 };
  const lipModel = () => import('../src/lipsync/voices/own.json').then(m => m.default as VoiceModel);
  const createLips = async () => {
    lips ??= await (coming ??= createAudioLipsync(ctx!, lipModel()));
  };
  let coming: Promise<AudioLipsync> | undefined;
  /** No sound any more. A phone changes its way to the loudspeaker when the microphone opens or closes, and a context from before can
   * stay silent although it runs: every conversation gets a new one, and so does what comes after it. */
  function mute() {
    if (ctx) {
      ctx.onstatechange = null;
      void ctx.close().catch(() => {});
    }
    ctx = lips = coming = undefined;
  }
  /** The way to the loudspeaker; to be called while a tap is being answered, or a phone does not start it. */
  function out(call = false) {
    if (!ear && !call) audioFor('playback'); // also with the phone on silent
    const c = (ctx ??= new AudioContext());
    c.onstatechange = () => {
      if (c === ctx && c.state !== 'running' && c.state !== 'closed' && (ear || speaking)) void c.resume().catch(() => {});
    }; // after a phone call, for example
    void c.resume().catch(() => {});
    return c;
  }
  /** The time in the sound of a moment on the page. What the browser says about it is not believed when it is far off. */
  const moment = (c: AudioContext, when: number) => {
    const plain_ = c.currentTime + (when - performance.now()) / 1000,
      o = c.getOutputTimestamp(),
      told = o.performanceTime ? o.contextTime! + (when - o.performanceTime) / 1000 : plain_;
    return Math.abs(told - plain_) < 0.5 ? told : plain_;
  };
  function quiet() {
    job++;
    device.hush();
    for (const s of sources) s.stop();
    sources = [];
    lips?.silence();
    alive?.hush();
    speech?.postMessage({ stop: true } satisfies Ask);
    speaking = sampling = plainly = false;
    speak.textContent = 'Speak';
    load.hidden = true;
    // Status must match reality after a stop/finish: clear transient banners (a newer, unrelated message keeps
    // the banner) and refresh the face-mode line so "simple mouth" does not linger once nothing is speaking.
    if (/^(A simple mouth|Loading the voice|One moment|Waking up)/.test(news.textContent ?? '')) tell();
    how(why_);
  }
  let warming: Promise<void> | undefined,
    waited = false, // once is enough
    plainly = false; // speaking with the simple mouth because the full face is not there yet
  /** The voice and the face of whoever is on the screen wake up while somebody is still writing, so that they speak as soon as the button is pressed. */
  function warm() {
    usedAt = performance.now();
    if (ear || asking || (isMe(who_) && weak) || (has(voice) && ((alive && !alive.gone) || !good))) return warming ?? Promise.resolve();
    return (warming ??= (async () => {
      await asked;
      const heard = learn(voice);
      if (phone) await heard; // one thing after the other: memory
      await Promise.all([heard, isMe(who_) ? wake() : rouse()]);
    })().finally(() => {
      warming = undefined;
    }));
  }
  const saveData = () => !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
  const early = () => {
    if (saveData()) return; // data-saver means it: no speculative downloads
    void warm().catch(e => console.warn('warm', e));
  };
  // Pre-warm on first real intent, so Speak/Talk does not pay the whole first load: on a computer the first
  // pointer or key anywhere; on a phone, opening the Say tab (memory and data stay respected via warm()'s guards).
  let prewarmed = false;
  const prewarm = () => {
    if (prewarmed) return;
    prewarmed = true;
    early();
  };
  if (!phone) {
    addEventListener('pointerdown', prewarm, { once: true });
    addEventListener('keydown', prewarm, { once: true });
  }
  $('t-talk').addEventListener('click', () => early());
  text.addEventListener('focus', () => early());
  text.addEventListener('input', () => {
    filmed();
    if (text.value.trim()) early();
  });
  /** Says that it takes a moment, but only when it does. */
  const patience = (mine: number) => {
    setTimeout(() => {
      if (mine === job && speaking && !stats.first && !news.textContent) tell('One moment…');
    }, 700);
  };
  async function say() {
    const line = text.value.trim();
    if (speaking && !sampling) return quiet();
    if (sampling) quiet();
    if (!line) return text.focus();
    if (isMe(who_) && weak) return void film(line);
    if (isMe(who_) && tempo.held()) return tell(PLAIN.held);
    if (typeof WebAssembly === 'undefined' && !mate()) return tell(STRICT);
    speak.textContent = 'Stop';
    made.pause();
    made.hidden = true;
    tell();
    const now = ++job,
      sayAsked = performance.now(),
      faceWasReady = !!alive;
    speaking = true;
    stats.first = 0;
    patience(now);
    out();
    try {
      try {
        const up = warm();
        if (isMe(who_) || alive) await up;
        else {
          // The voice does not wait for ever for the face.
          setTimeout(() => {
            if (now === job && speaking && !stats.first && !plainly && !alive && load.hidden) tell(`Waking up ${PEOPLE[who_].name}…`);
          }, 2500);
          const late = await Promise.race([
            up.then(() => false),
            learn(voice)
              .then(() => wait(waited ? 0.5 : 12))
              .then(() => true),
          ]);
          if (late && now === job && !alive) {
            plainly = waited = true;
            load.hidden = true;
            await meanwhile();
            tell(SOON);
            void up
              .catch(() => {})
              .then(() => {
                if (news.textContent === SOON) tell();
              });
          }
        }
      } catch (e) {
        if (now !== job || !isMe(who_)) throw e;
        console.warn('live', e); // this device cannot draw them as they speak: then as a video
        rest();
        return void film(line);
      }
      if (now !== job) return;
      await voiced(
        (async function* () {
          yield line;
        })(),
      );
      recordLatency({
        at: Date.now(),
        route: 'SAY',
        faceReadyMs: faceWasReady ? 0 : faceReadyAt > sayAsked ? faceReadyAt - sayAsked : undefined,
        firstSoundMs: stats.first || undefined,
        gaps: stats.gaps,
      });
    } catch (error) {
      console.warn(error);
      quiet();
      tell('The voice did not start. Check the connection and try again.');
    }
  }
  /** Speaks these pieces, each as soon as it is there. */
  async function voiced(pieces: AsyncIterable<string>, began_?: () => void): Promise<void> {
    speaking = true;
    const id = ++job,
      asked = performance.now();
    if (mate()) return spoken(pieces, id, began_);
    const c = out(),
      words: string[] = [];
    let late = false,
      all_ = false;
    // Hard first-sound deadline: a first-visit voice download must never sit in "Stop" indefinitely. If the
    // voice is not ready in time, say so plainly and stop cleanly instead of hanging.
    const FIRST_SOUND_MS = 20000;
    try {
      await Promise.race([
        (async () => {
          await createLips();
          await learn(voice);
        })(),
        wait(FIRST_SOUND_MS / 1000).then(() => {
          throw new Error('voice deadline');
        }),
      ]);
    } catch (e) {
      if (id === job && (e as Error).message === 'voice deadline') {
        tell('The voice is taking too long to load. Check the connection and try again.');
        quiet();
      }
      throw e;
    }
    if (id !== job) return;
    tell();
    const held: Float32Array<ArrayBuffer>[] = [];
    let made = 0,
      at = 0,
      due = 0,
      began = 0,
      started = false,
      pool: Float32Array<ArrayBuffer>[] | undefined,
      pooled = 0,
      last = 0,
      pace = 2;
    await new Promise<void>((ok, no) => {
      const gone = setInterval(() => {
          if (id !== job) return end();
          // Hard deadline, whatever the device: no first sound in 20 s means stop waiting on this voice.
          if (!started && performance.now() - asked > 20000) {
            late = true;
            speech?.terminate();
            speech = undefined;
            learnt.clear();
            return end();
          }
          // no sound yet, and far slower than it would be heard: the device's own voice takes over
          const time = (performance.now() - began) / 1000;
          if (started || !began || time < 6 || made > time * 0.4 || dumb || phone || isMe(who_) || !device.find(tongue, true)) return;
          late = true;
          speech?.terminate(); // it would go on with the whole sentence
          speech = undefined;
          learnt.clear();
          tempo.note('voice');
          slow_ = true;
          voices();
          end();
        }, 100),
        end = () => {
          clearInterval(gone);
          ok();
        };
      const body = alive; // one's own photo: it says when the sound may begin
      function put(sound: Float32Array<ArrayBuffer>) {
        const buffer = c.createBuffer(1, sound.length, 24000),
          s = new AudioBufferSourceNode(c, { buffer });
        buffer.copyToChannel(sound, 0);
        s.connect(body ? c.destination : lips!.node);
        const soon = c.currentTime + 0.03;
        if (body && started && at < soon) body.pause(soon - at);
        if (body && started) body.speech(sound);
        at = Math.max(at, soon);
        s.start(at);
        at += buffer.duration;
        sources.push(s);
      }
      /** Speaks on; if the voice did not keep up, it waits once until enough is there. */
      function on(sound: Float32Array<ArrayBuffer> | undefined, final = false) {
        if (sound && !pool && at < c.currentTime + 0.04) {
          pool = [];
          pooled = 0;
          stats.gaps++;
        }
        if (!pool) {
          if (sound) put(sound);
          return;
        }
        if (sound) {
          pool.push(sound);
          pooled += sound.length / 24000;
        }
        if (!final && pooled < 0.4 + Math.max(0, due - made) * Math.max(0, 1.1 - pace)) return;
        const all = pool;
        pool = undefined;
        for (const s of all) put(s);
      }
      let asked_ = false,
        ended = false;
      function go() {
        if (asked_) return;
        asked_ = true;
        if (!held.length) return end();
        let begun = false;
        // A face that does not answer must not keep the voice back.
        setTimeout(() => {
          if (begun || id !== job) return;
          body!.hush();
          start(performance.now() + 60);
        }, 8000);
        body!.go(start);
        function start(when: number) {
          if (begun || id !== job) return;
          begun = true;
          at = moment(c, when);
          const n = held.length;
          for (const s of held.splice(0, n)) put(s);
          started = true;
          stats.first = performance.now() - asked;
          began_?.();
          if (ended) {
            body!.over();
            setTimeout(end, Math.max(0, at - c.currentTime) * 1000 + 150);
          }
        }
        if (ended) body!.over();
      }
      hear = t => {
        if (id !== job || !('job' in t) || t.job !== id) return;
        if ('failed' in t) {
          clearInterval(gone);
          return no(new Error(t.failed));
        }
        if ('text' in t) return lips!.say(`${t.text} `);
        if ('sound' in t) {
          const sound = t.sound as Float32Array<ArrayBuffer>;
          (window as { keep?: Float32Array[] }).keep?.push(sound.slice());
          made += sound.length / 24000;
          const rate = made / ((performance.now() - began) / 1000);
          stats = { ask: asked, first: stats.first, rate, gaps: stats.gaps };
          const now_ = performance.now();
          if (last) pace += 0.4 * (sound.length / 24 / Math.max(1, now_ - last) - pace);
          last = now_; // lately
          if (started) return on(sound);
          if (body) {
            body.speech(sound);
            held.push(sound);
            if (made < Math.max(0.8, 0.8 + due * Math.max(0, 1.08 - rate)) && made < due) return;
            return go();
          }
          held.push(sound);
          if (made < 0.2 + due * Math.max(0, 1.08 - rate) && made < due) return; // a slow device makes some first
        }
        if (started) on(undefined, true);
        if (body && !started) {
          ended = true;
          return go();
        }
        if (!started) {
          started = true;
          lips!.play();
          for (const s of held) put(s);
          stats.first = performance.now() - asked;
          began_?.();
        }
        if ('end' in t && body) {
          body.over();
          setTimeout(end, Math.max(0, at - c.currentTime) * 1000 + 150);
          return;
        }
        if ('end' in t) {
          lips!.finish();
          setTimeout(end, Math.max(0, at - c.currentTime + lips!.lagSec) * 1000 + 150);
        }
      };
      void (async () => {
        for await (const piece of pieces) {
          if (id !== job) return;
          began ||= performance.now();
          words.push(piece);
          if (late) continue;
          due += piece.length / 15;
          ask({ say: piece, voice, job: id, more: true });
        }
        all_ = true;
        if (id === job && !late) ask({ say: '', voice, job: id });
      })().catch(e => {
        clearInterval(gone);
        no(e as Error);
      });
    });
    if (late && id === job && !mate())
      tell('The voice is taking too long to load. Check the connection and try again.');
    if (late && id === job)
      return spoken(
        (async function* () {
          for (let i = 0; ; i++) {
            while (i >= words.length && !all_ && id === job) await wait(0.05);
            if (i >= words.length) return;
            yield words[i];
          }
        })(),
        id,
        began_,
      );
    if (id === job) quiet();
  }
  /** The same with the voice of this device and the simple mouth. */
  async function spoken(pieces: AsyncIterable<string>, id: number, began_?: () => void): Promise<void> {
    if (alive) {
      good = false; // the full face follows a sound, and this voice gives none
      how('slow');
      rest();
      await simple(who_).catch(console.warn);
      people();
      filmed();
    }
    if (canvas.style.opacity !== '1' && PEOPLE[who_]) await simple(who_).catch(console.warn);
    const asked = performance.now();
    let first = true;
    const all = pieces[Symbol.asyncIterator]();
    for (let n; !(n = await all.next()).done;) {
      const piece = n.value,
        v = mate();
      if (id !== job || !v) break;
      if (!piece.trim()) continue;
      try {
        await device.speak(piece, v, () => {
          if (id === job && first) {
            first = false;
            stats.first = performance.now() - asked;
            tell();
            began_?.();
          }
        });
      } catch (e) {
        if (!first || id !== job) throw e;
        console.warn('device voice', e); // then ours after all, however long it takes
        dumb = true;
        tell('One moment, this computer needs a while for the voice…');
        return voiced(
          (async function* () {
            yield piece;
            for (let n; !(n = await all.next()).done;) yield n.value;
          })(),
          began_,
        );
      }
    }
    if (id === job) quiet();
  }

  // Talking with it: the microphone stays open, and it listens again after each answer.
  const chat = $('chat'),
    state = $('state'),
    you = $('you'),
    reply = $('reply'),
    live = $<HTMLButtonElement>('live'),
    skip = $<HTMLButtonElement>('skip'),
    SAY = {
      none: 'I can speak and listen, but I have no brain yet. Tap the line above the Talk button to give me one.',
      enough: 'I have talked a lot today, and now I need a rest. Come back tomorrow!',
      slow: 'Hold on, that was a lot at once. Give me a few seconds.',
      away: 'Sorry, I lost my thought. Could you say that again?',
      off: 'There is no internet right now, and I need it to think of an answer. But type something under Say, and I will speak it.',
    };
  let ear: Ear | undefined,
    visit = 0,
    past: { q: string; a: string }[] = [],
    spokeThisCall = false,
    echo = false,
    echoes = 0,
    thinking: AbortController | undefined,
    quietSince = 0,
    parts_ = { ears: 0, voice: 0, brain: 0 },
    times: { q: string; a: string; first: number }[] = [];
  const show = (words: string, busy = false, off = false) => {
    state.lastElementChild!.textContent = words;
    state.className = busy ? 'busy' : off ? 'off' : '';
  };
  const local = () => mind.local; // thinking on this device
  const ready = () =>
    parts_.ears === 1 && has(voice) && (!local() || parts_.brain === 1) && (isMe(who_) || good ? !!alive && !alive.gone : true);
  function idle() {
    if (!ear || speaking || thinking) return;
    skip.disabled = true;
    if (ready()) show(echo ? 'Your turn. I am listening.' : 'I am listening…');
    else if (parts_.ears === 1 && has(voice) && local() && parts_.brain < 1) show('Waking up its brain on this device…', true);
    else if (parts_.ears === 1 && has(voice)) show(isMe(who_) ? 'Waking up your photo…' : `Waking up ${PEOPLE[who_].name}…`, true);
    else
      show(`Getting ready, only the first time… ${Math.round(100 * (parts_.ears * 0.65 + (has(voice) ? 1 : parts_.voice) * 0.35))}%`, true);
  }
  let tired = 0; // the brain sleeps in when nobody talks for a while
  function hangUp(why?: string, again = 'Try again') {
    lower(false);
    visit++;
    thinking?.abort();
    thinking = undefined;
    if (speaking) quiet();
    ear?.stop();
    ear = undefined;
    void eye();
    mind.trying(false);
    clearTimeout(tired);
    if (phone) {
      own_brain.end();
      parts_.brain = 0;
    } else
      tired = window.setTimeout(() => {
        if (!ear) {
          own_brain.end();
          parts_.brain = 0;
        }
      }, 120e3); // room for other things
    rest();
    mute();
    audioFor('playback');
    if (why) {
      show(why, false, true);
      skip.disabled = false;
      skip.textContent = again;
      return;
    }
    chat.hidden = true;
    sheet.classList.remove('on');
    live.focus({ preventScroll: true });
  }
  async function call() {
    if (speaking) quiet();
    const mine = ++visit;
    lost = 0;
    spokeThisCall = false;
    past = [...memOf().turns];
    you.textContent = reply.textContent = '';
    skip.textContent = 'Skip';
    skip.disabled = true;
    chat.hidden = false;
    sheet.classList.add('on');
    chat.scrollTop = 0;
    tell();

    show('Your browser asks for the microphone now. Choose Allow.', true);
    mute();
    out(true); // in case the one made below may not start
    const from = await open({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    if (typeof from === 'string') {
      if (mine === visit) hangUp(from);
      return;
    }
    if (mine !== visit) {
      for (const t of from.getTracks()) t.stop();
      return;
    }
    const late = new AudioContext(); // made after the phone switched to talking and listening
    void late.resume().catch(() => {});
    for (let i = 0; i < 12 && late.state !== 'running'; i++) await wait(0.05);
    if (mine !== visit || late.state !== 'running') void late.close().catch(() => {});
    else {
      mute();
      ctx = late;
    }
    if (mine !== visit) {
      for (const t of from.getTracks()) t.stop();
      return;
    }
    const deaf = (why: string) => {
      if (mine === visit) hangUp(`I cannot hear you on this device right now. Try again. (${why.slice(0, 90)}, ${__BUILD__})`);
    };
    ears(
      part => {
        parts_.ears = part;
        idle();
      },
      deaf,
      tongue,
    );
    try {
      await Promise.race([ctx!.resume(), wait(3)]);
      if (mine !== visit) {
        for (const t of from.getTracks()) t.stop();
        return;
      }
      if (ctx!.state !== 'running') {
        for (const t of from.getTracks()) t.stop();
        return hangUp('Your phone wants one more tap before I may speak. Press Start.', 'Start');
      } // inside another page the first tap may not count
      const e = await listen(ctx!, from, {
        bar: () => ((!speaking && !thinking && !ready()) || parts_.ears < 1 ? 0 : speaking ? (echo || sampling ? 0 : 2.5) : 1), // it listens when it can understand
        loud: x => state.style.setProperty('--loud', String(speaking || thinking ? 0 : x)),
        start: () => {
          quietSince = performance.now();
          thinking?.abort();
          thinking = undefined;
          if (speaking) quiet();
          alive?.react('listen');
          show('I am listening…');
        },
        pause: () => alive?.react('nod'),
        real: w => {
          const own_ = new Set(plain(reply.textContent!)),
            l = plain(w);
          if (!l.length) return false;
          const other = l.filter(x => !own_.has(x)).length > 0.4 * l.length;
          if (!other && ++echoes > 2) echo = true;
          return other;
        },
        failed: why => {
          if (parts_.ears === 1) deaf(why);
        },
        words: w => {
          if (mine === visit) heard(w);
        },
      });
      if (mine !== visit) return e.stop();
      ear = e;
      from.getAudioTracks()[0].onended = () => {
        if (mine === visit) hangUp('The microphone was switched off. Press Try again.');
      };
      quietSince = performance.now();
      void learn(voice).then(idle, e => {
        if (mine === visit)
          hangUp(`The voice does not start on this device right now. Try again. (${String(e?.message ?? e).slice(0, 90)}, ${__BUILD__})`);
      });
      // A phone gets one thing after the other: starting them all at once takes more memory than it gives.
      if (phone) {
        idle();
        while (mine === visit && !(parts_.ears === 1 && has(voice))) await wait(0.2);
        if (mine !== visit) return;
      }
      const k = local();
      if (k) {
        mind.trying(true);
        const awake = own_brain.begin(k).then(() => {
          parts_.brain = 1;
          idle();
        });
        awake.catch(e => {
          console.warn(e);
          parts_.brain = 0;
          if (mine === visit)
            hangUp(
              `Thinking on this device does not start right now. Try again, or press End and choose Over the internet. (${String(e?.message ?? e).slice(0, 70)}, ${__BUILD__})`,
            );
        });
        if (phone) {
          idle();
          await awake.catch(() => {});
          if (mine !== visit) return;
        }
      }
      if (!isMe(who_)) {
        idle();
        await rouse();
        if (mine !== visit) return;
      } else {
        idle();
        try {
          await wake(mine);
        } catch (error) {
          console.warn(error);
          if (mine === visit)
            hangUp('Your photo cannot talk live on this device. Making a video of it still works: press End, then Say and Make a video.');
          return;
        }
        if (mine !== visit) return;
      }
      await greet(mine);
    } catch (error) {
      console.warn(error);
      for (const t of from.getTracks()) t.stop();
      if (mine === visit) hangUp('Talking did not start here. Try again, or use the newest Safari or Chrome.');
    }
  }
  async function greet(mine: number) {
    if (speaking || thinking || spokeThisCall || you.textContent) return idle(); // they began to talk while the face was waking up
    const r = role_(),
      mem = memOf(),
      returning = (mem.notes.length > 0 || mem.turns.length > 0) && !!(local() || chosen()),
      hi = returning
        ? ((await hail(true)) ?? (!r.role ? (tongue === 'en' ? GREET : TONGUES[tongue].line) : (r.hi ?? GREET)))
        : !r.role
          ? tongue === 'en'
            ? GREET
            : TONGUES[tongue].line
          : (r.hi ?? (await hail()) ?? GREET);
    if (mine !== visit) return;
    if (speaking || thinking || spokeThisCall || you.textContent) return idle();
    if (!returning && hi !== GREET) past.push({ q: 'Hello!', a: hi });
    reply.textContent = hi;
    show('Hello!');
    await voiced(
      (async function* () {
        yield hi;
      })(),
    );
    if (mine === visit) idle();
  }
  // Who somebody is, in the visitor's own words: one for each person, theirs and ours.
  const role_ = (id = who_): keep.Role => (isMe(id) ? me_(id) : roles_[id]) ?? {};
  const named = (id = who_) => {
    const n = me_(id)?.name;
    return n && !/^Me( \d+)?$/.test(n) ? n : '';
  };
  const self = (): Who => {
    const notes = memOf().notes;
    return {
      name: PEOPLE[who_]?.name ?? (named() || 'Me'),
      ...(role_().role ? { role: role_().role } : {}),
      ...(notes.length ? { memories: notes } : {}),
      ...(tongue !== 'en' ? { language: TONGUES[tongue].name, ...(isOwn(voice) ? {} : { she: woman(voice) }) } : {}), // many languages say it differently
    };
  };
  function setRole(id: string, r: keep.Role) {
    const p = me_(id);
    if (p) {
      p.role = r.role;
      p.hi = r.hi;
      if (!shots.has(id)) void keep.person(p).catch(full);
      return;
    } // somebody new is stored with all of it once the face is made
    if (r.role) roles_[id] = r;
    else delete roles_[id];
    try {
      localStorage.setItem(ROLES, JSON.stringify(roles_));
    } catch (e) {
      full(e);
    }
  }
  /** How they say hello as who they are; made once and kept (or freshly tailored when welcoming back someone they remember). */
  async function hail(returning = false) {
    const id = who_,
      r = role_(),
      k = local(),
      prompt = returning
        ? 'The visitor is back for another call. Welcome them back warmly in one or two short spoken sentences, as who you are, naturally using their name or something you remember if it fits.'
        : 'Say hello to me in one short sentence, as who you are.';
    if (k)
      try {
        await own_brain.begin(k);
        let hi = '';
        for await (const l of own_brain.say(
          { system: rules(self(), false), past: returning ? past.slice(-4) : [], said: prompt, most: 55 },
          AbortSignal.timeout(12000),
        ))
          hi += (hi ? ' ' : '') + l;
        if (!ear && phone) {
          own_brain.end();
          parts_.brain = 0;
        }
        if (hi && !returning && role_(id).role === r.role) setRole(id, { role: r.role, hi });
        return hi || undefined;
      } catch (e) {
        console.warn('hello', e);
        return;
      }
    const ask = brain(self());
    if (!ask) return;
    try {
      let hi = '';
      const out = await ask(returning ? `(${prompt})` : ARRIVED, returning ? past.slice(-4) : [], AbortSignal.timeout(15000));
      for await (const x of typeof out === 'string' ? [out] : out) hi += ` ${x}`;
      hi = hi.replace(/\s+/g, ' ').trim();
      if (hi && !returning && role_(id).role === r.role) setRole(id, { role: r.role, hi });
      return hi || undefined;
    } catch (e) {
      console.warn('hello', e);
    }
  }
  const role = $<HTMLTextAreaElement>('role'),
    called_ = $<HTMLInputElement>('called'),
    memList = $<HTMLUListElement>('memories'),
    memEmpty = $('memory-empty'),
    memTurns = $('memory-turns'),
    memForm = $<HTMLFormElement>('memory-form'),
    memIn = $<HTMLInputElement>('memory-in'),
    memClear = $<HTMLButtonElement>('memory-clear');
  let clearSure = 0;

  function saveMemory(m: Memory) {
    m.at = Date.now();
    if (m.notes.length || m.turns.length) memories_.set(m.id, m);
    else memories_.delete(m.id);
    void keep.memory(m).catch(full);
  }
  function learnNotes(id: string, incoming: string[]) {
    if (!incoming.length) return false;
    const cur = memOf(id),
      { notes, changed } = mergeNotes(cur.notes, incoming);
    if (!changed) return false;
    saveMemory({ ...cur, notes });
    if (id === who_) drawMemories();
    people();
    return true;
  }
  function rememberTurn(id: string, turn: { q: string; a: string }) {
    const cur = memOf(id),
      turns = [...cur.turns, turn].slice(-MAX_TURNS);
    saveMemory({ ...cur, turns });
    if (id === who_) drawMemories();
    people();
  }
  function drawMemories() {
    const whoName = PEOPLE[who_]?.name ?? (named() || 'this avatar'),
      cur = memOf();
    $('memory-h').textContent = `What ${whoName} remembers`;
    memTurns.textContent = cur.turns.length
      ? `${cur.turns.length} recent chat ${cur.turns.length === 1 ? 'turn' : 'turns'} saved`
      : '';
    memEmpty.hidden = cur.notes.length > 0;
    memList.hidden = cur.notes.length === 0;
    memClear.hidden = cur.notes.length === 0 && cur.turns.length === 0;
    clearSure = 0;
    memClear.textContent = 'Forget all memories';
    memList.replaceChildren(
      ...cur.notes.map((note, idx) => {
        const li = document.createElement('li'),
          span = Object.assign(document.createElement('span'), { textContent: note }),
          del = Object.assign(document.createElement('button'), {
            type: 'button',
            textContent: '×',
            ariaLabel: `Forget ${note}`,
            onclick: () => {
              const m = memOf(),
                notes = m.notes.filter((_, i) => i !== idx);
              saveMemory({ ...m, notes });
              drawMemories();
              people();
            },
          });
        li.append(span, del);
        return li;
      }),
    );
  }
  memForm.onsubmit = e => {
    e.preventDefault();
    const note = normalizeNote(memIn.value);
    if (!note) return;
    memIn.value = '';
    learnNotes(who_, [note]);
    drawMemories();
  };
  memClear.onclick = () => {
    if (performance.now() - clearSure > 5000) {
      clearSure = performance.now();
      memClear.textContent = 'Tap again to forget everything they remember';
      setTimeout(() => {
        if (clearSure) {
          clearSure = 0;
          memClear.textContent = 'Forget all memories';
        }
      }, 5000);
      return;
    }
    clearSure = 0;
    memories_.delete(who_);
    past = [];
    void keep.forgetMemory(who_).catch(console.warn);
    drawMemories();
    people();
    tell('Memories cleared for this avatar.');
    setTimeout(() => {
      if (news.textContent === 'Memories cleared for this avatar.') tell();
    }, 2500);
  };

  /** Keeps what is written there. */
  function soul() {
    const id = role.dataset.id;
    if (!id || id !== who_) return;
    const p = me_(id),
      n = called_.value.replace(/\s+/g, ' ').trim(),
      t = role.value.trim();
    let new_ = false;
    if (p && n && n !== p.name) {
      p.name = n;
      new_ = true;
      if (!shots.has(id)) void keep.person(p).catch(full);
    }
    if (new_ || t !== (role_(id).role ?? '')) {
      setRole(id, t ? { role: t } : {});
      new_ = true;
    }
    if (new_) {
      people();
      souls();
    }
  }
  function souls() {
    const p = me_(),
      r = role_();
    $('soul-who').textContent = `Who is ${PEOPLE[who_]?.name ?? (named() || 'this')}?`;
    $('soul-name').hidden = !p;
    if (p) called_.value = p.name;
    role.dataset.id = who_;
    role.value = r.role ?? '';
    $('role-no').hidden = !r.role;
    live.lastElementChild!.textContent = `Talk to ${PEOPLE[who_]?.name ?? (named() || 'my photo')}`;
    drawMemories();
  }
  role.onchange = called_.onchange = () => soul();
  $('roles').replaceChildren(
    ...Object.entries({
      '🏴‍☠️ Grumpy pirate':
        'You are Captain Brine, a grumpy pirate from 1702 who secretly loves knitting. You call everybody deckhand and hate mornings.',
      '🏀 Coach': 'You are Coach Dana, a loud and warm basketball coach. You turn everything into a pep talk and shout names of plays.',
      '🎬 Movie villain':
        'You are Doctor Velvet, a very polite movie villain. Your evil plans are always silly, like stealing all the left socks, and you are proud of them.',
      '🍪 Grandma':
        'You are Grandma June, 84. You tell short stories from the old days, worry whether people have eaten, and are much funnier than anybody expects.',
      '🚀 Time traveler':
        'You come from the year 2350 and are on holiday here. Everyday things amaze you, and you keep almost giving away the future.',
      '🗣️ Spanish teacher':
        'You are Lola, a patient Spanish teacher. You speak simple English, teach one Spanish word or phrase in every answer, and ask me to use it.',
      '🎤 Interviewer':
        'You are practicing a job interview with me. Ask one question at a time, listen, and give one short, honest tip after each of my answers.',
    }).map(([label, text]) =>
      Object.assign(document.createElement('button'), {
        type: 'button',
        textContent: label,
        onclick: () => {
          role.value = text;
          soul();
          role.scrollTop = 0;
        },
      }),
    ),
  );
  $('role-go').onclick = async () => {
    if (speaking) quiet();
    soul();
    const id = who_,
      go = $<HTMLButtonElement>('role-go');
    if (!role_().role) return void introduce('Hi! I am just being myself.');
    if (!chosen() && !local()) return tell('Saved. To hear them answer, they need a brain: tap the line above the Talk button.');
    out(); // while the tap still counts
    go.disabled = true;
    tell('Getting into character…');
    const hi = role_().hi ?? (await hail());
    go.disabled = false;
    if (id !== who_ || ear) return;
    if (hi) return void introduce(hi);
    tell(local() ? 'Saved. They will say hello when you talk to them.' : 'Saved, but the language model did not answer. See Answers.');
  };
  $('role-no').onclick = () => {
    role.value = '';
    soul();
    tell('Back to normal.');
    setTimeout(() => {
      if (news.textContent === 'Back to normal.') tell();
    }, 2500);
  };
  /** The words of a sentence. Japanese puts no spaces between them, so there it is each pair of signs. */
  const plain = (t: string) =>
    (t.toLowerCase().match(/[\p{L}\p{M}\p{N}']+/gu) ?? []).flatMap(w =>
      /[\u3040-\u30ff\u4e00-\u9fff]/.test(w) && w.length > 2 ? Array.from({ length: w.length - 1 }, (_, i) => w.slice(i, i + 2)) : w,
    );
  /** The traffic director's decision, shown next to the mind label and logged locally as classifier training data. */
  function decide(q: string): Decision {
    const d = direct(q, { cloudAvailable: !!chosen(), localAvailable: !!local() });
    const label = { STOP: 'Stop', TOOL: 'Tool', LOCAL: 'Local', CLOUD: 'Cloud', ASK: 'Local?' }[d.route];
    $('route').textContent = `· ${label} ${d.confidence.toFixed(2)}`;
    $('route').title = d.reason;
    void keep
      .routeLog({ q, route: d.route, confidence: d.confidence, reason: d.reason, at: Date.now(), micros: d.micros })
      .catch(() => {});
    return d;
  }
  /** Direct commands the director caught: handled without any brain. Timers and the clock are real; the rest say
   * plainly that they are not wired up yet instead of pretending. */
  function tool(q: string, d: Decision) {
    const text = q.toLowerCase(),
      mins = /(\d+(?:\.\d+)?)\s*(second|minute|hour)/.exec(text),
      ms = mins ? +mins[1] * (mins[2] === 'hour' ? 3600e3 : mins[2] === 'minute' ? 60e3 : 1e3) : 0,
      when = mins ? `${mins[1]} ${mins[2]}${+mins[1] === 1 ? '' : 's'}` : '';
    let line: string;
    if (d.tool === 'clock') line = `It is ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`;
    else if ((d.tool === 'timer' || d.tool === 'reminder') && ms > 0) {
      line = d.tool === 'timer' ? `Timer set for ${when}.` : `Okay, I will remind you in ${when}.`;
      setTimeout(() => {
        if (speaking) tell(d.tool === 'timer' ? 'Timer done.' : 'Reminder: the time you asked about is up.');
        else void introduce(d.tool === 'timer' ? 'Timer done.' : 'Reminder: the time you asked about is up.');
      }, ms);
    } else if (d.tool === 'reminder') line = 'Tell me when, like “remind me in 20 minutes”, and I will keep track.';
    else if (d.tool === 'timer') line = 'Tell me how long, like “set a timer for 20 minutes”.';
    else line = 'I heard a direct command, but that tool is not wired up yet.';
    void answer(q, line, true, d);
  }
  function heard(q: string) {
    if (!q) {
      alive?.react('rest');
      return idle();
    }
    spokeThisCall = true;
    const d = decide(q);
    if (d.route === 'STOP') {
      // Hard rule: never reaches a model.
      thinking?.abort();
      thinking = undefined;
      quiet();
      alive?.react('rest');
      return idle();
    }
    alive?.react('think');
    thinking?.abort();
    if (d.route === 'TOOL') return tool(q, d);
    void answer(q, undefined, false, d);
  }
  async function answer(q: string, known?: string, unasked = false, decision?: Decision) {
    const mine = visit,
      target = who_,
      stop = (thinking = new AbortController()),
      asked = performance.now(),
      faceWasReady = !!alive;
    let a = '',
      brainFirstMs: number | undefined;
    if (!unasked && q !== LOOK && q !== SHOW) learnNotes(target, extractFacts(q));
    you.textContent = unasked ? '' : `You: ${q}`;
    reply.textContent = '';
    show('Thinking…', true);

    async function* localLines(k: NonNullable<ReturnType<typeof local>>) {
      try {
        const look = eyes && seeing(q) ? await glance() : undefined;
        if (look === 'dark') {
          yield (reply.textContent = a = 'I cannot see anything right now. Your camera looks dark or covered.');
          return;
        }
        let n = 0; // two sentences about a picture are enough
        for await (const l of own_brain.say(
          {
            system: rules(self(), !!look),
            past: past.slice(k === 'small' ? -6 : -8),
            said: look ? shown(q, side === 'environment') : q,
            look,
          },
          stop.signal,
        )) {
          const t = look ? seen(l, !a, side === 'environment') : l;
          if (!t) continue;
          if (!a && q === LOOK && !/^h(i|ey|ello)\b/i.test(t)) {
            a = 'Oh hi, now I see you!';
            yield a;
          }
          a += (a && ' ') + t;
          reply.textContent = a;
          yield t;
          if (look && (++n === 2 || t === NOTHING)) break;
        }
      } catch (e) {
        if (stop.signal.aborted) return;
        console.warn(e);
      }
    }
    async function* cloudLines() {
      try {
        const ask = brain(self());
        if (!ask) {
          yield (reply.textContent = a = SAY.none);
          return;
        }
        const out = await ask(q, past, stop.signal);
        for await (const x of typeof out === 'string' ? [out] : out) {
          if (stop.signal.aborted) return;
          a += (a && ' ') + x;
          reply.textContent = a;
          yield x;
        }
        if (!a && !stop.signal.aborted) yield (reply.textContent = a = SAY.away);
      } catch (e) {
        if (stop.signal.aborted) return;
        console.warn(e);
        if (!a) yield (reply.textContent = a = /429/.test(String(e)) ? SAY.enough : navigator.onLine ? SAY.away : SAY.off);
      }
    }
    async function* lines() {
      if (known) {
        yield (reply.textContent = a = known);
        return;
      }
      // Canned care/summary shortcuts stay ahead of both brains: they were already a mini-director.
      const fixed = care(q) ?? sum(q);
      if (fixed) {
        yield (reply.textContent = a = fixed);
        return;
      }
      const k = local(),
        route = decision?.route;
      // Route-aware brain choice. Fallbacks are visible in the route indicator, never silent.
      if (route === 'CLOUD' && chosen()) return yield* cloudLines();
      if (route === 'CLOUD' && k) {
        $('route').textContent = '· Local (no cloud set up)';
        return yield* localLines(k);
      }
      if ((route === 'LOCAL' || route === 'ASK') && !k && chosen()) {
        $('route').textContent = '· Cloud (no local brain)';
        return yield* cloudLines();
      }
      if (k) {
        yield* localLines(k);
        if (a || stop.signal.aborted) return;
        // ASK escalation: the local brain came up empty, so the big brain gets its turn.
        if (route === 'ASK' && chosen()) {
          $('route').textContent = '· Cloud (local came up empty)';
          return yield* cloudLines();
        }
        yield (reply.textContent = a = SAY.away);
        return;
      }
      yield* cloudLines();
    }
    async function* timed() {
      for await (const line of lines()) {
        brainFirstMs ??= performance.now() - asked;
        yield line;
      }
    }
    try {
      await voiced(timed(), () => {
        if (thinking === stop) thinking = undefined;
        skip.disabled = false;
        show(echo ? 'Speaking. Tap Skip to stop me.' : 'Speaking. You can interrupt me.');
        times.push({ q, a, first: performance.now() - asked });
      });
    } catch (e) {
      console.warn(e);
      if (mine === visit) hangUp('The voice did not start. Check the connection and try again.');
    }
    recordLatency({
      at: Date.now(),
      route: decision?.route ?? (known ? 'KNOWN' : local() ? 'LOCAL' : 'CLOUD'),
      confidence: decision?.confidence,
      brainFirstMs,
      faceReadyMs: faceWasReady ? 0 : faceReadyAt > asked ? faceReadyAt - asked : undefined,
      firstSoundMs: stats.first || undefined,
      gaps: stats.gaps,
    });
    if (a && mine === visit) {
      past.push({ q, a });
      if (past.length > MAX_TURNS) past = past.slice(-MAX_TURNS);
      if (!unasked && a !== SAY.none && a !== SAY.away && a !== SAY.off && a !== SAY.enough) rememberTurn(target, { q, a });
    }
    if (thinking === stop) thinking = undefined;
    quietSince = performance.now();
    if (mine === visit) idle();
  }
  // It can see: the camera during a talk. The pictures go to the brain on this device and nowhere else, so it needs that one.
  const eyeB = $<HTMLButtonElement>('eye'),
    peek = $('peek'),
    seen_ = peek.querySelector('video')!,
    turn = $<HTMLButtonElement>('turn');
  let eyes: MediaStream | undefined,
    side: 'user' | 'environment' = 'user',
    opening = 0;
  async function eye(on = false) {
    const mine = ++opening;
    for (const t of eyes?.getTracks() ?? []) {
      t.onended = null;
      t.stop();
    }
    eyes = undefined;
    seen_.srcObject = null;
    peek.hidden = true;
    eyeB.ariaPressed = String(on);
    if (!on) return;
    const from = await open({ video: { facingMode: side, width: { ideal: 960 }, height: { ideal: 720 } } });
    if (typeof from === 'string') {
      eyeB.ariaPressed = 'false';
      if (mine === opening) show(from);
      return;
    }
    if (mine !== opening || !ear) {
      for (const t of from.getTracks()) t.stop();
      return;
    }
    eyes = from;
    peek.classList.toggle('me', from.getVideoTracks()[0].getSettings().facingMode !== 'environment');
    peek.hidden = false;
    seen_.srcObject = from;
    from.getVideoTracks()[0].onended = () => void eye();
    await seen_.play().catch(() => {});
    void navigator.mediaDevices.enumerateDevices().then(l => {
      turn.hidden = l.filter(d => d.kind === 'videoinput').length < 2;
    });
    await wait(1); // until it is bright and sharp
    while (mine === opening && eyes && (speaking || thinking)) await wait(0.2);
    if (mine === opening && eyes && ear && ready()) {
      alive?.react('think');
      void answer(side === 'user' ? LOOK : SHOW, undefined, true);
    }
  }
  /** What the camera shows this moment, small. */
  async function glance() {
    const w = seen_.videoWidth,
      h = seen_.videoHeight;
    if (!w) return;
    const k = Math.min(1, (phone ? 384 : 448) / Math.max(w, h)),
      c = document.createElement('canvas');
    c.width = Math.round(w * k);
    c.height = Math.round(h * k);
    c.getContext('2d')!.drawImage(seen_, 0, 0, c.width, c.height);
    // Nothing in it (covered, or not on yet): a small model would make something up.
    const g = new OffscreenCanvas(16, 12).getContext('2d')!;
    g.drawImage(c, 0, 0, 16, 12);
    const d = g.getImageData(0, 0, 16, 12).data;
    let lo = 255,
      hi = 0;
    for (let i = 1; i < d.length; i += 4) {
      lo = Math.min(lo, d[i]);
      hi = Math.max(hi, d[i]);
    }
    return hi - lo < 14 ? ('dark' as const) : createImageBitmap(c);
  }
  eyeB.onclick = () => {
    if (!local()) return mind.open('To see you, they have to think on this device. Then the pictures never leave it.');
    if (ear) void eye(!eyes);
  };
  turn.onclick = () => {
    side = side === 'user' ? 'environment' : 'user';
    void eye(true);
  };

  // Who does the thinking.
  const NOTE = $('chat-note').textContent!;
  const MIND_LABEL = {
    small: 'Edge WebGPU (light) · works offline',
    medium: 'Edge WebGPU (Qwen 3.5) · works offline',
    big: 'Edge WebGPU (Liquid 2B) · works offline',
    plus: 'Edge WebGPU (Qwen 3.5 2B) · works offline',
  } as const;
  const minded = () => {
    const k = mind.local,
      b = $('mind');
    b.querySelector('span:not(#route)')!.textContent = k
      ? MIND_LABEL[k]
      : chosen()
        ? 'Talk offline, or let it see you'
        : 'Give it an Edge GPU brain: free & offline';
    b.className = k ? 'own' : '';
    $('chat-note').textContent = k
      ? 'AI answers can be wrong. It listens, sees and thinks on this device with WebGPU. Nothing you say or show is sent.'
      : NOTE;
  };
  /** Everything a talk needs besides the brain, so that it works without a connection: ears, voices, all the people, the face engine. */
  async function others(share: (part: number) => void, stop: AbortSignal) {
    const store_ = await caches.open('speech-model'),
      jobs: (() => Promise<unknown>)[] = [],
      halt = () => {
        if (stop.aborted) throw new DOMException('stopped', 'AbortError');
      };
    for (const [f] of Object.values(NANO))
      jobs.push(async () => {
        const u = asset(`speech/${f}`);
        if (!(await store_.match(u))) {
          const a = await fetch(u);
          if (!a.ok) throw new Error(`load ${f}`);
          await store_.put(u, a);
        }
      });
    for (const id of Object.keys(PEOPLE))
      for (const f of [
        '.jpg',
        '-big.jpg',
        '-idle.mp4',
        '-share.webp',
        '-bust.webp',
        '-half.webp',
        '-whole.webp',
        '-whole.jpg',
        '-room.jpg',
      ].map(x => id + x))
        jobs.push(() =>
          fetch(asset(`people/${f}`)).then(a => {
            if (!a.ok) throw new Error(`load ${f}`);
            return a.arrayBuffer();
          }),
        );
    for (const id of Object.keys(READY)) jobs.push(() => fetch(asset(`say/${id}.m4a`)).then(a => a.arrayBuffer()));
    /** One that fails is asked for again. */
    const again = async <T>(j: () => Promise<T>): Promise<T> => {
      for (let turn = 0; ; turn++) {
        halt();
        try {
          return await j();
        } catch (e) {
          if (turn > 3) throw e;
          await wait(0.5 * 2 ** turn);
        }
      }
    };
    const n = jobs.length;
    let done = 0;
    await Promise.all(
      [0, 1, 2, 3].map(async () => {
        for (let j; (j = jobs.shift());) {
          await again(j);
          share((0.25 * ++done) / n);
        }
      }),
    );
    await new Promise<void>((ok, no) => {
      if (parts_.ears === 1) return ok();
      ears(
        p => {
          parts_.ears = p;
          share(0.25 + 0.1 * p);
          if (p === 1) ok();
        },
        w => no(new Error(w)),
        tongue,
      );
      stop.addEventListener('abort', () => no(new DOMException('stopped', 'AbortError')), { once: true });
    });
    share(0.35);
    const files = await import('../src/photo/files'),
      { PY, RUN } = files;
    if (!ear && !speaking) await files.stock(p => share(0.35 + 0.5 * p), stop);
    halt();
    // The programs, so that the service worker has all of them: this page's own, and those that come from elsewhere.
    const slim = typeof (WebAssembly as { Suspending?: unknown }).Suspending === 'function' ? 'jspi' : 'asyncify',
      list = [
        ...(import.meta.env.DEV ? [] : ((await (await fetch(`${base}files.json`)).json()) as string[]).map(f => base + f)),
        ...['', `.${slim}`].map(k => `${runtime('ort')}ort-wasm-simd-threaded${k}.wasm`),
        ...RUN.map(([f]) => runtime(f.startsWith('vision') ? 'vision' : 'pyodide') + f),
        asset('words.txt'),
        ...PY.map(f => asset(`photo/py/${f}`)),
      ];
    for (const [i, u] of list.entries()) {
      halt();
      await again(async () => {
        const a = await fetch(u);
        if (!a.ok) throw new Error(`load ${u}`);
        await a.arrayBuffer();
      });
      share(0.85 + (0.15 * (i + 1)) / list.length);
    }
  }
  const mind = await minds({
    phone,
    others,
    tell,
    changed: (m, fresh) => {
      minded();
      if (m === 'net' || ear) {
        own_brain.end();
        parts_.brain = 0;
      }
      if (ear)
        hangUp(
          m === 'net'
            ? 'Answers come from your language model now. Press Start.'
            : fresh
              ? 'Ready. Press Start, then Camera if it should see you.'
              : 'It thinks on this device now. Press Start.',
          'Start',
        );
    },
  });
  minded();
  $('mind').onclick = () => mind.open();
  live.onclick = () => {
    soul();
    void call();
  };
  /** A question that was tapped or typed during a talk; `known` is an answer that is already written. */
  async function asks(q: string, known?: string) {
    const mine = visit;
    spokeThisCall = true;
    you.textContent = `You: ${q}`; // no greeting any more
    while (mine === visit && !(ear && ready())) await wait(0.1);
    if (mine !== visit) return;
    if (speaking) quiet();
    if (known) {
      alive?.react('think');
      thinking?.abort();
      return void answer(q, known);
    }
    const d = decide(q);
    if (d.route === 'STOP') {
      thinking?.abort();
      thinking = undefined;
      quiet();
      return idle();
    }
    alive?.react('think');
    thinking?.abort();
    if (d.route === 'TOOL') return tool(q, d);
    void answer(q, undefined, false, d);
  }
  $('bye').onclick = () => hangUp();
  skip.onclick = () => {
    if (ear) {
      quiet();
      idle();
    } else void call();
  };
  setInterval(() => {
    if (ear && !speaking && !thinking && performance.now() - quietSince > 180000) hangUp();
  }, 5000);
  addEventListener('pagehide', () => {
    if (ear) hangUp();
    else rest();
  });
  text.closest('form')!.onsubmit = e => {
    e.preventDefault();
    void say();
  };
  text.onkeydown = e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (!speaking) void say();
    }
  };
  $('lines').replaceChildren(
    ...['Hi, nice to meet you!', 'Maybe my mom will believe this is me.', 'Good news: the meeting was moved to never.'].map(l =>
      Object.assign(document.createElement('button'), {
        type: 'button',
        textContent: l,
        onclick: () => {
          if (speaking) quiet();
          text.value = l;
          filmed();
          void say();
        },
      }),
    ),
  );

  /** Says a line that nobody typed. */
  async function introduce(line: string) {
    const mine = ++job;
    speaking = true;
    out();
    tell();
    stats.first = 0;
    patience(mine);
    try {
      if (!isMe(who_)) await rouse();
      else if (!alive && asked_)
        await wake().catch(e => {
          console.warn(e);
          rest();
          tell();
        });
      if (mine === job)
        await voiced(
          (async function* () {
            yield line;
          })(),
        );
    } catch (e) {
      console.warn(e);
      if (mine === job) {
        quiet();
        tell('This voice did not load. Tap it once more.');
      }
    }
  }
  /** One's own photo: the voice is made here, the picture by the photo model. */
  const STRICT =
    'The extra security of your browser holds the voice back. In Edge: click “Added security” or the lock next to the address, switch off “Enhance security for this site”, then reload.';
  const SOON = 'A simple mouth for now. The full face is still loading, only this once…';
  /** A saved sentence in the chosen voice, spoken by whoever is on the screen. */
  async function sample(id: string) {
    if (speaking) quiet();
    if (!isMe(who_) && !alive && !ear)
      void asked.then(() => {
        if (good && !isMe(who_)) void facing().catch(() => {});
      }); // so that it is there when they are to speak
    if (isOwn(id)) return void introduce(isPlain(called(id)) ? 'Hello! This is my own voice.' : `Hello! This is ${called(id)} speaking.`);
    if (id.includes('+') || id.includes(':')) return void introduce(hello(id)); // a mix and the other languages are made on the spot
    if (typeof WebAssembly === 'undefined' && !mate()) return tell(STRICT);
    const mine = ++job;
    speaking = sampling = true;
    try {
      out();
      if (!isMe(who_) && !alive) {
        await asked;
        if (good) {
          // A slow line on the first visit: the voice does not wait for the whole face.
          filming = 'wake';
          const there = await Promise.race([
            facing().then(
              () => true,
              () => true,
            ),
            wait(6).then(() => false),
          ]);
          filming = '';
          load.hidden = true;
          if (mine !== job) return;
          if (there) {
            await Promise.race([rouse(), wait(waited ? 0.5 : 8)]);
            if (mine !== job) return;
            if (!alive && good) {
              plainly = waited = true;
              await meanwhile();
            }
          } else {
            plainly = true;
            await meanwhile();
            if (mine !== job) return;
            tell(SOON);
            void facing()
              .catch(() => {})
              .then(() => {
                if (news.textContent === SOON) tell();
              });
          }
        }
      }
      const [data] = await Promise.all([
        fetch(asset(`say/${id}.m4a`)).then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(id)))),
        createLips(),
      ]);
      if (alive) {
        const x = await mono(data),
          a = alive;
        if (mine !== job) return;
        const c = ctx!,
          buffer = c.createBuffer(1, x.length, 24000),
          s = new AudioBufferSourceNode(c, { buffer });
        buffer.copyToChannel(x, 0);
        s.connect(c.destination);
        a.speech(x);
        let when = await new Promise<number>(r => {
          a.go(r);
          a.over();
          setTimeout(() => r(0), 6000);
        });
        if (mine !== job) return;
        if (!when) {
          a.hush(); // too slow for the lips this time: the voice is heard all the same
          when = performance.now() + 60;
        }
        s.start(Math.max(0, moment(c, when)));
        sources.push(s);
        await wait((when - performance.now()) / 1000 + buffer.duration + 0.15);
        if (mine === job) quiet();
        return;
      }
      const buffer = await ctx!.decodeAudioData(data);
      if (mine !== job) return;
      const s = new AudioBufferSourceNode(ctx!, { buffer });
      s.connect(lips!.node);
      lips!.say(`${hello(id)} `);
      lips!.play();
      s.start();
      sources.push(s);
      await wait(buffer.duration + lips!.lagSec + 0.15);
    } catch (error) {
      console.warn(error);
      if (mine === job) tell('This voice did not load. Tap it once more.');
    }
    if (mine === job) quiet();
  }
  async function film(line: string) {
    speaking = true;
    save.disabled = true;
    save.textContent = 'Making the video…';
    speak.textContent = 'Stop';
    step('talk');
    const id = ++job,
      stop = new AbortController(),
      awake = await navigator.wakeLock?.request('screen').catch(() => undefined),
      on = setInterval(() => {
        if (id !== job) stop.abort();
      }, 200);
    try {
      if (phone) rest(); // room for the video
      tell('Making the video…');
      await learn(voice);
      const parts: Float32Array[] = [];
      await new Promise<void>((ok, no) => {
        hear = t => {
          if (id !== job) return ok();
          if (!('job' in t) || t.job !== job) return;
          if ('failed' in t) return no(new Error(t.failed));
          if ('sound' in t) parts.push(t.sound as Float32Array);
          if ('end' in t) ok();
        };
        ask({ say: line, voice, job: id });
      });
      if (id !== job) return;
      if (parts.reduce((a, p) => a + p.length, 0) > 24000 * 15) return tell('That is a bit long for a photo. Keep it under 15 seconds.');
      filming = 'film';
      began = 0;
      if (navigator.maxTouchPoints > 1) {
        speech?.terminate();
        speech = undefined;
        learnt.clear();
      } // phones have little memory; the voice comes back by itself
      load.hidden = false;
      load.removeAttribute('value');
      const e = await facing();
      if (id !== job) return;
      const all = new Float32Array(parts.reduce((a, p) => a + p.length, 0));
      parts.reduce((at, p) => (all.set(p, at), at + p.length), 0);
      e.clear = mode();
      e.ground = painted;
      const film_ = await e.say(all, 24000, stop.signal);
      if (id !== job) return;
      URL.revokeObjectURL(made.src);
      made.src = URL.createObjectURL(film_);
      clip = new File([film_], 'my-avatar.mp4', { type: 'video/mp4' });
      clipOf = scene();
      filmed();
      made.hidden = false;
      label.hidden = !!e.clear; // that video is seen whole, with the label that is in it
      tell();
      await made.play().catch(() => tell('Tap the picture to play.'));
    } catch (error) {
      if (id === job && (error as Error).message !== 'face') {
        console.warn(error);
        ready_ = undefined;
        tell('That did not work. Check the connection and try again.');
      }
    } finally {
      filming = '';
      void awake?.release();
      clearInterval(on);
      load.hidden = true;
      filmed();
      if (id !== job && !speaking && /Making the video|face engine|Looking at|Listening to/.test(news.textContent!)) tell();
      if (id === job) speaking = false;
      if (!speaking) speak.textContent = 'Speak';
    }
  }
  save.onclick = async () => {
    if (clipOf !== scene()) {
      if (speaking) quiet();
      const line = text.value.trim();
      if (line) void film(line);
      else text.focus();
      return;
    }
    if (navigator.canShare?.({ files: [clip!] }) && navigator.maxTouchPoints > 1)
      return void navigator.share({ files: [clip!] }).catch(() => {});
    Object.assign(document.createElement('a'), { href: made.src, download: clip!.name }).click();
  };
  made.onclick = () => {
    void (made.paused ? made.play() : made.pause());
  };

  // The panel goes down with a swipe or a tap on its handle, so that only the person is on the screen, and comes back the same way.
  const grab = $<HTMLButtonElement>('grab'),
    PEEK = 30;
  let down = false;
  const sheetIs = () => document.documentElement.style.setProperty('--sheet', `${down ? PEEK - 4 : sheet.offsetHeight}px`);
  function lower(on: boolean) {
    sheet.style.transform = '';
    if (on === down) return;
    down = on;
    if (on && document.activeElement !== grab) (document.activeElement as HTMLElement | null)?.blur();
    document.documentElement.classList.toggle('low', on);
    for (const e of sheet.children) if (e !== grab) (e as HTMLElement).inert = on;
    grab.ariaExpanded = String(!on);
    grab.ariaLabel = on ? 'Show the options' : 'Hide the options';
    sheetIs();
  }
  grab.onclick = () => lower(!down);
  {
    let x = 0,
      y = 0,
      at = 0,
      way: '' | 'maybe' | 'pull' = '',
      by = 0;
    const show_ = document.querySelector<HTMLElement>('.show')!,
      hide = () => (matchMedia('(min-width: 760px)').matches ? 0 : sheet.offsetHeight - PEEK),
      begin = (e: TouchEvent) => {
        const t = e.target as Element;
        way = '';
        if (
          e.touches.length > 1 ||
          !hide() ||
          document.documentElement.classList.contains('in') ||
          t.closest('input, textarea, select, .i, .card')
        )
          return;
        for (let b: Element | null = t; b && b !== sheet && b !== show_; b = b.parentElement)
          if (
            b.scrollTop > 0 ||
            (b.scrollWidth > b.clientWidth + 2 &&
              /auto|scroll/.test(getComputedStyle(b).overflowX) &&
              !down &&
              b.id !== 'scroll' &&
              b.id !== 'chat' &&
              b.id !== 'new-here')
          )
            return;
        way = 'maybe';
        x = e.touches[0].clientX;
        y = e.touches[0].clientY;
        at = e.timeStamp;
        by = 0;
      },
      move = (e: TouchEvent) => {
        if (!way) return;
        const dx = e.touches[0].clientX - x,
          dy = e.touches[0].clientY - y;
        if (way === 'maybe') {
          if (Math.hypot(dx, dy) < 5) return;
          if (Math.abs(dx) > Math.abs(dy) || (down ? dy > 0 : dy < 0)) return void (way = '');
          way = 'pull';
          document.documentElement.classList.add('pull');
        }
        if (e.cancelable) e.preventDefault(); // nothing scrolls meanwhile, and letting go presses nothing
        by = dy;
        sheet.style.transform = `translateY(${Math.min(hide(), Math.max(0, (down ? hide() : 0) + dy))}px)`;
      },
      end = (e: TouchEvent) => {
        if (way !== 'pull') return;
        way = '';
        document.documentElement.classList.remove('pull');
        const far = Math.abs(by) > 70 || Math.abs(by) / Math.max(1, e.timeStamp - at) > 0.4,
          to = e.type !== 'touchcancel' && far ? by > 0 : down;
        sheet.style.transform = '';
        lower(to);
      };
    for (const el of [sheet, show_]) {
      el.addEventListener(
        'touchstart',
        e => {
          if (el === sheet || down) begin(e);
          else way = '';
        },
        { passive: true },
      );
      el.addEventListener('touchmove', move, { passive: false });
      el.addEventListener('touchend', end);
      el.addEventListener('touchcancel', end);
    }
  }
  sheetIs();
  new ResizeObserver(sheetIs).observe(sheet);
  let was = performance.now();
  requestAnimationFrame(function tick(at) {
    requestAnimationFrame(tick);
    const dt = Math.min(100, at - was);
    was = at;
    if (lips && speaking) lips.update(dt);
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !isMe(who_) && !mode()) void (good ? quietly : loop).play().catch(() => {});
  });
  Object.assign(window, {
    avatar: {
      details,
      say,
      ask: asks,
      get talk() {
        return { times, past, echo, ready: ready(), state: state.textContent, you: you.textContent, reply: reply.textContent };
      },
      step,
      pick,
      use,
      lips: () => lips,
      mouths,
      face,
      get stats() {
        return stats;
      },
      get alive() {
        return alive?.seen;
      },
      get speaking() {
        return speaking;
      },
      get view() {
        return { size, behind, mode: mode(), standing };
      },
      look,
      others,
      setOwn(x: Float32Array) {
        own = kept_(x);
        if (!own) return false;
        fresh = voice = `own-${Date.now().toString(36)}`;
        owns.unshift({ id: fresh, name: 'My voice', at: Date.now() });
        voices();
        return true;
      },
      get mine() {
        return { people: mine_, voices: owns, who: who_, voice };
      },
    },
  });
  people();
  let first_ = 'mara';
  try {
    let savedMemories: Memory[] = [];
    [mine_, owns, ownGround, savedMemories] = await Promise.race([
      Promise.all([keep.people(), keep.voices(), keep.photo('ground'), keep.memories()]),
      wait(3).then(() => {
        throw new Error('store');
      }),
    ]);
    for (const m of savedMemories) memories_.set(m.id, m);
    const last = localStorage.getItem(LAST) ?? '';
    if (me_(last) || PEOPLE[last]) first_ = last;
    voices();
  } catch (e) {
    console.warn('keep', e);
  }
  if (behind === 'own' && !ownGround) behind = 'photo';
  try {
    const n = JSON.parse(localStorage.getItem(NEW) ?? 'null') as New | null;
    if (n) {
      if (me_(n.id)) first_ = n.id;
      unfinished(me_(n.id) ? n : undefined);
    }
  } catch {
    /* Nothing was left unfinished. */
  }
  await pick(first_);
  tongues.disabled = false; // not before: showing the first person would stop their hello
  if (new_) {
    // the page was closed, or the phone ran out of memory, in the middle of making somebody
    const n = new_;
    if (!n.voiced) ask_(n.id);
    else if (!me_(n.id)!.made) tell('Your photo is still here.');
    if (!me_(n.id)!.made && n.tries < 3) {
      unfinished({ ...n, tries: n.tries + 1 });
      void asked.then(() => {
        if (who_ === n.id) facing().catch(() => {});
      });
    } else newer_();
  }
  // As an app: opens at once, works without a connection, and keeps what is one's own for longer.
  if (!import.meta.env.DEV) void navigator.serviceWorker?.register(`${base}sw.js`).catch(e => console.warn('app', e));
  const app = matchMedia('(display-mode: standalone)').matches || !!(navigator as { standalone?: boolean }).standalone,
    add = $<HTMLButtonElement>('install');
  addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    add.hidden = app;
    add.onclick = () => {
      add.hidden = true;
      void (e as Event & { prompt(): Promise<void> }).prompt();
    };
  });
  if (!app && /iPhone|iPad/.test(navigator.userAgent)) {
    $('tip').hidden = false;
    $('tip').textContent =
      'To keep your people for good, first put this page on your Home Screen (Share, then Add to Home Screen) and make them there. In Safari itself they can be cleared after a week without a visit.';
  }
}
// Where the answers of a talk come from.
{
  const url = $<HTMLInputElement>('brain-url'),
    model = $<HTMLInputElement>('brain-model'),
    key = $<HTMLInputElement>('brain-key'),
    said = $('brain-said'),
    c = chosen();
  url.value = c?.url ?? '';
  model.value = c?.model ?? '';
  key.value = c?.key ?? '';
  $('brain').onsubmit = async e => {
    e.preventDefault();
    if (!url.value.trim()) {
      localStorage.removeItem(CHOICE);
      said.textContent = 'Switched off.';
      return;
    }
    localStorage.setItem(
      CHOICE,
      JSON.stringify({ url: url.value.trim(), model: model.value.trim() || undefined, key: key.value.trim() || undefined }),
    );
    said.textContent = 'Asking…';
    try {
      let a = '';
      const out = await brain({ name: 'Me' })!('Say hello in one short sentence.', [], AbortSignal.timeout(20000));
      for await (const x of typeof out === 'string' ? [out] : out) a += ` ${x}`;
      said.textContent = a ? `It works. It says:${a}` : 'It answered nothing.';
    } catch (error) {
      said.textContent = `No answer (${String((error as Error).message ?? error).slice(0, 80)}). Check the address, and that it allows this website.`;
    }
  };
}
main().catch(e => {
  console.error(e);
  tell('The person could not be loaded. Reload the page to try again.');
});
