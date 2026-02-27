// ============================================
// LOFI COPS — Audio Engine & UI Controller
// ============================================

(function () {
  'use strict';

  // ---- DOM Elements ----
  const playBtn = document.getElementById('play-btn');
  const playIcon = playBtn.querySelector('.play-icon');
  const playLabel = playBtn.querySelector('.play-label');
  const statusText = document.getElementById('status-text');
  const statusDot = document.querySelector('.status-dot');

  const scannerSelect = document.getElementById('scanner-select');
  const customScannerUrl = document.getElementById('custom-scanner-url');
  const scannerVolume = document.getElementById('scanner-volume');
  const scannerVolDisplay = document.getElementById('scanner-vol-display');
  const freqValue = document.getElementById('freq-value');
  const scannerLocation = document.getElementById('scanner-location');

  const musicSelect = document.getElementById('music-select');
  const customMusicUrl = document.getElementById('custom-music-url');
  const musicVolume = document.getElementById('music-volume');
  const musicVolDisplay = document.getElementById('music-vol-display');
  const musicTitle = document.getElementById('music-title');

  const masterVolume = document.getElementById('master-volume');
  const masterVolDisplay = document.getElementById('master-vol-display');

  const canvas = document.getElementById('visualizer');
  const ctx = canvas.getContext('2d');

  // ---- State ----
  let isPlaying = false;
  let audioContext = null;
  let scannerAudio = null;
  let musicAudio = null;
  let scannerGain = null;
  let musicGain = null;
  let masterGain = null;
  let analyser = null;
  let animationId = null;

  // ---- Initialize Audio Context (on user gesture) ----
  function initAudioContext() {
    if (audioContext) return;

    audioContext = new (window.AudioContext || window.webkitAudioContext)();

    // Create gain nodes
    scannerGain = audioContext.createGain();
    musicGain = audioContext.createGain();
    masterGain = audioContext.createGain();

    // Create analyser for visualizer
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;

    // Route: source -> individual gain -> master gain -> analyser -> output
    scannerGain.connect(masterGain);
    musicGain.connect(masterGain);
    masterGain.connect(analyser);
    analyser.connect(audioContext.destination);

    // Set initial volumes
    updateVolumes();
  }

  // ---- Create/Update Audio Elements ----
  function createAudioElement(url) {
    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'none';
    audio.src = url;
    return audio;
  }

  function connectAudioToGain(audioElement, gainNode) {
    try {
      const source = audioContext.createMediaElementSource(audioElement);
      source.connect(gainNode);
      return source;
    } catch (e) {
      // Element may already be connected
      console.warn('Audio source connection:', e.message);
      return null;
    }
  }

  // ---- Get Selected URLs ----
  function getScannerUrl() {
    const val = scannerSelect.value;
    if (val === 'custom') {
      return customScannerUrl.value.trim();
    }
    return val;
  }

  function getMusicUrl() {
    const val = musicSelect.value;
    if (val === 'custom') {
      return customMusicUrl.value.trim();
    }
    return val;
  }

  // ---- Volume Management ----
  function updateVolumes() {
    if (!audioContext) return;

    const sv = scannerVolume.value / 100;
    const mv = musicVolume.value / 100;
    const master = masterVolume.value / 100;

    scannerGain.gain.setTargetAtTime(sv, audioContext.currentTime, 0.05);
    musicGain.gain.setTargetAtTime(mv, audioContext.currentTime, 0.05);
    masterGain.gain.setTargetAtTime(master, audioContext.currentTime, 0.05);

    scannerVolDisplay.textContent = scannerVolume.value + '%';
    musicVolDisplay.textContent = musicVolume.value + '%';
    masterVolDisplay.textContent = masterVolume.value + '%';
  }

  // ---- Status Updates ----
  function setStatus(text, state) {
    statusText.textContent = text;
    statusDot.className = 'status-dot';
    if (state === 'live') statusDot.classList.add('live');
    if (state === 'error') statusDot.classList.add('error');
  }

  // ---- Play / Stop ----
  async function startPlayback() {
    const scannerUrl = getScannerUrl();
    const musicUrl = getMusicUrl();

    if (!scannerUrl && !musicUrl) {
      setStatus('SELECT at least one feed to start', 'error');
      return;
    }

    initAudioContext();

    if (audioContext.state === 'suspended') {
      await audioContext.resume();
    }

    setStatus('CONNECTING...', null);

    let scannerOk = false;
    let musicOk = false;

    // Start scanner
    if (scannerUrl) {
      try {
        if (scannerAudio) {
          scannerAudio.pause();
          scannerAudio.src = '';
        }
        scannerAudio = createAudioElement(scannerUrl);
        connectAudioToGain(scannerAudio, scannerGain);

        scannerAudio.addEventListener('error', () => {
          console.warn('Scanner stream error — may be CORS restricted');
          setStatus('SCANNER: stream error (may need CORS proxy)', 'error');
        });

        scannerAudio.addEventListener('playing', () => {
          scannerOk = true;
          updateLiveStatus(scannerOk, musicOk);
        });

        scannerAudio.addEventListener('waiting', () => {
          setStatus('SCANNER: buffering...', 'live');
        });

        await scannerAudio.play();
      } catch (e) {
        console.error('Scanner play error:', e);
        setStatus('SCANNER: ' + e.message, 'error');
      }
    }

    // Start music
    if (musicUrl) {
      try {
        if (musicAudio) {
          musicAudio.pause();
          musicAudio.src = '';
        }
        musicAudio = createAudioElement(musicUrl);
        connectAudioToGain(musicAudio, musicGain);

        musicAudio.addEventListener('error', () => {
          console.warn('Music stream error');
          setStatus('MUSIC: stream error', 'error');
        });

        musicAudio.addEventListener('playing', () => {
          musicOk = true;
          updateLiveStatus(scannerOk, musicOk);
        });

        await musicAudio.play();
      } catch (e) {
        console.error('Music play error:', e);
        setStatus('MUSIC: ' + e.message, 'error');
      }
    }

    isPlaying = true;
    playBtn.classList.add('playing');
    playIcon.textContent = '⏸';
    playLabel.textContent = 'STOP';

    startVisualizer();
    startFrequencySweep();
  }

  function updateLiveStatus(scannerOk, musicOk) {
    if (scannerOk && musicOk) {
      setStatus('LIVE — scanner + music streaming', 'live');
    } else if (scannerOk) {
      setStatus('LIVE — scanner streaming', 'live');
    } else if (musicOk) {
      setStatus('LIVE — music streaming', 'live');
    }
  }

  function stopPlayback() {
    if (scannerAudio) {
      scannerAudio.pause();
      scannerAudio.src = '';
      scannerAudio = null;
    }
    if (musicAudio) {
      musicAudio.pause();
      musicAudio.src = '';
      musicAudio = null;
    }

    isPlaying = false;
    playBtn.classList.remove('playing');
    playIcon.textContent = '▶';
    playLabel.textContent = 'TUNE IN';
    setStatus('STOPPED', null);

    if (animationId) {
      cancelAnimationFrame(animationId);
      animationId = null;
    }

    clearCanvas();
    stopFrequencySweep();
  }

  // ---- Frequency Display Sweep Effect ----
  let freqInterval = null;

  function startFrequencySweep() {
    // If a specific freq is set from selection, keep it
    const selected = scannerSelect.options[scannerSelect.selectedIndex];
    if (selected && selected.dataset.freq) return;

    // Random sweep effect when no specific feed selected
    freqInterval = setInterval(() => {
      if (!isPlaying) return;
      const f = (400 + Math.random() * 100).toFixed(1);
      freqValue.textContent = f;
    }, 3000);
  }

  function stopFrequencySweep() {
    if (freqInterval) {
      clearInterval(freqInterval);
      freqInterval = null;
    }
  }

  // ---- Audio Visualizer ----
  function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }

  function clearCanvas() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  function startVisualizer() {
    if (!analyser) return;

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    function draw() {
      animationId = requestAnimationFrame(draw);
      analyser.getByteFrequencyData(dataArray);

      ctx.fillStyle = 'rgba(10, 10, 18, 0.15)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const barWidth = (canvas.width / bufferLength) * 2;
      let x = 0;

      for (let i = 0; i < bufferLength; i++) {
        const v = dataArray[i] / 255;
        const barHeight = v * canvas.height * 0.5;

        // Gradient from cyan to magenta based on frequency
        const hue = 180 + (i / bufferLength) * 120;
        ctx.fillStyle = `hsla(${hue}, 100%, 60%, ${0.3 + v * 0.5})`;

        // Draw from bottom
        ctx.fillRect(x, canvas.height - barHeight, barWidth - 1, barHeight);

        // Mirror on top (faint)
        ctx.fillStyle = `hsla(${hue}, 100%, 60%, ${0.05 + v * 0.15})`;
        ctx.fillRect(x, 0, barWidth - 1, barHeight * 0.3);

        x += barWidth;
      }

      // Horizon line
      ctx.strokeStyle = 'rgba(0, 255, 245, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, canvas.height * 0.5);
      ctx.lineTo(canvas.width, canvas.height * 0.5);
      ctx.stroke();
    }

    draw();
  }

  // ---- Event Listeners ----

  // Play button
  playBtn.addEventListener('click', () => {
    if (isPlaying) {
      stopPlayback();
    } else {
      startPlayback();
    }
  });

  // Scanner select
  scannerSelect.addEventListener('change', () => {
    const val = scannerSelect.value;
    const selected = scannerSelect.options[scannerSelect.selectedIndex];

    if (val === 'custom') {
      customScannerUrl.classList.remove('hidden');
      freqValue.textContent = '---.-';
      scannerLocation.textContent = 'Custom feed';
    } else {
      customScannerUrl.classList.add('hidden');

      // Update frequency display
      if (selected.dataset.freq) {
        freqValue.textContent = selected.dataset.freq;
      }
      if (selected.dataset.loc) {
        scannerLocation.textContent = selected.dataset.loc;
      }

      // If already playing, switch feed live
      if (isPlaying && val) {
        switchScanner(val);
      }
    }
  });

  // Music select
  musicSelect.addEventListener('change', () => {
    const val = musicSelect.value;
    const selected = musicSelect.options[musicSelect.selectedIndex];

    if (val === 'custom') {
      customMusicUrl.classList.remove('hidden');
      musicTitle.textContent = 'Custom stream';
    } else {
      customMusicUrl.classList.add('hidden');

      if (selected.dataset.title) {
        musicTitle.textContent = selected.dataset.title;
      }

      // If already playing, switch music live
      if (isPlaying && val) {
        switchMusic(val);
      }
    }
  });

  // Live switching
  async function switchScanner(url) {
    if (scannerAudio) {
      scannerAudio.pause();
      scannerAudio.src = '';
    }
    scannerAudio = createAudioElement(url);
    connectAudioToGain(scannerAudio, scannerGain);
    try {
      await scannerAudio.play();
      setStatus('LIVE — switched scanner feed', 'live');
    } catch (e) {
      setStatus('SCANNER: ' + e.message, 'error');
    }
  }

  async function switchMusic(url) {
    if (musicAudio) {
      musicAudio.pause();
      musicAudio.src = '';
    }
    musicAudio = createAudioElement(url);
    connectAudioToGain(musicAudio, musicGain);
    try {
      await musicAudio.play();
      setStatus('LIVE — switched music stream', 'live');
    } catch (e) {
      setStatus('MUSIC: ' + e.message, 'error');
    }
  }

  // Custom URL enter key
  customScannerUrl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && isPlaying) {
      const url = customScannerUrl.value.trim();
      if (url) switchScanner(url);
    }
  });

  customMusicUrl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && isPlaying) {
      const url = customMusicUrl.value.trim();
      if (url) switchMusic(url);
    }
  });

  // Volume controls
  scannerVolume.addEventListener('input', updateVolumes);
  musicVolume.addEventListener('input', updateVolumes);
  masterVolume.addEventListener('input', updateVolumes);

  // Canvas resize
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    // Space = toggle play
    if (e.code === 'Space' && e.target.tagName !== 'INPUT' && e.target.tagName !== 'SELECT') {
      e.preventDefault();
      playBtn.click();
    }
    // M = mute master
    if (e.code === 'KeyM' && e.target.tagName !== 'INPUT') {
      masterVolume.value = masterVolume.value === '0' ? '80' : '0';
      updateVolumes();
    }
  });

  // ---- Initial State ----
  setStatus('READY — select feeds and hit play', null);

})();
