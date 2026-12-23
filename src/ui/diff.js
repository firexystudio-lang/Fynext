'use strict';

const MAX_CELLS = 4000000;

function splitLines(value) {
  const text = Buffer.isBuffer(value) ? value.toString('utf8') : String(value == null ? '' : value);
  if (!text) return [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function isBinary(value) {
  if (!value) return false;
  return Buffer.isBuffer(value) ? value.subarray(0, 8000).includes(0) : String(value).slice(0, 8000).includes('\0');
}

/** Longest-common-subsequence edit script between two line arrays. */
function editScript(before, after) {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  let endBefore = before.length;
  let endAfter = after.length;
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore -= 1;
    endAfter -= 1;
  }
  const rows = [];
  for (let i = 0; i < start; i += 1) rows.push({ type: ' ', oldNo: i + 1, newNo: i + 1, text: before[i] });

  const n = endBefore - start;
  const m = endAfter - start;
  if (n && m && n * m <= MAX_CELLS) {
    const width = m + 1;
    const table = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        table[i * width + j] = before[start + i] === after[start + j]
          ? table[(i + 1) * width + j + 1] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && before[start + i] === after[start + j]) {
        rows.push({ type: ' ', oldNo: start + i + 1, newNo: start + j + 1, text: before[start + i] });
        i += 1;
        j += 1;
      } else if (i < n && (j >= m || table[(i + 1) * width + j] >= table[i * width + j + 1])) {
        rows.push({ type: '-', oldNo: start + i + 1, newNo: null, text: before[start + i] });
        i += 1;
      } else {
        rows.push({ type: '+', oldNo: null, newNo: start + j + 1, text: after[start + j] });
        j += 1;
      }
    }
  } else {
    for (let i = start; i < endBefore; i += 1) rows.push({ type: '-', oldNo: i + 1, newNo: null, text: before[i] });
    for (let j = start; j < endAfter; j += 1) rows.push({ type: '+', oldNo: null, newNo: j + 1, text: after[j] });
  }
  for (let k = 0; endBefore + k < before.length; k += 1) {
    rows.push({ type: ' ', oldNo: endBefore + k + 1, newNo: endAfter + k + 1, text: before[endBefore + k] });
  }
  return rows;
}

/** Changed lines with surrounding context; skipped regions become gap rows. */
function structuredDiff(before, after, context = 2) {
  if (isBinary(before) || isBinary(after)) {
    return { rows: [{ type: 'gap', text: 'Binary file changed' }], added: 0, removed: 0 };
  }
  const script = editScript(splitLines(before), splitLines(after));
  const keep = new Uint8Array(script.length);
  let added = 0;
  let removed = 0;
  script.forEach((row, index) => {
    if (row.type === ' ') return;
    if (row.type === '+') added += 1;
    else removed += 1;
    const from = Math.max(0, index - context);
    const to = Math.min(script.length - 1, index + context);
    for (let k = from; k <= to; k += 1) keep[k] = 1;
  });
  const rows = [];
  let skipped = false;
  script.forEach((row, index) => {
    if (!keep[index]) {
      skipped = true;
      return;
    }
    if (skipped && rows.length) rows.push({ type: 'gap', text: '⋯' });
    skipped = false;
    rows.push(row);
  });
  return { rows, added, removed };
}

module.exports = { structuredDiff, splitLines };
