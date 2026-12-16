'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startScreen, runTests } = require('./tv-harness');
const { issues, start } = require('../data/tv-tips.json');
const cycle = require('../data/menu-cycle.json');
const classes = ['5А', '6А', '7А', '8А', '9А', '10А', '11А'];
const school = {
  'Расписание': [['Класс', 'Урок', 'ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ'], ...classes.map((cls) => [cls, 2, ...Array(5).fill('Математика (102)')])],
  'Изменения': [['Дата', 'Класс', 'Урок', 'Изменения', 'Примечание']],
  'Календарь': [['Дата начала', 'Дата окончания', 'Название'], ['31.12.2026', '10.01.2027', 'Зимние каникулы']]
};
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const open = (options = {}) => startScreen('tv-students.js', {
  epoch: '2026-12-16T08:10:00+03:00', sheets: school, before: ['qr.js', 'tv-today.js', 'tv-tips.js'], ...options
});
const issue = (h) => Number(h.board().match(/data-issue="(\d+)"/)?.[1]);
const focus = (h) => h.board().match(/tv-tip tip-(\w+)/)?.[1];

test('100 complete issues, 300 unique texts, 48 illustrations and matching menu days', async () => {
  assert.equal(issues.length, 100);
  assert.equal(new Set(issues.flat().map((c) => c.body)).size, 300);
  assert.equal(new Set(issues.flat().map((c) => c.title)).size, 300);
  for (const [i, name] of ['food', 'study', 'social'].entries()) {
    assert.equal(new Set(issues.map((row) => row[i].art)).size, 16);
    assert.ok(fs.existsSync(path.join(__dirname, '../assets/illustrations', 'tv-' + name + '.webp')));
  }
  assert.equal(start, cycle.cycleStart);
  issues.forEach((row, i) => {
    assert.equal(row.length, 3);
    assert.ok(cycle.days[i % cycle.cycleLength].meals.some((m) => m.items.some((x) => x.name === row[0].dish)));
    for (const item of row) assert.doesNotMatch(item.title + item.body, /конкурс|олимпиад/i);
  });
});

test('same cards all day and a different lead on each visit, even with a refresh in the middle', async () => {
  const h = await open();
  assert.match(h.html('pager'), /Сегодня.*Твой ход/);
  assert.equal(h.text('grade'), '5');
  await h.advance(15000);
  assert.match(h.board(), /data-slide="today"/);
  await h.advance(20000);
  assert.equal(h.text('grade'), '6');
  assert.equal(h.text('next-text'), 'Дальше «Твой ход» через 15 с');
  await h.advance(15000);
  assert.equal(issue(h), 8);
  assert.equal(focus(h), 'study');
  assert.equal(h.text('next-text'), 'Дальше расписание через 20 с');
  const current = h.board();
  await h.advance(10000);
  assert.equal(h.board(), current);
  await h.advance(10000);
  assert.equal(h.text('grade'), '7');
  await h.advance(50000);
  assert.equal(issue(h), 8);
  assert.equal(focus(h), 'social');
  for (const item of issues[7]) assert.ok(h.board().includes(item.title));
  assert.equal(h.fetches('tv-tips.json'), 1);
});

test('on a break all six boards come first, then both slides', async () => {
  const h = await open({ search: '?time=08:43' });
  for (const grade of ['5', '6', '7', '8', '9', '10–11']) {
    assert.equal(h.text('grade'), grade);
    await h.advance(15000);
  }
  assert.match(h.board(), /data-slide="today"/);
  assert.equal(h.text('next-text'), 'Дальше «Твой ход» через 20 с');
  await h.advance(20000);
  assert.equal(issue(h), 8);
  await h.advance(20000);
  assert.equal(h.text('grade'), '5');
});

test('after lessons both slides remain, locked boards and the Today preview skip the library', async () => {
  const h = await open({ search: '?time=17:00' });
  await h.advance(20000);
  assert.match(h.board(), /data-slide="today"/);
  await h.advance(20000);
  assert.equal(issue(h), 8);
  for (const query of ['?parallel=9', '?slide=today']) {
    const single = await open({ search: query });
    assert.equal(single.fetches('tv-tips.json'), 0);
    assert.doesNotMatch(single.board() + single.html('pager'), /Твой ход|data-slide="tips"/);
  }
});

test('Moscow midnight updates an open screen, weekends and holidays hold the last issue', async () => {
  const h = await open({ search: '?slide=tips', epoch: '2026-12-16T20:59:55Z' });
  assert.equal(issue(h), 8);
  assert.equal(h.fetches('Расписание'), 0);
  await h.advance(6000);
  assert.equal(issue(h), 9);
  const old = focus(h);
  await h.advance(15000);
  assert.notEqual(focus(h), old);
  assert.equal(issue(h), 9);
  const single = async (date) => issue(await open({ search: '?slide=tips&date=' + date }));
  assert.equal(await single('2026-12-20'), 10);
  assert.equal(await single('2026-12-21'), 11);
  assert.equal(await single('2027-01-05'), await single('2026-12-30'));
  assert.equal(await single('2027-01-11'), await single('2026-12-30') + 1);
  let d = new Date(start + 'T12:00:00Z');
  for (let i = 0; i < 99; i++) d = h.site.nextSchoolDay(d);
  assert.equal(await single(d.toISOString().slice(0, 10)), 100);
  assert.equal(await single(h.site.nextSchoolDay(d).toISOString().slice(0, 10)), 1);
});

test('a late or malformed library cannot block the schedule, and reload recovers', async () => {
  let count = 0;
  const h = await open({ fetchMore(url) {
    if (!url.includes('tv-tips.json')) return;
    count++;
    if (count === 1) return new Promise(() => {});
    if (count === 2) return { ok: true, json: async () => ({ start, issues: [[null]] }) };
  } });
  assert.equal(h.text('grade'), '5');
  await h.advance(15000);
  assert.match(h.board(), /data-slide="today"/);
  await h.advance(45000);
  assert.doesNotMatch(h.html('pager'), /Твой ход/);
  await h.advance(60000);
  assert.match(h.html('pager'), /Твой ход/);
  assert.equal(count, 3);
});

runTests('student tip checks', tests);
