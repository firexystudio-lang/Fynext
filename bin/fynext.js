#!/usr/bin/env node
'use strict';

const { main } = require('../src/cli/main');

main().catch((err) => {
  try {
    if (process.stdout.isTTY) process.stdout.write('\x1b[?25h\x1b[?2004l\x1b[?1049l');
  } catch (_) {
    /* yoksay */
  }
  const message = err && err.message ? err.message : String(err);
  process.stderr.write(`fynext: ${process.env.FYNEXT_DEBUG && err && err.stack ? err.stack : message}\n`);
  process.exit(1);
});
