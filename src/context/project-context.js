'use strict';

const fs = require('fs');
const path = require('path');
const { runGitSync } = require('../tools/process');

const DEFAULT_EXCLUDES = new Set([
  '.git',
  'node_modules',
  '.venv',
  'venv',
  'dist',
  'build',
  'coverage',
  '.next',
  '.cache',
  '.idea',
  '.vscode',
  '.fynext',
  '__pycache__'
]);

function readJsonSafe(filePath) {
  try {
    const text = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(text);
  } catch (_) {
    return null;
  }
}

function normalizeExt(name) {
  const ext = path.extname(name).toLowerCase();
  if (!ext) return 'no-extension';
  return ext.slice(1) || 'no-extension';
}

function collectProjectSnapshot(cfg) {
  const result = {
    fileCount: 0,
    dirCount: 0,
    languages: {},
    keyFiles: [],
    fileList: []
  };

  let visited = 0;
  const queue = [cfg.workspace];
  while (queue.length && visited < 250) {
    const current = queue.shift();
    if (!current) continue;
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch (_) {
      continue;
    }

    const dirs = [];
    for (const entry of entries) {
      if (entry.name.startsWith('.') && !['.github', '.vscode', '.fynext'].includes(entry.name)) {
        continue;
      }
      if (entry.isDirectory()) {
        if (DEFAULT_EXCLUDES.has(entry.name)) continue;
        dirs.push(path.join(current, entry.name));
        result.dirCount += 1;
      } else if (entry.isFile()) {
        const fullPath = path.join(current, entry.name);
        result.fileCount += 1;
        result.fileList.push(fullPath);
        const ext = normalizeExt(entry.name);
        result.languages[ext] = (result.languages[ext] || 0) + 1;
        if (['json', 'md', 'js', 'ts', 'tsx', 'py', 'yml', 'yaml', 'sql', 'css'].includes(ext)) {
          result.keyFiles.push(path.relative(cfg.workspace, fullPath).replace(/\\/g, '/'));
        }
      }
    }

    for (const dir of dirs) queue.push(dir);
    visited += 1;
  }

  result.keyFiles = [...new Set(result.keyFiles)].slice(0, 12);
  return result;
}

function readPackageInfo(cfg) {
  const pkgPath = path.join(cfg.workspace, 'package.json');
  const pkg = readJsonSafe(pkgPath);
  if (!pkg) return null;
  return {
    name: pkg.name || path.basename(cfg.workspace),
    version: pkg.version || 'unknown',
    scripts: pkg.scripts || {},
    dependencies: Object.keys(pkg.dependencies || {}).slice(0, 10),
    devDependencies: Object.keys(pkg.devDependencies || {}).slice(0, 10)
  };
}

function readProjectFiles(cfg) {
  const packageInfo = readPackageInfo(cfg);
  const matches = [];
  for (const name of ['README.md', 'README.MD', 'package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod', 'Dockerfile']) {
    const filePath = path.join(cfg.workspace, name);
    if (fs.existsSync(filePath)) {
      matches.push(path.relative(cfg.workspace, filePath).replace(/\\/g, '/'));
    }
  }
  if (packageInfo && packageInfo.name) {
    matches.push(`package: ${packageInfo.name}`);
  }
  return matches;
}

function buildArchitectureMap(snapshot, packageInfo, workspace) {
  const files = (snapshot.fileList || []).map((file) =>
    path.isAbsolute(file) ? path.relative(workspace, file) : file
  );
  const normalizedFiles = files.map((file) => file.replace(/\\/g, '/'));
  const topLevelDirs = [...new Set(normalizedFiles
    .filter((file) => file.includes('/'))
    .map((file) => file.split('/')[0]))].slice(0, 12);
  const entryCandidates = normalizedFiles.filter((file) =>
    /^(?:(?:src|app|lib)\/)?(?:index|main|app|server)\.[^/]+$/i.test(file)
  ).slice(0, 12);
  const testFiles = files.filter((file) =>
    /(?:^|[\\/])(?:test|tests|__tests__)(?:[\\/])|(?:^|[\\/])[^\\/]+\.(?:test|spec)\.[^\\/]+$/i.test(file)
  ).slice(0, 12);

  return {
    topLevelDirs,
    entryCandidates,
    testFiles,
    scripts: packageInfo && packageInfo.scripts ? packageInfo.scripts : {}
  };
}

function readGitInfo(cfg) {
  const gitRoot = path.join(cfg.workspace, '.git');
  if (!fs.existsSync(gitRoot)) {
    return { branch: 'not-a-git-repo', status: 'Git information is not available', recentCommits: [] };
  }

  try {
    const head = runGitSync(['symbolic-ref', '--short', '-q', 'HEAD'], cfg.workspace).stdout.trim() ||
      runGitSync(['rev-parse', '--short', 'HEAD'], cfg.workspace).stdout.trim();
    const status = runGitSync(['status', '--short', '--branch'], cfg.workspace);
    if (status.code !== 0) throw new Error(status.stderr);
    const log = runGitSync(['log', '--oneline', '-5'], cfg.workspace);
    const recentCommits = log.code === 0 ? log.stdout.trim() : '';
    return {
      branch: head || 'detached',
      status: status.stdout.trim() || 'No Git status',
      changedFiles: status.stdout.split('\n').filter((line) => line && !line.startsWith('##')).length,
      recentCommits: recentCommits ? recentCommits.split(/\n+/).filter(Boolean) : []
    };
  } catch (_) {
    return { branch: 'git-unavailable', status: 'Could not read Git status', recentCommits: [] };
  }
}

function ensureProjectMemory(cfg) {
  const dir = path.join(cfg.workspace, '.fynext');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'project-memory.json');
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, JSON.stringify({ createdAt: new Date().toISOString() }, null, 2));
  }
  return file;
}

function refreshProjectMemory(cfg) {
  const snapshot = collectProjectSnapshot(cfg);
  const packageInfo = readPackageInfo(cfg);
  const memory = {
    workspace: cfg.workspace,
    projectName: packageInfo ? packageInfo.name : path.basename(cfg.workspace),
    generatedAt: new Date().toISOString(),
    packageInfo,
    keyFiles: snapshot.keyFiles,
    architecture: buildArchitectureMap(snapshot, packageInfo, cfg.workspace),
    fileCount: snapshot.fileCount,
    dirCount: snapshot.dirCount,
    languages: snapshot.languages,
    fileList: snapshot.fileList.slice(0, 200),
    git: readGitInfo(cfg),
    importantFiles: readProjectFiles(cfg)
  };

  const file = ensureProjectMemory(cfg);
  fs.writeFileSync(file, JSON.stringify(memory, null, 2));
  return memory;
}

function readProjectMemory(cfg) {
  const file = ensureProjectMemory(cfg);
  return readJsonSafe(file) || {};
}

function buildProjectMemoryText(memory) {
  const languageSummary = Object.entries(memory.languages || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([ext, count]) => `${ext}: ${count}`)
    .join(', ') || 'unknown';

  const keyFiles = (memory.keyFiles || []).slice(0, 5).join(', ') || 'none';
  const gitStatus = memory.git && memory.git.status ? memory.git.status.split('\n').slice(0, 3).join(' | ') : 'no Git information';
  const recentCommits = memory.git && memory.git.recentCommits && memory.git.recentCommits.length
    ? memory.git.recentCommits.slice(0, 3).join(' | ')
    : 'no commits';
  const architecture = memory.architecture || {};
  const architectureHints = [
    (architecture.topLevelDirs || []).length ? `directories: ${architecture.topLevelDirs.join(', ')}` : '',
    (architecture.entryCandidates || []).length ? `entry candidates: ${architecture.entryCandidates.join(', ')}` : '',
    (architecture.testFiles || []).length ? `tests: ${architecture.testFiles.join(', ')}` : ''
  ].filter(Boolean).join(' | ') || 'not determined yet';
  const scripts = Object.entries(architecture.scripts || {}).map(([name, command]) => `${name}: ${command}`);

  return [
    `- Project: ${memory.projectName || path.basename(memory.workspace || process.cwd())}`,
    `- Directory: ${memory.workspace || process.cwd()}`,
    `- File count: ${memory.fileCount || 0}`,
    `- Languages: ${languageSummary}`,
    `- Important files: ${keyFiles}`,
    `- Architecture hints (inferred from file names; verify): ${architectureHints}`,
    `- Project commands: ${scripts.slice(0, 8).join(' | ') || 'no package scripts found'}`,
    `- Git: ${gitStatus}`,
    `- Recent commits: ${recentCommits}`
  ].join('\n');
}

function reviewProject(cfg, memory) {
  const files = (memory.fileList || []).slice(0, 200);
  const issues = [];
  const code = /\.(?:c|cc|cpp|cs|css|go|h|html?|java|jsx?|kt|mjs|cjs|php|py|rb|rs|sh|sql|swift|tsx?|vue|svelte|ya?ml|json|env|toml|ini)$/i;
  const patterns = [
    { regex: /(?:sk-[A-Za-z0-9_-]{20,}|AIza[\w-]{30,}|gh[pousr]_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/, label: 'possible leaked key', rank: 0 },
    { regex: /(?:password|passwd|secret|api[_-]?key|token)["']?\s*[:=]\s*["'][^"'\s]{8,}["']/i, label: 'hard-coded secret-like value', rank: 0 },
    { regex: /(?<![\w.])eval\s*\(/, label: 'eval() usage', rank: 1 },
    { regex: /document\.write\s*\(|dangerouslySetInnerHTML/, label: 'potentially unsafe DOM rendering', rank: 1 },
    { regex: /\.innerHTML\s*\+?=/, label: 'innerHTML assignment', rank: 2 },
    { regex: /\b(?:child_process\.exec|execSync|os\.system|shell\s*=\s*True)\b/, label: 'shell command execution', rank: 2 },
    { regex: /\b(?:TODO|FIXME|HACK|XXX)\b/, label: 'technical debt note', rank: 3 }
  ];

  for (const file of files) {
    const abs = path.isAbsolute(file) ? file : path.join(cfg.workspace, file);
    if (!code.test(abs) || /(?:^|[\\/])(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(abs)) continue;
    let text;
    try {
      const stat = fs.statSync(abs);
      if (!stat.isFile() || stat.size > 500000) continue;
      text = fs.readFileSync(abs, 'utf8');
    } catch (_) {
      continue;
    }
    const relative = path.relative(cfg.workspace, abs).replace(/\\/g, '/');
    const lines = text.split('\n');
    for (const pattern of patterns) {
      const line = lines.findIndex((value) => value.length < 2000 && pattern.regex.test(value));
      if (line >= 0) issues.push({ rank: pattern.rank, text: `${relative}:${line + 1} — ${pattern.label}` });
    }
  }

  return issues.sort((a, b) => a.rank - b.rank).map((issue) => issue.text).slice(0, 25);
}

module.exports = {
  ensureProjectMemory,
  readProjectMemory,
  refreshProjectMemory,
  buildProjectMemoryText,
  reviewProject
};
