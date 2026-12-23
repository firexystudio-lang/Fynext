'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const skills = require('../../src/skills');
const tools = require('../../src/tools');

function setup(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fynext-skill-')));
  t.after(() => {
    tools.setSkills([]);
    fs.rmSync(root, { recursive: true, force: true });
  });
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  const load = () => {
    const result = skills.loadSkills(path.join(root, 'ws'), path.join(root, 'config'), path.join(root, 'home'));
    tools.setSkills(result.skills);
    return result;
  };
  return { root, write, load };
}
const md = (header, body = 'Adımları izle.') => `---\r\n${header}\r\n---\r\n${body}`;

test('reads skills from project and personal folders, project first', (t) => {
  const { write, load } = setup(t);
  write('home/.claude/skills/rapor/SKILL.md', md('name: rapor\ndescription: kişisel'));
  write('ws/.claude/skills/rapor/SKILL.md', md('name: rapor\ndescription: >-\n  Rapor yazar.\n  İstenince kullan.\nallowed-tools: Bash'));
  write('config/skills/ozet/SKILL.md', md('description: "Özet: \\"kısa\\""'));
  write('ws/.fynext/skills/bozuk/SKILL.md', 'başlık yok');
  const { skills: list, errors } = load();
  assert.deepEqual(list.map((skill) => [skill.name, skill.description, skill.source]), [
    ['ozet', 'Özet: "kısa"', 'personal'], ['rapor', 'Rapor yazar. İstenince kullan.', 'project']
  ]);
  assert.match(errors[0], /bozuk.*description/);
});

test('the model sees descriptions only and loads the instructions with a tool', async (t) => {
  const { root, write, load } = setup(t);
  const names = (mode) => tools.definitionsForMode(mode).map((entry) => entry.function.name);
  assert.ok(!names('build').includes('skill'));
  write('ws/.fynext/skills/rapor/SKILL.md', md('description: Rapor yazar', `${'uzun '.repeat(6000)}\nGIZLI ADIM $ARGUMENTS \${CLAUDE_SKILL_DIR}`));
  write('ws/.fynext/skills/rapor/ref/stil.md', 'kısa yaz');
  write('ws/.fynext/skills/elle/SKILL.md', md('description: Yayınlar\ndisable-model-invocation: true'));
  load();
  assert.ok(names('plan').includes('skill'));
  const description = tools.definitionsForMode('build').find((entry) => entry.function.name === 'skill').function.description;
  assert.match(description, /rapor: Rapor yazar/);
  assert.doesNotMatch(description, /GIZLI|elle/);
  const text = await tools.run({ maxOutputChars: 12000 }, 'skill', { name: 'rapor', input: 'Ocak' }, 'plan');
  assert.ok(text.includes(`GIZLI ADIM Ocak ${path.join(root, 'ws', '.fynext', 'skills', 'rapor')}`));
  assert.match(text, /ref\/stil\.md/);
  assert.equal(await tools.run({}, 'skill', { name: 'rapor', file: 'ref/stil.md' }, 'build'), 'kısa yaz');
  await assert.rejects(tools.run({}, 'skill', { name: 'elle' }, 'build'), /Unknown skill/);
});

test('a skill cannot be used to read files outside its folder', (t) => {
  const { root, write, load } = setup(t);
  write('gizli.txt', 'sır');
  write('ws/.fynext/skills/a/SKILL.md', md('description: x'));
  const [skill] = load().skills;
  assert.throws(() => skills.readSkillFile(skill, '../../../../gizli.txt'), /inside the skill folder/);
  try {
    fs.symlinkSync(path.join(root, 'gizli.txt'), path.join(skill.directory, 'link.txt'));
  } catch (_) {
    return; // Windows may not allow links.
  }
  assert.throws(() => skills.readSkillFile(skill, 'link.txt'), /inside the skill folder/);
});

test('local models get the skill tool only when the request names a skill', (t) => {
  const { write, load } = setup(t);
  write('ws/.fynext/skills/surum-notu/SKILL.md', md('description: Sürüm notu yazar'));
  load();
  const offered = (text) => tools.definitionsForRequest('build', text).some((entry) => entry.function.name === 'skill');
  assert.equal(offered('naber'), false);
  assert.equal(offered('surum notu yaz'), true);
});

test('many skills stay within the listing limit, and new ones start from a template', (t) => {
  const { root } = setup(t);
  const many = Array.from({ length: 150 }, (_, i) => ({ name: `s${i}`, description: 'd'.repeat(1000) }));
  assert.ok(skills.skillDefinition(many).function.description.length < 17000);
  const file = skills.createSkill(path.join(root, 'ws', '.fynext', 'skills'), 'yeni');
  assert.throws(() => skills.createSkill(path.join(root, 'ws', '.fynext', 'skills'), 'yeni'), /EEXIST/);
  assert.match(fs.readFileSync(file, 'utf8'), /^---\nname: yeni/);
  assert.throws(() => skills.createSkill(root, '../kotu'), /lowercase/);
});
