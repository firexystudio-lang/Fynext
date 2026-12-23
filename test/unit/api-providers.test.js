'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const apiProviders = require('../../src/ai/api-providers');
const credentialStore = require('../../src/ai/credential-store');
const llm = require('../../src/ai/llm');

function setEnv(t, name, value) {
  const previous = process.env[name];
  if (value == null) delete process.env[name];
  else process.env[name] = value;
  t.after(() => {
    if (previous == null) delete process.env[name];
    else process.env[name] = previous;
  });
}

function toolDefinition(name) {
  return {
    type: 'function',
    function: {
      name,
      description: 'Read a workspace file',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path']
      }
    }
  };
}

test('OpenAI-compatible APIs stream text and assemble native tool calls', async (t) => {
  setEnv(t, 'GROQ_API_KEY', 'test-groq-key');
  const originalFetch = global.fetch;
  let request;
  global.fetch = async (url, options) => {
    request = { url: String(url), options, body: JSON.parse(options.body) };
    return new Response([
      'data: {"choices":[{"delta":{"content":"Checking "}}]}',
      '',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call-1","function":{"name":"fs_read","arguments":"{\\"path\\":"}}]}}]}',
      '',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"README.md\\"}"}}]}}]}',
      '',
      'data: {"choices":[],"usage":{"prompt_tokens":8,"completion_tokens":3}}',
      '',
      'data: [DONE]',
      ''
    ].join('\n'), { status: 200 });
  };

  try {
    const deltas = [];
    const result = await llm.chat(
      {
        provider: 'groq',
        model: 'test-model',
        apiBaseUrl: 'https://api.test/v1',
        temperature: 0.4,
        maxNewTokens: 512,
        requestTimeoutSec: 1
      },
      [{ role: 'system', content: 'Use tools' }, { role: 'user', content: 'Read README' }],
      [toolDefinition('fs_read')],
      (delta) => deltas.push(delta),
      { forceTool: true }
    );

    assert.equal(request.url, 'https://api.test/v1/chat/completions');
    assert.equal(request.options.headers.Authorization, 'Bearer test-groq-key');
    assert.equal(request.body.tool_choice, 'required');
    assert.equal(request.body.temperature, 0.4);
    assert.deepEqual(deltas, ['Checking ']);
    assert.equal(result.content, 'Checking ');
    assert.equal(result.toolCalls.length, 1);
    assert.deepEqual(result.toolCalls[0], {
      id: 'call-1',
      name: 'fs_read',
      arguments: { path: 'README.md' }
    });
    assert.equal(result.stats.promptTokens, 8);
  } finally {
    global.fetch = originalFetch;
  }
});

test('Anthropic requests preserve tool-use history and decode streamed tool calls', async (t) => {
  setEnv(t, 'ANTHROPIC_API_KEY', 'test-anthropic-key');
  const originalFetch = global.fetch;
  let request;
  global.fetch = async (url, options) => {
    request = { url: String(url), options, body: JSON.parse(options.body) };
    return new Response([
      'data: {"type":"message_start","message":{"usage":{"input_tokens":11}}}',
      '',
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"tool-1","name":"fs_read","input":{}}}',
      '',
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"path\\":\\"README.md\\"}"}}',
      '',
      'data: {"type":"message_delta","usage":{"output_tokens":5}}',
      ''
    ].join('\n'), { status: 200 });
  };

  try {
    const result = await apiProviders.chat(
      { provider: 'anthropic', model: 'claude-test', apiBaseUrl: 'https://api.test/v1', maxNewTokens: 512 },
      [
        { role: 'system', content: 'System instructions' },
        { role: 'user', content: 'Read README' },
        {
          role: 'assistant',
          content: '',
          tool_calls: [{
            id: 'tool-0',
            function: { name: 'fs_read', arguments: { path: 'package.json' } }
          }]
        },
        { role: 'tool', tool_call_id: 'tool-0', tool_name: 'fs_read', content: 'package data' }
      ],
      [toolDefinition('fs_read')],
      null
    );

    assert.equal(request.url, 'https://api.test/v1/messages');
    assert.equal(request.options.headers['x-api-key'], 'test-anthropic-key');
    assert.equal(request.body.system, 'System instructions');
    assert.deepEqual(request.body.messages[1].content, [{
      type: 'tool_use',
      id: 'tool-0',
      name: 'fs_read',
      input: { path: 'package.json' }
    }]);
    assert.deepEqual(request.body.messages[2].content, [{
      type: 'tool_result',
      tool_use_id: 'tool-0',
      content: 'package data'
    }]);
    assert.deepEqual(result.toolCalls[0].arguments, { path: 'README.md' });
    assert.equal(result.stats.promptTokens, 11);
    assert.equal(result.stats.outputTokens, 5);
  } finally {
    global.fetch = originalFetch;
  }
});

test('Gemini uses its API key header and maps function calls to Fynext tools', async (t) => {
  setEnv(t, 'GEMINI_API_KEY', 'test-gemini-key');
  const originalFetch = global.fetch;
  let request;
  global.fetch = async (url, options) => {
    request = { url: String(url), options, body: JSON.parse(options.body) };
    return new Response([
      'data: {"candidates":[{"content":{"parts":[{"functionCall":{"name":"fs_read","args":{"path":"README.md"}}}]}}],"usageMetadata":{"promptTokenCount":9,"candidatesTokenCount":2}}',
      ''
    ].join('\n'), { status: 200 });
  };

  try {
    const result = await llm.chat(
      {
        provider: 'gemini',
        model: 'gemini-test',
        apiBaseUrl: 'https://api.test/v1beta',
        temperature: 0.2,
        maxNewTokens: 512,
        requestTimeoutSec: 1
      },
      [
        { role: 'system', content: 'Use tools' },
        { role: 'user', content: 'Read README' },
        {
          role: 'assistant',
          content: '',
          tool_calls: [{
            id: 'gemini_0',
            function: { name: 'fs_read', arguments: { path: 'package.json' } }
          }]
        },
        { role: 'tool', tool_name: 'fs_read', content: 'package data' }
      ],
      [toolDefinition('fs_read')],
      null
    );

    assert.equal(request.url, 'https://api.test/v1beta/models/gemini-test:streamGenerateContent?alt=sse');
    assert.equal(request.options.headers['x-goog-api-key'], 'test-gemini-key');
    assert.deepEqual(request.body.contents[1].parts[0].functionCall, {
      name: 'fs_read',
      args: { path: 'package.json' }
    });
    assert.deepEqual(request.body.contents[2].parts[0].functionResponse, {
      name: 'fs_read',
      response: { result: 'package data' }
    });
    assert.equal(result.toolCalls[0].name, 'fs_read');
    assert.deepEqual(result.toolCalls[0].arguments, { path: 'README.md' });
    assert.equal(result.stats.promptTokens, 9);
  } finally {
    global.fetch = originalFetch;
  }
});

test('all configured providers expose their API model catalog', async (t) => {
  const originalFetch = global.fetch;
  const providerIds = Object.keys(apiProviders.PROVIDERS).filter((id) => !apiProviders.PROVIDERS[id].noKey);
  for (const id of providerIds) {
    setEnv(t, apiProviders.PROVIDERS[id].keyEnv, `key-for-${id}`);
  }
  global.fetch = async (url) => {
    const isGemini = String(url).includes('/v1beta/models');
    return new Response(JSON.stringify(isGemini
      ? { models: [{ name: 'models/gemini-test', supportedGenerationMethods: ['generateContent'] }] }
      : { data: [{ id: `${providerIds.find((id) => String(url).includes(apiProviders.PROVIDERS[id].baseUrl))}-test-model` }] }
    ), { status: 200 });
  };

  try {
    for (const id of providerIds) {
      const models = await apiProviders.listModels({ provider: id });
      assert.equal(models.length, 1, `${id} should return one model`);
      assert.ok(models[0].endsWith('test-model') || models[0] === 'gemini-test');
    }
  } finally {
    global.fetch = originalFetch;
  }
});

test('API keys can be retrieved from the secure credential store', async (t) => {
  setEnv(t, 'OPENAI_API_KEY', null);
  setEnv(t, 'FYNEXT_API_KEY', null);
  const originalGet = credentialStore.getApiKey;
  const originalSet = credentialStore.setApiKey;
  let saved;
  credentialStore.getApiKey = () => saved || null;
  credentialStore.setApiKey = (_provider, value) => { saved = value; };
  t.after(() => {
    credentialStore.getApiKey = originalGet;
    credentialStore.setApiKey = originalSet;
  });

  apiProviders.setApiKey('openai', '  test-secret  ');
  assert.equal(await apiProviders.apiKey({ provider: 'openai' }), 'test-secret');
});

test('missing provider API keys show the terminal command to add one', async (t) => {
  setEnv(t, 'OPENAI_API_KEY', null);
  setEnv(t, 'FYNEXT_API_KEY', null);
  const originalGet = credentialStore.getApiKey;
  credentialStore.getApiKey = () => null;
  t.after(() => { credentialStore.getApiKey = originalGet; });
  await assert.rejects(
    apiProviders.apiKey({ provider: 'openai' }),
    /Add it with \/apikey openai/
  );
});

test('API mode reports tool support without contacting Ollama', async () => {
  const originalFetch = global.fetch;
  global.fetch = () => {
    throw new Error('API mode must not contact Ollama');
  };
  try {
    assert.equal(await llm.modelSupportsTools({ provider: 'openai' }), true);
    assert.equal(await llm.warmup({ provider: 'openai' }), false);
  } finally {
    global.fetch = originalFetch;
  }
});
