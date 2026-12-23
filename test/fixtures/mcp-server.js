'use strict';

// A tiny MCP server for the tests: newline-delimited JSON-RPC over stdio.
// `node --test` also loads this file, so it only serves when asked to.
if (process.argv[2] !== 'serve') return;
const readline = require('node:readline');

const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
console.log('log line that is not JSON');
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line);
  if (method === 'initialize') send({ id, result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} } } });
  else if (method === 'tools/list') {
    if (!params.cursor) {
      send({ id, result: { nextCursor: 'more', tools: [{ name: 'echo', description: 'Echo a text', inputSchema: {
        type: 'object', additionalProperties: false, required: ['text'],
        properties: { text: { type: ['string', 'null'], description: 'Text' } } } }] } });
    } else send({ id, result: { tools: [{ name: 'fail' }, { name: 'slow' }] } });
  } else if (method === 'tools/call') {
    if (params.name === 'echo') send({ id, result: { content: [{ type: 'text', text: `echo: ${params.arguments.text}` }] } });
    else if (params.name === 'fail') send({ id, result: { isError: true, content: [{ type: 'text', text: 'it broke' }] } });
  }
});
