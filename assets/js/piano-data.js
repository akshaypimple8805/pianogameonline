(() => {
  "use strict";

  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const BLACK_PC = new Set([1, 3, 6, 8, 10]);

  function midiToName(midi) {
    const pc = midi % 12;
    const oct = Math.floor(midi / 12) - 1;
    return `${NOTE_NAMES[pc]}${oct}`;
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  // Ergonomic 2.5-octave QWERTY Piano Map anchored at Base C (default Base MIDI = 48 / C3):
  // Offset 0..11 (Octave 1): Z S X D C V G B H N J M
  // Offset 12..28 (Octave 2+): Q 2 W 3 E R 5 T 6 Y 7 U I 9 O 0 P
  const QWERTY_OFFSETS = {
    z: 0, s: 1, x: 2, d: 3, c: 4, v: 5, g: 6, b: 7, h: 8, n: 9, j: 10, m: 11,
    q: 12, "2": 13, w: 14, "3": 15, e: 16, r: 17, "5": 18, t: 19, "6": 20, y: 21, "7": 22, u: 23,
    i: 24, "9": 25, o: 26, "0": 27, p: 28, "[": 29, "=": 30, "]": 31
  };

  const OFFSET_TO_KEY = {};
  Object.entries(QWERTY_OFFSETS).forEach(([k, off]) => {
    OFFSET_TO_KEY[off] = k.toUpperCase();
  });

  // Public-domain classic melodies: [midi, beats]
  const SONGS = [
    {
      id: "ode_to_joy",
      title: "Ode to Joy (Beethoven)",
      level: "Beginner",
      bpm: 108,
      notes: [
        [64,1],[64,1],[65,1],[67,1],[67,1],[65,1],[64,1],[62,1],
        [60,1],[60,1],[62,1],[64,1],[64,1.5],[62,0.5],[62,2],
        [64,1],[64,1],[65,1],[67,1],[67,1],[65,1],[64,1],[62,1],
        [60,1],[60,1],[62,1],[64,1],[62,1.5],[60,0.5],[60,2]
      ]
    },
    {
      id: "happy_birthday",
      title: "Happy Birthday",
      level: "Beginner",
      bpm: 105,
      notes: [
        [60,0.75],[60,0.25],[62,1],[60,1],[65,1],[64,2],
        [60,0.75],[60,0.25],[62,1],[60,1],[67,1],[65,2],
        [60,0.75],[60,0.25],[72,1],[69,1],[65,1],[64,1],[62,1],
        [70,0.75],[70,0.25],[69,1],[65,1],[67,1],[65,2]
      ]
    },
    {
      id: "twinkle",
      title: "Twinkle, Twinkle, Little Star",
      level: "Beginner",
      bpm: 100,
      notes: [
        [60,1],[60,1],[67,1],[67,1],[69,1],[69,1],[67,2],
        [65,1],[65,1],[64,1],[64,1],[62,1],[62,1],[60,2],
        [67,1],[67,1],[65,1],[65,1],[64,1],[64,1],[62,2],
        [67,1],[67,1],[65,1],[65,1],[64,1],[64,1],[62,2],
        [60,1],[60,1],[67,1],[67,1],[69,1],[69,1],[67,2]
      ]
    },
    {
      id: "jingle_bells",
      title: "Jingle Bells",
      level: "Beginner",
      bpm: 120,
      notes: [
        [64,1],[64,1],[64,2],[64,1],[64,1],[64,2],
        [64,1],[67,1],[60,1.5],[62,0.5],[64,4],
        [65,1],[65,1],[65,1.5],[65,0.5],[65,1],[64,1],[64,1],[64,0.5],[64,0.5],
        [64,1],[62,1],[62,1],[64,1],[62,2],[67,2]
      ]
    },
    {
      id: "fur_elise",
      title: "Für Elise Intro (Beethoven)",
      level: "Intermediate",
      bpm: 118,
      notes: [
        [76,0.5],[75,0.5],[76,0.5],[75,0.5],[76,0.5],[71,0.5],[74,0.5],[72,0.5],[69,1.5],
        [60,0.5],[64,0.5],[69,0.5],[71,1.5],[64,0.5],[68,0.5],[71,0.5],[72,1.5],
        [64,0.5],[76,0.5],[75,0.5],[76,0.5],[75,0.5],[76,0.5],[71,0.5],[74,0.5],[72,0.5],[69,1.5]
      ]
    },
    {
      id: "canon_in_d",
      title: "Canon in D Theme (Pachelbel)",
      level: "Intermediate",
      bpm: 92,
      notes: [
        [66,1],[64,1],[62,1],[61,1],[59,1],[57,1],[59,1],[61,1],
        [62,0.5],[66,0.5],[69,0.5],[67,0.5],[66,0.5],[62,0.5],[66,0.5],[64,0.5],
        [62,0.5],[59,0.5],[62,0.5],[69,0.5],[67,0.5],[71,0.5],[69,0.5],[67,0.5],[66,1]
      ]
    },
    {
      id: "greensleeves",
      title: "Greensleeves",
      level: "Intermediate",
      bpm: 100,
      notes: [
        [69,1],[72,2],[74,1],[76,1.5],[77,0.5],[76,1],[74,2],[71,1],[67,1.5],[69,0.5],[71,1],
        [72,2],[69,1],[69,1.5],[68,0.5],[69,1],[71,2],[68,1],[64,2]
      ]
    },
    {
      id: "silent_night",
      title: "Silent Night",
      level: "Beginner",
      bpm: 84,
      notes: [
        [67,1.5],[69,0.5],[67,1],[64,3],[67,1.5],[69,0.5],[67,1],[64,3],
        [74,2],[74,1],[71,3],[72,2],[72,1],[67,3]
      ]
    }
  ];

  const CHORD_TYPES = {
    major: { label: "Major", intervals: [0, 4, 7] },
    minor: { label: "Minor", intervals: [0, 3, 7] },
    "7": { label: "Dominant 7th", intervals: [0, 4, 7, 10] },
    maj7: { label: "Major 7th", intervals: [0, 4, 7, 11] },
    m7: { label: "Minor 7th", intervals: [0, 3, 7, 10] },
    sus4: { label: "Sus4", intervals: [0, 5, 7] },
    sus2: { label: "Sus2", intervals: [0, 2, 7] },
    dim: { label: "Diminished", intervals: [0, 3, 6] },
    aug: { label: "Augmented", intervals: [0, 4, 8] }
  };

  const SCALES = {
    none: { label: "None", intervals: [] },
    major: { label: "Major Scale", intervals: [0, 2, 4, 5, 7, 9, 11] },
    minor: { label: "Natural Minor", intervals: [0, 2, 3, 5, 7, 8, 10] },
    pent_maj: { label: "Major Pentatonic", intervals: [0, 2, 4, 7, 9] },
    pent_min: { label: "Minor Pentatonic", intervals: [0, 3, 5, 7, 10] },
    blues: { label: "Blues Scale", intervals: [0, 3, 5, 6, 7, 10] }
  };

  function identifyChord(midis) {
    if (!midis || midis.length < 3) return null;
    const pcs = Array.from(new Set(midis.map((m) => ((m % 12) + 12) % 12)));
    for (const root of pcs) {
      const rel = pcs.map((p) => (p - root + 12) % 12).sort((a, b) => a - b);
      for (const [, info] of Object.entries(CHORD_TYPES)) {
        if (info.intervals.length === rel.length && info.intervals.every((v, i) => v === rel[i])) {
          return `${NOTE_NAMES[root]} ${info.label}`;
        }
      }
    }
    return null;
  }

  // Diatonic staff step from C0 (white notes only: C=0, D=1, E=2, F=3, G=4, A=5, B=6)
  const PC_TO_DIATONIC = {
    0: [0, false], 1: [0, true], 2: [1, false], 3: [1, true], 4: [2, false],
    5: [3, false], 6: [3, true], 7: [4, false], 8: [4, true], 9: [5, false],
    10: [5, true], 11: [6, false]
  };

  function midiToStaffPos(midi) {
    const oct = Math.floor(midi / 12) - 1;
    const pc = ((midi % 12) + 12) % 12;
    const [step, isSharp] = PC_TO_DIATONIC[pc];
    return { diatonic: oct * 7 + step, isSharp, name: midiToName(midi) };
  }

  window.PIANO_DATA = {
    NOTE_NAMES,
    BLACK_PC,
    QWERTY_OFFSETS,
    OFFSET_TO_KEY,
    SONGS,
    CHORD_TYPES,
    SCALES,
    midiToName,
    midiToFreq,
    identifyChord,
    midiToStaffPos
  };
})();
