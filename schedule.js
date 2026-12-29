(() => {
  'use strict';

  const config = window.SCHOOL_CONFIG || {};
  const site = window.SchoolSite;
  const core = window.ScheduleCore;
  if (!site || !core) return;

  const esc = site.escapeHtml;
  const { classCollator, bellStart, bellEnd, bellRange } = core;
  const SHEET_SCHEDULE = config.googleSheets?.sheets?.schedule || 'Расписание';
  const SHEET_CHANGES = config.googleSheets?.sheets?.changes || 'Изменения';

  let selectedClass = '';
  let availableClasses = [...(Array.isArray(config.classes) ? config.classes : [])];
  let scheduleRows = null, changesRows = null, scheduleError = false, changesError = false;
  let selectedDay = null;

  const $ = (s) => document.querySelector(s);
  const fmtDate = core.fmtDay;
  const sameDay = core.sameDay;
  const cellInfo = core.cellInfo;
  const badgeClass = core.BADGE_CLASS;
  const changeCountLabel = (n) => `${n} ${core.plural(n, 'изменение', 'изменения', 'изменений')}`;
  const lessonsLabel = (n) => `${n} ${core.plural(n, 'урок', 'урока', 'уроков')}`;

  /* The weekly view and the changes view share a class and the same sheet data. */
  const changes = window.ScheduleChanges;
  const SHEET_STATUS = config.googleSheets?.sheets?.publicationStatus || 'Статус_публикации';
  let publicationRows = [];
  let chosenDate = core.normalizeDateValue(new URLSearchParams(location.search).get('date'));
  const isChanges = () => location.hash === '#changes';

  function chooseDate(key) {
    chosenDate = key;
    const url = new URL(location.href);
    if (key) url.searchParams.set('date', key);
    else url.searchParams.delete('date');
    try { history.replaceState(null, '', url.href); } catch (_) {}
  }

  function updateNavigation() {
    const view = isChanges() ? 'Изменения' : 'Расписание';
    document.title = `${selectedClass ? selectedClass + ' — ' : ''}${view} — МОУ СОШ № 20`;
    document.querySelectorAll('[data-topnav], [data-nav-key="changes"], [data-nav-key="schedule"]').forEach((a) => {
      const toChanges = (a.dataset.topnav || a.dataset.navKey) === 'changes';
      a.href = toChanges ? '#changes' : '#schedule';
      if (toChanges === isChanges()) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  function activateView() {
    const show = isChanges();
    $('#main').classList.toggle('is-changes', show);
    $('#schedule-panel').hidden = show;
    $('#changes-panel').hidden = !show;
    updateNavigation();
    if (location.hash === '#bells') {
      const bells = $('#bells');
      bells.open = true;
      bells.scrollIntoView({ block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' });
      if (show) $('#changes-heading').focus({ preventScroll: true });
    }
  }

  function initViewTabs() {
    $('.skip-link').addEventListener('click', (e) => {
      e.preventDefault();
      const heading = isChanges() ? $('#changes-heading') : $('[data-page-title]');
      heading.tabIndex = -1;
      heading.focus();
    });
    window.addEventListener('hashchange', activateView);
    activateView();
  }

  /* Class picker --------------------------------------------------- */

  function gradeOf(cls) { const m = String(cls).match(/^\d+/); return m ? m[0] : '—'; }

  function renderClassPicker() {
    const box = $('[data-class-buttons]');
    if (!box) return;
    const groups = new Map();
    availableClasses.forEach((c) => { const g = gradeOf(c); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(c); });
    box.innerHTML = [...groups].map(([g, list]) => `<div class="class-group" role="group" aria-label="${esc(g)}-е классы"><span class="class-group__label">${esc(g)}</span>${list.map((c) => `<button class="chip" type="button" data-class-name="${esc(c)}" aria-pressed="${String(c === selectedClass)}">${esc(c)}</button>`).join('')}</div>`).join('');
  }

  function setCollapsed(collapsed) {
    const picker = $('[data-picker]'), toggle = $('[data-picker-toggle]');
    if (!picker) return;
    picker.dataset.collapsed = String(Boolean(collapsed && selectedClass));
    if (toggle) { toggle.setAttribute('aria-expanded', String(picker.dataset.collapsed !== 'true')); toggle.textContent = picker.dataset.collapsed === 'true' ? 'Сменить класс' : 'Свернуть'; toggle.hidden = !selectedClass; }
  }

  function setClass(className, { rerender = true, remember = false } = {}) {
    const n = site.normalizeClass(className);
    const next = availableClasses.includes(n) ? n : '';
    if (next !== selectedClass) {
      selectedDay = null;
      $('.changes-full').open = false;
    }
    selectedClass = next;
    document.querySelectorAll('[data-class-name]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.className === selectedClass)));
    $('[data-selected-class-label]').innerHTML = selectedClass ? `Выбран <b>${esc(selectedClass)}</b>` : 'Класс не выбран';
    $('[data-changes-class]').value = selectedClass;
    $('[data-changes-class-label]').textContent = selectedClass || 'Все классы';
    $('[data-page-title]').textContent = selectedClass ? `Расписание ${selectedClass}` : 'Расписание';
    $('[data-clear-class]').hidden = !selectedClass;
    $('[data-share]').hidden = !selectedClass;
    // Following somebody else's link must not replace the class pinned on the home page.
    if (remember) {
      if (selectedClass) site.storageSet('school:selectedClass', selectedClass);
      else site.storageRemove('school:selectedClass');
    } else if (selectedClass && !site.storageGet('school:selectedClass')) {
      site.storageSet('school:selectedClass', selectedClass);
    }
    const p = new URLSearchParams(location.search);
    if (selectedClass) p.set('class', selectedClass);
    else if (site.storageGet('school:selectedClass')) p.set('class', 'all');
    else p.delete('class');
    p.delete('v');
    try { history.replaceState(null, '', `${location.pathname}${p.toString() ? `?${p}` : ''}${location.hash}`); } catch (_) {}
    updateNavigation();
    if (rerender && scheduleRows) renderAll();
  }

  function setClassOptions() {
    renderClassPicker();
    $('[data-changes-class]').innerHTML = '<option value="">Все классы</option>' +
      availableClasses.map((cls) => `<option value="${esc(cls)}">${esc(cls)}</option>`).join('');
  }

  function initClassPicker() {
    availableClasses = [...new Set(availableClasses.map(site.normalizeClass).filter(Boolean))].sort(classCollator.compare);
    const query = new URLSearchParams(location.search).get('class');
    const q = site.normalizeClass(query), saved = site.normalizeClass(site.storageGet('school:selectedClass'));
    setClassOptions();
    setClass(query === 'all' ? '' : [q, saved].find((x) => availableClasses.includes(x)), { rerender: false });
    setCollapsed(true);
    $('[data-changes-class]').addEventListener('change', (e) => {
      setClass(e.target.value);
      setCollapsed(true);
    });
    $('[data-changes-output]').addEventListener('click', (e) => {
      const link = e.target.closest('[data-open-class]');
      if (!link) return;
      chooseDate($('[data-changes-day][aria-pressed="true"]').dataset.changesDay);
      setClass(link.dataset.openClass);
      setCollapsed(true);
      activateView();
    });
    document.querySelectorAll('[data-changes-day]').forEach((button) => {
      button.addEventListener('click', () => {
        chooseDate(button.dataset.changesDay);
        renderChanges(todayState());
      });
    });
    $('[data-class-buttons]')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-class-name]');
      if (!b) return;
      setClass(b.dataset.className, { remember: true });
      setCollapsed(true);
    });
    $('[data-picker-toggle]')?.addEventListener('click', () => setCollapsed($('[data-picker]').dataset.collapsed !== 'true'));
    $('[data-clear-class]')?.addEventListener('click', () => { setClass('', { remember: true }); setCollapsed(false); });
  }

  function applyDerivedClasses(rows) {
    const derived = core.deriveClasses(rows);
    if (!derived.length) return;
    if (derived.length === availableClasses.length && derived.every((c, i) => c === availableClasses[i])) return;
    availableClasses = derived;
    setClassOptions();
    setClass(selectedClass, { rerender: false });
    setCollapsed(true);
  }

  /* Lesson presentation ------------------------------------------- */

  function todayState() { return core.todayFor(scheduleRows, changesRows, selectedClass); }

  function lessonTiming(date, lesson, state) {
    if (!sameDay(date, state.today) || state.moment.type === 'off') return '';
    const m = state.moment;
    if (m.type === 'lesson' && m.current.lesson === lesson) return 'now';
    if (m.type === 'after') return 'past';
    if (m.type === 'lesson' || m.type === 'break') return core.toMin(bellEnd(lesson, date)) <= core.nowMinutes() ? 'past' : '';
    return '';
  }

  /* Week model ------------------------------------------------------ */

  function weekModel(state) {
    const cols = core.dayColumns(scheduleRows);
    const win = site.schoolChangeWindow();
    const anchor = win.first;
    const monday = site.addUtcDays(anchor, -((anchor.getUTCDay() + 6) % 7));
    const days = cols.map((c) => {
      const date = site.addUtcDays(monday, core.DAY_ORDER.indexOf(c.code));
      const holiday = site.specialFor?.(date,selectedClass) || site.holidayFor(date);
      const lessons = holiday ? [] : core.actualDay(scheduleRows, changesRows, date, selectedClass);
      return { code: c.code, date, holiday, lessons, isToday: sameDay(date, state.today), changes: lessons.filter((x) => x.type !== 'normal').length };
    });
    const numbers = [...new Set(days.flatMap((d) => d.lessons.map((x) => x.lesson)))].sort((a, b) => a - b);
    return { days, numbers, monday };
  }

  function weekRange(first, last) {
    if (!first || !last) return '';
    const a = site.formatSchoolDate(first, { year: false }), b = site.formatSchoolDate(last, { year: false });
    return first.getUTCMonth() === last.getUTCMonth() ? `${first.getUTCDate()}–${b}` : `${a} – ${b}`;
  }

  function weekMarkup(model, state) {
    const { days, numbers } = model;
    const range = weekRange(days[0]?.date, days[days.length - 1]?.date);
    const head = `<div class="week__row" role="row"><span class="week__time" role="columnheader"><span>Урок</span></span>${days.map((d) => `<span class="week__head${d.isToday ? ' is-today' : ''}" role="columnheader"><b>${esc(core.DAY_NAMES[d.code] || d.code)}</b><span>${esc(site.formatSchoolDate(d.date, { year: false, shortMonth: true }))}${d.isToday ? ' · сегодня' : ''}</span></span>`).join('')}</div>`;
    const rows = numbers.map((n) => `<div class="week__row" role="row"><span class="week__time" role="rowheader"><b>${n}</b><span>${esc(bellRange(n))}</span></span>${days.map((d) => {
      if (d.holiday) return `<span class="cell cell--holiday" role="cell"><span class="cell__subject">${n === numbers[0] ? esc(d.holiday.title) : ''}</span></span>`;
      const x = d.lessons.find((l) => l.lesson === n);
      if (!x) return '<span class="cell cell--empty" role="cell"><span class="cell__subject">—</span></span>';
      const info = cellInfo(x), timing = lessonTiming(d.date, n, state);
      const kind = x.type !== 'normal' ? x.type : timing === 'now' ? 'now' : timing === 'past' ? 'past' : d.isToday ? 'today' : '';
      const nowBadge = timing === 'now' ? '<span class="badge badge--now">Сейчас</span>' : '';
      return `<span class="cell${kind ? ` cell--${kind}` : ''}${timing === 'now' && kind !== 'now' ? ' cell--now' : ''}" role="cell">${nowBadge}${info.badge ? `<span class="badge ${badgeClass[x.type]}">${esc(info.badge)}</span>` : ''}<span class="cell__subject">${esc(info.subject)}</span>${info.old ? `<span class="cell__old">${esc(info.old)}</span>` : ''}${info.room ? `<span class="cell__room">каб. ${esc(info.room)}</span>` : ''}</span>`;
    }).join('')}</div>`).join('');
    return `<div class="week card" style="--days:${days.length}">
      <div class="section-head" style="margin-bottom:14px"><h2>Неделя ${esc(range)}</h2>
        <ul class="legend" aria-label="Обозначения"><li class="badge badge--now">Сейчас</li><li class="badge badge--changed">Замена</li><li class="badge badge--room">Другой кабинет</li><li class="badge badge--merged">Весь класс вместе</li><li class="badge badge--cancelled">Отменён</li><li class="badge badge--added">Добавлен</li></ul></div>
      ${days.map(d=>site.specialMarkup?.(site.specialFor?.(d.date,selectedClass)) || '').join('')}
      <div class="week__scroll"><div class="week__grid" role="table" aria-label="Уроки ${esc(selectedClass)} по дням">${head}${rows || `<div class="empty-state"><strong>Для ${esc(selectedClass)} уроки не найдены.</strong></div>`}</div></div>
    </div>`;
  }

  function daysMarkup(model, state) {
    const { days } = model;
    if (!days.length) return '';
    let index = selectedDay;
    if (index === null || index >= days.length) {
      const win = site.schoolChangeWindow();
      index = Math.max(0, days.findIndex((d) => sameDay(d.date, win.first)));
    }
    const d = days[index];
    const tabs = days.map((x, i) => `<button class="day-tab${i === index ? ' is-active' : ''}${x.isToday ? ' is-today' : ''}" type="button" role="tab" aria-selected="${String(i === index)}" data-day-index="${i}" aria-label="${esc(fmtDate(x.date))}${x.isToday ? ', сегодня' : ''}"><b>${esc(x.code)}</b><span>${x.date.getUTCDate()}</span></button>`).join('');
    let body;
    if (site.specialFor?.(d.date,selectedClass)) body = site.specialMarkup(d.holiday);
    else if (d.holiday) body = `<div class="empty-state"><strong>${esc(d.holiday.title)}</strong><span>Уроков нет.</span></div>`;
    else if (!d.lessons.length) body = '<div class="empty-state"><strong>Уроков нет.</strong></div>';
    else body = `<ol class="lessons" aria-label="Уроки">${d.lessons.map((x) => {
      const info = cellInfo(x), clock = sameDay(d.date, state.today) ? core.lessonClock(x, state.moment, core.nowMinutes(), d.date) : null;
      const timing = clock?.state || '', kind = x.type !== 'normal' ? x.type : timing;
      const meta = [bellRange(x.lesson, d.date), info.note].filter(Boolean).join(' · ');
      const marks = `${timing === 'now' && kind !== 'now' ? ' lesson--now' : ''}${timing === 'next' && kind !== 'next' ? ' lesson--next' : ''}${timing === 'past' ? ' is-past' : ''}`;
      return `<li class="lesson${kind ? ` lesson--${kind}` : ''}${marks}"><div class="lesson__no"><b>${x.lesson}</b><span>${esc(bellStart(x.lesson, d.date))}</span></div><div class="lesson__main">${timing === 'now' ? '<span class="badge badge--now">Идёт сейчас</span>' : ''}${info.badge ? `<span class="badge ${badgeClass[x.type]}">${esc(info.badge)}</span>` : ''}<span class="lesson__subject">${esc(info.subject)}</span>${info.old ? `<span class="lesson__meta">${esc(info.old)}</span>` : ''}<span class="lesson__meta">${esc(meta)}</span>${core.clockMarkup(clock)}</div>${info.room ? `<span class="lesson__room"><small>каб.</small>${core.roomMarkup(info.room)}</span>` : ''}</li>`;
    }).join('')}</ol>`;
    const real = d.lessons.filter((x) => x.type !== 'cancelled');
    const summary = real.length ? `${lessonsLabel(real.length)} · ${bellStart(real[0].lesson, d.date)}–${bellEnd(real[real.length - 1].lesson, d.date)}${d.changes ? ` · ${changeCountLabel(d.changes)}` : ''}` : '';
    return `<div class="days"><div class="day-tabs" role="tablist" aria-label="День недели" style="--days:${days.length}">${tabs}</div><div class="day-head"><h3>${esc(fmtDate(d.date))}</h3><span>${esc(summary)}</span></div>${d.holiday ? '' : boundsMarkup(d.lessons, d.date)}${body}</div>`;
  }

  function renderSchedule(state) {
    const target = $('[data-schedule-output]');
    if (!target) return;
    if (!selectedClass) { target.innerHTML = '<div class="empty-state empty-state--large"><strong>Выберите класс.</strong><span>Расписание появится здесь и сохранится для следующих посещений.</span></div>'; return; }
    if (scheduleError && (!scheduleRows || !scheduleRows.length)) { target.innerHTML = '<div class="empty-state empty-state--large"><strong>Не удалось загрузить расписание.</strong><span>Проверьте подключение и нажмите «Обновить».</span></div>'; return; }
    const { data, headers } = core.scheduleParts(scheduleRows), { classIndex } = core.mapScheduleColumns(headers);
    if (!data.some((r) => site.normalizeClass(r[classIndex]) === selectedClass)) { target.innerHTML = `<div class="empty-state empty-state--large"><strong>Для ${esc(selectedClass)} расписание не найдено.</strong><span>Проверьте написание класса в Google Таблице.</span></div>`; return; }
    const model = weekModel(state);
    target.innerHTML = weekMarkup(model, state) + daysMarkup(model, state);
  }

  /* «Сейчас» и сводка изменений ----------------------------------- */

  function renderNow(state) {
    const box = $('[data-now-card]');
    if (!box) return;
    if (!selectedClass || !scheduleRows || !scheduleRows.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.className = 'now-card';
    const special = site.specialFor?.(state.today,selectedClass) || (['off','none','after'].includes(state.moment.type) && site.specialFor?.(site.nextSchoolDay(state.today),selectedClass));
    box.innerHTML = special ? '<strong>'+esc(special.date.split('-').reverse().join('.')+' · '+special.title)+'</strong>' : core.nowCardMarkup(scheduleRows, changesRows, selectedClass, state);
    box.hidden = false;
  }

  function renderAlert() {
    const box = $('[data-today-alert]'), count = $('[data-changes-count]');
    const win = site.schoolChangeWindow();
    const first = changesRows && !site.specialFor?.(win.first,selectedClass) ? core.changeRowsFor(changesRows, win.first, selectedClass).length : 0;
    const second = changesRows && !site.specialFor?.(win.second,selectedClass) ? core.changeRowsFor(changesRows, win.second, selectedClass).length : 0;
    if (count) { count.textContent = String(first + second); count.hidden = !(first + second); }
    if (!box) return;
    if (!selectedClass || !(first + second)) { box.hidden = true; box.innerHTML = ''; return; }
    const tomorrow = sameDay(win.second, site.addUtcDays(win.first, 1));
    const parts = [first ? `${win.firstIsToday ? 'сегодня' : fmtDate(win.first).toLowerCase()} — ${changeCountLabel(first)}` : '', second ? `${tomorrow && win.firstIsToday ? 'завтра' : fmtDate(win.second).toLowerCase()} — ${changeCountLabel(second)}` : ''].filter(Boolean);
    box.className = 'alert';
    box.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg><div><strong>Есть изменения в ${esc(selectedClass)}</strong><p>${esc(site.capitalize(parts.join(', ')))}.</p><a href="#changes" data-open-changes>Посмотреть изменения →</a></div>`;
    box.hidden = false;
    box.querySelector('[data-open-changes]').addEventListener('click', () => {
      chooseDate('');
      renderChanges(todayState());
    });
  }

  function renderBells(state) {
    const box = $('[data-bells]');
    if (!box) return;
    if (site.specialFor?.(state.today,selectedClass)) { box.textContent='Сегодня уроков нет'; return; }
    const list = core.bells(state.today), short = core.bellVariant(state.today) !== core.BELL_BASE;
    const column = (title, from, to) => `<div class="bell-column"><h3>${title}</h3>${list.slice(from, to).map((b, i) => { const n = from + i + 1; return `<div class="bell-row" data-bell="${n}"><span>${from ? `${i + 1} урок <em>(${n})</em>` : `${n} урок`}</span><strong>${b[0]}–${b[1]}</strong></div>`; }).join('')}</div>`;
    box.innerHTML = `${short ? '<p class="bells__note">Сегодня сокращённые уроки</p>' : ''}${column('1 смена', 0, 6)}${column('2 смена', 6, 12)}`;
  }

  function highlightBells(state) {
    const bell = !site.specialFor?.(state.today,selectedClass) && site.isSchoolDay(state.today) ? core.bellMoment() : { type: 'off' };
    document.querySelectorAll('[data-bell]').forEach((el) => el.classList.toggle('is-now', bell.type === 'lesson' && Number(el.dataset.bell) === bell.lesson));
  }

  /* Изменения (two school days) ----------------------------------- */

  function lessonOldText(base) { return core.lessonText(base); }
  function typeLabel(type) { return ({ cancelled: 'ОТМЕНЕНО', changed: 'ИЗМЕНЕНО', room: 'НОВЫЙ КАБИНЕТ', merged: 'ВЕСЬ КЛАСС ВМЕСТЕ', added: 'ДОБАВЛЕНО' })[type] || ''; }

  // One lesson of the «Изменения» tab: the room is the biggest thing on the card, the time is small.
  function lessonMarkup(x, clock, date) {
    const time = bellRange(x.lesson, date), cancel = x.type === 'cancelled', next = x.newLesson || x.base || {}, base = x.base;
    const isNow = clock?.state === 'now', title = cancel ? 'Урок отменён' : next.subject || x.change || 'Урок';
    const meta = `<span class="student-lesson__time">${esc(time)}</span>`;
    const room = !cancel && next.room ? `<span class="student-lesson__room${next.room.length > 4 ? ' long-room' : ''}"><small>каб.</small>${core.roomMarkup(next.room)}</span>` : '';
    let detail = '';
    if (cancel && base) detail = `<span class="student-lesson__previous">${esc(base.subject || '')}${base.room ? ' · каб. ' + esc(base.room) : ''}</span>`;
    else if (x.type === 'room') detail = `<span class="student-room-change">Был кабинет ${esc(base?.room || '—')}</span>`;
    else if (x.type === 'merged') detail = `<span class="student-room-change">Без деления на группы · было каб. ${esc(base.room)}</span>`;
    else if (x.type !== 'normal' && base) detail = `<span class="student-lesson__previous">Было: ${esc(lessonOldText(base))}</span>`;
    const label = x.type === 'room' ? 'Новый кабинет' : x.type === 'merged' ? 'Весь класс вместе' : x.type === 'changed' ? 'Изменён' : x.type === 'added' ? 'Новый урок' : x.type === 'cancelled' ? 'Отменён' : '';
    const marks = `${isNow ? ' is-now' : ''}${clock?.state === 'next' ? ' is-next' : ''}${clock?.state === 'past' ? ' is-past' : ''}`;
    return `<div class="student-lesson ${x.type}${marks}" data-lesson="${x.lesson}"><div class="student-lesson__number">${x.lesson}</div><div class="student-lesson__body">${isNow ? '<span class="student-lesson__badge badge--now">Идёт сейчас</span>' : ''}<strong>${esc(title)}</strong><div class="student-lesson__meta">${meta}</div>${detail}${x.note ? `<small>${esc(x.note)}</small>` : ''}${label ? `<span class="student-lesson__badge">${label}</span>` : ''}${core.clockMarkup(clock)}</div>${room}</div>`;
  }

  // «Приходить к 08:50 — к 2-му уроку (обычно к 08:00)» and «Сокращённые уроки» for one day of the class.
  function boundsMarkup(lessons, date) {
    const lines = core.boundsLines(core.dayBounds(lessons, date)), short = core.bellVariant(date) !== core.BELL_BASE;
    if (!lines.length && !short) return '';
    return `<div class="day-bounds" role="note">${short ? '<b>Сокращённые уроки</b>' : ''}${lines.map((x) => `<span>${esc(x)}</span>`).join('')}</div>`;
  }

  function renderSelectedClassDay(date, state, published) {
    const rows = core.actualDay(scheduleRows, changesRows, date, selectedClass);
    const today = sameDay(date, state.today), minutes = core.nowMinutes();
    const details = $('.changes-full');
    const key = selectedClass + site.dateKey(date);
    if (details.dataset.day !== key) details.open = false;
    details.dataset.day = key;
    details.hidden = !rows.length;
    $('[data-changes-full-title]').textContent = 'Расписание на ' + site.formatSchoolDate(date, { year: false });
    const lessons = $('[data-changes-lessons]');
    const html = rows.map((x) => lessonMarkup(x, today ? core.lessonClock(x, state.moment, minutes, date) : null, date)).join('');
    if (lessons.innerHTML !== html) lessons.innerHTML = html;
    return changes.brief(rows, date, published);
  }

  function renderAllClassesDay(date, published) {
    const rows = core.changeRowsFor(changesRows, date).filter(x=>!site.specialFor?.(date,x.className));
    if (!rows.length) {
      return `<div class="empty-state"><strong>${published ? 'Изменений нет' : 'Основное расписание'}</strong>
        <span>Выберите класс, чтобы посмотреть уроки.</span></div>`;
    }
    const grouped = new Map();
    for (const row of rows) {
      if (!grouped.has(row.className)) grouped.set(row.className, []);
      grouped.get(row.className).push(row);
    }
    const groups = [...grouped].map(([cls, list]) => {
      const base = core.baseLessonsFor(scheduleRows, date, cls);
      const content = list.map((ch) => {
        const old = base.get(ch.lesson);
        const x = core.classifyChange(old, ch);
        const info = core.cellInfo(x);
        const title = x.type === 'cancelled' ? 'Урок отменён' : core.lessonText(info);
        const previous = x.type === 'cancelled' ? lessonOldText(old) : site.capitalize(info.old);
        return `<div class="class-change-row">
          <span class="class-change-row__lesson">${x.lesson} урок</span>
          <div><b>${esc(title)}</b>
            ${previous ? `<span class="student-lesson__previous">${esc(previous)}</span>` : ''}
            ${x.note ? `<small>${esc(x.note)}</small>` : ''}
          </div>
          <span class="student-lesson__badge ${x.type}">${typeLabel(x.type)}</span>
        </div>`;
      }).join('');
      return `<article class="class-change-card">
        <button type="button" class="class-change-card__head" data-open-class="${esc(cls)}">
          <strong>${esc(cls)}</strong><span>Расписание класса →</span>
        </button>
        <div class="class-change-list">${content}</div>
      </article>`;
    });
    return `<section class="student-day-card">
      <header class="student-day-card__head"><h3>${esc(fmtDate(date))}</h3><span class="status">${changeCountLabel(rows.length)}</span></header>
      <div class="all-change-groups">${groups.join('')}</div>
    </section>`;
  }

  function renderChanges(state) {
    const target = $('[data-changes-output]'), stamp = $('[data-changes-stamp]');
    const tabs = $('.changes-dates');
    if (!scheduleRows || !changesRows) return;
    if (changesError || scheduleError || !scheduleRows.length) {
      tabs.hidden = stamp.hidden = $('.changes-full').hidden = true;
      const message = changesError ? 'Не удалось проверить изменения.' : 'Не удалось загрузить расписание.';
      target.innerHTML = `<div class="empty-state empty-state--large"><strong>${message}</strong><span>Проверьте подключение и нажмите «Обновить».</span></div>`;
      return;
    }
    const w = site.schoolChangeWindow(state.today), days = [w.first, w.second];
    const finished = w.firstIsToday && (selectedClass ? state.moment : core.bellMoment()).type === 'after';
    const firstSpecial = site.specialFor?.(w.first,selectedClass);
    const nextSpecial = site.specialFor?.(w.second,selectedClass);
    const preferred = firstSpecial ? w.first : nextSpecial && (finished || !core.changeRowsFor(changesRows,w.first,selectedClass).length) ? w.second : null;
    const date = (!chosenDate && preferred) || changes.chooseDay(days, chosenDate, changesRows, selectedClass, finished);
    tabs.hidden = false;
    tabs.querySelectorAll('button').forEach((button, i) => {
      const active = sameDay(days[i], date);
      button.textContent = changes.dayLabel(days[i], state.today);
      button.dataset.changesDay = site.dateKey(days[i]);
      button.setAttribute('aria-pressed', String(active));
      button.classList.toggle('is-active', active);
    });

    const special = site.specialFor?.(date,selectedClass);
    if (special) {
      stamp.hidden = $('.changes-full').hidden = true;
      target.innerHTML = site.specialMarkup(special);
      return;
    }
    const publication = changes.publication(publicationRows, date);
    const stale = [SHEET_SCHEDULE, SHEET_CHANGES, SHEET_STATUS].map(site.getSheetMeta).find((m) => m?.stale);
    const unknown = ['error', 'missing'].includes(site.getSheetMeta(SHEET_STATUS)?.source);
    const pending = !publication && !core.changeRowsFor(changesRows, date).length;
    stamp.hidden = false;
    stamp.classList.toggle('has-error', !!stale);
    stamp.classList.toggle('pending', !publication && !stale);
    stamp.textContent = stale ? 'Нет связи · сохранённая версия от ' + site.formatCacheTime(stale.savedAt)
      : publication || (pending && !unknown ? 'На этот день публикаций пока нет' : 'Время публикации недоступно');

    if (!selectedClass) $('.changes-full').hidden = true;
    const html = selectedClass ? renderSelectedClassDay(date, state, !!publication)
      : (site.specialMarkup?.(site.programme?.(date)) || '') + renderAllClassesDay(date, !!publication);
    if (target.innerHTML !== html) target.innerHTML = html;
  }

  /* Data ----------------------------------------------------------- */

  function statusText(failed) {
    const metas = [site.getSheetMeta(SHEET_SCHEDULE), site.getSheetMeta(SHEET_CHANGES)].filter(Boolean), stale = metas.find((m) => m.stale);
    if (stale) return `Сохранённая версия: ${site.formatCacheTime(stale.savedAt)}`;
    if (failed) return 'Часть данных недоступна';
    const latest = Math.max(0, ...metas.map((m) => m.savedAt || 0));
    return latest ? `Обновлено: ${site.formatCacheTime(latest)}` : 'Данные загружены';
  }

  async function loadData({ force = false, quiet = false, fresh = false } = {}) {
    const s = $('[data-schedule-output]'), c = $('[data-changes-output]');
    if (!quiet && !scheduleRows) {
      if (s) s.innerHTML = '<div class="loading-state"><strong>Загружаем расписание</strong><span>Получаем данные из школьной таблицы.</span></div>';
      if (c) c.innerHTML = '<div class="loading-state"><strong>Проверяем изменения</strong><span>Формируем актуальное расписание.</span></div>';
    }
    const [sr, cr, status] = await Promise.allSettled([
      site.loadSheet(SHEET_SCHEDULE, { force }),
      site.loadSheet(SHEET_CHANGES, { force, fresh, ttl: 60000 }),
      site.loadSheet(SHEET_STATUS, { force, fresh, optional: true, ttl: 60000 }),
      site.loadCalendar({ force }), core.loadBells({ force }), site.loadSpecialDays?.()
    ]);
    publicationRows = status.status === 'fulfilled' ? status.value : [];
    scheduleError = sr.status === 'rejected'; changesError = cr.status === 'rejected';
    scheduleRows = scheduleError ? (scheduleRows || []) : sr.value;
    changesRows = changesError ? (changesRows || []) : cr.value;
    if (!scheduleError) applyDerivedClasses(scheduleRows);
    renderAll();
    const st = $('[data-sync-status]');
    if (st) { const failed = scheduleError || changesError; st.textContent = statusText(failed); st.classList.toggle('has-error', failed); }
  }

  function renderAll() {
    const state = todayState();
    window.SiteShell?.updateLivePill?.(selectedClass);
    renderNow(state);
    renderAlert();
    renderSchedule(state);
    renderChanges(state);
    renderBells(state);
    highlightBells(state);
  }

  function initActions() {
    const refresh = $('[data-refresh]');
    refresh?.addEventListener('click', async () => {
      refresh.disabled = true; refresh.classList.add('is-loading');
      try { await loadData({ force: true }); } finally { refresh.disabled = false; refresh.classList.remove('is-loading'); }
    });
    $('[data-print]')?.addEventListener('click', () => window.print());
    const share = $('[data-share]');
    share?.addEventListener('click', async () => {
      if (!selectedClass) return;
      const link = new URL(location.pathname, location.origin);
      link.searchParams.set('class', selectedClass);
      if (isChanges()) {
        const date = $('[data-changes-day][aria-pressed="true"]')?.dataset.changesDay;
        if (date) link.searchParams.set('date', date);
        link.hash = 'changes';
      }
      const url = link.href;
      const label = share.querySelector('span');
      try {
        if (navigator.share) await navigator.share({ title: document.title, url });
        else { await navigator.clipboard.writeText(url); if (label) { label.textContent = 'Ссылка скопирована'; setTimeout(() => { label.textContent = 'Ссылка на класс'; }, 2000); } }
      } catch (_) { /* пользователь закрыл окно «Поделиться» */ }
    });
    $('[data-schedule-output]')?.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-day-index]');
      if (!tab) return;
      selectedDay = Number(tab.dataset.dayIndex);
      renderSchedule(todayState());
      $(`[data-day-index="${selectedDay}"]`)?.focus();
    });
    setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (isChanges() && Date.now() - (site.getSheetMeta(SHEET_CHANGES)?.savedAt || 0) >= 60000) {
        loadData({ quiet: true, fresh: true });
      } else if (scheduleRows) Promise.resolve(site.loadSpecialDays?.()).then(renderAll);
    }, 30000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && scheduleRows) loadData({ quiet: true }); });
  }

  window.ScheduleUtils = Object.freeze({
    nextSchoolDay: site.nextSchoolDay,
    schoolChangeWindow: (d) => { const w = site.schoolChangeWindow(d); return { ...w, firstLabel: w.firstIsToday ? 'Сегодня' : 'Ближайший учебный день', secondLabel: 'Следующий учебный день' }; },
    normalizeDateValue: core.normalizeDateValue,
    dateKey: site.dateKey
  });

  document.addEventListener('DOMContentLoaded', () => {
    initViewTabs();
    initClassPicker();
    initActions();
    // A newer copy from Google came in the background: redraw quietly.
    site.onSheetsUpdated?.((names) => {
      if ([SHEET_SCHEDULE, SHEET_CHANGES, SHEET_STATUS, 'Звонки', 'Звонки_даты', 'Календарь'].some((n) => names.has(n))) loadData({ quiet: true });
    });
    loadData();
    if (location.hash === '#bells') { const b = $('#bells'); if (b) { b.open = true; setTimeout(() => b.scrollIntoView({ block: 'start' }), 300); } }
  });
})();
