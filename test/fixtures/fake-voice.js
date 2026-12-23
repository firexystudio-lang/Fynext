'use strict';

// Stands in for microphone and recognition: one spoken line per 100 ms block.
if (process.argv[2] === 'mic') {
  let sent = 0;
  setInterval(() => { process.stdout.write(Buffer.alloc(3200, sent)); sent += 1; }, 60);
} else if (process.argv[2] === 'serve' && process.send) {
  const lines = ['[Müzik]', 'Merhaba dünya.'];
  process.stdin.on('data', () => {
    if (lines.length) process.send({ type: 'text', text: lines.shift() });
  });
  process.on('disconnect', () => process.exit(0));
  process.send({ type: 'ready' });
}
