'use strict';

function plural(count, word) {
  const irregular = { match: 'matches', entry: 'entries' };
  return `${count} ${count === 1 ? word : irregular[word] || word + 's'}`;
}

function duration(ms) {
  const value = Number(ms) || 0;
  if (value < 1000) return '';
  const seconds = value / 1000;
  if (seconds < 60) return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)}s`;
  return `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
}

function firstLine(text) {
  return String(text || '').split('\n').find((line) => line.trim()) || '';
}

function parseShell(text) {
  const value = String(text || '');
  const code = /\[exit code: (\d+|error)\]\s*$/.exec(value);
  const body = value.replace(/\n?\[exit code: (?:\d+|error)\]\s*$/, '').replace(/^\[stderr\] /gm, '');
  return { code: code ? code[1] : null, body: body.trim() ? body : '' };
}

/** What a person wants to know about a finished tool call, plus output worth showing. */
function summarizeTool(name, args, text, ok, ms) {
  const value = String(text == null ? '' : text);
  const time = duration(ms);
  const suffix = time ? ` · ${time}` : '';
  if (!ok) return { summary: firstLine(value).replace(/^ERROR:\s*/, '') + suffix, output: '' };
  if (/^The user declined/.test(value)) return { summary: 'Declined', output: '', declined: true };
  const lines = value.split('\n');
  if (name === 'shell_exec' && args && args.background && /^Started /.test(value)) {
    return { summary: lines[0].replace(/^Started /, ''), output: lines.slice(1).join('\n').trim() };
  }
  switch (name) {
    case 'fs_read': {
      const range = /\(lines (\d+)-(\d+) \/ (\d+)/.exec(lines[0]);
      const total = /\((\d+) lines\)/.exec(lines[0]);
      return { summary: (range ? `lines ${range[1]}–${range[2]} of ${range[3]}` : total ? plural(Number(total[1]), 'line') : 'read') + suffix, output: '' };
    }
    case 'fs_list':
      return { summary: plural(lines.slice(1).filter((line) => /^\[[DF]\]/.test(line)).length, 'entry') + suffix, output: '' };
    case 'fs_glob':
      return { summary: (/^No matches/.test(value) ? 'no files' : plural(lines.slice(1).filter((line) => !line.startsWith('…')).length, 'file')) + suffix, output: '' };
    case 'fs_grep':
      return { summary: (/^No matches/.test(value) ? 'no matches' : plural(lines.slice(1).filter((line) => !line.startsWith('…')).length, 'match')) + suffix, output: '' };
    case 'web_search':
      return { summary: (/^No results/.test(value) ? 'no results' : plural((value.match(/^\d+\. /gm) || []).length, 'result')) + suffix, output: '' };
    case 'web_fetch':
      return { summary: `${Math.max(1, Math.round(value.length / 1024))} KB of text${suffix}`, output: '' };
    case 'shell_exec':
    case 'git_status':
    case 'git_diff':
    case 'git_log': {
      const shell = parseShell(value);
      const failed = shell.code !== '0' && shell.code != null;
      const cancelled = /\[cancelled\]/.test(value);
      const timedOut = /\[timeout: /.test(value);
      const status = cancelled ? 'cancelled' : timedOut ? 'timed out' : failed ? `exit code ${shell.code}` : shell.body ? 'done' : 'done, no output';
      return { summary: status + suffix, output: name === 'shell_exec' || failed ? shell.body : '', failed };
    }
    case 'shell_output':
    case 'shell_stop':
      return { summary: lines[0].replace(/^\S+ /, '') + suffix, output: lines.slice(1).join('\n').trim() };
    case 'agent':
      return { summary: 'done' + suffix, output: value };
    case 'computer':
      return { summary: /^(?:Done|Screenshot|Waited|Opened|Started)/.test(value) ? 'done' : `${lines.length} lines`, output: '' };
    case 'page_view':
      return { summary: (/: ([^:]*found)$/.exec(lines[0]) || [])[1] || firstLine(value), output: lines.filter((line) => line.startsWith('- ')).map((line) => line.slice(2)).join('\n') };
    case 'skill':
      return { summary: 'loaded', output: '' };
    case 'todo_write':
    case 'ask_user':
      return { summary: firstLine(value), output: '' };
    default:
      if (/^mcp__/.test(name)) return { summary: 'done' + suffix, output: value };
      return { summary: '', output: '', quiet: true };
  }
}

module.exports = { summarizeTool, duration };
