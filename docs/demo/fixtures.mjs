// Demo board for the Control Room. Shapes match what lib/local-api.mjs returns from /api/snapshot.
// Times are relative to "now" so the board always looks live. "Stardust Factory" is a demo-only name.
import {createHash, randomUUID} from 'node:crypto';

const MIN = 60000, HOUR = 3600000, DAY = 86400000;
const sha = text => createHash('sha256').update(text).digest('hex');

export const projects = [
  {name: 'Software Factory', type: 'code', repo: 'stardust/software-factory'},
  {name: 'Spaces', type: 'code', repo: 'stardust/spaces'},
  {name: 'Jeff', type: 'code', repo: 'stardust/jeff'}
];

// Proof files. Real recordings live in docs/demo/media; the server serves them from there.
export const media = {
  before: {file: 'connect-before.png', type: 'image/png'},
  after: {file: 'connect-after.png', type: 'image/png'},
  video: {file: 'connect-after.mp4', type: 'video/mp4'}
};
for (const entry of Object.values(media)) entry.path = 'factory-proof/' + sha(entry.file) + '.' + entry.file.split('.').pop();
export const mediaUrl = entry => '/api/task-media?path=' + encodeURIComponent(entry.path);

export const models = {
  codex: {provider: 'codex', model: 'gpt-6.1-sol', platform: 'Codex'},
  claude: {provider: 'claudeAgent', model: 'claude-sonnet-5-5', platform: 'Claude Code'},
  glm: {provider: 'glm', model: 'glm-5.3', platform: 'GLM'}
};

// The hero task's review, written the way the factory's reviewer writes it.
export const heroSummary = "Each app now has its own Connect button that opens that app's steps for phone or computer. Checked on desktop and iPhone sizes.";
export const heroProof = [
  '## Before',
  '![Connect screen before](' + mediaUrl(media.before) + ')',
  '## After',
  '![Connect screen after](' + mediaUrl(media.after) + ')',
  '[watch Connect screen recording](' + mediaUrl(media.video) + ')'
].join('\n\n');

const hex = number => (sha('task-' + number).slice(0, 8)).toUpperCase();
const uuid = number => {
  const h = sha('uuid-' + number);
  return [h.slice(0, 8), h.slice(8, 12), '4' + h.slice(13, 16), '8' + h.slice(17, 20), h.slice(20, 32)].join('-');
};

/** The browser time zone for recordings. The app groups "today" in the viewer's zone. */
export const DEMO_TIME_ZONE = 'UTC';

/** Midnight of the current calendar day in DEMO_TIME_ZONE. */
function demoMidnight(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en', {timeZone: DEMO_TIME_ZONE, year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'}).formatToParts(now).map(p => [p.type, p.value]));
  return now - ((+parts.hour * 60 + +parts.minute) * 60 + +parts.second) * 1000 - now % 1000;
}

export function makeTask(number, fields) {
  const id = fields.id || uuid(number);
  return {
    id, identifier: 'F-' + number, shortIdentifier: 'F-' + number,
    status: 'Ready for AI', createdAt: undefined, updatedAt: undefined, ...fields
  };
}

export function reviewFor(task, summary, proof, round = 1) {
  return {id: [task.id.slice(0, 8), round, sha(task.id).slice(0, 7), 0].join('/'), summary, proof};
}

/** The starting board. Returns {tasks, routes, nextNumber}. */
export function baseBoard(now = Date.now()) {
  const midnight = demoMidnight(now);
  // "Today" completions must really fall on today's date in DEMO_TIME_ZONE, even right after midnight.
  const today = minutesAgo => new Date(Math.max(now - minutesAgo * MIN, midnight + 2 * MIN)).toISOString();
  const past = (days, hour) => new Date(midnight - days * DAY + hour * HOUR).toISOString();
  const iso = ms => new Date(ms).toISOString();
  const request = (task, body, at) => [{id: task.id, author: 'You', body, createdAt: at}];
  const done = (number, title, project, who, completedAt, tokens, pull) => {
    const repo = project === 'Spaces' ? 'stardust/spaces' : 'stardust/software-factory';
    const task = makeTask(number, {
      title, project, status: 'Done', platform: models[who].platform, tokens,
      createdAt: iso(Date.parse(completedAt) - 3 * HOUR), updatedAt: completedAt, completedAt,
      pr: 'https://github.com/' + repo + '/pull/' + pull
    });
    return task;
  };
  const tasks = [];
  const routes = [];
  const route = (task, who, stage, round, minutes, reason) => routes.push({
    ticket: task.identifier, stage, round, provider: models[who].provider, model: models[who].model,
    reason, at: iso(now - minutes * MIN - 20000), skills: [],
    triage: {mode: 'live', effort: 'medium', tier: 'routine', observedTokens: 90000 + minutes * 9000}
  });

  // Queued
  const retry = makeTask(41, {title: 'Retry transient Vitest worker startup failures', project: 'Software Factory',
    createdAt: iso(now - 26 * MIN), updatedAt: iso(now - 26 * MIN)});
  retry.conversation = request(retry, 'Vitest sometimes fails to start a worker on CI. Retry the startup once before failing the run.', retry.createdAt);
  tasks.push(retry);

  // Building (Codex build, and a Claude Code review pass)
  const triage = makeTask(40, {title: 'Triage tasks before quota-aware dispatch', project: 'Software Factory', status: 'In Progress',
    platform: 'Codex', worker: {provider: 'codex'}, createdAt: iso(now - 52 * MIN), updatedAt: iso(now - 14 * MIN)});
  triage.conversation = request(triage, 'Estimate each task before dispatch so the router can pick a worker with enough quota.', triage.createdAt);
  tasks.push(triage);
  route(triage, 'codex', 'build', 1, 14, 'Build · standard model');

  const about = makeTask(39, {title: 'Hide the About page until it has content', project: 'Spaces', status: 'In Progress',
    platform: 'Claude Code', worker: {provider: 'claudeAgent'}, createdAt: iso(now - 71 * MIN), updatedAt: iso(now - 7 * MIN)});
  about.conversation = request(about, 'The About page is empty. Hide it from the menu until it has real content.', about.createdAt);
  tasks.push(about);
  route(about, 'claude', 'review', 1, 7, 'Second reviewer');

  // Merging
  const queue = makeTask(37, {title: 'Isolate malformed queue deliveries', project: 'Software Factory', status: 'In Review',
    platform: 'Codex', worker: {provider: 'codex'}, mergeWait: 'merging', tokens: 342000,
    pr: 'https://github.com/stardust/software-factory/pull/21', createdAt: iso(now - 4 * HOUR), updatedAt: iso(now - 3 * MIN)});
  queue.conversation = request(queue, 'A malformed queue message should be set aside without blocking the messages behind it.', queue.createdAt);
  queue.review = reviewFor(queue, 'A bad message is now set aside and the rest of the queue keeps moving.', 'All queue tests passed.');
  tasks.push(queue);
  route(queue, 'codex', 'build', 1, 95, 'Build · standard model');

  // Done: two today, then one each on earlier days, so the week reads as rising.
  tasks.push(
    done(38, 'Ask what your AI should call you at signup', 'Spaces', 'claude', today(70), 186000, 47),
    done(36, 'Disclose semantic search in the privacy policy', 'Spaces', 'codex', today(35), 121000, 46),
    done(35, 'Open task cards in a popup with a zoomable proof gallery', 'Software Factory', 'claude', today(95), 410000, 20),
    done(34, 'Use a second reviewer when the change warrants it', 'Software Factory', 'claude', past(1, 14.5), 388000, 19),
    done(33, 'Restore short sequential Factory task IDs', 'Software Factory', 'codex', past(3, 11), 205000, 18)
  );
  return {tasks, routes, nextNumber: 42};
}

export function usageFor(now = Date.now(), spent = {codex: 0, claude: 0, glm: 0}) {
  const reset = minutes => Math.round((now + minutes * MIN) / 1000);
  return {
    codex: {at: new Date(now - 2 * MIN).toISOString(), stale: false, windows: [
      {name: 'five hour', used: 40 + (spent.codex || 0), reset: reset(91)},
      {name: 'seven day', used: 20, reset: reset(61 * 60 + 12)}
    ]},
    claude: {at: new Date(now - 2 * MIN).toISOString(), stale: false, windows: [
      {name: 'five hour', used: 55 + (spent.claude || 0), reset: reset(54)},
      {name: 'seven day', used: 30, reset: reset(62 * 60 + 8)}
    ]},
    // Pay-per-use lane: the gauge is the OpenRouter balance.
    glm: {at: new Date(now - 2 * MIN).toISOString(), stale: false, credit: {left: 21.84 - (spent.glm || 0), total: 25},
      today: 0.74 + (spent.glm || 0)}
  };
}

export const newId = () => randomUUID();

// ---------- Richer history, used only for the static insight screenshots (npm run shots) ----------
const titles = {
  'Software Factory': ['Show quota warnings before dispatch', 'Add a retry budget to the runner', 'Keep proof videos under the size limit',
    'Explain why a task was routed to a stronger model', 'Let Needs you filter by project', 'Cache task details between refreshes',
    'Flag stale runner heartbeats', 'Group usage by model in insights', 'Link PRs from the done list', 'Pause a task when quota runs low',
    'Sort the queue by estimated effort', 'Show the review round on every card', 'Stop duplicate commands after redelivery',
    'Keep the crane in sync after a reload', 'Write task IDs into PR titles', 'Trim long task titles on the board'],
  Spaces: ['Add topic search to the home page', 'Let skills be reordered', 'Show activity for the last 30 days', 'Confirm before deleting a topic',
    'Import notes from markdown files', 'Collapse the sidebar on phones', 'Add a copy button to saved skills', 'Warn when a connection expires',
    'Show which app wrote each note', 'Explain permissions on the connect screen', 'Keep drafts when sign-in expires',
    'Group agents by connection status', 'Speed up the first load of Topics', 'Add an export option to Settings',
    'Fix focus order in the signup form', 'Show a welcome note after signup'],
  Jeff: ['Let Jeff remind me about birthdays', 'Summarize my inbox each morning', 'Add a quiet hours setting', 'Let Jeff draft replies in my voice',
    'Ask before sending any email', 'Show what Jeff remembered today', 'Connect Jeff to my calendar', 'Add a weekly plan Jeff can edit',
    'Handle two time zones when scheduling', 'Let Jeff say when it is unsure', 'Add a daily recap on my phone', 'Keep Jeff notes in Spaces',
    'Make voice input work on iPhone', 'Suggest a gift when a birthday is close', 'Stop repeating old reminders', 'Learn my packing list habits']
};
// Shipped per day, oldest to newest (28 days): a steady climb as the factory gets used more.
const perDay = [0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 1, 2, 3, 2, 4, 4, 3];

/** Extra completed tasks over four weeks, plus a week of model usage, routes and costs. */
export function richHistory(now = Date.now(), firstNumber = 4) {
  const midnight = demoMidnight(now);
  const tasks = [];
  const cursor = {'Software Factory': 0, Spaces: 0, Jeff: 0};
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  perDay.forEach((count, index) => {
    const daysAgo = perDay.length - 1 - index;
    for (let i = 0; i < count; i++) {
      // Jeff is the newest product, so it only starts shipping in the last two weeks.
      const pool = daysAgo > 13 ? ['Software Factory', 'Spaces'] : ['Software Factory', 'Spaces', 'Jeff', 'Spaces', 'Software Factory'];
      const project = pool[(index + i) % pool.length];
      const title = titles[project][cursor[project]++ % titles[project].length];
      const roll = rand();
      const who = roll < 0.36 ? 'codex' : roll < 0.7 ? 'claude' : 'glm';
      const hour = daysAgo === 0 ? 1 + i * 0.8 : 8 + (i * 9.5) / Math.max(1, count);
      const completedAt = new Date(Math.min(midnight - daysAgo * DAY + hour * HOUR, now - 5 * MIN)).toISOString();
      const number = firstNumber + tasks.length;
      const repo = projects.find(p => p.name === project).repo;
      tasks.push(makeTask(number, {
        title, project, status: 'Done', platform: models[who].platform, tokens: Math.round((90 + rand() * 520) * 1000),
        createdAt: new Date(Date.parse(completedAt) - 2 * HOUR).toISOString(), updatedAt: completedAt, completedAt,
        pr: 'https://github.com/' + repo + '/pull/' + (number - 60)
      }));
    }
  });
  // Seven days of model usage, rising with the workload; stronger models appear after reviews flag risky changes.
  const usage = [];
  for (let back = 6; back >= 0; back--) {
    const date = new Date(midnight - back * DAY + 12 * HOUR).toISOString().slice(0, 10);
    const grow = 1 + (6 - back) * 0.16;
    for (const [provider, model, base] of [['codex', 'gpt-6.1-sol', 2.1], ['claude', 'claude-sonnet-5-5', 1.3],
      ['claude', 'claude-opus-5-5', 0.35], ['glm', 'glm-5.3', 1.5], ['glm', 'glm-5.3-flash', 0.5]]) {
      usage.push({date, at: new Date(midnight - back * DAY + 12 * HOUR).toISOString(), provider, model, type: 'build',
        tokens: Math.round(base * grow * (0.85 + rand() * 0.3) * 1e6)});
    }
  }
  const reasons = ['Routine build · GLM', 'Escalated after review: sensitive change', 'Second reviewer',
    'Escalated after review: touches billing', 'Build · standard model'];
  const routes = tasks.slice(-5).reverse().map((task, i) => {
    const strong = /Escalated/.test(reasons[i]);
    const glm = i === 0;
    const claude = !glm && i % 3 !== 0;
    return {ticket: task.identifier, stage: strong || i % 3 !== 2 ? 'build' : 'review', round: strong ? 2 : 1,
      provider: glm ? 'glm' : claude ? 'claudeAgent' : 'codex',
      model: strong ? 'claude-opus-5-5' : glm ? 'glm-5.3' : claude ? 'claude-sonnet-5-5' : 'gpt-6.1-sol',
      reason: reasons[i], at: new Date(now - (i * 47 + 12) * MIN).toISOString(),
      triage: {mode: 'live', effort: strong ? 'high' : 'medium', tier: strong ? 'sensitive' : 'routine',
        observedTokens: Math.round((120 + rand() * 380) * 1000)}};
  });
  return {tasks, usage, routes};
}
