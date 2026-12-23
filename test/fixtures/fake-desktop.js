'use strict';

// Stands in for the Windows helper: same line protocol, same refusals.
if (process.argv[2] === 'serve') {
  const send = (value) => process.stdout.write(JSON.stringify(value) + '\n');
  let front = 'notepad';
  send({ ready: true });
  require('readline').createInterface({ input: process.stdin }).on('line', (line) => {
    const r = JSON.parse(line);
    const refuse = (code) => send({ id: r.id, refusal: { code, message: code, app: front, title: 'Pencere' } });
    if (r.op === 'apps') return send({ id: r.id, result: [{ name: 'Not Defteri', id: 'Microsoft.WindowsNotepad_8wekyb3d8bbwe!App' }, { name: 'Windows PowerShell', id: 'ps' }, { name: 'Hesap Makinesi', id: 'calc' }] });
    if (r.op === 'open') return send({ id: r.id, result: { app: 'notepad', title: `açıldı ${r.app}` } });
    if (r.op === 'screenshot') return send({ id: r.id, result: { data: 'aGk=', width: 1280, height: 720, app: front, title: 'Pencere' } });
    if (['click', 'type', 'key', 'double_click'].includes(r.op)) {
      if (r.text === 'explorer' || r.x === 5) front = 'explorer';
      if (r.x === 6) front = 'cmd';
      if (r.x === 7) return refuse('stopped');
      if (front === 'cmd') return refuse('blocked');
      if (front === 'explorer' && r.op !== 'click') return r.confirm === 'explorer' ? send({ id: r.id, result: { app: front, title: 'P' } }) : refuse('confirm');
      if (!r.allowed.includes(front)) return refuse('ask');
      return send({ id: r.id, result: { app: front, title: 'P' } });
    }
    return send({ id: r.id, result: true });
  });
}
