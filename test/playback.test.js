// How to run: `node test/playback.test.js` (needs Playwright with Chromium already installed; starts test/mock-streams.js itself, no network needed).
//
// Drives the real page in headless Chromium against local mock streams and
// checks what a user would see and hear: audio elements really advancing,
// status texts, reconnects, switching, teardown and volumes.
'use strict';

const { chromium } = require('playwright');
const { start } = require('./mock-streams.js');

// Shorter timings so the suite stays quick; same code paths as production.
const TUNING = {
  connectTimeoutMs: 8000, stallMs: 6000, deadMs: 2000, bufferingMs: 1000,
  backoffBaseMs: 500, backoffMaxMs: 4000, stableMs: 30000,
  upgradeDelayMs: 500, upgradeTimeoutMs: 5000, upgradeConfirmMs: 300, fadeMs: 150,
};

let mock, browser;
const results = [];

function assert(cond, msg) { if (!cond) throw new Error(msg); }
function eq(actual, expected, what) {
  assert(actual === expected, what + ': expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(fn, what, timeout = 15000) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeout) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e.message; }
    await sleep(100);
  }
  throw new Error('timed out waiting for: ' + what + ' (last: ' + JSON.stringify(last) + ')');
}

function testFeeds() {
  const s = mock.origins.streams;
  const mk = (id, p, extra) => Object.assign({ id, name: id, group: 'Mock', url: s + p }, extra);
  const list = (kind) => [
    mk('cors', '/cors'), mk('cors2', '/cors2'), mk('nocors', '/nocors'), mk('nocors2', '/nocors2'),
    mk('redirect', '/redirect'), mk('missing', '/missing'), mk('drop', '/drop'), mk('stall', '/stall'),
    mk('flagged', '/cors', { cors: false }),
  ].map((f) => Object.assign(kind === 'scanner' ? { freq: '123.4', loc: 'Mock ' + f.id } : { title: 'Mock ' + f.id }, f));
  return { scanner: list('scanner'), music: list('music') };
}

// Fresh browser context (clean localStorage) per test.
async function openPage(opts = {}) {
  const context = opts.context || await browser.newContext();
  const page = await context.newPage();
  page.on('pageerror', (e) => { page.__errors.push(String(e)); });
  page.__errors = [];
  await page.addInitScript((t) => { window.LOFI_COPS_TUNING = t; }, TUNING);
  if (opts.init) await page.addInitScript(opts.init);
  // No internet in the sandbox (web fonts etc.): fail those fast.
  await page.route((u) => !/^http:\/\/(127\.0\.0\.1|localhost):/.test(u.href), (r) => r.abort());
  if (!opts.realFeeds) {
    await page.route('**/feeds.js', (r) => r.fulfill({
      contentType: 'text/javascript',
      body: 'window.LOFI_COPS_FEEDS = ' + JSON.stringify(testFeeds()) + ';',
    }));
  }
  await page.goto(mock.origins.page + '/', { waitUntil: 'domcontentloaded' });
  return page;
}

// ---- page helpers ----
const pick = (page, ch, id) => page.selectOption('#' + ch + '-select', id);
const clickPlay = (page) => page.click('#play-btn');
const statusLine = (page) => page.textContent('#status-text');
const panelText = (page, ch) => page.textContent('#' + ch + '-status .channel-status-text');
const panelState = (page, ch) => page.getAttribute('#' + ch + '-status', 'data-state');
const playLabel = (page) => page.textContent('#play-btn .play-label');
const snap = (page) => page.evaluate(() => window.lofiCops.snapshot());

// State of the real <audio> elements a channel is heard through. (A second,
// silent element with data-role="probe" exists briefly while the page tests
// whether the stream allows CORS; teardown tests count every <audio>.)
const audios = (page, ch) => page.evaluate((c) =>
  Array.from(document.querySelectorAll('audio[data-channel="' + c + '"][data-role="audible"]')).map((a) => ({
    t: a.currentTime, paused: a.paused, volume: a.volume, muted: a.muted, mode: a.dataset.mode,
    crossOrigin: a.getAttribute('crossorigin'), src: a.currentSrc || a.src,
    tag: a.__tag || (a.__tag = Math.random().toString(36).slice(2)),
  })), ch);

// The channel has exactly one audio element, unpaused, whose clock moves.
async function assertAdvancing(page, ch, what, swapped) {
  const a = await until(async () => {
    const l = await audios(page, ch);
    return l.length === 1 && !l[0].paused && l[0].t > 0 ? l[0] : null;
  }, (what || ch) + ' to have one playing audio element');
  await sleep(700);
  const l = await audios(page, ch);
  eq(l.length, 1, ch + ' audio element count');
  // The plain -> Web Audio swap replaced the element between the two
  // samples: measure again on the new one.
  if (l[0].tag !== a.tag && !swapped) return assertAdvancing(page, ch, what, true);
  eq(l[0].paused, false, ch + ' paused');
  assert(l[0].t > a.t + 0.3, ch + ' currentTime not advancing (' + a.t + ' -> ' + l[0].t + ')');
  return l[0];
}

async function waitLive(page, ch) {
  await until(async () => (await panelState(page, ch)) === 'live', ch + ' panel to be live');
}

async function test(name, fn) {
  const t0 = Date.now();
  let page;
  try {
    await fn({ open: async (o) => (page = await openPage(o)) });
    if (page && page.__errors.length) throw new Error('uncaught page error: ' + page.__errors[0]);
    results.push({ name, ok: true });
    console.log('PASS  ' + name + '  (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
  } catch (e) {
    results.push({ name, ok: false });
    console.log('FAIL  ' + name + '\n      ' + String(e.message).split('\n')[0]);
  } finally {
    if (page) await page.context().close().catch(() => {});
  }
}

// ---- tests ----
async function run() {
  mock = await start();
  browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

  await test('feeds.js: menus are built from the data file (62 scanner + 10 music + custom)', async ({ open }) => {
    const page = await open({ realFeeds: true });
    const info = await page.evaluate(() => ({
      sc: document.querySelectorAll('#scanner-select optgroup option').length,
      mu: document.querySelectorAll('#music-select optgroup option').length,
      groups: Array.from(document.querySelectorAll('#scanner-select optgroup')).map((g) => g.label),
      data: window.LOFI_COPS_FEEDS.scanner.length + '+' + window.LOFI_COPS_FEEDS.music.length,
      audio: document.querySelectorAll('audio').length,
    }));
    eq(info.data, '62+10', 'entries in feeds.js');
    eq(info.sc, 63, 'scanner options incl. custom');
    eq(info.mu, 11, 'music options incl. custom');
    eq(info.groups.join('|'), 'Nashville / Williamson County, TN|Verified live · Independent|Verified live · Broadcastify relays|Untested · Big cities|Untested · County and state|Your own', 'scanner groups');
    await pick(page, 'scanner', 'chicago-pd-zone-1');
    eq(await page.textContent('#freq-value'), '460.5', 'freq display');
    eq(await page.textContent('#scanner-location'), 'Chicago, IL — Police Zone 1', 'location display');
    await pick(page, 'music', 'code-radio');
    eq(await page.textContent('#music-title'), 'Code Radio — lofi / jazzy beats', 'music title');
    eq(info.audio, 0, 'audio elements before play');
    eq(await statusLine(page), 'READY — select feeds and hit play', 'initial status');
  });

  await test('non-CORS streams PLAY: no-CORS scanner + cross-origin-redirect music (key regression)', async ({ open }) => {
    const page = await open();
    await pick(page, 'scanner', 'nocors');
    await pick(page, 'music', 'redirect');
    await clickPlay(page);
    await waitLive(page, 'scanner');
    await waitLive(page, 'music');
    // Let the visualizer upgrade attempt happen (and be refused by CORS).
    await until(() => (mock.stats['streams /nocors'] || {}).corsHits >= 1 && (mock.stats['alt /nocors'] || {}).corsHits >= 1,
      'CORS upgrade attempts to reach the server');
    await sleep(800);
    for (const ch of ['scanner', 'music']) {
      const a = await assertAdvancing(page, ch);
      eq(a.mode, 'plain', ch + ' playback mode');
      eq(a.crossOrigin, null, ch + ' crossorigin attribute');
      eq(await panelText(page, ch), 'LIVE', ch + ' panel text');
    }
    eq(await statusLine(page), 'LIVE — scanner + music streaming', 'status line');
    eq(await playLabel(page), 'STOP', 'play button');
    const s = await snap(page);
    eq(s.analysable, false, 'analysable');
    eq(s.visualizerRunning, true, 'visualizer running (synthetic)');
    const lit = await page.evaluate(() => {
      const c = document.getElementById('visualizer');
      const d = c.getContext('2d').getImageData(0, c.height - 40, c.width, 40).data;
      let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
      return n;
    });
    assert(lit > 500, 'synthetic visualizer drew nothing (' + lit + ' px)');
  });

  await test('CORS stream is upgraded to Web Audio + real analyser; non-CORS neighbour stays plain', async ({ open }) => {
    const page = await open();
    await pick(page, 'scanner', 'cors');
    await pick(page, 'music', 'nocors');
    await clickPlay(page);
    await waitLive(page, 'scanner');
    await waitLive(page, 'music');
    // During the plain -> Web Audio swap there must never be a moment
    // without a playing scanner element, and the status must stay LIVE.
    let samples = 0;
    await until(async () => {
      const v = await page.evaluate(() => ({
        playing: Array.from(document.querySelectorAll('audio[data-channel="scanner"]'))
          .filter((a) => a.dataset.role !== 'probe' && !a.paused && a.currentTime > 0).length,
        state: document.getElementById('scanner-status').dataset.state,
        mode: window.lofiCops.snapshot().channels.scanner.mode,
      }));
      samples++;
      if (v.playing < 1 || v.state !== 'live') throw new Error('gap during swap: ' + JSON.stringify(v));
      return v.mode === 'webaudio';
    }, 'scanner to move to Web Audio without a gap');
    assert(samples >= 3, 'swap was not observed (' + samples + ' samples)');
    await sleep(500);
    const a = await assertAdvancing(page, 'scanner');
    eq(a.mode, 'webaudio', 'scanner mode');
    eq(a.crossOrigin, 'anonymous', 'scanner crossorigin');
    const m = await assertAdvancing(page, 'music');
    eq(m.mode, 'plain', 'music mode');
    const s = await until(async () => { const x = await snap(page); return x.analyserPeak > 0 ? x : null; }, 'analyser to see real signal');
    eq(s.analysable, true, 'analysable');
    eq(s.audioContext, 'running', 'AudioContext state');
    eq(await statusLine(page), 'LIVE — scanner + music streaming', 'status line');
    eq(mock.stats['streams /cors'].open, 1, 'open connections to the CORS stream after the swap');
  });

  await test('feed flagged cors:false is never probed and plays plain', async ({ open }) => {
    const page = await open();
    const before = (mock.stats['streams /cors'] || { corsHits: 0 }).corsHits;
    await pick(page, 'music', 'flagged');
    await clickPlay(page);
    await waitLive(page, 'music');
    await sleep(1500);
    const a = await assertAdvancing(page, 'music');
    eq(a.mode, 'plain', 'music mode');
    eq(mock.stats['streams /cors'].corsHits, before, 'CORS-mode requests made');
    eq(await statusLine(page), 'LIVE — music streaming', 'status line');
    eq(await panelText(page, 'scanner'), 'IDLE', 'scanner panel');
  });

  await test('baseline works with Web Audio completely unavailable', async ({ open }) => {
    const page = await open({ init: () => { delete window.AudioContext; delete window.webkitAudioContext; } });
    eq(await page.evaluate(() => typeof window.AudioContext), 'undefined', 'AudioContext removed');
    await pick(page, 'scanner', 'cors');
    await pick(page, 'music', 'nocors');
    await clickPlay(page);
    await waitLive(page, 'scanner');
    await waitLive(page, 'music');
    await sleep(1200);
    eq((await assertAdvancing(page, 'scanner')).mode, 'plain', 'scanner mode');
    eq((await assertAdvancing(page, 'music')).mode, 'plain', 'music mode');
    const s = await snap(page);
    eq(s.audioContext, 'none', 'AudioContext');
    eq(s.visualizerRunning, true, 'visualizer running');
  });

  await test('HTTP 404 scanner shows an error; music keeps playing; RETRY works', async ({ open }) => {
    const page = await open();
    await pick(page, 'scanner', 'missing');
    await pick(page, 'music', 'nocors');
    await clickPlay(page);
    await until(async () => (await panelState(page, 'scanner')) === 'error', 'scanner panel error');
    await waitLive(page, 'music');
    const why = "couldn't load the stream (it may be offline, blocked, or not a format this browser can play)";
    eq(await panelText(page, 'scanner'), 'ERROR — ' + why, 'scanner panel text');
    eq(await statusLine(page), 'LIVE — music only · SCANNER failed: ' + why, 'status line');
    eq(await playLabel(page), 'STOP', 'play button');
    eq((await audios(page, 'scanner')).length, 0, 'scanner audio elements');
    const m1 = await assertAdvancing(page, 'music');
    assert(await page.isVisible('#scanner-status .channel-retry'), 'RETRY button not visible');
    await page.click('#scanner-status .channel-retry');
    await until(async () => (await panelState(page, 'scanner')) === 'error', 'scanner error again after retry');
    const m2 = await assertAdvancing(page, 'music');
    eq(m2.tag, m1.tag, 'music element identity across scanner retry');
    // now point the scanner at a working feed
    await pick(page, 'scanner', 'nocors2');
    await waitLive(page, 'scanner');
    await assertAdvancing(page, 'scanner');
    eq(await statusLine(page), 'LIVE — scanner + music streaming', 'status line after fix');
    assert(!(await page.isVisible('#scanner-status .channel-retry')), 'RETRY button still visible');
  });

  await test('both streams 404: button returns to TUNE IN and both failures are named', async ({ open }) => {
    const page = await open();
    await pick(page, 'scanner', 'missing');
    await pick(page, 'music', 'missing');
    await clickPlay(page);
    await until(async () => (await panelState(page, 'scanner')) === 'error' && (await panelState(page, 'music')) === 'error', 'both panels error');
    const why = "couldn't load the stream (it may be offline, blocked, or not a format this browser can play)";
    eq(await statusLine(page), 'SCANNER failed: ' + why + ' · MUSIC failed: ' + why, 'status line');
    eq(await playLabel(page), 'TUNE IN', 'play button');
    const s = await snap(page);
    eq(s.playing, false, 'playing');
    eq(s.visualizerRunning, false, 'visualizer running');
    eq(await page.evaluate(() => document.querySelectorAll('audio').length), 0, 'audio elements');
  });

  await test('dropped connection: scanner reconnects with backoff; music is not interrupted', async ({ open }) => {
    const page = await open();
    await pick(page, 'scanner', 'drop');
    await pick(page, 'music', 'nocors');
    await clickPlay(page);
    await waitLive(page, 'scanner');
    await waitLive(page, 'music');
    const first = await assertAdvancing(page, 'scanner');
    const m1 = await assertAdvancing(page, 'music');
    const hits0 = mock.stats['streams /drop'].hits;
    await until(async () => (await panelState(page, 'scanner')) === 'reconnecting', 'scanner reconnecting', 20000);
    const txt = await panelText(page, 'scanner');
    if (process.env.VERBOSE) console.log('      reconnect text: ' + txt);
    assert(/^RECONNECTING — (the stream stopped sending audio|no audio received for 6s|the connection dropped|the stream ended) — retry 1 in 1s$/.test(txt) ||
           /^RECONNECTING — attempt 1…$/.test(txt), 'unexpected reconnect text: ' + txt);
    const line = await statusLine(page);
    assert(/^LIVE — music only · SCANNER reconnecting/.test(line), 'unexpected status line: ' + line);
    eq(await playLabel(page), 'STOP', 'play button during reconnect');
    await waitLive(page, 'scanner');
    const second = await assertAdvancing(page, 'scanner', 'scanner after reconnect');
    assert(second.tag !== first.tag, 'scanner should be on a fresh audio element after reconnect');
    assert(mock.stats['streams /drop'].hits > hits0, 'no new request reached the server');
    const m2 = await assertAdvancing(page, 'music');
    eq(m2.tag, m1.tag, 'music element identity across scanner reconnect');
    assert(m2.t > m1.t + 3, 'music clock should have run through the scanner outage');
    eq(await statusLine(page), 'LIVE — scanner + music streaming', 'status line after reconnect');
    // it drops again ~3 s later: the retry counter must grow (backoff), not reset
    await until(async () => /retry 2 in 1s|attempt 2…/.test(await panelText(page, 'scanner')), 'second reconnect to use retry 2', 20000);
  });

  await test('silent stall (connection open, no data): buffering, then reconnect', async ({ open }) => {
    const page = await open();
    await pick(page, 'music', 'stall');
    await clickPlay(page);
    await waitLive(page, 'music');
    const seen = new Set();
    await until(async () => {
      seen.add(await panelState(page, 'music'));
      return seen.has('reconnecting');
    }, 'music reconnecting after stall', 20000);
    assert(seen.has('buffering'), 'never showed buffering before reconnecting (saw: ' + Array.from(seen).join(',') + ')');
    await waitLive(page, 'music');
    await assertAdvancing(page, 'music', 'music after stall reconnect');
    assert(mock.stats['streams /stall'].hits >= 2, 'expected a second connection to the stalled stream');
  });

  await test('switching feeds mid-play: only that channel is replaced', async ({ open }) => {
    const page = await open();
    await pick(page, 'scanner', 'nocors');
    await pick(page, 'music', 'nocors2');
    await clickPlay(page);
    await waitLive(page, 'scanner');
    await waitLive(page, 'music');
    await sleep(1200); // let refused upgrade attempts settle
    const s1 = await assertAdvancing(page, 'scanner');
    const m1 = await assertAdvancing(page, 'music');

    // music -> another feed
    await pick(page, 'music', 'redirect');
    await waitLive(page, 'music');
    const m2 = await assertAdvancing(page, 'music', 'music after switch');
    assert(m2.tag !== m1.tag, 'music should be a new audio element');
    eq(m2.src, mock.origins.streams + '/redirect', 'music src after switch');
    assert(mock.stats['alt /nocors'].open >= 1, 'redirect target should be streaming');
    eq(await page.textContent('#music-title'), 'Mock redirect', 'music title');
    const s2 = await assertAdvancing(page, 'scanner');
    eq(s2.tag, s1.tag, 'scanner element identity across music switch');
    assert(s2.t > s1.t + 1, 'scanner clock should not have been interrupted');
    await until(() => mock.stats['streams /nocors2'].open === 0, 'old music connection to close');

    // scanner -> custom URL typed + Enter
    await pick(page, 'scanner', 'custom');
    eq(await panelText(page, 'scanner'), 'Paste a stream URL above, then press Enter', 'scanner hint with empty custom URL');
    eq((await audios(page, 'scanner')).length, 0, 'scanner audio while waiting for a URL');
    eq(await statusLine(page), 'LIVE — music streaming', 'status line while scanner waits for URL');
    await page.fill('#custom-scanner-url', mock.origins.streams + '/cors2');
    await page.press('#custom-scanner-url', 'Enter');
    await waitLive(page, 'scanner');
    const s3 = await assertAdvancing(page, 'scanner', 'scanner on custom URL');
    assert(/\/cors2$/.test(s3.src), 'scanner src: ' + s3.src);
    eq(await page.textContent('#scanner-location'), 'Custom feed', 'scanner location');
    const m3 = await assertAdvancing(page, 'music');
    eq(m3.tag, m2.tag, 'music element identity across scanner switch');
    eq(await statusLine(page), 'LIVE — scanner + music streaming', 'status line');

    // switching to a dead feed mid-play: error for it, other one keeps going
    await pick(page, 'music', 'missing');
    await until(async () => (await panelState(page, 'music')) === 'error', 'music error after switching to 404');
    await assertAdvancing(page, 'scanner');
    assert(/^LIVE — scanner only · MUSIC failed: /.test(await statusLine(page)), 'status line: ' + await statusLine(page));
  });

  await test('stop tears everything down (elements, connections, visualizer, states)', async ({ open }) => {
    const page = await open();
    await pick(page, 'scanner', 'cors');
    await pick(page, 'music', 'nocors');
    await clickPlay(page);
    await waitLive(page, 'scanner');
    await waitLive(page, 'music');
    await until(async () => (await snap(page)).channels.scanner.mode === 'webaudio', 'scanner on Web Audio');
    await assertAdvancing(page, 'music');
    await clickPlay(page);
    eq(await playLabel(page), 'TUNE IN', 'play button');
    eq(await statusLine(page), 'STOPPED', 'status line');
    eq(await panelText(page, 'scanner'), 'IDLE', 'scanner panel');
    eq(await panelText(page, 'music'), 'IDLE', 'music panel');
    eq(await page.evaluate(() => document.querySelectorAll('audio').length), 0, 'audio elements');
    const s = await snap(page);
    eq(s.playing, false, 'playing');
    eq(s.visualizerRunning, false, 'visualizer running');
    await until(() => mock.openConnections() === 0, 'all stream connections to close');
    await sleep(1500);
    eq(await page.evaluate(() => document.querySelectorAll('audio').length), 0, 'audio elements later (no zombie reconnect/upgrade)');
    eq(mock.openConnections(), 0, 'open stream connections later');
    // and it can start again
    await clickPlay(page);
    await waitLive(page, 'scanner');
    await waitLive(page, 'music');
    await until(async () => (await snap(page)).channels.scanner.mode === 'webaudio', 'scanner back on Web Audio');
    await sleep(500);
    await assertAdvancing(page, 'scanner');
    await assertAdvancing(page, 'music');
  });

  await test('stop while connecting / reconnecting leaves nothing behind', async ({ open }) => {
    const page = await open();
    await pick(page, 'scanner', 'drop');
    await clickPlay(page);
    await clickPlay(page); // immediately, while connecting
    eq(await playLabel(page), 'TUNE IN', 'play button');
    eq(await page.evaluate(() => document.querySelectorAll('audio').length), 0, 'audio elements');
    await clickPlay(page);
    await until(async () => (await panelState(page, 'scanner')) === 'reconnecting', 'scanner reconnecting', 20000);
    await clickPlay(page);
    await sleep(2500);
    eq(await panelText(page, 'scanner'), 'IDLE', 'scanner panel after stop during reconnect');
    eq(await page.evaluate(() => document.querySelectorAll('audio').length), 0, 'audio elements after stop during reconnect');
    eq(await statusLine(page), 'STOPPED', 'status line');
  });

  await test('volumes apply on both paths; M restores previous master; Space toggles', async ({ open }) => {
    const page = await open();
    const setRange = (id, v) => page.evaluate(([i, val]) => {
      const el = document.getElementById(i); el.value = String(val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, [id, v]);
    const near = (a, b, what) => assert(Math.abs(a - b) < 0.011, what + ': expected ~' + b + ', got ' + a);

    await pick(page, 'scanner', 'cors');   // will end up on Web Audio
    await pick(page, 'music', 'nocors');   // stays plain
    await setRange('master-volume', 35);
    await setRange('music-volume', 40);
    await setRange('scanner-volume', 60);
    await page.keyboard.press('Space');    // start via keyboard
    await waitLive(page, 'scanner');
    await waitLive(page, 'music');
    eq(await playLabel(page), 'STOP', 'play button after Space');
    near((await audios(page, 'music'))[0].volume, 0.40 * 0.35, 'plain music element volume at start');
    await until(async () => (await snap(page)).channels.scanner.mode === 'webaudio', 'scanner on Web Audio');
    await until(async () => Math.abs((await snap(page)).channels.scanner.gain - 0.60) < 0.02, 'scanner gain to settle at 0.60');
    eq((await audios(page, 'scanner'))[0].volume, 1, 'Web Audio scanner element volume');

    await setRange('music-volume', 80);
    near((await audios(page, 'music'))[0].volume, 0.80 * 0.35, 'plain music element volume after slider');
    eq(await page.textContent('#music-vol-display'), '80%', 'music volume label');
    await setRange('scanner-volume', 20);
    await until(async () => Math.abs((await snap(page)).channels.scanner.gain - 0.20) < 0.02, 'scanner gain to follow slider');

    await page.keyboard.press('KeyM');
    eq(await page.inputValue('#master-volume'), '0', 'master after M');
    eq((await audios(page, 'music'))[0].volume, 0, 'plain music element volume when muted');
    eq(await page.textContent('#master-vol-display'), '0%', 'master label when muted');
    await assertAdvancing(page, 'music'); // muted, not stopped
    await page.keyboard.press('KeyM');
    eq(await page.inputValue('#master-volume'), '35', 'master restored by M (not a hard-coded 80)');
    near((await audios(page, 'music'))[0].volume, 0.80 * 0.35, 'plain music element volume after unmute');

    await page.keyboard.press('Space');
    eq(await playLabel(page), 'TUNE IN', 'play button after second Space');
    eq(await page.evaluate(() => document.querySelectorAll('audio').length), 0, 'audio elements after Space stop');
  });

  await test('custom URL: empty / invalid input is handled; Enter starts playback', async ({ open }) => {
    const page = await open();
    await clickPlay(page);
    eq(await statusLine(page), 'SELECT at least one feed to start', 'nothing selected');
    eq(await playLabel(page), 'TUNE IN', 'play button, nothing selected');

    await pick(page, 'scanner', 'custom');
    assert(await page.isVisible('#custom-scanner-url'), 'custom URL input should be visible');
    await clickPlay(page);
    eq(await playLabel(page), 'TUNE IN', 'play button, empty custom URL');
    eq(await statusLine(page), 'SCANNER: paste a stream url above, then press enter', 'status, empty custom URL');
    eq(await page.evaluate(() => document.querySelectorAll('audio').length), 0, 'audio elements');

    await page.fill('#custom-scanner-url', 'not a url');
    await clickPlay(page);
    eq(await playLabel(page), 'TUNE IN', 'play button, invalid custom URL');
    eq(await panelText(page, 'scanner'), 'That is not a usable stream URL (it must start with http:// or https://)', 'panel, invalid URL');

    // empty custom scanner + a real music feed: music plays, scanner explains itself
    await page.fill('#custom-scanner-url', '');
    await pick(page, 'music', 'nocors');
    await clickPlay(page);
    await waitLive(page, 'music');
    eq(await playLabel(page), 'STOP', 'play button');
    eq(await statusLine(page), 'LIVE — music streaming', 'status line');
    eq(await panelText(page, 'scanner'), 'Paste a stream URL above, then press Enter', 'scanner panel');
    await clickPlay(page);

    // Enter in the custom field starts playback when stopped
    await page.fill('#custom-scanner-url', mock.origins.streams + '/nocors2');
    await page.press('#custom-scanner-url', 'Enter');
    await waitLive(page, 'scanner');
    await assertAdvancing(page, 'scanner');
    // typing a space in the URL field must not toggle playback
    await page.focus('#custom-scanner-url');
    await page.keyboard.press('Space');
    await page.keyboard.press('KeyM');
    eq(await playLabel(page), 'STOP', 'play button after Space typed into URL field');
    assert((await page.inputValue('#master-volume')) !== '0', 'M typed into URL field must not mute');
  });

  await test('selection, custom URL and volumes persist across reloads', async ({ open }) => {
    const context = await browser.newContext();
    let page = await open({ context });
    await pick(page, 'scanner', 'nocors2');
    await pick(page, 'music', 'custom');
    await page.fill('#custom-music-url', mock.origins.streams + '/cors');
    await page.press('#custom-music-url', 'Tab');
    for (const [id, v] of [['scanner-volume', 15], ['music-volume', 25], ['master-volume', 45]]) {
      await page.evaluate(([i, val]) => {
        const el = document.getElementById(i); el.value = String(val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }, [id, v]);
    }
    await page.close();
    page = await openPage({ context });
    eq(await page.inputValue('#scanner-select'), 'nocors2', 'scanner selection');
    eq(await page.textContent('#scanner-location'), 'Mock nocors2', 'scanner location');
    eq(await page.inputValue('#music-select'), 'custom', 'music selection');
    eq(await page.inputValue('#custom-music-url'), mock.origins.streams + '/cors', 'custom music URL');
    assert(await page.isVisible('#custom-music-url'), 'custom music input should be visible');
    eq(await page.inputValue('#scanner-volume'), '15', 'scanner volume');
    eq(await page.inputValue('#music-volume'), '25', 'music volume');
    eq(await page.inputValue('#master-volume'), '45', 'master volume');
    eq(await page.textContent('#master-vol-display'), '45%', 'master label');
    eq(await page.evaluate(() => document.querySelectorAll('audio').length), 0, 'no autoplay on load');
    await clickPlay(page);
    await waitLive(page, 'scanner');
    await waitLive(page, 'music');
    const a = (await audios(page, 'scanner'))[0];
    assert(Math.abs(a.volume - 0.15 * 0.45) < 0.011, 'restored volume applied: ' + a.volume);
    if (page.__errors.length) throw new Error('uncaught page error: ' + page.__errors[0]);
  });

  await browser.close();
  await mock.close();

  const failed = results.filter((r) => !r.ok).length;
  console.log('\n' + (results.length - failed) + ' passed, ' + failed + ' failed, ' + results.length + ' total');
  process.exit(failed ? 1 : 0);
}

run().catch((e) => { console.error(e); process.exit(2); });
