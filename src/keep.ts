// What a visitor makes stays with them: people made from a photo and copied voices are kept in this browser's own store (IndexedDB)
// and nowhere else. Only small pictures are read when the page opens; the rest of a person is read when they are chosen.
import { crew } from './assets';
import keep_worker_ from './keep.worker.ts?worker&url';
import type { Keep, Kept, Made } from './keep.worker';
import type { Memory } from './memories';
export type { Made } from './keep.worker';
export type { Memory } from './memories';
/** small: a little picture for the list, as a data address. voice: what they spoke with last. made: their face is kept too. */
/** body: there is a photo of more than head and shoulders, and how much it shows. */
export type Person = { id: string; name: string; small: string; voice?: string; at: number; made: number; body?: 'half' | 'whole' } & Role;
/** Who somebody is, in the visitor's words, and how they say hello as that. */
export type Role = { role?: string; hi?: string };
/** A copied voice: what the voice model heard in the recording. The recording itself is not kept. */
export type Voice = { id: string; name: string; at: number; tone?: Float32Array }; // tone: what the copy needs to sound like the recording
type Whole = { person: Person; photo?: Blob; made?: unknown; memory?: Memory; more?: [store: string, key: string, what: unknown][] };
/** What else there may be of a person: without a background (clear), with their body, and how they stand there before they move. */
const MORE = ['clear', 'body', 'bust', 'half', 'whole', 'room'];

let db_: Promise<IDBDatabase> | undefined;
export const open = () =>
  (db_ ??= new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('avatar-mine', 3);
    r.onupgradeneeded = () => {
      for (const s of ['people', 'voices', 'memories'])
        if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' });
      for (const s of ['photos', 'faces', 'heard'])
        if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s);
      // The traffic director's decision log: training data for a future tiny classifier. Local only, capped FIFO.
      if (!r.result.objectStoreNames.contains('routes')) r.result.createObjectStore('routes', { autoIncrement: true });
    };
    r.onsuccess = () => {
      r.result.onversionchange = () => {
        r.result.close();
        db_ = undefined;
      };
      r.result.onclose = () => {
        db_ = undefined;
      };
      ok(r.result);
    };
    r.onerror = () => {
      db_ = undefined;
      no(r.error);
    };
  }));
const STORES = ['people', 'voices', 'photos', 'faces', 'heard', 'memories', 'routes'];
/** One go at the store: what `f` asked for, once all of it is safely written. */
export async function go<T>(way: IDBTransactionMode, f: (s: (name: string) => IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const t = (await open()).transaction(STORES, way);
  return new Promise<T>((ok, no) => {
    const r = f(n => t.objectStore(n));
    t.oncomplete = () => ok(r?.result as T);
    t.onabort = t.onerror = () => no(t.error ?? new Error('store'));
  });
}
const newest = <T extends { at: number }>(l: T[]) => l.sort((a, b) => b.at - a.at);
export const people = async () => newest(await go<Person[]>('readonly', s => s('people').getAll()));
export const voices = async () => newest(await go<Voice[]>('readonly', s => s('voices').getAll()));
export const memories = async () => newest(await go<Memory[]>('readonly', s => s('memories').getAll()));
export const memory = (m: Memory) =>
  go<void>('readwrite', s => {
    if (m.notes.length || m.turns.length) s('memories').put(m);
    else s('memories').delete(m.id);
  });
export const forgetMemory = (id: string) =>
  go<void>('readwrite', s => {
    s('memories').delete(id);
  });
export const photo = (id: string) => go<Blob | undefined>('readonly', s => s('photos').get(id));
export const heard = (id: string) => go<Float32Array | undefined>('readonly', s => s('heard').get(id));
export const person = (p: Person, photo?: Blob) =>
  go<void>('readwrite', s => {
    s('people').put(p);
    if (photo) s('photos').put(photo, p.id);
  });
export const voice = (v: Voice, x: Float32Array) =>
  go<void>('readwrite', s => {
    s('voices').put(v);
    s('heard').put(x, v.id);
  });

/** Packing and unpacking a face takes a moment, so it has a thread of its own: talking goes on undisturbed. */
function work(what: Keep): Promise<Kept> {
  const w = crew(keep_worker_);
  return new Promise<Kept>((ok, no) => {
    w.onmessage = ({ data }: MessageEvent<Kept>) => {
      if ('failed' in data) no(new DOMException(data.failed, data.name));
      else ok(data);
    };
    w.onerror = () => no(new Error('worker'));
    w.postMessage(what);
  }).finally(() => w.terminate());
}
/** Keeps a face; gives its size in bytes. */
export const face = async (id: string, made: Made) => ((await work({ keep: made, id })) as { size: number }).size;
/** A face as one file, for a program that keeps it itself, and back. */
export const packed = async (made: Made) => ((await work({ pack: made })) as { packed: Blob }).packed;
export const opened = async (from: Blob) => ((await work({ open: from })) as { made?: Made }).made;
/** A kept face, ready to be drawn; nothing if there is none or it was made by another version. */
export const back = async (id: string) => ((await work({ get: id })) as { made?: Made }).made;

/** Takes somebody out of the store, all of them; what comes back can be put in again for as long as it is held. */
export async function take(id: string): Promise<Whole> {
  const [person, photo, made, memory] = await Promise.all([
    go<Person>('readonly', s => s('people').get(id)),
    photo_(id),
    go<unknown>('readonly', s => s('faces').get(id)),
    go<Memory | undefined>('readonly', s => s('memories').get(id)),
  ]);
  const more: Whole['more'] = [];
  for (const n of ['photos', 'faces'])
    for (const m of MORE) {
      const what = await go<unknown>('readonly', s => s(n).get(`${id}/${m}`));
      if (what) more.push([n, `${id}/${m}`, what]);
    }
  await go<void>('readwrite', s => {
    for (const n of ['people', 'photos', 'faces', 'memories']) s(n).delete(id);
    for (const [n, key] of more) s(n).delete(key);
  });
  return { person, photo, made, memory, more };
}
const photo_ = photo;
export const putBack = ({ person, photo, made, memory, more }: Whole) =>
  go<void>('readwrite', s => {
    s('people').put(person);
    if (photo) s('photos').put(photo, person.id);
    if (made) s('faces').put(made, person.id);
    if (memory) s('memories').put(memory);
    for (const [n, key, what] of more ?? []) s(n).put(what, key);
  });
/** A picture under a name of its own: somebody's body, how they stand there, or a background. */
export const picture = (key: string, b: Blob) =>
  go<void>('readwrite', s => {
    s('photos').put(b, key);
  });
/** What was worked out about somebody's body goes; the photo of it stays. */
export const unlearn = (id: string) =>
  go<void>('readwrite', s => {
    s('faces').delete(`${id}/body`);
    for (const m of ['half', 'whole', 'room']) s('photos').delete(`${id}/${m}`);
  });
export async function takeVoice(id: string) {
  const [v, x] = await Promise.all([go<Voice>('readonly', s => s('voices').get(id)), heard(id)]);
  await go<void>('readwrite', s => {
    s('voices').delete(id);
    s('heard').delete(id);
  });
  return () => voice(v, x!);
}
/** One traffic-director decision, kept only in this browser as future classifier training data. */
export type RouteLog = { q: string; route: string; confidence: number; reason: string; at: number; micros: number };
const ROUTE_CAP = 2000;
/** Logs a routing decision, dropping the oldest beyond the cap (FIFO). Fire-and-forget: never blocks a reply. */
export async function routeLog(entry: RouteLog): Promise<void> {
  const db = await open();
  await new Promise<void>((ok, no) => {
    const t = db.transaction('routes', 'readwrite'),
      store = t.objectStore('routes');
    store.add(entry);
    const counted = store.count();
    counted.onsuccess = () => {
      let excess = counted.result - ROUTE_CAP;
      if (excess <= 0) return;
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const c = cursor.result;
        if (!c || excess-- <= 0) return;
        c.delete();
        c.continue();
      };
    };
    t.oncomplete = () => ok();
    t.onabort = t.onerror = () => no(t.error ?? new Error('store'));
  });
}
export const clear = () =>
  go<void>('readwrite', s => {
    for (const n of STORES) s(n).clear();
  });
/** Asks the browser not to clear this by itself when the device runs short of room. Only where no question comes up. */
export const stay = async () => {
  try {
    if (!/Firefox/.test(navigator.userAgent)) return await navigator.storage.persist();
  } catch {
    /* It stays as long as the browser likes. */
  }
  return false;
};
