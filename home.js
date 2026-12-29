(() => {
  'use strict';
  const site = window.SchoolSite, core = window.ScheduleCore, config = window.SCHOOL_CONFIG || {};
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const dayBox = $('[data-hd-day]');
  if (!site || !core || !dayBox) return;

  const esc = site.escapeHtml;
  const STORE = 'school:selectedClass', RECENT = 'school:recentClasses';
  const sheets = config.googleSheets?.sheets || {};
  const schedule = sheets.schedule || 'Расписание', changes = sheets.changes || 'Изменения';
  const mobile = window.matchMedia('(max-width: 679px)');
  const ui = { cls: '', day: null, picking: false, expanded: null, today: '' };
  let classes = [], rows = [], edits = [], changesMissing = false;
  const paths = {
    swap: 'M4 8h16l-4-4M20 16H4l4 4', cancel: 'M6 6l12 12M6 18 18 6',
    add: 'M12 5v14M5 12h14', room: 'M4 20h16M6 20V4h12v16M14 12h.2'
  };
  const icon = (key) => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[key]}"/></svg>`;
  const count = (n, ...words) => `${n} ${core.plural(n, ...words)}`;
  const stored = () => site.normalizeClass(site.storageGet(STORE));
  const recent = () => {
    try {
      return JSON.parse(site.storageGet(RECENT) || '[]').map(site.normalizeClass).filter((c) => classes.includes(c));
    } catch (_) { return []; }
  };

  function updateLinks() {
    const url = ui.cls ? 'schedule.html?class=' + encodeURIComponent(ui.cls) : 'schedule.html';
    $$('.topnav a[href^="schedule.html"], [data-hd-schedule-link], [data-nav-key="changes"], [data-nav-key="schedule"]').forEach((a) => {
      a.href = url + a.hash;
    });
  }

  function renderPicker() {
    const picker = $('#class-picker'), button = $('[data-hd-pick]');
    picker.hidden = !ui.picking && Boolean(ui.cls);
    button.hidden = !ui.cls;
    button.setAttribute('aria-expanded', String(ui.picking));
    button.setAttribute('aria-label', ui.picking ? 'Закрыть выбор класса' : `Класс ${ui.cls}, сменить`);
    $('[data-hd-current]').textContent = ui.picking ? 'Закрыть' : ui.cls;
    dayBox.hidden = ui.picking;
    dayBox.classList.toggle('no-class', !ui.cls);
    if (picker.hidden) return;
    const groups = new Map();
    for (const cls of classes) {
      const grade = parseInt(cls, 10);
      if (!groups.has(grade)) groups.set(grade, []);
      groups.get(grade).push(cls);
    }
    const pickerHtml = [...groups].map(([grade, list]) =>
      `<div class="hd-group" role="group" aria-label="${grade}-е классы">${list.map((c) =>
        `<button type="button" data-hd-class="${esc(c)}" aria-pressed="${c === ui.cls}">${esc(c)}</button>`).join('')}</div>`
    ).join('');
    const grid = $('[data-hd-classes]');
    if (grid.innerHTML !== pickerHtml) grid.innerHTML = pickerHtml;
    const mine = stored(), pin = $('[data-hd-pin]');
    pin.hidden = !ui.cls;
    pin.setAttribute('aria-pressed', String(mine === ui.cls));
    pin.textContent = mine === ui.cls ? `★ ${ui.cls} — мой класс · открепить` : `☆ Запомнить ${ui.cls} как мой класс`;
    $('[data-hd-hint]').textContent = mine && classes.includes(mine)
      ? `При входе откроется ${mine}.` : 'Класс сохранится на этом устройстве.';
  }

  function selectClass(cls) {
    if (!classes.includes(cls)) return;
    site.storageSet(RECENT, JSON.stringify([cls, ...recent().filter((c) => c !== cls)].slice(0, 6)));
    if (!classes.includes(stored())) site.storageSet(STORE, cls);
    Object.assign(ui, { cls, picking: false, day: null, expanded: null });
    renderPicker();
    renderDay();
    updateLinks();
    $('[data-hd-pick]').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  function label(date, today) {
    if (core.sameDay(date, today)) return 'Сегодня';
    if (core.sameDay(date, site.addUtcDays(today, 1))) return 'Завтра';
    return site.capitalize(new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', weekday: 'long' }).format(date));
  }

  function roomLabel(room, featured = false) {
    if (!room) return '';
    const split = room.includes('/'), long = room.length > 7;
    const label = featured ? (split ? 'Кабинеты' : 'Кабинет') : 'каб.';
    return `<span class="hd-room${split ? ' is-pair' : ''}${long ? ' is-long' : ''}"><small>${label}</small>${core.roomMarkup(room)}</span>`;
  }

  function lessonRow(x, moment, date) {
    const info = core.cellInfo(x), time = esc(core.bellRange(x.lesson, date));
    const badge = info.badge ? `<span class="hd-kind">${icon(x.type === 'added' ? 'add' : 'swap')}${esc(info.badge)}</span>` : '';
    const now = moment?.current === x, next = !moment?.current && moment?.next === x;
    const past = moment && (moment.type === 'after' || x.lesson < (moment.current || moment.next)?.lesson);
    const state = now ? ' is-now' : next ? ' is-next' : past ? ' is-past' : '';
    return `<li class="hd-row${state}" data-lesson="${x.lesson}"${now ? ' aria-current="time"' : ''}>
      <span class="hd-n">${x.lesson}</span><span class="hd-time">${time}</span>
      <div><strong>${esc(info.subject)}</strong>${badge}</div>${roomLabel(info.room)}</li>`;
  }

  // The clock belongs to the selected class. A school bell may ring during
  // a free period, a cancelled lesson, or before this class starts its shift.
  function liveMarkup(moment, date, first, today, finished, minutes) {
    if (!first) return '';
    if (moment?.type === 'after') {
      return '<div class="hd-done">На сегодня уроки закончились</div>';
    }
    const now = moment?.type === 'lesson', pause = moment?.type === 'break';
    const lesson = moment?.current || moment?.next || first;
    const info = core.cellInfo(lesson), time = core.bellRange(lesson.lesson, date);
    const badge = info.badge ? `<b class="hd-live-kind">${esc(info.badge)}</b>` : '';
    let title, timer = '', next = '';
    if (now) {
      title = `Сейчас · ${lesson.lesson}-й урок`;
      timer = `До звонка ${core.duration(moment.remaining)}`;
      if (moment.next) {
        const following = core.cellInfo(moment.next);
        next = `<span>Далее в ${esc(core.bellStart(moment.next.lesson, date))}</span>
          <strong>${esc(following.subject)}</strong>${following.room ? `<em>каб. ${core.roomMarkup(following.room)}</em>` : ''}`;
      } else {
        next = '<strong>Последний урок на сегодня</strong>';
      }
    } else if (moment) {
      const gap = pause && core.bellMoment(minutes, date).type === 'lesson';
      title = pause ? (gap ? 'Окно' : 'Перемена') : 'До начала занятий';
      timer = pause ? `Через ${core.duration(moment.until)}` : core.duration(moment.until);
    } else {
      title = `${label(date, today)} · ${lesson.lesson}-й урок`;
    }
    const bar = now ? `<div class="now-card__bar" role="progressbar" aria-label="Прошло урока" aria-valuenow="${moment.progress}" aria-valuemin="0" aria-valuemax="100"><span style="width:${moment.progress}%"></span></div>` : '';
    return `<div class="hd-focus${moment ? '' : ' is-future'}" data-lesson="${lesson.lesson}">
      ${finished ? '<div class="hd-finished">Сегодня уроки закончились</div>' : ''}
      <div class="now-card__top"><span class="now-card__label">${esc(title)}</span>
        ${timer ? `<span class="now-card__pill">${esc(timer)}</span>` : ''}</div>
      <div class="hd-main-lesson">
        <div><strong>${esc(info.subject)}</strong>
          <div class="hd-live-time">${moment && !now ? `${pause ? 'Далее · ' : ''}${lesson.lesson}-й урок · ` : ''}${esc(time)} ${badge}</div>
        </div>${roomLabel(info.room, true)}
      </div>
      ${bar}${next ? `<div class="now-card__next">${next}</div>` : ''}
    </div>`;
  }

  function updateLive(html) {
    const block = $('[data-hd-live]');
    block.hidden = !html;
    if (block.innerHTML !== html) block.innerHTML = html;
  }

  // Group adjacent cancellations, keeping the lesson numbers and every teacher note.
  function changeList(changed) {
    const groups = [];
    for (const x of changed) {
      const prev = groups[groups.length - 1];
      if (x.type === 'cancelled' && prev?.[0].type === 'cancelled' && prev[prev.length - 1].lesson + 1 === x.lesson && !x.note && !prev[0].note) prev.push(x);
      else groups.push([x]);
    }
    return groups.map((group) => {
      const x = group[0], info = core.cellInfo(x);
      const off = x.type === 'cancelled', number = `${x.lesson}-й`;
      let title, text, glyph;
      if (off) {
        const last = group[group.length - 1].lesson;
        title = group.length === 1 ? `${number} урок отменён` : group.length === 2
          ? `${number} и ${last}-й уроки отменены` : `Отменены уроки с ${x.lesson}-го по ${last}-й`;
        text = group.map((r) => r.base?.subject).filter(Boolean).join(', ');
        glyph = 'cancel';
      } else {
        title = `${number} урок · ${info.badge.toLowerCase()}`;
        glyph = x.type === 'added' ? 'add' : x.type === 'room' ? 'room' : 'swap';
        if (x.type === 'room' || x.type === 'merged') {
          text = `${info.subject} · каб. ${x.base.room ? x.base.room + ' → ' : ''}${info.room}`;
        } else {
          const before = x.base?.subject && x.base.subject !== info.subject ? x.base.subject + ' → ' : '';
          text = before + core.lessonText(info);
        }
      }
      return `<li class="hd-change${off ? ' is-cancelled' : ''}"><i>${icon(glyph)}</i><div><b>${esc(title)}</b>
        ${text ? `<p>${esc(text)}</p>` : ''}${info.note ? `<p>${esc(info.note)}</p>` : ''}</div></li>`;
    }).join('');
  }

  function setExpanded() {
    const open = ui.expanded ?? !mobile.matches;
    $('#day-changes').hidden = !open;
    $('.hd-update').classList.toggle('is-open', open);
    $$('[data-hd-toggle]').forEach((button) => button.setAttribute('aria-expanded', String(open)));
  }

  function showPlan(date, today, lessons, now, finished) {
    const real = lessons.filter((x) => x.type !== 'cancelled');
    const changed = lessons.filter((x) => x.type !== 'normal');
    const bounds = core.dayBounds(lessons, date);
    const moment = core.sameDay(date, today) ? core.classMoment(lessons, now, date) : null;
    updateLive(liveMarkup(moment, date, real[0], today, finished, now));
    const summary = real.length ? `${count(real.length, 'урок', 'урока', 'уроков')} · до ${bounds.now.end}` : 'Уроков нет';
    const shifts = [];
    if (bounds.startChanged) shifts.push(`К ${bounds.now.start} вместо ${bounds.usual.start}`);
    if (bounds.endChanged) shifts.push(`До ${bounds.now.end} вместо ${bounds.usual.end}`);
    const effect = shifts.map((s) => `<span class="hd-impact">${esc(s)}</span>`).join('');
    $('[data-hd-summary]').innerHTML = effect + `<span>${esc(summary)}</span>`;
    const list = real.map((x) => lessonRow(x, moment, date)).join('');
    const empty = bounds.none ? 'Все уроки отменены' : 'На этот день уроков нет';
    $('[data-hd-plan]').innerHTML = list ? `<ol aria-label="Уроки ${esc(ui.cls)}">${list}</ol>` : `<p class="hd-empty">${empty}</p>`;
    $('.hd-more').hidden = changed.length === 0;
    $('[data-hd-count]').textContent = count(changed.length, 'изменение', 'изменения', 'изменений');
    $('[data-hd-total]').textContent = changesMissing ? '—' : String(changed.length);
    $('.hd-update').classList.toggle('is-empty', !changed.length);
    const items = changed.length ? `<ul>${changeList(changed)}</ul>` : `<p>${changesMissing ? 'Изменения недоступны' : 'Уроки по расписанию'}</p>`;
    $('#day-changes').innerHTML = effect + items;
    setExpanded();
  }

  function renderFood(date) {
    const menu = window.MenuCore?.menuFor(date);
    const box = $('[data-food-meals]');
    const html = menu?.meals.map((meal) =>
      `<p><b>${esc(meal.name)}</b>${meal.items.map((item) => esc(item.name)).join(', ')}</p>`
    ).join('') || '';
    if (box.innerHTML !== html) box.innerHTML = html;
  }

  function renderDay() {
    if (!rows.length) return;
    const today = site.getSchoolToday(), key = site.dateKey(today), now = core.nowMinutes();
    if (key !== ui.today) Object.assign(ui, { today: key, day: null, expanded: null });
    const { first, second, firstIsToday } = site.schoolChangeWindow(today);
    const days = [first, second];
    const current = ui.cls ? core.actualDay(rows, edits, first, ui.cls) : [];
    const finished = firstIsToday && Boolean(ui.cls) && core.classMoment(current, now, first).type === 'after';
    const after = site.specialFor?.(first,ui.cls) ? false : ui.cls ? (!current.length || finished) : now >= 14 * 60;
    const index = ui.day ?? (firstIsToday && after ? 1 : 0);
    const date = days[index];
    $$('[data-hd-day-tab]').forEach((button, i) => {
      button.textContent = label(days[i], today);
      button.setAttribute('aria-pressed', String(i === index));
      button.classList.toggle('is-active', i === index);
    });
    $('[data-hd-date]').textContent = core.fmtDay(date);
    $('[data-hd-short]').hidden = core.bellVariant(date) === core.BELL_BASE;
    const special = ui.cls ? site.specialFor?.(date,ui.cls) : site.programme?.(date);
    $('.hd-update').hidden = !!special;
    $('#bells').hidden = !!special;
    $('.hd-plan').style.display = special ? 'block' : '';
    if (special) {
      $('[data-hd-short]').hidden = $('.hd-more').hidden = true;
      $('[data-hd-summary]').textContent = 'Особый день';
      updateLive('');
      $('[data-hd-plan]').innerHTML = site.specialMarkup(special);
    } else if (ui.cls) showPlan(date, today, index ? core.actualDay(rows, edits, date, ui.cls) : current, now, finished && index === 1);
    window.SiteShell?.updateLivePill(ui.cls);
    $('[data-hd-bells]').innerHTML = core.bells(date).map(([start, end], i) =>
      `<span><b>${i + 1}</b>${esc(start)}–${esc(end)}</span>`).join('');
    renderFood(date);
  }

  function openSection() {
    const id = location.hash.slice(1);
    if (!['bells', 'food'].includes(id) || !rows.length) return;
    const section = document.getElementById(id);
    section.open = true;
    section.scrollIntoView({ block: 'nearest' });
  }

  $('[data-hd-pick]').addEventListener('click', () => {
    ui.picking = !ui.picking;
    renderPicker();
    window.scrollTo(0, 0);
    if (ui.picking) $('[data-hd-class][aria-pressed="true"]')?.focus({ preventScroll: true });
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && ui.picking) $('[data-hd-pick]').click();
  });
  $('[data-hd-classes]').addEventListener('click', (event) => {
    const button = event.target.closest('[data-hd-class]');
    if (button) selectClass(button.dataset.hdClass);
  });
  $('[data-hd-pin]').addEventListener('click', () => {
    if (stored() === ui.cls) site.storageRemove(STORE); else site.storageSet(STORE, ui.cls);
    renderPicker();
  });
  $$('[data-hd-day-tab]').forEach((button, i) => button.addEventListener('click', () => {
    ui.day = i;
    ui.expanded = null;
    renderDay();
  }));
  $$('[data-hd-toggle]').forEach((button) => button.addEventListener('click', () => {
    ui.expanded = $('#day-changes').hidden;
    setExpanded();
  }));
  mobile.addEventListener('change', () => { ui.expanded = null; setExpanded(); });
  window.addEventListener('hashchange', openSection);

  const maxLink = site.safeUrl(config.links?.maxBot);
  if (maxLink) $('[data-max-link]').href = maxLink;

  async function load() {
    const [sr, cr] = await Promise.allSettled([
      site.loadSheet(schedule), site.loadSheet(changes, { optional: true }), site.loadCalendar(), core.loadBells(), site.loadSpecialDays?.()
    ]);
    const firstLoad = !rows.length;
    const status = $('[data-hd-status]');
    if (sr.status === 'fulfilled' && sr.value?.length) rows = sr.value;
    if (!rows.length) {
      status.hidden = false;
      status.innerHTML = 'Не удалось загрузить расписание. <button type="button">Повторить</button>';
      status.querySelector('button').onclick = load;
      return;
    }
    changesMissing = cr.status !== 'fulfilled' || site.getSheetMeta(changes)?.source === 'error';
    if (!changesMissing) edits = cr.value;
    const stale = sr.status === 'rejected' || [schedule, changes].some((name) => site.getSheetMeta(name)?.stale);
    status.hidden = !changesMissing && !stale;
    status.textContent = changesMissing ? 'Не удалось обновить изменения. Возможны расхождения с расписанием.' : stale ? 'Нет связи. Показаны сохранённые данные.' : '';
    classes = core.deriveClasses(rows);
    if (!classes.length) classes = (config.classes || []).map(site.normalizeClass).filter(Boolean).sort(core.classCollator.compare);
    if (!classes.includes(ui.cls)) {
      ui.cls = [stored(), ...recent()].find((c) => classes.includes(c)) || '';
      ui.picking = false;
    }
    renderPicker();
    renderDay();
    updateLinks();
    if (firstLoad) openSection();
    window.MenuCore?.loadMenuCycle().then(renderDay).catch(() => {});
  }

  load();
  site.onSheetsUpdated?.((names) => {
    if ([schedule, changes, 'Звонки', 'Звонки_даты', 'Календарь'].some((n) => names.has(n))) load();
  });
  // Change the countdown at the minute boundary, including the bell itself.
  function tick() {
    if (!document.hidden) Promise.resolve(site.loadSpecialDays?.()).then(renderDay);
    setTimeout(tick, 60000 - Date.now() % 60000 + 50);
  }
  tick();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
})();
