'use strict';

const PROVIDERS = {
  openai: {
    label: 'OpenAI',
    kind: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    keyEnv: 'OPENAI_API_KEY',
    defaultModel: 'gpt-6-luna',
    preferred: [/^gpt-6-luna$/, /^gpt-[\d.]+-luna$/, /^gpt-[\d.]+-mini$/, /^gpt-4o-mini$/, /^gpt-\d[\d.]*$/],
    context: 128000
  },
  anthropic: {
    label: 'Anthropic Claude',
    kind: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    keyEnv: 'ANTHROPIC_API_KEY',
    defaultModel: 'claude-haiku-5-5',
    preferred: [/^claude-haiku-\d/, /^claude-sonnet-\d/, /^claude-/],
    context: 200000
  },
  gemini: {
    label: 'Google Gemini',
    kind: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    keyEnv: 'GEMINI_API_KEY',
    defaultModel: 'gemini-flash-latest',
    preferred: [/^gemini-flash-latest$/, /^gemini-[\d.]+-flash$/, /^gemini-[\d.]+-flash/],
    context: 1000000
  },
  groq: {
    label: 'Groq',
    kind: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    keyEnv: 'GROQ_API_KEY',
    defaultModel: 'openai/gpt-oss-120b',
    preferred: [/gpt-oss-120b/, /qwen/, /llama/],
    context: 131072
  },
  deepseek: {
    label: 'DeepSeek',
    kind: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    keyEnv: 'DEEPSEEK_API_KEY',
    defaultModel: 'deepseek-chat',
    preferred: [/^deepseek-chat$/, /^deepseek-.*flash/, /^deepseek-/],
    context: 128000
  },
  mistral: {
    label: 'Mistral',
    kind: 'openai',
    baseUrl: 'https://api.mistral.ai/v1',
    keyEnv: 'MISTRAL_API_KEY',
    defaultModel: 'mistral-small-latest',
    preferred: [/^mistral-small-latest$/, /^devstral.*latest$/, /^mistral-.*latest$/],
    context: 128000
  },
  xai: {
    label: 'xAI Grok',
    kind: 'openai',
    baseUrl: 'https://api.x.ai/v1',
    keyEnv: 'XAI_API_KEY',
    defaultModel: 'grok-4.7',
    preferred: [/^grok-[\d.]+$/, /^grok-[\d.]+/, /^grok-/],
    context: 256000
  },
  openrouter: {
    label: 'OpenRouter',
    kind: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyEnv: 'OPENROUTER_API_KEY',
    defaultModel: 'openrouter/auto',
    preferred: [/^openrouter\/auto$/],
    context: 128000
  },
  // Runs the installed Claude Code program, which has its own login.
  'claude-code': {
    label: 'Claude Code',
    kind: 'claude-code',
    noKey: true,
    defaultModel: 'sonnet',
    preferred: [/^sonnet$/],
    context: 200000
  }
};
const claudeCode = require('./claude-code');
const credentialStore = require('./credential-store');
const { loadImages } = require('./images');

function getProvider(name) {
  return PROVIDERS[String(name || '').toLowerCase()] || null;
}

async function apiKey(cfg) {
  const provider = getProvider(cfg.provider);
  if (!provider) throw new Error(`Unknown API provider: ${cfg.provider}`);
  const key = process.env[provider.keyEnv] ||
    process.env.FYNEXT_API_KEY ||
    credentialStore.getApiKey(cfg.provider);
  if (!key) {
    throw new Error(
      `${provider.label} API key is missing. Add it with /apikey ${cfg.provider}.`
    );
  }
  if (provider.kind === 'anthropic' && /^sk-ant-oat/i.test(key)) {
    throw new Error('The saved key is a Claude subscription token, which does not work as an API key. Type /engine claude-code to use your Claude plan, and /apikey remove anthropic to delete the saved token.');
  }
  return key;
}

function hasApiKey(providerId, includeGeneric = false) {
  const provider = getProvider(providerId);
  if (!provider) throw new Error(`Unknown API provider: ${providerId}`);
  if (provider.noKey) return Boolean(claudeCode.findClaude());
  return Boolean(
    process.env[provider.keyEnv] ||
    (includeGeneric && process.env.FYNEXT_API_KEY) ||
    credentialStore.getApiKey(providerId)
  );
}

function setApiKey(providerId, key) {
  const provider = getProvider(providerId);
  if (!provider) throw new Error(`Unknown API provider: ${providerId}`);
  const value = String(key || '').trim();
  if (!value) throw new Error('API key cannot be empty.');
  if (provider.noKey) throw new Error(claudeCode.LOGIN_HELP);
  if (/^sk-ant-oat/i.test(value)) {
    throw new Error(`This is a Claude subscription token, not an API key, so it was not saved. Use /engine claude-code instead. ${claudeCode.LOGIN_HELP}`);
  }
  credentialStore.setApiKey(providerId, value);
}

function removeApiKey(providerId) {
  const provider = getProvider(providerId);
  if (!provider) throw new Error(`Unknown API provider: ${providerId}`);
  return credentialStore.removeApiKey(providerId);
}

function baseUrl(cfg, provider) {
  return String(cfg.apiBaseUrl || provider.baseUrl).replace(/\/+$/, '');
}

function toolName(tool) {
  return tool && tool.function ? tool.function.name : tool && tool.name;
}

function toolSchema(tool) {
  const fn = tool.function || tool;
  return fn.parameters || { type: 'object', properties: {} };
}

function normalizeToolArguments(value) {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch (_) {
      return {};
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

/** Opaque provider data (thinking blocks, signatures) for the model that made it. */
function replayData(cfg, message) {
  const meta = message && message.provider_meta;
  return meta && meta.provider === cfg.provider && meta.model === cfg.model ? meta : null;
}

/** Convert the internal history to the Chat Completions message format. */
function openAiMessages(cfg, messages) {
  const result = [];
  for (const message of messages) {
    if (!message) continue;
    if (message.role === 'tool') {
      result.push({
        role: 'tool',
        tool_call_id: message.tool_call_id,
        content: String(message.content == null ? '' : message.content)
      });
      continue;
    }
    const { images } = loadImages(message);
    if (message.role === 'user' && images.length) {
      result.push({
        role: 'user',
        content: [
          { type: 'text', text: String(message.content || '') },
          ...images.map((image) => ({ type: 'image_url', image_url: { url: `data:${image.type};base64,${image.data}` } }))
        ]
      });
      continue;
    }
    const calls = message.role === 'assistant' && Array.isArray(message.tool_calls) ? message.tool_calls : [];
    const entry = { role: message.role, content: String(message.content == null ? '' : message.content) };
    if (calls.length) {
      if (!entry.content) entry.content = null;
      entry.tool_calls = calls.map((call) => {
        const fn = call.function || call;
        return {
          id: call.id || fn.id,
          type: 'function',
          function: {
            name: fn.name,
            arguments: typeof fn.arguments === 'string' ? fn.arguments : JSON.stringify(fn.arguments || {})
          }
        };
      });
    }
    const replay = replayData(cfg, message);
    if (replay && replay.reasoning) entry.reasoning_content = replay.reasoning;
    if (entry.content === '' && !calls.length && message.role === 'assistant') continue;
    result.push(entry);
  }
  return result;
}

function openAiTools(tools) {
  return tools.map((tool) => {
    const fn = tool.function || tool;
    return {
      type: 'function',
      function: {
        name: fn.name,
        description: fn.description || '',
        parameters: toolSchema(tool)
      }
    };
  });
}

function anthropicMessages(cfg, messages) {
  let system = '';
  const result = [];
  for (const message of messages) {
    if (!message) continue;
    if (message.role === 'system') {
      system += (system ? '\n\n' : '') + String(message.content || '');
      continue;
    }
    if (message.role === 'tool') {
      const previous = result[result.length - 1];
      const toolResult = {
        type: 'tool_result',
        tool_use_id: message.tool_call_id,
        content: String(message.content || '')
      };
      if (previous && previous.role === 'user' && Array.isArray(previous.content)) {
        previous.content.push(toolResult);
      } else {
        result.push({ role: 'user', content: [toolResult] });
      }
      continue;
    }
    const content = [];
    const replay = (message.tool_calls || []).length ? replayData(cfg, message) : null;
    if (replay && Array.isArray(replay.thinking)) content.push(...replay.thinking);
    for (const image of loadImages(message).images) {
      content.push({ type: 'image', source: { type: 'base64', media_type: image.type, data: image.data } });
    }
    if (message.content) content.push({ type: 'text', text: String(message.content) });
    for (const call of message.tool_calls || []) {
      const fn = call.function || call;
      content.push({
        type: 'tool_use',
        id: call.id || fn.id,
        name: fn.name,
        input: normalizeToolArguments(fn.arguments || fn.input)
      });
    }
    if (content.length) result.push({ role: message.role === 'assistant' ? 'assistant' : 'user', content });
  }
  return { system, messages: result };
}

function geminiContents(cfg, messages) {
  const contents = [];
  for (const message of messages) {
    if (!message || message.role === 'system') continue;
    if (message.role === 'tool') {
      const part = {
        functionResponse: {
          name: message.tool_name || 'tool',
          response: { result: String(message.content || '') }
        }
      };
      // Results of parallel calls belong together in one turn.
      const previous = contents[contents.length - 1];
      if (previous && previous.role === 'user' && previous.parts.every((entry) => entry.functionResponse)) {
        previous.parts.push(part);
      } else {
        contents.push({ role: 'user', parts: [part] });
      }
      continue;
    }
    const parts = loadImages(message).images.map((image) => ({ inlineData: { mimeType: image.type, data: image.data } }));
    if (message.content) parts.push({ text: String(message.content) });
    const replay = replayData(cfg, message);
    for (const call of message.tool_calls || []) {
      const fn = call.function || call;
      const part = {
        functionCall: {
          name: fn.name,
          args: normalizeToolArguments(fn.arguments || fn.args)
        }
      };
      const signature = replay && replay.signatures && replay.signatures[call.id];
      if (signature) part.thoughtSignature = signature;
      parts.push(part);
    }
    if (parts.length) contents.push({ role: message.role === 'assistant' ? 'model' : 'user', parts });
  }
  return contents;
}

function geminiSystem(messages) {
  const text = messages
    .filter((message) => message && message.role === 'system' && message.content)
    .map((message) => String(message.content))
    .join('\n\n');
  return text ? { parts: [{ text }] } : undefined;
}

async function* readSseData(body) {
  if (!body) return;
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).replace(/\r$/, '');
      buffer = buffer.slice(newline + 1);
      if (line.startsWith('data:')) {
        const data = line.slice(5).trim();
        if (data && data !== '[DONE]') yield data;
      }
    }
  }
  if (buffer.startsWith('data:')) {
    const data = buffer.slice(5).trim();
    if (data && data !== '[DONE]') yield data;
  }
}

function requestSignal(cfg) {
  const timeoutMinutes = Number(cfg.requestTimeoutSec) || 30;
  const timeout = AbortSignal.timeout(Math.max(180, timeoutMinutes * 60) * 1000);
  return cfg.abortSignal ? AbortSignal.any([timeout, cfg.abortSignal]) : timeout;
}

function errorDetail(text) {
  try {
    const data = JSON.parse(text);
    const error = Array.isArray(data) ? data[0] && data[0].error : data.error || data;
    const message = typeof error === 'string' ? error : error && error.message;
    if (message) return String(message).slice(0, 500);
  } catch (_) {
    /* not JSON */
  }
  return text.slice(0, 500);
}

function responseError(provider, status, text) {
  const detail = errorDetail(text);
  const hint = status === 401 || status === 403
    ? ` Check the key with /apikey.${provider.kind === 'anthropic' ? ' To use your Claude plan instead, type /engine claude-code.' : ''}`
    : status === 404 ? ' The model may not exist or may be retired; pick another with /models.'
      : status === 429 ? ' The rate or credit limit was reached; wait a moment or switch models.' : '';
  const error = new Error(`${provider.label} API HTTP ${status}: ${detail}${hint}`);
  error.status = status;
  return error;
}

async function checkResponse(response, provider) {
  if (response.ok) return;
  throw responseError(provider, response.status, await response.text().catch(() => ''));
}

/**
 * Models differ in which optional parameters they accept. When a request is
 * rejected because of one, drop or rename it and report that a retry is useful.
 */
function adaptBody(body, text) {
  const mentions = (name) => text.includes(name);
  if (mentions('max_completion_tokens') && body.max_tokens != null) {
    body.max_completion_tokens = body.max_tokens;
    delete body.max_tokens;
    return true;
  }
  // Text-only models reject image content; carry on with the text and say so.
  if (/image|vision|multimodal|must be a string/i.test(text) && Array.isArray(body.messages)) {
    let changed = false;
    for (const message of body.messages) {
      if (!Array.isArray(message.content) || !message.content.some((part) => part.type === 'image_url')) continue;
      message.content = message.content.filter((part) => part.type === 'text').map((part) => part.text).join('\n') +
        '\n[An image was attached, but this model cannot see images.]';
      changed = true;
    }
    if (changed) return true;
  }
  if (mentions('temperature') && body.temperature != null) {
    delete body.temperature;
    return true;
  }
  if (mentions('stream_options') && body.stream_options) {
    delete body.stream_options;
    return true;
  }
  if (mentions('tool_choice') && body.tool_choice) {
    delete body.tool_choice;
    return true;
  }
  return false;
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(done, ms);
    function done() {
      if (signal) signal.removeEventListener('abort', cancel);
      resolve();
    }
    function cancel() {
      clearTimeout(timer);
      reject(new Error('Request was cancelled.'));
    }
    if (signal) {
      if (signal.aborted) return cancel();
      signal.addEventListener('abort', cancel, { once: true });
    }
    return undefined;
  });
}

async function send(cfg, provider, url, key, body) {
  const signal = requestSignal(cfg);
  let transient = 0;
  for (let attempt = 0; ; attempt += 1) {
    let response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: requestHeaders(cfg, provider, key),
        body: JSON.stringify(body),
        signal
      });
    } catch (err) {
      throw errorFromRequest(err, cfg, provider);
    }
    if (response.ok) return response;
    const text = await response.text().catch(() => '');
    if (response.status === 400 && attempt < 5 && adaptBody(body, text)) continue;
    if ([429, 500, 502, 503, 529].includes(response.status) && transient < 3 &&
        !/insufficient|quota|billing|credit/i.test(text)) {
      const header = Number(response.headers.get('retry-after'));
      const delay = header > 0 && header <= 30 ? header * 1000 : 1000 * 2 ** transient;
      transient += 1;
      if (typeof cfg.onRetry === 'function') cfg.onRetry({ status: response.status, delay });
      await wait(delay, cfg.abortSignal);
      continue;
    }
    throw responseError(provider, response.status, text);
  }
}

function errorFromRequest(err, cfg, provider) {
  if (cfg.abortSignal && cfg.abortSignal.aborted) return new Error('Request was cancelled.');
  if (err.name === 'TimeoutError' || /timeout/i.test(String(err.message || ''))) {
    return new Error(`${provider.label} API request timed out.`);
  }
  return err;
}

function openAiEndpoint(cfg, provider, path) {
  return `${baseUrl(cfg, provider)}${path}`;
}

async function listModels(cfg) {
  const provider = getProvider(cfg.provider);
  if (!provider) throw new Error(`Unknown API provider: ${cfg.provider}`);
  if (provider.noKey) return claudeCode.MODELS.slice();
  const key = await apiKey(cfg);
  let url;
  let headers = { Authorization: `Bearer ${key}` };
  if (provider.kind === 'anthropic') {
    url = openAiEndpoint(cfg, provider, '/models?limit=1000');
    headers = { 'x-api-key': key, 'anthropic-version': '2023-06-01' };
  } else if (provider.kind === 'gemini') {
    url = openAiEndpoint(cfg, provider, '/models');
    headers = { 'x-goog-api-key': key };
  } else {
    url = openAiEndpoint(cfg, provider, '/models');
    if (cfg.provider === 'openrouter') {
      headers['HTTP-Referer'] = 'https://github.com/firexystudio-lang/Fynext';
      headers['X-Title'] = 'Fynext';
    }
  }
  let response;
  try {
    response = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
  } catch (err) {
    throw errorFromRequest(err, cfg, provider);
  }
  await checkResponse(response, provider);
  const data = await response.json();
  const models = provider.kind === 'gemini'
    ? (data.models || []).filter((model) => !model.supportedGenerationMethods ||
      model.supportedGenerationMethods.includes('generateContent')).map((model) =>
      String(model.name || '').replace(/^models\//, ''))
    : (data.data || []).map((model) => String(model.id || '')).filter(Boolean);
  return models.sort((left, right) => left.localeCompare(right));
}

function requestHeaders(cfg, provider, key) {
  if (provider.kind === 'anthropic') {
    return {
      'Content-Type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01'
    };
  }
  if (provider.kind === 'gemini') {
    return { 'Content-Type': 'application/json', 'x-goog-api-key': key };
  }
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` };
  if (cfg.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://github.com/firexystudio-lang/Fynext';
    headers['X-Title'] = 'Fynext';
  }
  return headers;
}

// The local default (2-4K tokens) would cut off whole-file writes in the cloud.
function outputLimit(cfg, floor) {
  return Math.max(256, floor, Number(cfg.maxNewTokens) || 2048);
}

function openAiBody(cfg, messages, tools, chatOptions) {
  const body = {
    model: cfg.model,
    messages: openAiMessages(cfg, messages),
    stream: true,
    stream_options: { include_usage: true },
    temperature: Number(cfg.temperature),
    max_tokens: outputLimit(cfg, 8192)
  };
  if (tools.length) {
    body.tools = openAiTools(tools);
    body.tool_choice = chatOptions.forceTool ? 'required' : 'auto';
  }
  return body;
}

function anthropicBody(cfg, messages, tools, chatOptions) {
  const converted = anthropicMessages(cfg, messages);
  const body = {
    model: cfg.model,
    messages: converted.messages,
    stream: true,
    // Current Claude models reject sampling parameters, so none are sent.
    max_tokens: outputLimit(cfg, 16000)
  };
  if (converted.system) body.system = converted.system;
  if (tools.length) {
    body.tools = tools.map((tool) => {
      const fn = tool.function || tool;
      return {
        name: fn.name,
        description: fn.description || '',
        input_schema: toolSchema(tool)
      };
    });
    if (chatOptions.forceTool) body.tool_choice = { type: 'any' };
  }
  return body;
}

function geminiBody(cfg, messages, tools, chatOptions) {
  const body = {
    contents: geminiContents(cfg, messages),
    generationConfig: {
      temperature: Number(cfg.temperature),
      maxOutputTokens: outputLimit(cfg, 8192)
    }
  };
  const systemInstruction = geminiSystem(messages);
  if (systemInstruction) body.systemInstruction = systemInstruction;
  if (tools.length) {
    body.tools = [{
      functionDeclarations: tools.map((tool) => {
        const fn = tool.function || tool;
        return {
          name: fn.name,
          description: fn.description || '',
          parameters: toolSchema(tool)
        };
      })
    }];
    body.toolConfig = {
      functionCallingConfig: { mode: chatOptions.forceTool ? 'ANY' : 'AUTO' }
    };
  }
  return body;
}

async function chat(cfg, messages, tools, onDelta, chatOptions = {}) {
  const provider = getProvider(cfg.provider);
  if (!provider) throw new Error(`Unknown API provider: ${cfg.provider}`);
  if (provider.noKey) return claudeCode.chat(cfg, messages, tools, onDelta, chatOptions);
  const key = await apiKey(cfg);
  const availableTools = Array.isArray(tools) ? tools : [];
  let url;
  let body;
  if (provider.kind === 'anthropic') {
    url = openAiEndpoint(cfg, provider, '/messages');
    body = anthropicBody(cfg, messages, availableTools, chatOptions);
  } else if (provider.kind === 'gemini') {
    url = openAiEndpoint(cfg, provider, `/models/${encodeURIComponent(cfg.model)}:streamGenerateContent?alt=sse`);
    body = geminiBody(cfg, messages, availableTools, chatOptions);
  } else {
    url = openAiEndpoint(cfg, provider, '/chat/completions');
    body = openAiBody(cfg, messages, availableTools, chatOptions);
  }

  const response = await send(cfg, provider, url, key, body);

  const startedAt = Date.now();
  const content = [];
  const calls = new Map();
  const stats = {};
  const meta = { provider: cfg.provider, model: cfg.model };
  const thinking = new Map();
  let stopReason = '';
  try {
    for await (const data of readSseData(response.body)) {
      let event;
      try {
        event = JSON.parse(data);
      } catch (_) {
        continue;
      }
      if (event.error) {
        throw new Error(`${provider.label}: ${event.error.message || JSON.stringify(event.error)}`);
      }

      if (provider.kind === 'anthropic') {
        if (event.type === 'message_start' && event.message && event.message.usage) {
          stats.promptTokens = event.message.usage.input_tokens;
        }
        if (event.type === 'message_delta' && event.usage) {
          stats.outputTokens = event.usage.output_tokens;
        }
        if (event.type === 'message_delta' && event.delta && event.delta.stop_reason) {
          stopReason = event.delta.stop_reason;
        }
        if (event.type === 'content_block_start' && event.content_block) {
          if (event.content_block.type === 'tool_use') {
            calls.set(event.index, {
              id: event.content_block.id,
              name: event.content_block.name,
              argumentsText: ''
            });
          } else if (['thinking', 'redacted_thinking'].includes(event.content_block.type)) {
            thinking.set(event.index, Object.assign({}, event.content_block));
          } else if (event.content_block.type === 'text' && event.content_block.text) {
            content.push(event.content_block.text);
            if (onDelta) onDelta(event.content_block.text);
          }
        }
        if (event.type === 'content_block_delta' && event.delta) {
          if (event.delta.type === 'text_delta' && event.delta.text) {
            content.push(event.delta.text);
            if (onDelta) onDelta(event.delta.text);
          } else if (event.delta.type === 'input_json_delta') {
            const call = calls.get(event.index);
            if (call) call.argumentsText += event.delta.partial_json || '';
          } else if (event.delta.type === 'thinking_delta' && thinking.has(event.index)) {
            thinking.get(event.index).thinking = (thinking.get(event.index).thinking || '') + (event.delta.thinking || '');
          } else if (event.delta.type === 'signature_delta' && thinking.has(event.index)) {
            thinking.get(event.index).signature = event.delta.signature;
          }
        }
        continue;
      }

      if (provider.kind === 'gemini') {
        const candidate = event.candidates && event.candidates[0];
        if (candidate && candidate.finishReason) stopReason = String(candidate.finishReason).toLowerCase();
        for (const part of candidate && candidate.content && candidate.content.parts || []) {
          if (part.text && !part.thought) {
            content.push(part.text);
            if (onDelta) onDelta(part.text);
          }
          if (part.functionCall) {
            // Unique per request: signatures are looked up by this id later.
            const id = `gemini_${startedAt.toString(36)}_${calls.size}`;
            if (part.thoughtSignature) {
              meta.signatures = Object.assign({}, meta.signatures, { [id]: part.thoughtSignature });
            }
            calls.set(calls.size, {
              id,
              name: part.functionCall.name,
              arguments: part.functionCall.args || {}
            });
          }
        }
        const usage = event.usageMetadata || {};
        if (usage.promptTokenCount != null) stats.promptTokens = usage.promptTokenCount;
        if (usage.candidatesTokenCount != null) stats.outputTokens = usage.candidatesTokenCount;
        continue;
      }

      const choice = event.choices && event.choices[0];
      const delta = choice && choice.delta || {};
      if (choice && choice.finish_reason) stopReason = choice.finish_reason;
      if (delta.reasoning_content) meta.reasoning = (meta.reasoning || '') + delta.reasoning_content;
      if (delta.content) {
        content.push(delta.content);
        if (onDelta) onDelta(delta.content);
      }
      for (const callDelta of delta.tool_calls || []) {
        const index = callDelta.index == null ? calls.size : callDelta.index;
        let call = calls.get(index);
        if (!call) {
          call = { id: '', name: '', argumentsText: '' };
          calls.set(index, call);
        }
        if (callDelta.id) call.id = callDelta.id;
        if (callDelta.function && callDelta.function.name) call.name += callDelta.function.name;
        if (callDelta.function && callDelta.function.arguments) {
          call.argumentsText += callDelta.function.arguments;
        }
      }
      if (event.usage) {
        stats.promptTokens = event.usage.prompt_tokens;
        stats.outputTokens = event.usage.completion_tokens;
      }
    }
  } catch (err) {
    throw errorFromRequest(err, cfg, provider);
  }
  if (thinking.size) meta.thinking = [...thinking.values()].filter((block) => block.type !== 'thinking' || block.signature);

  const validNames = new Set(availableTools.map(toolName).filter(Boolean));
  const toolCalls = [...calls.values()]
    .filter((call) => validNames.has(call.name))
    .map((call, index) => ({
      id: call.id || `fynext_api_${index}`,
      name: call.name,
      arguments: call.arguments || normalizeToolArguments(call.argumentsText)
    }));
  stats.totalMs = Date.now() - startedAt;
  stats.model = cfg.model;
  if (stats.outputTokens && stats.totalMs > 0) {
    stats.tokensPerMinute = Math.round((stats.outputTokens * 60000) / stats.totalMs);
  }
  stats.stopReason = stopReason;
  return { content: content.join(''), toolCalls, stats, meta };
}

/**
 * Pick a model that exists. Providers retire models often, so the built-in
 * default is only used while the provider still lists it.
 */
async function resolveDefaultModel(cfg, providerId) {
  const provider = getProvider(providerId);
  let models;
  try {
    models = await listModels(Object.assign({}, cfg, { provider: providerId }));
  } catch (_) {
    return provider.defaultModel;
  }
  if (!models.length || models.includes(provider.defaultModel)) return provider.defaultModel;
  const newestFirst = models.slice().sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  for (const pattern of provider.preferred || []) {
    const match = newestFirst.find((model) => pattern.test(model));
    if (match) return match;
  }
  return models[0];
}

module.exports = {
  PROVIDERS,
  resolveDefaultModel,
  getProvider,
  apiKey,
  hasApiKey,
  setApiKey,
  removeApiKey,
  listModels,
  chat
};
