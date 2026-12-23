'use strict';

const fs = require('fs');
const path = require('path');

const MAX_ENTRIES = 500;

function loadInputHistory(filePath) {
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(data) ? data.filter((entry) => typeof entry === 'string').slice(-MAX_ENTRIES) : [];
  } catch (_) {
    return [];
  }
}

/** Re-read before writing so two open terminals do not erase each other's entries. */
function appendInputHistory(filePath, entry) {
  const text = String(entry || '');
  if (!text.trim() || text.length > 10000 || /^\/(?:api-?key|key)\b/i.test(text)) return;
  const entries = loadInputHistory(filePath).filter((item) => item !== text);
  entries.push(text);
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const temporary = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(entries.slice(-MAX_ENTRIES)), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(temporary, filePath);
  } catch (_) {
    /* history is a convenience */
  }
}

module.exports = { loadInputHistory, appendInputHistory };
