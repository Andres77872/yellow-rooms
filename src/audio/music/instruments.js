// Zero-based General MIDI programs. The PA approximates these timbres with
// two FM operators and a short strike. No recordings or soundfonts are used.
// Ratio is the modulator/carrier frequency ratio. Attack and decay use seconds.
export const INSTRUMENTS = {
  keys:    { program: 4,  name: 'Electric piano',   ratio: 1,    depth: 1.6,  attack: 0.008, decay: 2.1 },
  celesta: { program: 8,  name: 'Celesta',          ratio: 3,    depth: 1.1,  attack: 0.006, decay: 1.2 },
  box:     { program: 10, name: 'Music box',        ratio: 5.02, depth: 1.8,  attack: 0.004, decay: 0.75 },
  vibes:   { program: 11, name: 'Vibraphone',       ratio: 4,    depth: 0.75, attack: 0.018, decay: 2.8 },
  wood:    { program: 12, name: 'Marimba',          ratio: 4,    depth: 2.6,  attack: 0.005, decay: 0.32 },
  bells:   { program: 14, name: 'Tubular bells',    ratio: 1.41, depth: 1.4,  attack: 0.022, decay: 2.3 },
  organ:   { program: 19, name: 'Church organ',     ratio: 2,    depth: 1.3,  attack: 0.15,  decay: 6 },
  harp:    { program: 46, name: 'Orchestral harp',  ratio: 2,    depth: 2.4,  attack: 0.012, decay: 1.05 },
  strings: { program: 49, name: 'Slow strings',     ratio: 1,    depth: 1.9,  attack: 0.48,  decay: 4.5 },
  pad:     { program: 89, name: 'Warm pad',         ratio: 1,    depth: 0.65, attack: 0.84,  decay: 7 },
}

export const PROGRAMS = new Map(Object.values(INSTRUMENTS).map((patch) => [patch.program, patch]))
