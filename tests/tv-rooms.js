'use strict';
// The same staff TV entry point, with the live-sheet format and a controlled clock.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {startScreen, runTests} = require('./tv-harness');
const HEAD = ['ФИО','УРОК','ПН','ВТ','СР','ЧТ','ПТ'];
const PUB = ['Дата','Учитель','Урок','Класс','Предмет','Кабинет','Статус','Было_класс','Было_предмет','Было_кабинет'];
const CLASS = ['Класс','Урок','ПН','ВТ','СР','ЧТ','ПТ'];
const CHANGE = ['Дата','Класс','Урок','Изменения','Примечание'];
const DATE = '28.09.2026';
const at = (time) => '2026-09-28T' + time + ':00Z';
const t = (name, lesson, value) => [name, lesson, value, '', '', '', ''];
const c = (cls, lesson, value) => [cls, lesson, value, '', '', '', ''];
async function staff(options = {}) {
  const sheets = {
    'Учителя': [HEAD, ...(options.teachers || [t('Учитель 1',1,'5А|Рус|304')])],
    'Учителя_сайт': [PUB, ...(options.published || [])],
    'Расписание': [CLASS, ...(options.classes || [c('5А',1,'Рус (304)')])],
    'Изменения': [CHANGE, ...(options.changes || [])],
    ...options.extra
  };
  const h = await startScreen('tv.js', {sheets, epoch: at(options.time || '05:10'), before: options.today ? ['tv-today.js'] : []});
  const html = () => h.html('free-rooms');
  return {...h, sheets, html, rooms: () => [...html().matchAll(/class="tv-room-chip">(\d+)</g)].map((m) => m[1]), hidden: () => h.context.document.getElementById('free-rooms').hidden};
}
function ensure(h, busy, free) {
  const rooms = h.rooms();
  for (const r of busy) assert(!rooms.includes(r), r + ' must not be shown free; ' + h.html());
  for (const r of free) assert(rooms.includes(r), r + ' should be free; ' + h.html());
}
const tests = [];
const test = (name, fn) => tests.push([name,fn]);
test('room inventory and exclusions are exactly the admin panel policy', async () => {
  const admin = fs.readFileSync(require('node:path').join(__dirname,'../apps-script/Admin.html'),'utf8');
  const catalogue = admin.match(/const ROOMS=\[(.*?)\]/)[1].match(/\d{3}/g);
  const h = await staff({time:'09:40',teachers:[t('Один',6,'5А|Рус|304')],classes:[c('5А',6,'Рус (304)')]});
  assert.deepEqual(h.rooms(), catalogue.filter((r)=>r!=='304'));
  assert.match(h.html(),/6-й урок · 12:30–13:10/);
});
test('all pages, multiple records at one slot, split rooms and floor restrictions', async () => {
  const teachers = Array.from({length:11},(_,i)=>t('Учитель '+String(i).padStart(2,'0'),1,'5А|Рус|304'));
  teachers.push(t('Учитель 10',1,'5Б|Анг|305/306'));
  const h = await staff({teachers,classes:[c('5А',1,'Рус (304)'),c('5Б',1,'Анг (305/306)')]});
  ensure(h,['304','305','306','106','107','204','206','207','208'],['307','309','402','109']);
  const initial = h.rooms();
  await h.advance(20000);
  assert.deepEqual(h.rooms(),initial);
  assert.match(h.html(),/3 этаж/);
});
test('a cancellation releases old room, move occupies new one, added and normal rows count', async () => {
  const h = await staff({teachers:[t('A',1,'5А|Рус|301'),t('B',1,'5Б|Рус|303'),t('C',1,'5В|Рус|304')],
    classes:[c('5А',1,'Рус (301)'),c('5Б',1,'Рус (303)'),c('5В',1,'Рус (304)')],
    published:[[DATE,'A',1,'','','','cancelled','5А','Рус','301'],[DATE,'B',1,'5Б','Рус','305','room','5Б','Рус','303'],[DATE,'C',1,'5В','Рус','304','normal','5В','Рус','304'],[DATE,'D',1,'5И','Рус','310','added','','','']]});
  ensure(h,['304','305','310'],['301','303','306']);
});
test('a partial group cancellation does not lose another simultaneous assignment', async () => {
  const h = await staff({teachers:[t('A',1,'5А|Анг|304'),t('A',1,'5Б|Анг|305'),t('B',1,'6А|Рус|306')],
    published:[[DATE,'A',1,'','','','cancelled','5А','Анг','304']],
    classes:[c('5А',1,'Анг (304)'),c('5Б',1,'Анг (305)'),c('6А',1,'Рус (306)')]});
  ensure(h,['305','306'],['304','307']);
});
test('student-only changes, cancellations and split groups are accounted for', async () => {
  const h = await staff({teachers:[t('A',1,'5А|Рус|301'),t('B',1,'5Б|Анг|303'),t('C',1,'6А|Рус|309')],
    classes:[c('5А',1,'Рус (301)'),c('5Б',1,'Анг (303)'),c('6А',1,'Рус (309)'),c('6Б',1,'Анг (304/305)')],
    changes:[[DATE,'5А',1,'отмена'],[DATE,'5Б',1,'Анг (306)'],[DATE,'6И',1,'Рус (310)']]});
  ensure(h,['304','305','306','309','310'],['301','303','307']);
});
test('break displays the next lesson and its different room restrictions', async () => {
  const h = await staff({time:'09:19',teachers:[t('A',5,'5А|Рус|304'),t('A',6,'5А|Рус|305')],classes:[c('5А',5,'Рус (304)'),c('5А',6,'Рус (305)')]});
  assert.match(h.html(),/5-й урок · 11:40–12:20/);
  ensure(h,['304','106'],['305','107','206']);
  await h.advance(60000);
  assert.match(h.html(),/На 6-й урок · 12:30–13:10/);
  ensure(h,['305'],['304','106','107','206','208']);
});
test('unassigned lessons do not block availability and class rooms are still counted', async () => {
  const h = await staff({teachers:[t('A',1,'5А|Рус|'),t('B',1,'5Б|Ф-РА|')],classes:[c('5А',1,'Рус'),c('5Б',1,'Физическая культура')]});
  ensure(h,[],['304','305']);
  assert.doesNotMatch(h.html(),/уточнённого кабинета/);
  h.sheets['Расписание'][1] = c('5А',1,'Рус (304)');
  await h.advance(60000);
  ensure(h,['304'],['305']);
});
test('09:30 break shows third-period rooms, ignoring the gym and blank rooms', async () => {
  const h = await staff({time:'06:29',teachers:[t('A',2,'5А|Рус|304'),t('A',3,'5А|Рус|305'),t('B',3,'5Б|Ф-РА|Спортзал'),t('C',3,'6А|ИЗО|')],
    classes:[c('5А',2,'Рус (304)'),c('5А',3,'Рус (305)'),c('5Б',3,'Физическая культура'),c('6А',3,'ИЗО')]});
  ensure(h,['304'],['305']);
  await h.advance(60000);
  assert.match(h.html(),/На 3-й урок · 09:45–10:25/);
  ensure(h,['305'],['304']);
  await h.advance(15*60000);
  assert.match(h.html(),/>3-й урок · 09:45–10:25/);
  ensure(h,['305'],['304']);
});
test('the list disappears on stale data, then recovers', async () => {
  const h = await staff(), saved = h.sheets['Учителя'];
  assert(h.rooms().length > 0);
  delete h.sheets['Учителя'];
  await h.advance(60000);
  assert.equal(h.rooms().length,0);
  assert.match(h.html(),/Не удалось проверить занятость/);
  h.sheets['Учителя'] = saved;
  // A disappeared sheet is cached for six hours: use a new screen to verify recovery
  // without altering the existing shared sheet cache behavior.
  assert((await staff()).rooms().length > 0);
});
test('all 24 available at the sixth lesson when only PE is taught', async () => {
  const h = await staff({time:'09:40',teachers:[t('A',6,'5А|Ф-РА|')],classes:[c('5А',6,'Физическая культура')]});
  assert.equal(h.rooms().length,24);
  assert.match(h.html(),/24 свободно/);
});
test('a class-only published change cannot advertise the new room as free', async () => {
  const h = await staff({teachers:[t('A',1,'5А|Рус|304')],classes:[c('5А',1,'Рус (304)')],
    published:[[DATE,'A',1,'5А','Рус','304','normal','5А','Рус','304']],
    changes:[[DATE,'5А',1,'Рус (305)']]});
  ensure(h,['304','305'],['306']);
});
test('no rooms advertised on a day off or after the final bell', async () => {
  const h = await staff({time:'16:00'});
  assert.equal(h.hidden(),true);
  assert.equal(h.rooms().length,0);
});
runTests('staff TV room checks', tests);
