// ============================================
// LOFI COPS — Audio Engine & UI Controller
// ============================================
//
// Each channel (scanner, music) is a plain <audio> element whose volume is
// channel volume x master volume. That plays any stream, with or without CORS
// headers. When a stream does send CORS headers it is also tapped into a Web
// Audio analyser so the visualizer shows the real spectrum; otherwise the
// visualizer falls back to an ambient animation.

(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const playBtn = $('play-btn');
  const playIcon = playBtn.querySelector('.play-icon');
  const playLabel = playBtn.querySelector('.play-label');
  const statusText = $('status-text');
  const statusDot = document.querySelector('.status-dot');

  const scannerSelect = $('scanner-select');
  const customScannerUrl = $('custom-scanner-url');
  const scannerVolume = $('scanner-volume');
  const freqValue = $('freq-value');
  const scannerLocation = $('scanner-location');

  const musicSelect = $('music-select');
  const customMusicUrl = $('custom-music-url');
  const musicVolume = $('music-volume');
  const musicTitle = $('music-title');

  const masterVolume = $('master-volume');

  const canvas = $('visualizer');
  const ctx = canvas.getContext('2d');

  const RETRY_DELAY_MS = 4000;
  const MAX_RETRIES = 5;

  let isPlaying = false;
  let audioContext = null;
  let analyser = null;
  let animationId = null;

  function ensureAudioContext() {
    if (audioContext) return;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return;
    audioContext = new Ctor();
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    analyser.connect(audioContext.destination);
  }

  // ---- Channel: one stream with fallback + auto-reconnect ----
  function createChannel(label, slider) {
    const ch = {
      label,
      state: 'idle', // idle | connecting | live | buffering | error
      audio: null,
      url: '',
      gen: 0,
      retries: 0,
      retryTimer: null,
    };

    function volume() {
      return (slider.value / 100) * (masterVolume.value / 100);
    }

    function setState(state) {
      ch.state = state;
      renderStatus();
    }

    function teardown() {
      clearTimeout(ch.retryTimer);
      if (ch.audio) {
        ch.audio.pause();
        ch.audio.removeAttribute('src');
        ch.audio.load();
        ch.audio = null;
      }
    }

    function scheduleRetry(gen) {
      if (gen !== ch.gen || !isPlaying) return;
      if (ch.retries >= MAX_RETRIES) {
        setState('error');
        return;
      }
      ch.retries += 1;
      setState('connecting');
      ch.retryTimer = setTimeout(() => {
        if (gen === ch.gen && isPlaying) connect(ch.url, gen);
      }, RETRY_DELAY_MS);
    }

    // Try once with the given CORS mode. Resolves true when audio is playing.
    function attempt(url, gen, useCors) {
      return new Promise((resolve) => {
        const audio = new Audio();
        if (useCors) audio.crossOrigin = 'anonymous';
        audio.preload = 'none';
        audio.volume = volume();
        audio.src = url;

        let settled = false;
        const finish = (ok) => {
          if (settled) return;
          settled = true;
          if (!ok || gen !== ch.gen) {
            audio.pause();
            audio.removeAttribute('src');
            audio.load();
            resolve(false);
            return;
          }
          resolve(true);
        };

        audio.addEventListener('playing', () => {
          if (gen !== ch.gen) return finish(false);
          if (!settled) {
            ch.audio = audio;
            if (useCors && audioContext) {
              try {
                audioContext.createMediaElementSource(audio).connect(analyser);
              } catch (e) {
                console.warn(label + ': analyser tap failed:', e.message);
              }
            }
            finish(true);
          }
          ch.retries = 0;
          setState('live');
        });
        audio.addEventListener('waiting', () => {
          if (gen === ch.gen && ch.audio === audio) setState('buffering');
        });
        const dropped = () => {
          if (!settled) return finish(false);
          if (gen === ch.gen && ch.audio === audio) {
            teardown();
            scheduleRetry(gen);
          }
        };
        audio.addEventListener('error', dropped);
        audio.addEventListener('ended', dropped);

        audio.play().catch(() => finish(false));
      });
    }

    async function connect(url, gen) {
      if (await attempt(url, gen, true)) return;
      if (gen !== ch.gen) return;
      if (await attempt(url, gen, false)) return;
      if (gen !== ch.gen) return;
      scheduleRetry(gen);
    }

    ch.play = function (url) {
      ch.gen += 1;
      teardown();
      ch.url = url;
      ch.retries = 0;
      if (!url) {
        setState('idle');
        return;
      }
      setState('connecting');
      connect(url, ch.gen);
    };

    ch.stop = function () {
      ch.gen += 1;
      teardown();
      ch.state = 'idle';
    };

    ch.applyVolume = function () {
      if (ch.audio) ch.audio.volume = volume();
    };

    return ch;
  }

  const scanner = createChannel('SCANNER', scannerVolume);
  const music = createChannel('MUSIC', musicVolume);

  // ---- Status ----
  function setStatus(text, state) {
    statusText.textContent = text;
    statusDot.className = 'status-dot';
    if (state) statusDot.classList.add(state);
  }

  function renderStatus() {
    if (!isPlaying) return;
    const parts = [scanner, music]
      .filter((ch) => ch.state !== 'idle')
      .map((ch) => {
        const text = {
          connecting: 'connecting…',
          live: 'live',
          buffering: 'buffering…',
          error: 'stream unavailable',
        }[ch.state];
        return ch.label + ': ' + text;
      });
    const states = [scanner.state, music.state];
    const dot = states.includes('live') || states.includes('buffering')
      ? 'live'
      : states.includes('error') && !states.includes('connecting') ? 'error' : null;
    setStatus(parts.join('  ·  '), dot);
  }

  // ---- Selection helpers ----
  // Accept a bare Broadcastify feed ID or a feed page link as well as a stream URL.
  function toStreamUrl(input) {
    const text = input.trim();
    const feed = text.match(/^(\d+)$/) ||
      text.match(/broadcastify\.com\/(?:listen\/feed|webPlayer)\/(\d+)/i) ||
      text.match(/broadcastify\.com\/.*[?&]feedId=(\d+)/i);
    return feed ? 'https://broadcastify.cdnstream1.com/' + feed[1] : text;
  }

  function selectedUrl(select, customInput) {
    return select.value === 'custom' ? toStreamUrl(customInput.value) : select.value;
  }

  function updateVolumeLabels() {
    $('scanner-vol-display').textContent = scannerVolume.value + '%';
    $('music-vol-display').textContent = musicVolume.value + '%';
    $('master-vol-display').textContent = masterVolume.value + '%';
  }

  function updateVolumes() {
    scanner.applyVolume();
    music.applyVolume();
    updateVolumeLabels();
  }

  // ---- Play / Stop ----
  function startPlayback() {
    const scannerUrl = selectedUrl(scannerSelect, customScannerUrl);
    const musicUrl = selectedUrl(musicSelect, customMusicUrl);

    if (!scannerUrl && !musicUrl) {
      setStatus('SELECT at least one feed to start', 'error');
      return;
    }

    ensureAudioContext();
    if (audioContext && audioContext.state === 'suspended') audioContext.resume();

    isPlaying = true;
    playBtn.classList.add('playing');
    playIcon.textContent = '⏸';
    playLabel.textContent = 'STOP';

    scanner.play(scannerUrl);
    music.play(musicUrl);
    startVisualizer();
  }

  function stopPlayback() {
    isPlaying = false;
    scanner.stop();
    music.stop();

    playBtn.classList.remove('playing');
    playIcon.textContent = '▶';
    playLabel.textContent = 'TUNE IN';
    setStatus('STOPPED', null);

    if (animationId) {
      cancelAnimationFrame(animationId);
      animationId = null;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  // ---- Visualizer ----
  function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }

  function startVisualizer() {
    if (animationId) return;
    const bins = analyser ? analyser.frequencyBinCount : 128;
    const data = new Uint8Array(bins);

    function draw(now) {
      animationId = requestAnimationFrame(draw);

      let hasSignal = false;
      if (analyser) {
        analyser.getByteFrequencyData(data);
        for (let i = 0; i < bins; i++) {
          if (data[i]) { hasSignal = true; break; }
        }
      }
      // No readable audio (stream without CORS headers): ambient motion instead.
      if (!hasSignal) {
        const live = scanner.state === 'live' || music.state === 'live';
        const t = now / 1000;
        for (let i = 0; i < bins; i++) {
          const wave = Math.sin(t * 1.3 + i * 0.21) + Math.sin(t * 0.7 + i * 0.07) + Math.sin(t * 2.1 + i * 0.43);
          const falloff = 1 - i / bins;
          data[i] = live ? Math.max(0, (wave + 3) / 6) * 150 * falloff : 0;
        }
      }

      ctx.fillStyle = 'rgba(10, 10, 18, 0.15)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const barWidth = (canvas.width / bins) * 2;
      let x = 0;
      for (let i = 0; i < bins; i++) {
        const v = data[i] / 255;
        const barHeight = v * canvas.height * 0.5;
        const hue = 180 + (i / bins) * 120;
        ctx.fillStyle = `hsla(${hue}, 100%, 60%, ${0.3 + v * 0.5})`;
        ctx.fillRect(x, canvas.height - barHeight, barWidth - 1, barHeight);
        ctx.fillStyle = `hsla(${hue}, 100%, 60%, ${0.05 + v * 0.15})`;
        ctx.fillRect(x, 0, barWidth - 1, barHeight * 0.3);
        x += barWidth;
      }
    }

    animationId = requestAnimationFrame(draw);
  }

  // ---- Events ----
  playBtn.addEventListener('click', () => {
    if (isPlaying) stopPlayback();
    else startPlayback();
  });

  scannerSelect.addEventListener('change', () => {
    const selected = scannerSelect.options[scannerSelect.selectedIndex];
    const custom = scannerSelect.value === 'custom';
    customScannerUrl.classList.toggle('hidden', !custom);
    freqValue.textContent = selected.dataset.freq || '---.-';
    scannerLocation.textContent = custom ? 'Custom feed' : (selected.dataset.loc || '');
    if (isPlaying && !custom) scanner.play(scannerSelect.value);
  });

  musicSelect.addEventListener('change', () => {
    const selected = musicSelect.options[musicSelect.selectedIndex];
    const custom = musicSelect.value === 'custom';
    customMusicUrl.classList.toggle('hidden', !custom);
    musicTitle.textContent = custom ? 'Custom stream' : (selected.dataset.title || '—');
    if (isPlaying && !custom) music.play(musicSelect.value);
  });

  customScannerUrl.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (isPlaying) scanner.play(toStreamUrl(customScannerUrl.value));
    else startPlayback();
  });

  customMusicUrl.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (isPlaying) music.play(customMusicUrl.value.trim());
    else startPlayback();
  });

  scannerVolume.addEventListener('input', updateVolumes);
  musicVolume.addEventListener('input', updateVolumes);
  masterVolume.addEventListener('input', updateVolumes);

  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();

  let volumeBeforeMute = masterVolume.value;
  document.addEventListener('keydown', (e) => {
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'BUTTON') return;
    if (e.code === 'Space') {
      e.preventDefault();
      playBtn.click();
    } else if (e.code === 'KeyM') {
      if (masterVolume.value === '0') {
        masterVolume.value = volumeBeforeMute;
      } else {
        volumeBeforeMute = masterVolume.value;
        masterVolume.value = '0';
      }
      updateVolumes();
    }
  });

  updateVolumeLabels();
  setStatus('READY — select feeds and hit play', null);
})();
