'use strict';

function fold(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[ıİ]/g, 'i').toLowerCase();
}

/** Higher is better; -1 when the characters of the query do not appear in order. */
function score(query, value) {
  const needle = fold(query).replace(/\s+/g, '');
  const text = fold(value);
  if (!needle) return 0;
  const direct = text.indexOf(needle);
  if (direct >= 0) {
    const name = text.slice(text.lastIndexOf('/') + 1);
    const boundary = direct === 0 || /[\s/._-]/.test(text[direct - 1]);
    return 1000 - text.length + (boundary ? 200 : 0) + (name.startsWith(needle) ? 300 : 0) + (text === needle ? 500 : 0);
  }
  let position = -1;
  let total = 0;
  for (const ch of needle) {
    const next = text.indexOf(ch, position + 1);
    if (next < 0) return -1;
    total += next === position + 1 ? 8 : /[\s/._-]/.test(text[next - 1] || '/') ? 6 : 1;
    position = next;
  }
  return total - text.length / 100;
}

function fuzzyFilter(query, items, textOf = (item) => item) {
  if (!String(query || '').trim()) return items.slice();
  return items
    .map((item, index) => ({ item, index, value: score(query, textOf(item)) }))
    .filter((entry) => entry.value >= 0)
    .sort((a, b) => b.value - a.value || a.index - b.index)
    .map((entry) => entry.item);
}

module.exports = { fuzzyFilter, score };
