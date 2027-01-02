// A photo and a voice become a talking video, on the visitor's own device. The face is animated by ampixa-talkinghead (Ampixa,
// Apache-2.0, derived from Ditto and LivePortrait; see THIRD_PARTY.md): their networks, their weights, their planning code.
// Adapted from their browser/web/engine.js. Changed: no WebAssembly stack switching; the 3D convolutions of two networks are stored as
// equal 2D ones, half precision , which Safari needs and all browsers like; networks leave the memory after use.
import nets_worker_ from './nets.worker.ts?worker&url';
import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import { halo, sharper, type Halo } from './halo';
import { joints } from './frame';
import { FADE, framed, looks, type Pack, type Show, type Told } from './light';
import {
  about,
  file,
  FILES,
  FOR_ONE,
  FOR_PHOTOS,
  FIRM,
  HZ,
  NAMES,
  RUN,
  type Feeds,
  type Maps,
  type Name,
  type Own,
  type Step,
} from './files';
import { canvas as shelf } from './shelf';
import type { Do, Done } from './nets.worker';
import type { Made } from '../keep.worker';
import type { Alone } from './alone';
import { Mouth } from './mouth';
import { Think } from './think';
import type { Grid } from './think.worker';
import { crew, runtime } from '../assets';
export type { Step } from './files';

/** The light painter opens the mouth less far than the big network; asked for a fifth more, both open it equally far (measured on films). */
const WIDE = 1.2;

/** Maps kept in 8 bits a value, each layer with its own range. */
function wide(x: Uint8Array, low: number[], step: number[]) {
  const y = new Float32Array(x.length),
    n = x.length / low.length;
  for (let l = 0, i = 0; l < low.length; l++) for (const end = i + n, a = low[l], b = step[l]; i < end; i++) y[i] = a + b * x[i];
  return y;
}
/** How big a video is, by how much of them it shows. */
export const FILMS: Record<Show, [number, number]> = { head: [1080, 1080], bust: [1080, 1080], half: [1080, 1350], whole: [1080, 1920] };

/** The least within r to all sides, on a square. */
function inner(of: Float32Array, S: number, r: number) {
  let from = of;
  for (const step of [1, S]) {
    const to = new Float32Array(S * S);
    for (let i = 0; i < S * S; i++) {
      const at = step === 1 ? i % S : (i / S) | 0;
      let least = 1;
      for (let k = Math.max(-r, -at); k <= Math.min(r, S - 1 - at) && least > 0; k += 2) least = Math.min(least, from[i + k * step]);
      to[i] = least;
    }
    from = to;
  }
  return from;
}
export class PhotoAvatar {
  readonly times: Record<string, number> = {};
  /** Films with the light drawing network, to compare the two. */
  soft = false;
  /** Films with 50 pictures a second instead of 25, where the drawing is quick. */
  fifty: boolean | number = false;
  /** Films without the words "Made with AI" in the picture; whoever shows them says it elsewhere. */
  bare = false;
  firm?: number;
  /** What it is waiting for; only for looking into problems. */
  readonly busy = new Set<string>();
  private async watch<T>(what: string, p: Promise<T>): Promise<T> {
    this.busy.add(what);
    try {
      return await p;
    } finally {
      this.busy.delete(what);
    }
  }
  /** Python and the finder of faces, on a thread of their own. */
  private think!: Think;
  private look?: ArrayBufferView;
  private pic!: { rgb: Uint8Array; w: number; h: number };
  private maps!: Maps;
  constructor(private tell: (step: Step, share: number) => void = () => {}) {}

  async load() {
    const t = performance.now(),
      all = NAMES.reduce((a, n) => a + FILES[n][1], 0) + RUN.reduce((a, f) => a + f[1], 0);
    let sum = 0;
    const got = (n: number) => {
      sum += n;
      this.tell('load', sum / all);
    };
    const think = (this.think = new Think(got, this.busy)),
      python = think.python();
    python.catch(() => {
      /* it is thrown where it is awaited */
    });
    const small: Partial<Record<Name, Uint8Array>> = {};
    try {
      // First everything into the browser's store, a few at a time (the loader in files.ts caps the download lines):
      // first-load wall time drops roughly by the parallelism, and nothing big stays in the memory — each worker
      // drops its file before taking the next, keeping only the small ones Python needs.
      const queue = [...NAMES];
      await Promise.all(
        Array.from({ length: Math.min(4, queue.length) }, async () => {
          for (let n = queue.shift(); n; n = queue.shift()) {
            const b = await this.watch(n, file(n, got));
            if (n === 'seen' || n === 'start' || n === 'start2') small[n] = b;
          }
        }),
      );
      await python;
      await think.ready({ seen: small.seen!, start: small.start!, start2: small.start2! });
    } catch (e) {
      think.stop();
      throw e;
    }
    this.times.load = performance.now() - t;
  }
  /** Keeps nothing in memory that only a film or `packed()` would need: the drawing thread gets the pictures themselves, not a copy. */
  thrifty = false;

  /** The networks think in a thread that is ended afterwards. */
  private crew?: Worker;
  private jobs = new Map<number, { ok(x: any): void; no(e: Error): void }>();
  private last = 0;
  private drawing = (_: number) => {};
  private work(what: Record<string, unknown>): Promise<any> {
    if (!this.crew) {
      this.crew = crew(nets_worker_);
      this.crew.onmessage = ({ data }: MessageEvent<Done>) => {
        if ('pace' in data || 'light' in data || 'lost' in data) return;
        if ('share' in data) return this.drawing(data.share);
        const j = this.jobs.get(data.id);
        this.jobs.delete(data.id);
        if ('failed' in data) return j?.no(new Error(data.failed));
        Object.assign(this.times, data.times);
        j?.ok(data.out);
      };
      this.crew.onerror = e => this.home(new Error(e.message || 'worker'));
      if (this.cpu) this.crew.postMessage({ chipless: true, id: 0 } satisfies Do);
    }
    return this.watch(
      'worker ' + ('net' in what ? what.net : Object.keys(what)[0]),
      new Promise((ok, no) => {
        const id = ++this.last;
        this.jobs.set(id, { ok, no });
        this.crew!.postMessage({ ...what, id } as Do);
      }),
    );
  }
  /** Gives back the memory of the networks while nothing waits for them; they come back when needed. */
  free() {
    if (!this.jobs.size) this.home();
  }
  private home(why = new DOMException('stopped', 'AbortError') as Error) {
    this.crew?.terminate();
    this.crew = undefined;
    for (const j of this.jobs.values()) j.no(why);
    this.jobs.clear();
  }
  /** Python asks, a network answers. */
  private ask(net: Name, f: Feeds): Promise<Feeds> {
    return this.work({ net, feeds: f });
  }

  /** Where the person is in a picture (RGB), by Google's small selfie model; none if that does not work here. */
  private async person(rgb: Uint8Array, w = 1024, h = w): Promise<{ of: Float32Array; w: number } | undefined> {
    try {
      this.cut ??= await ImageSegmenter.createFromOptions(await FilesetResolver.forVisionTasks(runtime('vision').replace(/\/$/, '')), {
        baseOptions: { modelAssetBuffer: await file('cut', () => {}), delegate: 'CPU' },
        canvas: shelf(),
        runningMode: 'IMAGE',
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });
      const all = new ImageData(512, 512),
        d = all.data;
      for (let v = 0, j = 0; v < 512; v++) {
        const y0 = Math.floor((v * h) / 512),
          y1 = Math.max(y0 + 1, Math.floor(((v + 1) * h) / 512));
        for (let u = 0; u < 512; u++, j += 4) {
          const x0 = Math.floor((u * w) / 512),
            x1 = Math.max(x0 + 1, Math.floor(((u + 1) * w) / 512)),
            k = (x1 - x0) * (y1 - y0);
          let r = 0,
            g = 0,
            b = 0;
          for (let y = y0; y < y1; y++)
            for (let x = x0; x < x1; x++) {
              const o = (y * w + x) * 3;
              r += rgb[o];
              g += rgb[o + 1];
              b += rgb[o + 2];
            }
          d[j] = r / k;
          d[j + 1] = g / k;
          d[j + 2] = b / k;
          d[j + 3] = 255;
        }
      }
      const m = this.cut.segment(all).confidenceMasks!.at(-1)!,
        of = m.getAsFloat32Array().slice(),
        wide = m.width;
      m.close();
      return { of, w: wide };
    } catch (e) {
      console.warn('person', e);
      return undefined;
    }
  }
  private cut?: ImageSegmenter;
  /** What was measured around the person in the last photo: whether the camera had blurred the room. */
  blurred?: Halo;

  /** Learns a photo. Fails with 'face' if there is no clear face. */
  async photo(from: Blob, own?: Own, open?: Blob, light = true, made?: Made) {
    this.quick = false;
    this.one = undefined;
    const t = performance.now(),
      think = (what: string, ...args: unknown[]) => this.think.call(what, args);
    this.tell('face', 0);
    const pixels = async (b: Blob, look = false): Promise<Grid> => {
      const shot = await createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none', imageOrientation: 'from-image' }),
        c = new OffscreenCanvas(shot.width, shot.height),
        g = c.getContext('2d')!;
      g.drawImage(shot, 0, 0);
      const { data } = g.getImageData(0, 0, c.width, c.height),
        rgb = new Uint8Array(c.width * c.height * 3);
      for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
        rgb[j] = data[i];
        rgb[j + 1] = data[i + 1];
        rgb[j + 2] = data[i + 2];
      }
      if (look) {
        const who = await this.person(rgb, c.width, c.height);
        this.blurred = who && halo(rgb, c.width, c.height, who.of, who.w);
      }
      return { grid: rgb, of: 'uint8', shape: [c.height, c.width, 3] };
    };
    const room = !this.clear; // whether the room around them stays
    const first = await pixels(from, room && (light || !!made) && !own && !open);
    const two = await this.watch(
      'the face',
      this.think.meet(first).catch(e => {
        throw /face/.test(String(e)) ? new Error('face') : e;
      }),
    );
    if (this.clear && !own && !made && two) throw new Error('two');
    // Starting the outline tool takes about 600 MB for a moment (measured in Safari's engine); a phone gets it back before the networks come.
    if (navigator.maxTouchPoints > 1 && !own && !made) await this.watch('room', new Promise(ok => setTimeout(ok, 1500)));
    this.from = this.known = undefined;
    const fetched = async (names: readonly Name[]) => {
      // into the browser's store, while the bar is there
      const all = names.reduce((a, n) => a + about(n)[1], 0);
      let sum = 0,
        told = 0;
      for (const n of names)
        await file(n, b => {
          sum += b;
          if (sum / all - told > 0.02) this.tell('load', (told = sum / all));
        });
    };
    if (own) {
      // A ready-made person comes with everything already worked out.
      const back = (o: Record<string, { data: number[]; shape: number[] }>): Feeds =>
        Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { data: Float32Array.from(v.data), shape: v.shape }]));
      await fetched([own, `${own}_`, 'one', 'one_']);
      const {
        person: { a },
        maps,
        photos,
      } = JSON.parse(new TextDecoder().decode(await file(own, () => {}))) as {
        person: { a: Record<string, { data: number[]; shape: number[] }> };
        maps: Record<string, [number, number, number[]?, number[]?]>;
        photos: [number, number][];
      };
      const all = await file(`${own}_`, () => {}),
        bytes = (o: number, n: number) => all.slice(o, o + n);
      await think('know', back(a));
      await think('teeth'); // how firmly the lips press, as when this person was read
      this.from = undefined;
      this.norms = undefined;
      this.look = undefined;
      const picture = async ([o, n]: [number, number]) => {
        const shot = await createImageBitmap(new Blob([bytes(o, n)], { type: 'image/webp' }), {
            colorSpaceConversion: 'none',
            premultiplyAlpha: 'none',
          }),
          g = new OffscreenCanvas(shot.width, shot.height).getContext('2d')!;
        g.drawImage(shot, 0, 0);
        return new Uint8Array(g.getImageData(0, 0, shot.width, shot.height).data.buffer) as Uint8Array<ArrayBuffer>;
      };
      this.one = {
        maps: Object.fromEntries(
          Object.entries(maps).map(([k, [o, n, low, step]]) => [
            k,
            low
              ? wide(bytes(o, n), low, step!)
              : Float32Array.from(new (globalThis as any).Float16Array(bytes(o, n * 2).buffer) as Float32Array),
          ]),
        ),
        photos: [await picture(photos[0]), await picture(photos[1])],
      };
      this.quick = true;
      await this.think.set('wide', WIDE);
    } else if (made) {
      // Somebody who was made here before: the same steps, and what the networks said then is known.
      await fetched(['one', 'one_']);
      this.known = { a: made.a };
      await think('know', made.a);
      if (!(await think('relax'))) await think('teeth');
      this.norms = undefined;
      this.look = undefined;
      this.one = made.told;
      this.quick = true;
      await this.think.set('wide', WIDE);
    } else if (light) {
      // Every other picture: drawn with eight expressions once, and from then on by the light painter.
      await fetched(FOR_ONE);
      this.tell('face', 0);
      const see = (await think('face')) as Feeds;
      const a = await this.ask('motion', see);
      this.known = { a };
      await think('know', a);
      const look = await this.work({ look: see.img256.data }),
        net = JSON.parse(new TextDecoder().decode(await file('one', () => {}))) as Pack;
      net.bin = (await file('one_', () => {})).buffer as ArrayBuffer;
      const smile = open ? undefined : ((await think('relax')) as Float32Array | undefined),
        t = smile ? undefined : ((await think('teeth')) as { kp_t: Float32Array } | undefined);
      let second: { look: ArrayBufferView; kp_s: Float32Array } | undefined;
      if (open) {
        const see2 = (await think('opened', await pixels(open))) as Feeds;
        second = {
          kp_s: (await think('opened_points', await this.ask('motion', see2), true)) as Float32Array,
          look: await this.work({ look: see2.img256.data }),
        };
      }
      this.from = undefined;
      this.norms = undefined;
      this.look = undefined;
      const views = (await think('looks', looks(net))) as { big: Uint8Array },
        seen = room ? await this.person(views.big) : undefined,
        who = seen && this.blurred?.done ? sharper(views.big, seen) : seen;
      this.drawing = share => this.tell('learn', share);
      if (navigator.maxTouchPoints > 1) this.home(); // the first two networks go before the big one comes
      this.one = (await this.work({
        read: { look, ...views, who, kp_t: t?.kp_t, smile, open: second, lean: navigator.maxTouchPoints > 1 },
      })) as Told;
      this.quick = true;
      await this.think.set('wide', WIDE);
      this.home();
    } else {
      await fetched(FOR_PHOTOS);
      this.tell('face', 0);
      const see = (await think('face')) as Feeds,
        a = await this.ask('motion', see);
      await think('know', a);
      this.look = await this.work({ look: see.img256.data });
      if (open) {
        // A ready-made person has a second picture with the mouth open: real teeth, and nothing has to be invented first.
        const see2 = (await think('opened', await pixels(open))) as Feeds;
        const b = await this.ask('motion', see2);
        this.known = { a, b };
        this.from = (await think('opened_points', b)) as Float32Array;
        this.look = await this.work({ look: see2.img256.data });
      }
      const t2 = open ? undefined : ((await think('teeth')) as { kp_s: Float32Array; kp_t: Float32Array } | undefined);
      this.norms = undefined;
      if (!open)
        try {
          const poses = (await think('poses')) as { kp_s: Float32Array; kp: Float32Array };
          ({ look: this.look, norms: this.norms } = await this.work({
            teeth: { look: this.look, ...t2, poses, lean: navigator.maxTouchPoints > 1 },
          }));
          this.from = t2?.kp_t;
        } catch (e) {
          if ((e as Error).name === 'AbortError') throw e;
          console.warn('teeth', e);
        }
      this.home();
    }
    this.cut?.close();
    this.cut = undefined;
    const [bytes, w, h] = (await think('image')) as [Uint8Array, number, number];
    this.pic = { rgb: bytes, w, h };
    this.maps = await think('putback_maps');
    if (this.clear && this.one) await this.lone(!!open);
    this.times.face = performance.now() - t;
  }

  /** The person alone, in the two face pictures and in the whole photo: for a picture without a background. */
  private async lone(apart = false) {
    const one = this.one!;
    if (one.body) return;
    // a ready-made person was cut out before: three grey pictures in one, two of the face and one of the whole photo
    const known = await this.shares?.().catch(() => undefined),
      { rgb, w, h } = this.pic,
      [x0, x1, y0, y1] = this.maps.roi,
      n = 1.5 * Math.max(x1 - x0, y1 - y0),
      ready: Float32Array[] = [];
    let sw = 0;
    if (known) {
      const shot = await createImageBitmap(known, { colorSpaceConversion: 'none' }),
        g = new OffscreenCanvas((sw = shot.width), shot.height).getContext('2d')!;
      g.drawImage(shot, 0, 0);
      const x = g.getImageData(0, 0, sw, shot.height).data;
      for (let k = 0; k < 3; k++) ready.push(Float32Array.from({ length: sw * sw }, (_, i) => x[4 * (k * sw * sw + i)] / 255));
    }
    const share = ready[2],
      job = {
        rgb,
        w,
        h,
        step: 3,
        ...(share ? { share, sw } : { near: [(x0 + x1 - n) / 2, (y0 + y1 - n) / 2 - 0.08 * n, n] as [number, number, number] }),
      };
    let body: Alone;
    try {
      body = (await this.work({ alone: job })) as Alone;
    } catch (e) {
      if (share || (e as Error).name === 'AbortError') throw e;
      console.warn('outline', e); // the good network cannot run here: the small finder's answer, along the edges in the picture
      body = (await this.work({ alone: { ...job, who: await this.person(rgb, w, h) } })) as Alone;
    }
    // The two pictures of the face are pieces of the same photo, so it is known for them too, and head and body have the same outline.
    const { map1, map2, roi } = this.maps,
      RW = roi[1] - roi[0],
      RH = roi[3] - roi[2],
      spot = (x: number, y: number) => {
        const k = y * RW + x;
        return [map1[2 * k] + (map2[k] & 31) / 32, map1[2 * k + 1] + (map2[k] >> 5) / 32];
      },
      o = spot(0, 0),
      a = spot(RW - 1, 0),
      b = spot(0, RH - 1),
      [ax, ay, bx, by] = [(a[0] - o[0]) / (RW - 1), (a[1] - o[1]) / (RW - 1), (b[0] - o[0]) / (RH - 1), (b[1] - o[1]) / (RH - 1)],
      d = ax * by - ay * bx,
      S = 1024,
      head = new Float32Array(S * S);
    for (let y = 0, i = 0; y < S; y++)
      for (let x = 0; x < S; x++, i++) {
        const u = (x + 0.5) / 2 - 0.5 - o[0],
          v = (y + 0.5) / 2 - 0.5 - o[1],
          X = roi[0] + (u * by - v * bx) / d,
          Y = roi[2] + (v * ax - u * ay) / d,
          p = Math.floor(X),
          q = Math.floor(Y);
        if (p < 0 || q < 0 || p > w - 2 || q > h - 2) continue;
        const f = X - p,
          g = Y - q,
          at = (q * w + p) * 4 + 3,
          t = body.rgba;
        head[i] = ((t[at] * (1 - f) + t[at + 4] * f) * (1 - g) + (t[at + 4 * w] * (1 - f) + t[at + 4 * w + 4] * f) * g) / 255;
      }
    const photos = [];
    for (const [k, p] of one.photos.entries()) {
      const rgb = Uint8Array.from({ length: S * S * 3 }, (_, i) => p[((i / 3) | 0) * 4 + (i % 3)]);
      // the drawing with the open mouth is a picture of its own, and so is its outline
      const known = ready[k] ? { share: ready[k], sw } : k && apart ? {} : { share: head.slice(), sw: S, done: true };
      const { rgba } = (await this.work({ alone: { rgb, w: S, h: S, step: 3, ...known } })) as Alone;
      if (k && apart) {
        // it is the same head, so whatever lies well inside of it in the first one is no hole in this one
        const deep = inner(head, S, 24);
        for (let i = 0; i < S * S; i++)
          if (deep[i] > 0.9) {
            rgba.set(rgb.subarray(3 * i, 3 * i + 3), 4 * i);
            rgba[4 * i + 3] = 255;
          }
      }
      photos.push(rgba);
    }
    if (this.clear === 'half' || this.clear === 'whole')
      body.joints = await this.joints(this.pic).catch(e => void console.warn('joints', e));
    this.one = { ...one, photos: photos as Told['photos'], body };
    this.home();
    this.cut?.close();
    this.cut = undefined;
  }
  /** Where shoulders, elbows, hips, knees and so on are in the photo. */
  private async joints({ rgb, w, h }: { rgb: Uint8Array; w: number; h: number }) {
    const all = new ImageData(w, h);
    for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) all.data.set([rgb[i], rgb[i + 1], rgb[i + 2], 255], j);
    return joints(all);
  }
  /** Without a background: how big the canvas is that shows them, see `seen` in light.ts. */
  /** Without a background: the person cut out of the whole photo. */
  get alone() {
    return this.one?.body;
  }
  get frame(): { w: number; h: number } | undefined {
    const b = this.clear && this.one?.body;
    if (!b) return;
    const { size } = framed(b, this.clear!, this.maps);
    return { w: size[0], h: size[1] };
  }
  /** Without a background: a picture of them as they stand there before they move, exactly where the canvas has them. */
  async still(type = 'image/webp'): Promise<Blob | undefined> {
    const b = this.clear && this.one?.body;
    if (!b) return;
    const { box, size, cut, side } = framed(b, this.clear!, this.maps),
      k = Math.min(1, 1100 / size[1]),
      W = Math.round(size[0] * k),
      H = Math.round(size[1] * k),
      all = new OffscreenCanvas(b.w, b.h),
      c = new OffscreenCanvas(W, H),
      g = c.getContext('2d')!;
    const own = new Uint8ClampedArray(b.rgba),
      reach = FADE * side;
    for (const [e, right] of [
      [cut.sides.left, false],
      [cut.sides.right, true],
    ] as const)
      if (e)
        for (let y = 0; y < b.h; y++)
          for (let q = 0; q < Math.min(b.w, reach); q++) {
            const t = Math.min(1, Math.hypot(q + 0.5, Math.max(0, e[0] - y, y - e[1])) / reach);
            own[4 * (y * b.w + (right ? b.w - 1 - q : q)) + 3] *= t * t * (3 - 2 * t);
          }
    all.getContext('2d')!.putImageData(new ImageData(own, b.w, b.h), 0, 0);
    g.imageSmoothingQuality = 'high';
    g.drawImage(all, (-box[0] * W) / box[2], (-box[1] * H) / box[3], (b.w * W) / box[2], (b.h * H) / box[3]);
    if (cut.bottom) {
      g.globalCompositeOperation = 'destination-in';
      const p = g.createLinearGradient(0, H, 0, H * (1 - cut.bottom));
      for (let i = 0; i <= 8; i++) p.addColorStop(i / 8, `rgba(0,0,0,${(i / 8) ** 2 * (3 - i / 4)})`);
      g.fillStyle = p;
      g.fillRect(0, 0, W, H);
    }
    return c.convertToBlob({ type, quality: 0.86 });
  }
  /** Without a background: what a video of them is drawn onto, `w` x `h`, with the place where they stand. Black if nobody says. */
  ground?: (w: number, h: number) => Promise<{ ground: ImageBitmap; at: [number, number, number, number] }>;
  /** All that was worked out about a photo of one's own, for keeping it. */
  get made(): Made | undefined {
    return this.quick && this.one && this.known ? { a: this.known.a, told: this.one } : undefined;
  }
  /** One of the motion network's own eight moods; undefined is neutral. */
  mood?: string;
  /** The control points of the picture that everything is drawn from. */
  private from?: Float32Array;
  /** What the movement network said about a ready-made person's two pictures; tune-pack.py puts it into their file. */
  known?: { a: Feeds; b?: Feeds };
  /** Put in after stitching, which goes by the photo itself. */
  source(kp_s: Float32Array) {
    if (this.from) for (let i = 0; i < kp_s.length; i += 63) kp_s.set(this.from, i);
  }

  /** The photo says `sound` (mono). Gives an mp4. */
  async say(sound: Float32Array, rate: number, stop?: AbortSignal, seed = 1): Promise<Blob> {
    const t = performance.now(),
      end = () => this.home();
    stop?.addEventListener('abort', end);
    try {
      this.tell('plan', 0);
      const at = async (hz: number) => {
        const off = new OfflineAudioContext(1, Math.ceil((sound.length / rate) * hz), hz),
          buffer = new AudioBuffer({ length: sound.length, sampleRate: rate }),
          src = off.createBufferSource();
        buffer.copyToChannel(sound as Float32Array<ArrayBuffer>, 0);
        src.buffer = buffer;
        src.connect(off.destination);
        src.start();
        return (await off.startRendering()).getChannelData(0).slice();
      };
      const mono = await at(HZ),
        a = (what: string, ...args: unknown[]) => this.think.call(what, args),
        mouth = new Mouth(),
        n = Math.ceil((mono.length / HZ) * 25);
      stop?.addEventListener('abort', () => mouth.stop());
      let plan: { n: number; kp_s: Float32Array; kp_d: Float32Array };
      if (this.quick) plan = await this.plot(mono, mouth).finally(() => mouth.stop());
      else {
        const lips = mouth.say(mono, 0, n).finally(() => mouth.stop());
        const heard = await this.ask('hear', await a('hear', { grid: mono, of: 'float32', shape: [mono.length] } satisfies Grid));
        await this.think.call('begin', [await this.ask('hear2', await a('hear2', heard))], { seed, emotion: this.mood });
        let want;
        for (
          want = await a('move');
          want;
          want = await a('move', {
            motion: {
              data: await this.work({ act: { kp_cond: want.kp_cond.data, aud_cond: want.aud_cond.data, seed } }),
              shape: [1, 80, 265],
            },
          })
        );
        plan = (await this.think.call('plan', [], { said: await lips, firm: this.firm ?? (this.soft ? FIRM : 0) })) as typeof plan;
      }
      plan.kp_d = await this.work({ stitch: { n: plan.n, kp_s: plan.kp_s, kp_d: plan.kp_d } });
      this.source(plan.kp_s);
      this.plan = plan;
      this.times.plan = performance.now() - t;
      this.home();
      if (stop?.aborted) throw new DOMException('stopped', 'AbortError');
      this.drawing = share => this.tell('draw', share);
      this.drawing(0);
      const size = this.clear && this.one?.body && FILMS[this.clear],
        scene = size && this.ground ? await this.ground(...size) : undefined;
      return new Blob(
        [
          await this.work({
            film: {
              ...plan,
              scene: size && { size, show: this.clear, ...scene },
              soft: this.soft,
              one: this.one,
              twice: this.fifty,
              bare: this.bare,
              look: this.look,
              pic: this.pic,
              maps: this.maps,
              sound: await at(48000),
            },
          }),
        ],
        { type: 'video/mp4' },
      );
    } finally {
      stop?.removeEventListener('abort', end);
      this.home();
    }
  }
  /** A ready-made person's film: planned as in a conversation, with the small motion network, on the processor. */
  private async plot(voice: Float32Array, mouth: Mouth) {
    const quiet = 40,
      mono = new Float32Array(quiet * 640 + voice.length); // all movement is measured from the first picture, so it has to be a quiet one, as in a conversation
    mono.set(voice, quiet * 640);
    const n = quiet + Math.ceil(voice.length / 640),
      live = this.think.live(),
      all = { n, kp_s: new Float32Array(n * 63), kp_d: new Float32Array(n * 63) },
      said = mono.slice();
    for (let s = 0; s < n; s += 70) {
      const e = Math.min(n, s + 80),
        sound = new Float32Array(110 * 640 + 400),
        from = (s - 25) * 640,
        want = await live.begin(undefined, s, said, 0);
      sound.set(mono.subarray(Math.max(0, from), from + sound.length), Math.max(0, -from));
      const got = await mouth.ask(sound, 25, e - s, { cond: want.aud_cond.data, kp: want.kp_cond.data });
      if (!got?.motion) throw new Error('movement');
      const part = await live.accept(
        got.motion,
        e,
        Float32Array.from(
          { length: e - s },
          (_, k) => 0.56 - 0.44 * Math.cos(Math.PI * Math.max(0, Math.min(1, (n - s - k) / 7, (s + k + 3 - quiet) / 7))),
        ),
        got.lips,
        0,
      );
      all.kp_s.set(part.kp_s, s * 63);
      all.kp_d.set(part.kp_d, s * 63);
    }
    live.end();
    return { n: n - quiet, kp_s: all.kp_s.slice(quiet * 63), kp_d: all.kp_d.slice(quiet * 63) };
  }
  private quick = false;
  /** What a conversation needs of it. */
  private one?: Told;
  private norms?: Float32Array[];
  /** There is no graphics chip for it: the processor draws. */
  get cpu() {
    return this.chipless;
  }
  set cpu(yes: boolean) {
    if (yes === this.chipless) return;
    this.chipless = yes;
    this.crew?.postMessage({ chipless: yes, id: 0 } satisfies Do);
  }
  private chipless = false;
  /** Without a background, see `Options.clear`. */
  clear?: Show;
  /** Where somebody ready-made was already cut out, if that is known. */
  shares?: () => Promise<Blob | undefined>;
  live(canvas: OffscreenCanvas, light: boolean, lean = light) {
    const one = this.one,
      give =
        this.thrifty && one
          ? [
              ...new Set(
                [...Object.values(one.maps), ...one.photos, ...(one.body ? [one.body.rgba] : []), ...Object.values(one.plate ?? {})].map(
                  x => x.buffer as ArrayBuffer,
                ),
              ),
            ].filter(b => b.byteLength)
          : [];
    if (give.length) this.one = undefined;
    return {
      plan: this.think.live(),
      give,
      stage: { canvas, look: this.look, pic: this.pic, maps: this.maps, light, lean, one, norms: this.norms, clear: this.clear, cpu: this.cpu },
    };
  }
  plan?: { n: number; kp_s: Float32Array; kp_d: Float32Array };
}
