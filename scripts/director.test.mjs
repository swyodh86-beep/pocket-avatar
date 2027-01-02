// Standalone checks for the traffic director (no test framework in this project).
// Run: node scripts/director.test.mjs
import { route } from '../src/director.ts';

const cases = [
  // Danny's original 12 sample messages from mara-traffic-director.py
  ['stop', 'STOP'],
  ['hey Mara, long shift tonight', 'LOCAL'],
  ["lol that's exactly what I said", 'LOCAL'],
  ['set a timer for 20 minutes', 'TOOL'],
  ['cue up that script by name and sync the video', 'TOOL'],
  ['remind me to call the kids tomorrow', 'TOOL'],
  ['remember what I told you about the converter?', 'LOCAL'],
  ['explain why speculative decoding is faster, step by step', 'CLOUD'],
  ['debug this error and refactor the router code', 'CLOUD'],
  ['compare these two models and analyze the tradeoffs in detail', 'CLOUD'],
  ['what do you think about smaller models doing more passes?', 'LOCAL'],
  ['hmm', 'ASK'],
  // Hard rules and edges
  ['Stop!', 'STOP'],
  ['never mind', 'STOP'],
  ['what time is it', 'TOOL'],
  ['turn the lights off', 'TOOL'],
];

let failed = 0;
for (const [message, want] of cases) {
  const d = route(message);
  const ok = d.route === want;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${d.route.padEnd(5)} want ${want.padEnd(5)} conf ${d.confidence.toFixed(2)}  ${JSON.stringify(message)} -> ${d.reason}`);
}

// Availability fallbacks must stay honest, never silently pretend.
const noCloud = route('debug this error and refactor the router code', { cloudAvailable: false });
console.log(`${noCloud.route === 'LOCAL' ? 'ok  ' : 'FAIL'} hard task without cloud -> ${noCloud.route} (${noCloud.reason})`);
if (noCloud.route !== 'LOCAL') failed++;
const noLocal = route('hey Mara, long shift tonight', { localAvailable: false });
console.log(`${noLocal.route === 'CLOUD' ? 'ok  ' : 'FAIL'} chat without local brain -> ${noLocal.route} (${noLocal.reason})`);
if (noLocal.route !== 'CLOUD') failed++;

if (failed) {
  console.error(`\n${failed} director check(s) failed`);
  process.exit(1);
}
console.log('\nAll director checks passed.');
