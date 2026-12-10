// ============================================
// LOFI COPS — Audio Engine & UI Controller
// ============================================
//
// Playback design (why it looks the way it does):
//
// 1. Every channel (scanner, music) first plays through a plain <audio>
//    element with NO crossOrigin attribute. That works for any stream the
//    browser can play, whether or not the server sends CORS headers.
//    Loudness on this path is element.volume = channelVolume * masterVolume.
//    Nothing on this path touches Web Audio.
//
// 2. Once a channel is audibly live, we *try* a second connection to the
//    same URL with crossOrigin="anonymous", routed into Web Audio at gain 0.
//    If (and only if) that connection really plays, we crossfade to it and
//    drop the plain one; the channel then feeds the spectrum analyser.
//    If it fails (no Access-Control-Allow-Origin, redirect to a non-CORS
//    host, AudioContext unavailable, timeout...) the attempt is discarded
//    silently and the plain element just keeps playing.
//
// 3. While no channel is analysable the visualizer draws a synthetic
//    animation instead of real spectrum data.

(function () {
  'use strict';

  // Timings. Overridable (for the test suite) via window.LOFI_COPS_TUNING.
  const TUNING = Object.assign({
    connectTimeoutMs: 20000, // give up on a connection attempt that never plays
    stallMs: 12000,          // live stream with no progress for this long => reconnect
    deadMs: 4000,            // ...or this long when the browser also reports no incoming data
    bufferingMs: 2000,       // no progress for this long => show "buffering"
    backoffBaseMs: 1000,     // reconnect delays: base, 2x, 4x ... capped at backoffMaxMs
    backoffMaxMs: 30000,
    stableMs: 10000,         // live this long => the backoff counter resets
    upgradeDelayMs: 1500,    // wait this long after "live" before trying the CORS path
    upgradeTimeoutMs: 15000, // give up on a CORS attempt that never plays
    upgradeConfirmMs: 400,   // CORS attempt must keep playing this long before the swap
    fadeMs: 250,             // crossfade length for the swap
  }, window.LOFI_COPS_TUNING || {});

  const STORAGE_KEY = 'lofi-cops:v1';
  const FEEDS = window.LOFI_COPS_FEEDS || { scanner: [], music: [] };
  const ACTIVE_STATES = ['connecting', 'live', 'buffering', 'reconnecting'];

  // ---- DOM Elements ----
  const $ = (id) => document.getElementById(id);
  const playBtn = $('play-btn');
  const playIcon = playBtn.querySelector('.play-icon');
  const playLabel = playBtn.querySelector('.play-label');
  const statusText = $('status-text');
  const statusDot = document.querySelector('.status-dot');
  const freqValue = $('freq-value');
  const scannerLocation = $('scanner-location');
  const musicTitle = $('music-title');
  const masterVolume = $('master-volume');
  const masterVolDisplay = $('master-vol-display');
  const canvas = $('visualizer');
  const ctx = canvas.getContext('2d');

  // Audio elements live in a hidden container so they are easy to inspect.
  const sink = document.createElement('div');
  sink.id = 'audio-sink';
  sink.hidden = true;
  document.body.appendChild(sink);

  // ---- Channels ----
  function makeChannel(key, label, placeholder) {
    const statusEl = $(key + '-status');
    return {
      key,
      label,
      placeholder,
      feeds: Array.isArray(FEEDS[key]) ? FEEDS[key] : [],
      ui: {
        select: $(key + '-select'),
        custom: $('custom-' + key + '-url'),
        volume: $(key + '-volume'),
        volDisplay: $(key + '-vol-display'),
        status: statusEl,
        statusText: statusEl.querySelector('.channel-status-text'),
        retry: statusEl.querySelector('.channel-retry'),
      },
      state: 'idle',   // idle | connecting | live | buffering | error | reconnecting
      detail: '',      // plain-words reason / hint shown next to the state
      url: null,       // URL this channel is currently meant to play
      feed: null,      // feed entry for that URL (null for custom URLs)
      link: null,      // the audible connection
      cand: null,      // CORS upgrade attempt (silent until promoted)
      fading: null,    // old plain connection being faded out after a swap
      everLive: false, // has the current URL ever produced audio?
      attempts: 0,     // consecutive reconnect attempts
      liveSince: 0,
      retryTimer: null,
      upgradeTimer: null,
    };
  }

  const channels = {
    scanner: makeChannel('scanner', 'SCANNER', 'Choose a scanner feed'),
    music: makeChannel('music', 'MUSIC', 'Choose a music stream'),
  };
  const order = [channels.scanner, channels.music];

  // ---- Session state ----
  let sessionOn = false;      // the user wants audio and at least one channel is trying
  let notice = '';            // one-off message for the combined status line
  let audioCtx = null;        // only used by the visualizer enhancement
  let mixBus = null;
  let masterGain = null;
  let analyser = null;
  let watchdogId = null;
  let animationId = null;
  let freqInterval = null;
  let lastMasterVolume = 80;  // what M restores to
  const corsVerdict = new Map(); // url -> true/false, learned this page load

  // ---- Feed menus ----
  function buildSelect(ch) {
    const sel = ch.ui.select;
    sel.textContent = '';

    const ph = document.createElement('option');
    ph.value = '';
    ph.disabled = true;
    ph.selected = true;
    ph.textContent = ch.placeholder;
    sel.appendChild(ph);

    const groups = new Map();
    ch.feeds.forEach((feed) => {
      if (!feed || !feed.id || !feed.url) return;
      const name = feed.group || 'Feeds';
      let og = groups.get(name);
      if (!og) {
        og = document.createElement('optgroup');
        og.label = name;
        groups.set(name, og);
        sel.appendChild(og);
      }
      const opt = document.createElement('option');
      opt.value = feed.id;
      opt.textContent = feed.name || feed.id;
      og.appendChild(opt);
    });

    const customGroup = document.createElement('optgroup');
    customGroup.label = 'Your own';
    const customOpt = document.createElement('option');
    customOpt.value = 'custom';
    customOpt.textContent = 'Enter a custom stream URL';
    customGroup.appendChild(customOpt);
    sel.appendChild(customGroup);
  }

  function findFeed(ch, id) {
    return ch.feeds.find((f) => f && f.id === id) || null;
  }

  // What does the UI currently ask this channel to play?
  function resolveSource(ch) {
    const val = ch.ui.select.value;
    if (!val) return { url: null, hint: '' };
    if (val !== 'custom') {
      const feed = findFeed(ch, val);
      return feed ? { url: feed.url, feed } : { url: null, hint: '' };
    }
    const raw = ch.ui.custom.value.trim();
    if (!raw) {
      return { url: null, needsUrl: true, hint: 'Paste a stream URL above, then press Enter' };
    }
    try {
      const u = new URL(raw);
      if (u.protocol === 'http:' || u.protocol === 'https:') return { url: u.href, feed: null };
    } catch (e) { /* fall through */ }
    return {
      url: null,
      needsUrl: true,
      hint: 'That is not a usable stream URL (it must start with http:// or https://)',
    };
  }

  // Needle on the 450-486 MHz scale under the frequency readout.
  function setDial(freq) {
    const needle = $('dial-needle');
    if (!needle) return;
    const f = parseFloat(freq);
    needle.classList.toggle('on', isFinite(f));
    if (isFinite(f)) needle.style.left = Math.max(0, Math.min(100, ((f - 450) / 36) * 100)).toFixed(1) + '%';
  }

  // Lets the stylesheet draw the filled part of each slider track.
  function paintRange(input) {
    input.style.setProperty('--fill', input.value + '%');
  }

  function updateFeedDisplay(ch) {
    const val = ch.ui.select.value;
    const feed = val && val !== 'custom' ? findFeed(ch, val) : null;
    ch.ui.custom.classList.toggle('hidden', val !== 'custom');

    if (ch.key === 'scanner') {
      if (val === 'custom') {
        freqValue.textContent = '---.-';
        setDial(null);
        scannerLocation.textContent = 'Custom feed';
      } else if (feed) {
        if (feed.freq) freqValue.textContent = feed.freq;
        setDial(feed.freq);
        if (feed.loc) scannerLocation.textContent = feed.loc;
      }
    } else if (val === 'custom') {
      musicTitle.textContent = 'Custom stream';
    } else if (feed && feed.title) {
      musicTitle.textContent = feed.title;
    }
  }

  // ---- Persistence ----
  function saveSettings() {
    try {
      const data = { master: Number(masterVolume.value) };
      order.forEach((ch) => {
        data[ch.key] = {
          sel: ch.ui.select.value,
          custom: ch.ui.custom.value.trim(),
          vol: Number(ch.ui.volume.value),
        };
      });
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) { /* storage unavailable (private mode, file://, quota) */ }
  }

  function validVolume(v) {
    return typeof v === 'number' && isFinite(v) && v >= 0 && v <= 100;
  }

  function loadSettings() {
    let data = null;
    try {
      data = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    } catch (e) { /* ignore */ }
    if (!data || typeof data !== 'object') return;

    if (validVolume(data.master)) masterVolume.value = String(data.master);
    order.forEach((ch) => {
      const s = data[ch.key];
      if (!s || typeof s !== 'object') return;
      if (validVolume(s.vol)) ch.ui.volume.value = String(s.vol);
      if (typeof s.custom === 'string') ch.ui.custom.value = s.custom;
      if (s.sel === 'custom' || (typeof s.sel === 'string' && findFeed(ch, s.sel))) {
        ch.ui.select.value = s.sel;
      }
    });
  }

  // ---- Volume ----
  function channelVol(ch) { return Number(ch.ui.volume.value) / 100; }
  function masterVol() { return Number(masterVolume.value) / 100; }

  function applyVolumes() {
    const master = masterVol();
    if (master > 0) lastMasterVolume = Number(masterVolume.value);

    order.forEach((ch) => {
      const v = channelVol(ch);
      const link = ch.link;
      if (link) {
        if (link.cors && link.gain) {
          // Web Audio path: element at unity, loudness via gain nodes.
          link.el.volume = 1;
          link.gain.gain.setTargetAtTime(v, audioCtx.currentTime, 0.03);
        } else {
          link.el.volume = Math.max(0, Math.min(1, v * master));
        }
      }
      ch.ui.volDisplay.textContent = ch.ui.volume.value + '%';
      paintRange(ch.ui.volume);
    });

    if (masterGain) masterGain.gain.setTargetAtTime(master, audioCtx.currentTime, 0.03);
    masterVolDisplay.textContent = masterVolume.value + '%';
    paintRange(masterVolume);
  }

  // ---- Web Audio (enhancement only) ----
  function ensureAudioContext() {
    try {
      if (!audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        audioCtx = new AC();
        mixBus = audioCtx.createGain();
        masterGain = audioCtx.createGain();
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        // channel gain -> mixBus -> masterGain -> speakers
        //                       \-> analyser (tap, so MASTER does not flatten the bars)
        mixBus.connect(masterGain);
        mixBus.connect(analyser);
        masterGain.connect(audioCtx.destination);
        masterGain.gain.value = masterVol();
        audioCtx.addEventListener('statechange', onAudioContextState);
      }
      if (audioCtx.state !== 'running') {
        const p = audioCtx.resume();
        if (p && p.catch) p.catch(() => {});
      }
    } catch (e) {
      console.warn('Web Audio unavailable; visualizer will be synthetic.', e);
      audioCtx = null;
    }
  }

  function canEnhance() {
    return !!audioCtx && audioCtx.state === 'running';
  }

  // If the context stops running (tab backgrounded on mobile, audio device
  // lost...) Web-Audio-routed channels would go silent. Put them back on the
  // plain path.
  function onAudioContextState() {
    if (!sessionOn || !audioCtx) return;
    if (audioCtx.state === 'running') {
      // (Re)gained a running context: plain live channels may try to upgrade.
      order.forEach((ch) => { if (ch.state === 'live' && ch.link && !ch.link.cors) scheduleUpgrade(ch); });
      return;
    }
    setTimeout(() => {
      if (!sessionOn || canEnhance()) return;
      order.forEach((ch) => {
        if (ch.cand) { closeLink(ch.cand); ch.cand = null; }
        if (ch.link && ch.link.cors) connect(ch);
      });
    }, 1000);
  }

  // ---- Connections ("links") ----
  // A link is one <audio> element plus its listeners/timers. Every handler is
  // bound to its own link and ignored once the link is closed, so events
  // from an old element can never touch newer state.
  function openLink(ch, cors) {
    const el = document.createElement('audio');
    el.preload = 'auto';
    if (cors) el.crossOrigin = 'anonymous';
    el.dataset.channel = ch.key;
    el.dataset.mode = cors ? 'webaudio' : 'plain';
    el.dataset.role = cors ? 'probe' : 'audible'; // probe = silent upgrade attempt

    const link = {
      ch, el, cors,
      dead: false,
      live: false,
      source: null,
      gain: null,
      timers: [],
      unlisten: [],
      lastPos: 0,
      lastAdvance: performance.now(),
      netStalled: false,
      promotedAt: 0,
    };

    if (cors) {
      try {
        link.source = audioCtx.createMediaElementSource(el);
        link.gain = audioCtx.createGain();
        link.gain.gain.value = 0; // silent until promoted
        link.source.connect(link.gain);
        link.gain.connect(mixBus);
      } catch (e) {
        console.warn('Could not route stream into Web Audio:', e);
        return null;
      }
    } else {
      el.volume = Math.max(0, Math.min(1, channelVol(ch) * masterVol()));
    }

    const on = (type, fn) => {
      const handler = () => { if (!link.dead) fn(); };
      el.addEventListener(type, handler);
      link.unlisten.push(() => el.removeEventListener(type, handler));
    };
    on('playing', () => onLinkPlaying(link));
    on('waiting', () => onLinkWaiting(link));
    on('error', () => onLinkFail(link, describeMediaError(el.error, ch.url)));
    on('ended', () => onLinkFail(link, 'the stream ended'));
    on('stalled', () => { link.netStalled = true; });
    on('progress', () => { link.netStalled = false; });

    link.timers.push(setTimeout(() => {
      if (!link.live) onLinkFail(link, 'no response from the stream (timed out)');
    }, cors ? TUNING.upgradeTimeoutMs : TUNING.connectTimeoutMs));

    sink.appendChild(el);
    el.src = ch.url;

    let p;
    try { p = el.play(); } catch (e) { p = Promise.reject(e); }
    if (p && p.catch) {
      p.catch((err) => {
        if (link.dead || link.live) return;
        const name = err && err.name;
        if (name === 'AbortError') return; // superseded by a newer load
        if (name === 'NotAllowedError') {
          onLinkFail(link, 'the browser blocked playback until you interact with the page — press TUNE IN again');
          return;
        }
        // Load failures also raise an "error" event with more detail; give
        // it a moment to arrive before using the generic wording.
        link.timers.push(setTimeout(() => {
          onLinkFail(link, describeMediaError(el.error, ch.url));
        }, 50));
      });
    }
    return link;
  }

  function closeLink(link) {
    if (!link || link.dead) return;
    link.dead = true;
    link.timers.forEach(clearTimeout);
    link.unlisten.forEach((off) => off());
    const el = link.el;
    try { el.pause(); } catch (e) { /* ignore */ }
    // removeAttribute + load() aborts the network fetch without the spurious
    // "error" event that src = '' produces.
    el.removeAttribute('src');
    try { el.load(); } catch (e) { /* ignore */ }
    el.remove();
    try { if (link.source) link.source.disconnect(); } catch (e) { /* ignore */ }
    try { if (link.gain) link.gain.disconnect(); } catch (e) { /* ignore */ }
  }

  function describeMediaError(err, url) {
    let msg;
    switch (err && err.code) {
      case 2: msg = 'the connection dropped'; break;
      case 3: msg = 'the audio data could not be decoded'; break;
      case 4: msg = "couldn't load the stream (it may be offline, blocked, or not a format this browser can play)"; break;
      default: msg = 'playback failed';
    }
    if (location.protocol === 'https:' && /^http:/i.test(url || '')) {
      msg += ' — note: browsers block http:// streams on https:// pages';
    }
    return msg;
  }

  function teardownChannel(ch) {
    clearTimeout(ch.retryTimer);
    clearTimeout(ch.upgradeTimer);
    ch.retryTimer = null;
    ch.upgradeTimer = null;
    closeLink(ch.link);
    closeLink(ch.cand);
    closeLink(ch.fading);
    ch.link = null;
    ch.cand = null;
    ch.fading = null;
  }

  // ---- Channel lifecycle ----
  function startChannel(ch, src) {
    teardownChannel(ch);
    ch.url = src.url;
    ch.feed = src.feed || null;
    ch.everLive = false;
    ch.attempts = 0;
    ch.liveSince = 0;
    connect(ch);
  }

  function stopChannel(ch, hint) {
    teardownChannel(ch);
    ch.url = null;
    ch.feed = null;
    setState(ch, 'idle', hint || '');
  }

  // (Re)open the baseline plain connection for ch.url.
  function connect(ch) {
    teardownChannel(ch);
    if (ch.everLive) {
      setState(ch, 'reconnecting', ch.attempts > 0 ? 'attempt ' + ch.attempts + '…' : '');
    } else {
      setState(ch, 'connecting', '');
    }
    ch.link = openLink(ch, false);
  }

  function onLinkPlaying(link) {
    const ch = link.ch;
    link.live = true;
    link.lastPos = link.el.currentTime;
    link.lastAdvance = performance.now();

    if (link === ch.link) {
      if (!ch.liveSince) ch.liveSince = performance.now();
      ch.everLive = true;
      setState(ch, 'live', '');
      scheduleUpgrade(ch);
    } else if (link === ch.cand) {
      // Only swap once the CORS connection has demonstrably kept playing.
      link.timers.push(setTimeout(() => {
        if (ch.cand !== link) return;
        if (!link.el.paused && link.el.currentTime > 0 && canEnhance() &&
            ch.link && ch.link.live) {
          promote(ch);
        } else {
          onLinkFail(link, 'upgrade did not start cleanly');
        }
      }, TUNING.upgradeConfirmMs));
    }
  }

  function onLinkWaiting(link) {
    const ch = link.ch;
    if (link === ch.link && ch.state === 'live') setState(ch, 'buffering', '');
  }

  function onLinkFail(link, reason) {
    const ch = link.ch;
    if (link.dead) return;

    if (link === ch.cand) {
      // Enhancement attempt failed: remember, discard, audio is unaffected.
      corsVerdict.set(ch.url, false);
      closeLink(link);
      ch.cand = null;
      return;
    }
    if (link !== ch.link) return;

    // A Web Audio link that dies soon after the swap is not trusted again.
    if (link.cors && performance.now() - link.promotedAt < TUNING.stableMs) {
      corsVerdict.set(ch.url, false);
    }

    teardownChannel(ch);
    if (ch.everLive) {
      scheduleReconnect(ch, reason);
    } else {
      // Never produced audio: report it and leave it; the user can pick
      // another feed or press RETRY.
      setState(ch, 'error', reason);
      checkSession();
    }
  }

  function scheduleReconnect(ch, reason) {
    const now = performance.now();
    if (ch.liveSince && now - ch.liveSince >= TUNING.stableMs) ch.attempts = 0;
    ch.liveSince = 0;
    ch.attempts += 1;
    const delay = Math.min(TUNING.backoffMaxMs, TUNING.backoffBaseMs * Math.pow(2, ch.attempts - 1));
    const secs = Math.max(1, Math.round(delay / 1000));
    setState(ch, 'reconnecting', reason + ' — retry ' + ch.attempts + ' in ' + secs + 's');
    ch.retryTimer = setTimeout(() => connect(ch), delay);
  }

  // ---- Visualizer enhancement: swap a live plain link for a CORS one ----
  function scheduleUpgrade(ch) {
    clearTimeout(ch.upgradeTimer);
    if (ch.feed && ch.feed.cors === false) return;
    if (corsVerdict.get(ch.url) === false) return;
    ch.upgradeTimer = setTimeout(() => {
      if (!sessionOn || !canEnhance()) return;
      if (ch.cand || !ch.link || ch.link.cors || ch.state !== 'live') return;
      ch.cand = openLink(ch, true);
      if (!ch.cand) corsVerdict.set(ch.url, false);
    }, TUNING.upgradeDelayMs);
  }

  function promote(ch) {
    const old = ch.link;
    const next = ch.cand;
    ch.cand = null;
    ch.link = next;
    ch.fading = old;
    next.el.dataset.role = 'audible';
    old.el.dataset.role = 'fading';
    next.promotedAt = performance.now();
    corsVerdict.set(ch.url, true);

    const fade = TUNING.fadeMs;
    next.el.volume = 1;
    next.gain.gain.setTargetAtTime(channelVol(ch), audioCtx.currentTime, fade / 3000);
    const startVol = old.el.volume;
    setTimeout(() => { if (!old.dead) old.el.volume = startVol * 0.4; }, fade / 2);
    setTimeout(() => {
      closeLink(old);
      if (ch.fading === old) ch.fading = null;
    }, fade);
    setState(ch, 'live', '');
  }

  // Detects streams that silently stop delivering audio.
  function watchdog() {
    const now = performance.now();
    order.forEach((ch) => {
      const link = ch.link;
      if (!link || !link.live) return;
      const pos = link.el.currentTime;
      if (pos !== link.lastPos) {
        link.lastPos = pos;
        link.lastAdvance = now;
        if (ch.state === 'buffering') setState(ch, 'live', '');
        return;
      }
      const idle = now - link.lastAdvance;
      if (idle >= TUNING.stallMs) {
        onLinkFail(link, 'no audio received for ' + Math.round(TUNING.stallMs / 1000) + 's');
      } else if (link.netStalled && idle >= TUNING.deadMs) {
        // Playback has run dry and the "stalled" event says no bytes are
        // arriving either: the stream is gone, no need to wait any longer.
        onLinkFail(link, 'the stream stopped sending audio');
      } else if (idle >= TUNING.bufferingMs && ch.state === 'live') {
        setState(ch, 'buffering', '');
      }
    });
  }

  // ---- Session (play / stop) ----
  function isActive(ch) {
    return ACTIVE_STATES.indexOf(ch.state) !== -1;
  }

  function startSession() {
    const plans = order.map((ch) => ({ ch, src: resolveSource(ch) }));
    notice = '';

    if (!plans.some((p) => p.src.url)) {
      plans.forEach((p) => stopChannel(p.ch, p.src.hint));
      const needs = plans.filter((p) => p.src.needsUrl);
      if (needs.length) {
        notice = needs.map((p) => p.ch.label + ': ' + p.src.hint.toLowerCase()).join(' · ');
        needs[0].ch.ui.custom.focus();
      } else {
        notice = 'SELECT at least one feed to start';
      }
      render('error');
      return;
    }

    sessionOn = true;
    ensureAudioContext(); // optional; failure only means a synthetic visualizer
    plans.forEach((p) => {
      if (p.src.url) startChannel(p.ch, p.src);
      else stopChannel(p.ch, p.src.hint);
    });
    startRunLoops();
    render();
  }

  function startRunLoops() {
    if (!watchdogId) watchdogId = setInterval(watchdog, 500);
    startVisualizer();
    startFrequencySweep();
  }

  function stopRunLoops() {
    clearInterval(watchdogId);
    watchdogId = null;
    stopVisualizer();
    stopFrequencySweep();
    if (audioCtx && audioCtx.state === 'running') {
      const p = audioCtx.suspend();
      if (p && p.catch) p.catch(() => {});
    }
  }

  // User pressed stop: everything goes back to idle.
  function stopSession() {
    sessionOn = false;
    order.forEach((ch) => stopChannel(ch, ''));
    stopRunLoops();
    notice = 'STOPPED';
    render();
  }

  // Ends the session when nothing is playing or trying to play any more
  // (e.g. every selected stream failed). Error states stay visible.
  function checkSession() {
    if (!sessionOn || order.some(isActive)) return;
    sessionOn = false;
    stopRunLoops();
    notice = '';
    render();
  }

  // ---- Status rendering ----
  function setState(ch, state, detail) {
    ch.state = state;
    ch.detail = detail || '';
    render();
  }

  const STATE_WORDS = {
    idle: 'IDLE',
    connecting: 'CONNECTING…',
    live: 'LIVE',
    buffering: 'BUFFERING…',
    error: 'ERROR',
    reconnecting: 'RECONNECTING',
  };

  function channelPhrase(ch) {
    const name = ch.label;
    switch (ch.state) {
      case 'connecting': return name + ' connecting…';
      case 'buffering': return name + ' buffering…';
      case 'reconnecting': return name + ' reconnecting' + (ch.detail ? ' (' + ch.detail + ')' : '…');
      case 'error': return name + ' failed: ' + ch.detail;
      default: return name + ' ' + ch.state;
    }
  }

  function render(forceDot) {
    // Per-panel status
    order.forEach((ch) => {
      const ui = ch.ui;
      let text = STATE_WORDS[ch.state];
      if (ch.state === 'idle' && ch.detail) text = ch.detail;
      else if (ch.detail) text += ' — ' + ch.detail;
      ui.status.dataset.state = ch.state;
      ui.status.dataset.mode = ch.link ? ch.link.el.dataset.mode : '';
      ui.statusText.textContent = text;
      ui.retry.classList.toggle('hidden', ch.state !== 'error');
    });

    // Combined status line
    let text;
    let dot = '';
    const failed = order.filter((ch) => ch.state === 'error');
    if (!sessionOn) {
      if (failed.length) {
        text = failed.map(channelPhrase).join(' · ');
        dot = 'error';
      } else {
        text = notice || 'READY — select feeds and hit play';
      }
    } else {
      const live = order.filter((ch) => ch.state === 'live');
      const others = order.filter((ch) => ch.state !== 'live' && ch.state !== 'idle');
      const liveNames = live.map((ch) => ch.label.toLowerCase()).join(' + ');
      if (live.length && !others.length) {
        text = 'LIVE — ' + liveNames + ' streaming';
        dot = 'live';
      } else if (live.length) {
        text = 'LIVE — ' + liveNames + ' only · ' + others.map(channelPhrase).join(' · ');
        dot = others.some((ch) => ch.state === 'error' || ch.state === 'reconnecting') ? 'warn' : 'live';
      } else {
        text = others.map(channelPhrase).join(' · ');
        dot = failed.length ? 'error' : 'warn';
      }
    }
    if (forceDot) dot = forceDot;
    statusText.textContent = text;
    statusDot.className = 'status-dot' + (dot ? ' ' + dot : '');

    // Play button
    playBtn.classList.toggle('playing', sessionOn);
    playIcon.textContent = sessionOn ? '⏸' : '▶';
    playLabel.textContent = sessionOn ? 'STOP' : 'TUNE IN';
  }

  // ---- Frequency Display Sweep Effect ----
  // Random sweep while a scanner source without a known frequency is playing.
  function startFrequencySweep() {
    if (freqInterval) return;
    freqInterval = setInterval(() => {
      const sc = channels.scanner;
      if (!sessionOn || !isActive(sc) || (sc.feed && sc.feed.freq)) return;
      freqValue.textContent = (400 + Math.random() * 100).toFixed(1);
    }, 3000);
  }

  function stopFrequencySweep() {
    clearInterval(freqInterval);
    freqInterval = null;
  }

  // ---- Audio Visualizer ----
  const BINS = 128;
  const spectrum = new Uint8Array(BINS);
  const synthLevels = new Float32Array(BINS);

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr));
  }

  function clearCanvas() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  // Real spectrum data exists only for channels on the Web Audio path.
  function analysable() {
    return canEnhance() && !!analyser && order.some((ch) => ch.link && ch.link.cors && ch.link.live);
  }

  // Slow, calm pseudo-spectrum for when the audio cannot be analysed.
  function synthSpectrum(t) {
    const target = order.some((ch) => ch.state === 'live') ? 0.42 : 0.14;
    for (let i = 0; i < BINS; i++) {
      const tilt = Math.pow(1 - i / BINS, 1.6);
      const a = Math.sin(t * 0.0013 + i * 0.31);
      const b = Math.sin(t * 0.0007 * (1 + (i % 7) * 0.11) + i * 0.83);
      const c = Math.sin(t * 0.0031 + i * 1.7);
      const wobble = 0.5 + 0.25 * a + 0.17 * b + 0.08 * c;
      const want = target * tilt * (0.3 + 0.7 * wobble);
      synthLevels[i] += (want - synthLevels[i]) * 0.08;
      spectrum[i] = Math.max(0, Math.min(255, synthLevels[i] * 255));
    }
  }

  function drawFrame(t) {
    animationId = requestAnimationFrame(drawFrame);

    if (analysable()) analyser.getByteFrequencyData(spectrum);
    else synthSpectrum(t || 0);

    const w = canvas.width;
    const h = canvas.height;
    const dpr = w / Math.max(1, canvas.clientWidth);
    ctx.clearRect(0, 0, w, h);

    // Thin bars on a fixed pitch; the upper bins carry little, so use the lower 3/4.
    const pitch = 5 * dpr;
    const barW = 2 * dpr;
    const count = Math.max(8, Math.floor(w / pitch));
    const usable = Math.floor(BINS * 0.75);
    for (let k = 0; k < count; k++) {
      const from = Math.floor((k / count) * usable);
      const to = Math.max(from + 1, Math.floor(((k + 1) / count) * usable));
      let sum = 0;
      for (let i = from; i < to; i++) sum += spectrum[i];
      const v = sum / (to - from) / 255;
      const barH = Math.max(2 * dpr, v * h);
      ctx.fillStyle = 'rgba(236, 232, 223, ' + (0.22 + v * 0.7).toFixed(3) + ')';
      ctx.fillRect(Math.round(k * pitch), h - barH, barW, barH);
    }
  }

  function startVisualizer() {
    if (!animationId) animationId = requestAnimationFrame(drawFrame);
  }

  function stopVisualizer() {
    if (animationId) cancelAnimationFrame(animationId);
    animationId = null;
    clearCanvas();
  }

  // ---- Event Listeners ----
  playBtn.addEventListener('click', () => {
    if (sessionOn) stopSession();
    else startSession();
  });

  function onSelectChange(ch) {
    updateFeedDisplay(ch);
    saveSettings();
    notice = '';
    const src = resolveSource(ch);

    if (!sessionOn) {
      // Nothing is playing: just clear any stale error for this channel.
      stopChannel(ch, src.needsUrl ? src.hint : '');
    } else if (src.url) {
      startChannel(ch, src); // the other channel is not touched
    } else {
      stopChannel(ch, src.hint);
      checkSession();
    }
    if (ch.ui.select.value === 'custom' && !src.url) ch.ui.custom.focus();
  }

  function onCustomUrl(ch, viaEnter) {
    saveSettings();
    if (ch.ui.select.value !== 'custom') return;
    const src = resolveSource(ch);
    if (!sessionOn) {
      if (viaEnter) startSession();
      return;
    }
    if (!src.url) {
      stopChannel(ch, src.hint);
      checkSession();
    } else if (src.url !== ch.url || !isActive(ch)) {
      startChannel(ch, src);
    }
  }

  order.forEach((ch) => {
    ch.ui.select.addEventListener('change', () => onSelectChange(ch));
    ch.ui.custom.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        onCustomUrl(ch, true);
      }
    });
    ch.ui.custom.addEventListener('change', () => onCustomUrl(ch, false));
    ch.ui.volume.addEventListener('input', () => { applyVolumes(); saveSettings(); });
    ch.ui.retry.addEventListener('click', () => {
      const src = resolveSource(ch);
      if (!sessionOn) {
        startSession();
      } else if (src.url) {
        startChannel(ch, src);
      } else {
        stopChannel(ch, src.hint);
        checkSession();
      }
    });
  });

  masterVolume.addEventListener('input', () => { applyVolumes(); saveSettings(); });

  window.addEventListener('resize', resizeCanvas);

  // Back online: do not sit out the rest of a long backoff.
  window.addEventListener('online', () => {
    if (!sessionOn) return;
    order.forEach((ch) => {
      if (ch.state === 'reconnecting' && ch.retryTimer) connect(ch);
    });
  });

  // Keyboard shortcuts
  function isTextEntry(target) {
    if (!target || !target.tagName) return false;
    if (target.isContentEditable || target.tagName === 'TEXTAREA') return true;
    return target.tagName === 'INPUT' && target.type !== 'range';
  }

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const tag = e.target && e.target.tagName;

    // Space = toggle play (a focused button handles Space natively)
    if (e.code === 'Space' && tag !== 'INPUT' && tag !== 'SELECT' && tag !== 'BUTTON' && tag !== 'TEXTAREA') {
      e.preventDefault();
      playBtn.click();
    }
    // M = mute / unmute master, restoring the previous level
    if (e.code === 'KeyM' && !isTextEntry(e.target)) {
      if (Number(masterVolume.value) === 0) {
        masterVolume.value = String(lastMasterVolume || 80);
      } else {
        lastMasterVolume = Number(masterVolume.value);
        masterVolume.value = '0';
      }
      applyVolumes();
      saveSettings();
    }
  });

  // Read-only snapshot for debugging and the test suite.
  window.lofiCops = {
    snapshot() {
      let peak = 0;
      if (analyser && canEnhance()) {
        const buf = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(buf);
        for (let i = 0; i < buf.length; i++) peak = Math.max(peak, buf[i]);
      }
      const out = {
        playing: sessionOn,
        audioContext: audioCtx ? audioCtx.state : 'none',
        analysable: analysable(),
        analyserPeak: peak,
        visualizerRunning: !!animationId,
        channels: {},
      };
      order.forEach((ch) => {
        out.channels[ch.key] = {
          state: ch.state,
          detail: ch.detail,
          url: ch.url,
          mode: ch.link ? ch.link.el.dataset.mode : null,
          attempts: ch.attempts,
          gain: ch.link && ch.link.gain ? ch.link.gain.gain.value : null,
        };
      });
      return out;
    },
  };

  // ---- Initial State ----
  order.forEach(buildSelect);
  loadSettings();
  order.forEach(updateFeedDisplay);
  if (Number(masterVolume.value) > 0) lastMasterVolume = Number(masterVolume.value);
  resizeCanvas();
  applyVolumes();
  render();

})();
