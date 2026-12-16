'use strict';

const assert = require('node:assert/strict');
const { startScreen, runTests } = require('./tv-harness');

const dates = ['16.12.2026', '17.12.2026'];
const days = dates.map((s, i) => new Date(Date.UTC(2026, 11, 16 + i, 12)));
const base = [['Класс', 'Урок', 'СР', 'ЧТ'], ...Array.from({ length: 8 }, (_, i) =>
  ['9Б', i + 1, 'Математика (306)', i === 1 ? 'Труд (Мастерские)' : 'Математика (306)'])];
const changes = (...entries) => [['Дата', 'Класс', 'Урок', 'Изменения', 'Примечание'],
  ...entries.map(([n, text, note, i = 1, cls = '9Б']) => [dates[i], cls, n, text, note || ''])];
const sample = changes([2, 'ИИ-ИБ (308)'], [7, 'Отмена'], [8, 'Отмена'], [1, 'Отмена', '', 0, '7А']);

async function setup() {
  const h = await startScreen(null, {
    epoch: '2026-12-16T05:24:00Z', sheets: { 'Звонки': [], 'Звонки_даты': [] }, before: ['schedule-changes.js']
  });
  await h.core.bellsReady;
  const view = h.context.ScheduleChanges;
  const brief = (rows, published = true) => view.brief(h.core.actualDay(base, rows, days[1], '9Б'), days[1], published);
  return { view, brief, core: h.core };
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('starts with the affected day for this class, respects user choice and school holidays', async () => {
  const { view } = await setup();
  const pick = (cls, chosen = '', rows = sample, finished = false) => view.chooseDay(days, chosen, rows, cls, finished);
  assert.equal(pick('9Б'), days[1]);
  assert.equal(pick('7А'), days[0]);
  assert.equal(pick('9Б', dates[0]), days[0]);
  assert.equal(pick('9Б', '01.09.2026'), days[1]);
  assert.equal(pick('9Б', '', changes()), days[0]);
  assert.equal(pick('', '', sample, true), days[1]);
  assert.match(view.dayLabel(days[1], days[0]), /^Завтра, 17 дек/);
  assert.match(view.dayLabel(new Date('2026-12-21T12:00Z'), days[0]), /^Пн, 21 дек/i);
});

test('9Б: one replacement, two adjacent cancellations and 105 minutes saved', async () => {
  const { brief } = await setup();
  const html = brief(sample);
  for (const text of ['До 13:10', '6 уроков с 08:00', '1 ч 45 мин', 'раньше обычного', '14:55', 'ИИ-ИБ', 'Вместо труда (технологии)', '308', '7–8', 'Два последних урока']) {
    assert.ok(html.includes(text), text);
  }
  assert.equal((html.match(/class="changes-item /g) || []).length, 2);
});

test('nonadjacent cancellations stay separate, notes are escaped and all cancelled is explicit', async () => {
  const { brief } = await setup();
  const html = brief(changes([1, 'Отмена'], [4, 'Отмена', '<script>'], [5, 'Отмена', 'См. объявление']));
  assert.match(html, /Приходить к <b>08:50/);
  assert.match(html, /4–5/);
  assert.doesNotMatch(html, /1–5|<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /См. объявление/);
  const none = brief(changes(...Array.from({ length: 8 }, (_, i) => [i + 1, 'Отмена'])));
  assert.match(none, /Все уроки отменены/);
  assert.doesNotMatch(none, /До \d|0 уроков/);
});

test('added lessons can extend the day, room changes show old and new location', async () => {
  const { brief } = await setup();
  const html = brief(changes([1, 'Математика (401)'], [9, 'История (актовый зал)']));
  for (const text of ['Другой кабинет', '306', '401', 'До 15:50', '55 мин', 'позже обычного', 'актовый зал']) assert.ok(html.includes(text), text);
});

test('the chosen date determines the bells, including a shortened day', async () => {
  const { core, brief } = await setup();
  const times = Array.from({ length: 12 }, (_, i) => {
    const hour = String(i + 9).padStart(2, '0');
    return [i + 1, hour + ':00–' + hour + ':30'];
  });
  core.setBells([['Урок', 'Короткие'], ...times], [['Дата', 'Вариант'], [dates[1], 'Короткие']]);
  const html = brief(sample);
  for (const text of ['Сокращённые уроки', 'До 14:30', '6 уроков с 09:00', '10:00–10:30', '2 ч']) assert.ok(html.includes(text), text);
});

test('publication stamp is the latest one for the selected date, even if published yesterday', async () => {
  const { view, brief } = await setup();
  const rows = [['Дата', 'Опубликовано'], [dates[1], '15.12.2026 20:10:00'], [dates[0], '16.12.2026 08:17:23'], [dates[1], '16.12.2026 08:23:10']];
  assert.equal(view.publication(rows, days[1]), 'Опубликовано 16 декабря в 08:23');
  assert.equal(view.publication(rows, days[0]), 'Опубликовано 16 декабря в 08:17');
  assert.equal(view.publication([], days[1]), '');
  assert.match(brief(changes()), /Без изменений/);
  assert.doesNotMatch(brief(changes(), false), /Без изменений/);
});

runTests('schedule changes checks', tests);
