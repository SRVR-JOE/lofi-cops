// How to run: `node test/mock-streams.js` (serves the page + mock streams on localhost and prints the URLs; Node built-ins only).
//
// Local stand-in for internet radio hosts, used by test/playback.test.js.
// Three origins (different ports = different origins for the browser):
//   page    http://127.0.0.1:<p0>  static files of this repo
//   streams http://127.0.0.1:<p1>  endless WAV streams, see ROUTES below
//   alt     http://localhost:<p2>  second stream host (redirect target)
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const RATE = 22050; // Hz, 16-bit mono PCM
const BURST_MS = 4000; // like Icecast burst-on-connect: lets the browser start quickly
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

// "Endless" WAV: sizes set to 0xFFFFFFFF, PCM follows for as long as the
// connection stays open. Chromium plays this progressively.
function wavHeader() {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(0xffffffff, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(0xffffffff, 40);
  return h;
}

function tone(state, ms, hz) {
  const n = Math.round((RATE * ms) / 1000);
  const buf = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * state.n++) / RATE) * 9000), i * 2);
  }
  return buf;
}

// Sends a burst, then real-time audio. opts.dropAfterMs: destroy the
// socket after that long. opts.stallAfterMs: stop sending but keep it open.
function streamAudio(req, res, headers, opts) {
  res.writeHead(200, Object.assign({ 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' }, headers));
  const state = { n: 0 };
  const started = Date.now();
  res.write(wavHeader());
  res.write(tone(state, BURST_MS, opts.hz || 440));
  const timer = setInterval(() => {
    const age = Date.now() - started;
    if (opts.dropAfterMs && age >= opts.dropAfterMs) { clearInterval(timer); res.destroy(); return; }
    if (opts.stallAfterMs && age >= opts.stallAfterMs) return;
    res.write(tone(state, 100, opts.hz || 440));
  }, 100);
  res.on('close', () => clearInterval(timer));
}

function start() {
  const stats = {}; // "<origin> <path>" -> { hits, corsHits, open }
  const servers = [];
  const origins = {};
  const CORS = { 'Access-Control-Allow-Origin': '*' };

  const count = (name, req, res) => {
    const key = name + ' ' + req.url.split('?')[0];
    const s = stats[key] || (stats[key] = { hits: 0, corsHits: 0, open: 0 });
    s.hits++; s.open++;
    if (req.headers.origin) s.corsHits++; // browser fetched in CORS mode
    res.on('close', () => { s.open--; });
  };

  const ROUTES = {
    // (1) CORS-enabled stream
    '/cors': (req, res) => streamAudio(req, res, CORS, { hz: 440 }),
    '/cors2': (req, res) => streamAudio(req, res, CORS, { hz: 660 }),
    // (2) no CORS header at all
    '/nocors': (req, res) => streamAudio(req, res, {}, { hz: 330 }),
    '/nocors2': (req, res) => streamAudio(req, res, {}, { hz: 550 }),
    // (3) 302 to another origin whose final response has no CORS header
    '/redirect': (req, res) => { res.writeHead(302, Object.assign({ Location: origins.alt + '/nocors' }, CORS)); res.end(); },
    // (4) HTTP 404
    '/missing': (req, res) => { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found'); },
    // (5) plays ~3 s then the server closes the connection
    '/drop': (req, res) => streamAudio(req, res, {}, { dropAfterMs: 3000 }),
    // extra: plays ~2 s then goes quiet with the connection left open
    '/stall': (req, res) => streamAudio(req, res, {}, { stallAfterMs: 2000 }),
  };

  const streamHandler = (name) => (req, res) => {
    const route = ROUTES[req.url.split('?')[0]];
    count(name, req, res);
    if (route) route(req, res); else ROUTES['/missing'](req, res);
  };

  const pageHandler = (req, res) => {
    let rel = decodeURIComponent(req.url.split('?')[0]);
    if (rel === '/') rel = '/index.html';
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT + path.sep) || !MIME[path.extname(file)] || !fs.existsSync(file)) {
      res.writeHead(404); res.end(); return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)], 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  };

  const listen = (handler, host) => new Promise((resolve, reject) => {
    const srv = http.createServer(handler);
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      servers.push(srv);
      resolve('http://' + host + ':' + srv.address().port);
    });
  });

  return Promise.all([
    listen(pageHandler, '127.0.0.1'),
    listen(streamHandler('streams'), '127.0.0.1'),
    listen(streamHandler('alt'), 'localhost'),
  ]).then(([page, streams, alt]) => {
    Object.assign(origins, { page, streams, alt });
    return {
      origins,
      stats,
      openConnections: () => Object.values(stats).reduce((n, s) => n + s.open, 0),
      close: () => Promise.all(servers.map((s) => new Promise((r) => { s.closeAllConnections(); s.close(r); }))),
    };
  });
}

module.exports = { start };

if (require.main === module) {
  start().then((mock) => {
    console.log('page:    ' + mock.origins.page + '/');
    console.log('streams: ' + mock.origins.streams + '/{cors,nocors,redirect,missing,drop,stall}');
    console.log('alt:     ' + mock.origins.alt + '/nocors');
    console.log('Paste a stream URL into the "custom URL" option of either panel. Ctrl+C to quit.');
  });
}
