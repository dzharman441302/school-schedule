'use strict';
// Default teacher TV: every participating teacher and all twelve lessons in one grid.
const assert=require('node:assert/strict');
const {startScreen,runTests}=require('./tv-harness');
const HEAD=['ФИО','УРОК','ПН','ВТ','СР','ЧТ','ПТ'];
const PUB=['Дата','Учитель','Урок','Класс','Предмет','Кабинет','Статус','Было_класс','Было_предмет','Было_кабинет'];
const CLASS=['Класс','Урок','ПН','ВТ','СР','ЧТ','ПТ'];
const CHANGES=['Дата','Класс','Урок','Изменения','Примечание'];
const DATE='28.09.2026';
const t=(name,n,content)=>[name,n,content,'','','',''];
const cls=(name,n,content)=>[name,n,content,'','','',''];
const teachers=(count)=>Array.from({length:count},(_,i)=>'Учитель '+String(i+1).padStart(2,'0'));
const make=(names)=>names.map((name,i)=>t(name,i%12+1,'5А|Рус|'+(301+i%9)));
const at=(hhmm)=>'2026-09-28T'+hhmm+':00Z';
async function staff(options={}){
 const sheets={
  'Учителя':[HEAD,...(options.base??make(teachers(32)))],
  'Учителя_сайт':[PUB,...(options.published||[])],
  'Расписание':[CLASS,cls('5А',1,'Рус (301)')],
  'Изменения':[CHANGES],
  ...options.extra
 };
 const h=await startScreen('tv.js',{sheets,epoch:options.epoch||at('05:10'),search:options.search||'',before:options.today?['tv-today.js']:[],globals:options.globals||{},width:options.width||1920,height:options.height||1080});
 return {...h,sheets,names:()=>[...h.board().matchAll(/data-teacher="([^"]*)"/g)].map(m=>m[1]),
  headers:()=>[...(h.board().match(/<div class="tg-head">(.*?)<\/div>/)?.[1]||'').matchAll(/data-lesson="(\d+)"/g)].map(m=>Number(m[1])),
  row:(name)=>h.board().split('<div class="tg-row" data-teacher="'+name+'">')[1]?.split('</div>')[0]||'',
  hidden:()=>h.context.document.getElementById('free-rooms').hidden};
}
const tests=[];const test=(name,fn)=>tests.push([name,fn]);
test('32, 37, 43 and 56 teachers fit the model on one page, all twelve periods and no timer',async()=>{
 for(const n of [32,37,43,56]){
  const list=teachers(n),h=await staff({base:make(list.slice().reverse())});
  assert.deepEqual(h.names(),list);
  assert.deepEqual(h.headers(),Array.from({length:12},(_,i)=>i+1));
  assert.equal((h.board().match(/class="tg-c /g)||[]).length,n*12);
  assert.match(h.board(),new RegExp('--rows:'+n+';--row-font:'));
  assert.equal(h.pageTimers(20000),0);
  assert.match(h.text('next-text'),new RegExp('Вся сетка · '+n));
  await h.advance(65000);assert.deepEqual(h.names(),list);assert.equal(h.pageTimers(20000),0);
 }
});
test('past lessons stay in the grid, a fully cancelled day moves to the absence notice',async()=>{
 const h=await staff({epoch:at('06:00'),base:[t('А',1,'5А|Рус|304'),t('Б',12,'6Б|Алг|305'),t('В',3,'7А|Рус|306'),t('Г',6,'')],published:[[DATE,'Б',12,'','','','cancelled','6Б','Алг','305']]});
 assert.deepEqual(h.names(),['А','В']);
 assert.match(h.html('absent-list'),/>Б<\/b>/);
 assert.equal(h.context.document.getElementById('absences').hidden,false);
 assert.match(h.row('А'),/k-normal is-past" data-lesson="1"/);
 h.sheets['Учителя_сайт'].push([DATE,'Б',6,'7Б','Рус','306','added']);
 await h.advance(60000);
 assert.deepEqual(h.names(),['А','Б','В']);
 assert.equal(h.context.document.getElementById('absences').hidden,true);
 assert.match(h.row('Б'),/k-cancelled" data-lesson="12"/);
 assert.match(h.row('Б'),/6Б<\/s><small> · снят/);
});
test('the absence list includes all names once, and stale changes restore the grid',async()=>{
 const names=teachers(5),published=names.map(name=>[DATE,name,2,'','','','cancelled','6Б','Алг','305']);
 const h=await staff({base:names.map(name=>t(name,2,'6Б|Алг|305')),published:[...published,published[0]]});
 assert.match(h.board(),/Все уроки на сегодня сняты/);
 assert.equal(h.text('absent-total'),5);
 for(const name of names)assert.ok(h.html('absent-list').includes(name));
 delete h.sheets['Учителя_сайт'];await h.advance(60000);
 assert.equal(h.html('absent-list'),'');
 assert.deepEqual(h.names(),names);
 assert.match(h.row(names[0]),/k-cancelled/);
});
test('bell transition highlights the next column, without removing past lessons',async()=>{
 const list=teachers(37),h=await staff({base:make(list),epoch:at('05:39')});
 assert.match(h.board(),/tg-h is-now" data-lesson="1"/);
 await h.advance(62000);
 assert.match(h.text('status-label'),/^Перемена · 2-й урок/);
 assert.match(h.board(),/tg-h is-past" data-lesson="1"/);
 assert.match(h.board(),/tg-h is-next" data-lesson="2"/);
 assert.deepEqual(h.names(),list);
 assert.equal(h.headers().length,12);
 assert.equal(h.pageTimers(20000),0);
});
test('published daily changes and all status colors preserved, base old room not shown as active',async()=>{
 const h=await staff({base:[t('А',1,'5А|Рус|301'),t('А',2,'6А|Рус|301'),t('Б',1,'5Б|Рус|303'),t('В',1,'5В|Рус|304')],
 published:[[DATE,'А',1,'','','','cancelled','5А','Рус','301'],[DATE,'Б',1,'5Б','Рус','305','room','5Б','Рус','303'],[DATE,'В',1,'5В','Лит','306','changed','5В','Рус','304'],[DATE,'Г',1,'5И','Рус','310','added','','','']]});
 assert.match(h.row('А'),/k-cancelled is-now[\s\S]*5А<\/s><small> · снят/);
 assert.match(h.row('Б'),/k-room-change is-now[\s\S]*5Б<\/b><small> · →305/);
 assert.match(h.row('В'),/k-changed is-now[\s\S]*5В<\/b><small> · 306/);
 assert.match(h.row('Г'),/k-added is-now[\s\S]*\+5И<\/b><small> · 310/);
});
test('same-slot parallel groups, duplicate teacher formatting and partial group cancellation are lossless',async()=>{
 const h=await staff({base:[t('Иванов И.И.',1,'5А|Анг|304'),t('Иванов И. И.',1,'5Б|Анг|305'),t('Петров П.П.',2,'6А + 6Б|Рус|306/307'),t('Петров П.П.',2,'6И|Рус|308')],published:[[DATE,'Иванов И.И.',1,'','','','cancelled','5А','Анг','304'],[DATE,'Иванов И.И.',1,'5В','Анг','309','added','','','']]});
 assert.equal(h.names().length,2);
 const ivan=h.row(h.names().find(x=>x.startsWith('Иванов')));
 assert.match(ivan,/k-mixed is-now/);
 for(const x of ['5А','5Б','305','5В','309'])assert.ok(ivan.includes(x),x+' missing');
 const petrov=h.row('Петров П.П.');
 for(const x of ['6А+6Б','306/307','6И','308'])assert.ok(petrov.includes(x),x+' missing');
});
test('published normal and deliberately empty slots replace base',async()=>{
 const h=await staff({base:[t('А',1,'5А|Рус|301'),t('Б',2,'5Б|Рус|302')],published:[[DATE,'А',1,'5А','Рус','304','normal','5А','Рус','301'],[DATE,'Б',2,'','','','normal','','','']]});
 assert.deepEqual(h.names(),['А']);
 assert.match(h.row('А'),/5А<\/b><small> · 304/);
 assert.doesNotMatch(h.row('А'),/301<\/small>/);
});
test('long teacher names and all linked rooms remain text, including escaped special characters',async()=>{
 const name='Очень Длинная Фамилия-Имя Отчество';
 const h=await staff({base:[t(name,1,'10А + 11А|Рус|109/Мастерские/304')]});
 assert.deepEqual(h.names(),[name]);
 assert.match(h.row(name),/data-fit="6">Очень Длинная Фамилия-Имя Отчество/);
 assert.match(h.row(name),/10А\+11А<\/b><small> · 109\/Маст\.\/304/);
 assert.match(h.row(name),/title="10А \+ 11А · Русский язык · 109\/Мастерские\/304"/);
});
test('data refresh, slow requests and resize retain all teachers simultaneously',async()=>{
 const list=teachers(32),h=await staff({base:make(list),width:1280,height:720});
 assert.deepEqual(h.names(),list);assert.match(h.stage(),/scale\(0\.666/);
 h.hold();await h.advance(60000);assert.deepEqual(h.names(),list);
 h.sheets['Учителя']=[HEAD,...make(teachers(37))];await h.release();
 assert.deepEqual(h.names(),teachers(37));assert.equal(h.pageTimers(20000),0);
 await h.resize(1920,1080);assert.deepEqual(h.names(),teachers(37));
});
test('before lessons the full grid shows all periods and no free-room promise',async()=>{
 const h=await staff({epoch:at('04:45')});
 assert.equal(h.names().length,32);assert.equal(h.headers().length,12);
 assert.equal(h.hidden(),true);assert.equal(h.pageTimers(20000),0);
});
test('full grid and Today alternate 50/10 seconds during lessons, including minute refresh',async()=>{
 const h=await staff({today:true});
 assert.equal(h.names().length,32);assert.match(h.text('next-text'),/мероприятия через 50 с/i);
 await h.advance(49999);assert.equal(h.names().length,32);
 await h.advance(1);assert.match(h.board(),/data-slide="today"/);assert.match(h.text('next-text'),/расписание через 10 с/i);assert.equal(h.hidden(),false);
 await h.advance(9999);assert.match(h.board(),/data-slide="today"/);
 await h.advance(1);assert.equal(h.names().length,32);assert.ok(h.fetches('Учителя')>=2);
 await h.advance(49000);assert.equal(h.names().length,32);
 await h.advance(1000);assert.match(h.board(),/data-slide="today"/);
 await h.advance(10000);assert.equal(h.names().length,32);
});
test('a late minute refresh during Today does not reset or extend either phase',async()=>{
 const h=await staff({today:true});
 await h.advance(58000);h.hold();
 await h.advance(7000);assert.equal(h.names().length,32);
 await h.release();await h.advance(44999);assert.equal(h.names().length,32);
 await h.advance(1);assert.match(h.board(),/data-slide="today"/);
 await h.advance(10000);assert.equal(h.names().length,32);
});
test('at the end of a lesson return immediately to the full grid on the break',async()=>{
 const h=await staff({today:true,epoch:'2026-09-28T05:39:05Z'});
 await h.advance(50000);assert.match(h.board(),/data-slide="today"/);
 await h.advance(5000);assert.equal(h.names().length,32);assert.match(h.text('status-label'),/^Перемена/);
 await h.advance(60000);assert.equal(h.names().length,32);assert.equal(h.pageTimers(50000),0);
});
test('before lessons has no rotation; start a fresh 50 seconds when the bell rings',async()=>{
 const h=await staff({today:true,epoch:'2026-09-28T04:59:55Z'});
 assert.equal(h.names().length,32);assert.equal(h.pageTimers(50000),0);
 await h.advance(5000);assert.equal(h.names().length,32);
 await h.advance(49999);assert.equal(h.names().length,32);
 await h.advance(1);assert.match(h.board(),/data-slide="today"/);
});
test('explicit Today route remains standalone and legacy paged keeps its duration',async()=>{
 const forced=await staff({today:true,search:'?slide=today'});
 assert.match(forced.board(),/data-slide="today"/);await forced.advance(60000);assert.match(forced.board(),/data-slide="today"/);
 const paged=await staff({today:true,search:'?view=paged'});
 assert.equal(paged.names().length,10);assert.equal(paged.pageTimers(20000),1);
 await paged.advance(20000);assert.equal(paged.names()[0],'Учитель 11');
});
test('unavailable Today never interrupts the grid, and a disappearing slide returns immediately',async()=>{
 let available=false;
 const mock={load:async()=>{},available:()=>available,olympiadPages:()=>[],period:20000,
  render:()=>({head:{kicker:'Сегодня',title:'Мероприятия',tone:'day'},html:'<section data-slide="today"><section class="td-card">Событие</section></section>'}),afterRender(){}};
 const h=await staff({globals:{TvToday:{create:()=>mock}}});
 await h.advance(60000);assert.equal(h.names().length,32);assert.equal(h.pageTimers(50000),0);
 available=true;await h.advance(60000);assert.equal(h.names().length,32);
 await h.advance(50000);assert.match(h.board(),/data-slide="today"/);
 available=false;await h.advance(10000);assert.equal(h.names().length,32);
 assert.equal(h.pageTimers(50000),0);
});
test('a fresh lesson never inherits elapsed time or the Today phase from the previous one',async()=>{
 const h=await staff({today:true,epoch:'2026-09-28T05:39:05Z'});
 await h.advance(55000);assert.equal(h.names().length,32);
 await h.advance(10*60000);assert.match(h.text('status-label'),/^Идёт 2-й урок/);
 assert.equal(h.names().length,32);
 await h.advance(49999);assert.equal(h.names().length,32);
 await h.advance(1);assert.match(h.board(),/data-slide="today"/);
});
test('after lessons and on holidays use existing Today screen, no stale room banner',async()=>{
 const after=await staff({today:true,epoch:at('16:00')});
 assert.match(after.board(),/data-slide="today"/);assert.equal(after.hidden(),true);
 const off=await staff({epoch:'2026-10-03T08:00:00Z'});
 assert.match(off.board(),/Сегодня выходной/);assert.equal(off.hidden(),true);
});
test('a failed refresh retains the last full grid but never offers unverified free rooms',async()=>{
 const h=await staff();const names=h.names();
 delete h.sheets['Учителя'];await h.advance(60000);
 assert.deepEqual(h.names(),names);
 assert.match(h.text('fresh'),/Нет связи/);
 assert.doesNotMatch(h.html('free-rooms'),/tv-room-chip/);
});
test('legacy paginated mode remains available for particularly small TVs',async()=>{
 const h=await staff({search:'?view=paged'});
 assert.equal(h.names().length,10);assert.equal(h.pageTimers(20000),1);
 await h.advance(20000);assert.equal(h.names()[0],'Учитель 11');
});
runTests('full-day teacher TV checks',tests);
