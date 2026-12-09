(() => {
  "use strict";

  const studio = document.getElementById("pianoStudio");
  if (!studio || !window.PIANO_DATA || !window.PianoAudioEngine) return;

  const D = window.PIANO_DATA;
  const CFG = Object.assign({
    defaultMode: "freeplay", // freeplay | falling | chords | noteread | sheets | metronome
    octaves: 3,
    baseOctave: 3,
    songId: "ode_to_joy",
    chordRoot: 0,
    chordType: "major",
    clef: "treble",
    bpm: 100
  }, window.PIANO_CONFIG || {});

  const audio = new window.PianoAudioEngine();
  const isTouchSmall = () => window.innerWidth <= 640;

  // DOM References
  const modeTabs = Array.from(studio.querySelectorAll(".mode-tab"));
  const pianoBed = document.getElementById("pianoBed");
  const octavesSel = document.getElementById("octavesSelect");
  const instrSel = document.getElementById("instrumentSelect");
  const transSel = document.getElementById("transposeSelect");
  const sustainBtn = document.getElementById("sustainToggleBtn");
  const labelsSel = document.getElementById("labelsSelect");
  const splitBtn = document.getElementById("splitToggleBtn");
  const octDownBtn = document.getElementById("octDownBtn");
  const octUpBtn = document.getElementById("octUpBtn");

  // Recorder & HUD
  const liveNoteBadge = document.getElementById("liveNoteBadge");
  const liveChordBadge = document.getElementById("liveChordBadge");
  const midiStatusBadge = document.getElementById("midiStatusBadge");
  const recBtn = document.getElementById("recToggleBtn");
  const playRecBtn = document.getElementById("playRecBtn");
  const dlWavBtn = document.getElementById("dlWavBtn");

  // Stage Sub-Panels
  const panels = {
    freeplay: null,
    falling: document.getElementById("fallingPanel"),
    chords: document.getElementById("chordsPanel"),
    noteread: document.getElementById("noteReadPanel"),
    sheets: document.getElementById("sheetsPanel"),
    metronome: document.getElementById("metroPanel")
  };

  let activeMode = CFG.defaultMode;
  let octaves = isTouchSmall() && CFG.octaves > 2 ? 2 : CFG.octaves;
  let baseMidi = (CFG.baseOctave + 1) * 12; // C3 = 48
  let qwertyBaseMidi = 48; // C3..E5 default keyboard window
  let split2Player = false;

  const heldMidis = new Set();
  const keyElements = new Map();
  let pointerDown = false;

  // Recorded JSON event replay alongside audio WAV
  let noteEvents = [];
  let recStartTime = 0;
  let playbackTimers = [];

  // Keyboard Rendering
  function renderKeyboard() {
    if (!pianoBed) return;
    pianoBed.innerHTML = "";
    keyElements.clear();

    let startMidi = baseMidi;
    let totalKeys = octaves * 12 + 1; // Include upper C
    if (octaves === 7) {
      startMidi = 21; // Full 88-key A0..C8
      totalKeys = 88;
      pianoBed.classList.add("compact-88");
    } else {
      pianoBed.classList.remove("compact-88");
    }

    const whiteEls = [];
    for (let i = 0; i < totalKeys; i++) {
      const midi = startMidi + i;
      if (midi > 108) break;
      const pc = midi % 12;
      if (!D.BLACK_PC.has(pc)) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "white-key";
        btn.dataset.midi = String(midi);
        btn.setAttribute("aria-label", D.midiToName(midi));
        const qKey = D.OFFSET_TO_KEY[midi - qwertyBaseMidi] || "";
        btn.innerHTML = `<span class="key-qwerty">${qKey}</span><span class="key-note">${D.midiToName(midi)}</span>`;
        attachKeyEvents(btn, midi);
        pianoBed.appendChild(btn);
        whiteEls.push({ midi, el: btn });
        keyElements.set(midi, btn);
      }
    }

    // Position black keys cleanly relative to preceding white keys
    const whiteCount = whiteEls.length;
    const pctStep = 100 / whiteCount;
    for (let wIdx = 0; wIdx < whiteCount; wIdx++) {
      const sharpMidi = whiteEls[wIdx].midi + 1;
      if (sharpMidi <= startMidi + totalKeys - 1 && D.BLACK_PC.has(sharpMidi % 12)) {
        const bBtn = document.createElement("button");
        bBtn.type = "button";
        bBtn.className = "black-key";
        bBtn.dataset.midi = String(sharpMidi);
        bBtn.setAttribute("aria-label", D.midiToName(sharpMidi));
        const bWidthPct = octaves === 7 ? pctStep * 0.68 : Math.min(pctStep * 0.62, 6);
        bBtn.style.left = `calc(${((wIdx + 1) * pctStep).toFixed(4)}% - ${(bWidthPct / 2).toFixed(4)}%)`;
        if (octaves !== 7) bBtn.style.width = `${Math.max(24, Math.min(32, 340 / whiteCount * 1.4))}px`;
        const qKey = D.OFFSET_TO_KEY[sharpMidi - qwertyBaseMidi] || "";
        bBtn.innerHTML = `<span class="key-qwerty">${qKey}</span><span class="key-note">${D.midiToName(sharpMidi)}</span>`;
        attachKeyEvents(bBtn, sharpMidi);
        pianoBed.appendChild(bBtn);
        keyElements.set(sharpMidi, bBtn);
      }
    }
    syncLabelClasses();
    if (activeMode === "chords") applyChordOverlay();
    if (activeMode === "sheets") highlightCurrentSheetTarget();
  }

  function syncLabelClasses() {
    if (!pianoBed) return;
    const mode = labelsSel ? labelsSel.value : (isTouchSmall() ? "notes" : "both");
    pianoBed.classList.toggle("hide-qwerty", mode === "notes" || mode === "none");
    pianoBed.classList.toggle("hide-notes", mode === "qwerty" || mode === "none");
  }

  function attachKeyEvents(el, midi) {
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      pointerDown = true;
      pressNote(midi, 0.88);
    });
    el.addEventListener("pointerenter", () => {
      if (pointerDown) pressNote(midi, 0.82);
    });
    el.addEventListener("pointerleave", () => {
      if (pointerDown) releaseNote(midi);
    });
    el.addEventListener("pointerup", () => releaseNote(midi));
    el.addEventListener("pointercancel", () => releaseNote(midi));
  }

  window.addEventListener("pointerup", () => {
    pointerDown = false;
  });

  function pressNote(midi, vel = 0.85, isAuto = false) {
    if (!heldMidis.has(midi)) {
      audio.noteOn(midi, vel);
      heldMidis.add(midi);
      const el = keyElements.get(midi);
      if (el) el.classList.add("is-active");

      if (audio.isRecording && !isAuto) {
        noteEvents.push({ t: performance.now() - recStartTime, type: "on", midi, vel });
      }
      updateLiveBadges();

      if (!isAuto) {
        if (activeMode === "falling") handleFallingHit(midi);
        if (activeMode === "noteread") handleNoteReadHit(midi);
        if (activeMode === "sheets") handleSheetPracticeHit(midi);
        if (activeMode === "chords") handleChordQuizCheck();
      }
    }
  }

  function releaseNote(midi, isAuto = false) {
    if (heldMidis.has(midi)) {
      audio.noteOff(midi);
      heldMidis.delete(midi);
      const el = keyElements.get(midi);
      if (el) el.classList.remove("is-active");
      if (audio.isRecording && !isAuto) {
        noteEvents.push({ t: performance.now() - recStartTime, type: "off", midi });
      }
      updateLiveBadges();
    }
  }

  function updateLiveBadges() {
    const arr = Array.from(heldMidis).sort((a, b) => a - b);
    if (liveNoteBadge) {
      liveNoteBadge.textContent = arr.length ? `Note: ${arr.map(D.midiToName).join(" + ")}` : "Note: -";
    }
    if (liveChordBadge) {
      const detected = D.identifyChord(arr);
      liveChordBadge.textContent = detected ? `Chord: ${detected}` : "Chord: -";
    }
  }

  // Keyboard QWERTY Input
  const downKeys = new Set();
  window.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) || "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
    if (e.repeat) return;

    if (e.code === "Space" && activeMode !== "noteread") {
      e.preventDefault();
      audio.setSustain(true);
      if (sustainBtn) sustainBtn.classList.add("btn-primary");
      return;
    }
    const k = e.key.toLowerCase();
    if (k in D.QWERTY_OFFSETS) {
      e.preventDefault();
      downKeys.add(k);
      let midi = qwertyBaseMidi + D.QWERTY_OFFSETS[k];
      if (split2Player && D.QWERTY_OFFSETS[k] < 12) {
        // Player 1 Left Bass Range
        midi = 36 + D.QWERTY_OFFSETS[k];
      }
      pressNote(midi, 0.86);
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "Space") {
      audio.setSustain(false);
      if (sustainBtn) sustainBtn.classList.remove("btn-primary");
      return;
    }
    const k = e.key.toLowerCase();
    if (downKeys.has(k)) {
      downKeys.delete(k);
      let midi = qwertyBaseMidi + D.QWERTY_OFFSETS[k];
      if (split2Player && D.QWERTY_OFFSETS[k] < 12) midi = 36 + D.QWERTY_OFFSETS[k];
      releaseNote(midi);
    }
  });

  // Web MIDI Support
  if (navigator.requestMIDIAccess) {
    navigator.requestMIDIAccess().then((access) => {
      const bindInputs = () => {
        let count = 0;
        access.inputs.forEach((inp) => {
          count++;
          inp.onmidimessage = (msg) => {
            const [status, note, vel] = msg.data;
            const cmd = status & 0xf0;
            if (cmd === 0x90 && vel > 0) pressNote(note, vel / 127);
            else if (cmd === 0x80 || (cmd === 0x90 && vel === 0)) releaseNote(note);
          };
        });
        if (midiStatusBadge) midiStatusBadge.textContent = count > 0 ? `MIDI: ${count} connected` : "MIDI: Ready";
      };
      bindInputs();
      access.onstatechange = bindInputs;
    }).catch(() => {});
  }

  // Toolbar Listeners
  if (octavesSel) {
    octavesSel.value = String(octaves);
    octavesSel.addEventListener("change", () => {
      octaves = parseInt(octavesSel.value, 10) || 3;
      if (octaves === 7) baseMidi = 24;
      renderKeyboard();
    });
  }
  if (instrSel) instrSel.addEventListener("change", () => audio.setInstrument(instrSel.value));
  if (transSel) transSel.addEventListener("change", () => { audio.transpose = parseInt(transSel.value, 10) || 0; });
  if (labelsSel) {
    labelsSel.value = isTouchSmall() ? "notes" : "both";
    labelsSel.addEventListener("change", syncLabelClasses);
  }
  if (sustainBtn) {
    sustainBtn.addEventListener("click", () => {
      const next = !audio.sustain;
      audio.setSustain(next);
      sustainBtn.classList.toggle("btn-primary", next);
      sustainBtn.textContent = next ? "Sustain: ON" : "Sustain: OFF";
    });
  }
  if (splitBtn) {
    splitBtn.addEventListener("click", () => {
      split2Player = !split2Player;
      splitBtn.classList.toggle("btn-primary", split2Player);
      splitBtn.textContent = split2Player ? "2-Player Split: ON" : "2-Player Split";
    });
  }
  if (octDownBtn) octDownBtn.addEventListener("click", () => {
    baseMidi = Math.max(24, baseMidi - 12);
    qwertyBaseMidi = Math.max(36, qwertyBaseMidi - 12);
    renderKeyboard();
  });
  if (octUpBtn) octUpBtn.addEventListener("click", () => {
    baseMidi = Math.min(72, baseMidi + 12);
    qwertyBaseMidi = Math.min(72, qwertyBaseMidi + 12);
    renderKeyboard();
  });

  // Recorder & WAV Export
  if (recBtn) {
    recBtn.addEventListener("click", () => {
      if (!audio.isRecording) {
        noteEvents = [];
        recStartTime = performance.now();
        audio.startRecording();
        recBtn.textContent = "Stop Recording";
        recBtn.classList.add("btn-danger");
      } else {
        const blob = audio.stopRecording();
        recBtn.textContent = "Record Free WAV";
        recBtn.classList.remove("btn-danger");
        if (playRecBtn) playRecBtn.disabled = !noteEvents.length;
        if (dlWavBtn) dlWavBtn.disabled = !blob;
      }
    });
  }
  if (playRecBtn) {
    playRecBtn.addEventListener("click", () => {
      playbackTimers.forEach(clearTimeout);
      playbackTimers = [];
      noteEvents.forEach((ev) => {
        playbackTimers.push(setTimeout(() => {
          if (ev.type === "on") pressNote(ev.midi, ev.vel, true);
          else releaseNote(ev.midi, true);
        }, ev.t));
      });
    });
  }
  if (dlWavBtn) {
    dlWavBtn.addEventListener("click", () => {
      if (!audio.lastWavBlob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(audio.lastWavBlob);
      a.download = "pianogameonline-recording.wav";
      a.click();
      URL.revokeObjectURL(a.href);
    });
  }

  // ==================== MODE 2: FALLING NOTES RHYTHM GAME ====================
  const fallCanvas = document.getElementById("fallingCanvas");
  const fallSongSel = document.getElementById("fallingSongSel");
  const fallSpeedSel = document.getElementById("fallingSpeedSel");
  const fallStartBtn = document.getElementById("fallingStartBtn");
  const fallScoreBadge = document.getElementById("fallingScoreBadge");
  let fallRaf = null;
  let fallPlaying = false;
  let fallQueue = [];
  let fallElapsed = 0;
  let fallLastTs = 0;
  let fallScore = 0;
  let fallCombo = 0;

  if (fallSongSel) {
    D.SONGS.forEach((s) => {
      const opt = document.createElement("option");
      opt.value = s.id; opt.textContent = `${s.title} (${s.level})`;
      fallSongSel.appendChild(opt);
    });
    fallSongSel.value = CFG.songId;
  }

  function buildFallingQueue() {
    const song = D.SONGS.find((s) => s.id === (fallSongSel ? fallSongSel.value : CFG.songId)) || D.SONGS[0];
    const mult = parseFloat(fallSpeedSel ? fallSpeedSel.value : "1") || 1;
    const secPerBeat = 60 / (song.bpm * mult);
    let cursor = 1.6;
    fallQueue = song.notes.map(([midi, beats], idx) => {
      const item = { id: idx, midi, time: cursor, dur: beats * secPerBeat, hit: false, missed: false };
      cursor += beats * secPerBeat;
      return item;
    });
    fallElapsed = 0;
    fallScore = 0;
    fallCombo = 0;
    updateFallScore();
  }

  function updateFallScore() {
    if (fallScoreBadge) fallScoreBadge.textContent = `Score: ${fallScore} • Combo: ${fallCombo}x`;
  }

  function handleFallingHit(midi) {
    if (!fallPlaying) return;
    const hitWin = 0.42;
    const cand = fallQueue.find((n) => !n.hit && !n.missed && n.midi === midi && Math.abs(n.time - fallElapsed) <= hitWin);
    if (cand) {
      cand.hit = true;
      const err = Math.abs(cand.time - fallElapsed);
      fallCombo++;
      fallScore += (err < 0.16 ? 100 : 60) + fallCombo * 5;
      updateFallScore();
    }
  }

  function drawFallingFrame(ts) {
    if (!fallPlaying || !fallCanvas) return;
    const dt = Math.min(0.05, (ts - fallLastTs) / 1000);
    fallLastTs = ts;
    fallElapsed += dt;

    const ctx = fallCanvas.getContext("2d");
    const W = fallCanvas.width;
    const H = fallCanvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, W, H);

    // Target strike line near bottom
    const strikeY = H - 22;
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, strikeY); ctx.lineTo(W, strikeY); ctx.stroke();

    const startMidi = octaves === 7 ? 21 : baseMidi;
    const span = octaves === 7 ? 88 : octaves * 12 + 1;
    const pxPerSec = 140;

    let remaining = 0;
    fallQueue.forEach((n) => {
      if (!n.hit && !n.missed && fallElapsed - n.time > 0.45) {
        n.missed = true;
        fallCombo = 0;
        updateFallScore();
      }
      const dy = (n.time - fallElapsed) * pxPerSec;
      const yBottom = strikeY - dy;
      const hRect = Math.max(18, n.dur * pxPerSec * 0.72);
      const yTop = yBottom - hRect;
      if (yBottom > -20 && yTop < H + 20) {
        remaining++;
        const xNorm = Math.max(0.03, Math.min(0.95, (n.midi - startMidi) / span));
        const xPos = xNorm * W;
        const barW = Math.max(20, (W / span) * 1.4);
        ctx.fillStyle = n.hit ? "#10b981" : (n.missed ? "#ef4444" : (D.BLACK_PC.has(n.midi % 12) ? "#8b5cf6" : "#38bdf8"));
        ctx.beginPath();
        ctx.roundRect(xPos - barW / 2, yTop, barW, hRect, 6);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 11px system-ui, sans-serif";
        ctx.textAlign = "center";
        const qKey = D.OFFSET_TO_KEY[n.midi - qwertyBaseMidi];
        ctx.fillText(qKey || D.midiToName(n.midi), xPos, yBottom - 5);
      }
    });

    if (remaining === 0 && fallElapsed > 2 && fallQueue.every((n) => n.time < fallElapsed - 1)) {
      fallPlaying = false;
      if (fallStartBtn) fallStartBtn.textContent = "Play Falling Notes";
      return;
    }
    fallRaf = requestAnimationFrame(drawFallingFrame);
  }

  if (fallStartBtn) {
    fallStartBtn.addEventListener("click", () => {
      if (fallPlaying) {
        fallPlaying = false;
        if (fallRaf) cancelAnimationFrame(fallRaf);
        fallStartBtn.textContent = "Play Falling Notes";
      } else {
        // Ensure visible piano range covers C4-E5 songs cleanly
        if (octaves < 3 && !isTouchSmall()) { octaves = 3; if (octavesSel) octavesSel.value = "3"; }
        if (baseMidi > 48) baseMidi = 48;
        renderKeyboard();
        buildFallingQueue();
        fallPlaying = true;
        fallLastTs = performance.now();
        fallStartBtn.textContent = "Stop Game";
        fallRaf = requestAnimationFrame(drawFallingFrame);
      }
    });
  }

  // ==================== MODE 3: CHORDS & SCALES ====================
  const chordRootSel = document.getElementById("chordRootSel");
  const chordTypeSel = document.getElementById("chordTypeSel");
  const chordInvSel = document.getElementById("chordInvSel");
  const scaleOverlaySel = document.getElementById("scaleOverlaySel");
  const playChordBtn = document.getElementById("playChordBtn");
  const arpChordBtn = document.getElementById("arpChordBtn");
  const chordQuizBtn = document.getElementById("chordQuizBtn");
  const chordInfoText = document.getElementById("chordInfoText");
  let quizTargetChord = null;
  let chordScore = 0;

  if (chordRootSel) {
    D.NOTE_NAMES.forEach((n, idx) => {
      const o = document.createElement("option"); o.value = String(idx); o.textContent = n;
      chordRootSel.appendChild(o);
    });
    chordRootSel.value = String(CFG.chordRoot);
  }
  if (chordTypeSel) {
    Object.entries(D.CHORD_TYPES).forEach(([k, info]) => {
      const o = document.createElement("option"); o.value = k; o.textContent = info.label;
      chordTypeSel.appendChild(o);
    });
    chordTypeSel.value = CFG.chordType;
  }
  if (scaleOverlaySel) {
    Object.entries(D.SCALES).forEach(([k, info]) => {
      const o = document.createElement("option"); o.value = k; o.textContent = info.label;
      scaleOverlaySel.appendChild(o);
    });
  }

  function getSelectedChordMidis() {
    const r = parseInt(chordRootSel ? chordRootSel.value : "0", 10) || 0;
    const tKey = chordTypeSel ? chordTypeSel.value : "major";
    const inv = parseInt(chordInvSel ? chordInvSel.value : "0", 10) || 0;
    const intervals = [...(D.CHORD_TYPES[tKey] || D.CHORD_TYPES.major).intervals];
    for (let i = 0; i < inv && i < intervals.length; i++) intervals[i] += 12;
    intervals.sort((a, b) => a - b);
    return intervals.map((iv) => 60 + r + iv); // Center around C4=60
  }

  function applyChordOverlay() {
    keyElements.forEach((el) => { el.classList.remove("is-chord", "is-target"); });
    const midis = getSelectedChordMidis();
    midis.forEach((m) => { const el = keyElements.get(m); if (el) el.classList.add("is-chord"); });

    const r = parseInt(chordRootSel ? chordRootSel.value : "0", 10) || 0;
    const scKey = scaleOverlaySel ? scaleOverlaySel.value : "none";
    const scIntervals = (D.SCALES[scKey] || D.SCALES.none).intervals;
    if (scIntervals.length) {
      const allowedPcs = new Set(scIntervals.map((iv) => (r + iv) % 12));
      keyElements.forEach((el, m) => {
        if (allowedPcs.has(m % 12) && !midis.includes(m)) el.classList.add("is-target");
      });
    }
    if (chordInfoText && !quizTargetChord) {
      const tLbl = (D.CHORD_TYPES[chordTypeSel ? chordTypeSel.value : "major"] || D.CHORD_TYPES.major).label;
      chordInfoText.textContent = `Chord: ${D.NOTE_NAMES[r]} ${tLbl} (${midis.map(D.midiToName).join(" - ")})`;
    }
  }

  [chordRootSel, chordTypeSel, chordInvSel, scaleOverlaySel].forEach((s) => {
    if (s) s.addEventListener("change", () => { quizTargetChord = null; applyChordOverlay(); });
  });

  if (playChordBtn) playChordBtn.addEventListener("click", () => {
    const ms = getSelectedChordMidis();
    ms.forEach((m) => { pressNote(m, 0.78, true); setTimeout(() => releaseNote(m, true), 900); });
  });
  if (arpChordBtn) arpChordBtn.addEventListener("click", () => {
    const ms = getSelectedChordMidis();
    ms.forEach((m, i) => { setTimeout(() => { pressNote(m, 0.8, true); setTimeout(() => releaseNote(m, true), 600); }, i * 220); });
  });

  function startNextChordQuiz() {
    const roots = [0, 2, 4, 5, 7, 9, 11];
    const types = ["major", "minor", "7"];
    const r = roots[Math.floor(Math.random() * roots.length)];
    const tk = types[Math.floor(Math.random() * types.length)];
    quizTargetChord = `${D.NOTE_NAMES[r]} ${D.CHORD_TYPES[tk].label}`;
    keyElements.forEach((el) => el.classList.remove("is-chord", "is-target"));
    if (chordInfoText) chordInfoText.textContent = `Quiz Score: ${chordScore} | Play on keyboard or keys: ${quizTargetChord}`;
  }

  function handleChordQuizCheck() {
    if (!quizTargetChord) return;
    const detected = D.identifyChord(Array.from(heldMidis));
    if (detected === quizTargetChord) {
      chordScore++;
      if (chordInfoText) chordInfoText.textContent = `Correct! (${detected}) • Total Score: ${chordScore}`;
      quizTargetChord = null;
      setTimeout(startNextChordQuiz, 900);
    }
  }
  if (chordQuizBtn) chordQuizBtn.addEventListener("click", startNextChordQuiz);

  // ==================== MODE 4: NOTE READING STAFF GAME ====================
  const staffCanvas = document.getElementById("staffCanvas");
  const clefSel = document.getElementById("clefSelect");
  const nrLevelSel = document.getElementById("nrLevelSelect");
  const nrStartBtn = document.getElementById("nrStartBtn");
  const nrHudBadge = document.getElementById("nrHudBadge");
  let nrActive = false;
  let nrTargetMidi = 64;
  let nrScore = 0;
  let nrStreak = 0;
  let nrTimeLeft = 60;
  let nrTimer = null;

  if (clefSel) clefSel.value = CFG.clef;

  function drawStaffNote(midi) {
    if (!staffCanvas) return;
    const ctx = staffCanvas.getContext("2d");
    const W = staffCanvas.width;
    const H = staffCanvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);

    const clef = clefSel ? clefSel.value : "treble";
    const lineGap = 16;
    const topY = 50; // Top staff line = F5 (diatonic 38) on treble, A3 (26) on bass
    const topDiatonic = clef === "bass" ? 26 : 38;

    ctx.strokeStyle = "#475569";
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 5; i++) {
      const y = topY + i * lineGap;
      ctx.beginPath(); ctx.moveTo(30, y); ctx.lineTo(W - 30, y); ctx.stroke();
    }

    // Clef glyph cleanly positioned
    ctx.fillStyle = "#0f172a";
    ctx.font = clef === "bass" ? "bold 46px Georgia, serif" : "bold 62px Georgia, serif";
    ctx.fillText(clef === "bass" ? "𝄢" : "𝄞", 44, topY + (clef === "bass" ? 42 : 52));

    const pos = D.midiToStaffPos(midi);
    const stepsBelowTop = topDiatonic - pos.diatonic;
    const noteY = topY + stepsBelowTop * (lineGap / 2);
    const noteX = W * 0.56;

    // Ledger lines when above top line or below bottom line (topY + 4*lineGap)
    if (stepsBelowTop < 0) {
      for (let s = -2; s >= stepsBelowTop; s -= 2) {
        const ly = topY + s * (lineGap / 2);
        ctx.beginPath(); ctx.moveTo(noteX - 20, ly); ctx.lineTo(noteX + 20, ly); ctx.stroke();
      }
    } else if (stepsBelowTop > 8) {
      for (let s = 10; s <= stepsBelowTop; s += 2) {
        const ly = topY + s * (lineGap / 2);
        ctx.beginPath(); ctx.moveTo(noteX - 20, ly); ctx.lineTo(noteX + 20, ly); ctx.stroke();
      }
    }

    // Sharp symbol
    if (pos.isSharp) {
      ctx.font = "bold 24px Georgia, serif";
      ctx.fillText("♯", noteX - 28, noteY + 8);
    }

    // Whole/Half note head + stem
    ctx.fillStyle = "#0284c7";
    ctx.beginPath();
    ctx.ellipse(noteX, noteY, 11, 7.5, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#0284c7";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    if (stepsBelowTop >= 4) { ctx.moveTo(noteX + 9, noteY); ctx.lineTo(noteX + 9, noteY - 40); }
    else { ctx.moveTo(noteX - 9, noteY); ctx.lineTo(noteX - 9, noteY + 40); }
    ctx.stroke();
  }

  function pickNextStaffNote() {
    const clef = clefSel ? clefSel.value : "treble";
    const lvl = nrLevelSel ? nrLevelSel.value : "beginner";
    const trebleBeg = [60, 62, 64, 65, 67, 69, 71, 72]; // C4-C5 beginner friendly!
    const bassBeg = [48, 50, 52, 53, 55, 57, 59, 60];   // C3-C4 beginner friendly!
    let pool = clef === "bass" ? bassBeg : trebleBeg;
    if (lvl === "intermediate") {
      const start = clef === "bass" ? 45 : 60;
      pool = Array.from({ length: 17 }, (_, i) => start + i);
    }
    let next = pool[Math.floor(Math.random() * pool.length)];
    if (pool.length > 1 && next === nrTargetMidi) next = pool[(pool.indexOf(next) + 1) % pool.length];
    nrTargetMidi = next;
    drawStaffNote(nrTargetMidi);
  }

  function handleNoteReadHit(midi) {
    if (!nrActive) return;
    if (midi === nrTargetMidi || (!nrLevelSel || nrLevelSel.value === "beginner") && (midi % 12) === (nrTargetMidi % 12)) {
      nrScore += 10 + nrStreak * 2;
      nrStreak++;
      pickNextStaffNote();
    } else {
      nrStreak = 0;
    }
    if (nrHudBadge) nrHudBadge.textContent = `Time: ${nrTimeLeft}s • Score: ${nrScore} • Streak: ${nrStreak}x`;
  }

  if (nrStartBtn) {
    nrStartBtn.addEventListener("click", () => {
      if (nrActive) {
        nrActive = false; clearInterval(nrTimer); nrStartBtn.textContent = "Start 60s Arcade Quiz";
      } else {
        nrActive = true; nrScore = 0; nrStreak = 0; nrTimeLeft = 60;
        const clef = clefSel ? clefSel.value : "treble";
        baseMidi = clef === "bass" ? 36 : 48;
        renderKeyboard();
        pickNextStaffNote();
        nrStartBtn.textContent = "Stop Quiz";
        nrTimer = setInterval(() => {
          nrTimeLeft--;
          if (nrHudBadge) nrHudBadge.textContent = `Time: ${nrTimeLeft}s • Score: ${nrScore} • Streak: ${nrStreak}x`;
          if (nrTimeLeft <= 0) {
            clearInterval(nrTimer);
            nrActive = false;
            nrStartBtn.textContent = `Play Again (Final: ${nrScore})`;
          }
        }, 1000);
      }
    });
  }

  // ==================== MODE 5: LETTER SHEETS & SONGS ====================
  const sheetSearch = document.getElementById("sheetSearchInput");
  const sheetsList = document.getElementById("sheetsList");
  const sheetPreview = document.getElementById("sheetPreviewBox");
  const sheetDemoBtn = document.getElementById("sheetDemoBtn");
  let activeSong = D.SONGS.find((s) => s.id === CFG.songId) || D.SONGS[1];
  let sheetCursor = 0;
  let sheetTimers = [];

  function renderSheetsCatalog(filter = "") {
    if (!sheetsList) return;
    sheetsList.innerHTML = "";
    const term = filter.trim().toLowerCase();
    D.SONGS.filter((s) => !term || s.title.toLowerCase().includes(term) || s.level.toLowerCase().includes(term))
      .forEach((s) => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "sheet-card" + (s.id === activeSong.id ? " active" : "");
        card.innerHTML = `<strong>${s.title}</strong><br><small style="color:var(--text-muted);">${s.level} • ${s.bpm} BPM • ${s.notes.length} notes</small>`;
        card.addEventListener("click", () => {
          stopSheetDemo();
          activeSong = s;
          sheetCursor = 0;
          renderSheetsCatalog(sheetSearch ? sheetSearch.value : "");
          renderSheetPreview();
          highlightCurrentSheetTarget();
        });
        sheetsList.appendChild(card);
      });
  }

  function renderSheetPreview() {
    if (!sheetPreview || !activeSong) return;
    sheetPreview.innerHTML = "";
    activeSong.notes.forEach(([midi], idx) => {
      const span = document.createElement("span");
      span.className = "sheet-token" + (idx === sheetCursor ? " active-tok" : "");
      const qk = D.OFFSET_TO_KEY[midi - 48] || D.midiToName(midi);
      span.textContent = `${qk}(${D.midiToName(midi)})`;
      sheetPreview.appendChild(span);
      sheetPreview.appendChild(document.createTextNode(" "));
    });
  }

  function highlightCurrentSheetTarget() {
    keyElements.forEach((el) => el.classList.remove("is-target"));
    if (!activeSong || activeMode !== "sheets") return;
    const item = activeSong.notes[sheetCursor];
    if (item) {
      const el = keyElements.get(item[0]);
      if (el) el.classList.add("is-target");
    }
  }

  function handleSheetPracticeHit(midi) {
    if (!activeSong || activeMode !== "sheets") return;
    const item = activeSong.notes[sheetCursor];
    if (item && item[0] === midi) {
      sheetCursor = (sheetCursor + 1) % activeSong.notes.length;
      renderSheetPreview();
      highlightCurrentSheetTarget();
    }
  }

  function stopSheetDemo() {
    sheetTimers.forEach(clearTimeout);
    sheetTimers = [];
    if (sheetDemoBtn) sheetDemoBtn.textContent = "Play Demo";
  }

  if (sheetDemoBtn) {
    sheetDemoBtn.addEventListener("click", () => {
      if (sheetTimers.length) { stopSheetDemo(); return; }
      const msPerBeat = 60000 / activeSong.bpm;
      let t = 0;
      sheetDemoBtn.textContent = "Stop Demo";
      activeSong.notes.forEach(([midi, beats], i) => {
        sheetTimers.push(setTimeout(() => {
          sheetCursor = i;
          renderSheetPreview();
          pressNote(midi, 0.78, true);
          setTimeout(() => releaseNote(midi, true), Math.max(120, beats * msPerBeat * 0.85));
          if (i === activeSong.notes.length - 1) setTimeout(stopSheetDemo, beats * msPerBeat + 200);
        }, t));
        t += beats * msPerBeat;
      });
    });
  }
  if (sheetSearch) sheetSearch.addEventListener("input", () => renderSheetsCatalog(sheetSearch.value));

  // ==================== MODE 6: PRECISION ONLINE METRONOME ====================
  const metroBpmInput = document.getElementById("metroBpmRange");
  const metroBpmVal = document.getElementById("metroBpmVal");
  const metroSigSel = document.getElementById("metroSigSel");
  const metroToggleBtn = document.getElementById("metroToggleBtn");
  const metroTapBtn = document.getElementById("metroTapBtn");
  const beatDotsWrap = document.getElementById("beatDotsWrap");
  const metroPresetBtns = Array.from(studio.querySelectorAll(".bpm-preset-btn"));

  let metroBpm = CFG.bpm || 100;
  let metroRunning = false;
  let metroInterval = null;
  let nextBeatTime = 0;
  let currentBeat = 0;
  let tapTimes = [];

  function getBeatsPerMeasure() {
    const v = metroSigSel ? metroSigSel.value : "4/4";
    return parseInt(v.split("/")[0], 10) || 4;
  }

  function renderBeatDots() {
    if (!beatDotsWrap) return;
    beatDotsWrap.innerHTML = "";
    const count = getBeatsPerMeasure();
    for (let i = 0; i < count; i++) {
      const dot = document.createElement("span");
      dot.className = "beat-dot";
      beatDotsWrap.appendChild(dot);
    }
  }

  function updateBpmDisplay(val) {
    metroBpm = Math.max(30, Math.min(300, parseInt(val, 10) || 100));
    if (metroBpmVal) metroBpmVal.textContent = String(metroBpm);
    if (metroBpmInput) metroBpmInput.value = String(metroBpm);
  }

  function schedulerTick() {
    const ctx = audio.ensureContext();
    while (nextBeatTime < ctx.currentTime + 0.1) {
      const beatIndex = currentBeat % getBeatsPerMeasure();
      const isAccent = beatIndex === 0;
      audio.playMetronomeClick(isAccent, nextBeatTime);

      const delayMs = Math.max(0, (nextBeatTime - ctx.currentTime) * 1000);
      setTimeout(() => {
        if (!beatDotsWrap) return;
        const dots = Array.from(beatDotsWrap.children);
        dots.forEach((d, idx) => {
          d.classList.remove("lit", "accent-lit");
          if (idx === beatIndex) d.classList.add(isAccent ? "accent-lit" : "lit");
        });
      }, delayMs);

      nextBeatTime += 60 / metroBpm;
      currentBeat++;
    }
  }

  if (metroBpmInput) metroBpmInput.addEventListener("input", () => updateBpmDisplay(metroBpmInput.value));
  if (metroSigSel) metroSigSel.addEventListener("change", renderBeatDots);
  metroPresetBtns.forEach((b) => b.addEventListener("click", () => updateBpmDisplay(b.dataset.bpm)));

  if (metroTapBtn) {
    metroTapBtn.addEventListener("click", () => {
      const now = performance.now();
      tapTimes = tapTimes.filter((t) => now - t < 2500);
      tapTimes.push(now);
      if (tapTimes.length >= 2) {
        const diffs = [];
        for (let i = 1; i < tapTimes.length; i++) diffs.push(tapTimes[i] - tapTimes[i - 1]);
        const avgMs = diffs.reduce((a, b) => a + b, 0) / diffs.length;
        updateBpmDisplay(Math.round(60000 / avgMs));
      }
    });
  }

  if (metroToggleBtn) {
    metroToggleBtn.addEventListener("click", () => {
      if (metroRunning) {
        metroRunning = false;
        clearInterval(metroInterval);
        metroToggleBtn.textContent = "Start Metronome";
      } else {
        const ctx = audio.ensureContext();
        metroRunning = true;
        currentBeat = 0;
        nextBeatTime = ctx.currentTime + 0.04;
        metroInterval = setInterval(schedulerTick, 25);
        metroToggleBtn.textContent = "Stop Metronome";
      }
    });
  }

  // ==================== MODE SWITCHER & INIT ====================
  function setMode(mode) {
    activeMode = mode;
    fallPlaying = false;
    if (fallRaf) cancelAnimationFrame(fallRaf);
    if (nrActive) { nrActive = false; clearInterval(nrTimer); }
    stopSheetDemo();

    modeTabs.forEach((t) => t.classList.toggle("active", t.dataset.mode === mode));
    Object.entries(panels).forEach(([k, p]) => {
      if (p) p.hidden = k !== mode;
    });

    keyElements.forEach((el) => el.classList.remove("is-chord", "is-target"));
    if (mode === "chords") applyChordOverlay();
    if (mode === "noteread") drawStaffNote(nrTargetMidi);
    if (mode === "sheets") { renderSheetsCatalog(); renderSheetPreview(); highlightCurrentSheetTarget(); }
    if (mode === "metronome") { renderBeatDots(); updateBpmDisplay(metroBpm); }
  }

  modeTabs.forEach((tab) => tab.addEventListener("click", () => setMode(tab.dataset.mode)));

  // Initial setup
  renderKeyboard();
  setMode(activeMode);
})();
