// The files of the photo model: where from, how big, their SHA-256 and the layout they run best in.
import { OWNS } from './own';
import { ONE } from './one';
import { asset, maker, storing } from '../assets';
const HERE = 'photo/',
  THEIRS = 'maker:';
export const FPS = 25,
  HZ = 16000;
export type Way = 'NCHW' | 'NHWC' | 'cpu';
// file, bytes, SHA-256, how it runs best
export const FILES = {
  motion: [`${THEIRS}web/motion_extractor.onnx`, 32951664, '346ad6bf7b8cd83b246db9813674934595c71bb6b895fbb7ee63f72bda5f0d7c', 'NHWC'],
  look: [`${HERE}m/look.onnx`, 26403, 'a2703779235bbfc1b984d5e23c8afc9866d9c504169189c720c25c1e36c3e3ea', 'NHWC'],
  look_: [`${HERE}m/look.data`, 4813184, '6197bf28c3ac1437f8190a1c35fdc27008ecb1387d9a06b20cdbfd594c44f98c', 'cpu'],
  hear: [`${THEIRS}web/hubert_body.onnx`, 35284216, 'd80ed0c8f61f47567ceddd7a1cb974b55abf5a9d35a789fe1a5aca3043d550d0', 'NHWC'],
  hear2: [`${THEIRS}web/hubert_out.onnx`, 1055323, '1879b5c379f0de22596f8efd5f5edc89895baf634f2c369f328f621865b2f2a9', 'NHWC'],
  act: [`${HERE}m/act.onnx`, 967475, '03f5cdfb40edf347d10b32713e0494b9285babdf93e2fd7a5f8223807e525992', 'NHWC'],
  act_: [`${HERE}m/act.data`, 48008584, '2fba2d46a15aae45ac12a617a2c96f3e8a8ef96b5f2858a7026155ad110d3faf', 'cpu'],
  act__: [`${HERE}m/act.json`, 5410, '866f25bb16a4262eb06dbce2db4124776a4a224ba1c1d91a0bf95c12fc745251', 'cpu'],
  mouth: [`${HERE}m/mouth-8c9e3190.json`, 11329, '8c9e3190dcf00d6bca133a39ed9510199d4e562a105c452635b6ca6bbd1cc9d6', 'cpu'],
  mouth_: [`${HERE}m/mouth.data`, 2514580, '2c4e6ddcdb0aa3c2a670b4168981b2dbf382af162d9b590192e68f8a00b45f66', 'cpu'],
  moves: [`${HERE}m/moves-5a6ef272.onnx`, 8551032, '5a6ef2726e3983113683c93842ba86e2dd7f9c6e7036b04a3de5b8aac4ad6865', 'cpu'],
  stitch: [`${THEIRS}web/stitch.onnx`, 192562, '6a1bca1fb68dce95ab665b071540b20feb46045d84ebd1a7c4c0c6786cc975d3', 'cpu'],
  face: [`${HERE}m/face.json`, 10143, '86579c21467b15da9e861bf6408b8e12b208564752edc619bc4e2a632b1ae56f', 'cpu'],
  face_: [`${HERE}m/face.data`, 68212296, 'e645f657f65d923d93564cfb35ec931224a93be6b16d26dee110add033403e59', 'cpu'],
  soft: [`${HERE}m/soft.json`, 10032, '8516dcefef4c544d04fcfc6a7ae85a3f9104c1ce767fc014ab80ae554a39bc58', 'cpu'],
  soft_: [`${HERE}m/soft.data`, 28247240, '18286a567b610bdd97b0be1171d6300b0ebc49fb342e0406fa7a97ddb6d8932e', 'cpu'],
  crisp: [`${HERE}m/crisp-ffbe4362.json`, 4825, '2c85170215165ffde62f546f93fef131778be4d3a59a68802fdabe1c5dd6c8f3', 'cpu'],
  crisp_: [`${HERE}m/crisp-ffbe4362.data`, 2426592, 'ffbe436211240defc6291db11ba27a8db311a75ddd72dc2ef27fc8ee91590287', 'cpu'],
  seen: [`${THEIRS}common/face_landmarker.task`, 3758596, '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff', 'cpu'],
  cut: [`${HERE}m/cut.tflite`, 249537, '191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b', 'cpu'],
  outline: [`${HERE}m/outline-73e2d1cb.onnx`, 14679580, '73e2d1cb63138aeda70939077a40df97c7dc1c3f908089b37a21ca8f386c1897', 'NCHW'],
  bones: [`${HERE}m/bones.task`, 9398198, '5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1', 'cpu'],
  start: [`${THEIRS}common/defaults.npz`, 24830, 'a3782863b8a9137b609bda20c522c836c1e8a3cdc6d5207a420849cd4e22439f', 'cpu'],
  start2: [`${THEIRS}common/defaults.json`, 3175, '29b34cb72dbfef8278863f91a2b400dcf80a9c77bebcfbe0f04e98933245c530', 'cpu'],
} as const satisfies Record<string, readonly [string, number, string, Way]>;
/** The ready-made people whose own light network there is. */
export type Own = Exclude<keyof typeof OWNS, `${string}_`>;
export const own = (who: string) => (who in OWNS && !who.endsWith('_') ? (who as Own) : undefined);
export type Name = keyof typeof FILES | keyof typeof OWNS | keyof typeof ONE;
export const about = (n: Name): readonly [string, number, string, Way] =>
  ((o: readonly [string, number, string, Way]) =>
    [o[0].startsWith(THEIRS) ? maker('face', o[0].slice(THEIRS.length)) : asset(o[0]), o[1], o[2], o[3]] as const)(
    n in FILES ? FILES[n as keyof typeof FILES] : n in ONE ? ONE[n as keyof typeof ONE] : OWNS[n as keyof typeof OWNS],
  );
/** The light drawing network (the makers' pruned one) only comes when a device is too slow for the sharp one. */
export const FOR_PHOTOS = ['motion', 'look', 'look_', 'face', 'face_', 'crisp', 'crisp_', 'hear', 'hear2', 'act', 'act_', 'act__'] as const; // the ready-made people do without them
/** Only for a picture without a background: who is the person, and where are shoulders, hips and feet. */
export const FOR_CLEAR = ['outline', 'bones'] as const;
export const NAMES = (Object.keys(FILES) as (keyof typeof FILES)[]).filter(
  n => !n.startsWith('soft') && !(FOR_CLEAR as readonly string[]).includes(n) && !(FOR_PHOTOS as readonly string[]).includes(n),
);
/** With the light painter for every picture: the big network draws a new picture eight times, then only the small ones work. */
export const FOR_ONE = ['motion', 'look', 'look_', 'face', 'face_', 'reader', 'one', 'one_'] as const;
const KEPT = 'photo-model-4';
export const PY = [
  '__init__',
  '_compositor',
  'detector',
  'gestures',
  'weights',
  'ops/__init__',
  'ops/audio2motion',
  'ops/condition_handler',
  'ops/crop',
  'ops/eye_info',
  'ops/get_mask',
  'ops/motion_stitch',
  'ops/smooth',
]
  .map(f => `ampixa_talkinghead/${f}.py`)
  .concat('ampixa_talkinghead/mp203_index.json', 'acting.py', 'mouth-7.py', 'photo_avatar.py');

export type Feeds = Record<string, { data: Float32Array | BigInt64Array; shape: number[] }>;
export type Maps = { roi: [number, number, number, number]; mask: Float32Array; map1: Int16Array; map2: Uint16Array };
export type Step = 'load' | 'face' | 'learn' | 'plan' | 'draw'; // learn: how much of a new photo is done, only said where that takes long

/** The Python runtime (Pyodide) and what it needs; loaded ahead, so that the bar moves and a stalled download is noticed. */
export const RUN: [string, number][] = [
  ['numpy-2.2.5-cp313-cp313-pyodide_2025_0_wasm32.whl', 3110297],
  ['opencv_python-4.11.0.86-cp313-cp313-pyodide_2025_0_wasm32.whl', 11772878],
  ['pyodide-lock.json', 114535],
  ['pyodide.asm.js', 1074248],
  ['pyodide.asm.wasm', 8647609],
  ['pyodide.mjs', 17616],
  ['python_stdlib.zip', 2423414],
  ['vision_wasm_internal.js', 336624],
  ['vision_wasm_internal.wasm', 14665716],
];
/** Megabytes the first visit loads, for the text on the page. */
export const SIZE = Math.round(
  (NAMES.reduce((a, n) => a + FILES[n][1], 0) + RUN.reduce((a, f) => a + f[1], 0) + 18e6 + OWNS.mara_[1]) / 1e6,
);
let lines = 3;
const queue: (() => void)[] = [];
/** Loads into memory, three files at a time. If nothing comes for 15 seconds it goes on from where it stopped. */
export async function load(url: string, size: number, got: (bytes: number) => void): Promise<Uint8Array> {
  if (lines) lines--;
  else await new Promise<void>(r => queue.push(r));
  try {
    const bytes = new Uint8Array(size);
    let at = 0;
    for (let empty = 0; ;) {
      const stop = new AbortController(),
        from = at;
      let idle = setTimeout(() => stop.abort(), 15000);
      try {
        const r = await fetch(url, { signal: stop.signal, ...(at ? { headers: { range: `bytes=${at}-` } } : {}) });
        if (!r.ok) throw new Error(`load ${url} ${r.status}`);
        const whole = /\/(\d+)$/.exec(r.headers.get('content-range') ?? '')?.[1];
        if (at && r.status === 206 && (whole ? +whole !== size : r.headers.get('content-encoding'))) {
          got(-at);
          at = 0;
          continue;
        } // a part of a packed file is no use
        if (at && r.status !== 206) {
          got(-at);
          at = 0;
        } // it only sends the whole file
        const reader = r.body!.getReader();
        for (let part; (part = await reader.read()).value; got(part.value.length)) {
          clearTimeout(idle);
          idle = setTimeout(() => stop.abort(), 15000);
          bytes.set(part.value, at);
          at += part.value.length;
        }
        if (at !== size) throw new Error(`${url} is incomplete`);
        return bytes;
      } catch (e) {
        if (at >= size) {
          got(-at);
          at = 0;
        }
        empty = at > from ? 0 : empty + 1;
        if (empty === 5) throw e;
        await new Promise(r => setTimeout(r, 500 + empty * 900));
      } finally {
        clearTimeout(idle);
      }
    }
  } finally {
    const next = queue.shift();
    if (next) next();
    else lines++;
  }
}

/** A checked file, from the browser's store if it is there. */
export async function file(name: Name, got: (bytes: number) => void): Promise<Uint8Array> {
  const [url, size, sum] = about(name),
    store = storing ? await self.caches?.open(KEPT).catch(() => undefined) : undefined,
    kept = await store?.match(url);
  if (kept) {
    const b = new Uint8Array(await kept.arrayBuffer());
    if (b.length === size) {
      got(size);
      return b;
    }
  }
  const bytes = (await load(url, size, got)) as Uint8Array<ArrayBuffer>;
  if (crypto.subtle) {
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
    if (hash !== sum) throw new Error(`${name} is not the expected file`);
  }
  await store?.put(url, new Response(bytes, { headers: { 'content-type': 'application/octet-stream' } })).catch(() => {
    /* It loads again next time. */
  });
  return bytes;
}

/** Everything the ready-made people need (what an own photo needs is there since it was made) into the browser's store, so that it works without a connection. */
export async function stock(share: (part: number) => void, stop: AbortSignal) {
  const names = [...new Set<Name>([...NAMES, ...FOR_CLEAR, 'one', 'one_', ...(Object.keys(OWNS) as Name[])])],
    all = names.reduce((a, n) => a + about(n)[1], 0);
  let sum = 0;
  const queue = [...names];
  await Promise.all(
    Array.from({ length: Math.min(4, queue.length) }, async () => {
      for (let n = queue.shift(); n && !stop.aborted; n = queue.shift())
        await file(n, b => {
          sum += b;
          share(sum / all);
        });
    }),
  );
}

/** The light drawing network leaves lips a little open; they are pressed this much more for it. */
export const FIRM = +((globalThis as any).firm ?? 0.03);
/** The big files are in the browser's store from an earlier visit. */
export const kept = async () => {
  try {
    const store = await caches.open(KEPT);
    return !!((await store.match(about('moves')[0])) && (await store.match(about('mouth_')[0])));
  } catch {
    return false;
  }
};
