'use strict';
// menu-core.js: the 10-day menu cycle over school days, the start from «Настройки_сайта»,
// replacements from «Меню_замены». The real data/menu-cycle.json is used.
const assert = require('node:assert/strict');
const { startScreen, runTests } = require('./tv-harness');

const CALENDAR = [['Дата начала', 'Дата окончания', 'Название'], ['26.10.2026', '03.11.2026', 'Осенние каникулы'], ['04.11.2026', '', 'День народного единства'], ['31.12.2026', '10.01.2027', 'Зимние каникулы'], ['27.03.2027', '04.04.2027', 'Весенние каникулы'], ['27.05.2027', '31.08.2027', 'Летние каникулы']];
const plain = (v) => JSON.parse(JSON.stringify(v));

async function menu(extra = {}) {
  const screen = await startScreen(null, { sheets: { 'Календарь': CALENDAR, 'Расписание': [['Класс', 'Урок', 'ПН']], ...extra }, epoch: '2026-11-18T05:00:00Z' });
  await screen.menu.loadMenuCycle();
  return screen.menu;
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('December canteen files repeat after ten school days, including the two days before winter break', async () => {
  const m = await menu();
  const dates = ['01','02','03','04','07','08','09','10','11','14','15','16','17','18','21','22','23','24','25','28','29','30'];
  const menus = dates.map((d) => plain(m.menuFor('2026-12-' + d)));
  assert.deepEqual(menus.map((d) => d.cycleDay), [7,8,9,10,1,2,3,4,5,6,7,8,9,10,1,2,3,4,5,6,7,8]);
  assert.deepEqual(menus.slice(0, 10).map((d) => d.meals[0].items[0].name), [
    'Омлет натуральный', 'Творожная запеканка с ягодно-фруктовым соусом', 'Макароны с сыром',
    'Молочная каша «Дружба»', 'Оладьи с ягодно-фруктовым соусом', 'Макароны с сыром',
    'Рисовая каша на молоке', 'Творожная запеканка со сгущёнкой', 'Макароны с сыром', 'Блинчики со сгущёнкой'
  ]);
  assert.deepEqual(menus.slice(0, 10).map((d) => d.meals[1].items.length), [6,5,5,6,5,6,4,6,6,4]);
  menus.slice(10).forEach((d, i) => assert.deepEqual(d.meals, menus[i].meals));
  const today = menus[9];
  assert.deepEqual(today.meals.map((x) => x.name), ['Завтрак', 'Обед']);
  assert.equal(today.meals[0].items[0].emoji, '🥞');
  assert.equal(today.meals[0].items[0].weight, 200);
  assert.equal(today.meals[1].items[2].name, 'Плов со свининой');
});

test('weekends and holidays have no menu; the holidays do not move the cycle', async () => {
  const m = await menu();
  assert.equal(m.menuFor('2026-11-21'), null, 'Saturday');
  assert.equal(m.menuFor('2026-11-22'), null, 'Sunday');
  assert.equal(m.menuFor('2027-01-05'), null, 'winter holidays');
  const last = m.cycleDayFor('2026-12-30'), first = m.cycleDayFor('2027-01-11');
  assert.equal(first, (last % 10) + 1, '30.12 and 11.01 go one after another in the cycle');
  assert.equal(plain(m.nextSchoolDayMenu('2026-12-30')).date, '2027-01-11');
  assert.equal(plain(m.nextSchoolDayMenu('2026-11-20')).cycleDay, 1, 'Friday → Monday 23.11, day 1');
  assert.equal(m.cycleDayFor('2026-11-06'), 10, 'the school day before the start is day 10');
  assert.equal(m.menuFor('2026-11-03'), null, 'autumn holidays');
});

test('«menuCycleStart» in the settings moves the cycle', async () => {
  const m = await menu({ 'Настройки_сайта': [['Ключ', 'Значение'], ['appsScriptUrl', 'https://script.google.com/x'], ['menuCycleStart', '10.11.2026']] });
  assert.equal(m.cycleDayFor('2026-11-10'), 1);
  assert.equal(m.cycleDayFor('2026-11-09'), 10);
  assert.equal(plain(m.menuFor('2026-11-18')).cycleDay, 7);
});

test('replacements of «Меню_замены»: replace, remove, add — only on that date', async () => {
  const m = await menu({ 'Меню_замены': [['Дата', 'Приём пищи', 'Было', 'Стало'],
    ['14.12.2026', 'Обед', 'Плов из мяса свинины', 'Тефтели из птицы'],
    ['14.12.2026', 'завтрак', 'Фрукты по сезону', ''],
    ['14.12.2026', 'Завтрак', '', 'Булочка с маком'],
    ['14.12.2026', 'Обед', 'Пицца', 'Бургер']] });
  const day = plain(m.menuFor('2026-12-14'));
  const lunch = day.meals[1].items, breakfast = day.meals[0].items;
  assert.equal(lunch[2].name, 'Тефтели из птицы');
  assert.equal(lunch[2].icon, 'meat', 'the icon of the replaced dish stays');
  assert.equal(lunch[2].replaced, true);
  assert.deepEqual(breakfast.map((x) => x.name), ['Блинчики со сгущёнкой', 'Чай с лимоном', 'Творог с кальцием и витамином D₃', 'Булочка с маком']);
  assert.equal(lunch.length, 4, 'a replacement of a dish that is not there changes nothing');
  assert.equal(plain(m.menuFor('2026-12-28')).meals[1].items.some((x) => x.replaced), false, 'another day with the same cycle day is untouched');
});

test('a TV with a fresh November cache picks up the new menu on reload', async () => {
  const epoch = '2026-12-14T05:00:00Z';
  const old = { at: Date.parse(epoch), cycle: { cycleLength: 10, cycleStart: '2026-11-09', days: [{ day: 6, meals: [] }] } };
  const h = await startScreen(null, { sheets: { 'Календарь': CALENDAR }, epoch, stored: { 'school20:menuCycle': JSON.stringify(old) } });
  await h.menu.loadMenuCycle();
  assert.equal(h.menu.menuFor('2026-12-14').meals[0]?.items[0]?.name, 'Блинчики со сгущёнкой');
});

test('without the cycle file there is no menu, and nothing breaks', async () => {
  const screen = await startScreen(null, { sheets: { 'Календарь': CALENDAR }, epoch: '2026-11-18T05:00:00Z' });
  screen.menu.setData({ cycle: null });
  assert.equal(screen.menu.menuFor('2026-11-18'), null);
});

runTests('menu cycle checks', tests);
