// Serves the REAL, unmodified public/ UI against a scripted in-memory fake API.
// Demo-only differences: the brand reads "Stardust Software Factory" (rewritten at serve time) and the API is fake.
//
//   node server.mjs [port]            GET /__demo/state | POST /__demo/step | /__demo/goto?scene=NAME | /__demo/reset
import http from 'node:http';
import fs from 'node:fs/promises';
import {existsSync, createReadStream, statSync} from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {baseBoard, usageFor, richHistory, projects, media, mediaUrl, makeTask, reviewFor, heroSummary, heroProof, models, newId} from './fixtures.mjs';

const here = new URL('.', import.meta.url);
const pub = new URL('../../public/', here);
const types = {
  '/': ['index.html', 'text/html; charset=utf-8'], '/app.mjs': ['app.mjs', 'text/javascript'],
  '/board.mjs': ['board.mjs', 'text/javascript'], '/figures.mjs': ['figures.mjs', 'text/javascript'],
  '/proof-viewer.mjs': ['proof-viewer.mjs', 'text/javascript'], '/report.mjs': ['report.mjs', 'text/javascript'],
  '/codex.svg': ['codex.svg', 'image/svg+xml'], '/claude.svg': ['claude.svg', 'image/svg+xml'], '/glm.svg': ['glm.svg', 'image/svg+xml'],
  '/dashboard.css': ['dashboard.css', 'text/css'], '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  ...Object.fromEntries([180, 192, 512].map(size => ['/factory-' + size + '.png', ['factory-' + size + '.png', 'image/png']]))
};
export const SCENES = ['rest', 'queued', 'building', 'review', 'needs', 'merging', 'merge', 'done'];
const BRAND = 'Stardust Software Factory';
const MIN = 60000;

export function createDemo({port = 4173, rich = false} = {}) {
  let board, scene, hero, extra, log = [];
  const iso = ms => new Date(ms).toISOString();

  function reset() {
    board = baseBoard(Date.now());
    extra = rich ? richHistory(Date.now()) : {tasks: [], usage: [], routes: []};
    board.tasks.push(...extra.tasks);
    board.routes.push(...extra.routes);
    scene = 'rest';
    hero = null;
    log = [];
  }
  reset();

  const byId = id => board.tasks.find(task => task.id === id);
  const addRoute = (task, who, stage, reason, minutes) => {
    board.routes.unshift({ticket: task.identifier, stage, round: 1, provider: models[who].provider, model: models[who].model,
      reason, at: iso(Date.now() - minutes * MIN), skills: [],
      triage: {mode: 'live', effort: 'medium', tier: 'routine', observedTokens: 120000}});
  };

  function ensureHero() {
    if (hero) return hero;
    // Used when scenes are driven without the UI's new-task box.
    return create({id: newId(), title: 'One Connect button per app on the connect screen', project: 'Spaces',
      description: 'One Connect button per app on the connect screen'});
  }

  function create({id, title, description, project}) {
    if (hero) return hero;
    hero = makeTask(board.nextNumber++, {id, title, project, description, status: 'Ready for AI',
      createdAt: iso(Date.now()), updatedAt: iso(Date.now())});
    hero.conversation = [{id: hero.id, author: 'You', body: description, createdAt: hero.createdAt}];
    board.tasks.unshift(hero);
    scene = 'queued';
    return hero;
  }

  function goto(name) {
    const target = SCENES.indexOf(name);
    if (target < 0) throw new Error('Unknown scene ' + name);
    if (name === 'rest') return reset();
    const task = ensureHero();
    const now = Date.now();
    // Each scene is the board as it looks at that moment; earlier scenes' data is carried along.
    if (target >= SCENES.indexOf('building')) {
      task.status = 'In Progress';
      task.platform = 'Claude Code';
      task.worker = {provider: 'claudeAgent'};
      task.updatedAt = iso(now);
      if (SCENES.indexOf(scene) < SCENES.indexOf('building')) addRoute(task, 'claude', 'build', 'Build · Claude Sonnet', 4);
    }
    if (target >= SCENES.indexOf('review')) {
      // A different model reviews than the one that built it; the task keeps crediting its builder.
      task.worker = {provider: 'codex'};
      if (SCENES.indexOf(scene) < SCENES.indexOf('review')) addRoute(task, 'codex', 'review', 'Second reviewer · a different model', 1);
    }
    if (target >= SCENES.indexOf('needs')) {
      task.status = 'Awaiting Approval';
      task.tokens = 214000;
      task.updatedAt = iso(now);
      task.pr = 'https://github.com/stardust/spaces/pull/49';
      task.review = task.review || reviewFor(task, heroSummary, heroProof);
    }
    if (target >= SCENES.indexOf('merging')) {
      task.status = 'In Review';
      delete task.mergeWait;
      task.updatedAt = iso(now);
    }
    if (target >= SCENES.indexOf('merge')) task.mergeWait = 'merging';
    if (target >= SCENES.indexOf('done')) {
      task.status = 'Done';
      delete task.mergeWait;
      task.completedAt = task.updatedAt = iso(now);
    }
    scene = name;
  }

  const step = () => {
    const next = SCENES[Math.min(SCENES.length - 1, SCENES.indexOf(scene) + 1)];
    goto(next);
    return scene;
  };

  function snapshot() {
    const now = Date.now();
    return {
      synced: iso(now), usage: extra.usage, prs: [], attention: [], projects, tasks: board.tasks, routes: board.routes,
      limits: usageFor(now, {claude: SCENES.indexOf(scene) >= SCENES.indexOf('review') ? 4 : 0, codex: SCENES.indexOf(scene) >= SCENES.indexOf('needs') ? 3 : 0})
    };
  }

  function command(body) {
    log.push(body);
    if (body.action === 'create') create(body);
    // approve: the UI shows "Approval queued" at once; the next step is the runner picking it up.
    if (body.action === 'approve' && hero && body.taskId === hero.id && SCENES.indexOf(scene) < SCENES.indexOf('merging')) goto('merging');
  }

  async function mediaFile(name) {
    const url = new URL('media/' + name, here);
    return existsSync(url) ? url : null;
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      const json = (data, status = 200) => {
        const body = JSON.stringify(data);
        res.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body)});
        res.end(body);
      };
      if (url.pathname.startsWith('/__demo/')) {
        const action = url.pathname.slice(8);
        if (action === 'step') step();
        else if (action === 'goto') goto(url.searchParams.get('scene'));
        else if (action === 'reset') reset();
        return json({scene, tasks: board.tasks.map(t => [t.shortIdentifier, t.status, t.title]), commands: log.length});
      }
      const route = types[url.pathname];
      if (route && req.method === 'GET') {
        let contents = await fs.readFile(new URL(route[0], pub));
        if (url.pathname === '/') {
          contents = contents.toString().replace(/<title>[^<]*<\/title>/, '<title>' + BRAND + '</title>')
            .replace('<span class="brand-long">Software Factory</span>', '<span class="brand-long">' + BRAND + '</span>')
            .replace('<span class="brand-short">Factory</span>', '<span class="brand-short">Stardust</span>')
            .replace('content="Factory"', 'content="Stardust"')
            .replace('</head>', '<style>.task-permalink{display:none!important}</style></head>');
        }
        res.writeHead(200, {'Content-Type': route[1], 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store'});
        return res.end(contents);
      }
      if (url.pathname === '/api/snapshot' && req.method === 'GET') {
        if (url.searchParams.get('task')) return json({}, 404);
        return json(snapshot());
      }
      if (url.pathname === '/api/tasks' && req.method === 'POST') {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const body = JSON.parse(Buffer.concat(chunks));
        // Approving feels like a short round trip; the recorder relies on this gap.
        if (body.action === 'approve') await new Promise(resolve => setTimeout(resolve, 600));
        command(body);
        return json({id: body.id, queued: true}, 202);
      }
      if (url.pathname === '/api/task-media' && req.method === 'GET') {
        const path = url.searchParams.get('path');
        const entry = Object.values(media).find(item => item.path === path);
        const file = entry && await mediaFile(entry.file);
        if (!file) { res.writeHead(404); return res.end(); }
        const length = statSync(file).size;
        const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
        const start = range && range[1] ? Number(range[1]) : 0;
        const end = range && range[2] ? Math.min(Number(range[2]), length - 1) : length - 1;
        const headers = {'Content-Type': entry.type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store'};
        if (range) {
          Object.assign(headers, {'Content-Range': 'bytes ' + start + '-' + end + '/' + length, 'Content-Length': end - start + 1});
          res.writeHead(206, headers);
        } else {
          headers['Content-Length'] = length;
          res.writeHead(200, headers);
        }
        return createReadStream(file, {start, end}).pipe(res);
      }
      res.writeHead(404);
      res.end();
    } catch (error) {
      console.error('demo server error', error);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  return {server, goto, step, reset, port, board: () => board};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv[2] || 4173);
  createDemo({port}).server.listen(port, '127.0.0.1', () => console.log('Stardust Software Factory demo on http://127.0.0.1:' + port));
}
