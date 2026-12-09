(() => {
  "use strict";

  const { midiToFreq } = window.PIANO_DATA;

  class PianoAudioEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.compressor = null;
      this.activeVoices = new Map();
      this.sustainedVoices = new Set();
      this.sustain = false;
      this.instrument = "grand";
      this.volume = 0.78;
      this.transpose = 0;

      // PCM WAV recording state
      this.isRecording = false;
      this.recLeft = [];
      this.recRight = [];
      this.recProcessor = null;
      this.lastWavBlob = null;
    }

    ensureContext() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AC();
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.setValueAtTime(-14, this.ctx.currentTime);
        this.compressor.ratio.setValueAtTime(6, this.ctx.currentTime);

        this.master = this.ctx.createGain();
        this.master.gain.setValueAtTime(this.volume, this.ctx.currentTime);

        this.compressor.connect(this.master);
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setVolume(val) {
      this.volume = Math.max(0, Math.min(1, val));
      if (this.master && this.ctx) {
        this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
      }
    }

    setInstrument(name) {
      this.instrument = name || "grand";
    }

    setSustain(enabled) {
      this.sustain = !!enabled;
      if (!this.sustain) {
        const toRelease = Array.from(this.sustainedVoices);
        this.sustainedVoices.clear();
        toRelease.forEach((v) => this._fadeVoice(v, 0.16));
      }
    }

    noteOn(midi, velocity = 0.85) {
      const ctx = this.ensureContext();
      const soundedMidi = Math.max(21, Math.min(108, midi + this.transpose));
      const freq = midiToFreq(soundedMidi);
      const now = ctx.currentTime;

      // Retrigger cleanly if already active
      if (this.activeVoices.has(midi)) {
        this._fadeVoice(this.activeVoices.get(midi), 0.05);
        this.activeVoices.delete(midi);
      }

      const env = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      const oscs = [];

      if (this.instrument === "grand") {
        // Layered acoustic piano timbre: warm triangle fundamental + subtle sawtooth upper harmonics
        const o1 = ctx.createOscillator();
        const o2 = ctx.createOscillator();
        const o3 = ctx.createOscillator();
        const g2 = ctx.createGain();
        const g3 = ctx.createGain();
        o1.type = "triangle"; o1.frequency.setValueAtTime(freq, now);
        o2.type = "sine"; o2.frequency.setValueAtTime(freq * 2, now); g2.gain.setValueAtTime(0.32, now);
        o3.type = "sawtooth"; o3.frequency.setValueAtTime(freq, now); g3.gain.setValueAtTime(0.14, now);
        filter.frequency.setValueAtTime(Math.min(9000, freq * 7.5), now);
        filter.frequency.exponentialRampToValueAtTime(Math.max(400, freq * 2.1), now + 1.4);

        o1.connect(filter);
        o2.connect(g2); g2.connect(filter);
        o3.connect(g3); g3.connect(filter);
        oscs.push(o1, o2, o3);
      } else if (this.instrument === "epiano") {
        const o1 = ctx.createOscillator();
        const o2 = ctx.createOscillator();
        const g2 = ctx.createGain();
        o1.type = "sine"; o1.frequency.setValueAtTime(freq, now);
        o2.type = "triangle"; o2.frequency.setValueAtTime(freq * 3, now);
        g2.gain.setValueAtTime(0.24, now);
        g2.gain.exponentialRampToValueAtTime(0.02, now + 0.35);
        filter.frequency.setValueAtTime(4200, now);
        o1.connect(filter); o2.connect(g2); g2.connect(filter);
        oscs.push(o1, o2);
      } else if (this.instrument === "synth") {
        const o1 = ctx.createOscillator();
        const o2 = ctx.createOscillator();
        o1.type = "sawtooth"; o1.frequency.setValueAtTime(freq, now); o1.detune.setValueAtTime(-6, now);
        o2.type = "sawtooth"; o2.frequency.setValueAtTime(freq, now); o2.detune.setValueAtTime(6, now);
        filter.frequency.setValueAtTime(2200, now);
        o1.connect(filter); o2.connect(filter);
        oscs.push(o1, o2);
      } else {
        // Organ additive drawbars
        const o1 = ctx.createOscillator();
        const o2 = ctx.createOscillator();
        const g2 = ctx.createGain();
        o1.type = "sine"; o1.frequency.setValueAtTime(freq, now);
        o2.type = "sine"; o2.frequency.setValueAtTime(freq * 2, now); g2.gain.setValueAtTime(0.45, now);
        filter.frequency.setValueAtTime(4800, now);
        o1.connect(filter); o2.connect(g2); g2.connect(filter);
        oscs.push(o1, o2);
      }

      const peak = Math.max(0.08, Math.min(0.65, velocity * 0.48));
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.008);
      if (this.instrument === "organ" || this.instrument === "synth") {
        env.gain.exponentialRampToValueAtTime(peak * 0.72, now + 0.15);
      } else {
        env.gain.exponentialRampToValueAtTime(peak * 0.35, now + 0.35);
        env.gain.exponentialRampToValueAtTime(0.001, now + 3.2);
      }

      filter.connect(env);
      env.connect(this.compressor);
      oscs.forEach((o) => o.start(now));

      const voice = { oscs, env, stopped: false };
      this.activeVoices.set(midi, voice);
      return voice;
    }

    noteOff(midi) {
      const voice = this.activeVoices.get(midi);
      if (!voice) return;
      this.activeVoices.delete(midi);
      if (this.sustain) {
        this.sustainedVoices.add(voice);
      } else {
        this._fadeVoice(voice, this.instrument === "organ" ? 0.08 : 0.22);
      }
    }

    stopAll() {
      this.activeVoices.forEach((v) => this._fadeVoice(v, 0.04));
      this.activeVoices.clear();
      this.sustainedVoices.forEach((v) => this._fadeVoice(v, 0.04));
      this.sustainedVoices.clear();
    }

    _fadeVoice(voice, dur) {
      if (!voice || voice.stopped || !this.ctx) return;
      voice.stopped = true;
      const now = this.ctx.currentTime;
      try {
        voice.env.gain.cancelScheduledValues(now);
        voice.env.gain.setValueAtTime(Math.max(0.0001, voice.env.gain.value), now);
        voice.env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        voice.oscs.forEach((o) => {
          try { o.stop(now + dur + 0.02); } catch (_) {}
        });
      } catch (_) {}
    }

    playMetronomeClick(isAccent, time) {
      const ctx = this.ensureContext();
      const t = time || ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(isAccent ? 1320 : 880, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(isAccent ? 0.55 : 0.35, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.065);
    }

    startRecording() {
      const ctx = this.ensureContext();
      this.recLeft = [];
      this.recRight = [];
      this.lastWavBlob = null;
      this.recProcessor = ctx.createScriptProcessor(4096, 2, 2);
      this.master.connect(this.recProcessor);
      this.recProcessor.connect(ctx.destination);
      this.recProcessor.onaudioprocess = (e) => {
        if (!this.isRecording) return;
        this.recLeft.push(new Float32Array(e.inputBuffer.getChannelData(0)));
        this.recRight.push(new Float32Array(e.inputBuffer.getChannelData(1)));
      };
      this.isRecording = true;
    }

    stopRecording() {
      this.isRecording = false;
      if (this.recProcessor) {
        try {
          this.master.disconnect(this.recProcessor);
          this.recProcessor.disconnect();
        } catch (_) {}
        this.recProcessor = null;
      }
      if (!this.recLeft.length || !this.ctx) return null;
      this.lastWavBlob = this._encodeWav(this.recLeft, this.recRight, this.ctx.sampleRate);
      return this.lastWavBlob;
    }

    _encodeWav(leftChunks, rightChunks, sampleRate) {
      const totalLen = leftChunks.reduce((a, b) => a + b.length, 0);
      const buffer = new ArrayBuffer(44 + totalLen * 4);
      const view = new DataView(buffer);
      const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };

      writeStr(0, "RIFF");
      view.setUint32(4, 36 + totalLen * 4, true);
      writeStr(8, "WAVE");
      writeStr(12, "fmt ");
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 2, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 4, true);
      view.setUint16(32, 4, true);
      view.setUint16(34, 16, true);
      writeStr(36, "data");
      view.setUint32(40, totalLen * 4, true);

      let offset = 44;
      for (let i = 0; i < leftChunks.length; i++) {
        const L = leftChunks[i];
        const R = rightChunks[i];
        for (let j = 0; j < L.length; j++) {
          const sL = Math.max(-1, Math.min(1, L[j]));
          const sR = Math.max(-1, Math.min(1, R[j]));
          view.setInt16(offset, sL < 0 ? sL * 0x8000 : sL * 0x7fff, true);
          view.setInt16(offset + 2, sR < 0 ? sR * 0x8000 : sR * 0x7fff, true);
          offset += 4;
        }
      }
      return new Blob([view], { type: "audio/wav" });
    }
  }

  window.PianoAudioEngine = PianoAudioEngine;
})();
