'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const MAX_COMMAND_CHARS = 20000;

function readDirectory(directory, source) {
  let entries;
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true });
  } catch (_) {
    return [];
  }
  const commands = [];
  for (const entry of entries) {
    const match = /^([a-z0-9][a-z0-9_-]{0,40})\.md$/i.exec(entry.name);
    if (!entry.isFile() || !match) continue;
    let text;
    try {
      text = fs.readFileSync(path.join(directory, entry.name), 'utf8').slice(0, MAX_COMMAND_CHARS);
    } catch (_) {
      continue;
    }
    const front = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
    const described = front && /^description:\s*(.+)$/m.exec(front[1]);
    const body = (front ? text.slice(front[0].length) : text).trim();
    if (!body) continue;
    commands.push({
      name: match[1].toLowerCase(),
      description: (described ? described[1].trim().replace(/^["']|["']$/g, '') : body.split('\n')[0].replace(/^#+\s*/, '')).slice(0, 100),
      body,
      source
    });
  }
  return commands;
}

/** Commands from the project win over personal ones with the same name. */
function loadCustomCommands(workspace, configDirectory) {
  const personal = readDirectory(path.join(configDirectory || path.join(os.homedir(), '.config', 'fynext'), 'commands'), 'personal');
  const project = readDirectory(path.join(workspace, '.fynext', 'commands'), 'project');
  const byName = new Map();
  for (const command of personal.concat(project)) byName.set(command.name, command);
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** $ARGUMENTS is everything after the name; $1…$9 are single words. */
function expandCommand(command, argumentText) {
  const value = String(argumentText || '').trim();
  const words = (value.match(/"[^"]*"|\S+/g) || []).map((word) => word.replace(/^"|"$/g, ''));
  const uses = /\$(?:ARGUMENTS|[1-9])/.test(command.body);
  const text = command.body.replace(/\$(ARGUMENTS|[1-9])/g, (_, key) => (key === 'ARGUMENTS' ? value : words[Number(key) - 1] || ''));
  return !uses && value ? `${text}\n\n${value}` : text;
}

module.exports = { loadCustomCommands, expandCommand };
