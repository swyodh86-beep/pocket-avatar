// The window "Who does the thinking?": over the internet, or on this device, downloaded once.
import { able } from './brain';
import { fill, gone, MODELS, whole, type Kind } from './stock';
export type Mind = 'net' | Kind;
declare const __BUILD__: string;
const ALL = 'avatar-mind-all',
  KEEP = 'avatar-mind',
  TRY = 'avatar-mind-try',
  $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** Voices, ears, faces and the page itself: what comes along so that nothing needs a connection. */
const REST = 525e6;
const GOING = 'You can go on using the page. Keep it open; if the connection breaks, it goes on where it stopped.';
const gb = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`);
const get = (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set = (k: string, v?: string) => {
    try {
      if (v) localStorage.setItem(k, v);
      else localStorage.removeItem(k);
    } catch {
      /* Then only for this visit. */
    }
  };

/** `others` fetches what else is needed without a connection; `changed` hears of another choice. */
export async function choice({
  phone,
  others,
  changed,
  tell,
}: {
  phone: boolean;
  others(share: (part: number) => void, stop: AbortSignal): Promise<void>;
  changed(m: Mind, fresh: boolean): void;
  tell(t: string): void;
}) {
  const box = $<HTMLDialogElement>('thinker'),
    list = $('brains'),
    say = $('brain-say');
  const KINDS: Kind[] = ['small', 'medium', 'big', 'plus'],
    here = new Set<Kind>(); // here: with voices and people, not only the model
  let mind: Mind = 'net',
    busy: { k: Kind; stop: AbortController; part: number } | undefined,
    can = true;
  for (const k of KINDS) if ((await whole(k)) && (get(ALL) || get(KEEP) === k)) here.add(k);
  const was = get(KEEP) as Mind | null;
  if (was && was !== 'net' && here.has(was)) mind = was;
  if (mind !== 'net' && get(TRY)) {
    const lighter = (['medium', 'small'] as const).find(k => k !== mind && here.has(k));
    mind = lighter ?? 'net';
    set(KEEP, mind);
    tell(
      lighter
        ? 'That larger brain needed more memory than this device had free, so we switched to your lighter on-device brain.'
        : 'Thinking on this device needed more memory than it has free, so answers come from the language model under Answers again.',
    );
  }
  set(TRY);
  addEventListener('pagehide', () => set(TRY)); // closed by its owner: nothing wrong
  const TEXT: Record<Mind, [string, string]> = {
    net: [
      'A language model of your own',
      'From the language model chosen under Answers, at the bottom of the page. The words you say are sent to it.',
    ],
    small: [
      'On this device, light (Edge WebGPU)',
      'Smallest download, works offline and can see through the camera. Simpler answers, great for older phones.',
    ],
    medium: [
      phone ? 'On this device, balanced (Edge WebGPU · Recommended)' : 'On this device, balanced (Edge WebGPU)',
      'Qwen 3.5 (0.8B) on your graphics chip: much warmer conversation, memory and camera vision, light enough for most phones and computers.',
    ],
    big: [
      'On this device, smart (Edge WebGPU)',
      `Liquid 2B on your graphics chip: richer answers and sharper eyes.${phone ? ' Best on recent phones with plenty of free memory.' : ' Great on laptops and desktops.'}`,
    ],
    plus: [
      'On this device, smartest (Edge WebGPU)',
      `Qwen 3.5 (2B) on your graphics chip: our strongest offline conversation, character roleplay and camera vision.${phone ? ' For flagship phones (8 GB+ RAM) or computers.' : ' Best for a good computer.'}`,
    ],
  };
  function choose(m: Mind, fresh = false) {
    mind = m;
    set(KEEP, m);
    draw();
    changed(m, fresh);
  }
  async function load(k: Kind) {
    if (busy) return;
    const it = (busy = { k, stop: new AbortController(), part: 0 });
    say.textContent = GOING;
    draw();
    const awake = await navigator.wakeLock?.request('screen').catch(() => undefined),
      show = (part: number) => {
        it.part = Math.max(it.part, part);
        const m = list.querySelector<HTMLProgressElement>('progress'),
          t = list.querySelector('.how-far');
        if (m) m.value = it.part;
        if (t) t.textContent = `${Math.floor(100 * it.part)}%`;
      };
    try {
      const room = await navigator.storage?.estimate?.().catch(() => undefined);
      if (room?.quota && room.quota - (room.usage ?? 0) < (MODELS[k].size + REST) * 1.05)
        throw new DOMException('full', 'QuotaExceededError');
      await navigator.storage?.persist?.().catch(() => false);
      const all = MODELS[k].size + REST;
      // It goes on by itself when the connection breaks, or the phone sleeps in between; all that is here already is skipped.
      for (let empty = 0; ;) {
        const before = it.part;
        try {
          await fill(k, n => show(n / all), it.stop.signal);
          await others(p => show((MODELS[k].size + REST * p) / all), it.stop.signal);
          break;
        } catch (e) {
          if (it.stop.signal.aborted || (e as Error).name === 'QuotaExceededError') throw e;
          empty = it.part > before + 0.002 ? 0 : empty + 1;
          if (empty > 5) throw e;
          console.warn('brain', e);
          say.textContent = navigator.onLine
            ? 'The connection broke. It goes on by itself in a moment…'
            : 'There is no internet right now. It goes on by itself when it is back.';
          await new Promise<void>(ok => {
            const t = setTimeout(ok, navigator.onLine ? 1500 * 2 ** empty : 600e3);
            for (const [at, w] of [
              [window, 'online'],
              [it.stop.signal, 'abort'],
            ] as [EventTarget, string][])
              at.addEventListener(
                w,
                () => {
                  clearTimeout(t);
                  ok();
                },
                { once: true },
              );
          });
          if (it.stop.signal.aborted) return;
          say.textContent = GOING;
        }
      }
      if (it.stop.signal.aborted) return;
      here.add(k);
      set(ALL, __BUILD__);
      busy = undefined;
      say.textContent = 'Ready. From now on they think on this device, also in airplane mode.';
      choose(k, true);
    } catch (e) {
      console.warn('brain', e);
      if (!it.stop.signal.aborted)
        say.textContent =
          (e as Error).name === 'QuotaExceededError'
            ? 'There is not enough free room on this device for it.'
            : navigator.onLine
              ? 'The download broke off. Press Download again, it goes on where it stopped.'
              : 'There is no internet right now. Press Download again when it is back, it goes on where it stopped.';
    } finally {
      if (busy === it) busy = undefined;
      void awake?.release();
      draw();
    }
  }
  function draw() {
    list.replaceChildren(
      ...(['net', ...KINDS] as Mind[]).map(m => {
        const row = document.createElement('div'),
          pick = document.createElement('button'),
          got = m === 'net' || here.has(m),
          loading = busy?.k === m;
        row.className = 'brain';
        Object.assign(pick, { type: 'button', role: 'radio', ariaChecked: String(mind === m), disabled: m !== 'net' && !can });
        pick.append(
          Object.assign(document.createElement('b'), { textContent: TEXT[m][0] }),
          Object.assign(document.createElement('span'), { textContent: TEXT[m][1] }),
        );
        pick.onclick = () => {
          if (got) choose(m);
          else if (!busy) void load(m as Kind);
        };
        row.append(pick);
        if (loading) {
          const p = document.createElement('div'),
            x = Object.assign(document.createElement('button'), {
              type: 'button',
              textContent: 'Stop',
              onclick: () => {
                busy?.stop.abort();
                say.textContent = 'Stopped. What is loaded already is kept.';
              },
            });
          p.className = 'far';
          p.append(
            Object.assign(document.createElement('progress'), { max: 1, value: busy!.part }),
            Object.assign(document.createElement('span'), { className: 'how-far', textContent: `${Math.floor(100 * busy!.part)}%` }),
            x,
          );
          row.append(p);
        } else if (m !== 'net' && can) {
          const b = Object.assign(document.createElement('button'), {
            type: 'button',
            className: got ? 'less' : 'main wide',
            textContent: got ? 'Delete the download' : `Download (${gb(MODELS[m].size + (get(ALL) || here.size ? 0 : REST))})`,
            disabled: !!busy,
          });
          b.onclick = async () => {
            if (!got) return void load(m);
            here.delete(m);
            await gone(m);
            say.textContent = 'Deleted.';
            if (mind === m) choose('net');
            else draw();
          };
          row.append(b);
        }
        return row;
      }),
    );
  }
  $('brain-end').onclick = () => box.close();
  // A new version of the page has new files: they are fetched quietly, so that it still works without a connection.
  if (mind !== 'net' && get(ALL) !== __BUILD__)
    setTimeout(() => {
      if (navigator.onLine && !busy)
        void others(() => {}, new AbortController().signal).then(
          () => set(ALL, __BUILD__),
          e => console.warn('others', e),
        );
    }, 25e3);
  return {
    get mind() {
      return mind;
    },
    /** Is something being downloaded? */
    get busy() {
      return !!busy;
    },
    get local(): Kind | undefined {
      return mind === 'net' ? undefined : mind;
    },
    open(why = '') {
      say.textContent = why || (phone ? 'Better on Wi-Fi.' : '');
      draw();
      box.showModal();
      void able().then(ok => {
        if (ok === can) return;
        can = ok;
        say.textContent =
          'This browser cannot think by itself yet. The newest Safari, Chrome or Edge can, on most devices from the last few years.';
        draw();
      });
    },
    /** A phone closes a page that takes too much memory without a word; if that happens it is noticed the next time. */
    trying(on: boolean) {
      if (phone) set(TRY, on ? '1' : undefined);
    },
  };
}
