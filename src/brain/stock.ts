// The models that answer on the visitor's own device: fetched in pieces of 16 MB, each checked and kept in the browser's own store.
// A download that is broken off goes on where it stopped. Nothing is loaded from anywhere else afterwards.
import { hub } from '../assets';
import LIST from './files.json';
export type Kind = 'small' | 'medium' | 'big' | 'plus';
type Model = { name: string; rev: string; size: number; files: Record<string, [number, string[]]> };
export const MODELS = LIST.models as unknown as Record<Kind, Model>;
const PIECE = LIST.piece,
  store = (k: Kind) => caches.open(`brain-${k}-${MODELS[k].rev.slice(0, 8)}`);
const from = (m: Model, f: string) => hub(m.name, m.rev, f),
  key = (f: string, i: number) => `https://brain.local/${f}?${i}`;
const all = (m: Model) =>
  Object.entries(m.files).flatMap(([f, [size, sums]]) =>
    sums.map((sum, i) => ({ f, i, sum, at: i * PIECE, n: Math.min(PIECE, size - i * PIECE) })),
  );

/** How much of it is here, in bytes. */
async function have(k: Kind) {
  const c = await store(k),
    keys = new Set((await c.keys()).map(r => r.url));
  return all(MODELS[k]).filter(p => keys.has(new URL(key(p.f, p.i)).href));
}
export const whole = async (k: Kind) => {
  try {
    return (await caches.has(`brain-${k}-${MODELS[k].rev.slice(0, 8)}`)) && (await have(k)).length === all(MODELS[k]).length;
  } catch {
    return false;
  }
};
export const gone = async (k?: Kind) => {
  for (const n of await caches.keys()) if (k ? n.startsWith(`brain-${k}-`) : n.startsWith('brain-')) await caches.delete(n);
};

const PATIENCE = 30000; // nothing for half a minute: ask again
/** Where a file really is. The model site sends everybody on to another server, and Safari forgets on the way which part was asked for; so the parts are asked for there. */
const places = new Map<string, Promise<string>>();
function place(m: Model, f: string): Promise<string> {
  const u = from(m, f);
  let it = places.get(u);
  if (!it) {
    places.set(
      u,
      (it = (async () => {
        const no = new AbortController(),
          late = setTimeout(() => no.abort(), PATIENCE);
        try {
          const r = await fetch(u, { cache: 'no-store', signal: no.signal });
          if (!r.ok) throw new Error(`load ${r.status}`);
          return r.url || u;
        } finally {
          clearTimeout(late);
          no.abort();
        }
      })()),
    );
    it.catch(() => places.delete(u));
  }
  return it;
}
/** Loads what is missing, three pieces at a time. A piece that breaks off goes on where it stopped. */
export async function fill(k: Kind, share: (bytes: number) => void, stop: AbortSignal) {
  const m = MODELS[k],
    c = await store(k),
    here = new Set((await have(k)).map(p => key(p.f, p.i))),
    left = all(m).filter(p => !here.has(key(p.f, p.i)));
  type Piece = (typeof left)[number];
  let done = m.size - left.reduce((a, p) => a + p.n, 0);
  share(done);
  /** Reads an answer; ends it if nothing comes for a while, or if `take` has had enough. */
  const read = async (
    u: string,
    range: string | undefined,
    take: (x: Uint8Array) => Promise<boolean> | boolean,
    fits: (r: Response) => boolean = () => true,
  ) => {
    const mine = new AbortController(),
      end = () => mine.abort();
    stop.addEventListener('abort', end);
    let late = setTimeout(end, PATIENCE);
    try {
      const r = await fetch(u, { headers: range ? { Range: range } : {}, signal: mine.signal, cache: 'no-store' });
      if (!r.ok) throw new Error(`load ${r.status}`);
      if (!fits(r)) return false;
      const from = r.body!.getReader();
      for (let part; (part = await from.read()).value;) {
        clearTimeout(late);
        if (await take(part.value)) break;
        late = setTimeout(end, PATIENCE);
      }
      return true;
    } finally {
      clearTimeout(late);
      stop.removeEventListener('abort', end);
      mine.abort();
    }
  };
  /** Checks a piece and keeps it. */
  const put = async (p: Piece, b: Uint8Array<ArrayBuffer>) => {
    const sum =
      crypto.subtle && Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), v => v.toString(16).padStart(2, '0')).join('');
    if (sum && sum !== p.sum) throw new Error('load check');
    await c.put(key(p.f, p.i), new Response(b));
    here.add(key(p.f, p.i));
  };
  /** The whole file in one go, cut into pieces as it comes: for a browser or a net that gives no parts. */
  const wholes = new Map<string, Promise<unknown>>();
  const pour = (f: string) => {
    let it = wholes.get(f);
    if (!it) {
      const pieces = all(m).filter(p => p.f === f);
      let i = 0,
        got = 0,
        b = new Uint8Array(pieces[0].n),
        counted = 0;
      it = read(from(m, f), undefined, async x => {
        while (x.length && i < pieces.length) {
          const p = pieces[i],
            n = Math.min(x.length, p.n - got);
          b.set(x.subarray(0, n), got);
          got += n;
          x = x.subarray(n);
          if (!here.has(key(p.f, p.i))) {
            counted += n;
            done += n;
            share(done);
          }
          if (got === p.n) {
            if (!here.has(key(p.f, p.i))) await put(p, b);
            counted = 0;
            got = 0;
            i++;
            if (i < pieces.length) b = new Uint8Array(pieces[i].n);
          }
        }
        return i === pieces.length;
      })
        .then(() => {
          if (i < pieces.length) throw new Error('load length');
        })
        .finally(() => {
          done -= counted;
          wholes.delete(f);
        });
      wholes.set(f, it);
    }
    return it;
  };
  const parts = new Set<string>(); // files of which no parts are to be had
  const one = async (p: Piece) => {
    const big = m.files[p.f][0] > PIECE;
    let b: Uint8Array<ArrayBuffer> | undefined = new Uint8Array(p.n),
      got = 0,
      empty = 0;
    while (!here.has(key(p.f, p.i))) {
      const before = got,
        had = here.size;
      try {
        if (big && parts.has(p.f)) {
          done -= got;
          got = 0;
          b = undefined;
          await pour(p.f);
          continue;
        }
        b ??= new Uint8Array(p.n);
        const at = p.at + got,
          ranged = big || got > 0;
        const fits = await read(
          ranged ? await place(m, p.f) : from(m, p.f),
          ranged ? `bytes=${at}-${p.at + p.n - 1}` : undefined,
          x => {
            if (got + x.length > p.n) throw new Error('load length');
            b!.set(x, got);
            got += x.length;
            done += x.length;
            share(done);
            return got === p.n;
          },
          r => !ranged || r.status === 206,
        );
        if (!fits) {
          if (big) parts.add(p.f);
          else {
            done -= got;
            got = 0;
          }
          continue;
        }
        if (got !== p.n) throw new Error('load length');
        try {
          await put(p, b);
        } catch (e) {
          done -= got;
          got = 0;
          throw e;
        }
      } catch (e) {
        empty = got > before || here.size > had ? 0 : empty + 1;
        if (stop.aborted || (e as Error).name === 'QuotaExceededError' || empty > 5) {
          done -= got;
          throw e;
        }
        console.warn('brain', p.f, p.i, e);
        places.delete(from(m, p.f)); // its address may have run out
        await new Promise(r => setTimeout(r, 1000 * 2 ** empty));
      }
    }
  };
  await Promise.all(
    [0, 1, 2].map(async () => {
      for (let p; !stop.aborted && (p = left.shift());) await one(p);
    }),
  );
  if (stop.aborted) throw new DOMException('stopped', 'AbortError');
}
/** One file, put together again while it is read. */
export async function file(k: Kind, f: string): Promise<Response | undefined> {
  const m = MODELS[k].files[f];
  if (!m) return;
  const c = await store(k);
  let i = 0;
  return new Response(
    new ReadableStream<Uint8Array>({
      async pull(to) {
        if (i >= m[1].length) return to.close();
        const r = await c.match(key(f, i++));
        if (!r) return to.error(new Error('the download is not complete'));
        to.enqueue(new Uint8Array(await r.arrayBuffer()));
      },
    }),
    { headers: { 'content-length': String(m[0]) } },
  );
}
