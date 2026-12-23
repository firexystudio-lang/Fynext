'use strict';

const path = require('path');

const PERMISSION_MODES = ['ask', 'edits', 'auto'];
const MODE_LABELS = {
  ask: 'Ask before changes',
  edits: 'Auto-accept edits',
  auto: 'Auto-approve'
};

// Anything that can chain, substitute, expand, or redirect. A command that
// contains one of these is never matched by a prefix rule.
const SHELL_META = /[;&|<>`$(){}^%!\r\n]/;

// Matches a word only where a command name can stand, so that `npm run format`
// is not mistaken for the disk formatter.
const atCommand = (words) => new RegExp('(?:^|[;&|(`\\n]\\s*|\\s/[ck]\\s+"?)(?:' + words + ')', 'i');

const HIGH_IMPACT = [
  [/(?:^|[\s;&|(`])sudo\b|(?:^|[\s;&|(`])(?:su|doas|runas)\s/i, 'runs with elevated privileges'],
  [/(?:^|[\s;&|(`/\\])rm\s+(?:-\S+\s+)*(?:-\w*[rRf]\w*|--recursive|--force)/, 'deletes files permanently'],
  [atCommand('(?:rmdir|rd)\\b'), 'deletes folders'],
  [atCommand('(?:del|erase)\\b'), 'deletes files'],
  [/\bremove-item\b|(?:^|[\s;&|(`])ri\s+.*-recurse/i, 'deletes files'],
  [/\bfind\b.*\s-(?:delete|exec|execdir|ok)\b/i, 'runs an action on every match'],
  [atCommand('(?:format|diskpart|mkfs(?:\\.\\w+)?|fdisk|shred|wipefs)\\b'), 'can erase a disk'],
  [/(?:^|[\s;&|(`])dd\s+.*\bof=/i, 'writes raw data to a device or file'],
  [/\bgit\s+(?:-\S+\s+)*reset\s+.*--hard/i, 'discards uncommitted work'],
  [/\bgit\s+(?:-\S+\s+)*clean\b.*-\w*[fdx]/i, 'deletes untracked files'],
  [/\bgit\s+(?:-\S+\s+)*(?:checkout|restore)\b.*(?:\s--(?:\s|$)|\s\.(?:\s|$))/i, 'discards uncommitted work'],
  [/\bgit\s+(?:-\S+\s+)*push\b.*(?:--force|--delete|\s-f\b|\s\+)/i, 'rewrites remote history'],
  [/\bgit\s+(?:-\S+\s+)*(?:filter-branch|filter-repo)\b/i, 'rewrites history'],
  [/\b(?:drop|truncate)\s+(?:table|database|schema)\b/i, 'destroys database data'],
  [/(?:curl|wget|iwr|invoke-webrequest|irm|invoke-restmethod)\b[^|]*\|\s*(?:sudo\s+)?(?:ba|z|da|fi)?sh\b/i, 'runs code downloaded from the internet'],
  [/(?:\biex\b|invoke-expression)/i, 'runs dynamically generated code'],
  [/\bpowershell(?:\.exe)?\b.*\s-e(?:nc|ncodedcommand)?\s/i, 'runs an encoded command'],
  [/(?:^|[\s;&|(`])(?:chmod|chown)\s+(?:-\S*R|.*\b777\b)/, 'changes permissions broadly'],
  [atCommand('(?:shutdown|reboot|halt|poweroff)\\b'), 'shuts down the computer'],
  [atCommand('(?:reg|schtasks|sc|netsh|setx|crontab|launchctl|systemctl)\\s'), 'changes system configuration'],
  [/\b(?:npm|pnpm|yarn)\s+(?:publish|unpublish|deprecate)\b|\bgh\s+release\b/i, 'publishes publicly'],
  [/(?:^|[^0-9&>=-])>{1,2}(?!\s*(?:&|nul\b|\/dev\/null))/i, 'writes to a file through redirection'],
  [/(?:^|\s)(?:~|\$HOME|%USERPROFILE%)?[\\/]?\.(?:ssh|aws|gnupg|kube)\b/i, 'touches credential files']
];

// Two- or three-word command heads that stay harmless to repeat with other
// arguments. Interpreters and package runners are deliberately missing: an
// "always allow node" rule would allow any code at all.
const PREFIX_HEADS = new Set([
  'npm test', 'pnpm test', 'yarn test', 'cargo build', 'cargo check', 'cargo test', 'cargo fmt', 'cargo clippy',
  'go build', 'go test', 'go vet', 'go fmt', 'dotnet build', 'dotnet test',
  'git add', 'git commit', 'git status', 'git diff', 'git log', 'git show', 'git fetch', 'git pull'
]);
const SCRIPT_HEADS = /^(?:npm|pnpm|yarn|bun)\s+run\s+[\w:.-]+/;

function clean(value) {
  return String(value == null ? '' : value).trim().replace(/[ \t]+/g, ' ');
}

function assessCommand(command) {
  const text = String(command || '');
  const reasons = [];
  for (const [pattern, reason] of HIGH_IMPACT) {
    if (pattern.test(text) && !reasons.includes(reason)) reasons.push(reason);
  }
  return { high: reasons.length > 0, reasons };
}

function commandRule(command) {
  const text = clean(command);
  if (!text) return null;
  if (!SHELL_META.test(text)) {
    const script = SCRIPT_HEADS.exec(text);
    if (script) return { type: 'prefix', value: script[0] };
    const head = text.split(' ').slice(0, 2).join(' ');
    if (PREFIX_HEADS.has(head)) return { type: 'prefix', value: head };
  }
  return { type: 'exact', value: text };
}

function matchesRule(rule, command) {
  if (!rule || typeof rule.value !== 'string' || !rule.value) return false;
  const text = clean(command);
  if (rule.type === 'exact') return text === rule.value;
  if (rule.type !== 'prefix' || SHELL_META.test(text)) return false;
  return text === rule.value || text.startsWith(rule.value + ' ');
}

function permissionMode(cfg) {
  if (!cfg || cfg.approveDestructive === false) return 'auto';
  return cfg.permissionMode === 'edits' ? 'edits' : 'ask';
}

function setPermissionMode(cfg, mode) {
  if (!PERMISSION_MODES.includes(mode)) throw new Error(`Unknown permission mode: ${mode}`);
  cfg.approveDestructive = mode !== 'auto';
  cfg.permissionMode = mode;
  return mode;
}

/**
 * Decide whether a request may run without asking.
 * `force` marks actions that must be confirmed in every mode.
 */
function decide(cfg, request) {
  if (cfg.toolCallApproved) return 'allow';
  if (request.force) return 'ask';
  const mode = permissionMode(cfg);
  if (mode === 'auto') return 'allow';
  if (request.kind === 'edit' && mode === 'edits') return 'allow';
  if (request.kind === 'command' && Array.isArray(cfg.permissionRules) &&
      cfg.permissionRules.some((rule) => matchesRule(rule, request.command))) {
    return 'allow';
  }
  if (['mcp', 'browser'].includes(request.kind) && Array.isArray(cfg.permissionRules) &&
      cfg.permissionRules.some((rule) => rule.type === request.kind && rule.value === request.rule.value)) {
    return 'allow';
  }
  return 'ask';
}

function ruleLabel(rule) {
  if (rule.type === 'mcp' || rule.type === 'browser') return rule.label || rule.value;
  return rule.type === 'prefix' ? `${rule.value} …` : rule.value;
}

// Files that make other programs execute code or change how Fynext behaves.
function isProtectedPath(workspace, filePath) {
  const relative = path.relative(workspace, filePath).replace(/\\/g, '/').toLowerCase();
  return /(?:^|\/)\.git(?:\/|$)/.test(relative) ||
    /(?:^|\/)\.(?:husky|vscode|idea)\//.test(relative) ||
    /(?:^|\/)\.fynext\/commands\//.test(relative) ||
    /(?:^|\/)\.(?:bashrc|bash_profile|zshrc|profile|npmrc|gitconfig|envrc)$/.test(relative);
}

module.exports = {
  PERMISSION_MODES,
  MODE_LABELS,
  SHELL_META,
  assessCommand,
  commandRule,
  matchesRule,
  permissionMode,
  setPermissionMode,
  decide,
  ruleLabel,
  isProtectedPath
};
