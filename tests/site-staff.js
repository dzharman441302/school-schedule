'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { startScreen, runTests } = require('./tv-harness');

const name = 'Учитель А';
const date = '2026-12-17';
const sheets = {
  Учителя: [['Учитель', 'Урок', 'ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ'], [name, '2', '', '', '', '6А', '6Б'], ['Учитель Б', '1', '', '', '', '7А', '']],
  Расписание: [['Класс', 'Урок', 'ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ'], ['6Б', '2', '', '', '', '', 'История (205)']],
  Учителя_сайт: [
    ['Дата', 'Учитель', 'Урок', 'Класс', 'Предмет', 'Кабинет', 'Статус', 'Было_класс', 'Было_предмет', 'Было_кабинет', 'Примечание'],
    [date, name, 1, '', '', '', 'cancelled', '7Б', 'История', '302'],
    [date, name, 2, '6А', 'История', '204', 'room', '6А', 'История', '301', '<важно>'],
    [date, name, 4, '8А', 'История', '306', 'normal'],
    [date, 'Учитель Б', 2, '', '', '', 'cancelled', '6А', 'Английский язык', '303'],
    [date, 'Учитель В', 2, '6А', 'Английский язык', '309', 'added']
  ]
};

async function page({ search = '', teacher = '', epoch = '2026-12-17T05:10:00Z' } = {}) {
  const posts = [];
  const screen = await startScreen(null, {
    sheets: {...sheets, 'Настройки_сайта': [['Ключ','Значение'],['appsScriptUrl','https://script.google.com/example']]},
    epoch, search, stored: {'school20:myTeacher': teacher, 'school20:staffDevice':'test'},
    fetchMore: (url, opts) => {
      if (opts.method === 'POST') { posts.push(Object.fromEntries(opts.body)); return { ok:true }; }
    }
  });
  const ctx = screen.context, doc = ctx.document, q = doc.querySelector;
  ctx.location.href = 'https://school.example/staff.html' + search;
  ctx.history = { replaceState() {} };
  doc.querySelector = (key) => {
    const node = q(key);
    node.addEventListener = (event, fn) => { node[event] = fn; };
    node.querySelector = () => null;
    node.focus = node.scrollIntoView = () => {};
    return node;
  };
  let init;
  doc.addEventListener = (type, cb) => { if (type === 'DOMContentLoaded') init = cb; };
  ctx.MutationObserver = class { observe() {} };
  vm.runInContext(fs.readFileSync(require.resolve('../staff.js'), 'utf8'), ctx);
  await init();
  await screen.advance(0);
  assert.equal(q('[data-status]').textContent, '');
  const click = dataset => q('[data-content]').click({ target: { closest: () => ({dataset}) } });
  return { ...screen, q, click, posts };
}

runTests('staff checks', [
  ['First visit opens all teachers, including a published substitute, with no identity or receipt', async () => {
    const {q, html, posts} = await page();
    assert.equal(q('[data-content]').hidden,false);
    assert.equal(q('[data-grid-panel]').hidden,false);
    assert.match(html('[data-grid]'),/Учитель А/);
    assert.match(html('[data-grid]'),/Учитель В/);
    assert.match(html('[data-grid]'),/Передан/);
    assert.match(html('[data-grid]'),/301 → 204/);
    assert.equal(posts.length,0);
  }],
  ['A row shows cancelled lessons, gaps and next class. Its week uses each date’s own snapshot or base',async () => {
    const {q,click,html,text,advance,posts} = await page();
    click({person:name});
    const rows = html('[data-grid]');
    assert.match(rows,/2 урока · 1 окно · до 11:25/);
    assert.match(rows,/Отменён/);
    assert.match(rows,/Окно/);
    assert.match(rows,/Через 40 мин/);
    assert.doesNotMatch(rows,/cancelled focus|<важно>/);
    assert.match(rows,/&lt;важно&gt;/);
    await advance(41*60000);
    assert.match(html('[data-grid]'),/Сейчас · ещё/);
    click({openWeek:name});
    assert.equal(q('#week-teacher').value,name);
    assert.equal(text('[data-week-summary]'),'3 урока за неделю · 1 окно');
    assert.match(html('[data-week-table]'),/6Б/);
    assert.match(html('[data-week-table]'),/каб. 205/);
    assert.match(html('[data-week-table]'),/301 → 204/);
    assert.match(html('[data-week-list]'),/data-weekday="2026-12-17" class="today" open/);
    assert.equal(posts.length,0);
  }],
  ['All teachers week shows time ranges and keeps cancelled days out of the totals', async () => {
    const {q,html,posts} = await page({search:'?view=week'});
    assert.equal(q('[data-week]').hidden,false);
    assert.equal(q('[data-grid-panel]').hidden,true);
    assert.equal(q('#week-teacher').value,'');
    assert.match(html('[data-week-table]'),/08:50–11:25/);
    assert.match(html('[data-week-table]'),/Учитель В/);
    assert.match(html('[data-week-table]'),/0 уроков/);
    q('#week-teacher').change({target:{value:'Учитель Б'}});
    assert.equal(q('[data-week-summary]').textContent,'0 уроков за неделю');
    assert.match(html('[data-week-table]'),/Передан/);
    assert.doesNotMatch(html('[data-week-list]'),/cancelled focus/);
    assert.equal(posts.length,0);
  }],
  ['Old personal week links override a pin without changing the owner of the device', async () => {
    const {q, storage, posts} = await page({teacher:'Учитель Б',search:'?teacher='+encodeURIComponent(name)+'&mine=1&view=week'});
    assert.equal(q('#week-teacher').value,name);
    assert.equal(storage.get('school20:myTeacher'),'Учитель Б');
    assert.equal(posts.length,0);
  }],
  ['Only an explicit pin saves the identity. Searching, viewing another person and unpinning do not mark them',async () => {
    const {q,click,storage,advance,posts} = await page();
    q('#staff-search').input({target:{value:'Учитель А'}});
    click({person:name});
    assert.equal(posts.length,0);
    click({star:name});
    await advance(0);
    assert.equal(storage.get('school20:myTeacher'),name);
    assert.equal(posts.length,1);
    assert.equal(posts[0].teacher,name);
    assert.equal(posts[0].date,date);
    click({openWeek:'Учитель Б'});
    q('#week-teacher').change({target:{value:name}});
    click({star:name});
    await advance(0);
    assert.equal(storage.has('school20:myTeacher'),false);
    assert.equal(posts.length,1);
  }],
  ['Both shifts, the daily digest and an unpublished date use the right data',async () => {
    const {q,click,html,text} = await page();
    q('[data-only-changed]').change({target:{checked:true}});
    click({shift:'1'});
    assert.match(html('[data-grid]'),/в выбранной смене изменений нет/);
    q('[data-summary]').click();
    assert.match(html('[data-grid]'),/Учитель Б<.button> → <button[^>]+>Учитель В/);
    assert.equal((html('[data-grid]').match(/<article/g)||[]).length,3);
    q('#staff-date').change({target:{value:'2026-12-18',validity:{valid:true}}});
    assert.match(html('[data-grid]'),/6Б/);
    assert.match(text('[data-date-note]'),/Основное расписание/);
    assert.doesNotMatch(html('[data-grid]'),/301 → 204/);
  }],
  ['The grid starts in the current shift, but a manual selection survives the clock tick',async () => {
    const {html,click,advance} = await page({epoch:'2026-12-17T13:12:00Z'});
    assert.match(html('[data-grid]'),/data-slice="1"/);
    click({shift:'0'});await advance(60000);
    assert.match(html('[data-grid]'),/data-slice="0"/);
  }]
]);
