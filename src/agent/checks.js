'use strict';

/**
 * Checks after Fynext changes files. Two kinds:
 *  - syntax: only parses the file, so it always runs;
 *  - project checks (types, lint): they run code and settings of the project,
 *    so the user turns them on per folder.
 */
const fs = require('fs');
const path = require('path');
const { findOnPath, runProcess } = require('../tools/process');

const MAX_OUTPUT = 6000;

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (_) {
    return null;
  }
}

function readJson(file) {
  try {
    return JSON.parse(readText(file));
  } catch (_) {
    return null;
  }
}

function jsonError(text) {
  if (!text.trim()) return null;
  try {
    JSON.parse(text.replace(/^\ufeff/, ''));
    return null;
  } catch (err) {
    return err.message;
  }
}

/** Parse one changed file. `before` keeps errors that were already there quiet. */
async function checkSyntax(file, before, options = {}) {
  const extension = path.extname(file).toLowerCase();
  const text = readText(file);
  if (text == null || text.length > 1024 * 1024) return null;
  if (extension === '.json') {
    // Some .json files allow comments.
    if (/^(?:tsconfig|jsconfig)[\w.-]*\.json$|^\.eslintrc|^devcontainer/i.test(path.basename(file)) || /[\\/]\.vscode[\\/]/.test(file)) return null;
    const error = jsonError(text);
    return error && !(before != null && before.trim() && jsonError(before)) ? error : null;
  }
  if (!['.js', '.cjs', '.mjs'].includes(extension)) return null;
  // JSX and Flow in .js files are fine for a bundler but not for Node.
  if (/@flow\b/.test(text.slice(0, 500)) || /(?:return|=>|[(=?:&|])\s*\(?\s*<(?:[A-Za-z][\w.]*|>)/.test(text)) return null;
  const result = await runProcess({ file: process.execPath, args: ['--check', file], cwd: path.dirname(file), timeoutMs: 15000, signal: options.signal, env: cleanNodeEnvironment() });
  if (result.code !== 1 || !/SyntaxError/.test(result.stderr)) return null;
  return result.stderr.split('\n').filter((line) => line.trim() && !/^\s+at |^Node\.js v/.test(line)).slice(0, 8).join('\n');
}

/** NODE_OPTIONS could load code of the project into a check that only parses. */
function cleanNodeEnvironment() {
  const env = Object.assign({}, process.env);
  delete env.NODE_OPTIONS;
  return env;
}

function hasAny(root, names) {
  return names.some((name) => fs.existsSync(path.join(root, name)));
}

/** Project checks that this folder is set up for. Nothing is ever installed. */
function detectChecks(root) {
  const checks = [];
  const add = (id, label, file, args, match) => {
    if (file) checks.push({ id, label, file, args, match });
  };
  const local = (file) => (fs.existsSync(path.join(root, 'node_modules', file)) ? path.join('node_modules', file) : null);
  const tsc = local('typescript/bin/tsc');
  if (tsc && hasAny(root, ['tsconfig.json'])) add('tsc', 'tsc --noEmit', process.execPath, () => [tsc, '--noEmit', '--pretty', 'false'], /\.(?:[cm]?tsx?|[cm]?jsx?)$/i);
  const eslint = local('eslint/bin/eslint.js');
  const manifest = readJson(path.join(root, 'package.json')) || {};
  if (eslint && (manifest.eslintConfig || hasAny(root, ['eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs', 'eslint.config.ts', '.eslintrc', '.eslintrc.js', '.eslintrc.cjs', '.eslintrc.json', '.eslintrc.yml', '.eslintrc.yaml']))) {
    add('eslint', 'eslint (changed files)', process.execPath, (files) => [eslint, '--quiet', ...files], /\.(?:[cm]?tsx?|[cm]?jsx?|vue|svelte)$/i);
  }
  const python = readText(path.join(root, 'pyproject.toml')) || '';
  if (hasAny(root, ['ruff.toml', '.ruff.toml']) || /^\[tool\.ruff/m.test(python)) add('ruff', 'ruff check (changed files)', findOnPath('ruff'), (files) => ['check', '--quiet', ...files], /\.pyi?$/i);
  if (hasAny(root, ['go.mod'])) add('go', 'go vet ./...', findOnPath('go'), () => ['vet', './...'], /\.go$/i);
  if (hasAny(root, ['Cargo.toml'])) add('cargo', 'cargo check', findOnPath('cargo'), () => ['check', '--quiet', '--message-format', 'short'], /\.rs$/i);
  return checks;
}

/** Run the checks that fit the changed files. Returns [{ label, ok, output, skipped }]. */
async function runChecks(root, checks, files, options = {}) {
  const results = [];
  for (const check of checks) {
    const wanted = files.filter((file) => check.match.test(file) && fs.existsSync(file))
      .map((file) => path.relative(root, file)).filter((file) => file && !file.startsWith('..') && !path.isAbsolute(file));
    if (!wanted.length) continue;
    if (options.signal && options.signal.aborted) break;
    if (options.onStart) options.onStart(check);
    // "./" keeps a file name that starts with "-" from being read as an option.
    const result = await runProcess({ file: check.file, args: check.args(wanted.map((file) => `.${path.sep}${file}`)), cwd: root, timeoutMs: 120000, signal: options.signal });
    let output = `${result.stdout}\n${result.stderr}`.trim();
    if (output.length > MAX_OUTPUT) output = `${output.slice(0, MAX_OUTPUT)}\n… [shortened]`;
    results.push({
      id: check.id, label: check.label, output, durationMs: result.durationMs,
      ok: result.code === 0,
      // A tool that could not run says nothing about the code.
      skipped: Boolean(result.error || result.timedOut || result.aborted || (check.id === 'eslint' && result.code === 2))
    });
  }
  return results;
}

module.exports = { checkSyntax, detectChecks, runChecks };
