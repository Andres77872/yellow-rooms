// White keys count up from C2. A short, unresolved response, followed by
// a long empty measure. Both the action and the strings use the room clock.
const score = [
  [0, 14],
  [0.63, 18],
  [1.46, 17],
  [2.22, 10],
  [3.82, 14],
  [4.54, 21],
  [6.1, 16],
  [6.87, 17],
  [8.43, 7],
]
const white = [0, 2, 4, 5, 7, 9, 11]
export function pianoNote(time, phase = 0) {
  const t = (time + phase) % 26
  const i = score.findLastIndex(([start]) => t >= start)
  if (i < 0) return null
  const [start, key] = score[i],
    age = t - start
  if (age > 0.54) return null
  const semitones = 12 * Math.floor(key / 7) + white[key % 7]
  return { age, key, frequency: 65.4064 * 2 ** (semitones / 12), start: Math.round((time - age) * 1000) }
}
