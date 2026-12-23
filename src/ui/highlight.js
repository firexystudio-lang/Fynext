'use strict';

const path = require('path');
const { C } = require('./theme');

const WORDS = {
  js: 'as async await break case catch class const continue debugger default delete do else enum export extends finally for from function get if implements import in instanceof interface let new of private protected public readonly return set static super switch this throw try type typeof var void while with yield',
  py: 'and as assert async await break case class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return self try while with yield',
  c: 'abstract auto base bool boolean break byte case catch char class const constexpr continue default defer delete do double else enum explicit export extends extern final finally float fn for foreach friend func go goto if impl implements import in inline int interface internal is let long loop map match mod mut namespace new operator out override package private protected pub public range readonly ref return sealed select self short signed sizeof static struct super switch template this throw throws trait try type typedef typename union unsafe unsigned use using var virtual void volatile when where while yield',
  sh: 'case do done elif else esac exit export fi for function if in local return set then unset until while echo cd sudo',
  sql: 'add all alter and as asc between by case constraint create default delete desc distinct drop else end exists foreign from full group having in index inner insert into is join key left like limit not null on or order outer primary references right select set table then union unique update values view when where with'
};
const FAMILY = {
  js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', ts: 'js', tsx: 'js', javascript: 'js', typescript: 'js', vue: 'js', svelte: 'js', json: 'js', json5: 'js',
  py: 'py', python: 'py', rb: 'py', ruby: 'py',
  c: 'c', h: 'c', cc: 'c', cpp: 'c', cs: 'c', java: 'c', kt: 'c', go: 'c', rs: 'c', rust: 'c', php: 'c', swift: 'c', dart: 'c', ino: 'c', scala: 'c',
  sh: 'sh', bash: 'sh', zsh: 'sh', shell: 'sh', ps1: 'sh', powershell: 'sh', bat: 'sh', cmd: 'sh', dockerfile: 'sh', makefile: 'sh',
  sql: 'sql',
  html: 'markup', htm: 'markup', xml: 'markup', svg: 'markup',
  css: 'css', scss: 'css', less: 'css',
  yaml: 'yaml', yml: 'yaml', toml: 'yaml', ini: 'yaml', env: 'yaml'
};
const KEYWORDS = Object.fromEntries(Object.entries(WORDS).map(([name, words]) => [name, new Set(words.split(' '))]));
const CONSTANTS = /^(?:true|false|null|undefined|None|True|False|nil|NaN|Infinity|NULL)$/;

const HASH_COMMENT = new Set(['py', 'sh', 'yaml']);
const TOKEN = /(\/\/.*|\/\*.*?(?:\*\/|$)|#.*|--.*|<!--.*?(?:-->|$))|("(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|`(?:\\.|[^`\\])*`?)|(\b0x[\da-fA-F]+\b|\b\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?\b)|([A-Za-z_$][\w$]*)|(\s+)|(.)/gu;

function languageFor(name) {
  const value = String(name || '').trim().toLowerCase();
  if (!value) return '';
  const extension = path.extname(value).slice(1);
  return FAMILY[extension] || FAMILY[value] || FAMILY[path.basename(value)] || '';
}

function paint(color, text) {
  // Back to the theme's text colour, not the terminal's own, which may be
  // unreadable on the theme background.
  return color + text + C.text;
}

function highlightMarkup(line) {
  return line.replace(/(<!--.*?(?:-->|$))|(<\/?)([\w:-]+)|([\w:-]+)(=)("[^"]*"?|'[^']*'?)|(\/?>)/g,
    (match, comment, open, tag, attribute, equals, value, close) => {
      if (comment) return paint(C.grayDim, comment);
      if (tag) return paint(C.grayDim, open) + paint(C.blue, tag);
      if (attribute) return paint(C.cyan, attribute) + equals + paint(C.green, value);
      return paint(C.grayDim, close || match);
    });
}

function highlightYaml(line) {
  if (/^\s*[#;]/.test(line)) return paint(C.grayDim, line);
  if (/^\s*\[.*\]\s*$/.test(line)) return paint(C.yellow, line);
  const pair = /^(\s*(?:-\s+)?)([\w."'/@-]+)(\s*[:=])(.*)$/.exec(line);
  if (!pair) return highlightCode(line, 'yaml');
  return pair[1] + paint(C.blue, pair[2]) + pair[3] + highlightCode(pair[4], 'yaml');
}

function highlightCode(line, family) {
  const keywords = KEYWORDS[family] || new Set();
  let out = '';
  let match;
  TOKEN.lastIndex = 0;
  while ((match = TOKEN.exec(line)) !== null) {
    const [text, comment, string, number, word] = match;
    if (comment) {
      const hash = comment[0] === '#';
      const dashes = comment.startsWith('--') && !comment.startsWith('-->');
      const real = hash ? HASH_COMMENT.has(family) : dashes ? family === 'sql' : !HASH_COMMENT.has(family);
      if (real) {
        out += paint(C.grayDim, comment);
        continue;
      }
      // Not a comment in this language: emit one character and carry on.
      out += text[0];
      TOKEN.lastIndex = match.index + 1;
    } else if (string) out += paint(C.green, string);
    else if (number) out += paint(C.yellow, number);
    else if (word) {
      const lookup = family === 'sql' ? word.toLowerCase() : word;
      if (keywords.has(lookup)) out += paint(C.accentDeep, word);
      else if (CONSTANTS.test(word)) out += paint(C.yellow, word);
      else if (line[TOKEN.lastIndex] === '(') out += paint(C.blue, word);
      else out += word;
    } else out += text;
  }
  return out;
}

/** Colour one line of code. Only foreground codes are used, so backgrounds survive. */
function highlightLine(line, language) {
  const family = FAMILY[language] || languageFor(language) || language;
  if (!line || process.env.NO_COLOR || line.length > 2000) return line;
  if (family === 'markup') return highlightMarkup(line);
  if (family === 'yaml') return highlightYaml(line);
  if (family === 'css') {
    const rule = /^(\s*)([\w-]+)(\s*:)(.*)$/.exec(line);
    return rule ? rule[1] + paint(C.blue, rule[2]) + rule[3] + highlightCode(rule[4], 'css') : highlightCode(line, 'css');
  }
  return KEYWORDS[family] ? highlightCode(line, family) : line;
}

module.exports = { highlightLine, languageFor };
