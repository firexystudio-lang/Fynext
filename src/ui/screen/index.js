'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { ART_WIDE, ART_COMPACT, ART_WIDE_WIDTH, ART_COMPACT_WIDTH } = require('../art');
const { TIMING, phaseAt, logoFrame } = require('../logo-animation');
const motion = require('../motion');
const { C, S, SPINNER, sweepText, listThemes, getTheme, colorToRgb } = require('../theme');
const { fuzzyFilter } = require('../fuzzy');
const { isImagePath } = require('../../ai/images');
const { highlightLine, languageFor } = require('../highlight');
const { describeToolAction, normalizeStatus, liveStatusFromText } = require('../../agent/tool-status');
const { copyToClipboard, extractCodeBlocks } = require('../clipboard');
const { renderInline, renderMarkdownLine, renderTable, isTableSeparator } = require('../markdown');

const ESC = '\x1b[';
const MAX_INPUT_ROWS = 8;
const MAX_ITEM_CHARS = 200000;
const MAX_CHAT_LINES = 50000;
const COPY_HINT = '  [copy]';
const COPY_HINT_WIDTH = 8;
const AUTO_EXPAND_LINES = 40;
const SLASH_COMMANDS = [
  { name: 'help', description: 'Show commands and keyboard shortcuts' },
  { name: 'model', description: 'Select or switch the model', takesArgs: true },
  { name: 'models', description: 'Select a model for the current engine' },
  { name: 'engine', description: 'Switch model engine or API provider', takesArgs: true },
  { name: 'login', description: 'Sign in to Claude Code with your Claude plan' },
  { name: 'apikey', description: 'Save or remove an API key securely', takesArgs: true },
  { name: 'gpu', description: 'Show or set Lumen GPU usage', takesArgs: true },
  { name: 'usage', description: 'Show session token usage' },
  { name: 'tools', description: 'List available tools' },
  { name: 'project', description: 'Show or refresh project context' },
  { name: 'memory', description: 'Show or refresh project context' },
  { name: 'git', description: 'Show Git status and recent changes' },
  { name: 'status', description: 'Show Git status and recent changes' },
  { name: 'review', description: 'Review the project for risks' },
  { name: 'roadmap', description: 'Show the Fynext feature roadmap' },
  { name: 'features', description: 'Show the Fynext feature roadmap' },
  { name: 'changes', description: 'List file changes made this session' },
  { name: 'diff', description: 'Show a colored Git diff', takesArgs: true },
  { name: 'undo', description: 'Undo file changes', takesArgs: true },
  { name: 'redo', description: 'Redo undone file changes', takesArgs: true },
  { name: 'theme', description: 'Show or change the theme', takesArgs: true },
  { name: 'port', description: 'Enable the Fynext ESP32 robot face', takesArgs: true },
  { name: 'details', description: 'Show or hide thinking details', takesArgs: true },
  { name: 'compact', description: 'Summarize conversation context' },
  { name: 'export', description: 'Export the conversation as Markdown or JSON', takesArgs: true },
  { name: 'copy', description: 'Copy the last code block to the clipboard', takesArgs: true },
  { name: 'editor', description: 'Open a file in an external editor', takesArgs: true },
  { name: 'init', description: 'Create AGENTS.md for the workspace' },
  { name: 'keybind', description: 'Show or change keyboard shortcuts', takesArgs: true },
  { name: 'plan', description: 'Switch to read-only planning mode' },
  { name: 'build', description: 'Switch to build mode' },
  { name: 'mode', description: 'Show or change the current mode', takesArgs: true },
  { name: 'prompt', description: 'Show the system prompt' },
  { name: 'reload', description: 'Reload the system prompt' },
  { name: 'resume', description: 'Reopen an earlier conversation' },
  { name: 'history', description: 'List or open conversation history', takesArgs: true },
  { name: 'rewind', description: 'Go back to an earlier message and restore files' },
  { name: 'permissions', description: 'Choose what may run without asking', takesArgs: true },
  { name: 'context', description: 'Show what fills the context window' },
  { name: 'doctor', description: 'Check engine, keys, Git, and terminal' },
  { name: 'jobs', description: 'Show or stop background commands', takesArgs: true },
  { name: 'mcp', description: 'Connect and manage MCP servers', takesArgs: true },
  { name: 'image', description: 'Attach the picture on the clipboard' },
  { name: 'voice', description: 'Speak instead of typing', takesArgs: true },
  { name: 'computer', description: 'Computer mode: Fynext uses your desktop on command', takesArgs: true },
  { name: 'preview', description: 'Open a page of this project in your browser', takesArgs: true },
  { name: 'budget', description: 'Show costs, or set a daily limit in dollars', takesArgs: true },
  { name: 'check', description: 'Check types and lint after every change', takesArgs: true },
  { name: 'skills', description: 'List skills, or create one', takesArgs: true },
  { name: 'commands', description: 'List your own commands from .fynext/commands' },
  { name: 'remember', description: 'Save a rule to AGENTS.md', takesArgs: true },
  { name: 'code', description: 'Show code blocks open or collapsed', takesArgs: true },
  { name: 'mouse', description: 'Turn mouse support on or off', takesArgs: true },
  { name: 'shortcuts', description: 'Show keyboard shortcuts' },
  { name: 'new', description: 'Start a new conversation' },
  { name: 'workspace', description: 'Show or change the workspace', takesArgs: true },
  { name: 'temp', description: 'Show or set the temperature', takesArgs: true },
  { name: 'temperature', description: 'Show or set the temperature', takesArgs: true },
  { name: 'approve', description: 'Enable or disable action approvals', takesArgs: true },
  { name: 'clear', description: 'Clear the conversation and screen' },
  { name: 'exit', description: 'Exit Fynext' }
];
const SLASH_ARGUMENTS = {
  port: {
    hint: 'Choose the ESP32 face port:',
    completionHint: 'Press Enter to activate the Fynext ESP32 face.',
    options: [{ value: 'fynext esp32', description: 'Enable and activate the robot face' }]
  },
  model: { hint: 'Press Enter to choose a model, or type its name.' },
  engine: {
    hint: 'Choose a model engine or API provider:',
    options: [
      'ollama',
      'lumen',
      'openai',
      'anthropic',
      'gemini',
      'groq',
      'deepseek',
      'mistral',
      'xai',
      'openrouter',
      'claude-code'
    ]
  },
  apikey: {
    hint: 'Choose a provider to save its API key securely:',
    options: ['openai', 'anthropic', 'gemini', 'groq', 'deepseek', 'mistral', 'xai', 'openrouter']
  },
  gpu: {
    hint: 'Choose Lumen GPU usage:',
    completionHint: 'Press Enter to save this setting.',
    options: [
      { value: 'auto', description: 'Use the GPU when available' },
      { value: 'cpu', description: 'CPU only; slower but more stable' }
    ]
  },
  diff: { hint: 'Optional: enter a file path to filter the diff.' },
  undo: { hint: 'Optional: enter the number of changes to undo.' },
  redo: { hint: 'Optional: enter the number of changes to redo.' },
  theme: {
    hint: 'Choose a theme:',
    completionHint: 'Press Enter to apply this theme.',
    options: () => [
      ...listThemes().map((name) => ({
        value: name,
        label: name,
        description: name === 'fynext' ? 'Original Fynext theme' : ''
      })),
      { value: 'default', label: 'default', description: 'Restore the original Fynext theme' }
    ]
  },
  details: {
    hint: 'Show or hide thinking details:',
    completionHint: 'Press Enter to save this setting.',
    options: ['on', 'off']
  },
  export: { hint: 'Optional: enter an output path ending in .md or .json.' },
  copy: { hint: 'Optional: enter a code block number (default: the last one).' },
  editor: { hint: 'Optional: enter a file path (defaults to AGENTS.md).' },
  keybind: {
    hint: 'Choose an action, then enter a key.',
    completionHint: 'Enter the key for this shortcut.',
    options: ['palette', 'details', 'new', 'historyPrev', 'historyNext', 'refresh', 'copy', 'mode', 'permissions', 'search', 'editor']
  },
  history: { hint: 'Enter a conversation number to open it.' },
  permissions: {
    hint: 'Choose what may run without asking:',
    completionHint: 'Press Enter to apply.',
    options: [
      { value: 'ask', description: 'Ask before commands and changes to existing files' },
      { value: 'edits', description: 'Accept file edits in this folder; still ask for commands' },
      { value: 'auto', description: 'Ask only for risky actions' },
      { value: 'reset', description: 'Forget the commands you always allowed here' }
    ]
  },
  mcp: {
    hint: 'Manage MCP servers, or press Enter to see them:',
    completionHint: 'add <name> <command or https address> · remove <name> · login <name> · reconnect <name>',
    options: [
      { value: 'add', description: 'add <name> <command …> or <name> <https address>' },
      { value: 'login', description: 'sign in to a remote server in the browser' },
      { value: 'remove', description: 'remove <name>' },
      { value: 'reconnect', description: 'reconnect <name>, or all of them' }
    ]
  },
  jobs: { hint: 'Press Enter to choose a background command, or type stop <id>.' },
  remember: { hint: 'Write a rule Fynext should follow in this project.' },
  code: {
    hint: 'Choose how code blocks open:',
    completionHint: 'Press Enter to save this setting.',
    options: [
      { value: 'auto', description: 'Open short blocks, collapse long ones' },
      { value: 'collapsed', description: 'Collapse every block to its file name' }
    ]
  },
  mouse: { hint: 'Turn mouse support on or off:', options: ['on', 'off'] },
  workspace: { hint: 'Enter a workspace directory path.' },
  temp: { hint: 'Enter a temperature from 0 to 2.' },
  temperature: { hint: 'Enter a temperature from 0 to 2.' },
  approve: {
    hint: 'Enable or disable destructive-action approval:',
    completionHint: 'Press Enter to save this setting.',
    options: ['on', 'off']
  },
  mode: {
    hint: 'Choose a mode:',
    completionHint: 'Press Enter to switch modes.',
    options: [
      { value: 'plan', description: 'Read-only planning mode' },
      { value: 'build', description: 'Make requested changes' },
      { value: 'computer', description: 'Use programs on your desktop' }
    ]
  }
};
const MODE_COLORS = {
  build: [114, 205, 154],
  plan: [111, 174, 225],
  computer: [240, 120, 120]
};

const CSI_KEYS = {
  '\x1b[A': 'up',
  '\x1b[B': 'down',
  '\x1b[C': 'right',
  '\x1b[D': 'left',
  '\x1b[H': 'home',
  '\x1b[F': 'end',
  '\x1b[1~': 'home',
  '\x1b[7~': 'home',
  '\x1b[4~': 'end',
  '\x1b[8~': 'end',
  '\x1b[3~': 'delete',
  '\x1b[5~': 'pageup',
  '\x1b[6~': 'pagedown',
  '\x1b[1;5A': 'ctrl+up',
  '\x1b[1;5B': 'ctrl+down',
  '\x1b[1;2A': 'shift+up',
  '\x1b[1;2B': 'shift+down',
  '\x1b[1;5C': 'word+right',
  '\x1b[1;5D': 'word+left',
  '\x1b[1;3C': 'word+right',
  '\x1b[1;3D': 'word+left',
  '\x1b[13;2u': 'newline',
  '\x1b[13;5u': 'newline',
  '\x1b[27;2;13~': 'newline',
  '\x1b[27;5;13~': 'newline',
  '\x1b[2~': null,
  '\x1b[Z': 'shift+tab',
  '\x1bOA': 'up',
  '\x1bOB': 'down',
  '\x1bOC': 'right',
  '\x1bOD': 'left',
  '\x1bOH': 'home',
  '\x1bOF': 'end',
  '\x1bOQ': 'f2',
  '\x1b[12~': 'f2'
};

const KEYBIND_ACTIONS = {
  palette: 'ctrl+p',
  details: 'ctrl+t',
  new: 'ctrl+o',
  newConversation: 'ctrl+o',
  historyPrev: 'ctrl+up',
  historyNext: 'ctrl+down',
  refresh: 'ctrl+l',
  copy: 'ctrl+y',
  mode: 'tab',
  permissions: 'shift+tab',
  search: 'ctrl+r',
  editor: 'ctrl+g'
};

const CONTROL_KEYS = {
  0x01: 'ctrl+a',
  0x02: 'ctrl+b',
  0x03: 'ctrl+c',
  0x04: 'ctrl+d',
  0x05: 'ctrl+e',
  0x06: 'ctrl+f',
  0x07: 'ctrl+g',
  0x08: 'backspace',
  0x09: 'tab',
  0x0a: 'newline',
  0x0b: 'ctrl+k',
  0x0c: 'ctrl+l',
  0x0d: 'enter',
  0x0e: 'ctrl+n',
  0x0f: 'ctrl+o',
  0x10: 'ctrl+p',
  0x12: 'ctrl+r',
  0x14: 'ctrl+t',
  0x15: 'ctrl+u',
  0x16: 'paste-image',
  0x17: 'ctrl+w',
  0x19: 'ctrl+y',
  0x7f: 'backspace'
};

const { stripAnsi, charWidth, visibleWidth, sanitize, sanitizeInput, truncatePlain, truncateVisible, padVisible, centerLine, wrapText, hardWrap } = require('../text');

function isLongPaste(text) {
  return text.length > 400 || text.replace(/\n+$/, '').split('\n').length > 4;
}

function formatCount(value) {
  const number = Number(value) || 0;
  if (number < 1000) return String(number);
  return (number / 1000).toFixed(number < 10000 ? 1 : 0) + 'k';
}

function layoutInput(chars, cursor, width) {
  const maxWidth = Math.max(4, Math.floor(width));
  const rows = [];
  let row = { start: 0, end: 0, width: 0, text: '', breakType: 'end' };
  rows.push(row);
  let col = 0;
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    if (ch === '\n') {
      row.end = i;
      row.breakType = 'newline';
      row = { start: i + 1, end: i + 1, width: 0, text: '', breakType: 'end' };
      rows.push(row);
      col = 0;
      continue;
    }
    const cw = charWidth(ch);
    if (col + cw > maxWidth && col > 0) {
      row.end = i;
      row.breakType = 'wrap';
      row = { start: i, end: i, width: 0, text: '', breakType: 'end' };
      rows.push(row);
      col = 0;
    }
    row.text += ch;
    row.width += cw;
    col += cw;
    row.end = i + 1;
  }

  rows[rows.length - 1].end = chars.length;

  let cursorRow = rows.length - 1;
  for (let r = 0; r < rows.length; r += 1) {
    if (cursor >= rows[r].start && cursor <= rows[r].end) {
      cursorRow = r;
      break;
    }
  }

  const active = rows[cursorRow];
  let cursorCol = 0;
  const limit = Math.min(cursor, active.end);
  for (let i = active.start; i < limit; i += 1) cursorCol += charWidth(chars[i]);

  const visibleRows = Math.min(rows.length, MAX_INPUT_ROWS);
  let scroll = 0;
  if (rows.length > visibleRows) {
    scroll = Math.max(0, Math.min(cursorRow - (visibleRows - 1), rows.length - visibleRows));
  }

  return { rows, cursorRow, cursorCol, visibleRows, scroll, width: maxWidth };
}

function detectTrueColor() {
  if (process.env.NO_COLOR) return false;
  if (/truecolor|24bit/i.test(process.env.COLORTERM || '') || process.env.WT_SESSION) return true;
  try {
    return typeof process.stdout.hasColors === 'function' && process.stdout.hasColors(16777216);
  } catch (_) {
    return false;
  }
}

class Screen {
  constructor(opts) {
    const options = opts || {};
    this.stdout = options.stdout || process.stdout;
    this.stdin = options.stdin || process.stdin;
    this.interactive = options.tty !== false && !!this.stdout.isTTY;
    this.model = options.model || 'qwen2.5-coder:3b';
    this.usage = '';
    this.cwd = options.cwd || process.cwd();
    this.status = options.status || 'ready';
    this.mode = options.mode || 'build';
    this.items = [];
    this.input = [];
    this.cursor = 0;
    this.slashSelection = 0;
    this.mentionSelection = 0;
    this._fileCache = null;
    this._fileCacheAt = 0;
    this.history = [];
    this.histIndex = 0;
    this.draft = null;
    this.busy = false;
    this.headerMode = true;
    this.scrollAnchor = null;
    this.notice = '';
    this.completionNotice = '';
    this.commandResult = null;
    this.thinkingTick = 0;
    this.thinkingSweepTick = 0;
    this.thinkingExpanded = !!options.thinkingExpanded;
    this.pendingConfirm = null;
    this.pendingSelection = null;
    this.pendingSecret = null;
    this.secretInput = '';
    this.started = false;
    this.onSubmit = null;
    this.onAbort = null;
    this.onExitRequest = null;
    this.onModeToggle = null;
    this.onNewConversation = null;
    this._keybindMap = {};
    this.provider = options.provider || '';
    this.branch = options.branch || '';
    this.permissionMode = options.permissionMode || 'ask';
    this.codeView = options.codeView === 'auto' ? 'auto' : 'collapsed';
    this.mouse = options.mouse !== false;
    this.welcome = options.welcome || {};
    this.context = null;
    this.todos = [];
    this.queue = [];
    this.pastes = new Map();
    this.customCommands = [];
    this.busySince = 0;
    this.liveTokens = 0;
    this.spinnerTick = 0;
    this.onRewind = null;
    this.onPermissionCycle = null;
    this.onHistory = null;
    this.onEditor = null;
    this._bodyCache = new WeakMap();
    this._detailCache = new WeakMap();
    this._codeBlockClickTargets = new Map();
    this._clickTargets = new Map();
    this._panelCursor = null;
    this._lastKeyAt = 0;
    this._lastChunkAt = 0;
    this._burst = null;
    this._burstTimer = null;
    this._burstLead = null;
    this._lastPaste = null;
    this._shortened = new Map();
    this.onPasteImage = null;
    this.jobs = 0;
    this.spent = null;
    this.computer = false;
    this.voice = '';
    this.voiceLevel = 0;
    this._toolId = 0;
    this._escapeAt = 0;
    this._cols = options.cols || null;
    this._rows = options.rows || null;
    this._trueColor = detectTrueColor();
    this._renderScheduled = false;
    this._renderTimer = null;
    this._animTimer = null;
    this._logoAnimTimer = null;
    this._logoAnimTick = 0;
    this._logoClock = null;
    this.animations = options.animations !== false;
    this._motionUntil = 0;
    this._born = new WeakMap();
    this._quietItems = false;
    this._shown = { tokens: 0, context: null };
    this._busyEndedAt = 0;
    this._renderCost = 0;
    this._noticeTimer = null;
    this._completionNoticeTimer = null;
    this._exitTimer = null;
    this._escTimer = null;
    this._modeTransitionTimer = null;
    this._modeColor = MODE_COLORS[this.mode].slice();
    this._raw = '';
    this._exitArmed = false;
    this._onData = (chunk) => this._ingest(chunk);
    this._onResize = () => this.scheduleRender();
  }

  start() {
    if (this.started) return;
    if (!this.interactive) return;
    this.started = true;
    this._enterTerminal();
    this._setTitle();
    this.stdin.setEncoding('utf8');
    this.stdin.resume();
    this.stdin.on('data', this._onData);
    this.stdout.on('resize', this._onResize);
    this._syncLogoAnimation();
    this.redraw();
  }

  stop() {
    if (!this.started) return;
    if (this.pendingSecret) this._finishSecret(null);
    this.started = false;
    if (this.pendingConfirm) {
      const pending = this.pendingConfirm;
      this.pendingConfirm = null;
      pending.resolve(false);
    }
    if (this.pendingSelection) {
      const pending = this.pendingSelection;
      this.pendingSelection = null;
      pending.resolve(null);
    }
    if (this.stdin.removeListener) this.stdin.removeListener('data', this._onData);
    if (this.stdout.removeListener) this.stdout.removeListener('resize', this._onResize);
    if (this._renderTimer) clearTimeout(this._renderTimer);
    if (this._animTimer) clearInterval(this._animTimer);
    if (this._logoAnimTimer) clearInterval(this._logoAnimTimer);
    if (this._noticeTimer) clearTimeout(this._noticeTimer);
    if (this._completionNoticeTimer) clearTimeout(this._completionNoticeTimer);
    if (this._exitTimer) clearTimeout(this._exitTimer);
    if (this._escTimer) clearTimeout(this._escTimer);
    clearTimeout(this._burstTimer);
    this._burst = null;
    if (this._modeTransitionTimer) clearInterval(this._modeTransitionTimer);
    this._renderTimer = null;
    this._animTimer = null;
    this._logoAnimTimer = null;
    this._noticeTimer = null;
    this._completionNoticeTimer = null;
    this._exitTimer = null;
    this._escTimer = null;
    this._modeTransitionTimer = null;
    this._leaveTerminal();
    if (this.stdin.pause) this.stdin.pause();
    this.stdout.write('\x1b]0;Terminal\x07');
  }

  submitHandler(fn) {
    this.onSubmit = fn;
  }

  promptSecret(prompt) {
    if (!this.started || !this.interactive) {
      return Promise.reject(new Error('Secret input requires an interactive terminal.'));
    }
    if (this.pendingSecret) return Promise.reject(new Error('A secret prompt is already active.'));
    this.input = [];
    this.cursor = 0;
    this.secretInput = '';
    return new Promise((resolve) => {
      this.pendingSecret = { prompt: String(prompt || 'Secret'), resolve };
      this.scheduleRender();
    });
  }

  _finishSecret(value) {
    const pending = this.pendingSecret;
    if (!pending) return;
    this.pendingSecret = null;
    this.input = [];
    this.cursor = 0;
    this.secretInput = '';
    pending.resolve(value);
    this.scheduleRender();
  }

  abortHandler(fn) {
    this.onAbort = fn;
  }

  exitHandler(fn) {
    this.onExitRequest = fn;
  }

  modeHandler(fn) {
    this.onModeToggle = fn;
  }

  newConversationHandler(fn) {
    this.onNewConversation = fn;
  }

  toggleDetails() {
    this.thinkingExpanded = !this.thinkingExpanded;
    this.scheduleRender();
    return this.thinkingExpanded;
  }

  setThinkingExpanded(value) {
    this.thinkingExpanded = !!value;
    this.scheduleRender();
  }

  isThinkingExpanded() {
    return this.thinkingExpanded;
  }

  setKeybinds(bindings) {
    const map = {};
    for (const [action, key] of Object.entries(bindings || {})) {
      const canonical = KEYBIND_ACTIONS[action];
      if (canonical && typeof key === 'string' && key.trim()) {
        map[key.trim().toLowerCase()] = canonical;
      }
    }
    this._keybindMap = map;
  }

  setMode(mode) {
    if (!MODE_COLORS[mode]) throw new Error('Invalid mode: ' + mode);
    if (this.mode === mode) return;
    const from = this._modeColor.slice();
    const to = MODE_COLORS[mode];
    this.mode = mode;
    if (this._modeTransitionTimer) clearInterval(this._modeTransitionTimer);
    let step = 0;
    const steps = 7;
    this._modeTransitionTimer = setInterval(() => {
      step += 1;
      const progress = step / steps;
      this._modeColor = from.map((value, index) =>
        Math.round(value + (to[index] - value) * progress)
      );
      this.scheduleRender();
      if (step >= steps) {
        clearInterval(this._modeTransitionTimer);
        this._modeTransitionTimer = null;
      }
    }, 28);
    this.scheduleRender();
  }

  setInfo(patch) {
    const next = patch || {};
    if (next.model != null) this.model = String(next.model);
    if (next.provider != null) this.provider = String(next.provider);
    if (next.cwd != null) this.cwd = String(next.cwd);
    if (next.branch != null) this.branch = String(next.branch);
    if (next.status != null) this.status = String(next.status);
    if (next.usage != null) this.usage = String(next.usage);
    if (next.permissionMode != null) this.permissionMode = String(next.permissionMode);
    if (next.context !== undefined) this.context = next.context;
    if (next.spent !== undefined) this.spent = next.spent;
    if (next.computer != null) this.computer = !!next.computer;
    if (next.jobs != null) this.jobs = Number(next.jobs) || 0;
    if (next.liveTokens != null) this.liveTokens = Number(next.liveTokens) || 0;
    this.scheduleRender();
  }

  setBusy(value) {
    const next = !!value;
    if (next && !this.busy) {
      this.busySince = Date.now();
      this.liveTokens = 0;
    }
    if (!next) this.busySince = 0;
    const ended = this.busy && !next;
    this.busy = next;
    if (ended) {
      this._busyEndedAt = Date.now();
      this._animate(900);
    }
    this._syncTimer();
    this._setTitle();
    this.scheduleRender();
  }

  setNotice(text, duration) {
    this.notice = sanitize(text || '');
    if (this._noticeTimer) clearTimeout(this._noticeTimer);
    if (this.notice) {
      this._noticeTimer = setTimeout(() => {
        this.notice = '';
        this._noticeTimer = null;
        this.scheduleRender();
      }, duration || 1800);
    }
    this.scheduleRender();
  }

  _codeBlocks() {
    const blocks = [];
    for (const item of this.items) {
      if (!item || item.kind !== 'assistant' || !item.text) continue;
      extractCodeBlocks(item.text).forEach((code, blockIndex) => {
        blocks.push({ item, blockIndex, code });
      });
    }
    return blocks;
  }

  _copyCode(code) {
    const value = String(code == null ? '' : code);
    copyToClipboard(value).then(
      () => this.setNotice(`Copied ${value.split('\n').length} line(s) to the clipboard`, 1800),
      (err) => this.setNotice(`Copy failed: ${err && err.message ? err.message : err}`, 3200)
    );
  }

  copyCodeBlock(item, blockIndex) {
    const blocks = item && item.text ? extractCodeBlocks(item.text) : [];
    const code = blocks[blockIndex];
    if (code == null) {
      this.setNotice('No code block to copy', 1800);
      return false;
    }
    this._copyCode(code);
    return true;
  }

  copyLastCodeBlock() {
    const blocks = this._codeBlocks();
    if (!blocks.length) {
      this.setNotice('No code block to copy', 1800);
      return false;
    }
    const last = blocks[blocks.length - 1];
    return this.copyCodeBlock(last.item, last.blockIndex);
  }

  setCompletionNotice(text, duration) {
    this.completionNotice = sanitize(text || '');
    if (this._completionNoticeTimer) clearTimeout(this._completionNoticeTimer);
    if (this.completionNotice) {
      this._completionNoticeTimer = setTimeout(() => {
        this.completionNotice = '';
        this._completionNoticeTimer = null;
        this.scheduleRender();
      }, duration || 3000);
    }
    this.scheduleRender();
  }

  reset() {
    this.items = [];
    this.input = [];
    this.cursor = 0;
    this.busy = false;
    this.busySince = 0;
    this.headerMode = true;
    this.scrollAnchor = null;
    this.pendingConfirm = null;
    this.notice = '';
    this.completionNotice = '';
    this.todos = [];
    this.queue = [];
    this.pastes = new Map();
    this.context = null;
    this.histIndex = this.history.length;
    this.draft = null;
    this._syncLogoAnimation();
    if (this._noticeTimer) clearTimeout(this._noticeTimer);
    if (this._completionNoticeTimer) clearTimeout(this._completionNoticeTimer);
    this._noticeTimer = null;
    this._completionNoticeTimer = null;
    this._syncTimer();
    this.scheduleRender();
  }

  user(text) {
    // The conversation shows the short form; the model received all of it.
    const value = String(text == null ? '' : text);
    this.items.push({ kind: 'user', text: this._shortened.get(value) || value });
    this.headerMode = false;
    this._syncLogoAnimation();
    this.scrollAnchor = null;
    this.scheduleRender();
  }

  restoreConversation(messages) {
    this._quietItems = true;
    this.items = [];
    for (const message of messages || []) {
      if (!message || !['user', 'assistant'].includes(message.role) || !message.content) continue;
      this.items.push({ kind: message.role, text: String(message.content) });
    }
    this.headerMode = this.items.length === 0;
    this._syncLogoAnimation();
    this.scrollAnchor = null;
    this.scheduleRender();
  }

  beginThinking() {
    const last = this.items[this.items.length - 1];
    if (!last || last.kind !== 'assistant' || last.text) {
      this.items.push({ kind: 'assistant', text: '', thinking: true, progress: '' });
    } else {
      last.thinking = true;
      last.progress = '';
    }
    this._syncTimer();
    this.scheduleRender();
  }

  thinkingStatus(text) {
    const last = this.items[this.items.length - 1];
    if (!last || last.kind !== 'assistant' || !last.thinking) return;
    last.progress = sanitize(text || '');
    this.scheduleRender();
  }

  assistantDelta(text) {
    const chunk = String(text == null ? '' : text);
    if (!chunk) return;
    let last = this.items[this.items.length - 1];
    if (!last || last.kind !== 'assistant') {
      last = { kind: 'assistant', text: '', thinking: false };
      this.items.push(last);
    }
    last.thinking = false;
    last.text += chunk;
    if (last.text.length > MAX_ITEM_CHARS) {
      last.text = last.text.slice(0, MAX_ITEM_CHARS) + '\n…';
    }
    this._syncTimer();
    this.scheduleRender();
  }

  assistantDone() {
    const last = this.items[this.items.length - 1];
    if (last && last.kind === 'assistant') {
      last.thinking = false;
      if (!last.text) this.items.pop();
    }
    this._syncTimer();
    this.scheduleRender();
  }

  toolStart(name, args, status) {
    const last = this.items[this.items.length - 1];
    if (last && last.kind === 'assistant') {
      const text = String(last.text || '').trim();
      const marked = liveStatusFromText(text);
      last.thinking = false;
      if (!text || (status && (normalizeStatus(text) === normalizeStatus(status) || marked === normalizeStatus(status)))) {
        this.items.pop();
      }
    }
    const values = args && typeof args === 'object' ? args : {};
    this._toolId += 1;
    const id = this._toolId;
    this.items.push({
      kind: 'tool',
      id,
      name: String(name || 'tool'),
      action: sanitize(status || describeToolAction(name, args)),
      command: name === 'shell_exec' ? sanitize(values.command || '') : '',
      path: values.path || values.destination || '',
      status: 'running',
      live: '',
      summary: ''
    });
    this._syncTimer();
    this.scheduleRender();
    return id;
  }

  toolEnd(name, ok, summary, detail) {
    const extra = detail || {};
    for (let i = this.items.length - 1; i >= 0; i -= 1) {
      const item = this.items[i];
      if (item.kind === 'tool' && item.status === 'running' && (extra.id == null || item.id === extra.id)) {
        item.endedAt = Date.now();
        this._animate(750);
        item.status = extra.declined ? 'declined' : ok && !extra.failed ? 'ok' : 'error';
        item.summary = truncatePlain(sanitize(summary || '').replace(/\s+/g, ' ').trim(), 240);
        item.output = sanitize(extra.output || '');
        item.diff = extra.diff && extra.diff.rows && extra.diff.rows.length ? extra.diff : null;
        if (extra.path) item.path = extra.path;
        item.live = '';
        // The task panel already shows the result of a list update.
        if (item.name === 'todo_write' && item.status === 'ok') this.items.splice(i, 1);
        break;
      }
    }
    this._syncTimer();
    this.scheduleRender();
  }

  note(text) {
    this.items.push({ kind: 'note', text: String(text == null ? '' : text) });
    this.headerMode = false;
    this._syncLogoAnimation();
    this.scrollAnchor = null;
    this.scheduleRender();
  }

  error(text) {
    this.items.push({ kind: 'error', text: String(text == null ? '' : text) });
    this.headerMode = false;
    this._syncLogoAnimation();
    this.scrollAnchor = null;
    this.scheduleRender();
  }

  confirm(question, options) {
    const opts = options || {};
    const draft = this.input.slice();
    const draftCursor = this.cursor;
    return new Promise((resolve) => {
      const reasons = Array.isArray(opts.reasons) ? opts.reasons.map((reason) => sanitize(reason)) : [];
      this.pendingConfirm = {
        question: sanitize(question == null ? 'Continue?' : question),
        title: sanitize(opts.title || (opts.approval ? 'Approval needed' : 'Please confirm')),
        allowAlways: opts.allowAlways !== false && !reasons.length,
        alwaysLabel: opts.alwaysLabel ? sanitize(opts.alwaysLabel) : '',
        yesLabel: opts.yesLabel,
        noLabel: opts.noLabel,
        approval: !!opts.approval,
        feedback: !!opts.feedback,
        command: opts.command != null ? String(opts.command) : null,
        cwd: opts.cwd || '',
        path: opts.path || '',
        diff: opts.diff || null,
        reasons,
        scroll: 0,
        typing: !!opts.freeText,
        freeText: !!opts.freeText,
        selected: 0,
        // A key meant for the message being typed must not approve anything.
        armedAt: Date.now() + (Date.now() - this._lastKeyAt < 1200 ? 450 : 0),
        resolve: (value) => {
          this.input = draft;
          this.cursor = draftCursor;
          this._setTitle();
          resolve(value);
        }
      };
      // For a risky action, Enter alone must not be enough.
      if (reasons.length) this.pendingConfirm.selected = this._confirmChoices().length - 1;
      this.input = [];
      this.cursor = 0;
      if (this.interactive && this.started && opts.approval) this.stdout.write('\x07');
      this._setTitle();
      this.scheduleRender();
    });
  }

  selectOption(question, options, current, extra) {
    const choices = [];
    const seen = new Set();
    for (const option of options || []) {
      const value = typeof option === 'string' ? option : option && option.value;
      if (typeof value !== 'string' || !value || seen.has(value)) continue;
      seen.add(value);
      choices.push({
        value,
        label: sanitize(typeof option === 'string' ? value : option.label || value).replace(/\s+/g, ' '),
        description: sanitize(typeof option === 'string' ? '' : option.description || '').replace(/\s+/g, ' ')
      });
    }
    if (!choices.length) return Promise.resolve(null);
    const draft = this.input.slice();
    return new Promise((resolve) => {
      this.input = [];
      this.cursor = 0;
      this.pendingSelection = {
        question: sanitize(question || 'Select an option'),
        detail: extra && extra.detail ? sanitize(extra.detail) : '',
        options: choices,
        query: '',
        selected: Math.max(0, choices.findIndex((choice) => choice.value === current)),
        current,
        resolve: (value) => {
          this.input = draft;
          this.cursor = draft.length;
          resolve(value);
        }
      };
      this.scheduleRender();
    });
  }

  _openCommandPalette() {
    if (this.busy || this.pendingConfirm || this.pendingSelection) return;
    const options = this._commands().map((command) => ({
      value: '/' + command.name + (command.takesArgs ? ' ' : ''),
      label: '/' + command.name,
      description: command.description
    }));
    this.selectOption('Command palette', options).then((value) => {
      if (value) this.setInput(value);
    });
  }

  getInput() {
    return this.input.join('');
  }

  setInput(text) {
    this.input = Array.from(sanitizeInput(text));
    this.cursor = this.input.length;
    this.slashSelection = 0;
    this.histIndex = this.history.length;
    this.draft = null;
    this.scheduleRender();
  }

  dimensions() {
    const cols = this._cols || this.stdout.columns || 80;
    const rows = this._rows || this.stdout.rows || 24;
    return { cols: Math.max(20, cols), rows: Math.max(6, rows) };
  }

  scheduleRender() {
    if (!this.started || this._renderScheduled) return;
    this._renderScheduled = true;
    this._renderTimer = setTimeout(() => {
      this._renderScheduled = false;
      this._renderTimer = null;
      this.render();
    }, this.busy ? 30 : 10);
  }

  _syncLogoAnimation() {
    const shouldAnimate = this.started && this.headerMode && this.animations;
    if (shouldAnimate && !this._logoAnimTimer) {
      this._logoClock = 0;
      let last = Date.now();
      this._logoAnimTimer = setInterval(() => {
        const now = Date.now();
        // After sleep or a stall, carry on instead of jumping ahead.
        const step = Math.min(120, Math.max(0, now - last));
        last = now;
        const before = phaseAt(this._logoClock);
        // The word stays while a message is being typed or a menu is open.
        const calm = this.input.length > 0 || this.pendingSelection || this.pendingConfirm || this.pendingSecret || this.commandResult || this._suspended;
        if (before.kind === 'hold' && calm && before.time + step >= TIMING.hold) return;
        this._logoClock += step;
        const phase = phaseAt(this._logoClock);
        if (phase.kind !== 'hold' || before.kind !== 'hold') {
          this._logoAnimTick = 0;
          this.scheduleRender();
          return;
        }
        // One slow sweep every few seconds; nothing is drawn in between.
        const tick = Math.floor(phase.time / 90) % 60;
        if (tick !== this._logoAnimTick) {
          this._logoAnimTick = tick;
          if (tick <= 32) this.scheduleRender();
        }
      }, 30);
    } else if (!shouldAnimate && this._logoAnimTimer) {
      clearInterval(this._logoAnimTimer);
      this._logoAnimTimer = null;
      this._logoAnimTick = 0;
      this._logoClock = null;
    }
  }

  render() {
    if (!this.started || this._suspended) return;
    const { cols, rows } = this.dimensions();
    const frame = this._compose(cols, rows);
    const dimBackground = !!this.commandResult;
    const background = dimBackground ? '\x1b[48;5;233m' : C.bgDark;
    const size = `${cols}x${rows}`;
    const full = this._frameSize !== size || !this._frameLines;
    let changed = full ? C.reset + ESC + '2J' : '';
    const next = new Array(rows);
    for (let i = 0; i < rows; i += 1) {
      const line = frame.lines[i] || '';
      const isDialogRow = frame.dialogRows && frame.dialogRows.has(i);
      const dim = dimBackground && !isDialogRow ? '\x1b[2m' : '';
      // Unstyled text must follow the theme, not the terminal's own colour.
      const base = background + (dimBackground ? '' : C.text) + dim;
      const restoreStyle = '\x1b[0m' + base;
      const painted = isDialogRow
        ? background + line
        : base + line.replace(/\x1b\[0m/g, restoreStyle);
      next[i] = painted;
      // Only rows that differ are sent, which removes flicker over slow links.
      if (full || this._frameLines[i] !== painted) {
        changed += ESC + (i + 1) + ';1H' + painted + background + ESC + 'K' + C.reset;
      }
    }
    this._frameLines = next;
    this._frameSize = size;
    const cursor = frame.cursor
      ? ESC + frame.cursor.row + ';' + frame.cursor.col + 'H' + ESC + '?25h'
      : ESC + '?25l';
    if (!changed && cursor === this._frameCursor) return;
    this._frameCursor = cursor;
    this.stdout.write(ESC + '?2026h' + (changed ? ESC + '?25l' + changed : '') + cursor + ESC + '?2026l');
  }

  renderToString(cols, rows) {
    const oldCols = this._cols;
    const oldRows = this._rows;
    this._cols = cols;
    this._rows = rows;
    const frame = this._compose(cols, rows);
    this._cols = oldCols;
    this._rows = oldRows;
    return frame.lines.join('\n');
  }

  _compose(cols, rows) {
    const lines = new Array(rows).fill('');
    lines[0] = this._topBar(cols);
    lines[1] = this._rule(cols);
    const { layout, boxLines, above, boxTop, chatTop, chatHeight, contentCols, panelCursor } = this._chatGeometry(cols, rows);
    const { boxX } = this._boxGeometry(cols);

    if (this.headerMode) {
      const available = Math.max(0, boxTop - 2);
      if (available > 0) {
        const welcome = this._welcomeLines(Math.max(18, cols - 2), available);
        const start = 2 + Math.max(0, Math.floor((available - welcome.length) / 2));
        for (let i = 0; i < welcome.length && start + i < boxTop; i += 1) lines[start + i] = ' ' + welcome[i];
      }
    } else if (chatHeight > 0) {
      const all = this._chatLines(contentCols);
      const end = this.scrollAnchor == null ? all.length : Math.min(all.length, Math.max(0, this.scrollAnchor));
      const slice = all.slice(Math.max(0, end - chatHeight), end);
      for (let i = 0; i < chatHeight; i += 1) lines[chatTop + i] = '  ' + (slice[i] || '');
    }
    for (let i = 0; i < above.length && boxTop + i < rows - 1; i += 1) lines[boxTop + i] = above[i];
    const inputTop = boxTop + above.length;
    for (let i = 0; i < boxLines.length && inputTop + i < rows - 1; i += 1) lines[inputTop + i] = ' '.repeat(boxX) + boxLines[i];
    lines[rows - 1] = this._statusLine(cols);

    let cursor = null;
    const at = (row, col) => ({ row: Math.max(1, Math.min(rows - 1, row)), col: Math.max(1, Math.min(cols, col)) });
    if (panelCursor) cursor = at(inputTop + 1 + panelCursor.row, boxX + panelCursor.col);
    else if (!this.pendingConfirm && !this.pendingSelection) {
      cursor = at(inputTop + 2 + (layout.cursorRow - layout.scroll), boxX + 5 + layout.cursorCol);
    }
    const frame = { lines, cursor };
    if (this.commandResult) {
      frame.dialogRows = this._drawCommandResultDialog(frame.lines, cols, rows);
      frame.cursor = null;
    }
    return frame;
  }

  showCommandResult(text, options) {
    const opts = options || {};
    this.commandResult = {
      text: opts.markup ? String(text == null ? '' : text) : sanitize(text),
      error: !!opts.error,
      title: opts.title || '',
      scroll: 0
    };
    this.scheduleRender();
  }

  _drawCommandResultDialog(lines, cols, rows) {
    const result = this.commandResult;
    const width = Math.max(12, Math.min(110, cols - 2));
    const innerWidth = width - 4;
    const body = wrapText(result.text, innerWidth);
    const height = Math.min(rows, Math.max(5, Math.min(body.length + 3, rows - 2)));
    const bodyRows = Math.max(1, height - 3);
    const maxScroll = Math.max(0, body.length - bodyRows);
    result.scroll = Math.max(0, Math.min(result.scroll, maxScroll));
    const visibleBody = body.slice(result.scroll, result.scroll + bodyRows);
    const title = result.title || (result.error ? 'Command error' : 'Command result');
    const topPrefix = '╭─ ' + C.accent + title + C.reset + ' ';
    const top = topPrefix + '─'.repeat(Math.max(0, width - visibleWidth(topPrefix) - 1)) + '╮';
    const footer = C.grayDim + '↑/↓ scroll  ·  Enter/Esc close' + C.reset;
    const bottom = '╰' + '─'.repeat(width - 2) + '╯';
    const panelize = (text) =>
      C.bgPanel + text.replace(/\x1b\[0m/g, '\x1b[0m' + C.bgPanel) + C.bgPanel;
    const modalLines = [panelize(top)];
    for (let i = 0; i < bodyRows; i += 1) {
      const style = result.error ? C.red : C.text;
      const line = truncateVisible(style + (visibleBody[i] || '') + C.reset, innerWidth);
      modalLines.push(
        panelize(C.border + '│' + C.reset + ' ' + line +
          ' '.repeat(Math.max(0, innerWidth - visibleWidth(line))) + ' ' +
          C.border + '│' + C.reset)
      );
    }
    const hint = truncateVisible(footer, innerWidth);
    modalLines.push(
      panelize(C.border + '│' + C.reset + ' ' + hint +
        ' '.repeat(Math.max(0, innerWidth - visibleWidth(hint))) + ' ' +
        C.border + '│' + C.reset)
    );
    modalLines.push(panelize(bottom));

    const startRow = Math.max(0, Math.floor((rows - modalLines.length) / 2));
    const dialogRows = new Set();
    for (let i = 0; i < modalLines.length && startRow + i < rows; i += 1) {
      const line = modalLines[i];
      const row = startRow + i;
      lines[row] = ' '.repeat(Math.max(0, Math.floor((cols - visibleWidth(line)) / 2))) + line;
      dialogRows.add(row);
    }
    return dialogRows;
  }

  _scrollCommandResult(delta) {
    if (!this.commandResult) return false;
    this.commandResult.scroll = Math.max(0, this.commandResult.scroll + delta);
    this.scheduleRender();
    return true;
  }

  _closeCommandResult() {
    if (!this.commandResult) return false;
    this.commandResult = null;
    this.scheduleRender();
    return true;
  }

  _boxGeometry(cols) {
    const boxW = Math.max(18, cols - 2);
    return { boxW, boxX: 1, innerW: Math.max(4, boxW - 6) };
  }

  _boxTitle() {
    if (this.pendingSecret) return this.pendingSecret.prompt;
    return '';
  }

  _boxHint() {
    if (this.pendingSecret) return 'Typing is hidden  ' + S.sep + '  Enter save  ' + S.sep + '  Esc cancel';
    return '';
  }

  _selectionVisibleRows() {
    if (!this.pendingSelection) return 1;
    const room = this.dimensions().rows - 9;
    return Math.max(1, Math.min(12, this._selectionOptions().length || 1, room));
  }

  _slashSuggestions() {
    if (this.busy || this.pendingConfirm || this.pendingSelection || this.pendingSecret) return [];
    const beforeCursor = this.input.slice(0, this.cursor).join('');
    if (!beforeCursor.startsWith('/') || /\s/.test(beforeCursor)) return [];
    const query = beforeCursor.slice(1).toLocaleLowerCase('tr');
    const commands = this._commands();
    const starting = commands.filter((command) => command.name.toLocaleLowerCase('tr').startsWith(query));
    const matches = starting.length
      ? starting
      : commands.filter((command) => query.length > 1 && command.name.toLocaleLowerCase('tr').includes(query));
    if (this.slashSelection >= matches.length) this.slashSelection = Math.max(0, matches.length - 1);
    return matches;
  }

  _slashArgumentState() {
    if (this.busy || this.pendingConfirm || this.pendingSelection) return null;
    const beforeCursor = this.input.slice(0, this.cursor).join('');
    const match = /^\/([^\s]+)\s+([\s\S]*)$/.exec(beforeCursor);
    if (!match) return null;
    const command = match[1].toLowerCase();
    const config = SLASH_ARGUMENTS[command];
    if (!config) return null;
    const args = match[2];
    const firstArgument = args.split(/\s/, 1)[0];
    const hasAdditionalArguments = /\s/.test(args);
    const options = typeof config.options === 'function'
      ? config.options()
      : config.options || [];
    const normalizedOptions = options.map((option) =>
      typeof option === 'string'
        ? { value: option, label: option, description: '' }
        : {
            ...option,
            label: option.label || option.value,
            description: option.description || ''
          }
    );
    const matches = hasAdditionalArguments
      ? []
      : normalizedOptions.filter((option) =>
          option.value.toLocaleLowerCase('tr').startsWith(firstArgument.toLocaleLowerCase('tr'))
        );
    const completedOption = normalizedOptions.some((option) =>
      option.value.toLocaleLowerCase('tr') === firstArgument.toLocaleLowerCase('tr')
    );
    if (this.slashSelection >= matches.length) {
      this.slashSelection = Math.max(0, matches.length - 1);
    }
    return {
      command,
      hint: hasAdditionalArguments && completedOption
        ? config.completionHint || 'Press Enter to apply this selection.'
        : matches.length === 0 && firstArgument && normalizedOptions.length
          ? `No match. Available: ${normalizedOptions.map((option) => option.value).join(', ')}.`
          : config.hint,
      options: normalizedOptions,
      matches
    };
  }

  _acceptSlashSuggestion(suggestions) {
    const command = suggestions[this.slashSelection];
    if (!command) return false;
    const value = '/' + command.name + (command.takesArgs ? ' ' : '');
    this.input = Array.from(value);
    this.cursor = this.input.length;
    this.slashSelection = 0;
    this.scheduleRender();
    return true;
  }

  _acceptSlashArgumentSuggestion(state) {
    const option = state.matches[this.slashSelection];
    if (!option) return false;
    const text = this.getInput();
    const before = this.input.slice(0, this.cursor).join('');
    const commandEnd = before.indexOf(' ');
    if (commandEnd < 0) return false;
    let argumentStart = commandEnd + 1;
    while (argumentStart < before.length && /\s/.test(before[argumentStart])) argumentStart += 1;
    while (argumentStart > commandEnd + 1 && /\s/.test(before[argumentStart - 1])) argumentStart -= 1;
    const next = before.slice(0, argumentStart) + option.value + ' ' + this.input.slice(this.cursor).join('');
    this.input = Array.from(next);
    this.cursor = Array.from(before.slice(0, argumentStart) + option.value + ' ').length;
    this.slashSelection = 0;
    this.scheduleRender();
    return true;
  }

  _workspaceFiles() {
    const now = Date.now();
    if (this._fileCache && now - this._fileCacheAt < 5000) return this._fileCache;
    const ignored = new Set(['node_modules', '.git', '.archive', '.fynext', '.idea', 'dist', 'out', 'coverage']);
    const files = [];
    const walk = (directory, depth) => {
      if (depth > 8 || files.length >= 3000) return;
      let entries;
      try {
        entries = fs.readdirSync(directory, { withFileTypes: true });
      } catch (_) {
        return;
      }
      for (const entry of entries) {
        if (files.length >= 3000) return;
        if (entry.name.startsWith('.') && entry.name !== '.gitignore') continue;
        const absolute = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          if (!ignored.has(entry.name)) walk(absolute, depth + 1);
        } else if (entry.isFile()) {
          files.push(path.relative(this.cwd, absolute).replace(/\\/g, '/'));
        }
      }
    };
    walk(this.cwd, 0);
    this._fileCache = files.sort();
    this._fileCacheAt = now;
    return this._fileCache;
  }

  _mentionSuggestions() {
    if (this.pendingConfirm || this.pendingSelection || this.pendingSecret) return [];
    const before = this.input.slice(0, this.cursor).join('');
    const at = before.lastIndexOf('@');
    if (at < 0 || (at > 0 && !/\s/.test(before[at - 1]))) return [];
    const token = before.slice(at + 1);
    if (/\s/.test(token)) return [];
    const matches = fuzzyFilter(token, this._workspaceFiles()).slice(0, 20);
    if (this.mentionSelection >= matches.length) {
      this.mentionSelection = Math.max(0, matches.length - 1);
    }
    return matches;
  }

  _activeSuggestions() {
    const slash = this._slashSuggestions();
    if (slash.length) {
      return {
        kind: 'slash',
        selected: this.slashSelection,
        items: slash.map((command) => ({
          value: '/' + command.name + (command.takesArgs ? ' ' : ''),
          label: '/' + command.name,
          description: command.description
        }))
      };
    }
    const argumentState = this._slashArgumentState();
    if (argumentState && argumentState.matches.length) {
      return {
        kind: 'slash-argument',
        selected: this.slashSelection,
        items: argumentState.matches
      };
    }
    const mentions = this._mentionSuggestions();
    if (mentions.length) {
      return {
        kind: 'mention',
        selected: this.mentionSelection,
        items: mentions.map((file) => ({ value: file, label: '@' + file, description: '' }))
      };
    }
    return null;
  }

  _acceptMention(file) {
    const text = this.getInput();
    const before = this.input.slice(0, this.cursor).join('');
    const at = before.lastIndexOf('@');
    if (at < 0) return false;
    const inserted = /\s/.test(file) ? `@"${file}"` : '@' + file;
    const next = text.slice(0, at) + inserted + ' ' + this.input.slice(this.cursor).join('');
    this.input = Array.from(next);
    this.cursor = Array.from(text.slice(0, at) + inserted + ' ').length;
    this.mentionSelection = 0;
    this.scheduleRender();
    return true;
  }

  /** Everything between the conversation and the input: tasks, activity, queue, suggestions. */
  _suggestionLines(cols) {
    const before = this._todoLines(cols).concat(this._activityLines(cols));
    if (!this.pendingConfirm && !this.pendingSelection) {
      for (const text of this.queue.slice(-3)) {
        before.push(' ' + C.grayDim + S.up2 + ' next: ' + truncatePlain((this._shortened.get(text) || text).replace(/\s+/g, ' '), Math.max(8, cols - 12)) + C.reset);
      }
    }
    const state = this._activeSuggestions();
    const lines = before.concat(this._completionNoticeLines(cols));
    if (!state || !state.items.length) {
      const argumentState = this._slashArgumentState();
      if (!argumentState || !argumentState.hint) {
        return lines.length || this.headerMode || this.dimensions().rows < 16 ? lines : [''];
      }
      return lines.concat(['   ' + C.grayDim + truncatePlain(argumentState.hint, Math.max(1, cols - 5)) + C.reset]);
    }
    const { rows } = this.dimensions();
    const layout = this._layout();
    const maxRows = Math.max(1, Math.min(8, rows - layout.visibleRows - before.length - 7));
    const start = Math.max(0, Math.min(state.selected - maxRows + 1, state.items.length - maxRows));
    const visible = state.items.slice(start, start + maxRows);
    const labelWidth = Math.min(Math.floor(cols * 0.6), Math.max(...state.items.map((item) => visibleWidth(item.label))));
    return lines.concat(visible.map((item, index) => {
      const selected = start + index === state.selected;
      const label = padVisible(truncatePlain(item.label, labelWidth), labelWidth);
      const description = truncatePlain(item.description || '', Math.max(0, cols - labelWidth - 8));
      return selected
        ? ' ' + C.accent + S.prompt + ' ' + C.white + C.bold + label + C.reset + C.gray + (description ? '  ' + description : '') + C.reset
        : '   ' + C.accentBright + label + C.reset + C.grayDim + (description ? '  ' + description : '') + C.reset;
    }));
  }

  _completionNoticeLines(cols) {
    if (!this.completionNotice) return [];
    const { boxW } = this._boxGeometry(cols);
    const innerWidth = Math.max(1, boxW - 4);
    const message = truncatePlain('✓ ' + this.completionNotice, innerWidth);
    const padding = ' '.repeat(Math.max(0, innerWidth - visibleWidth(message)));
    const top = C.accent + '╭' + '─'.repeat(boxW - 2) + '╮' + C.reset;
    const body = C.accent + '│' + C.reset + C.bgPanel + C.accentBright + C.bold +
      message + padding + C.reset + C.bgPanel + C.accent + '│' + C.reset;
    const bottom = C.accent + '╰' + '─'.repeat(boxW - 2) + '╯' + C.reset;
    return [top, body, bottom];
  }

  _boxLines(layout, cols) {
    this._panelCursor = null;
    if (this.pendingSelection) return this._selectionLines(cols);
    if (this.pendingConfirm) return this._confirmLines(cols);

    const typed = this.input.length > 0;
    const shell = !this.pendingSecret && this.input[0] === '!';
    const tone = this.pendingSecret ? C.yellow : shell ? C.yellow : this.mode === 'computer' ? C.red : this.mode === 'plan' ? C.blue : this.busy ? C.border : C.accentDark;
    const marker = (shell ? C.yellow + '!' : C.accent + S.prompt) + C.reset + ' ';
    const rows = [];
    for (let i = layout.scroll; i < layout.scroll + layout.visibleRows; i += 1) {
      const text = (layout.rows[i] && layout.rows[i].text) || '';
      rows.push((i === 0 ? marker : '  ') + C.text + text + C.reset);
    }
    if (!typed) {
      const hint = this.pendingSecret
        ? ''
        : this.busy
          ? 'Type a follow-up; it is sent at the next step'
          : this.mode === 'computer' ? 'Say what to do on this computer, for example: open Firefox'
          : this.headerMode ? 'Describe a task, or ask about this project' : 'Reply, or start a new task';
      rows[0] = marker + C.grayDim + truncatePlain(hint, layout.width) + C.reset;
    }
    if (layout.rows.length > layout.visibleRows) {
      rows[0] = rows[0].replace(/^/, '');
    }
    const extra = layout.rows.length > layout.visibleRows ? `${layout.rows.length} lines` : '';
    const box = this._frameBox(cols, this._boxTitle() ? C.yellow + this._boxTitle() : '', rows, this._boxHint() || extra, tone);
    if (!this._moving() || this.pendingSecret) return box;
    const { boxW } = this._boxGeometry(cols);
    if (this.busy) {
      return motion.orbit(box, 0, boxW, (Date.now() - this.busySince) / 28, this.mode === 'computer' ? C.red : this.mode === 'plan' ? C.blue : C.accentBright);
    }
    const age = Date.now() - this._busyEndedAt;
    if (age > 800) return box;
    const color = motion.flash(tone, age, 800, 0.55);
    return this._frameBox(cols, this._boxTitle() ? C.yellow + this._boxTitle() : '', rows, this._boxHint() || extra, color);
  }

  /** Colour of one logo cell: a gradient, with a soft light passing over it. */
  _logoColor(x, y, width, height, cell) {
    const glowRadius = Math.max(3, width * 0.07);
    const center = -3 * glowRadius + (Math.min(31, this._logoAnimTick) / 31) * (width + 6 * glowRadius);
    const glow = 0.42 * Math.exp(-0.5 * ((x - center) / glowRadius) ** 2);
    if (!this._trueColor) {
      const palette = [C.accentBright, C.accent, C.accentDeep, C.accentDark, C.accentDeep, C.accent];
      if (cell && !cell.settled) return cell.alpha < 0.45 ? C.grayDim : palette[y % palette.length];
      if (cell && cell.glow > 0.4) return C.accentBright;
      return glow > 0.24 ? C.accentBright : glow > 0.07 ? C.accent : palette[y % palette.length];
    }
    const stops = [C.accentBright, C.accent, C.accentDeep].map((color) => colorToRgb(color, [255, 175, 95]));
    const scaled = Math.min(1, (x / Math.max(1, width)) * 0.72 + (y / Math.max(1, height)) * 0.28) * (stops.length - 1);
    const stop = Math.min(stops.length - 2, Math.floor(scaled));
    const ground = cell ? colorToRgb(C.bgDark.replace('[48;', '[38;'), [28, 28, 28]) : null;
    const light = ground && ground[0] > 128;
    const rgb = stops[stop].map((channel, index) => {
      const base = channel + (stops[stop + 1][index] - channel) * (scaled - stop);
      const lit = base + (stops[0][index] - base) * (glow > 0.01 ? glow : 0);
      if (!cell) return Math.round(lit);
      // Fade in from the background, and flash softly on landing. Steps of four
      // keep neighbours equal, so less has to be sent to the terminal.
      const flash = lit + ((light ? 60 : 255) - lit) * cell.glow * 0.55;
      return Math.round((ground[index] + (flash - ground[index]) * cell.alpha) / 4) * 4;
    }).map((channel) => Math.min(255, channel));
    return '\x1b[38;2;' + rgb.join(';') + 'm';
  }

  _paintArt(lines, maxWidth, cols) {
    const height = lines.length;
    const phase = this._logoClock == null ? null : phaseAt(this._logoClock);
    if (!phase || phase.kind === 'hold') {
      return lines.map((line, y) => centerLine(Array.from(line).map((char, x) =>
        this._logoColor(x, y, maxWidth, height) + char).join('') + C.reset +
        ' '.repeat(Math.max(0, maxWidth - visibleWidth(line))), cols));
    }
    const offset = Math.max(0, Math.floor((cols - maxWidth) / 2));
    return logoFrame(lines, cols, offset, phase).map((row) => {
      let out = '';
      let color = '';
      for (const cell of row) {
        if (!cell) {
          out += ' ';
          continue;
        }
        const next = this._logoColor(cell.x, cell.y, maxWidth, height, cell);
        if (next !== color) out += next;
        color = next;
        out += cell.char;
      }
      return out + C.reset;
    });
  }

  _topBar(cols) {
    const project = path.basename(this.cwd) || this.cwd;
    const branch = this.branch ? `  (${this.branch})` : '';
    const modeLabel = this.mode.toUpperCase();
    const modeColor = this._trueColor && getTheme() !== 'light'
      ? `\x1b[38;2;${this._modeColor[0]};${this._modeColor[1]};${this._modeColor[2]}m`
      : this.mode === 'computer' ? C.red : this.mode === 'plan' ? C.blue : C.green;
    const model = this.provider && this.provider !== 'ollama' ? `${this.provider}/${this.model}` : this.model;
    let left = `${S.logo} fynext`;
    let middle = `  ${project}${branch}`;
    let right = `${model}  ${modeLabel}`;
    let showModel = true;
    if (visibleWidth(left + middle + right) + 5 > cols) middle = `  ${project}`;
    if (visibleWidth(left + middle + right) + 5 > cols) middle = '';
    if (visibleWidth(left + middle + right) + 5 > cols) {
      showModel = false;
      right = modeLabel;
    }
    const gap = Math.max(1, cols - 2 - visibleWidth(left + middle + right));
    const logoColor = this.busy && this._moving() ? motion.breathe(this.mode === 'computer' ? C.red : this.mode === 'plan' ? C.blue : C.green, C.accentBright, Date.now() - this.busySince) : modeColor;
    return ' ' + logoColor + S.logo + ' ' + C.accentBright + C.bold + 'fynext' + C.reset + C.gray + middle + C.reset +
      ' '.repeat(gap) + (showModel ? C.gray + model + '  ' : '') + modeColor + C.bold + modeLabel + C.reset + ' ';
  }

  _rule(cols, char) {
    const line = (char || '─').repeat(Math.max(0, cols - 2));
    return ' ' + C.border + line + ' ' + C.reset;
  }

  _welcomeLines(cols, maxRows) {
    const info = this.welcome || {};
    const wide = cols >= ART_WIDE_WIDTH + 6 && maxRows >= 21;
    const compact = !wide && cols >= ART_COMPACT_WIDTH + 6 && maxRows >= 11;
    const art = wide ? ART_WIDE : compact ? ART_COMPACT : null;
    const artWidth = wide ? ART_WIDE_WIDTH : ART_COMPACT_WIDTH;
    const block = [];
    if (art) {
      block.push(...this._paintArt(art, artWidth, cols));
    } else {
      block.push(centerLine(C.accentBright + C.bold + 'fynext' + C.reset, cols));
    }
    block.push('');
    block.push(centerLine(C.grayDim + 'Made By:FirexyTeam' + (info.version ? `  ${S.sep}  v${info.version}` : '') + C.reset, cols));

    const width = Math.min(cols - 2, 78);
    const indent = ' '.repeat(Math.max(0, Math.floor((cols - width) / 2)));
    const field = (label, value) => indent + C.grayDim + label.padEnd(9) + C.text + truncatePlain(value, width - 9) + C.reset;
    const details = [];
    const engine = this.provider ? `${this.model}  (${this.provider})` : this.model;
    details.push(field('model', engine));
    details.push(field('folder', this._displayHome(this.cwd) + (this.branch ? `  (${this.branch})` : '')));
    if (info.instructions) details.push(field('rules', info.instructions));
    if (info.recent) details.push(field('last', `${info.recent}  —  /resume`));
    const warnings = [];
    for (const warning of info.warnings || []) {
      wrapText(warning, width - 2).forEach((line, index) => {
        warnings.push(indent + C.yellow + (index === 0 ? '! ' : '  ') + line + C.reset);
      });
    }
    const tips = (info.tips || []).map((tip) => {
      const [command, text] = tip;
      return indent + C.accentBright + command.padEnd(24) + C.grayDim + truncatePlain(text, Math.max(0, width - 24)) + C.reset;
    });
    const logoRows = block.length - 2;
    if (maxRows >= block.length + details.length + 1) block.push('', ...details);
    if (warnings.length) block.push('', ...warnings);
    if (tips.length && maxRows >= block.length + tips.length + 1) block.push('', ...tips);
    if (block.length > maxRows && warnings.length) return warnings.slice(0, maxRows);
    // On the first run the text below comes up while the logo is forming.
    if (art && this._moving() && this._logoClock != null && this._logoClock < TIMING.in) {
      const time = this._logoClock / TIMING.in;
      for (let i = logoRows; i < block.length; i += 1) block[i] = motion.fade(block[i], motion.ease((time - 0.15 - (i - logoRows) * 0.03) / 0.35));
    }
    return block.slice(0, Math.max(1, maxRows));
  }

  _statusLine(cols) {
    const permission = {
      computer: [C.red, '● uses your computer, only on your command'],
      ask: [C.gray, 'ask before changes'],
      edits: [C.yellow, '» auto-accept edits'],
      auto: [C.red, '»» auto-approve']
    }[this.mode === 'build' ? this.permissionMode : this.mode] || [C.blue, 'read-only plan'];
    const left = permission[1] + (cols >= 90 && this.mode !== 'plan' ? this.mode === 'computer' ? ' (tab to leave)' : ' (shift+tab)' : '');
    const parts = [];
    if (this.scrollAnchor != null) parts.push([C.yellow, '↓ End to jump to latest']);
    if (this.notice) parts.push([C.yellow, this.notice]);
    else if (this.input.length === 0 && cols >= 72 && !this.busy) parts.push([C.grayDim, '/ commands  @ files  ! shell  ? help']);
    if (this.jobs) parts.push([C.cyan, `${this.jobs} running (/jobs)`]);
    if (this.voice) {
      const bars = '▁▂▃▄▅▆▇';
      const meter = [0.55, 1, 0.7].map((share) => bars[Math.min(6, Math.round(this.voiceLevel * share * 6))]).join('');
      const label = { starting: '○ microphone…', listening: `● listening ${meter}`, hearing: `● hearing you ${meter}`, writing: '● writing it down…' }[this.voice];
      if (label) parts.push([this.voice === 'starting' ? C.gray : C.red, label]);
    }
    if (this.computer && this.mode !== 'computer') parts.push([C.gray, 'computer mode paused (tab)']);
    if (this.spent) parts.push([this.spent.warn ? C.yellow : C.gray, this.spent.text]);
    if (this.context && this.context.limit && cols >= 60) {
      const target = Math.max(0, Math.min(1, this.context.used / this.context.limit));
      const shown = this._shown;
      if (!this._moving() || shown.context == null || Math.abs(target - shown.context) < 0.004) shown.context = target;
      else {
        shown.context += (target - shown.context) * 0.2;
        this._animate(120);
      }
      const ratio = shown.context;
      const filled = Math.round(ratio * 8);
      const tone = ratio > 0.85 ? C.red : ratio > 0.6 ? C.yellow : C.green;
      parts.push([C.gray, `${tone}${'━'.repeat(filled)}${C.border}${'━'.repeat(8 - filled)} ${C.gray}${Math.round(ratio * 100)}% context`]);
    }
    let right = '';
    let used = 0;
    const room = cols - visibleWidth(left) - 6;
    for (const [color, text] of parts.reverse()) {
      const width = visibleWidth(text) + (right ? 3 : 0);
      if (used + width > room) continue;
      right = color + text + (right ? '   ' + right : '');
      used += width;
    }
    if (!right && this.notice) right = C.yellow + truncatePlain(this.notice, Math.max(0, room));
    const gap = Math.max(1, cols - 2 - visibleWidth(left) - visibleWidth(right));
    return ' ' + permission[0] + truncatePlain(left, cols - 2) + C.reset + ' '.repeat(gap) + right + C.reset;
  }

  _chatLines(cols) {
    const width = Math.max(10, cols);
    const lines = [];
    this._codeBlockClickTargets = new Map();
    this._clickTargets = new Map();
    const blank = () => {
      if (lines.length && lines[lines.length - 1] !== '') lines.push('');
    };
    const body = (item, style) => {
      const cached = this._cachedBody(item, width, style);
      const first = lines.length;
      for (const [index, blockIndex] of cached.targets) this._codeBlockClickTargets.set(first + index, { item, blockIndex });
      for (const line of cached.lines) lines.push(line);
      return first;
    };
    let previous = null;
    for (const item of this.items) {
      const firstLine = lines.length;
      if (item.kind === 'user') {
        blank();
        const first = body(item, C.white);
        for (let i = first; i < lines.length; i += 1) {
          const text = (i === first ? C.accent + C.bold + S.prompt + C.reset + ' ' : '  ') + lines[i].slice(2);
          const pad = ' '.repeat(Math.max(0, width - visibleWidth(text)));
          lines[i] = C.bgPanel + text.replace(/\x1b\[0m/g, C.reset + C.bgPanel + C.white) + C.bgPanel + pad + C.reset;
        }
        blank();
      } else if (item.kind === 'assistant') {
        if (item.thinking && !item.text && !this.thinkingExpanded) continue;
        if (!item.text && !item.thinking) continue;
        blank();
        if (item.thinking && this.thinkingExpanded) {
          for (const line of this._thinkingDetails(width)) lines.push('  ' + C.grayDim + line + C.reset);
        }
        if (item.text) {
          const first = body(item, C.text);
          lines[first] = C.accent + S.dot + C.reset + ' ' + lines[first].slice(2);
        }
      } else if (item.kind === 'tool') {
        const compact = previous && previous.kind === 'tool' && !this._toolHasBody(previous) && !this._toolHasBody(item);
        if (!compact) blank();
        this._pushTool(lines, item, width);
      } else if (item.kind === 'note') {
        if (!previous || previous.kind !== 'note') blank();
        for (const line of wrapText(sanitize(item.text), Math.max(8, width - 2))) lines.push('  ' + C.gray + line + C.reset);
      } else if (item.kind === 'error') {
        blank();
        wrapText(sanitize(item.text), Math.max(8, width - 2)).forEach((line, index) => {
          lines.push(C.red + (index === 0 ? S.cross + ' ' : '  ') + line + C.reset);
        });
      }
      previous = item;
      if (lines.length > firstLine) {
        const alpha = this._appearance(item);
        if (alpha < 1) for (let i = firstLine; i < lines.length; i += 1) lines[i] = motion.fade(lines[i], alpha);
        else if (this.busy && item.kind === 'assistant' && item === this.items[this.items.length - 1] && !item.thinking && this._moving()) {
          lines[lines.length - 1] = motion.softEnd(lines[lines.length - 1]);
        }
      }
    }
    this._quietItems = false;

    if (lines.length > MAX_CHAT_LINES) {
      const removed = lines.length - MAX_CHAT_LINES;
      lines.splice(0, removed);
      const shift = (map) => new Map([...map].filter(([index]) => index >= removed).map(([index, target]) => [index - removed, target]));
      this._codeBlockClickTargets = shift(this._codeBlockClickTargets);
      this._clickTargets = shift(this._clickTargets);
    }
    return lines;
  }

  _messageBody(text, cols, style, assistantItem, onCodeBlock) {
    const width = Math.max(8, cols - 2);
    const raw = sanitize(text);
    const clipped = raw.length > MAX_ITEM_CHARS ? raw.slice(0, MAX_ITEM_CHARS) + '\n…' : raw;
    const sourceLines = clipped.split('\n');
    const out = [];
    let inCode = false;
    let codeBlockIndex = 0;
    const inlineCodeReferences = new Map();
    const inlineCodeBlocks = new Set();
    if (assistantItem && this.codeView !== 'auto') {
      let insideFence = false;
      for (let lineIndex = 0; lineIndex < sourceLines.length; lineIndex += 1) {
        const fence = /^```(.*)$/.exec(sourceLines[lineIndex].trim());
        if (!fence) continue;
        if (insideFence) {
          insideFence = false;
          continue;
        }
        insideFence = true;
        const fileName = this._codeBlockFileName(sourceLines, lineIndex, fence[1]);
        const escapedFileName = fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const filePattern = new RegExp('`?(?:[\\w@.-]+[\\\\/])*' + escapedFileName + '`?');
        for (let referenceIndex = lineIndex - 1;
          referenceIndex >= Math.max(0, lineIndex - 4);
          referenceIndex -= 1) {
          if (!filePattern.test(sourceLines[referenceIndex])) continue;
          inlineCodeReferences.set(referenceIndex, {
            blockIndex: codeBlockIndex,
            fileName,
            filePattern
          });
          inlineCodeBlocks.add(codeBlockIndex);
          break;
        }
        codeBlockIndex += 1;
      }
      codeBlockIndex = 0;
    }
    for (let index = 0; index < sourceLines.length; index += 1) {
      const rawLine = sourceLines[index];
      const trimmed = rawLine.trim();
      const fence = /^```(.*)$/.exec(trimmed);
      if (fence && assistantItem) {
        let close = index + 1;
        while (close < sourceLines.length && !/^```\s*$/.test(sourceLines[close].trim())) close += 1;
        const hasClose = close < sourceLines.length;
        const blockIndex = codeBlockIndex;
        codeBlockIndex += 1;
        const code = sourceLines.slice(index + 1, hasClose ? close : sourceLines.length);
        const fileName = this._codeBlockFileName(sourceLines, index, fence[1]);
        const expanded = this._isCodeExpanded(assistantItem, blockIndex, code.length);
        const marker = expanded ? '▼' : '▶';
        const language = languageFor(fence[1].trim().split(/\s+/)[0]) || languageFor(fileName);
        if (!inlineCodeBlocks.has(blockIndex)) {
          const lines = expanded ? '' : `  ${code.length} line${code.length === 1 ? '' : 's'}`;
          if (onCodeBlock) onCodeBlock(blockIndex, out.length);
          const showCopyHint = width >= COPY_HINT_WIDTH + 12;
          const labelText = truncatePlain(`${marker} ${fileName}`, Math.max(8, showCopyHint ? width - COPY_HINT_WIDTH - lines.length : width));
          out.push('  ' + C.bgPanel + C.accentBright + C.bold + labelText + C.reset + C.bgPanel + C.grayDim + lines +
            (showCopyHint ? COPY_HINT : '') + C.reset);
        }
        if (expanded) {
          for (const codeLine of code) {
            for (const line of hardWrap(highlightLine(codeLine, language), Math.max(8, width - 2))) {
              out.push('  ' + C.border + '│ ' + C.text + line + C.reset);
            }
          }
        }
        index = hasClose ? close : sourceLines.length;
        inCode = false;
        continue;
      }
      if (/^```/.test(trimmed)) {
        inCode = !inCode;
        out.push('  ' + C.grayDim + rawLine + C.reset);
        continue;
      }

      // Handle Markdown tables
      if (!inCode && trimmed.startsWith('|') && index + 1 < sourceLines.length && isTableSeparator(sourceLines[index + 1])) {
        const tableLines = [rawLine, sourceLines[index + 1]];
        let tableIdx = index + 2;
        while (tableIdx < sourceLines.length && sourceLines[tableIdx].trim().startsWith('|')) {
          tableLines.push(sourceLines[tableIdx]);
          tableIdx += 1;
        }
        index = tableIdx - 1;
        const renderedRows = renderTable(tableLines, width);
        for (const row of renderedRows) {
          out.push('  ' + row);
        }
        continue;
      }

      let displayLine = rawLine;
      let active = inCode ? C.blue : style;
      const codeReference = inlineCodeReferences.get(index);
      if (codeReference) {
        const itemExpanded = assistantItem.expandedCodeBlocks instanceof Set &&
          assistantItem.expandedCodeBlocks.has(codeReference.blockIndex);
        const marker = itemExpanded ? '▼' : '▶';
        const highlightedFile = C.bgPanel + C.accentBright + C.bold +
          marker + ' ' + codeReference.fileName + C.reset + active;
        displayLine = rawLine.replace(codeReference.filePattern, highlightedFile);
      }

      if (!inCode) {
        if (!codeReference) {
          const md = renderMarkdownLine(displayLine, width, style);
          displayLine = md.text;
          active = '';
        } else {
          // Keep the highlighted chip intact, render remaining inline markdown
          displayLine = renderInline(displayLine, active);
        }
      }

      const wrapped = wrapText(displayLine, width);
      for (const line of wrapped) {
        if (codeReference && stripAnsi(line).includes(codeReference.fileName) && onCodeBlock) {
          onCodeBlock(codeReference.blockIndex, out.length);
        }
        out.push('  ' + (active ? active : '') + line + C.reset);
      }
    }
    return out;
  }

  _codeBlockFileName(lines, fenceIndex, info) {
    const infoText = String(info || '').trim();
    const infoPath = /^(?:[\w@.-]+[\\/])*[\w.-]+\.[A-Za-z0-9]{1,12}$/.exec(infoText);
    if (infoPath) return path.basename(infoPath[0]);

    const filePattern = /(?:[\w@.-]+[\\/])*[\w.-]+\.[A-Za-z0-9]{1,12}/g;
    for (let index = fenceIndex - 1; index >= Math.max(0, fenceIndex - 4); index -= 1) {
      const matches = lines[index].match(filePattern);
      if (matches && matches.length) return path.basename(matches[matches.length - 1]);
    }

    const language = (infoText.split(/\s+/)[0] || '').toLowerCase();
    const commonFileNames = {
      html: 'index.html',
      css: 'styles.css',
      js: 'script.js',
      javascript: 'script.js',
      jsx: 'App.jsx',
      ts: 'index.ts',
      typescript: 'index.ts',
      tsx: 'App.tsx',
      py: 'main.py',
      python: 'main.py',
      json: 'data.json',
      sh: 'script.sh',
      bash: 'script.sh',
      shell: 'script.sh',
      sql: 'query.sql',
      yaml: 'config.yaml',
      yml: 'config.yaml',
      md: 'README.md',
      markdown: 'README.md',
      java: 'Main.java',
      c: 'main.c',
      cpp: 'main.cpp',
      go: 'main.go',
      rust: 'main.rs',
      rs: 'main.rs',
      ruby: 'main.rb',
      rb: 'main.rb',
      php: 'index.php'
    };
    return commonFileNames[language] || (language ? `generated.${language}` : 'generated.txt');
  }

  /** Movement needs full colour; without it everything appears at once. */
  _moving() {
    return this.started && this.animations && this._trueColor && !process.env.NO_COLOR;
  }

  /** Keep drawing for a moment, then rest again. */
  _animate(duration) {
    if (!this._moving()) return;
    this._motionUntil = Math.max(this._motionUntil, Date.now() + duration);
    this._syncTimer();
  }

  _syncTimer() {
    const need = this.busy || Date.now() < this._motionUntil || this.items.some(
      (item) =>
        (item.kind === 'assistant' && item.thinking) ||
        (item.kind === 'tool' && item.status === 'running')
    );
    if (need && !this._animTimer && this.started) {
      const interval = this._moving() ? 40 : 80;
      const step = interval / 80;
      let slow = false;
      this._animTimer = setInterval(() => {
        const before = Math.floor(this.spinnerTick / 4);
        this.spinnerTick += step;
        this.thinkingSweepTick += 5 * step;
        if (Math.floor(this.spinnerTick / 4) !== before) this.thinkingTick += 1;
        // A very long conversation on a slow computer gets half the frames.
        slow = !slow && this._renderCost > 14;
        if (!slow) {
          const started = Date.now();
          this.render();
          this._renderCost = Date.now() - started;
        }
        if (!this.busy && Date.now() >= this._motionUntil) this._syncTimer();
      }, interval);
    } else if (!need && this._animTimer) {
      clearInterval(this._animTimer);
      this._animTimer = null;
    }
  }

  _layout() {
    const { cols } = this.dimensions();
    const { innerW } = this._boxGeometry(cols);
    return layoutInput(this.input, this.cursor, innerW);
  }

  _indexAt(row, targetCol) {
    let best = row.start;
    let used = 0;
    for (let i = row.start; i < row.end; i += 1) {
      const cw = charWidth(this.input[i]);
      if (used + cw > targetCol) break;
      used += cw;
      best = i + 1;
    }
    return best;
  }

  _moveVertical(delta) {
    const layout = this._layout();
    const targetRowIndex = layout.cursorRow + delta;
    if (targetRowIndex < 0 || targetRowIndex >= layout.rows.length) {
      this._history(delta);
      return;
    }
    this.cursor = this._indexAt(layout.rows[targetRowIndex], layout.cursorCol);
    this.scheduleRender();
  }

  _moveHorizontal(delta) {
    this.cursor = Math.max(0, Math.min(this.input.length, this.cursor + delta));
    this.scheduleRender();
  }

  _goHome() {
    const layout = this._layout();
    this.cursor = layout.rows[layout.cursorRow].start;
    this.scheduleRender();
  }

  _goEnd() {
    const layout = this._layout();
    this.cursor = layout.rows[layout.cursorRow].end;
    this.scheduleRender();
  }

  _insertText(text) {
    if (this.pendingSecret) {
      this.secretInput += sanitizeInput(text).replace(/[\r\n]/g, '');
      this.input = Array.from('*'.repeat(Array.from(this.secretInput).length));
      this.cursor = this.input.length;
      this.scheduleRender();
      return;
    }
    if (this.pendingSelection) {
      this.pendingSelection.query += sanitizeInput(text).replace(/\s+/g, ' ');
      this.pendingSelection.selected = 0;
      this.scheduleRender();
      return;
    }
    if (this.pendingConfirm && !this.pendingConfirm.typing) return;
    const value = sanitizeInput(text);
    const chars = Array.from(this.pendingConfirm ? value.replace(/\s+/g, ' ') : value);
    if (!chars.length) return;
    this.input = this.input.slice(0, this.cursor).concat(chars, this.input.slice(this.cursor));
    this.cursor += chars.length;
    this.slashSelection = 0;
    this.mentionSelection = 0;
    this.scheduleRender();
  }

  _backspace() {
    if (this.cursor <= 0) return;
    let count = 1;
    if (this.input[this.cursor - 1] === ']') {
      const before = this.input.slice(0, this.cursor).join('');
      const label = [...this.pastes.keys()].find((entry) => before.endsWith(entry));
      if (label) count = Array.from(label).length;
    }
    this.input.splice(this.cursor - count, count);
    this.cursor -= count;
    this.slashSelection = 0;
    this.scheduleRender();
  }

  _delete() {
    if (this.cursor >= this.input.length) return;
    this.input.splice(this.cursor, 1);
    this.slashSelection = 0;
    this.scheduleRender();
  }

  _deleteWord() {
    let index = this.cursor;
    while (index > 0 && /\s/.test(this.input[index - 1])) index -= 1;
    while (index > 0 && !/\s/.test(this.input[index - 1])) index -= 1;
    this.input.splice(index, this.cursor - index);
    this.cursor = index;
    this.scheduleRender();
  }

  _killLine() {
    let index = this.cursor;
    while (index < this.input.length && this.input[index] !== '\n') index += 1;
    this.input.splice(this.cursor, index - this.cursor);
    this.scheduleRender();
  }

  _history(dir) {
    if (!this.history.length) return;
    if (this.histIndex >= this.history.length && dir < 0) {
      this.draft = this.input.slice();
      this.draftPastes = this.pastes;
    }
    let index = this.histIndex + dir;
    if (index < 0) index = 0;
    if (index > this.history.length) index = this.history.length;
    this.histIndex = index;
    if (index === this.history.length) {
      this.input = this.draft ? this.draft.slice() : [];
      this.pastes = this.draftPastes || new Map();
      this.cursor = this.input.length;
    } else {
      this.recall(this.history[index]);
    }
    this.scheduleRender();
  }

  _scrollChat(direction, amount) {
    if (this.headerMode) return;
    const { cols, rows } = this.dimensions();
    const { chatHeight, contentCols } = this._chatGeometry(cols, rows);
    const total = this._chatLines(contentCols).length;
    if (total <= chatHeight) {
      this.scrollAnchor = null;
      this.scheduleRender();
      return;
    }
    const step = amount || Math.max(1, chatHeight - 2);
    const end = Math.max(chatHeight, Math.min(total, (this.scrollAnchor == null ? total : this.scrollAnchor) + direction * step));
    this.scrollAnchor = end >= total ? null : end;
    this.scheduleRender();
  }

  _handleClick(row, col) {
    if (this.headerMode || row < 1 || this.commandResult) return;
    const { cols, rows } = this.dimensions();
    const { boxTop, chatTop, chatHeight, contentCols } = this._chatGeometry(cols, rows);
    if (row < chatTop + 1 || row >= boxTop + 1) return;

    const all = this._chatLines(contentCols);
    const end = this.scrollAnchor == null ? all.length : Math.min(all.length, this.scrollAnchor);
    const start = Math.max(0, end - chatHeight);
    const lineIndex = start + row - chatTop - 1;
    const codeTarget = this._codeBlockClickTargets.get(lineIndex);
    if (codeTarget) {
      const item = codeTarget.item;
      const hintIndex = stripAnsi(all[lineIndex] || '').indexOf(COPY_HINT);
      if (hintIndex >= 0 && col - 2 >= hintIndex) {
        this.copyCodeBlock(item, codeTarget.blockIndex);
        return;
      }
      if (!(item.expandedCodeBlocks instanceof Set)) item.expandedCodeBlocks = new Set();
      if (item.expandedCodeBlocks.has(codeTarget.blockIndex)) item.expandedCodeBlocks.delete(codeTarget.blockIndex);
      else item.expandedCodeBlocks.add(codeTarget.blockIndex);
      this._keepPosition(start, chatHeight, contentCols);
      return;
    }
    const tool = this._clickTargets.get(lineIndex);
    if (tool) {
      tool.expanded = !(tool.expanded != null ? tool.expanded : this.thinkingExpanded);
      this._keepPosition(start, chatHeight, contentCols);
    }
  }

  _submit() {
    if (this.pendingConfirm) return;
    const active = this._activeSuggestions();
    if (active) {
      const selected = active.items[active.selected];
      const typed = this.getInput().trim();
      if (selected && active.kind === 'slash') {
        const normalizedInput = typed.toLocaleLowerCase('tr');
        const exact = active.items.some(
          (item) => normalizedInput === item.value.trim().toLocaleLowerCase('tr')
        );
        if (!exact) {
          this._acceptSlashSuggestion(this._slashSuggestions());
          return;
        }
      }
      if (selected && active.kind === 'slash-argument') {
        const exact = typed.toLocaleLowerCase('tr') ===
          (`/${this._slashArgumentState().command} ${selected.value}`).toLocaleLowerCase('tr');
        if (!exact) {
          this._acceptSlashArgumentSuggestion(this._slashArgumentState());
          return;
        }
      }
      if (selected && active.kind === 'mention') {
        const before = this.input.slice(0, this.cursor).join('');
        const token = before.slice(before.lastIndexOf('@'));
        if (token !== selected.label) {
          this._acceptMention(selected.value);
          return;
        }
      }
    }
    if (this.input[this.cursor - 1] === '\\' && this.cursor === this.input.length) {
      this.input.pop();
      this.cursor -= 1;
      this._insertText('\n');
      return;
    }
    const shown = this.getInput().trim();
    if (!shown) return;
    const text = this._expandPastes(shown).trim();
    this.pastes = new Map();
    this._lastPaste = null;
    if (text !== shown) this._shortened.set(text, shown);
    if (this.history[this.history.length - 1] !== text) {
      this.history.push(text);
      if (this.onHistory) this.onHistory(text);
    }
    this.histIndex = this.history.length;
    this.draft = null;
    this.input = [];
    this.cursor = 0;
    this.scrollAnchor = null;
    this.scheduleRender();
    if (this.busy) {
      this.queue.push(text);
      return;
    }
    if (this.onSubmit) {
      try {
        const result = this.onSubmit(text);
        if (result && typeof result.catch === 'function') result.catch(() => {});
      } catch (_) {
        /* yoksay */
      }
    }
  }

  _abort() {
    this._restoreQueue();
    if (this.onAbort) {
      try {
        this.onAbort();
      } catch (_) {
        /* yoksay */
      }
    }
    this.setNotice('Stopping…', 1500);
  }

  _requestExit() {
    if (this.onExitRequest) {
      try {
        this.onExitRequest();
      } catch (_) {
        /* yoksay */
      }
    }
  }

  _ctrlC() {
    if (this.pendingConfirm) return this._finishConfirm(false);
    if (this.busy) return this._abort();
    if (this.input.length) {
      this.input = [];
      this.cursor = 0;
      this._exitArmed = false;
      if (this._exitTimer) clearTimeout(this._exitTimer);
      this.scheduleRender();
      return undefined;
    }
    if (this._exitArmed) return this._requestExit();
    this._exitArmed = true;
    this.setNotice('Press Ctrl+C again to exit', 1600);
    if (this._exitTimer) clearTimeout(this._exitTimer);
    this._exitTimer = setTimeout(() => {
      this._exitArmed = false;
      this._exitTimer = null;
    }, 1600);
    return undefined;
  }

  _selectionOptions() {
    const selection = this.pendingSelection;
    if (!selection) return [];
    if (selection._query !== selection.query) {
      selection._query = selection.query;
      selection._matches = fuzzyFilter(selection.query, selection.options, (option) => `${option.label} ${option.description}`);
    }
    return selection._matches;
  }

  /** A rounded panel. `tone` is a colour code for the border. */
  _frameBox(cols, title, body, footer, tone) {
    const { boxW } = this._boxGeometry(cols);
    let border = tone || C.border;
    if ((this.pendingConfirm || this.pendingSelection) && this._moving()) {
      // A question that opens lights up once, so it is not overlooked.
      const panel = this.pendingConfirm || this.pendingSelection;
      if (!panel.openedAt) {
        panel.openedAt = Date.now();
        this._animate(750);
      }
      border = motion.flash(border, Date.now() - panel.openedAt, 700, 0.7);
    }
    const inner = boxW - 4;
    const label = title ? ' ' + truncateVisible(title, Math.max(4, boxW - 8)) + border + ' ' : '';
    const top = border + '╭─' + label + border + '─'.repeat(Math.max(0, boxW - 3 - visibleWidth(label))) + '╮' + C.reset;
    const rows = body.map((row) => {
      const text = visibleWidth(row) > inner ? truncateVisible(row, inner) : row;
      return border + '│' + C.reset + ' ' + text + C.reset + ' '.repeat(Math.max(0, inner - visibleWidth(text))) + ' ' + border + '│' + C.reset;
    });
    const hint = footer ? ' ' + truncatePlain(footer, Math.max(4, boxW - 8)) + ' ' : '';
    const bottom = border + '╰─' + C.grayDim + hint + border + '─'.repeat(Math.max(0, boxW - 3 - visibleWidth(hint))) + '╯' + C.reset;
    return [top, ...rows, bottom];
  }

  _selectionLines(cols) {
    const selection = this.pendingSelection;
    const { boxW } = this._boxGeometry(cols);
    const inner = boxW - 4;
    const options = this._selectionOptions();
    selection.selected = Math.max(0, Math.min(selection.selected, options.length - 1));
    const visibleRows = this._selectionVisibleRows();
    const start = Math.max(0, Math.min(selection.selected - Math.floor(visibleRows / 2), options.length - visibleRows));
    const shown = options.slice(start, start + visibleRows);
    const labelWidth = Math.min(Math.floor(inner * 0.55), Math.max(0, ...options.map((option) => visibleWidth(option.label))));
    const rows = [];
    if (selection.detail) {
      for (const line of wrapText(selection.detail, inner).slice(0, 6)) rows.push(C.text + line);
    }
    if (selection.options.length > 8 || selection.query) {
      rows.push(C.accent + '/ ' + C.text + selection.query + (selection.query ? '' : C.grayDim + 'type to filter'));
      this._panelCursor = { row: rows.length, col: 5 + visibleWidth(selection.query) };
    }
    shown.forEach((option, index) => {
      const active = start + index === selection.selected;
      const label = padVisible(truncatePlain(option.label, Math.max(4, labelWidth)), labelWidth);
      const current = option.value === selection.current ? C.green + ' ' + S.check : '';
      const room = inner - labelWidth - 6;
      const description = option.description && room > 8 ? '  ' + truncatePlain(option.description, room) : '';
      rows.push(active
        ? C.accent + S.prompt + ' ' + C.white + C.bold + label + C.reset + current + C.gray + description
        : '  ' + C.text + label + current + C.grayDim + description);
    });
    if (!options.length) rows.push(C.grayDim + 'No matches');
    const count = options.length > visibleRows ? `${selection.selected + 1}/${options.length}  ${S.sep}  ` : '';
    return this._frameBox(cols, C.accentBright + C.bold + selection.question + C.reset, rows,
      `${count}↑↓ choose  ${S.sep}  Enter confirm  ${S.sep}  Esc cancel`, C.accent);
  }

  _confirmChoices() {
    const pending = this.pendingConfirm;
    const choices = [{ key: 'y', label: pending.yesLabel || 'Yes', result: true }];
    if (pending.allowAlways) {
      choices.push({ key: '', label: pending.alwaysLabel || "Yes, and don't ask again this session", result: 'always' });
    }
    choices.push(pending.feedback
      ? { key: 'n', label: 'No, and tell Fynext what to do instead', result: 'feedback' }
      : { key: 'n', label: pending.noLabel || 'No', result: false });
    return choices;
  }

  _confirmLines(cols) {
    const pending = this.pendingConfirm;
    const { boxW } = this._boxGeometry(cols);
    const { rows: height } = this.dimensions();
    const inner = boxW - 4;
    const danger = pending.reasons.length > 0;
    const tone = danger ? C.red : pending.approval ? C.orange : C.accent;
    const choices = this._confirmChoices();
    const footer = pending.typing
      ? `Enter send  ${S.sep}  Esc back`
      : `↑↓ choose  ${S.sep}  Enter confirm  ${S.sep}  Esc no`;
    const tail = [''];
    if (pending.typing) {
      if (!pending.freeText) tail.push(C.text + 'What should Fynext do instead?');
      const typed = this.getInput();
      const visible = typed.length > inner - 4 ? '…' + typed.slice(-(inner - 5)) : typed;
      tail.push(C.accent + S.prompt + ' ' + C.text + visible + (typed ? '' : C.grayDim + (pending.freeText ? 'type your answer' : 'optional; Enter alone just declines')));
    } else {
      choices.forEach((choice, index) => {
        const active = index === pending.selected;
        tail.push((active ? tone + S.prompt + ' ' + C.white + C.bold : '  ' + C.text) + `${index + 1}. ${choice.label}` + C.reset);
      });
    }
    const head = [];
    if (danger) {
      const reason = pending.reasons.join('; ');
      for (const line of wrapText('⚠ ' + reason.charAt(0).toUpperCase() + reason.slice(1), inner)) head.push(C.redBright + line);
    }
    if (pending.command != null) {
      const lines = hardWrap(sanitize(pending.command), inner - 2).flatMap((line) => line.split('\n'));
      lines.forEach((line, index) => head.push((index === 0 ? C.accent + '$ ' : '  ') + C.white + line));
      if (pending.cwd && this._displayPath(pending.cwd) !== '.') head.push(C.grayDim + 'in ' + truncatePlain(this._displayPath(pending.cwd), inner - 3));
    } else {
      if (pending.question) for (const line of wrapText(pending.question, inner)) head.push(C.text + line);
    }
    let diff = [];
    if (pending.diff && pending.diff.rows.length) {
      head.push(C.green + '+' + pending.diff.added + ' ' + C.red + '-' + pending.diff.removed);
      diff = this._diffLines(pending.diff.rows, inner, languageFor(pending.path));
    }
    // Everything must fit; long content scrolls while the choices stay visible.
    const room = Math.max(2, height - 6 - tail.length);
    const content = head.concat(diff);
    const maxScroll = Math.max(0, content.length - room);
    pending.scroll = Math.max(0, Math.min(pending.scroll, maxScroll));
    pending.maxScroll = maxScroll;
    const shown = content.slice(pending.scroll, pending.scroll + room);
    if (maxScroll) {
      const below = content.length - pending.scroll - room;
      shown[shown.length - 1] = below > 0
        ? C.grayDim + `… ${below + 1} more lines (PgUp/PgDn to read all)`
        : shown[shown.length - 1];
    }
    const body = shown.concat(tail);
    if (pending.typing) {
      const typed = this.getInput();
      const visible = typed.length > inner - 4 ? inner - 4 : visibleWidth(typed);
      this._panelCursor = { row: body.length, col: 5 + visible };
    }
    return this._frameBox(cols, tone + C.bold + pending.title + C.reset, body, footer, tone);
  }

  _displayPath(value) {
    const text = String(value || '');
    const relative = path.relative(this.cwd, path.resolve(this.cwd, text));
    if (!relative) return '.';
    if (!relative.startsWith('..') && !path.isAbsolute(relative)) return relative.replace(/\\/g, '/');
    const home = os.homedir();
    return home && text.startsWith(home) ? '~' + text.slice(home.length).replace(/\\/g, '/') : text;
  }

  _diffLines(rows, width, language) {
    const numbers = rows.map((row) => row.newNo || row.oldNo || 0);
    const gutter = String(Math.max(1, ...numbers)).length;
    const out = [];
    for (const row of rows) {
      if (row.type === 'gap') {
        out.push(C.grayDim + ' '.repeat(gutter) + ' ' + row.text + C.reset);
        continue;
      }
      const number = String(row.type === '-' ? row.oldNo : row.newNo).padStart(gutter);
      const background = row.type === '+' ? C.bgAdd : row.type === '-' ? C.bgDel : '';
      const sign = row.type === '+' ? C.green + '+' : row.type === '-' ? C.red + '-' : ' ';
      const code = highlightLine(sanitize(row.text), language);
      const textWidth = Math.max(4, width - gutter - 3);
      hardWrap(C.text + code, textWidth).forEach((line, index) => {
        const pad = background ? ' '.repeat(Math.max(0, textWidth - visibleWidth(line))) : '';
        out.push(background + C.grayDim + (index === 0 ? number : ' '.repeat(gutter)) + ' ' +
          (index === 0 ? sign : ' ') + ' ' + C.text + line + pad + C.reset);
      });
    }
    return out;
  }

  _activityLines(cols) {
    if (this.pendingConfirm || this.pendingSelection || this.pendingSecret) return [];
    const running = this.items.filter((item) => item.kind === 'tool' && item.status === 'running').pop();
    const last = this.items[this.items.length - 1];
    const thinking = last && last.kind === 'assistant' && last.thinking ? last : null;
    if (!this.busy && !running && !thinking) return [];
    const status = this.status && !['build', 'plan', 'computer', 'thinking', 'ready'].includes(this.status) ? this.status : '';
    const label = (running && running.action) || (thinking && thinking.progress) || status || (thinking ? 'Thinking' : 'Writing');
    const parts = [];
    if (this.busySince) {
      const seconds = Math.floor((Date.now() - this.busySince) / 1000);
      if (seconds >= 1) parts.push(seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`);
    }
    if (this.liveTokens) {
      // Counts up instead of jumping.
      const shown = this._shown;
      shown.tokens = !this._moving() || shown.tokens > this.liveTokens ? this.liveTokens : Math.ceil(shown.tokens + (this.liveTokens - shown.tokens) * 0.25);
      parts.push(`↓ ${formatCount(shown.tokens)} tokens`);
    }
    parts.push('esc to stop');
    const suffix = `  ${parts.join(` ${S.sep} `)}`;
    const text = truncatePlain(label.replace(/[.…]+$/, '') + '…', Math.max(8, cols - 6 - visibleWidth(suffix)));
    const spinner = SPINNER[Math.floor(this.spinnerTick) % SPINNER.length];
    const lines = [' ' + C.accent + spinner + C.reset + ' ' + sweepText(text, this.thinkingSweepTick, !process.env.NO_COLOR) + C.grayDim +
      (visibleWidth(text + suffix) + 4 <= cols ? suffix : '') + C.reset];
    return this.dimensions().rows >= 16 ? ['', ...lines] : lines;
  }

  _todoLines(cols) {
    if (!this.todos.length || this.pendingConfirm || this.pendingSelection) return [];
    const done = this.todos.filter((todo) => todo.status === 'completed').length;
    if (done === this.todos.length && !this.busy) return [];
    const { rows } = this.dimensions();
    const current = this.todos.findIndex((todo) => todo.status !== 'completed');
    const width = Math.max(8, cols - 6);
    const head = ' ' + C.accentBright + C.bold + 'Tasks' + C.reset + C.grayDim + ` ${done}/${this.todos.length}` + C.reset;
    if (rows < 22) {
      const todo = this.todos[current];
      return todo ? [head + C.gray + '  ' + truncatePlain(todo.content, width - 12) + C.reset] : [];
    }
    const max = 6;
    const start = Math.max(0, Math.min(current - 1, this.todos.length - max));
    const lines = ['', head];
    for (const todo of this.todos.slice(start, start + max)) {
      const text = truncatePlain(todo.content, width);
      if (todo.status === 'completed') lines.push('  ' + this._settled(C.green, todo) + S.check + ' ' + this._settled(C.grayDim, todo) + '\x1b[9m' + text + '\x1b[29m' + C.reset);
      else if (todo.status === 'in_progress') lines.push('  ' + (this.busy && this._moving() ? motion.breathe(C.accentDark, C.accentBright, Date.now() - this.busySince, 1400) : C.accent) + '▸ ' + C.white + text + C.reset);
      else lines.push('  ' + C.grayDim + S.ring + ' ' + C.gray + text + C.reset);
    }
    const hidden = this.todos.length - Math.min(this.todos.length, start + max);
    if (hidden > 0) lines.push('    ' + C.grayDim + `+${hidden} more` + C.reset);
    return lines;
  }

  _displayHome(value) {
    const home = os.homedir();
    const text = String(value || '');
    return home && (text === home || text.startsWith(home + path.sep)) ? '~' + text.slice(home.length) : text;
  }

  setWelcome(info) {
    this.welcome = Object.assign({}, this.welcome, info);
    this.scheduleRender();
  }

  _chatGeometry(cols, rows) {
    const { innerW } = this._boxGeometry(cols);
    const layout = layoutInput(this.input, this.cursor, innerW);
    const boxLines = this._boxLines(layout, cols);
    const panelCursor = this._panelCursor;
    let above = this._suggestionLines(cols);
    const room = Math.max(0, rows - 1 - boxLines.length - 3);
    if (above.length > room) above = above.slice(above.length - room);
    const boxTop = Math.max(0, rows - 1 - boxLines.length - above.length);
    const chatTop = rows >= 9 ? 3 : 2;
    return {
      layout, boxLines, above, boxTop, chatTop, panelCursor,
      chatHeight: Math.max(0, boxTop - chatTop),
      contentCols: Math.max(10, cols - 4)
    };
  }

  redraw() {
    this._frameLines = null;
    this._frameCursor = null;
    this.render();
  }

  /** Hand the terminal to another program, such as an editor, then restore it. */
  suspend(callback) {
    if (!this.started) return callback();
    this._suspended = true;
    this.stdin.removeListener('data', this._onData);
    this.stdin.pause();
    this._leaveTerminal();
    try {
      return callback();
    } finally {
      this._suspended = false;
      this._enterTerminal();
      this.stdin.on('data', this._onData);
      this.stdin.resume();
      this.redraw();
    }
  }

  _enterTerminal() {
    this.stdout.write(ESC + '?1049h' + ESC + '?25l' + ESC + '?2004h');
    this._applyMouse();
    try {
      this.stdin.setRawMode(true);
    } catch (_) {
      /* yoksay */
    }
  }

  _leaveTerminal() {
    try {
      this.stdin.setRawMode(false);
    } catch (_) {
      /* yoksay */
    }
    this.stdout.write(ESC + '?1006l' + ESC + '?1000l' + ESC + '?2004l' + C.reset + ESC + '?25h' + ESC + '?1049l');
  }

  _applyMouse() {
    this.stdout.write(this.mouse ? ESC + '?1000h' + ESC + '?1006h' : ESC + '?1006l' + ESC + '?1000l');
  }

  setMouse(value) {
    this.mouse = !!value;
    if (this.started) this._applyMouse();
  }

  _setTitle() {
    if (!this.started) return;
    const title = `${this.pendingConfirm ? '? ' : this.busy ? '● ' : ''}fynext — ${path.basename(this.cwd)}`.replace(/[\x00-\x1f\x7f]/g, '');
    if (title === this._title) return;
    this._title = title;
    this.stdout.write('\x1b]0;' + title + '\x07');
  }

  setTodos(todos) {
    const before = new Map(this.todos.map((todo) => [todo.content, todo]));
    this.todos = (Array.isArray(todos) ? todos : []).map((todo) => {
      const old = before.get(todo.content);
      const finished = todo.status === 'completed' && old && old.status !== 'completed';
      return Object.assign({}, todo, { endedAt: finished ? Date.now() : old && old.endedAt });
    });
    if (this.todos.some((todo) => todo.endedAt && Date.now() - todo.endedAt < 50)) this._animate(750);
    this.scheduleRender();
  }

  setCustomCommands(commands) {
    this.customCommands = (commands || []).map((command) => ({
      name: command.name, description: command.description, takesArgs: true, custom: true
    }));
  }

  setInputHistory(entries) {
    this.history = (entries || []).slice();
    this.histIndex = this.history.length;
  }

  /** Messages typed while a task was running. `steerable` leaves commands queued. */
  takeQueued(steerable) {
    if (!steerable) return this.queue.splice(0, 1);
    const taken = this.queue.filter((text) => !/^[/!]/.test(text));
    if (!taken.length) return [];
    this.queue = this.queue.filter((text) => /^[/!]/.test(text));
    this.scheduleRender();
    return taken;
  }

  _restoreQueue() {
    if (!this.queue.length) return;
    const text = this.queue.concat(this._expandPastes(this.getInput()) || []).join('\n');
    this.queue = [];
    this.recall(text);
  }

  toolOutput(text, id) {
    const item = this.items.filter((entry) => entry.kind === 'tool' && entry.status === 'running' && (id == null || entry.id === id)).pop();
    if (!item) return;
    item.live = (item.live + String(text)).slice(-4000);
    this.scheduleRender();
  }

  _finishConfirm(value) {
    const pending = this.pendingConfirm;
    if (!pending) return;
    this.pendingConfirm = null;
    pending.resolve(value);
    this.scheduleRender();
  }

  _chooseConfirm(choice) {
    const pending = this.pendingConfirm;
    if (!choice || Date.now() < pending.armedAt) return;
    if (choice.result === 'feedback') {
      pending.typing = true;
      this.input = [];
      this.cursor = 0;
      this.scheduleRender();
      return;
    }
    this._finishConfirm(choice.result);
  }

  _confirmKey(key) {
    const pending = this.pendingConfirm;
    if (key === 'ctrl+c') return this._finishConfirm(false);
    if (pending.typing) {
      if (key === 'escape' && pending.freeText) return this._finishConfirm(false);
      if (key === 'escape') {
        pending.typing = false;
        this.input = [];
        this.cursor = 0;
        return this.scheduleRender();
      }
      if (key === 'enter') return this._finishConfirm({ allow: false, feedback: this.getInput().trim() });
      if (key === 'backspace') return this._backspace();
      if (key === 'delete') return this._delete();
      if (key === 'ctrl+w') return this._deleteWord();
      if (key === 'ctrl+u') {
        this.input = [];
        this.cursor = 0;
        return this.scheduleRender();
      }
      return undefined;
    }
    const choices = this._confirmChoices();
    if (key === 'escape') return this._finishConfirm(false);
    if (key === 'enter') return this._chooseConfirm(choices[pending.selected]);
    if (key === 'up' || key === 'shift+tab') pending.selected = (pending.selected - 1 + choices.length) % choices.length;
    else if (key === 'down' || key === 'tab') pending.selected = (pending.selected + 1) % choices.length;
    else if (key === 'pageup' || key === 'wheelup') pending.scroll = Math.max(0, pending.scroll - (key === 'pageup' ? 8 : 3));
    else if (key === 'pagedown' || key === 'wheeldown') pending.scroll = Math.min(pending.maxScroll || 0, pending.scroll + (key === 'pagedown' ? 8 : 3));
    return this.scheduleRender();
  }

  _commands() {
    const seen = new Set();
    return SLASH_COMMANDS.concat(this.customCommands).filter((command) => {
      if (seen.has(command.name)) return false;
      seen.add(command.name);
      return true;
    });
  }

  _openHistorySearch() {
    if (this.pendingConfirm || this.pendingSelection) return;
    const entries = [...new Set(this.history.slice().reverse())].slice(0, 200);
    if (!entries.length) {
      this.setNotice('No earlier messages', 1500);
      return;
    }
    this.selectOption('Search earlier messages', entries).then((value) => {
      if (value) this.recall(value);
    });
  }

  /** Formatting a long reply is expensive, so unchanged messages are kept. */
  _cachedBody(item, width, style) {
    const expanded = item.expandedCodeBlocks instanceof Set ? [...item.expandedCodeBlocks].join(',') : '';
    const key = [width, style, C.accent, C.text, this.codeView, expanded, item.text.length].join('|');
    const cached = this._bodyCache.get(item);
    if (cached && cached.key === key && cached.text === item.text) return cached;
    const targets = [];
    const lines = this._messageBody(item.text, width, style, item.kind === 'assistant' ? item : null,
      (blockIndex, index) => targets.push([index, blockIndex]));
    if (!lines.length) lines.push('  ');
    const entry = { key, text: item.text, lines, targets };
    this._bodyCache.set(item, entry);
    return entry;
  }

  _thinkingDetails(width) {
    let requestIndex = this.items.length - 1;
    while (requestIndex >= 0 && this.items[requestIndex].kind !== 'user') requestIndex -= 1;
    const request = requestIndex >= 0 ? this.items[requestIndex].text : '';
    const steps = requestIndex >= 0 ? this.items.slice(requestIndex + 1).filter((entry) => entry.kind === 'tool') : [];
    const lines = request ? wrapText('Request: ' + sanitize(request), Math.max(8, width - 4)).slice(0, 3) : ['Evaluating request.'];
    lines.push(steps.length ? `${steps.length} step${steps.length === 1 ? '' : 's'} finished; choosing the next one.` : 'Choosing the first step.');
    return lines;
  }

  _toolHasBody(item) {
    return !!(item.diff || item.output || item.live || item.command);
  }

  /** The mark of a step that just ended flashes once. */
  _settled(color, item) {
    const age = item.endedAt ? Date.now() - item.endedAt : Infinity;
    return this._moving() && age < 700 ? motion.flash(color, age) : color;
  }

  /** How far a new item has appeared, from 0.3 to 1. */
  _appearance(item) {
    if (!this._moving()) return 1;
    if (!this._born.has(item)) {
      this._born.set(item, this._quietItems ? 0 : Date.now());
      if (!this._quietItems) this._animate(320);
    }
    const age = Date.now() - this._born.get(item);
    return age >= 280 ? 1 : 0.3 + 0.7 * motion.ease(age / 280);
  }

  _pushTool(lines, item, width) {
    const first = lines.length;
    const running = item.status === 'running';
    const expanded = item.expanded != null ? item.expanded : this.thinkingExpanded;
    const mark = running
      ? C.accent + SPINNER[Math.floor(this.spinnerTick) % SPINNER.length]
      : item.status === 'ok' ? this._settled(C.green, item) + S.dot : item.status === 'declined' ? C.yellow + S.ring : this._settled(C.red, item) + S.dot;
    const counts = item.diff ? `  ${C.green}+${item.diff.added} ${C.red}-${item.diff.removed}` : '';
    const failed = item.status === 'error';
    const summary = item.summary && !item.diff ? `  ${failed ? C.red : item.status === 'declined' ? C.yellow : C.grayDim}${item.summary}` : '';
    const title = `${mark}${C.reset} ${C.white}${truncatePlain(item.action || item.name, Math.max(8, width - 4))}`;
    const oneLine = title + counts + summary;
    if (visibleWidth(oneLine) <= width) lines.push(oneLine + C.reset);
    else {
      lines.push(title + counts + C.reset);
      if (item.summary) {
        wrapText(item.summary, width - 4).slice(0, expanded ? 20 : 3).forEach((line, index) => {
          lines.push(C.grayDim + (index === 0 ? `  ${S.branch} ` : '    ') + (failed ? C.red : C.grayDim) + line + C.reset);
        });
      }
    }
    const generic = item.command && !(item.action || '').includes(item.command);
    if (generic) lines.push(`  ${C.grayDim}$ ${C.gray}${truncatePlain(item.command.replace(/\s+/g, ' '), Math.max(8, width - 5))}${C.reset}`);

    let detail = [];
    let limit = 0;
    let fromEnd = false;
    if (item.diff) {
      detail = this._cachedDetail(item, width - 2, () => this._diffLines(item.diff.rows, width - 2, languageFor(item.path)));
      limit = 14;
    } else if (item.output || item.live) {
      const text = (item.output || sanitize(item.live)).replace(/\s+$/, '');
      const build = () => text.split('\n').flatMap((line) => hardWrap(line, width - 4)).map((line) => C.border + '│ ' + (failed ? C.text : C.gray) + line + C.reset);
      detail = item.output ? this._cachedDetail(item, width - 2, build) : build();
      limit = failed ? 12 : 6;
      fromEnd = true;
    }
    const hidden = expanded ? 0 : Math.max(0, detail.length - limit);
    const shown = hidden ? (fromEnd ? detail.slice(-limit) : detail.slice(0, limit)) : detail;
    const more = hidden ? `  ${C.grayDim}… ${hidden} more line${hidden === 1 ? '' : 's'} (click or ctrl+t)${C.reset}` : '';
    if (more && fromEnd) lines.push(more);
    for (const line of shown) lines.push('  ' + line);
    if (more && !fromEnd) lines.push(more);
    if (detail.length > limit) {
      for (let i = first; i < lines.length; i += 1) this._clickTargets.set(i, item);
    }
  }

  _cachedDetail(item, width, build) {
    const key = `${width}|${C.text}|${C.green}`;
    const cached = this._detailCache.get(item);
    if (cached && cached.key === key) return cached.lines;
    const lines = build();
    this._detailCache.set(item, { key, lines });
    return lines;
  }

  _isCodeExpanded(item, blockIndex, lineCount) {
    const toggled = item.expandedCodeBlocks instanceof Set && item.expandedCodeBlocks.has(blockIndex);
    return this.codeView === 'auto' && lineCount <= AUTO_EXPAND_LINES ? !toggled : toggled;
  }

  setCodeView(value) {
    this.codeView = value === 'auto' ? 'auto' : 'collapsed';
    this.scheduleRender();
  }

  _moveWord(direction) {
    let index = this.cursor;
    if (direction < 0) {
      while (index > 0 && /\s/.test(this.input[index - 1])) index -= 1;
      while (index > 0 && !/\s/.test(this.input[index - 1])) index -= 1;
    } else {
      while (index < this.input.length && /\s/.test(this.input[index])) index += 1;
      while (index < this.input.length && !/\s/.test(this.input[index])) index += 1;
    }
    this.cursor = index;
    this.scheduleRender();
  }

  /** A large paste becomes a short placeholder and is expanded when sent. */
  _paste(text) {
    const value = sanitizeInput(text);
    if (this.pendingSecret || this.pendingSelection || this.pendingConfirm) {
      this._insertText(value);
      return;
    }
    const file = value.trim().replace(/^(["'])(.*)\1$/, '$2');
    if (isImagePath(file) && !file.includes('\n') && fs.existsSync(path.resolve(this.cwd, file))) {
      this.insertImage(path.resolve(this.cwd, file));
      return;
    }
    // A slow terminal can deliver one paste in several pieces.
    const last = this._lastPaste;
    const before = this.input.slice(0, this.cursor).join('');
    if (last && Date.now() - last.at < 250 && before.endsWith(last.label)) {
      this._backspace();
      const joined = this.pastes.get(last.label) + value;
      this.pastes.delete(last.label);
      this._insertPaste(joined);
      return;
    }
    this._insertPaste(value);
  }

  _insertPaste(value) {
    if (!isLongPaste(value)) {
      this._insertText(value);
      return;
    }
    const lineCount = value.replace(/\n+$/, '').split('\n').length;
    let number = 1;
    while ([...this.pastes.keys()].some((label) => label.startsWith(`[Pasted text #${number} `))) number += 1;
    const size = `${Array.from(value).length.toLocaleString('en-US')} characters`;
    const label = `[Pasted text #${number} · ${lineCount > 1 ? `${lineCount} lines · ` : ''}${size}]`;
    this.pastes.set(label, value);
    this._insertText(label);
    this._lastPaste = { label, at: Date.now() };
  }

  /** Put earlier text back into the input, shortened when it is long. */
  recall(text) {
    this.input = [];
    this.cursor = 0;
    this.pastes = new Map();
    this._insertPaste(sanitizeInput(text));
  }

  insertImage(filePath) {
    let number = 1;
    while (this.pastes.has(`[Image #${number}]`)) number += 1;
    const label = `[Image #${number}]`;
    this.pastes.set(label, `@"${filePath}"`);
    const previous = this.input[this.cursor - 1];
    this._insertText(`${previous && !/\s/.test(previous) ? ' ' : ''}${label} `);
  }

  voiceHandler(fn) {
    this.onVoice = fn;
  }

  /** state: '', 'starting', 'listening', 'hearing', or 'writing'. */
  setVoice(state, level) {
    this.voice = state || '';
    this.voiceLevel = Number(level) || 0;
    this.scheduleRender();
  }

  questionOpen() {
    return !!(this.pendingConfirm || this.pendingSelection || this.pendingSecret);
  }

  /** A spoken "no". There is no spoken "yes": anyone in the room could say it. */
  answerNo() {
    if (!this.pendingConfirm) return false;
    this._finishConfirm(false);
    return true;
  }

  insertText(text) {
    const before = this.input[this.cursor - 1];
    this._insertText(`${before && !/\s/.test(before) ? ' ' : ''}${text}`);
  }

  imageHandler(fn) {
    this.onPasteImage = fn;
  }

  /**
   * Many Windows terminals do not mark pasted text, so every line break would
   * send a message. Text that arrives faster than anyone types is a paste.
   */
  _ingest(chunk) {
    if (!this.started) return;
    if (this._escTimer) {
      clearTimeout(this._escTimer);
      this._escTimer = null;
    }
    const now = Date.now();
    const quick = now - this._lastChunkAt < 12;
    this._lastChunkAt = now;
    const plain = !this._raw && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(chunk);
    if (plain && (this._burst != null || quick || Array.from(chunk).length > 1)) {
      if (this._burst == null) this._burst = '';
      this._burst += chunk;
      clearTimeout(this._burstTimer);
      this._burstTimer = setTimeout(() => this._flushBurst(), 30);
      return;
    }
    this._flushBurst();
    this._burstLead = plain && /\S/.test(chunk) ? { text: chunk, at: now } : null;
    this._raw += chunk;
    this._processRaw();
  }

  _flushBurst() {
    clearTimeout(this._burstTimer);
    if (this._burst == null) return;
    const text = this._burst;
    this._burst = null;
    if (this.pendingConfirm && !this.pendingConfirm.typing && Array.from(text).length > 1) {
      // Pasted or very fast text is never an answer to an approval.
      this._burstLead = null;
      return;
    }
    const body = text.replace(/[\r\n]+$/, '');
    const continued = this._lastPaste && Date.now() - this._lastPaste.at < 250;
    if (/[\r\n]/.test(body) || body.length >= 200 || (continued && body)) {
      // The first character may already have been handled as a key press.
      const lead = this._burstLead;
      const typed = lead && Date.now() - lead.at < 5000 && this._burstFollows(lead);
      if (typed) this._backspace();
      this._burstLead = null;
      this._paste((typed ? lead.text : '') + text);
      return;
    }
    this._burstLead = null;
    this._raw += text;
    this._processRaw();
  }

  _burstFollows(lead) {
    return !this.pendingConfirm && !this.pendingSelection && !this.pendingSecret && this.input[this.cursor - 1] === lead.text;
  }

  _expandPastes(text) {
    let value = text;
    for (const [label, content] of this.pastes) value = value.split(label).join(content);
    return value;
  }

  /** After expanding something, keep the first visible line where it was. */
  _keepPosition(start, chatHeight, contentCols) {
    const total = this._chatLines(contentCols).length;
    const end = start + chatHeight;
    this.scrollAnchor = end >= total ? null : Math.max(chatHeight, end);
    this.scheduleRender();
  }

  _escape() {
    if (this.busy) return this._abort();
    const now = Date.now();
    const twice = now - this._escapeAt < 900;
    this._escapeAt = twice ? 0 : now;
    if (this.input.length) {
      if (!twice) return this.setNotice('Esc again to clear', 900);
      this.input = [];
      this.cursor = 0;
      return this.scheduleRender();
    }
    if (this.scrollAnchor != null) {
      this.scrollAnchor = null;
      return this.scheduleRender();
    }
    if (!this.onRewind || this.headerMode) return undefined;
    if (!twice) return this.setNotice('Esc again to rewind', 900);
    return this.onRewind();
  }

  rewindHandler(fn) {
    this.onRewind = fn;
  }

  permissionHandler(fn) {
    this.onPermissionCycle = fn;
  }

  historyHandler(fn) {
    this.onHistory = fn;
  }

  editorHandler(fn) {
    this.onEditor = fn;
  }

  showShortcuts() {
    const rows = [
      ['Enter', 'send · while working: queue a follow-up'],
      ['Alt+Enter, Ctrl+J, \\ Enter', 'new line'],
      ['Tab', 'switch between Plan and Build'],
      ['Shift+Tab', 'cycle permissions: ask, auto-accept edits, auto-approve'],
      ['Esc', 'stop the task'],
      ['Esc Esc', 'clear the message, or rewind the conversation'],
      ['↑ / ↓', 'earlier messages'],
      ['Ctrl+R', 'search earlier messages'],
      ['Ctrl+G', 'write the message in your editor'],
      ['Alt+V', 'attach the picture on the clipboard'],
      ['F2', 'speak: what you say goes into the box'],
      ['Ctrl+P', 'command palette'],
      ['Ctrl+T', 'expand or collapse all tool output'],
      ['Ctrl+Y', 'copy the last code block'],
      ['Ctrl+O', 'new conversation'],
      ['PgUp / PgDn, wheel', 'scroll · End returns to the latest message'],
      ['Shift + drag', 'select text (or turn the mouse off with /mouse off)'],
      ['Ctrl+W, Ctrl+U, Ctrl+K', 'delete word, message, rest of line'],
      ['Alt+B / Alt+F', 'move by word'],
      ['@file', 'attach a file, folder, or image'],
      ['!command', 'run a shell command yourself'],
      ['Ctrl+C twice, Ctrl+D', 'exit']
    ];
    const width = Math.max(...rows.map(([keys]) => visibleWidth(keys)));
    this.showCommandResult(
      rows.map(([keys, text]) => C.accentBright + padVisible(keys, width) + C.reset + C.text + '   ' + text).join('\n'),
      { markup: true, title: 'Keyboard shortcuts' }
    );
  }

  _handleKey(key) {
    if (!key) return;
    if (key === 'f2') {
      if (this.onVoice) this.onVoice();
      return;
    }
    if (this._keybindMap && this._keybindMap[key]) key = this._keybindMap[key];
    if (this.pendingSecret) {
      if (key === 'enter') return this._finishSecret(this.secretInput.trim() || null);
      if (key === 'escape' || key === 'ctrl+c') return this._finishSecret(null);
      if (key === 'backspace' || key === 'delete') {
        this.secretInput = Array.from(this.secretInput).slice(0, -1).join('');
        this.input = Array.from('*'.repeat(Array.from(this.secretInput).length));
        this.cursor = this.input.length;
        return this.scheduleRender();
      }
      if (key === 'ctrl+u') {
        this.secretInput = '';
        this.input = [];
        this.cursor = 0;
        return this.scheduleRender();
      }
      return;
    }
    if (this.commandResult) {
      if (key === 'up' || key === 'wheelup') return this._scrollCommandResult(-1);
      if (key === 'down' || key === 'wheeldown') return this._scrollCommandResult(1);
      if (key === 'pageup') return this._scrollCommandResult(-Math.max(1, this.dimensions().rows - 6));
      if (key === 'pagedown') return this._scrollCommandResult(Math.max(1, this.dimensions().rows - 6));
      if (key === 'enter' || key === 'escape') return this._closeCommandResult();
      if (key === 'ctrl+c') return this._closeCommandResult();
      return;
    }
    if (this.pendingSelection) {
      const selection = this.pendingSelection;
      const options = this._selectionOptions();
      const move = (index) => {
        selection.selected = options.length ? (index + options.length) % options.length : 0;
        return this.scheduleRender();
      };
      const page = Math.max(1, this._selectionVisibleRows() - 1);
      if (key === 'up' || key === 'wheelup' || key === 'ctrl+p') return move(selection.selected - 1);
      if (key === 'down' || key === 'wheeldown' || key === 'ctrl+n' || key === 'tab') return move(selection.selected + 1);
      if (key === 'pageup') return move(Math.max(0, selection.selected - page));
      if (key === 'pagedown') return move(Math.min(options.length - 1, selection.selected + page));
      if (key === 'home') return move(0);
      if (key === 'end') return move(options.length - 1);
      if (key === 'backspace' || key === 'ctrl+w' || key === 'ctrl+u') {
        selection.query = key === 'backspace' ? Array.from(selection.query).slice(0, -1).join('') : '';
        return move(0);
      }
      if (key === 'enter') {
        const chosen = options[selection.selected];
        if (!chosen) return undefined;
        this.pendingSelection = null;
        selection.resolve(chosen.value);
        return this.scheduleRender();
      }
      if (key === 'escape' || key === 'ctrl+c') {
        this.pendingSelection = null;
        selection.resolve(null);
        return this.scheduleRender();
      }
      return undefined;
    }
    if (this.pendingConfirm) return this._confirmKey(key);
    if (key === 'wheelup') return this._scrollChat(-1, 3);
    if (key === 'wheeldown') return this._scrollChat(1, 3);
    if (key === 'ctrl+y') return this.copyLastCodeBlock();
    const active = this._activeSuggestions();
    if (active && key === 'up') {
      if (active.kind === 'slash' || active.kind === 'slash-argument') {
        this.slashSelection = (this.slashSelection - 1 + active.items.length) % active.items.length;
      } else {
        this.mentionSelection = (this.mentionSelection - 1 + active.items.length) % active.items.length;
      }
      return this.scheduleRender();
    }
    if (active && key === 'down') {
      if (active.kind === 'slash' || active.kind === 'slash-argument') {
        this.slashSelection = (this.slashSelection + 1) % active.items.length;
      } else {
        this.mentionSelection = (this.mentionSelection + 1) % active.items.length;
      }
      return this.scheduleRender();
    }
    switch (key) {
      case 'escape':
        return this._escape();
      case 'shift+tab':
        return this.onPermissionCycle ? this.onPermissionCycle() : undefined;
      case 'ctrl+r':
        return this._openHistorySearch();
      case 'ctrl+g':
        return this.onEditor && !this.busy ? this.onEditor() : undefined;
      case 'paste-image':
        return this.onPasteImage ? this.onPasteImage() : undefined;
      case 'word+left':
        return this._moveWord(-1);
      case 'word+right':
        return this._moveWord(1);
      case 'enter':
        return this._submit();
      case 'newline':
        return this._insertText('\n');
      case 'backspace':
        return this._backspace();
      case 'delete':
        return this._delete();
      case 'left':
      case 'ctrl+b':
        return this._moveHorizontal(-1);
      case 'right':
      case 'ctrl+f':
        return this._moveHorizontal(1);
      case 'up':
        return this._moveVertical(-1);
      case 'down':
        return this._moveVertical(1);
      case 'home':
      case 'ctrl+a':
        return this._goHome();
      case 'end':
        if (!this.input.length && this.scrollAnchor != null) {
          this.scrollAnchor = null;
          return this.scheduleRender();
        }
        return this._goEnd();
      case 'ctrl+e':
        return this._goEnd();
      case 'ctrl+u':
        this.input = [];
        this.cursor = 0;
        return this.scheduleRender();
      case 'ctrl+k':
        return this._killLine();
      case 'ctrl+w':
        return this._deleteWord();
      case 'ctrl+p':
        return this._openCommandPalette();
      case 'ctrl+n':
        return this._openCommandPalette();
      case 'ctrl+up':
      case 'shift+up':
        return this._history(-1);
      case 'ctrl+down':
      case 'shift+down':
        return this._history(1);
      case 'ctrl+t':
        return this.toggleDetails();
      case 'ctrl+o':
        return this.onNewConversation && !this.busy ? this.onNewConversation() : undefined;
      case 'ctrl+l':
        return this.redraw();
      case 'ctrl+c':
        return this._ctrlC();
      case 'ctrl+d':
        return this._requestExit();
      case 'tab':
        if (active) {
          const selected = active.items[active.selected];
          if (!selected) return undefined;
          if (active.kind === 'slash') return this._acceptSlashSuggestion(this._slashSuggestions());
          if (active.kind === 'slash-argument') {
            return this._acceptSlashArgumentSuggestion(this._slashArgumentState());
          }
          return this._acceptMention(selected.value);
        }
        return this.onModeToggle && !this.busy ? this.onModeToggle() : undefined;
      case 'pageup':
        return this._scrollChat(-1);
      case 'pagedown':
        return this._scrollChat(1);
      default:
        return undefined;
    }
  }

  _handleChar(ch) {
    const code = ch.codePointAt(0);
    if (CONTROL_KEYS[code]) {
      this._handleKey(CONTROL_KEYS[code]);
      return;
    }
    if (code < 0x20) return;
    if (this.commandResult) {
      if (ch === 'q' || ch === ' ') this._closeCommandResult();
      return;
    }
    if (this.pendingConfirm && !this.pendingConfirm.typing) {
      const choices = this._confirmChoices();
      const letter = ch.toLocaleLowerCase('en');
      const choice = choices[Number(ch) - 1] || choices.find((entry) => entry.key === (letter === 'e' ? 'y' : letter));
      if (choice) this._chooseConfirm(choice);
      // Someone is writing a message, not answering: ignore what follows.
      else this.pendingConfirm.armedAt = Date.now() + 1000;
      return;
    }
    if (ch === '?' && !this.input.length && !this.pendingConfirm && !this.pendingSelection && !this.pendingSecret) {
      this.showShortcuts();
      return;
    }
    this._lastKeyAt = Date.now();
    this._insertText(ch);
  }

  _parseEscape(buf) {
    if (buf.startsWith('\x1b[200~')) return null;
    const mouse = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])/.exec(buf);
    if (mouse) {
      const button = Number(mouse[1]);
      const key = button & 64 ? (button & 1 ? 'wheeldown' : 'wheelup') : null;
      return {
        len: mouse[0].length,
        key,
        click: button === 0 && mouse[4] === 'M'
          ? { row: Number(mouse[3]), col: Number(mouse[2]) }
          : null
      };
    }
    if (/^\x1b\[<\d*(?:;\d*){0,2}$/.test(buf)) return null;
    const csi = /^\x1b\[([0-9;?]*)([ -/]*)([@-~])/.exec(buf);
    if (csi) {
      const seq = csi[0];
      const key = Object.prototype.hasOwnProperty.call(CSI_KEYS, seq) ? CSI_KEYS[seq] : null;
      return { len: seq.length, key };
    }
    if (/^\x1b\[[0-9;?]*$/.test(buf)) return null;
    if (buf.startsWith('\x1bO')) {
      if (buf.length < 3) return null;
      const seq = buf.slice(0, 3);
      return { len: 3, key: Object.prototype.hasOwnProperty.call(CSI_KEYS, seq) ? CSI_KEYS[seq] : null };
    }
    if (buf.startsWith('\x1b\r') || buf.startsWith('\x1b\n')) return { len: 2, key: 'newline' };
    if (buf.length < 2) return null;
    const alt = { b: 'word+left', f: 'word+right', '\x7f': 'ctrl+w', '\b': 'ctrl+w', v: 'paste-image' }[buf[1]];
    return { len: 2, key: alt || null };
  }

  _armEscapeFlush() {
    if (this._escTimer) return;
    this._escTimer = setTimeout(() => {
      this._escTimer = null;
      if (!this._raw) return;
      if (this._raw[0] === '\x1b' && this._raw.length < 3) {
        if (this._raw.length === 1) {
          this._raw = '';
          this._handleKey('escape');
          return;
        }
        const rest = this._raw.slice(1);
        this._raw = rest;
        this._processRaw();
      }
    }, 35);
  }

  _processRaw() {
    let guard = 0;
    while (this._raw && guard < 20000) {
      guard += 1;
      if (this._raw.startsWith('\x1b[200~')) {
        const end = this._raw.indexOf('\x1b[201~', 6);
        if (end < 0) return;
        const pasted = this._raw.slice(6, end);
        this._raw = this._raw.slice(end + 6);
        this._paste(pasted);
        continue;
      }
      if (this._raw.codePointAt(0) === 0x1b) {
        const parsed = this._parseEscape(this._raw);
        if (parsed === null) {
          this._armEscapeFlush();
          return;
        }
        this._raw = this._raw.slice(parsed.len);
        if (parsed.click) this._handleClick(parsed.click.row, parsed.click.col);
        this._handleKey(parsed.key);
        continue;
      }
      const cp = this._raw.codePointAt(0);
      const ch = String.fromCodePoint(cp);
      this._raw = this._raw.slice(ch.length);
      this._handleChar(ch);
    }
  }
}

module.exports = {
  Screen,
  stripAnsi,
  visibleWidth,
  charWidth,
  sanitize,
  wrapText,
  layoutInput,
  truncatePlain,
  truncateVisible,
  centerLine
};
