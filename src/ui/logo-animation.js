'use strict';

/**
 * The logo builds itself: letters and digits drift in from both sides, slow
 * down, and light up as the blocks of the word. Now and then they drift apart
 * and come back. Everything is computed from the time, so nothing is stored.
 */
const TIMING = { in: 3400, hold: 14000, out: 2600, gap: 300 };
const CYCLE = TIMING.in + TIMING.hold + TIMING.out + TIMING.gap;
const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const FLIGHT = 0.52; // Share of the time that one character is on its way.
const LANDING = 0.1; // Share in which a new block glows and cools down.

/** A stable pseudo-random number from 0 to 1. */
function noise(a, b, c) {
  let h = Math.imul(a + 1, 374761393) ^ Math.imul(b + 1, 668265263) ^ Math.imul(c + 1, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const clamp = (value) => Math.max(0, Math.min(1, value));
/** Starts and stops without a jerk. */
const smooth = (t) => t * t * t * (t * (t * 6 - 15) + 10);

function phaseAt(clock) {
  let time = clock % CYCLE;
  const round = Math.floor(clock / CYCLE);
  for (const kind of ['in', 'hold', 'out', 'gap']) {
    if (time < TIMING[kind]) return { kind, progress: time / TIMING[kind], time, round };
    time -= TIMING[kind];
  }
  return { kind: 'hold', progress: 0, time: 0, round };
}

/**
 * One frame as rows of cells: null, or { char, x, y, alpha, glow }. x and y say
 * which cell of the logo this is, so it keeps its colour on the way; alpha is
 * how visible it is, and glow how much it still shines after landing.
 */
function logoFrame(art, stageWidth, offset, phase) {
  const rows = art.map(() => new Array(stageWidth).fill(null));
  if (phase.kind === 'gap') return rows;
  // Drifting apart is the same path, walked backwards.
  const progress = phase.kind === 'in' ? phase.progress : phase.kind === 'out' ? 1 - phase.progress : 1;
  const width = Math.max(1, ...art.map((line) => line.length));
  art.forEach((line, y) => Array.from(line).forEach((char, x) => {
    if (char === ' ') return;
    const target = offset + x;
    if (target >= stageWidth) return;
    // A wave from the middle to the edges, a little uneven, instead of pure chance.
    const middle = Math.abs(x / width - 0.5) * 2;
    const delay = (middle * 0.6 + noise(x, y, phase.round) * 0.4) * (1 - FLIGHT - LANDING);
    const local = clamp((progress - delay) / FLIGHT);
    if (local >= 1) {
      const cooled = clamp((progress - delay - FLIGHT) / LANDING);
      rows[y][target] = { char, x, y, alpha: 1, glow: 1 - smooth(cooled), settled: true };
      return;
    }
    if (local <= 0) return;
    // Mostly from the nearer side, so few characters have to cross the word.
    const fromLeft = noise(y, x, phase.round + 7) < (x < width / 2 ? 0.85 : 0.15);
    const distance = 14 + noise(x + y, x, phase.round + 3) * 26;
    const left = 1 - smooth(local);
    const column = Math.round(target + (fromLeft ? -distance : distance) * left);
    const row = Math.round(y + (noise(x, y, phase.round + 11) - 0.5) * art.length * 0.9 * left);
    if (column < 0 || column >= stageWidth || row < 0 || row >= rows.length) return;
    const alpha = smooth(clamp(local * 1.7)) * 0.9;
    const present = rows[row][column];
    // Finished blocks stay in front; among moving characters the clearest wins.
    if (present && (present.settled || present.alpha >= alpha)) return;
    // Each character changes at its own moment, and rests before it lands.
    const step = local > 0.86 ? 99 : Math.floor(phase.time / 190 + noise(y, x, 5));
    rows[row][column] = { char: GLYPHS[Math.floor(noise(x, y, step + 20) * GLYPHS.length)], x, y, alpha, glow: 0, settled: false };
  }));
  return rows;
}

module.exports = { TIMING, CYCLE, phaseAt, logoFrame };
