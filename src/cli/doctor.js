'use strict';

const fs = require('fs');
const path = require('path');
const { findOnPath, runGitSync } = require('../tools/process');
const apiProviders = require('../ai/api-providers');
const claudeCode = require('../ai/claude-code');
const lumen = require('../lumen');
const setup = require('../setup');
const permissions = require('../agent/permissions');

/** Returns [{ level: 'ok' | 'warn' | 'fail', name, detail }]. */
async function runDoctor(cfg) {
  const results = [];
  const add = (level, name, detail) => results.push({ level, name, detail });

  const major = Number(process.versions.node.split('.')[0]);
  add(major >= 20 ? 'ok' : 'fail', 'Node.js', `${process.versions.node}${major >= 20 ? '' : ' — version 20 or later is required'}`);

  if (findOnPath('git')) {
    let version = '';
    try { version = runGitSync(['--version'], cfg.workspace).stdout.trim(); } catch (_) { /* shown as found */ }
    add('ok', 'Git', version || 'found');
  } else add('warn', 'Git', 'not found; /diff and Git context are unavailable');

  try {
    fs.accessSync(cfg.workspace, fs.constants.W_OK);
    add('ok', 'Workspace', cfg.workspace);
  } catch (_) {
    add('warn', 'Workspace', `${cfg.workspace} is read-only`);
  }

  const provider = apiProviders.getProvider(cfg.provider);
  if (provider && provider.noKey) {
    const state = claudeCode.status();
    if (!state.installed) add('fail', provider.label, 'not installed — see https://code.claude.com/docs/en/setup');
    else if (state.loggedIn === false) add('fail', provider.label, `not signed in. ${claudeCode.LOGIN_HELP}`);
    else add('ok', provider.label, state.loggedIn ? `signed in (${state.method})` : 'installed');
    add(claudeCode.normalizeModel(cfg.model) ? 'ok' : 'warn', 'Model', cfg.model);
  } else if (provider) {
    try {
      if (!apiProviders.hasApiKey(cfg.provider, true)) {
        add('fail', provider.label, `no API key — run /apikey ${cfg.provider}`);
      } else {
        const models = await apiProviders.listModels(cfg);
        add('ok', provider.label, `key works, ${models.length} models`);
        add(models.includes(cfg.model) ? 'ok' : 'warn', 'Model', models.includes(cfg.model) ? cfg.model : `${cfg.model} is not in the provider's list — pick one with /models`);
      }
    } catch (err) {
      add('fail', provider.label, err.message);
    }
  } else if (cfg.provider === 'lumen') {
    const model = lumen.getModel(cfg.model);
    if (!model) add('fail', 'Lumen model', `unknown: ${cfg.model} — pick one with /models`);
    else if (await lumen.isModelInstalled(cfg, model)) add('ok', 'Lumen model', model.name);
    else add('warn', 'Lumen model', `${model.name} is not downloaded — run /model ${model.id}`);
  } else {
    const models = await setup.fetchTags(cfg, 2500);
    if (!models) add('fail', 'Ollama', `not reachable at ${cfg.ollamaUrl} — start it, or switch with /engine lumen`);
    else {
      add('ok', 'Ollama', `running, ${models.length} model${models.length === 1 ? '' : 's'}`);
      add(setup.hasModel(models, cfg.model) ? 'ok' : 'warn', 'Model', setup.hasModel(models, cfg.model) ? cfg.model : `${cfg.model} is not installed — run /model ${cfg.model}`);
    }
  }

  const mode = permissions.permissionMode(cfg);
  add(mode === 'auto' ? 'warn' : 'ok', 'Permissions', permissions.MODE_LABELS[mode]);
  const instructions = ['AGENTS.md', 'CLAUDE.md'].find((name) => fs.existsSync(path.join(cfg.workspace, name)));
  add('ok', 'Project rules', instructions || 'none — create them with /init');
  const colors = process.stdout.isTTY && typeof process.stdout.getColorDepth === 'function' ? process.stdout.getColorDepth() : 1;
  add(colors >= 8 ? 'ok' : 'warn', 'Terminal', `${colors >= 24 ? 'true color' : colors >= 8 ? '256 colors' : 'limited colors'}, ${process.stdout.columns || '?'}×${process.stdout.rows || '?'}`);
  return results;
}

module.exports = { runDoctor };
