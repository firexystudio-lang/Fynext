'use strict';

/**
 * Small movements for the terminal. They only change colours, never where a
 * character stands, so text stays readable and nothing jumps.
 */
const { C, colorToRgb } = require('./theme');

const SGR = /\x1b\[[0-9;?]*[ -/]*[@-~]/y;
const clamp = (value) => Math.max(0, Math.min(1, value));
const ease = (t) => 1 - (1 - clamp(t)) ** 3;
const mix = (from, to, amount) => from.map((channel, index) => Math.round(channel + (to[index] - channel) * clamp(amount)));
const paint = (rgb) => `\x1b[38;2;${rgb.join(';')}m`;
const rgbOf = (color) => colorToRgb(color, [200, 200, 200]);
const ground = () => colorToRgb(C.bgDark.replace('[48;', '[38;'), [28, 28, 28]);
/** The strongest colour that stands out on this theme. */
const spark = () => (ground()[0] > 128 ? [40, 40, 40] : [255, 255, 255]);

/** Walk over a styled line: `visit(char, column, colour)` returns a new colour or null. */
function recolor(line, visit) {
  let out = '';
  let color = rgbOf(C.text);
  let sent = null; // The colour the terminal has, when it is not the line's own.
  let column = 0;
  let index = 0;
  while (index < line.length) {
    if (line[index] === '\x1b') {
      SGR.lastIndex = index;
      const match = SGR.exec(line);
      if (match) {
        const code = match[0];
        if (/^\x1b\[(?:0|39)?m$/.test(code)) color = rgbOf(C.text);
        else if (/38;[25];/.test(code)) color = colorToRgb(code, color);
        out += code;
        sent = null;
        index += code.length;
        continue;
      }
    }
    const char = String.fromCodePoint(line.codePointAt(index));
    const wanted = char === ' ' ? null : visit(char, column, color);
    const next = wanted ? paint(wanted) : null;
    if (next && next !== sent) {
      out += next;
      sent = next;
    } else if (!next && sent && char !== ' ') {
      out += paint(color);
      sent = null;
    }
    out += char;
    column += 1;
    index += char.length;
  }
  return out;
}

/** A line that is still appearing: alpha 0 is the background, 1 is finished. */
function fade(line, alpha) {
  if (alpha >= 1) return line;
  const back = ground();
  return recolor(line, (_char, _column, color) => mix(back, color, alpha));
}

/** Text that is being written comes in softly at its end. */
function softEnd(line, length = 9) {
  const total = Array.from(line.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')).length;
  const back = ground();
  return recolor(line, (_char, column, color) => {
    const left = total - column;
    return left > length ? null : mix(back, color, 0.35 + 0.65 * ((left - 1) / length));
  });
}

/** A light that travels around the frame of a box. */
function orbit(lines, left, width, head, color) {
  const height = lines.length;
  const around = 2 * width + 2 * (height - 2);
  const tail = Math.min(26, around / 3);
  const light = rgbOf(color);
  return lines.map((line, row) => recolor(line, (char, column, base) => {
    if (!'─│╭╮╰╯'.includes(char)) return null;
    const x = column - left;
    if (x < 0 || x >= width) return null;
    const top = row === 0;
    const bottom = row === height - 1;
    if (!top && !bottom && x !== 0 && x !== width - 1) return null;
    const place = top ? x : bottom ? width + height - 2 + (width - 1 - x) : x === 0 ? around - row : width + row - 1;
    const behind = (((head - place) % around) + around) % around;
    const ahead = around - behind;
    const strength = behind < tail ? (1 - behind / tail) ** 1.6 : ahead < 3 ? (1 - ahead / 3) * 0.7 : 0;
    return strength > 0.02 ? mix(base, light, strength) : null;
  }));
}

/** From a flash back to the normal colour. */
function flash(color, age, duration = 700, strength = 0.85) {
  const left = 1 - ease(age / duration);
  return left <= 0.02 ? color : paint(mix(rgbOf(color), spark(), left * strength));
}

/** Slow breathing between two colours. */
function breathe(from, to, time, period = 1800) {
  return paint(mix(rgbOf(from), rgbOf(to), 0.5 - 0.5 * Math.cos((time / period) * 2 * Math.PI)));
}

module.exports = { recolor, fade, softEnd, orbit, flash, breathe, ease };
