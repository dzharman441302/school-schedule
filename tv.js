// ТВ в учительской: сетка «учитель × урок» на сегодня во всю ширину экрана.
// По умолчанию все учителя и 12 уроков: на уроке 50 с сетка, 10 с «Сегодня».
// Снятые, добавленные уроки, замены и смена кабинета отмечены цветом; прошедшие уроки приглушены.
// После уроков и в выходной — слайд «Сегодня»; ?slide=today оставляет только этот слайд.
// ?view=paged сохраняет прежний режим на 10 учителей для ТВ, где нужен особенно крупный шрифт.
(() => {
  'use strict';
  const site = window.SchoolSite, tv = window.TvCore;
  if (!site || !tv) return;

  const ROWS = 10, MAX_COLS = 12, PERIOD = 20000, FULL_GRID_MS = 50000, FULL_TODAY_MS = 10000;
  const SHEETS = ['Учителя', 'Учителя_сайт'];
  const names = window.SCHOOL_CONFIG?.googleSheets?.sheets || {};
  const ROOM_SHEETS = [names.schedule || 'Расписание', names.changes || 'Изменения'];
  const TIME_SHEETS = [names.calendar, names.bells || 'Звонки', names.bellDates || 'Звонки_даты'].filter(Boolean);
  // Same catalogue and lesson restrictions as apps-script/Admin.html; no non-teaching ICT rooms.
  const ROOMS = ['106','107','108','109','204','205','206','207','208','209','211','301','303','304','305','306','307','308','309','310','402','404','406','407'];
  const ONLY6 = new Set(['106','108','204','207','208']), ONLY56 = new Set(['107','206']);
  const roomAllowed = (room, lesson) => ONLY6.has(room) ? lesson === 6 : ONLY56.has(room) ? lesson === 5 || lesson === 6 : true;
  const DAY_CODES = ['ВС', 'ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ'];
  const esc = site.escapeHtml;
  const collator = new Intl.Collator('ru', { sensitivity: 'base' });
  const fullSubject = (v) => (window.SchoolSubjects?.expandSubject ? window.SchoolSubjects.expandSubject(v) : String(v ?? ''));
  const board = document.getElementById('board');

  let baseRows = [], changeRows = [], studentRows = [], studentChanges = [], view = null, lastKey = '', loaded = false, loading = false;
  const TODAY_KEY = 'today';
  const isToday = (key) => String(key || '').startsWith(TODAY_KEY);
  const params = new URLSearchParams(location.search);
  const onlyToday = params.get('slide') === 'today';
  const fullMode = !onlyToday && params.get('view') !== 'paged';
  const todaySlide = window.TvToday ? window.TvToday.create({ audience: 'teachers' }) : null;
  let olympiadPage = 0, olympiadsShown = false;
  let todayReady = false, fullLesson = '', fullPhase = 'grid', fullTimer = null, fullDeadline = 0, fullBarChanged = false;

  function stopFullRotation() {
    if (fullTimer !== null) clearTimeout(fullTimer);
    fullTimer = null;
    fullDeadline = 0;
    fullLesson = '';
    fullPhase = 'grid';
    fullBarChanged = true;
  }

  function fullTodayContent(m, s) {
    if (!todayReady || !todaySlide?.available(m)) return false;
    const pages = todaySlide.olympiadPages(m);
    // Teacher Today is nominally always available. Require at least one real
    // display block, rather than replacing the schedule with an empty slide.
    const extra = { olympiads: pages[olympiadPage], olympiadPage, olympiadPageCount: pages.length };
    return /class="(?:td-card|td-ticker)\b|class="td-middle\b/.test(todaySlide.render(m,s,extra).html);
  }

  function syncFullRotation(m,s) {
    if (s.type !== 'lesson' || !fullTodayContent(m,s)) {
      if (fullLesson || fullTimer !== null) stopFullRotation();
      return;
    }
    const key = tv.stateKey(m,s);
    if (key === fullLesson && fullTimer !== null) return;
    stopFullRotation();
    fullLesson = key;
    startFullPhase('grid');
  }

  function startFullPhase(phase) {
    fullPhase = phase;
    const duration = phase === 'today' ? FULL_TODAY_MS : FULL_GRID_MS;
    fullDeadline = Date.now() + duration;
    fullBarChanged = true;
    fullTimer = setTimeout(() => {
      fullTimer = null;
      const m = tv.moment(), s = tv.bellState(m);
      if (tv.stateKey(m,s) !== fullLesson || !fullTodayContent(m,s)) {
        stopFullRotation();
        rebuild(m,s);
        lastKey = tv.stateKey(m,s);
        tv.renderHeader(m,s);
        show(false);
        return;
      }
      startFullPhase(phase === 'today' ? 'grid' : 'today');
      rebuild(m,s);
      show(fullPhase === 'today');
    }, duration);
  }

  function fullFooterText() {
    const seconds = Math.max(0, Math.ceil((fullDeadline - Date.now())/1000));
    if (!view.names.length && fullPhase === 'grid') return fullTimer === null ? '' : 'Мероприятия через ' + seconds + ' с';
    return fullPhase === 'today' ? `Расписание через ${seconds} с` :
      `Вся сетка · ${view.names.length} ${window.ScheduleCore.plural(view.names.length,'учитель','учителя','учителей')} · 12 уроков${fullTimer !== null ? ` · Мероприятия через ${seconds} с` : ''}`;
  }

  function fullFooter() {
    document.getElementById('next-text').textContent = fullFooterText();
    if (fullBarChanged || fullTimer === null) {
      tv.restartBar(Math.max(0, fullDeadline-Date.now()),fullTimer !== null);
      fullBarChanged = false;
    }
  }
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
    const p = s.split(/\r?\n|\|/).map((x) => x.trim());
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
    if (/cancel|отмен|снят/.test(s)) return 'cancelled';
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

  /* Availability: all assignments, not just the current page. */
  const lessonClasses = (value) => String(value || '').split(/\s*\+\s*/).map(site.normalizeClass).filter(Boolean);
  const isWindow = (v) => /^\s*окно\s*$/i.test(String(v || ''));
  const isActive = (item) => item && item.status !== 'cancelled' && !isWindow(item.cls) && !isWindow(item.subj) &&
    Boolean(item.cls || item.subj || item.room);
  const slot = (teacher) => site.normalize(teacher);

  function roomTokens(value) {
    const raw = String(value || '').trim();
    if (!raw || /^[-—–?]+$/.test(raw)) return { known: false, numbers: [] };
    const tokens = raw.split(/[\/,;|\n]+/).flatMap((part) => {
      const t = part.trim().replace(/^каб(?:инет)?\.?\s*/i, '');
      return /^\d{3}(?:\s+\d{3})+$/.test(t) ? t.split(/\s+/) : [t];
    }).filter(Boolean);
    const numbers = tokens.filter((t) => /^\d{3}$/.test(t));
    const named = /^(?:(?:спортивный|актовый|спорт)\s*зал|зал|спортзал|мастерские|мастерская|стадион|бассейн)$/i;
    return { known: Boolean(tokens.length) && tokens.every((t) => /^\d{3}$/.test(t) || named.test(t)), numbers };
  }
  // An unspecified physical-education venue is not one of the listed teaching rooms.
  const nonClassroom = (subject) => /^физическая культура$/i.test(fullSubject(subject));

  function readTeacherSlots(rows, day, lesson) {
    const out = new Map(), hasHeader = site.looksLikeHeader(rows[0] || [], ['фио', 'урок', 'пн', 'понедельник']);
    const hs = hasHeader ? rows[0].map(site.normalize) : ['фио','урок','пн','вт','ср','чт','пт'];
    const days = {ПН:'понедельник', ВТ:'вторник', СР:'среда', ЧТ:'четверг', ПТ:'пятница'};
    const di = hs.findIndex((h) => h === site.normalize(day) || h === days[day]);
    const ti = Math.max(0, hs.findIndex((h) => /фио|учитель/.test(h))), li = Math.max(1, hs.findIndex((h) => /урок/.test(h)));
    if (di < 0) return null;
    for (const row of hasHeader ? rows.slice(1) : rows) {
      const teacherName = String(row[ti] || '').trim(), teacher = slot(teacherName), n = Number(String(row[li] || '').match(/\d+/)?.[0] || 0);
      if (!teacher || n !== lesson) continue;
      const item = parseBaseCell(row[di]);
      if (!out.has(teacher)) out.set(teacher, []);
      if (item) out.get(teacher).push({...item, teacher: teacherName, status: 'normal', published: false});
    }
    return out;
  }

  function publishedSlots(rows, iso, lesson) {
    const out = new Map();
    for (const row of rows.slice(1)) {
      if (normalizeDate(row[0]) !== iso || Number(row[2]) !== lesson || !slot(row[1])) continue;
      const teacher = slot(row[1]), rawStatus = String(row[6] || 'normal').trim().toLowerCase();
      const entry = {
        teacher: String(row[1] || '').trim(),
        cls: String(row[3] || '').trim(), subj: fullSubject(row[4]), room: String(row[5] || '').trim(),
        oldCls: String(row[7] || '').trim(), oldSubj: fullSubject(row[8]), oldRoom: String(row[9] || '').trim(),
        status: rawStatus === 'normal' ? 'normal' : changeType(rawStatus), published: true
      };
      if (!out.has(teacher)) out.set(teacher, []);
      out.get(teacher).push(entry);
    }
    return out;
  }

  // Publication stores normal, empty and changed slots. Keep separate simultaneous
  // assignments in legacy base or partial snapshots rather than lose their rooms.
  function effectiveTeacherSlots(base, published) {
    const entries = [];
    for (const teacher of new Set([...base.keys(), ...published.keys()])) {
      const previous = base.get(teacher) || [], next = published.get(teacher);
      if (!next) { entries.push(...previous); continue; }
      entries.push(...next);
      if (previous.length <= next.length) continue;
      const remaining = previous.slice();
      for (const item of next) {
        const oldClasses = lessonClasses(item.oldCls || (item.status === 'normal' && item.cls) || '');
        const oldRoom = item.oldRoom || (item.status === 'normal' && item.room) || '';
        const i = remaining.findIndex((p) => oldClasses.length && lessonClasses(p.cls).some((c) => oldClasses.includes(c)) &&
          (!oldRoom || roomTokens(p.room).numbers.join('|') === roomTokens(oldRoom).numbers.join('|')));
        if (i >= 0) remaining.splice(i, 1);
      }
      entries.push(...remaining);
    }
    return entries;
  }

  function availability(m, s) {
    const lesson = s.type === 'lesson' ? s.lesson : s.type === 'break' ? s.next : 0;
    if (!lesson) return null;
    const label = `${s.type === 'break' ? 'Далее · ' : ''}${lesson}-й урок · ${window.ScheduleCore.bellRange(lesson, m.date)}`;
    const status = (state, message) => ({state, label, message, rooms: []});
    if (!loaded) return status('waiting', 'Загружаем данные…');
    const unavailable = [...SHEETS, ...ROOM_SHEETS].some((name) => {
      const meta = site.getSheetMeta(name);
      return !meta || meta.stale || ['stale','error','missing'].includes(meta.source) || Date.now() - meta.savedAt > 150000;
    }) || TIME_SHEETS.some((name) => {
      const meta = site.getSheetMeta(name);
      return meta && (meta.stale || ['stale','error'].includes(meta.source));
    });
    if (unavailable || baseRows.length < 2 || !changeRows.length || studentRows.length < 2 || !studentChanges.length) {
      return status('waiting', 'Не удалось проверить занятость');
    }
    const iso = m.date.toISOString().slice(0, 10), day = DAY_CODES[m.date.getUTCDay()];
    const base = readTeacherSlots(baseRows, day, lesson);
    if (!base) return status('waiting', 'Нет расписания на этот день');
    const published = publishedSlots(changeRows, iso, lesson);
    const teacherEntries = effectiveTeacherSlots(base, published);
    const core = window.ScheduleCore, studentEntries = new Map();
    const allClasses = new Set([...core.deriveClasses(studentRows), ...core.changeRowsFor(studentChanges, m.date).map((item) => item.className)]);
    for (const cls of allClasses) {
      const item = core.actualDay(studentRows, studentChanges, m.date, cls).find((x) => x.lesson === lesson);
      if (item) studentEntries.set(cls, item);
    }
    const occupied = new Set();
    const publishedClasses = new Set(teacherEntries.filter((e) => e.published).flatMap((e) => [...lessonClasses(e.cls), ...lessonClasses(e.oldCls)]));
    const checkedAssignments = new Map();
    const check = (classes, subject) => classes.forEach((cls) => {
      const key = cls + '|' + site.normalize(subject);
      checkedAssignments.set(key, (checkedAssignments.get(key) || 0) + 1);
    });
    let ambiguous = false, hasLessons = false;
    const add = (value) => {
      const parsed = roomTokens(value);
      parsed.numbers.forEach((room) => occupied.add(room));
      return parsed.known;
    };

    for (const entry of teacherEntries.filter(isActive)) {
      const classes = lessonClasses(entry.cls);
      // A class-level legacy change supersedes its unmodified teacher-base slot.
      const applicable = entry.published ? classes : classes.filter((cls) => {
        const current = studentEntries.get(cls);
        return !current || current.type === 'normal' || publishedClasses.has(cls);
      });
      if (classes.length && !applicable.length) continue;
      hasLessons = true;
      if (add(entry.room) || nonClassroom(entry.subj)) {
        check(applicable, entry.subj);
        continue;
      }
      const fallback = applicable.length > 0 && applicable.every((cls) => {
        const item = studentEntries.get(cls);
        if (!item || item.type === 'cancelled') return false;
        const value = item.newLesson;
        const parts = value?.parts?.length ? value.parts : [value];
        const matching = parts.filter((p) => p && (!entry.subj || site.normalize(p.subject) === site.normalize(entry.subj)));
        return matching.length > 0 && matching.every((p) => add(p.room) || nonClassroom(p.subject));
      });
      if (fallback) check(applicable, entry.subj); else ambiguous = true;
    }

    // Include effective class rooms when there is no teacher publication for that
    // class, including split groups and classes beyond the current TV page.
    for (const [cls, item] of studentEntries) {
      if (item.type === 'cancelled' || (item.type === 'normal' && publishedClasses.has(cls))) continue;
      const value = item.newLesson;
      if (!value || isWindow(value.subject)) continue;
      hasLessons = true;
      const parts = value.parts?.length ? value.parts : [value];
      for (const part of parts) {
        if (!part || isWindow(part.subject)) continue;
        const subject = site.normalize(part.subject);
        const matchingParts = parts.filter((p) => p && site.normalize(p.subject) === subject).length;
        if (!add(part.room) && !nonClassroom(part.subject) && (checkedAssignments.get(cls + '|' + subject) || 0) < matchingParts) ambiguous = true;
      }
    }
    if (ambiguous) return status('waiting', 'Есть уроки без уточнённого кабинета');
    if (!hasLessons) return status('waiting', 'На этот урок нет занятий');
    return {state: 'ready', label, rooms: ROOMS.filter((room) => roomAllowed(room, lesson) && !occupied.has(room))};
  }

  function showRooms(m, s) {
    const panel = document.getElementById('free-rooms'), stage = document.getElementById('stage');
    const result = availability(m, s);
    panel.hidden = !result;
    stage.classList.toggle('has-room-board', Boolean(result));
    if (!result) return;
    const {state, label, message, rooms} = result;
    const ready = state === 'ready';
    const groups = new Map();
    rooms.forEach((room) => {
      const floor = room[0];
      if (!groups.has(floor)) groups.set(floor, []);
      groups.get(floor).push(room);
    });
    const details = rooms.length ? [...groups].map(([floor, numbers]) => `<div class="tv-room-floor" style="--room-n:${numbers.length}"><span>${floor} этаж</span><div class="tv-room-cells">${numbers.map((room) => `<b class="tv-room-chip">${room}</b>`).join('')}</div></div>`).join('') :
      `<p class="tv-room-message">${esc(message || 'Свободных кабинетов нет')}</p>`;
    panel.classList.toggle('is-unverified', !ready);
    panel.classList.toggle('is-dense', rooms.length > (view?.fullGrid ? 11 : 13));
    panel.classList.toggle('is-packed', rooms.length > 17);
    const html = `<div class="tv-room-intro"><h2><i aria-hidden="true">${ready ? '✓' : '·'}</i>Свободные кабинеты</h2><strong>${esc(label)}</strong><p>По расписанию с изменениями${ready ? ` <span class="tv-room-count">${rooms.length} свободно</span>` : ''}</p></div><div class="tv-room-groups">${details}</div>`;
    if (panel.innerHTML !== html) panel.innerHTML = html;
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

  // Read every effective teacher × lesson slot, including cancellations and
  // duplicate/split-group assignments. The teacher map groups name variants
  // but stores an array, so simultaneous classes are never overwritten.
  const dayLessons = Array.from({ length: MAX_COLS }, (_, i) => i + 1);
  const hasAssignment = (entry) => entry.status === 'cancelled'
    ? Boolean(entry.oldCls || entry.oldRoom || entry.oldSubj || entry.cls || entry.subj || entry.room)
    : isActive(entry);

  function gridEntries(base, published) {
    const entries = [];
    for (const teacher of new Set([...base.keys(), ...published.keys()])) {
      const previous = (base.get(teacher) || []).slice(), next = published.get(teacher);
      if (!next) { entries.push(...previous); continue; }
      // A published empty normal row is authoritative, not a missing change.
      if (next.length === 1 && next[0].status === 'normal' && !hasAssignment(next[0])) continue;
      const remaining = previous.slice();
      for (const item of next) {
        const oldClasses = lessonClasses(item.oldCls || item.cls);
        const oldRoom = item.oldRoom || (item.status === 'normal' ? item.room : '');
        const matching = remaining.findIndex((p) => oldClasses.length &&
          lessonClasses(p.cls).some((c) => oldClasses.includes(c)) &&
          (!oldRoom || String(p.room).replace(/\s/g,'') === String(oldRoom).replace(/\s/g,'')));
        // A single changed/cancelled published record replaces the single base
        // assignment even if a legacy record omitted the old class or room.
        const index = matching >= 0 ? matching :
          item.status !== 'added' && remaining.length === 1 && previous.length === 1 ? 0 : -1;
        const old = index >= 0 ? remaining.splice(index, 1)[0] : null;
        entries.push(item.status === 'cancelled' && old
          ? {...item, oldCls: item.oldCls || old.cls, oldRoom: item.oldRoom || old.room, oldSubj: item.oldSubj || old.subj}
          : item);
      }
      // A partial publication may have changed just one of several records for
      // the same teacher and time. Retain the unmatched active groups.
      entries.push(...remaining);
    }
    return entries;
  }

  function fullDayTeachers(m) {
    const iso = m.date.toISOString().slice(0, 10), day = DAY_CODES[m.date.getUTCDay()];
    const map = new Map();
    for (const n of dayLessons) {
      const base = readTeacherSlots(baseRows, day, n) || new Map();
      const published = publishedSlots(changeRows, iso, n);
      for (const entry of gridEntries(base, published).filter(hasAssignment)) {
        const key = slot(entry.teacher);
        if (!key) continue;
        if (!map.has(key)) map.set(key, {teacher: entry.teacher, lessons: new Map()});
        const list = map.get(key).lessons;
        if (!list.has(n)) list.set(n, []);
        // Repeated identical rows in a published sheet should not duplicate
        // a class; distinguish different rooms, subjects or change statuses.
        const signature = (x) => [x.cls,x.subj,x.room,x.status,x.oldCls,x.oldRoom,x.oldSubj].join('|');
        if (!list.get(n).some((x) => signature(x) === signature(entry))) list.get(n).push(entry);
      }
    }
    return [...map.values()].sort((a,b) => collator.compare(a.teacher,b.teacher));
  }

  // В полной сетке берём все назначения за дату, включая прошедшие
  // и параллельные группы. Свободный день сам по себе ничего не означает.
  const stageRoot = document.getElementById('stage');
  const absentBox = document.getElementById('absences');
  const absentList = document.getElementById('absent-list');

  function classifyDay(teachers) {
    const absent = [], active = [];
    for (const teacher of teachers) {
      const entries = [...teacher.lessons.values()].flat();
      if (entries.length && entries.every(x => x.status === 'cancelled') &&
          entries.some(x => !isWindow(x.oldCls || x.cls) && !isWindow(x.oldSubj || x.subj))) {
        absent.push(teacher.teacher);
      } else active.push(teacher);
    }
    return {absent, active};
  }

  function showAbsences(names) {
    absentBox.hidden = !names.length;
    stageRoot.classList.toggle('has-absences', names.length > 0);
    stageRoot.classList.toggle('many-absences', names.length > 3);
    document.getElementById('absent-total').textContent = names.length;
    absentList.innerHTML = names.map(name => '<b data-fit="12">' + esc(name) + '</b>').join('');
  }

  function rebuildFull(m,s) {
    const day = fullDayTeachers(m);
    if (!day.length) return false;
    const verified = baseRows.length > 1 && changeRows.length && SHEETS.every(name => {
      const meta = site.getSheetMeta(name);
      return meta && !meta.stale && !['stale','error','missing'].includes(meta.source) && Date.now() - meta.savedAt <= 150000;
    });
    const {absent, active:teachers} = verified ? classifyDay(day) : {absent:[], active:day};
    const iso = m.date.toISOString().slice(0,10), names = teachers.map((x) => x.teacher);
    const olympiadPages = todaySlide?.olympiadPages(m) || [];
    if (view?.iso !== iso || olympiadPage >= olympiadPages.length) {
      olympiadPage = 0;
      olympiadsShown = false;
    }
    view = {m,s,iso,absent,fullGrid:true,cols:dayLessons,names,teachers:new Map(teachers.map((x) => [x.teacher,x.lessons])),keys:['full-grid'],olympiadPages};
    rotation.setKeys(view.keys);
    rotation.sync(); // legacy page timer is off in full mode
    syncFullRotation(m,s);
    return true;
  }

  function lessonMark(n,s) {
    if (s.type === 'lesson') return n === s.lesson ? ' is-now' : n < s.lesson ? ' is-past' : '';
    if (s.type === 'break') return n === s.next ? ' is-next' : n < s.next ? ' is-past' : '';
    return '';
  }

  const compactClass = (v) => String(v || '').split(/\s*\+\s*/).join('+');
  const compactRoom = (v) => String(v || '').trim().replace(/Мастерские/gi,'Маст.').replace(/Мастерская/gi,'Маст.').replace(/спортивный зал/gi,'спортзал').replace(/актовый зал/gi,'акт. зал').replace(/\s*\/\s*/g,'/');

  function fullEntry(item) {
    const status = item.status || 'normal';
    if (status === 'cancelled') return `<span class="tg-entry e-cancelled"><s>${esc(compactClass(item.oldCls || item.cls) || '—')}</s><small> · снят</small></span>`;
    const cls = (status === 'added' ? '+' : status === 'changed' ? '↻ ' : '') + (compactClass(item.cls) || '—');
    const room = compactRoom(item.room);
    const detail = status === 'room-change' ? `→${room || '—'}` : room;
    return `<span class="tg-entry e-${status}"><b>${esc(cls)}</b>${detail ? `<small> · ${esc(detail)}</small>` : ''}</span>`;
  }

  function fullCell(items,n,s) {
    const marks = lessonMark(n,s);
    if (!items?.length) return `<span class="tg-c k-empty${marks}" data-lesson="${n}"></span>`;
    const statuses = [...new Set(items.map((x) => x.status || 'normal'))];
    const state = statuses.length === 1 ? statuses[0] : 'mixed';
    const title = items.map((x) => x.status === 'cancelled' ? [x.oldCls || x.cls,x.oldSubj || x.subj,x.oldRoom || x.room,'снят'].filter(Boolean).join(' · ') :
      [x.cls,x.subj,x.room].filter(Boolean).join(' · ')).join(' / ');
    return `<span class="tg-c k-${state}${marks}" data-lesson="${n}" title="${esc(title)}"><span class="tg-cell-line" data-fit="6">${items.map(fullEntry).join('<span class="tg-group-sep"> / </span>')}</span></span>`;
  }

  function fullHead(n,s,date) {
    const mark = lessonMark(n,s);
    if (mark === ' is-now' || mark === ' is-next') return `<span class="tg-h${mark}" data-lesson="${n}"><b>${n}</b><em class="tv-pill">${mark === ' is-now' ? 'сейчас' : 'далее'}</em></span>`;
    return `<span class="tg-h${mark}" data-lesson="${n}"><b>${n}</b><small>${esc(window.ScheduleCore.bellStart(n,date))}</small></span>`;
  }

  function showFull(m,s) {
    setTitle('МОУ СОШ № 20','Учительская','');
    const { names, cols } = view;
    if (!names.length) {
      board.innerHTML = '<section class="tv-empty"><h2>Все уроки на сегодня сняты</h2></section>';
      tv.renderPager([],0,'');
      fullFooter();
      tv.fitWhenReady(stageRoot);
      return;
    }
    // Сцена 1920 × 1080. Подбираем размер после разметки верхних плашек.
    const gap = names.length > 50 ? 1 : names.length > 36 ? 2 : names.length > 24 ? 3 : 5;
    const available = (board.clientHeight || 850) - 48 - gap * 2;
    const rowHeight = (available + gap) / names.length - gap;
    const font = Math.max(6, Math.min(25, Math.floor(rowHeight / 1.09)));
    const rows = names.map((name) => {
      const lessons = view.teachers.get(name);
      return `<div class="tg-row" data-teacher="${esc(name)}"><span class="tg-name"><span data-fit="6">${esc(name)}</span></span>${cols.map((n) => fullCell(lessons.get(n),n,s)).join('')}</div>`;
    }).join('');
    board.innerHTML = `<section class="tv-card tg tg-full" style="--cols:12;--rows:${names.length};--row-font:${font}px;--row-gap:${gap}px"><div class="tg-head"><span class="tv-corner">Учитель</span>${cols.map((n) => fullHead(n,s,m.date)).join('')}</div><div class="tg-rows">${rows}</div></section>`;
    rotation.sync();
    tv.renderPager([],0,`Вся сетка · ${names.length} ${window.ScheduleCore.plural(names.length,'учитель','учителя','учителей')} · 12 уроков`);
    document.getElementById('pager').innerHTML = '<span class="tg-legend l-cancelled">снят</span><span class="tg-legend l-room">→ кабинет</span><span class="tg-legend l-changed">↻ замена</span><span class="tg-legend l-added">+ добавлен</span>';
    fullFooter();
    tv.fitWhenReady(document.getElementById('stage'));
  }

  function rebuild(m = tv.moment(), s = tv.bellState(m)) {
    if (fullMode && m.schoolDay && ['before','lesson','break'].includes(s.type) && rebuildFull(m,s)) return;
    stopFullRotation();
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
    if (!baseRows.length) return loaded && fullMode
      ? '<section class="tv-empty"><h2>Не удалось загрузить расписание</h2><p>Проверьте подключение к сети. Обновляем данные каждую минуту.</p></section>'
      : '<section class="tv-empty"><h2>Расписание загружается</h2><p>Если экран не обновится, проверьте подключение к сети</p></section>';
    return `<section class="tv-empty"><h2>Уроки на сегодня закончились</h2><p>Следующий учебный день — ${esc(next)}</p></section>`;
  }

  function show(turned) {
    const { m, s, cols } = view;
    const key = rotation.current()[0];
    const stage = document.getElementById('stage');
    const fullToday = view.fullGrid && fullPhase === 'today';
    stage.classList.toggle('is-full-grid', Boolean(view.fullGrid) && !fullToday);
    stage.classList.toggle('is-today', fullToday || isToday(key));
    showRooms(m, s);
    showAbsences(view.fullGrid && !fullToday ? view.absent : []);
    if (fullToday) return showToday(turned,m,s);
    if (view.fullGrid) return showFull(m,s);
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
    if (view.fullGrid) {
      tv.renderPager([],0,'');
      fullFooter();
      tv.fitWhenReady(document.getElementById('stage'));
      todaySlide.afterRender(board);
      return;
    }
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
    showRooms(m, s);
    if (view?.fullGrid && fullTimer !== null) document.getElementById('next-text').textContent = fullFooterText();
  }

  async function load() {
    if (loading) return;
    loading = true;
    try {
      await Promise.all([site.loadCalendar?.({ force: true }), window.ScheduleCore.loadBells({ force: true })]);
      const [b, c, sr, sc] = await Promise.all([...SHEETS, ...ROOM_SHEETS].map((name) => site.loadSheet(name, { fresh: true, optional: true })));
      baseRows = b || [];
      changeRows = c || [];
      studentRows = sr || [];
      studentChanges = sc || [];
    } catch (_) {}
    loaded = true;
    loading = false;
    const m = tv.moment(), s = tv.bellState(m);
    // Bell tables can change at a minute refresh, before the next 5-second tick.
    tv.renderHeader(m, s);
    lastKey = tv.stateKey(m, s);
    rebuild(m, s);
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
    todaySlide.load({ force: true }).then(() => { todayReady = true; }).catch(() => {}).then(() => {
      todayLoading = false;
      if (!view) return;
      const before = view.keys.join('|');
      rebuild();
      if (view.fullGrid || view.keys.join('|') !== before || view.keys.some(isToday)) show(false);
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
