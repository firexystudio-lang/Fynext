'use strict';

const PROVIDERS = {
  openai: {
    label: 'OpenAI',
    kind: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    keyEnv: 'OPENAI_API_KEY',
    defaultModel: 'gpt-4o-mini'
  },
  anthropic: {
    label: 'Anthropic Claude',
    kind: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    keyEnv: 'ANTHROPIC_API_KEY',
    defaultModel: 'claude-3-5-haiku-latest'
  },
  gemini: {
    label: 'Google Gemini',
    kind: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    keyEnv: 'GEMINI_API_KEY',
    defaultModel: 'gemini-2.0-flash'
  },
  groq: {
    label: 'Groq',
    kind: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    keyEnv: 'GROQ_API_KEY',
    defaultModel: 'llama-3.3-70b-versatile'
  },
  deepseek: {
    label: 'DeepSeek',
    kind: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    keyEnv: 'DEEPSEEK_API_KEY',
    defaultModel: 'deepseek-chat'
  },
  mistral: {
    label: 'Mistral',
    kind: 'openai',
    baseUrl: 'https://api.mistral.ai/v1',
    keyEnv: 'MISTRAL_API_KEY',
    defaultModel: 'mistral-small-latest'
  },
  xai: {
    label: 'xAI Grok',
    kind: 'openai',
    baseUrl: 'https://api.x.ai/v1',
    keyEnv: 'XAI_API_KEY',
    defaultModel: 'grok-2-latest'
  },
  openrouter: {
    label: 'OpenRouter',
    kind: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyEnv: 'OPENROUTER_API_KEY',
    defaultModel: 'openai/gpt-4o-mini'
  }
};
const credentialStore = require('./credential-store');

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
  return key;
}

function hasApiKey(providerId, includeGeneric = false) {
  const provider = getProvider(providerId);
  if (!provider) throw new Error(`Unknown API provider: ${providerId}`);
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

function anthropicMessages(messages) {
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

function geminiContents(messages) {
  const contents = [];
  for (const message of messages) {
    if (!message || message.role === 'system') continue;
    if (message.role === 'tool') {
      contents.push({
        role: 'user',
        parts: [{
          functionResponse: {
            name: message.tool_name || 'tool',
            response: { result: String(message.content || '') }
          }
        }]
      });
      continue;
    }
    const parts = [];
    if (message.content) parts.push({ text: String(message.content) });
    for (const call of message.tool_calls || []) {
      const fn = call.function || call;
      parts.push({
        functionCall: {
          name: fn.name,
          args: normalizeToolArguments(fn.arguments || fn.args)
        }
      });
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

async function checkResponse(response, provider) {
  if (response.ok) return;
  const text = await response.text().catch(() => '');
  throw new Error(`${provider.label} API HTTP ${response.status}: ${text.slice(0, 500)}`);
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

function openAiBody(cfg, messages, tools, chatOptions) {
  const body = {
    model: cfg.model,
    messages,
    stream: true,
    temperature: Number(cfg.temperature),
    max_tokens: Math.max(256, Number(cfg.maxNewTokens) || 2048)
  };
  if (tools.length) {
    body.tools = openAiTools(tools);
    body.tool_choice = chatOptions.forceTool ? 'required' : 'auto';
  }
  return body;
}

function anthropicBody(cfg, messages, tools, chatOptions) {
  const converted = anthropicMessages(messages);
  const body = {
    model: cfg.model,
    messages: converted.messages,
    stream: true,
    max_tokens: Math.max(256, Number(cfg.maxNewTokens) || 2048),
    temperature: Number(cfg.temperature)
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
    contents: geminiContents(messages),
    generationConfig: {
      temperature: Number(cfg.temperature),
      maxOutputTokens: Math.max(256, Number(cfg.maxNewTokens) || 2048)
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

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: requestHeaders(cfg, provider, key),
      body: JSON.stringify(body),
      signal: requestSignal(cfg)
    });
  } catch (err) {
    throw errorFromRequest(err, cfg, provider);
  }
  await checkResponse(response, provider);

  const startedAt = Date.now();
  const content = [];
  const calls = new Map();
  const stats = {};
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
      if (event.type === 'content_block_start' && event.content_block) {
        if (event.content_block.type === 'tool_use') {
          calls.set(event.index, {
            id: event.content_block.id,
            name: event.content_block.name,
            argumentsText: ''
          });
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
        }
      }
      continue;
    }

    if (provider.kind === 'gemini') {
      const candidate = event.candidates && event.candidates[0];
      for (const part of candidate && candidate.content && candidate.content.parts || []) {
        if (part.text) {
          content.push(part.text);
          if (onDelta) onDelta(part.text);
        }
        if (part.functionCall) {
          calls.set(calls.size, {
            id: `gemini_${calls.size}`,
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
  return { content: content.join(''), toolCalls, stats };
}

module.exports = {
  PROVIDERS,
  getProvider,
  apiKey,
  hasApiKey,
  setApiKey,
  removeApiKey,
  listModels,
  chat
};
