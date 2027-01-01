// Thinks and sees on the visitor's own device, on a thread of its own: LFM2.5-VL-450M or LFM3-VL-2B by Liquid AI (LFM Open License 1.0) as
// ONNX by onnx-community, run by transformers.js (Apache 2.0). Words and pictures never leave this thread.
import {
  AutoModelForImageTextToText,
  AutoProcessor,
  env,
  InterruptableStoppingCriteria,
  RawImage,
  TextStreamer,
} from '@huggingface/transformers';
import { paths, turn } from './ort';
import { file, MODELS, type Kind } from './stock';
import { sentences } from './words';

export type Turn = { q: string; a: string };
export type AskBrain =
  { open: Kind } | { job: number; system: string; past: Turn[]; said: string; look?: ImageBitmap; most?: number } | { stop: true };
export type TellBrain =
  | { ready: true }
  | { failed: string; job?: number }
  | { job: number; line: string }
  | { job: number; end: true; first: number; words: number };
const tell = (t: TellBrain) => postMessage(t);
let model: any,
  processor: any,
  kind: Kind,
  stopper = new InterruptableStoppingCriteria(),
  last = 0;

/** The same file, but its content only begins to come when the part before it is done. (Its size is asked for much earlier.) */
function inTurn(r: Response, part: string) {
  let from: ReadableStreamDefaultReader<Uint8Array> | undefined;
  return new Response(
    new ReadableStream<Uint8Array>(
      {
        async pull(c) {
          if (!from) {
            await turn(part);
            from = r.body!.getReader();
          }
          const { done, value } = await from.read();
          if (done) c.close();
          else c.enqueue(value);
        },
        cancel: () => void from?.cancel(),
      },
      { highWaterMark: 0 },
    ),
    { headers: r.headers },
  );
}
async function start(k: Kind) {
  kind = k;
  (globalThis as any).ortPages = 16384; // 1 GB at most; it takes far less, the weights go straight to the graphics chip. See ort.mjs
  env.allowLocalModels = false;
  env.useBrowserCache = false;
  env.useWasmCache = false;
  env.useCustomCache = true;
  env.customCache = {
    match: async (u: any) => {
      const f =
        String(u.url ?? u)
          .split(`/resolve/`)[1]
          ?.split('/')
          .slice(1)
          .join('/') ?? '';
      const r = await file(k, f);
      return r && /\.onnx_data/.test(f) ? inTurn(r, f.split('.onnx')[0]) : r;
    },
    put: async () => {},
  } as any;
  env.fetch = (async () => new Response(null, { status: 404 })) as any; // what is not in the store does not exist
  Object.assign((env.backends.onnx as any).wasm, { wasmPaths: paths, numThreads: 1 });
  const { name, rev } = MODELS[k],
    into = () => {}; // with somebody who listens, a file is read into its place piece by piece; without, it is held twice
  processor = await AutoProcessor.from_pretrained(name, { revision: rev, progress_callback: into });
  model = await AutoModelForImageTextToText.from_pretrained(name, {
    revision: rev,
    dtype: 'q4f16',
    device: 'webgpu',
    progress_callback: into,
  });
  await answer({ job: -1, system: 'Say hi.', past: [], said: 'Hi', most: 2 }); // the first run prepares the chip
  tell({ ready: true });
}
async function answer({ job, system, past, said, look, most = 150 }: Extract<AskBrain, { job: number }>) {
  let picture: RawImage | undefined;
  if (look) {
    const c = new OffscreenCanvas(look.width, look.height),
      x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(look, 0, 0);
    look.close();
    picture = new RawImage(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height, 4).rgb();
  }
  const text = (t: string) => ({ type: 'text', text: t }),
    chat = [
      { role: 'system', content: [text(system)] },
      ...past.flatMap(t => [
        { role: 'user', content: [text(t.q)] },
        { role: 'assistant', content: [text(t.a)] },
      ]),
      { role: 'user', content: [...(picture ? [{ type: 'image' }] : []), text(said)] },
    ];
  const all = processor.apply_chat_template(chat, { add_generation_prompt: true, tokenize: false, enable_thinking: false }) as string;
  const qwen = /^qwen/i.test(model?.config?.model_type ?? '');
  const input = picture
    ? await (qwen ? processor(all, picture) : processor(picture, all, { add_special_tokens: false }))
    : processor.tokenizer(all, { add_special_tokens: false });
  const began = performance.now(),
    cut = sentences(),
    stop = (stopper = new InterruptableStoppingCriteria());
  let first = 0,
    words = 0;
  const lines = (l: string[]) => {
    for (const line of l) if (job >= 0 && !stop.interrupted) tell({ job, line });
    if (cut.enough) stop.interrupt();
  };
  await model.generate({
    ...input,
    max_new_tokens: most,
    repetition_penalty: 1.06,
    ...(kind === 'small'
      ? { do_sample: true, temperature: 0.4, top_k: 40 }
      : qwen
        ? { do_sample: true, temperature: 0.6, top_p: 0.9, top_k: 40 }
        : { do_sample: true, temperature: 0.45, top_k: 40 }),
    stopping_criteria: stop,
    streamer: new TextStreamer(processor.tokenizer, {
      skip_prompt: true,
      skip_special_tokens: true,
      callback_function: (x: string) => {
        first ||= performance.now() - began;
        lines(cut.add(x));
      },
      token_callback_function: () => {
        words++;
      },
    }),
  });
  const cutShort = stop.interrupted && !cut.enough;
  if (job >= 0 && !cutShort) {
    for (const line of cut.rest()) tell({ job, line });
    tell({ job, end: true, first: Math.round(first), words });
  }
}
let line: Promise<unknown> = Promise.resolve();
export function take(data: AskBrain) {
  if ('stop' in data) {
    last = Infinity;
    stopper.interrupt();
    return;
  }
  if ('job' in data) {
    last = data.job;
    stopper.interrupt();
  } // a new question ends the answer before
  line = line
    .then(() => ('open' in data ? start(data.open) : last === data.job ? answer(data) : undefined))
    .catch(e => {
      console.warn('brain', e);
      tell({ failed: String(e?.message ?? e), ...('job' in data && { job: data.job }) });
    });
}
