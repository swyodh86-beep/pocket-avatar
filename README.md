<div align="center">

<a href="https://darlow.me/avatar"><img src="docs/hero.webp" width="100%" alt="Many invented people, cartoons and characters, all speaking at the same time"></a>

# Pocket Avatar

**Bring any face to life. In the browser. Nothing is uploaded.**

One photo becomes somebody who speaks, listens and answers, at 60 pictures a second.<br>
The network that draws every face is **2.1 MB**.

[**Try it now**](https://darlow.me/avatar) · [Watch the film](https://cdn.jsdelivr.net/gh/kerpopule/pocket-avatar@1.0.0/docs/pocket-avatar.mp4) · [Put it in your app](#put-it-in-your-app) · [Models](https://huggingface.co/darlow/pocket-avatar)

[![Stars](https://img.shields.io/github/stars/kerpopule/pocket-avatar?style=for-the-badge&color=ffc35c&labelColor=14131a)](https://github.com/kerpopule/pocket-avatar/stargazers)
[![Code: Apache 2.0](https://img.shields.io/badge/code-Apache_2.0-ff8f5c?style=for-the-badge&labelColor=14131a)](LICENSE)
[![Models: CC BY 4.0](https://img.shields.io/badge/models-CC_BY_4.0-c98bff?style=for-the-badge&labelColor=14131a)](MODEL-LICENSE.md)
[![Servers: none](https://img.shields.io/badge/servers-none-7fb2ff?style=for-the-badge&labelColor=14131a)](#is-it-really-private)

</div>

## ✨ What’s Added in This Edition (Edge WebGPU + Persistent Memories)

Everything that makes Pocket Avatar special — the 2.1 MB 60 fps face painter, 38 characters, 41 voices, voice cloning, 31 languages, and photo-to-avatar magic — works **100% unchanged**. Built right on top of it:

1. **4 On-Device Edge WebGPU Brains (Unlocked on Phones & PCs):**
   - **Light (0.3 GB):** `LFM2.5-VL-450M` — fastest and smallest download for older phones.
   - **Balanced (0.7 GB · Recommended):** `Qwen3.5-0.8B` — much warmer conversation, roleplay, memory, and live camera vision while fitting comfortably on mobile graphics chips.
   - **Smart (1.3 GB):** `LFM3-VL-2B` — unlocked on phones as well as computers (with automatic fallback if a device runs short on memory).
   - **Smartest (1.6 GB):** `Qwen3.5-2B` — strongest offline conversation, humor, character roleplay, and live camera vision on WebGPU.
2. **Warmer, More Natural Conversation Flow:**
   - Replaced robotic greedy decoding and the strict 30-word cutoff with natural sampling, deeper turn context, and smooth 2–3 sentence spoken pacing.
3. **Persistent Per-Avatar Memories (100% Private in Your Browser):**
   - Each character (and every photo avatar you create) automatically remembers key personal facts you tell them out loud (your name, pets, favorites, projects, *"Remember that…"*) **plus** your recent conversation history across sessions and app restarts.
   - View, add, or delete individual memory pills anytime under the **Personality** tab (**What [Name] remembers**).
4. **1-Click Free Phone & PC Hosting (GitHub Pages):**
   - Once merged to `main`, go to your repo’s **Settings → Pages → Build and deployment → Source: GitHub Actions**. Within ~1 minute your app is live at `https://<your-username>.github.io/pocket-avatar/` — open it on your phone and tap **Add to Home Screen**!

## See it

<a href="https://cdn.jsdelivr.net/gh/kerpopule/pocket-avatar@1.0.0/docs/pocket-avatar.mp4"><img src="docs/film.jpg" width="100%" alt="Watch the film, 71 seconds, with sound"></a>

<table>
<tr>
<td width="50%"><img src="docs/relay.webp" width="100%" alt="One sentence, passed from face to face"></td>
<td width="50%"><img src="docs/photo.webp" width="100%" alt="A photo wakes up on a phone"></td>
</tr>
<tr>
<td><b>One sentence, eight faces.</b> People, cartoons, anime, comics, toy blocks: all drawn by the same small network.</td>
<td><b>Your photo wakes up.</b> It takes a few seconds, once. After that it is there at once, even without a connection.</td>
</tr>
</table>

<img src="docs/bodies.webp" width="100%" alt="Four people speaking: a headshot, a half body and two full bodies, each on another background">

**Headshot, half body or full body, on any background.** They breathe, shift their weight and let their arms hang while they talk. Works with your own photo too: it finds you, cuts you out, and does all of that in your browser.

Everybody you see here is invented, and every frame was drawn by Pocket Avatar.

## Try it, keep it

Open **[darlow.me/avatar](https://darlow.me/avatar)** on your phone or computer.

- Pick one of 38 characters, or take a photo of yourself
- Choose **headshot, half body or full body**, and what is behind them: the photo, nothing, a colour, green screen, or a picture of your own
- Choose from 41 voices, mix two, or record your own
- Pick one of **31 languages**, from Hindi, Indonesian, Japanese, Korean and Vietnamese to Arabic and Spanish. They speak it, understand it and answer in it
- Press **Talk** and have a conversation, or type something and hear it at once; one more button makes a video of it
- **Go offline:** download a brain once, switch on airplane mode, and keep talking
- **Let it see you:** switch the camera on during a talk and show it something. The pictures never leave your device
- The people and voices you make stay in your browser. Hold one down to rename or delete it
- Put it on your Home Screen, and it is an app

## Put it in your app

One tag:

```html
<script type="module" src="https://cdn.jsdelivr.net/gh/kerpopule/pocket-avatar@1/dist/pocket-avatar.js"></script>

<pocket-avatar character="violet"></pocket-avatar>

<button onclick="document.querySelector('pocket-avatar').speak('Hello! I live inside your browser.')">Speak</button>
```

Or a few lines, with a photo and a real conversation:

```js
import { createAvatar, openAI } from 'https://cdn.jsdelivr.net/gh/kerpopule/pocket-avatar@1/dist/pocket-avatar.js';

const avatar = await createAvatar(document.querySelector('#face'), { photo: file, voice: 'af_heart' });

await avatar.speak('Wait. Is that me? I love this!');

const talk = await avatar.converse({
  brain: openAI({ url: 'http://localhost:11434/v1', model: 'gemma4' }), // Ollama, or anything that speaks the OpenAI format
  greeting: 'Hi! What would you like to talk about?',
  heard: words => console.log('You:', words),
});
```

| | |
|---|---|
| `createAvatar(element, options)` | `character`, `photo` (file, picture or address), `voice`, `clear` and `show` (see below), `keep` (a name under which a photo stays learnt in this browser), `credit`, `label`, `processor` (see [below](#without-a-graphics-card)), `progress` |
| `avatar.speak(text)` | Says it. Also takes a stream of text, so it can begin before an answer is complete |
| `avatar.play(sound)` | The lips follow any recording, in any language |
| `avatar.converse({ brain })` | Listens, lets you think in the middle of a sentence, answers, nods while you speak, and can be interrupted |
| `avatar.film(text)` | An MP4 of it |
| `avatar.change({ photo })` | Somebody else, or another voice |
| `avatar.stop()`, `avatar.destroy()` | |
| `characters`, `voices`, `languages` | Everybody, and everything they can sound like |
| `missing()` | Why this browser cannot do it, or nothing |

Four small pages to start from are in [`examples/`](examples). Try them like this:

```bash
git clone https://github.com/kerpopule/pocket-avatar && cd pocket-avatar
npm install
npm run dev      # the examples
npm run app      # the whole app, as on darlow.me/avatar
```

### All of somebody, on any background

```html
<pocket-avatar character="grace" show="whole" style="height: 80vh"></pocket-avatar>
```

`show` is `head`, `bust` (head and shoulders), `half` or `whole`. The background is then left out, and whatever lies behind the element on your page shows through. With a photo:

```js
const avatar = await createAvatar(element, { photo: file, clear: true, show: 'whole' });
await avatar.appear();                 // comes together out of nothing; appear(false) lets them go again
await avatar.change({ photo: file, show: 'half' });
```

There should be one person in the photo. If their feet are in it, they stand; if not, they end where the photo ends. [`examples/body.html`](examples/body.html) shows all of it.

### Have the whole app on your own website

```bash
npm run build:app      # app-dist/ goes on any web space, no server needed
```

The models come from Hugging Face. To load nothing from anywhere else, fetch them first (about 1.1 GB, and with `BRAIN=small` in front 0.3 GB more; a visitor only loads what is used):

```bash
npm run assets -- app/public/files
VITE_ASSETS=./files/ npm run build:app
```

With the library instead of the app: `useAssets('/files/')` before the first avatar.

### Where the answers come from

Pocket Avatar is the face, the voice and the ears. The thinking is yours to choose:

- **On the visitor's own device,** with no server and no key: `onDevice()`, see below
- **On your own computer:** [Ollama](https://ollama.com), LM Studio, llama.cpp: `openAI({ url, model })`
- **Any service** that speaks the OpenAI format, such as OpenRouter. Do not put a key into a public page; use the next one
- **A small server of your own:** [`brain/worker.mjs`](brain/worker.mjs) runs on Cloudflare, keeps the key off the page, and answers with Gemma 4 unless you say otherwise; when a model is busy the next one takes over: `server(url)`
- **Your own function:** `brain: async (said, past) => 'an answer'`

**On the device** the brain is downloaded once (0.3 GB, or 1.3 GB for a smarter one with `big: true`) and kept in the browser. Then nothing said or shown is sent anywhere, and it works in airplane mode:

```js
const brain = onDevice({ name: 'Mara', role });          // { big: true } for a good computer
await brain.load(part => (bar.value = part));            // ask first: it is a big download
const talk = await avatar.converse({ brain });
```

It can see as well: `onDevice({ look: () => createImageBitmap(video) })` gives it what your camera element shows at that moment. The models are LFM2.5-VL-450M and LFM3-VL-2B by Liquid AI. They are free, also for business, up to 10 million dollars of yearly revenue; [all terms](THIRD_PARTY.md). A phone needs a fairly recent browser and about 2 GB of free memory; the app goes back to your other brain by itself if that was too much.

**A personality** is a few sentences, for each avatar its own. The app has a tab for it; in code it goes to the brain:

```js
const role = 'You are Captain Brine, a grumpy pirate who secretly loves knitting. You call everybody deckhand.';
brain: openAI({ url, model, name: 'Mara', role }); // or server(url, { name: 'Mara', role })
```

Whatever is written there, the rules around it keep the avatar kind to the person in front of it, who may be a child.

### Other languages

The voice decides the language. `hi:F1` speaks Hindi, and a talk with it is heard in Hindi as well. Tell the brain too, so that it answers in it:

```js
const avatar = await createAvatar(box, { character: 'mara', voice: 'hi:F1' });
await avatar.speak('नमस्ते! आज आप कैसे हैं?');
await avatar.converse({ brain: onDevice({ name: 'Mara', language: 'Hindi', she: true }) }); // or server(), openAI()
```

`languages` lists all 31, `voices` the ten voices of each (`F1` to `F5`, `M1` to `M5`). It all runs in the browser. The voices are [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) by Supertone, whose licence allows commercial use and asks you to pass on its [use restrictions](https://huggingface.co/darlow/pocket-avatar/blob/main/speech/world/LICENSE). Copying your own voice works in English for now.

## How it works

```mermaid
flowchart LR
  P[Your photo] -->|once, a few seconds| R[Reader<br>17 MB]
  R --> M[What is special<br>about this face]
  T[Text] --> V[Voice] --> S[Sound]
  S --> L[Movement<br>8.6 MB]
  L --> D
  M --> D[Painter<br>2.1 MB]
  D -->|60 times a second| F[The face]
```

Most talking faces need a big network for every single picture. Here the big one ([ampixa-talkinghead](https://huggingface.co/suryatmodulus/talkinghead), which comes from Ditto and LivePortrait) works only once: it shows a new photo with eight expressions. The **reader** turns these into a small description of the face. From then on only the **painter** works. It is so small that it runs on the graphics chip of a phone, inside a web page, with a WebGPU player written for it.

Details on the networks and how they were trained are in [`training/`](training).

What a visitor loads, once (it is kept for the next visit):

| | |
|---|---|
| A ready-made character, with everything it needs to run | about 100 MB |
| The first words in a ready voice | 33 MB more |
| The first words in another language | 102 MB more |
| The first photo of your own | 135 MB more |
| The first half or full body of a ready-made character | about 6 MB each |
| Half or full body with a photo of your own | 25 MB more, once |
| The first conversation | 35 MB more |
| A brain for the device, only if you ask for it | 0.3 or 1.3 GB more |
| Every person you make | about 6 MB, kept in your browser |

## Is it really private?

The photo, the recording of your voice and what the microphone hears are worked on in your browser and kept there. There is no server to send them to. Load the page, switch on airplane mode, and it still works.

In a conversation the *words* go, as text, to the language model you chose. If that one runs on your own computer, or right in the browser with `onDevice()`, nothing leaves it at all. The camera only works with the brain in the browser, so no picture is ever sent.

## What it needs

A fairly recent browser. No graphics card is needed: where there is a graphics chip with WebGPU and 16 bit numbers (Chrome and Edge 121 or newer, Safari 26 or newer) it does the drawing, everywhere else the processor does, with the same pictures. The page says so when something is missing.

What it cannot do well yet: a few very fine hairs get lost when the background is taken away, hands do not gesture, very wide laughs do not close the lips all the way, long beards are a little soft, and it does not turn the head far. A copied voice speaks English only, and without a graphics chip the other languages need a few seconds before they begin.

### Without a graphics card

Nothing to switch on: where the browser has no usable graphics chip, or the chip gives up, the processor draws the same full face. The painter is small enough for that. It is written in C ([`pen.c`](src/photo/pen/pen.c)) and runs as WebAssembly in up to four workers, each drawing a picture for a moment a little ahead, so it needs no special headers. On a desktop PC with an Intel Core i3-12100F it draws about 20 pictures a second, on an Apple M-series Mac about 25, which is all that is planned. A computer that is too slow for it gets the simple mouth instead.

Learning a new photo needs the big network once for eight or nine pictures. On the processor ([`big.c`](src/photo/pen/big.c)) that took 20 to 45 seconds on the Mac and about a minute on that PC, instead of a few seconds. In Edge on Windows the whole browser then took up to 2.7 GB of memory, and up to 2.3 GB while only talking. After that the photo talks like everybody else. Films are saved without a graphics chip too. It needs no WebGL either.

If the graphics chip is busy with a game or a language model, leave it alone: `createAvatar(element, { processor: true })`, or `<pocket-avatar processor>`. Then the processor draws, learns photos, saves films and makes the voices, although there is a chip. It cannot be switched while somebody is there; make the avatar again.

### Slow computers

The app finds out how fast a browser really is. Where the full face would only hold up the page, a simple mouth speaks, and where our voices are made slower than they are heard, the computer's own voice takes over. The usual reason is the extra security of Edge, which runs WebAssembly more than ten times slower: click the lock next to the address, switch off "Enhance security for this site", then reload.

The voices use up to four processor cores on a page that is served with these two headers. It helps most where there is no graphics chip. Pictures and films from other websites then need `crossorigin="anonymous"`:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

## Please be decent

Use photos and voices of yourself, or of people who said yes. Do not make anyone appear to say what they did not say. The words "Made with AI" are on by default for that reason.

## Take it, sell it

Use it at work, change it, build a product on it, earn millions with it. Nothing to pay, nobody to ask. The code is [Apache 2.0](LICENSE), the models and characters are [CC BY 4.0](MODEL-LICENSE.md).

**One thing in return: say where it comes from.** The small ⓘ on the avatar already does. If it does not fit, switch it off and [put one line somewhere else](CREDIT.md):

> Talking avatar by [Steve Darlow](https://darlow.me), [Pocket Avatar](https://github.com/kerpopule/pocket-avatar)

## Star it

A star helps others find it.

<a href="https://github.com/kerpopule/pocket-avatar/stargazers">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/kerpopule/pocket-avatar/stars/stars-dark.svg">
    <img alt="Stars over time" src="https://raw.githubusercontent.com/kerpopule/pocket-avatar/stars/stars.svg" width="100%">
  </picture>
</a>

## Thanks

Pocket Avatar stands on open work by Ampixa, Ant Group, Kuaishou, Sam Bhattacharyya (Longpipe), hexgrad, drmhse, Kyutai, vidalmaxime, Telegram, Liquid AI, Hugging Face, Chris Cheng, Mika Suominen, Callable, Google and many more. Who did what, with all licences: [THIRD_PARTY.md](THIRD_PARTY.md).

Made by [Steve Darlow](https://darlow.me).
