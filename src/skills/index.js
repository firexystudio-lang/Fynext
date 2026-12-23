'use strict';

/**
 * Skills: folders with a SKILL.md that explains how to do one kind of task.
 * The model first sees only names and descriptions, and loads the rest with the
 * `skill` tool when a task matches. The format is the one Claude Code and
 * others use, so skills written for them work here too.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const MAX_BODY = 60000;
const MAX_LISTING = 16000;
const MAX_FILES = 60;
const NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/** The small part of YAML that skill headers use. */
function parseHeader(text) {
  const values = {};
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const match = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(lines[i]);
    if (!match) continue;
    let value = match[2].trim();
    const block = /^([>|])[+-]?$/.exec(value);
    const more = [];
    while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || (block && !lines[i + 1].trim()))) {
      i += 1;
      more.push(lines[i].trim());
    }
    if (block) value = more.join(block[1] === '|' ? '\n' : ' ').trim();
    else {
      if (more.length) value = `${value} ${more.join(' ')}`.trim();
      const quoted = /^(["'])([\s\S]*)\1$/.exec(value);
      if (quoted) value = quoted[1] === '"' ? quoted[2].replace(/\\(["\\])/g, '$1') : quoted[2].replace(/''/g, "'");
    }
    values[match[1].toLowerCase()] = value;
  }
  return values;
}

function readSkill(directory, folder, source) {
  const file = path.join(directory, 'SKILL.md');
  let text;
  try {
    if (!fs.statSync(file).isFile()) return null;
    text = fs.readFileSync(file, 'utf8').replace(/^\ufeff/, '');
  } catch (_) {
    return null;
  }
  const front = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  const header = front ? parseHeader(front[1]) : {};
  const name = String(header.name || folder).trim().toLowerCase().replace(/\s+/g, '-');
  const place = `${folder}/SKILL.md`;
  if (!NAME.test(name)) return { error: `${place}: the name may only contain letters, digits, - and _` };
  if (!header.description) return { error: `${place}: add a description between the --- lines at the top` };
  const body = text.slice(front[0].length).trim();
  if (!body) return { error: `${place}: there are no instructions` };
  return {
    name, source, directory, body,
    description: header.description.replace(/\s+/g, ' ').trim().slice(0, 1024),
    // Such a skill only runs when the user types its name.
    manual: /^true$/i.test(header['disable-model-invocation'] || ''),
    hidden: /^false$/i.test(header['user-invocable'] || '')
  };
}

/** Later folders win: a project skill replaces a personal one with its name. */
function skillFolders(workspace, configDirectory, home = os.homedir()) {
  return [
    [path.join(home, '.agents', 'skills'), 'personal'],
    [path.join(home, '.claude', 'skills'), 'personal'],
    [path.join(configDirectory, 'skills'), 'personal'],
    [path.join(workspace, '.agents', 'skills'), 'project'],
    [path.join(workspace, '.claude', 'skills'), 'project'],
    [path.join(workspace, '.fynext', 'skills'), 'project']
  ];
}

function loadSkills(workspace, configDirectory, home) {
  const skills = new Map();
  const errors = [];
  for (const [root, source] of skillFolders(workspace, configDirectory, home)) {
    let entries;
    try {
      entries = fs.readdirSync(root).sort();
    } catch (_) {
      continue;
    }
    for (const folder of entries.slice(0, 300)) {
      if (folder.startsWith('.')) continue;
      const skill = readSkill(path.join(root, folder), folder, source);
      if (!skill) continue;
      if (skill.error) errors.push(skill.error);
      else skills.set(skill.name, skill);
    }
  }
  return { skills: [...skills.values()].sort((a, b) => a.name.localeCompare(b.name)), errors };
}

function skillFiles(skill) {
  const files = [];
  const walk = (directory, prefix, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch (_) {
      return;
    }
    for (const entry of entries) {
      if (files.length >= MAX_FILES) return;
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === '__pycache__') continue;
      const relative = prefix + entry.name;
      if (entry.isDirectory()) {
        if (depth < 4) walk(path.join(directory, entry.name), `${relative}/`, depth + 1);
      } else if (entry.isFile() && relative !== 'SKILL.md') files.push(relative);
    }
  };
  walk(skill.directory, '', 0);
  return files;
}

/** The instructions, with the placeholders filled in. Commands in them are not run. */
function skillText(skill, argumentText) {
  const value = String(argumentText || '').trim();
  const words = (value.match(/"[^"]*"|\S+/g) || []).map((word) => word.replace(/^"|"$/g, ''));
  const uses = /\$ARGUMENTS\b/.test(skill.body);
  const body = skill.body.slice(0, MAX_BODY)
    .replace(/\$\{(?:CLAUDE|FYNEXT)_SKILL_DIR\}/g, () => skill.directory)
    .replace(/\$ARGUMENTS\[(\d)\]/g, (_, index) => words[Number(index)] || '')
    .replace(/\$ARGUMENTS\b/g, () => value);
  const files = skillFiles(skill);
  return [
    `Skill: ${skill.name}`,
    `Folder: ${skill.directory}`,
    ...(files.length ? [`Files in it (read one with the skill tool and its "file" parameter when the instructions call for it): ${files.join(', ')}`] : []),
    '',
    body,
    ...(skill.body.length > MAX_BODY ? ['[The instructions were shortened.]'] : []),
    ...(value && !uses ? ['', `Input for the skill: ${value}`] : [])
  ].join('\n');
}

/** Read a file that belongs to the skill; links must not lead out of its folder. */
function readSkillFile(skill, name) {
  const root = fs.realpathSync(skill.directory);
  let target;
  try {
    target = fs.realpathSync(path.resolve(root, String(name)));
  } catch (_) {
    throw new Error(`"${name}" does not exist in the skill "${skill.name}". Files: ${skillFiles(skill).join(', ') || 'none'}.`);
  }
  const relative = path.relative(root, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Only files inside the skill folder can be read this way.');
  const stat = fs.statSync(target);
  if (!stat.isFile()) throw new Error(`"${name}" is a folder. Files: ${skillFiles(skill).join(', ')}.`);
  if (stat.size > 2 * 1024 * 1024) throw new Error(`"${name}" is too large to read.`);
  const buffer = fs.readFileSync(target);
  if (buffer.includes(0)) throw new Error(`"${name}" is not a text file. Its path is ${target}.`);
  return buffer.toString('utf8');
}

/** The tool definition carries the list, so sub-agents see it as well. */
function skillDefinition(skills) {
  const usable = skills.filter((skill) => !skill.manual);
  if (!usable.length) return null;
  const share = Math.max(80, Math.min(1024, Math.floor(MAX_LISTING / usable.length) - 70));
  const lines = [];
  let room = MAX_LISTING;
  for (const skill of usable) {
    const text = skill.description.length > share ? `${skill.description.slice(0, share - 1)}…` : skill.description;
    const line = `- ${skill.name}: ${text}`;
    if (line.length > room) break;
    room -= line.length;
    lines.push(line);
  }
  return {
    type: 'function',
    function: {
      name: 'skill',
      description: 'Load the instructions of a skill: a tested way of doing one kind of task. When a request matches a skill below, load it before any other step and follow it. Do not mention a skill without loading it, and do not load one twice.\nSkills:\n' + lines.join('\n'),
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Name of the skill' },
          input: { type: 'string', description: 'What the skill should work on, if its instructions take an input' },
          file: { type: 'string', description: 'Read this file from the skill folder instead of the instructions' }
        },
        required: ['name']
      }
    }
  };
}

function createSkill(directory, name) {
  if (!NAME.test(name)) throw new Error('Use lowercase letters, digits, - and _ for the name.');
  const folder = path.join(directory, name);
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, 'SKILL.md');
  fs.writeFileSync(file, [
    '---', `name: ${name}`, 'description: What this skill does, and when Fynext should use it.', '---', '',
    '1. First step', '2. Second step', ''
  ].join('\n'), { flag: 'wx' });
  return file;
}

module.exports = { loadSkills, skillText, skillFiles, readSkillFile, skillDefinition, createSkill, parseHeader };
