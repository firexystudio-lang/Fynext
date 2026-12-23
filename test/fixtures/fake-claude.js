'use strict';

// Stands in for the Claude Code program: checks its input and prints its stream format.
if (process.argv[2] === '-p') {
  const fs = require('fs');
  const args = process.argv.slice(2);
  // Stays open like the real program and answers one line at a time.
  let count = 0;
  const write = (value) => process.stdout.write(JSON.stringify(value) + '\n');
  require('readline').createInterface({ input: process.stdin }).on('line', (line) => {
    count += 1;
    const prompt = JSON.parse(line).message.content.at(-1).text;
    if (prompt.includes('GIRIS-YOK')) {
      write({ type: 'result', is_error: true, result: 'Not logged in · Please run /login' });
      process.exitCode = 1;
      return;
    }
    if (prompt.includes('BEKLE')) return;
    const report = JSON.stringify({
      key: Boolean(process.env.ANTHROPIC_API_KEY),
      tools: args[args.indexOf('--tools') + 1],
      model: args[args.indexOf('--model') + 1],
      system: fs.readFileSync(args[args.indexOf('--system-prompt-file') + 1], 'utf8').includes('fs_read')
    });
    const text = prompt.includes('SAY') ? JSON.stringify({ pid: process.pid, count, prompt })
      : prompt.includes('TEMIZ') ? 'Bakıyorum.\n<fynext_call name="fs_read">{"path":"a.js"}</fynext_call>'
        : prompt.includes('OKU') ? 'Bakıyorum.\n<fynext_call name="fs_read">{"path":"a}</fynext_call>.js"}</fynext_call>\nuydurma sonuç'
          : report;
    for (const part of text.match(/[\s\S]{1,5}/g)) {
      write({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: part } } });
    }
    write({ type: 'result', is_error: false, result: text, usage: { input_tokens: 3, cache_read_input_tokens: 4, output_tokens: 5 }, stop_reason: 'end_turn' });
    if (prompt.includes('KAPAN')) setTimeout(() => process.exit(0), 20);
  });
}
