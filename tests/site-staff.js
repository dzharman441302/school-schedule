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
    [date, 'Учитель В', 2, '6А', 'Английский язык', '309', 'added'], [date, 'Учитель Б', 2, '6Б', 'Английский язык', '308', 'normal']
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
    node.validity={valid:true};
    return node;
  };
  doc.body={classList:{toggle(){}}};
  const controls=[['[data-date="today"]',{date:'today'}],['[data-date="tomorrow"]',{date:'tomorrow'}],['[data-view="day"]',{view:'day'}],['[data-view="week"]',{view:'week'}],['[data-week-shift="-7"]',{weekShift:'-7'}],['[data-week-shift="7"]',{weekShift:'7'}],['[data-print]',{}]];
  doc.querySelectorAll=(selector)=>controls.filter(([key])=>key.startsWith(selector.replace(' .',' ').split(' ').at(-1).replace(']',''))).map(([key,dataset])=>Object.assign(doc.querySelector(key),{dataset}));
  let init;
  doc.addEventListener = (type, cb) => { if (type === 'DOMContentLoaded') init = cb; };
  ctx.MutationObserver = class { observe() {} };
  vm.runInContext(fs.readFileSync(require.resolve('../staff.js'), 'utf8'), ctx);
  await init();
  await screen.advance(0);
  assert.match(q('[data-status]').textContent,/загружены|расписание/);
  return { ...screen, q, posts };
}

runTests('historical staff layout checks', [
  ['First visit shows all 12 periods, base teachers and new substitutes, with no identity receipt',async()=>{
    const {q,html,posts}=await page();
    const grid=html('[data-grid]');
    assert.equal((grid.match(/class="sg-head/g)||[]).length,13);
    assert.match(grid,/Учитель А/);assert.match(grid,/Учитель Б/);
    assert.match(grid,/Снят/);assert.match(grid,/204/);
    assert.equal(posts.length,0);
  }],
  ['Groups in one published slot are both visible without adding a column',async()=>{
    const {html}=await page();
    const b=html('[data-grid]').split('Учитель Б</div>')[1];
    assert.match(b,/303/);assert.match(b,/308/);
    assert.match(b,/class="sg-cell[^"]*" data-lesson="2" style="padding:0;gap:0"/);
  }],
  ['Current and unpublished days, search and change filter still work',async()=>{
    const {q,html,text,advance}=await page();
    q('#staff-search').input({target:{value:'Учитель А'}});
    assert.match(html('[data-grid]'),/Учитель А/);
    assert.doesNotMatch(html('[data-grid]'),/Учитель Б/);
    q('[data-only-changed]').change({target:{checked:true}});
    assert.match(html('[data-grid]'),/Снят/);
    q('[data-only-changed]').change({target:{checked:false}});
    q('#staff-date').value='2026-12-18';q('#staff-date').change();await advance(0);
    assert.match(html('[data-grid]'),/205/);assert.match(text('[data-publish-note]'),/основное расписание/);
  }],
  ['Mobile selector shows lessons and gaps without changing the owner or sending receipts',async()=>{
    const {q,html,storage,posts,advance}=await page({teacher:name});
    assert.match(html('[data-teacher-cards]'),/Урок снят/);
    assert.match(html('[data-teacher-cards]'),/Свободно/);
    const count=posts.length;
    q('#teacher-select').change({target:{value:'Учитель Б'}});await advance(0);
    assert.equal(storage.get('school20:myTeacher'),name);assert.equal(posts.length,count);
    assert.match(html('[data-teacher-cards]'),/308/);
  }],
  ['Historical personal week links load respective dates and do not acknowledge others',async()=>{
    const {q,html,storage,posts}=await page({teacher:'Учитель Б',search:'?teacher='+encodeURIComponent(name)+'&mine=1&view=week'});
    assert.equal(q('[data-week]').hidden,false);
    assert.equal(q('#week-teacher').value,name);assert.equal(storage.get('school20:myTeacher'),'Учитель Б');
    assert.match(html('[data-week-table]'),/204/);assert.match(html('[data-week-table]'),/205/);
    assert.match(html('[data-week-list]'),/Пятница/);assert.equal(posts.length,0);
    q('#week-teacher').change({target:{value:'Учитель Б'}});
    assert.match(html('[data-week-table]'),/308/);assert.equal(posts.length,0);
  }],
  ['Only explicit My surname choice writes receipt; foreign day link does not',async()=>{
    const {q,storage,posts,advance}=await page({search:'?teacher='+encodeURIComponent(name)});
    assert.equal(posts.length,0);
    q('#staff-my-teacher').change({target:{value:name}});await advance(0);
    assert.equal(storage.get('school20:myTeacher'),name);assert.equal(posts.length,1);assert.equal(posts[0].teacher,name);assert.equal(posts[0].date,date);
  }],
  ['Weekend date shows no lessons and teacher selection stays available',async()=>{
    const {q,html,text,advance}=await page();
    q('#staff-date').value='2026-12-19';q('#staff-date').change();await advance(0);
    assert.match(html('[data-grid]'),/уроков нет/);assert.match(html('#teacher-select'),/Учитель А/);
  }]
]);
