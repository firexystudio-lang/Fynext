'use strict';

const { describeToolAction } = require('./tool-status');

const EXPLORE_TOOLS = ['skill', 'fs_list', 'fs_read', 'fs_glob', 'fs_grep', 'git_status', 'git_diff', 'git_log', 'web_search', 'web_fetch'];
const NOT_FOR_WORKERS = new Set(['agent', 'ask_user', 'todo_write', 'computer']);

function agentTools(definitions, type) {
  return definitions.filter((entry) => (type === 'explore'
    ? EXPLORE_TOOLS.includes(entry.function.name)
    : !NOT_FOR_WORKERS.has(entry.function.name)));
}

function agentPrompt(cfg, type) {
  return [
    'You are a Fynext sub-agent. Another agent gave you one self-contained task and reads only your final message.',
    type === 'explore'
      ? 'You can only read and search. Do not suggest that you changed anything.'
      : 'Carry out the task yourself with the tools, following the conventions of the project, and check the result.',
    'Use tools right away instead of announcing what you will do. Never claim something a tool result does not show.',
    'Finish with a short report: the answer or what you changed, exact file paths with line numbers, and anything unresolved.',
    `Workspace: ${cfg.workspace}`,
    `Platform: ${process.platform}`
  ].join('\n');
}

/**
 * Run a separate conversation until the model answers without calling tools.
 * `execute(name, args)` runs one tool and returns { text, ok }.
 */
async function runSubagent({ cfg, llm, definitions, type, prompt, execute, onStep, onUsage, maxRounds = 20 }) {
  const tools = agentTools(definitions, type);
  const messages = [
    { role: 'system', content: agentPrompt(cfg, type) },
    { role: 'user', content: prompt }
  ];
  const repeated = new Map();
  let steps = 0;
  for (let round = 1; ; round += 1) {
    if (cfg.abortSignal && cfg.abortSignal.aborted) throw new Error('Request was cancelled.');
    const last = round > maxRounds;
    if (last) messages.push({ role: 'user', content: 'SYSTEM: You have used all your steps. Write the final report now from what you have found.' });
    const out = await llm.chat(cfg, messages, last ? null : tools, null, {});
    if (onUsage) onUsage(out.stats);
    const calls = last ? [] : out.toolCalls || [];
    if (!calls.length) {
      const report = String(out.content || '').trim();
      return { report: report || 'The sub-agent finished without a report.', steps };
    }
    calls.forEach((call, index) => {
      if (!call.id) call.id = `agent_${round}_${index}`;
    });
    messages.push({
      role: 'assistant',
      content: out.content || '',
      tool_calls: calls.map((call) => ({ id: call.id, function: { name: call.name, arguments: call.arguments } })),
      ...(out.meta ? { provider_meta: out.meta } : {})
    });
    for (const call of calls) {
      steps += 1;
      if (onStep) onStep(steps, describeToolAction(call.name, call.arguments));
      const signature = call.name + JSON.stringify(call.arguments);
      const count = (repeated.get(signature) || 0) + 1;
      repeated.set(signature, count);
      const allowed = tools.some((tool) => tool.function.name === call.name);
      const result = !allowed
        ? { text: `ERROR: ${call.name} is not available to this sub-agent.` }
        : count > 3 ? { text: 'WARNING: You already made this exact call several times. Use its result or finish.' }
          : await execute(call.name, call.arguments);
      messages.push({ role: 'tool', tool_name: call.name, tool_call_id: call.id, content: String(result.text) });
    }
  }
}

module.exports = { runSubagent, agentTools, EXPLORE_TOOLS };
