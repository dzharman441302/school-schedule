// ТВ в учительской: сетка «учитель × урок» на сегодня во всю ширину экрана.
// На странице 10 учителей по алфавиту, страницы сменяются каждые 20 секунд;
// снятые, добавленные уроки и смена кабинета отмечены цветом прямо в сетке.
// Слайд «Сегодня» в учительском варианте (tv-today.js, 20 с): после каждого полного круга
// страниц сетки; если страница одна, до 08:00 и после уроков 2-й смены — через раз; когда
// сетки нет — только он. ?slide=today — только он (&time=, &date= — превью любого момента).
(() => {
  'use strict';
  const site = window.SchoolSite, tv = window.TvCore;
  if (!site || !tv) return;

  const ROWS = 10, MAX_COLS = 12, PERIOD = 20000;
  const SHEETS = ['Учителя', 'Учителя_сайт'];
  const DAY_CODES = ['ВС', 'ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ'];
  const esc = site.escapeHtml;
  const collator = new Intl.Collator('ru', { sensitivity: 'base' });
  const fullSubject = (v) => (window.SchoolSubjects?.expandSubject ? window.SchoolSubjects.expandSubject(v) : String(v ?? ''));
  const board = document.getElementById('board');

  let baseRows = [], changeRows = [], view = null, lastKey = '';
  const TODAY_KEY = 'today';
  const isToday = (key) => String(key || '').startsWith(TODAY_KEY);
  const onlyToday = new URLSearchParams(location.search).get('slide') === 'today';
  const todaySlide = window.TvToday ? window.TvToday.create({ audience: 'teachers' }) : null;
  let olympiadPage = 0, olympiadsShown = false;
  // Keys are teacher names, ten to a page, so a refresh keeps the place in the list. The slide is
  // a page of its own: «today:N» and nine «pad:» keys; the last grid page is padded the same way.
  const PAD = 'pad:';
  const isPad = (key) => String(key || '').startsWith(PAD);
  const rotation = tv.createRotation({ size: ROWS, period: PERIOD, onTurn: () => show(true), periodOf: (keys) => (isToday(keys[0]) ? todaySlide.period : PERIOD), sameAs: (key) => (isToday(key) ? TODAY_KEY : key) });

  // Where the slide goes: after a full round of grid pages; every other page when there is only
  // one page, before 08:00 and after the lessons; alone when there is no grid.
  function withToday(names, s, m, olympiadPageCount) {
    if (!todaySlide || !todaySlide.available(m)) return names;
    const chunks = [];
    for (let i = 0; i < names.length; i += ROWS) chunks.push(names.slice(i, i + ROWS));
    const slide = (n) => [`${TODAY_KEY}:${n}`, ...Array.from({ length: ROWS - 1 }, (_, j) => `${PAD}${n}:${j}`)];
    const page = (chunk, n) => chunk.concat(Array.from({ length: ROWS - chunk.length }, (_, j) => `${PAD}g${n}:${j}`));
    if (onlyToday || !chunks.length) return Array.from({ length: Math.max(1, olympiadPageCount) }, (_, i) => slide(i)).flat();
    if (chunks.length === 1 || s.type === 'before' || s.type === 'after') return chunks.flatMap((chunk, i) => [...page(chunk, i), ...slide(i)]);
    return [...chunks.flatMap(page), ...slide(0)];
  }

  /* Data ------------------------------------------------------------ */

  function normalizeDate(v) {
    const s = String(v || '').trim(), m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : s.slice(0, 10);
  }

  function parseBaseCell(v) {
    const s = String(v ?? '').trim();
    if (!s) return null;
    const p = s.split('|').map((x) => x.trim());
    if (p.length >= 2) return { cls: p[0] || '', subj: fullSubject(p[1] || ''), room: p.slice(2).join('|').trim() };
    const m = s.match(/^([^·]+?)\s*[·-]\s*([^·]+?)(?:\s*[·-]\s*(.+))?$/);
    return m ? { cls: m[1].trim(), subj: fullSubject(m[2].trim()), room: String(m[3] || '').trim() } : { cls: '', subj: fullSubject(s), room: '' };
  }

  // «Учителя»: ФИО | УРОК | ПН … ПТ, клетка «класс|предмет|кабинет».
  function teacherBase(rows, day) {
    const map = new Map();
    if (!Array.isArray(rows) || !rows.length) return map;
    const hasHeader = site.looksLikeHeader(rows[0], ['фио', 'урок', 'пн', 'понедельник']);
    const hs = hasHeader ? rows[0].map((x) => String(x || '').trim()) : ['ФИО', 'УРОК', 'ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ'];
    const data = hasHeader ? rows.slice(1) : rows;
    const dayIndex = hs.findIndex((h) => h.toUpperCase() === day);
    const teacherIndex = Math.max(0, hs.findIndex((h) => /фио|учитель/i.test(h)));
    const lessonIndex = Math.max(1, hs.findIndex((h) => /урок/i.test(h)));
    data.forEach((r) => {
      const teacher = String(r[teacherIndex] || '').trim(), lesson = Number(String(r[lessonIndex] || '').match(/\d+/)?.[0] || 0);
      if (!teacher || !lesson) return;
      if (!map.has(teacher)) map.set(teacher, new Map());
      const cell = dayIndex >= 0 ? parseBaseCell(r[dayIndex]) : null;
      if (cell) map.get(teacher).set(lesson, { lesson, ...cell, status: 'normal' });
    });
    return map;
  }

  function changeType(status) {
    const s = String(status || '').toLowerCase();
    if (/cancel|отмен/.test(s)) return 'cancelled';
    if (/room|кабин/.test(s)) return 'room-change';
    if (/add|добав/.test(s)) return 'added';
    return 'changed';
  }

  // «Учителя_сайт»: Дата | Учитель | Урок | Класс | Предмет | Кабинет | Статус | было: Класс | Предмет | Кабинет.
  function overlayChanges(map, rows, iso) {
    if (!Array.isArray(rows) || rows.length < 2) return;
    rows.slice(1).filter((r) => normalizeDate(r[0]) === iso && String(r[6] || 'normal') !== 'normal').forEach((r) => {
      const teacher = String(r[1] || '').trim(), lesson = Number(r[2]) || 0;
      if (!teacher || !lesson) return;
      if (!map.has(teacher)) map.set(teacher, new Map());
      const current = map.get(teacher).get(lesson) || null, status = changeType(r[6]);
      const old = { cls: String(r[7] || current?.cls || ''), subj: fullSubject(String(r[8] || current?.subj || '')), room: String(r[9] || current?.room || '') };
      const next = { cls: String(r[3] || current?.cls || ''), subj: fullSubject(String(r[4] || current?.subj || '')), room: String(r[5] || current?.room || '') };
      map.get(teacher).set(lesson, { lesson, status, old, next, cls: next.cls, subj: next.subj, room: next.room });
    });
  }

  function hasRealLesson(x) {
    if (x.status === 'cancelled') return false;
    return Boolean(String(x.cls || '').trim() || String(x.subj || '').trim() || String(x.room || '').trim());
  }

  // Page labels by surname: «А–Д · Е–Ме · Мо–Ч» (two letters where pages meet on one letter).
  function pageLabels(names) {
    const pages = [];
    for (let i = 0; i < names.length; i += ROWS) pages.push([names[i], names[Math.min(i + ROWS, names.length) - 1]]);
    const len = pages.map(() => [1, 1]);
    for (let i = 0; i + 1 < pages.length; i += 1) {
      if (pages[i][1][0].toUpperCase() === pages[i + 1][0][0].toUpperCase()) { len[i][1] = 2; len[i + 1][0] = 2; }
    }
    return pages.map(([a, b], i) => {
      const x = a.slice(0, len[i][0]), y = b.slice(0, len[i][1]);
      return x === y ? x : `${x}–${y}`;
    });
  }

  function rebuild(m = tv.moment(), s = tv.bellState(m)) {
    const iso = m.date.toISOString().slice(0, 10);
    const map = teacherBase(baseRows, DAY_CODES[m.date.getUTCDay()]);
    overlayChanges(map, changeRows, iso);
    const visible = (lesson) => tv.lessonVisible(lesson, s, m);
    const shown = [];
    map.forEach((lessons, teacher) => {
      const items = [...lessons.values()].filter((x) => visible(x.lesson));
      if (items.some(hasRealLesson)) shown.push({ teacher, lessons: new Map(items.map((x) => [x.lesson, x])) });
    });
    shown.sort((a, b) => collator.compare(a.teacher, b.teacher));
    const used = shown.flatMap((x) => [...x.lessons.keys()]);
    const cols = [];
    if (used.length) {
      const first = s.type === 'lesson' ? s.lesson : s.type === 'break' ? s.next : Math.min(...used);
      const last = Math.min(Math.max(first, ...used), first + MAX_COLS - 1);
      for (let n = first; n <= last; n += 1) cols.push(n);
    }
    const names = shown.map((x) => x.teacher);
    const olympiadPages = todaySlide?.olympiadPages(m) || [];
    if (view?.iso !== iso || olympiadPage >= olympiadPages.length) {
      olympiadPage = 0;
      olympiadsShown = false;
    }
    view = { m, s, iso, cols, names, olympiadPages, gridPages: Math.ceil(names.length / ROWS), teachers: new Map(shown.map((x) => [x.teacher, x.lessons])), labels: pageLabels(names), keys: withToday(names, s, m, olympiadPages.length) };
    rotation.setKeys(view.keys);
  }

  /* Markup ---------------------------------------------------------- */

  function headCell(n, s, date) {
    if (s.type === 'lesson' && s.lesson === n) return `<span class="tg-h is-now"><b>${n}</b><em class="tv-pill">сейчас</em></span>`;
    if (s.type === 'break' && s.next === n) return `<span class="tg-h is-next"><b>${n}</b><em class="tv-pill">далее</em></span>`;
    return `<span class="tg-h"><b>${n}</b><small>${esc(window.ScheduleCore.bellStart(n, date))}</small></span>`;
  }

  // A grid cell is ~100 px wide: «109/Мастерские» → «109», «Мастерские» → «Маст.».
  function shortRoom(room) {
    const r = String(room || '').trim();
    if (r.length <= 7) return r;
    const numbers = r.match(/\d+[А-ЯA-Zа-яa-z]?/g);
    return numbers ? numbers.join('/') : `${r.slice(0, 4)}.`;
  }

  function lessonCell(x, n, s) {
    const marks = `${s.type === 'lesson' && s.lesson === n ? ' is-now' : ''}${s.type === 'break' && s.next === n ? ' is-next' : ''}`;
    if (!x) return `<span class="tg-c k-empty${marks}"></span>`;
    const status = x.status || 'normal';
    const cls = (v) => esc(String(v || '').split(/\s*\+\s*/).join('+'));
    const room = (v) => esc(shortRoom(v));
    if (status === 'cancelled') return `<span class="tg-c k-cancelled${marks}"><s data-fit="14">${cls(x.old?.cls) || '—'}</s><small>снят</small></span>`;
    if (status === 'room-change') return `<span class="tg-c k-room-change${marks}"><b data-fit="14">${cls(x.next?.cls)}</b><small data-fit="14">→ ${room(x.next?.room) || '—'}</small></span>`;
    if (status === 'added') return `<span class="tg-c k-added${marks}"><b data-fit="14">+${cls(x.next?.cls)}</b><small data-fit="14">${room(x.next?.room)}</small></span>`;
    if (status === 'changed') return `<span class="tg-c k-changed${marks}"><b data-fit="14">${cls(x.next?.cls)}</b><small data-fit="14">${room(x.next?.room)}</small></span>`;
    return `<span class="tg-c k-normal${marks}"><b data-fit="14">${cls(x.cls)}</b><small data-fit="14">${room(x.room)}</small></span>`;
  }

  function emptyHtml(m, s) {
    const next = site.capitalize(tv.dayLabel(site.nextSchoolDay(m.date)));
    if (s.type === 'off') return `<section class="tv-empty"><h2>Сегодня выходной</h2><p>Следующий учебный день — ${esc(next)}</p></section>`;
    if (!baseRows.length) return '<section class="tv-empty"><h2>Расписание загружается</h2><p>Если экран не обновится, проверьте подключение к сети</p></section>';
    return `<section class="tv-empty"><h2>Уроки на сегодня закончились</h2><p>Следующий учебный день — ${esc(next)}</p></section>`;
  }

  function show(turned) {
    const { m, s, cols } = view;
    const key = rotation.current()[0];
    const stage = document.getElementById('stage');
    stage.classList.toggle('is-today', isToday(key));
    if (isToday(key)) return showToday(turned, m, s);
    setTitle('МОУ СОШ № 20', 'Учительская', '');
    const names = rotation.current().filter((x) => !isPad(x));
    const page = names.length ? Math.floor(view.names.indexOf(names[0]) / ROWS) : 0;
    if (!names.length) {
      board.innerHTML = emptyHtml(m, s);
    } else {
      const rows = names.map((name) => {
        const lessons = view.teachers.get(name);
        return `<div class="tg-row" data-teacher="${esc(name)}"><span class="tg-name"><span data-fit="18">${esc(name)}</span></span>${cols.map((n) => lessonCell(lessons.get(n), n, s)).join('')}</div>`;
      }).join('');
      board.innerHTML = `<section class="tv-card tg" style="--cols:${cols.length}"><div class="tg-head"><span class="tv-corner">Учитель</span>${cols.map((n) => headCell(n, s, m.date)).join('')}</div><div class="tg-rows">${rows}</div></section>`;
    }
    const pages = rotation.pages();
    const started = rotation.sync();
    const gridPages = view.gridPages;
    const nextKey = view.keys[((rotation.page() + 1) % pages) * ROWS];
    const seconds = PERIOD / 1000;
    const text = !names.length ? '' : pages <= 1 ? 'Все учителя на одном экране' : isToday(nextKey) ? `Страница ${page + 1} из ${gridPages} · дальше «Сегодня» через ${seconds} с` : gridPages > 1 ? `Страница ${page + 1} из ${gridPages} · дальше через ${seconds} с` : 'Все учителя на одном экране';
    renderPager(key, text);
    if (turned || started || pages <= 1) tv.restartBar(rotation.currentPeriod(), pages > 1);
    tv.fitWhenReady(board);
  }

  // Grid pages by surname and one «Сегодня» dot for the slide.
  function renderPager(key, text) {
    if (onlyToday) return tv.renderPager([], 0, text);
    const labels = view.labels.concat(view.keys.some(isToday) && view.gridPages ? ['Сегодня'] : []);
    const index = isToday(key) ? labels.length - 1 : Math.floor(view.names.indexOf(key) / ROWS);
    tv.renderPager(labels.length > 1 ? labels : [], Math.max(0, index), text);
  }

  function setTitle(kicker, title, tone) {
    document.getElementById('kicker').textContent = kicker;
    document.getElementById('grade').textContent = title;
    const tile = document.querySelector('.tv-title');
    if (tone) tile?.setAttribute('data-tone', tone); else tile?.removeAttribute?.('data-tone');
  }

  function showToday(turned, m, s) {
    const { olympiadPages, gridPages } = view;
    // A standalone slide gets a timer for its pages. Between grid rounds, advance on each return.
    if (olympiadPages.length) {
      if (turned && olympiadsShown) olympiadPage = (olympiadPage + 1) % olympiadPages.length;
      olympiadsShown = true;
    }
    const { head, html } = todaySlide.render(m, s, { olympiads: olympiadPages[olympiadPage], olympiadPage, olympiadPageCount: olympiadPages.length });
    setTitle(head.kicker, head.title, head.tone);
    board.innerHTML = html;
    const pages = rotation.pages();
    const started = rotation.sync();
    const seconds = todaySlide.period / 1000;
    const next = onlyToday || !gridPages ? 'Следующие мероприятия' : 'Дальше сетка учителей';
    renderPager(rotation.current()[0], pages > 1 ? `${next} через ${seconds} с` : '');
    if (turned || started || pages <= 1) tv.restartBar(rotation.currentPeriod(), pages > 1);
    tv.fitWhenReady(document.getElementById('stage'));
    todaySlide.afterRender(board);
  }

  /* Clock and data -------------------------------------------------- */

  function tick() {
    const m = tv.moment(), s = tv.bellState(m), key = tv.stateKey(m, s);
    tv.renderHeader(m, s);
    tv.fit(document.querySelector('.tv-head'));
    if (lastKey && key !== lastKey && view) {
      lastKey = key;
      rebuild(m, s);
      show(false);
      return;
    }
    lastKey = key;
  }

  async function load() {
    try {
      await Promise.all([site.loadCalendar?.(), window.ScheduleCore.loadBells()]);
      const [b, c] = await Promise.all(SHEETS.map((name) => site.loadSheet(name, { fresh: true, optional: true })));
      baseRows = b || [];
      changeRows = c || [];
    } catch (_) {}
    rebuild();
    show(false);
    tv.renderFreshness(SHEETS);
    loadToday();
  }

  // The «Сегодня» slide is extra: its sources load in the background with time limits, the grid
  // is already on the screen. One load at a time.
  let todayLoading = false;
  function loadToday() {
    if (!todaySlide || todayLoading) return;
    todayLoading = true;
    todaySlide.load({ force: true }).catch(() => {}).then(() => {
      todayLoading = false;
      if (!view) return;
      const before = view.keys.join('|');
      rebuild();
      if (view.keys.join('|') !== before || view.keys.some(isToday)) show(false);
    });
  }

  tv.initStage();
  tick();
  load();
  tv.syncClock().then(tick);
  setInterval(tick, 5000);
  setInterval(load, 60000);
  setInterval(tv.syncClock, 30 * 60 * 1000);
})();
