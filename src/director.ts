// Mara's traffic director: a tiny always-on foreman that reads each request first and routes it, so the big brain never
// wakes up for a small job and the small brain never gets handed a job it will fumble. Ported from Danny's
// mara-traffic-director.py prototype (Jan 1, 2027).
//
// Deliberately NOT a model: rules + confidence scoring. It runs in microseconds, every decision is explainable
// (`reason`), and the app logs every decision — that log becomes training data if/when this is replaced by a tiny
// classifier trained on the visitor's own phrasing. STOP and TOOL stay hard rules forever: safety and direct
// commands never go through a probabilistic model.

export type Route = 'STOP' | 'TOOL' | 'LOCAL' | 'CLOUD' | 'ASK';
export type ToolKind = 'timer' | 'reminder' | 'media' | 'device' | 'clock' | 'app';

export interface Decision {
  route: Route;
  /** 0..1 */
  confidence: number;
  reason: string;
  /** How long the director itself took, in microseconds. */
  micros: number;
  /** Set when route is TOOL: which tool table entry should handle it. */
  tool?: ToolKind;
}

export interface DirectorContext {
  cloudAvailable?: boolean;
  localAvailable?: boolean;
}

const STOP_PHRASES = new Set([
  'stop',
  'stop it',
  'halt',
  'pause',
  'wait',
  'shut up',
  'quiet',
  'never mind',
  'nevermind',
  'cancel that',
  'emergency stop',
]);

// Direct commands: verb-led, no reasoning needed. Extend freely.
const TOOL_PATTERNS: [RegExp, ToolKind, string][] = [
  [/\b(set|start)\b.*\b(timer|alarm|reminder)\b/, 'timer', 'timer/alarm/reminder'],
  [/\bremind me\b/, 'reminder', 'reminder'],
  [/\b(play|pause|resume|skip|queue|cue up|put on)\b/, 'media', 'media/script control'],
  [/\b(turn|switch)\b.*\b(on|off)\b/, 'device', 'device toggle'],
  [/\bwhat time is it\b/, 'clock', 'clock'],
  [/\b(open|launch|close)\b.*\b(app|settings|youtube|spotify)\b/, 'app', 'app control'],
];

// Signals a request needs the big brain.
const HARD_SIGNALS: [RegExp, number][] = [
  [/\b(prove|derive|calculate|solve|optimi[sz]e|debug|refactor)\b/g, 2],
  [/\b(compare|analy[sz]e|research|investigate|explain why|how does .* work)\b/g, 2],
  [/\b(write|draft|build|code|script|plan)\b.*\b(app|program|essay|report|itinerary)\b/g, 2],
  [/\b(step by step|in detail|thoroughly|pros and cons)\b/g, 1],
  [/\b(summari[sz]e|translate)\b.*\b(article|document|pdf|this whole)\b/g, 2],
];

// Signals it's everyday chat the local model owns.
const CHAT_SIGNALS: [RegExp, number][] = [
  [/^(hey|hi|hello|yo|morning|night|lol|haha|thanks|thank you|ok|okay|yes|no|yeah|yep|nope)\b/g, 2],
  [/\b(how are you|what do you think|remember when|tell me a joke|i feel|i'm tired|long shift)\b/g, 2],
  [/\b(remember|what did i|do you recall)\b/g, 1], // memory recall: local + facts DB
];

const count = (text: string, signals: [RegExp, number][]) =>
  signals.reduce((sum, [pattern, weight]) => sum + weight * (text.match(pattern)?.length ?? 0), 0);

/** Routes one message. Pure and synchronous: no I/O, no model, safe to call on every utterance. */
export function route(message: string, ctx: DirectorContext = {}): Decision {
  const t0 = performance.now();
  const text = message.trim().toLowerCase();
  const words = text.split(/\s+/).filter(Boolean);
  const cloudAvailable = ctx.cloudAvailable ?? true;
  const localAvailable = ctx.localAvailable ?? true;
  const done = (r: Route, confidence: number, reason: string, tool?: ToolKind): Decision => ({
    route: r,
    confidence,
    reason,
    micros: (performance.now() - t0) * 1000,
    ...(tool ? { tool } : {}),
  });

  // 1. Safety / barge-in first. No model, no debate.
  if (STOP_PHRASES.has(text.replace(/[!.\s]+$/, ''))) return done('STOP', 1, 'stop phrase — instant override, no model');

  // 2. Direct commands go straight to tools.
  for (const [pattern, tool, label] of TOOL_PATTERNS)
    if (pattern.test(text)) return done('TOOL', 0.95, `direct command: ${label}`, tool);

  // 3. Score hard vs chat signals.
  let hard = count(text, HARD_SIGNALS);
  let chat = count(text, CHAT_SIGNALS);
  if (words.length > 60) hard += 2; // long paste = probably a real task
  else if (words.length <= 12) chat += 1; // short = probably conversation

  if (hard >= 3 && hard > chat) {
    if (cloudAvailable)
      return done('CLOUD', Math.min(0.6 + hard * 0.1, 0.95), `hard-task signals (${hard}) — wake the big brain`);
    if (localAvailable)
      return done('LOCAL', 0.5, 'hard task but cloud unavailable — local does its best, say so');
    return done('ASK', 0.3, 'hard task but no brain is available — say so plainly');
  }

  if (chat >= 2 && chat >= hard) {
    if (localAvailable)
      return done('LOCAL', Math.min(0.6 + chat * 0.1, 0.95), `everyday chat signals (${chat}) — local model, no usage meter`);
    if (cloudAvailable) return done('CLOUD', 0.6, 'everyday chat but no local brain downloaded — cloud answers');
    return done('ASK', 0.3, 'everyday chat but no brain is available — say so plainly');
  }

  // 4. Unsure: the foreman's golden rule. Escalate one notch (local first with a low-confidence flag the app can
  // watch), never silently guess. If the local reply is weak, the app re-routes to cloud.
  return done('ASK', 0.4, 'no clear signal — try local, flag low confidence, escalate on a weak reply');
}
