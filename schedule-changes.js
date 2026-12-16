(() => {
  'use strict';

  const site = window.SchoolSite;
  const core = window.ScheduleCore;
  const esc = site.escapeHtml;
  const shortDay = new Intl.DateTimeFormat('ru-RU', { weekday: 'short', timeZone: 'UTC' });

  function dayLabel(date, today) {
    const label = core.sameDay(date, today) ? 'Сегодня'
      : core.sameDay(date, site.addUtcDays(today, 1)) ? 'Завтра'
        : site.capitalize(shortDay.format(date));
    return `${label}, ${site.formatSchoolDate(date, { year: false, shortMonth: true })}`;
  }

  // An explicit choice takes priority, including a day without changes.
  function chooseDay(days, preferred, changes, cls, finished) {
    const chosen = days.find((date) => site.dateKey(date) === preferred);
    if (chosen) return chosen;
    const [first, second] = days;
    const has = (date) => core.changeRowsFor(changes, date, cls).length > 0;
    return has(second) && (finished || !has(first)) ? second : first;
  }

  function publication(rows, date) {
    const key = site.dateKey(date);
    const row = rows.slice(1).reverse().find((r) => core.normalizeDateValue(r[0]) === key);
    if (!row) return '';
    // Column 1 is the school day, column 2 is the actual publication time in Moscow.
    const stamp = String(row[1] || '').trim();
    const parts = stamp.match(/^(?:(\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2})[ T])?(\d{1,2}:\d{2})(?::\d{2})?$/);
    if (!parts) return '';
    const when = site.parseDateValue(parts[1]).timestamp;
    const day = when ? site.formatSchoolDate(new Date(when), { year: false }) + ' ' : '';
    return `Опубликовано ${day}в ${parts[2]}`;
  }

  function summary(rows, date, published) {
    const { now, usual, startChanged, endChanged, none } = core.dayBounds(rows, date);
    const count = rows.filter((x) => x.type !== 'cancelled').length;
    const total = core.plural(count, 'урок', 'урока', 'уроков');
    const end = now ? `До ${now.end}` : none ? 'Все уроки отменены' : 'Уроков нет';
    const lines = [];
    if (startChanged) {
      lines.push(`<div class="changes-delta">Приходить к <b>${now.start}</b> вместо ${usual.start}</div>`);
    }
    if (endChanged) {
      const diff = core.toMin(now.end) - core.toMin(usual.end);
      const delta = core.duration(Math.abs(diff)).trim();
      lines.push(`<div class="changes-delta">На <b>${delta}</b> ${diff < 0 ? 'раньше' : 'позже'} обычного</div>`,
        `<div class="changes-usual">Обычно занятия до ${usual.end}</div>`);
    }
    if (core.bellVariant(date) !== core.BELL_BASE) lines.push('<div class="changes-usual">Сокращённые уроки</div>');
    if (now && rows.every((x) => x.type === 'normal')) {
      lines.push(`<div class="changes-delta">${published ? 'Без изменений' : 'По основному расписанию'}</div>`);
    }
    return `<div class="changes-summary">
      <div class="changes-times"><strong>${end}</strong>${now ? `<span>${count} ${total} с ${now.start}</span>` : ''}</div>
      ${lines.join('')}
    </div>`;
  }

  function groupChanges(rows) {
    const groups = [];
    for (const x of rows) {
      if (x.type === 'normal') continue;
      const prev = groups[groups.length - 1];
      if (x.type === 'cancelled' && prev?.[0].type === 'cancelled' && prev[prev.length - 1].lesson + 1 === x.lesson) {
        prev.push(x);
      } else {
        groups.push([x]);
      }
    }
    return groups;
  }

  function cancellation(group, rows) {
    const n = group.length;
    const first = group[0].lesson, last = group[n - 1].lesson;
    const position = last === rows[rows.length - 1].lesson ? 'последних ' : first === rows[0].lesson ? 'первых ' : '';
    const numbers = ['', '', 'Два', 'Три', 'Четыре'];
    const title = n === rows.length ? 'Все уроки' : `${numbers[n] || n} ${position}${core.plural(n, 'урок', 'урока', 'уроков')}`;
    const list = group.map((x) => `<span>${x.lesson}-й · ${esc(x.base?.subject || 'Урок')}${x.note ? ' · ' + esc(x.note) : ''}</span>`).join('');
    return `<div class="changes-item cancelled">
      <span class="changes-number">${first}–${last}</span>
      <div class="changes-info"><span class="changes-kind">Отменены</span><strong>${title}</strong>${list}</div>
    </div>`;
  }

  // Only inflect known subject names. Keep school-specific acronyms and combined groups intact.
  const genitives = new Map([
    ['Труд (технология)', 'труда (технологии)'], ['Математика', 'математики'],
    ['Алгебра', 'алгебры'], ['Геометрия', 'геометрии'], ['Русский язык', 'русского языка'],
    ['Литература', 'литературы'], ['Английский язык', 'английского языка'],
    ['Немецкий язык', 'немецкого языка'], ['Физика', 'физики'], ['Химия', 'химии'],
    ['Биология', 'биологии'], ['География', 'географии'], ['История', 'истории'],
    ['Информатика', 'информатики'], ['Обществознание', 'обществознания'],
    ['Музыка', 'музыки'], ['Физическая культура', 'физической культуры']
  ]);

  function item(x, date) {
    const info = core.cellInfo(x);
    const room = x.type === 'cancelled' ? '' : info.room;
    const longRoom = room.length > 4 || room.includes('/');
    const old = x.type === 'changed' && x.base
      ? 'Вместо ' + (genitives.get(x.base.subject) || `«${x.base.subject}»`)
      : site.capitalize(info.old);
    return `<div class="changes-item ${x.type}${longRoom ? ' has-long-room' : ''}">
      <span class="changes-number">${x.lesson}</span>
      <div class="changes-info">
        <span class="changes-kind">${esc(info.badge)}</span>
        <strong>${esc(info.subject || 'Урок')}</strong>
        ${old ? `<span>${esc(old)}</span>` : ''}
        <span>${esc(core.bellRange(x.lesson, date))}</span>
        ${info.note ? `<span>${esc(info.note)}</span>` : ''}
      </div>
      ${room ? `<span class="changes-room"><small>каб.</small>${core.roomMarkup(room)}</span>` : ''}
    </div>`;
  }

  function brief(rows, date, published) {
    const groups = groupChanges(rows);
    const list = groups.map((group) => group.length > 1 ? cancellation(group, rows) : item(group[0], date)).join('');
    return `<div class="changes-brief">${summary(rows, date, published)}
      ${list ? `<div class="changes-list"><h2>Что изменилось</h2>${list}</div>` : ''}
    </div>`;
  }

  window.ScheduleChanges = Object.freeze({ dayLabel, chooseDay, publication, brief });
})();
