'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const apiProviders = require('../ai/api-providers');

const ROOT = path.resolve(__dirname, '../..');

const DEFAULTS = {
  agentName: 'fynext',
  provider: 'ollama',
  ollamaUrl: 'http://127.0.0.1:11434',
  model: 'qwen2.5-coder:7b',
  modelProfiles: {
    local: 'qwen2.5-coder:7b',
    remote: 'gpt-6-luna'
  },
  workflowPresets: [
    { id: 'review', label: 'Review & risk check', steps: ['/project', '/review', '/git'] },
    { id: 'build', label: 'Build & validate', steps: ['/mode build', 'npm test', 'npm run build'] },
    { id: 'changelog', label: 'Changelog summary', steps: ['/git', 'git log --oneline -10', 'Summarize changes'] },
    { id: 'pr-summary', label: 'PR summary', steps: ['/project', '/git', 'Review changed files', 'Summarize impact'] }
  ],
  systemPromptFile: 'config/system_prompt.txt',
  theme: 'fynext',
  thinkingExpanded: false,
  diffView: 'inline',
  notifications: true,
  editor: '',
  keybinds: {},
  numCtx: 8192,
  maxNewTokens: 4096,
  temperature: 0.2,
  topP: 0.9,
  repeatPenalty: 1.1,
  maxToolRounds: 10,
  approveDestructive: true,
  permissionMode: 'ask',
  permissionRules: {},
  projectChecks: {},
  voiceLanguage: '',
  voiceModel: '',
  voiceEngine: '',
  dailyBudget: 0,
  prices: {},
  mcpServers: {},
  trustedMcp: [],
  codeView: 'auto',
  mouse: true,
  animations: true,
  allowPackageInstall: false,
  allowOutsideWorkspace: true,
  keepAlive: '10m',
  lumenGpu: 'auto',
  searchProvider: 'duckduckgo',
  searxngUrl: '',
  robotFaceEnabled: false,
  robotFacePort: 'auto',
  robotFaceBaud: 115200,
  requestTimeoutSec: 30,
  maxOutputChars: 20000,
  maxReadBytes: 4194304,
  maxListEntries: 1000
};

function userSettingsPath() {
  const configRoot = process.env.XDG_CONFIG_HOME ||
    (process.platform === 'win32' && process.env.APPDATA) ||
    path.join(os.homedir(), '.config');
  return path.join(configRoot, 'fynext', 'settings.json');
}

function readSettings(settingsPath) {
  try {
    return JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
}

function loadConfig() {
  let fileSettings;
  try {
    fileSettings = readSettings(path.join(ROOT, 'config', 'settings.json'));
  } catch (err) {
    process.stderr.write(`[config] Could not read settings.json: ${err.message}\n`);
    fileSettings = {};
  }
  let userSettings = {};
  try {
    userSettings = readSettings(userSettingsPath());
    fileSettings = Object.assign(fileSettings, userSettings);
  } catch (err) {
    process.stderr.write(`[config] Could not read user settings: ${err.message}\n`);
  }

  const cfg = Object.assign({}, DEFAULTS, fileSettings);
  delete cfg.braveApiKey;
  if (!['ollama', 'lumen'].includes(cfg.provider) && !apiProviders.getProvider(cfg.provider)) {
    throw new Error(
      `Unknown model provider "${cfg.provider}". Supported providers: ollama, lumen, ` +
      Object.keys(apiProviders.PROVIDERS).join(', ') + '.'
    );
  }
  if (apiProviders.getProvider(cfg.provider)) cfg.provider = cfg.provider.toLowerCase();
  if (cfg.provider === 'lumen' && !Object.prototype.hasOwnProperty.call(userSettings, 'model')) {
    cfg.model = require('../lumen/models').DEFAULT_MODEL_ID;
  }
  cfg.lumenGpu = String(cfg.lumenGpu || 'auto').toLowerCase();
  if (!['auto', 'cpu'].includes(cfg.lumenGpu)) {
    throw new Error(`Unknown Lumen GPU mode "${cfg.lumenGpu}". Use auto or cpu.`);
  }
  cfg.modelChosen = Object.prototype.hasOwnProperty.call(userSettings, 'model');
  cfg.savedPermissionRules = cfg.permissionRules && typeof cfg.permissionRules === 'object' && !Array.isArray(cfg.permissionRules)
    ? cfg.permissionRules
    : {};
  cfg.permissionRules = [];
  cfg.root = ROOT;
  cfg.workspace = process.cwd();
  const configRoot = process.env.XDG_CONFIG_HOME ||
    (process.platform === 'win32' && process.env.APPDATA) ||
    path.join(os.homedir(), '.config');
  cfg.lumenModelDir = process.env.FYNEXT_MODEL_DIR ||
    cfg.lumenModelDir ||
    path.join(configRoot, 'fynext', 'models', 'lumen');
  cfg.systemPromptPath = path.resolve(ROOT, cfg.systemPromptFile);
  return cfg;
}

/** The full prompt does not fit next to the tools in a small local context. */
function usesLocalPrompt(cfg) {
  return ['ollama', 'lumen'].includes(cfg.provider) &&
    (Number(cfg.numCtx) || DEFAULTS.numCtx) <= 16384 &&
    path.normalize(String(cfg.systemPromptFile || '')) === path.normalize(DEFAULTS.systemPromptFile);
}

function systemPromptFile(cfg, mode) {
  if (mode === 'computer') return path.join(ROOT, 'config', 'system_prompt_computer.txt');
  return usesLocalPrompt(cfg) ? path.join(ROOT, 'config', 'system_prompt_local.txt') : cfg.systemPromptPath;
}

function loadSystemPrompt(cfg, mode) {
  const file = systemPromptFile(cfg, mode);
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (err) {
    throw new Error(`Could not read system prompt (${file}): ${err.message}`);
  }
}

function saveSettingsPatch(patch) {
  const settingsPath = userSettingsPath();
  let settings;
  try {
    settings = readSettings(settingsPath);
  } catch (err) {
    throw new Error(`Could not read user settings: ${err.message}`);
  }
  const next = Object.assign(settings, patch);
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify(next, null, 2) + '\n', 'utf8');
}

module.exports = { ROOT, loadConfig, loadSystemPrompt, systemPromptFile, usesLocalPrompt, saveSettingsPatch, userSettingsPath };
