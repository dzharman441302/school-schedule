(() => {
  'use strict';
  const site = window.SchoolSite;
  const core = window.ScheduleCore;
  const config = window.SCHOOL_CONFIG || {};
  if (!site) return;

  const PUBLIC_SHEET = 'Учителя_сайт', BASE_TEACHERS = 'Учителя', SCHEDULE = config.googleSheets?.sheets?.schedule || 'Расписание';
  const SETTINGS_SHEET = config.googleSheets?.sheets?.siteSettings || 'Настройки_сайта';
  // All the sheets of this page go to Google in one request, before the page asks for them one by one.
  site.preloadSheets?.([PUBLIC_SHEET, BASE_TEACHERS, SCHEDULE, SETTINGS_SHEET]);
  const DAY_CODES = ['ВС', 'ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ'];
  const DAY_NAMES = { ПН: 'Понедельник', ВТ: 'Вторник', СР: 'Среда', ЧТ: 'Четверг', ПТ: 'Пятница', СБ: 'Суббота', ВС: 'Воскресенье' };
  // Bell times of the shown date (shortened days included) from schedule-core.js.
  const timesFor = (iso) => Array.from({ length: 12 }, (_, i) => core.bellRange(i + 1, dateOf(iso)));
  const STORE_TEACHER = 'school20:myTeacher';
  const STORE_DEVICE = 'school20:staffDevice';
  const state = {
    publicRows: [], teacherRows: [], scheduleRows: [], teachers: [], days: new Map(),
    date: '', dateNote: '', week: false, teacher: '', pinned: '', open: '', expanded: new Set(),
    shift: 0, manualShift: false, search: '', onlyChanged: false, summary: false, mine: false
  };
  const $ = (s) => document.querySelector(s), esc = site.escapeHtml;
  const normalizeClass = (v) => stripWindow(v).split(/\s*\+\s*/).map(site.normalizeClass).filter(Boolean).join(' + ');
  const fullSubject = (v, cls) => (window.SchoolSubjects?.expandSubject ? window.SchoolSubjects.expandSubject(v, cls) : String(v ?? ''));
  const stripWindow = (v) => (/^\s*окно\s*$/i.test(String(v || '')) ? '' : String(v || ''));
  const ruDate = (iso) => { const [y, m, d] = iso.split('-'); return `${d}.${m}.${y}`; };
  const isoOf = (date) => date.toISOString().slice(0, 10);
  const dateOf = (iso) => new Date(`${iso}T12:00:00Z`);
  const todayIso = () => isoOf(site.getSchoolToday());
  const nextSchoolIso = (iso) => isoOf(site.nextSchoolDay(dateOf(iso)));
  const statusEl = $('[data-status]');

  function setStatus(text, type = '') { if (!statusEl) return; statusEl.textContent = text; statusEl.className = type; }
  function dateCode(iso) { return DAY_CODES[dateOf(iso).getUTCDay()]; }
  function normalizeDate(v) { const s = String(v || '').trim(); let m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : ''; }
  function parseStudent(text, cls) { return window.SchoolSubjects?.parseLesson ? window.SchoolSubjects.parseLesson(text, cls) : { subject: fullSubject(text), room: '' }; }
  function parseTeacherCell(value) { const s = String(value || '').trim(); if (!s) return { className: '', subject: '', room: '' }; const p = s.split(/\r?\n|\s*\|\s*/).map((x) => x.trim()).filter(Boolean); return p.length >= 2 ? { className: normalizeClass(p[0]), subject: fullSubject(p[1] || '', p[0]), room: p[2] || '' } : { className: normalizeClass(s), subject: '', room: '' }; }
  function headerIndex(headers, names, fallback = -1) { return site.findHeaderIndex(headers, names, fallback); }
  function teacherOrderFromBase() { if (!state.teacherRows.length) return []; const h = state.teacherRows[0], d = state.teacherRows.slice(1), ix = headerIndex(h, ['ФИО', 'Учитель'], 0), out = []; d.forEach((r) => { const t = String(r[ix] || '').trim(); if (t && !out.includes(t)) out.push(t); }); return out; }

  function publicCellsForDate(iso = state.date) {
    if (!state.publicRows.length) return [];
    const h = state.publicRows[0], d = state.publicRows.slice(1);
    const ix = { date: headerIndex(h, ['Дата'], 0), teacher: headerIndex(h, ['Учитель'], 1), lesson: headerIndex(h, ['Урок'], 2), cls: headerIndex(h, ['Класс'], 3), subject: headerIndex(h, ['Предмет'], 4), room: headerIndex(h, ['Кабинет'], 5), status: headerIndex(h, ['Статус'], 6), oldClass: headerIndex(h, ['Было_класс'], 7), oldSubject: headerIndex(h, ['Было_предмет'], 8), oldRoom: headerIndex(h, ['Было_кабинет'], 9), note: headerIndex(h, ['Примечание'], 10) };
    return d.filter((r) => normalizeDate(r[ix.date]) === iso).map((r) => ({ teacher: String(r[ix.teacher] || '').trim(), lesson: Number(r[ix.lesson]) || 0, className: normalizeClass(r[ix.cls]), subject: fullSubject(r[ix.subject], r[ix.cls]), room: String(r[ix.room] || '').trim(), status: String(r[ix.status] || 'normal').trim() || 'normal', oldClass: normalizeClass(r[ix.oldClass]), oldSubject: fullSubject(r[ix.oldSubject], r[ix.oldClass]), oldRoom: String(r[ix.oldRoom] || '').trim(), note: String(r[ix.note] || '').trim() })).filter((x) => x.teacher && x.lesson >= 1 && x.lesson <= 12);
  }

  function baseCells(iso = state.date) {
    if (!state.teacherRows.length) return [];
    const th = state.teacherRows[0], td = state.teacherRows.slice(1), code = dateCode(iso);
    if (!site.isSchoolDay(dateOf(iso))) return [];
    const teacherIx = headerIndex(th, ['ФИО', 'Учитель'], 0), lessonIx = headerIndex(th, ['УРОК', 'Урок'], 1), dayIx = th.map((x) => String(x || '').trim().toUpperCase()).indexOf(code);
    const scheduleMap = {};
    if (state.scheduleRows.length) {
      const sh = state.scheduleRows[0], sd = state.scheduleRows.slice(1), ci = headerIndex(sh, ['Класс'], 0), li = headerIndex(sh, ['Урок'], 1), di = sh.map((x) => String(x || '').trim().toUpperCase()).indexOf(code);
      if (di >= 0) sd.forEach((r) => { const cls = normalizeClass(r[ci]), l = Number(r[li]) || 0; if (cls && l) scheduleMap[`${cls}|${l}`] = String(r[di] || '').trim(); });
    }
    return td.map((r) => {
      const teacher = String(r[teacherIx] || '').trim(), lesson = Number(r[lessonIx]) || 0;
      if (!teacher || lesson < 1 || lesson > 12 || dayIx < 0) return null;
      const tc = parseTeacherCell(r[dayIx]), sp = parseStudent(scheduleMap[`${tc.className}|${lesson}`] || '', tc.className);
      return { teacher, lesson, className: tc.className, subject: tc.subject || sp.subject, room: tc.room || sp.room, status: 'normal', oldClass: '', oldSubject: '', oldRoom: '', note: '' };
    }).filter(Boolean);
  }

  function relationMap(cells) {
    const split = (v) => String(v || '').split(/\s*\+\s*/).filter(Boolean), removed = new Map(), added = new Map();
    const put = (m, k, t) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(t); };
    cells.forEach((c) => { const old = split(c.oldClass), next = split(c.className); old.filter((cls) => !next.includes(cls)).forEach((cls) => put(removed, `${cls}|${c.lesson}`, c.teacher)); next.filter((cls) => !old.includes(cls) && c.status !== 'normal').forEach((cls) => put(added, `${cls}|${c.lesson}`, c.teacher)); });
    const out = new Map();
    cells.forEach((c) => {
      // Another subgroup of the same class may have changed teachers.
      // Only pair the classes this particular teacher actually gained or lost.
      const old = split(c.oldClass), next = split(c.className), from = new Set(), to = new Set();
      if (['normal', 'room', 'room-change'].includes(c.status)) return;
      next.filter((cls) => !old.includes(cls)).forEach((cls) => (removed.get(`${cls}|${c.lesson}`) || []).forEach((t) => { if (t !== c.teacher) from.add(t); }));
      old.filter((cls) => !next.includes(cls)).forEach((cls) => (added.get(`${cls}|${c.lesson}`) || []).forEach((t) => { if (t !== c.teacher) to.add(t); }));
      const labels = [];
      if (from.size) labels.push(`← ${[...from].join(', ')}`);
      if (to.size) labels.push(`→ ${[...to].join(', ')}`);
      if (labels.length) out.set(`${c.teacher}|${c.lesson}`, labels.join(' · '));
    });
    return out;
  }
  const changeLabels = { cancelled: 'Отменён', added: 'Добавлен урок', changed: 'Изменён', room: 'Новый кабинет', 'room-change': 'Новый кабинет' };
  const counted = (n, ...words) => `${n} ${core.plural(n, ...words)}`;

  function changeDetail(c) {
    const describe = (cls, subject, room) => [cls, stripWindow(subject), room && `каб. ${room}`].filter(Boolean).join(' · ');
    const old = describe(c.oldClass, c.oldSubject, c.oldRoom);
    const next = describe(c.className, c.subject, c.room);
    if (c.status === 'cancelled') return old || next;
    if (c.status === 'added') return next;
    if ((c.status === 'room' || c.status === 'room-change') && c.oldRoom && c.room) {
      return [c.className, `каб. ${c.oldRoom} → ${c.room}`].filter(Boolean).join(' · ');
    }
    return old && old !== next ? `${old} → ${next}` : next;
  }

  const taught = (c) => c && c.status !== 'cancelled' && c.className;
  const shown = (c) => c.className || c.oldClass || c.status !== 'normal';
  const emptyCell = (teacher, lesson) => ({ teacher, lesson, className: '', subject: '', room: '', status: 'normal', oldClass: '', oldSubject: '', oldRoom: '' });
  // Saturday and Sunday open the coming week.
  function weekDates(iso) {
    const d = dateOf(iso), day = d.getUTCDay(), monday = site.addUtcDays(d, day === 0 ? 1 : day === 6 ? 2 : 1 - day);
    return [0, 1, 2, 3, 4].map((i) => isoOf(site.addUtcDays(monday, i)));
  }

  const lessonCount = (n) => counted(n, 'урок', 'урока', 'уроков');
  const labelDate = (iso, options) => site.capitalize(new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', ...options }).format(dateOf(iso)));
  const byLesson = (a,b) => a.lesson - b.lesson;
  const changed = c => c.status !== 'normal';
  const matches = t => site.normalize(t).includes(site.normalize(state.search));
  const ordered = () => state.pinned ? [state.pinned, ...state.teachers.filter(t => t !== state.pinned)] : state.teachers;
  const known = name => name && state.teachers.find(t => site.normalize(t) === site.normalize(name)) || '';

  // A published date is a complete snapshot. Fall back per date, never per empty slot.
  function dayFor(iso) {
    if (state.days.has(iso)) return state.days.get(iso);
    const date = dateOf(iso), published = publicCellsForDate(iso);
    const all = published.length ? published : baseCells(iso);
    const people = new Map();
    for (const cell of all.filter(shown).sort(byLesson)) {
      if (!people.has(cell.teacher)) people.set(cell.teacher, []);
      people.get(cell.teacher).push(cell);
    }
    const day = {
      iso, date, code: dateCode(iso), published: !!published.length, all, people,
      off: !published.length && !site.isSchoolDay(date), holiday: site.holidayFor(date),
      short: core.bellVariant(date) !== core.BELL_BASE, bells: timesFor(iso), rel: relationMap(all)
    };
    if (state.days.size >= 24) state.days.delete(state.days.keys().next().value);
    state.days.set(iso, day);
    return day;
  }

  function personal(day, teacher) {
    const cells = day.people.get(teacher) || [];
    const lessons = [...new Set(cells.filter(taught).map(c => c.lesson))];
    const first = lessons[0], last = lessons[lessons.length - 1];
    const range = first ? `${core.bellStart(first, day.date)}–${core.bellEnd(last, day.date)}` : '';
    return { day, teacher, cells, lessons, first, last, range, changed: cells.some(changed), off: day.off, code: day.code };
  }

  function current(day) {
    if (day.off || day.iso !== todayIso()) return 0;
    const moment = core.bellMoment(core.nowMinutes(), day.date);
    return moment.type === 'lesson' ? moment.lesson : 0;
  }
  function change(c, day) {
    const rel = day.rel.get(`${c.teacher}|${c.lesson}`) || '';
    const transfer = rel && ['cancelled','added','changed'].includes(c.status);
    const label = transfer ? (c.status === 'cancelled' ? 'Передан' : 'Замена') : changeLabels[c.status] || '';
    const type = transfer ? 'changed' : c.status;
    return { label, type, rel };
  }
  function star(t) {
    const on = t === state.pinned, label = on ? 'Открепить' : 'Закрепить как своё расписание';
    return `<button type="button" class="st-star no-print" data-star="${esc(t)}" aria-pressed="${on}" aria-label="${label} · ${esc(t)}" title="${label}">${on ? '★' : '☆'}</button>`;
  }
  function subjects(cells) {
    const names = [...new Set(cells.map(c => stripWindow(c.subject || c.oldSubject)).filter(Boolean))];
    return names.length <= 2 ? names.join(', ') : '';
  }
  function cellHtml(person, n, now, weekly = false) {
    const {day, cells, first, last} = person, group = cells.filter(c => c.lesson === n);
    const focus = now === n, special = group.find(changed);
    let kind = special ? change(special, day).type : '';
    let content = group.map(c => {
      const cancelled = c.status === 'cancelled';
      const cls = cancelled ? c.oldClass || c.className : c.className;
      const subject = stripWindow(cancelled ? c.oldSubject || c.subject : c.subject);
      const {label,rel} = change(c, day);
      const room = cancelled ? '' : ['room','room-change'].includes(c.status) && c.oldRoom && c.room
        ? `${c.oldRoom} → ${c.room}` : c.room && `каб. ${c.room}`;
      const title = [label, subject, changeDetail(c), rel, c.note].filter(Boolean).join(' · ');
      return `<div title="${esc(title)}">${label ? `<em>${esc(label)}</em>` : ''}<b>${esc(cls || subject || '—')}</b>`
        + (weekly && cls && subject ? `<small>${esc(subject)}</small>` : '')
        + (room ? `<small>${esc(room)}</small>` : '') + (rel ? `<small>${esc(rel)}</small>` : '')
        + (weekly && c.note ? `<small>${esc(c.note)}</small>` : '') + '</div>';
    }).join('');
    if (!content) {
      const gap = weekly && first < n && n < last;
      kind = gap ? 'gap' : 'empty';
      content = gap ? 'Окно' : '—';
    }
    if (weekly && day.short && group.length) content += `<small>${esc(day.bells[n-1])}</small>`;
    const slice = weekly ? '' : ` data-half="${n <= 6 ? 0 : 1}"`;
    return `<td${slice} class="${esc(kind)}${focus ? ' current' : ''}${weekly && day.iso === todayIso() ? ' today' : ''}"${focus ? ' aria-current="time"' : ''}>${content}</td>`;
  }

  function dayRows(person) {
    const {cells, day, first, last, teacher} = person;
    if (day.off) return `<p class="st-empty">${esc(day.holiday?.title || 'Выходной')}</p>`;
    if (!cells.length) return '<p class="st-empty">Уроков нет</p>';
    const moment = day.iso === todayIso() ? core.classMoment(cells.filter(taught), core.nowMinutes(), day.date) : {};
    const focus = moment.current || moment.next;
    const output = [];
    for (let n = cells[0].lesson; n <= cells[cells.length - 1].lesson; n++) {
      const slot = cells.filter(c => c.lesson === n);
      if (!slot.length && first < n && n < last) slot.push(emptyCell(teacher,n));
      for (const c of slot) {
        const cancel = c.status === 'cancelled', { label, type, rel } = change(c,day);
        const subject = stripWindow(cancel ? c.oldSubject || c.subject : c.subject);
        const cls = cancel ? c.oldClass || c.className : c.className;
        const heading = [cls,subject].filter(Boolean).join(' · ') || (shown(c) ? 'Урок' : 'Окно');
        const detail = ['changed','room','room-change'].includes(type) && c.status !== 'cancelled' ? changeDetail(c) : '';
        const timing = c !== focus ? '' : moment.current ? `Сейчас · ещё ${moment.remaining} мин` : `Через ${core.duration(moment.until)}`;
        const note = [timing,label,detail,rel,c.note].filter(Boolean).join(' · ');
        output.push(`<div class="st-lesson ${esc(type)}${c === focus ? ' focus' : ''}">
          <b>${n}</b><time>${esc(day.bells[n-1])}</time><div><strong>${esc(heading)}</strong>${note ? `<small>${esc(note)}</small>` : ''}</div>
          <b>${!cancel && c.room ? `каб. ${core.roomMarkup(c.room)}` : ''}</b></div>`);
      }
    }
    return output.join('');
  }
  function detail(person) {
    const {teacher,lessons,last,first,day,cells} = person;
    const gaps = lessons.length ? last - first + 1 - lessons.length : 0;
    const info = [!lessons.length && cells.length ? 'Все уроки сняты' : lessonCount(lessons.length),
      gaps && counted(gaps,'окно','окна','окон'),last && `до ${core.bellEnd(last,day.date)}`].filter(Boolean).join(' · ');
    return `<div class="st-detail"><div class="st-detail-head"><strong>${esc(teacher)}</strong><span>${esc(info)}</span>
      <button type="button" data-open-week="${esc(teacher)}" class="no-print">Открыть неделю →</button>
      <button type="button" class="no-print" data-close="${esc(teacher)}" aria-label="Закрыть расписание">×</button></div>${dayRows(person)}</div>`;
  }

  function nameButton(person, mobile, now) {
    const {teacher,cells,day} = person;
    const slice = cells.filter(c => inShift(c.lesson)), active = slice.filter(taught);
    const edits = slice.filter(changed), live = active.find(c => c.lesson === now);
    let hint = subjects(cells), range = '';
    if (mobile) {
      range = person.range;
      if (edits.length) {
        const c = edits[0], {label,rel} = change(c,day);
        hint = [`${c.lesson}-й урок`, c.className || c.oldClass, label, rel || (c.status === 'room' && c.oldRoom ? `${c.oldRoom} → ${c.room}` : ''), edits.length>1 ? `ещё ${edits.length-1}` : ''].filter(Boolean).join(' · ');
      } else if (live) hint = ['Сейчас',live.className,live.room && `каб. ${live.room}`].filter(Boolean).join(' · ');
      else if (!slice.length) hint = 'Уроков в смене нет';
    }
    const color = mobile && edits.length ? change(edits[0], day).type : '';
    return `<div class="st-who${teacher === state.pinned ? ' pinned' : ''}"><button type="button" class="st-name" data-person="${esc(teacher)}" aria-expanded="${teacher === state.open}"><b>${esc(teacher)}</b>${range ? `<time>${esc(range)}</time>` : ''}${hint ? `<small class="${esc(color)}">${esc(hint)}</small>` : ''}</button>${star(teacher)}</div>`;
  }
  const inShift = n => state.shift === (n > 6 ? 1 : 0);
  const empty = text => `<p class="st-empty">${esc(text)}</p>`;

  function renderGrid(day) {
    const now = current(day);
    const visible = ordered().filter(t => matches(t) && (!state.mine || t === state.open))
      .map(t => personal(day,t)).filter(p => !state.onlyChanged || p.cells.some(c => changed(c) && inShift(c.lesson)));
    if (!day.all.length) return empty('На эту дату уроков нет.');
    if (!visible.length) return empty(state.onlyChanged ? 'По этому фильтру в выбранной смене изменений нет.' : 'Учитель не найден.');
    const header = day.bells.map((time,i) => `<th scope="col" data-half="${i<6?0:1}" class="${now === i+1 ? 'current' : ''}">${i+1}${now === i+1 ? ' · сейчас' : ''}<small>${esc(time)}</small></th>`).join('');
    const rows = visible.map(p => {
      const cells = day.bells.map((_,i) => cellHtml(p,i+1,now)).join('');
      return `<tr><th scope="row">${nameButton(p,false,now)}</th>${cells}</tr>` +
        (state.open === p.teacher ? `<tr><td class="st-expanded" colspan="13">${detail(p)}</td></tr>` : '');
    }).join('');
    const mobile = visible.map(p => nameButton(p,true,now)+(state.open === p.teacher ? detail(p) : '')).join('');
    return `<div class="st-scroll"><table class="st-table st-grid" data-slice="${state.shift}" aria-label="Учителя по урокам"><thead><tr><th scope="col">Учитель</th>${header}</tr></thead><tbody>${rows}</tbody></table></div><div class="st-mobile">${mobile}</div>`;
  }

  function digest(day) {
    const edits = day.all.filter(changed).sort(byLesson), paired = new Set(), groups = [];
    // Combine only an unambiguous one-to-one handoff. Keep subgroup changes separate.
    for (const c of edits.filter(x => x.status === 'cancelled' && x.oldClass)) {
      const incoming = edits.filter(x => x.status === 'added' && x.lesson === c.lesson && x.className === c.oldClass);
      if (incoming.length !== 1 || edits.filter(x => x.lesson === c.lesson && x.oldClass === c.oldClass && x.status === 'cancelled').length !== 1) continue;
      const next = incoming[0];
      if (next.teacher === c.teacher) continue;
      paired.add(c); paired.add(next); groups.push({c:next,from:c});
    }
    for (const c of edits) if (!paired.has(c)) groups.push({c});
    const result = groups.filter(({c,from}) => matches(c.teacher) || (from && matches(from.teacher))).sort((a,b) => byLesson(a.c,b.c));
    if (!result.length) return empty(!day.published ? 'Изменения на этот день пока не опубликованы.' : state.search ? 'Для этого учителя изменений нет.' : 'На этот день изменений нет.');
    const person = name => `<button type="button" data-open-week="${esc(name)}">${esc(name)}</button>`;
    return `<h2>Сводка замен за день</h2>` + result.map(({c,from}) => {
      const {label,type,rel} = change(c,day);
      return `<article class="st-edit ${esc(type)}"><div><strong>${c.lesson}-й урок</strong><small>${esc(day.bells[c.lesson-1])}</small></div>
        <div><b>${esc(label || 'Изменение')}</b><p>${esc(changeDetail(c))}</p>
        ${from ? person(from.teacher)+' → ' : ''}${person(c.teacher)}${!from && rel ? ' '+esc(rel) : ''}${c.note ? `<small>${esc(c.note)}</small>` : ''}</div></article>`;
    }).join('');
  }

  function weekHead(day, subtitle) {
    const today = day.iso === todayIso();
    const meta = [today && 'Сегодня',day.off ? 'Нет занятий' : subtitle,day.short && !day.off && 'Сокр.'].filter(Boolean).join(' · ');
    return `<th scope="col" class="${today ? 'current' : ''}">${esc(labelDate(day.iso,{weekday:'short',day:'numeric',month:'short'}))}<small>${esc(meta)}</small></th>`;
  }
  function weekAll(days) {
    const head = days.map(day => weekHead(day, day.all.some(changed) ? 'С изменениями' : 'Основное')).join('');
    const mobile = [], rows = [];
    for (const t of ordered()) {
      const week = days.map(d => personal(d,t)), total = core.teacherWeekSummary(week).total;
      const who = compact => `<div class="st-who${t===state.pinned?' pinned':''}"><button type="button" class="st-name" data-open-week="${esc(t)}"><b>${esc(t)}</b><small>${lessonCount(total)}</small>`
        + (compact ? `<span class="st-ticks">${week.map(p => `<span class="${p.changed?'marked':''}">${p.code} ${p.off?'—':p.lessons.length}</span>`).join('')}</span>` : '') + `</button>${star(t)}</div>`;
      const cols = week.map(p => {
        const edits = p.cells.filter(changed), kinds = edits.map(c => change(c,p.day));
        const labels = [...new Set(kinds.map(x => x.label))].join(' · ');
        return `<td class="${esc(kinds[0]?.type || '')}${p.day.iso === todayIso() ? ' today' : ''}"><button type="button" class="st-week-slot" data-open-week="${esc(t)}" data-iso="${p.day.iso}">${esc(p.range || '—')}<small>${p.off ? 'Нет занятий' : lessonCount(p.lessons.length)}</small>${labels ? `<em>${esc(labels)}</em>` : ''}</button></td>`;
      }).join('');
      rows.push(`<tr><th scope="row">${who(false)}</th>${cols}</tr>`);
      mobile.push(who(true));
    }
    $('[data-week-summary]').textContent = 'Нагрузка по дням';
    $('[data-week-table]').innerHTML = `<thead><tr><th scope="col">Учитель</th>${head}</tr></thead><tbody>${rows.join('')}</tbody>`;
    $('[data-week-list]').innerHTML = mobile.join('');
  }
  function weekPerson(days,teacher) {
    const week = days.map(day => personal(day,teacher));
    const sum = core.teacherWeekSummary(week);
    const summary = [lessonCount(sum.total)+' за неделю',sum.gapsTotal && counted(sum.gapsTotal,'окно','окна','окон')].filter(Boolean).join(' · ');
    $('[data-week-summary]').textContent = summary;
    const head = week.map(p => weekHead(p.day,lessonCount(p.lessons.length))).join('');
    const last = Math.max(0,...week.flatMap(p => p.cells.map(c=>c.lesson)));
    const bells = (days.find(d => !d.off && !d.short) || days[0]).bells;
    const now = days.map(current), rows = [];
    for (let n=1;n<=last;n++) {
      const cols = week.map((p,i) => {
        if (p.off) return n===1 ? `<td class="empty" rowspan="${last}">${esc(p.day.holiday?.title || 'Нет занятий')}</td>` : '';
        return cellHtml(p,n,now[i],true);
      }).join('');
      const highlight = now.includes(n);
      rows.push(`<tr><th scope="row" class="${highlight?'running':''}">${n}${highlight?' · сейчас':''}<small>${esc(bells[n-1])}</small></th>${cols}</tr>`);
    }
    $('[data-week-table]').innerHTML = `<thead><tr><th scope="col">Урок</th>${head}</tr></thead><tbody>`
      + (rows.join('') || `<tr><td colspan="6">${empty('На этой неделе уроков нет.')}</td></tr>`) + '</tbody>';
    $('[data-week-list]').innerHTML = week.map(p=>{
      const day = p.day, today = day.iso === todayIso(), iso = day.iso;
      const meta = [day.off?'Нет занятий':lessonCount(p.lessons.length),p.range,day.short && !day.off && 'Сокр.',p.changed && 'Изменения'].filter(Boolean).join(' · ');
      return `<details data-weekday="${iso}" class="${today?'today':''}"${state.expanded.has(iso)?' open':''}>
        <summary><b>${today?'Сегодня':site.capitalize(day.code.toLowerCase())}, ${ruDate(iso).slice(0,5)}</b><span>${esc(meta)}</span></summary>${dayRows(p)}</details>`;
    }).join('');
  }

  function renderWeek() {
    const dates = weekDates(state.date), days = dates.map(dayFor);
    const month = iso => labelDate(iso,{day:'numeric',month:'long'});
    const range = dates[0].slice(5,7) === dates[4].slice(5,7)
      ? `${Number(dates[0].slice(8))}–${month(dates[4])}` : `${month(dates[0])} – ${month(dates[4])}`;
    $('[data-day-title]').textContent = range+' · '+(days.some(d=>d.published) ? 'С учётом опубликованных изменений' : 'Основное расписание');
    const select = $('#week-teacher');
    const options = '<option value="">Все учителя</option>' + ordered().map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
    if (select.innerHTML !== options) select.innerHTML = options;
    select.value = state.teacher;
    $('[data-week-star]').innerHTML = state.teacher ? star(state.teacher) : '';
    $('[data-week-table]').classList.toggle('st-personal',!!state.teacher);
    $('[data-week-table]').setAttribute('aria-label',state.teacher || 'Нагрузка учителей за неделю');
    if (state.teacher) weekPerson(days,state.teacher);
    else weekAll(days);
  }

  function updateDates() {
    const today = todayIso(), next = nextSchoolIso(today), plain = isoOf(site.addUtcDays(dateOf(today),1));
    const tomorrow = $('[data-date="tomorrow"]');
    tomorrow.textContent = next === plain ? 'Завтра' : site.capitalize(dateCode(next).toLowerCase())+', '+ruDate(next).slice(0,5);
    tomorrow.setAttribute('aria-pressed',String(!state.week && state.date === next));
    $('[data-date="today"]').setAttribute('aria-pressed',String(!state.week && state.date === today));
    $('[data-view="week"]').setAttribute('aria-pressed',String(state.week));
    $('#staff-date').value = state.date;
  }

  function render() {
    updateDates();
    if (!state.teachers.length) return;
    const week = state.week, summary = !week && state.summary;
    if (!week && !state.manualShift) {
      const m = core.bellMoment();
      state.shift = state.date === todayIso() && (m.lesson || m.next || 0) > 6 ? 1 : 0;
    }
    $('[data-content]').hidden = false;
    $('[data-grid-panel]').hidden = week;
    $('[data-controls]').hidden = week;
    $('[data-week]').hidden = !week;
    $('[data-weeks]').hidden = !week;
    $('[data-print]').hidden = false;
    $('[data-teacher-link]').hidden = !(week ? state.teacher : state.open || state.pinned);
    $('[data-my-only]').hidden = week || summary || (!state.pinned && !state.mine);
    $('[data-my-only]').textContent = state.mine ? 'Все учителя' : 'Только мои уроки';
    $('[data-only-changed]').checked = state.onlyChanged;
    $('.st-only').hidden = summary;
    $('[data-shifts]').hidden = summary;
    $('[data-summary]').setAttribute('aria-pressed',String(summary));
    $('[data-summary]').textContent = summary ? 'Вся сетка' : 'Сводка замен';
    document.querySelectorAll('[data-shift]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.shift === state.shift)));
    $('.st-title').dataset.printName = week ? state.teacher : state.mine ? state.open : '';
    const day = dayFor(state.date);
    $('.st-caption').classList.toggle('st-hide-status',week || state.date !== todayIso() || !day.published);
    const note = [state.dateNote,day.off ? day.holiday?.title || 'Выходной' : day.short ? 'Сокращённые уроки' : '',
      !day.off && !day.published ? 'Основное расписание. Изменения пока не опубликованы.' : ''].filter(Boolean).join(' · ');
    $('[data-date-note]').textContent = note;
    $('[data-date-note]').hidden = week || !note;
    if (week) renderWeek();
    else {
      $('[data-day-title]').textContent = labelDate(state.date,{weekday:'long',month:'long',day:'numeric'});
      const grid = $('[data-grid]');
      const key = JSON.stringify([state.date,state.search,state.onlyChanged,state.pinned,state.mine,summary]);
      const top = grid.dataset.position === key ? grid.querySelector?.('.st-scroll')?.scrollTop : 0;
      grid.dataset.position = key;
      grid.innerHTML = summary ? digest(day) : renderGrid(day);
      if (top) grid.querySelector('.st-scroll').scrollTop = top;
    }
  }
  let loadId = 0;
  async function load(force = false) {
    const request = ++loadId;
    setStatus('Загружаем расписание…');
    try {
      const [pub, teachers, schedule] = await Promise.all([
        site.loadSheet(PUBLIC_SHEET, { force, optional: true }),
        site.loadSheet(BASE_TEACHERS, { force }),
        site.loadSheet(SCHEDULE, { force, optional: true }),
        core.loadBells({ force })
      ]);
      if (request !== loadId) return;
      state.publicRows = pub; state.teacherRows = teachers; state.scheduleRows = schedule;
      state.days.clear();
      const names = new Set(teacherOrderFromBase()), col = headerIndex(pub[0] || [], ['Учитель'], 1);
      for (const row of pub.slice(1)) {
        const name = String(row[col] || '').trim();
        if (name) names.add(name);
      }
      const initial = !state.teachers.length;
      state.teachers = [...names];
      if (!state.teachers.length) throw new Error('Нет данных об учителях');
      if (initial) {
        const params = new URLSearchParams(location.search);
        state.pinned = known(site.storageGet(STORE_TEACHER));
        const linked = known(params.get('teacher'));
        state.teacher = linked || (params.get('scope') === 'all' ? '' : state.pinned);
        if (!state.week && linked) {
          state.open = linked;
          state.mine = params.get('mine') === '1';
        }
      } else {
        for (const key of ['teacher','open','pinned']) state[key] = known(state[key]);
        if (!state.open) state.mine = false;
      }
      render();
      setStatus('');
    } catch (e) {
      if (request !== loadId) return;
      setStatus(state.teachers.length ? 'Не удалось обновить расписание. Показаны последние загруженные данные.' : 'Не удалось загрузить расписание. Нажмите «Обновить».', 'bad');
    }
  }

  function updateUrl() {
    const url = new URL(location.href);
    for (const key of ['view','teacher','scope','mine','v']) url.searchParams.delete(key);
    if (state.week) {
      url.searchParams.set('view','week');
      if (state.teacher) url.searchParams.set('teacher',state.teacher);
      else url.searchParams.set('scope','all');
    } else if (state.open) {
      url.searchParams.set('teacher',state.open);
      if (state.mine) url.searchParams.set('mine','1');
    }
    history.replaceState(null,'',url.pathname+url.search+url.hash);
  }

  function resetFilter() {
    state.search = ''; $('#staff-search').value = '';
    state.open = ''; state.mine = false; state.onlyChanged = false; state.summary = false;
  }
  function showDay(iso,note='') {
    state.date = iso; state.dateNote = note; state.week = false;
    state.manualShift = false;
    resetFilter();
    updateUrl(); render();
  }
  function showWeek(teacher, focus = state.date) {
    state.teacher = known(teacher);
    state.week = true;
    const dates = weekDates(state.date);
    state.expanded = new Set([dates.includes(focus) ? focus : dates[0]]);
    resetFilter();
    updateUrl(); render();
  }
  /* «Увидел изменения»: the same Apps Script endpoint as before ---- */

  async function setupSeen() {
    let endpoint = '';
    try {
      const rows = await site.loadSheet(SETTINGS_SHEET, { optional: true, ttl: 60 * 60 * 1000 });
      const r = rows?.slice(1).find((x) => String(x[0] || '') === 'appsScriptUrl');
      endpoint = String(r?.[1] || '');
    } catch (_) {}
    if (!/^https:\/\/script\.google\.com\//.test(endpoint)) return () => {};
    let device = site.storageGet(STORE_DEVICE);
    if (!device) { device = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}${Math.random()}`; site.storageSet(STORE_DEVICE, device); }
    return (teacher, date) => {
      if (!teacher) return;
      const body = new URLSearchParams({ action: 'markSeen', date, teacher, device });
      fetch(endpoint, { method: 'POST', mode: 'no-cors', body }).catch(() => {});
    };
  }

  document.addEventListener('DOMContentLoaded', async () => {

    const important = $('[data-important]'), notices = $('#staff-notices');
    function updateHeadline() {
      const titles = notices.querySelectorAll('h3');
      const main = notices.querySelector('.notice--important h3');
      important.hidden = !titles.length || !!notices.querySelector('.notice--urgent');
      if (!important.hidden) important.textContent = [main?'Важно':'Объявление',(main || titles[0]).textContent,titles.length > 1 ? '+'+(titles.length-1) : ''].filter(Boolean).join(' · ');
    }
    new MutationObserver(updateHeadline).observe(notices, {childList:true});
    updateHeadline();
    important.addEventListener('click',()=>important.setAttribute('aria-expanded',String(important.getAttribute('aria-expanded')!=='true')));
    await site.loadCalendar();
    const params = new URLSearchParams(location.search), today = todayIso();
    const school = site.isSchoolDay(dateOf(today));
    state.date = school ? today : nextSchoolIso(today);
    state.dateNote = school ? '' : 'Сегодня нет занятий. Показан ближайший учебный день.';
    state.week = params.get('view') === 'week';
    state.expanded.add(state.date);
    updateDates();
    const seenReady = setupSeen();
    // Browsing another teacher's week, searching or opening a row is not an acknowledgement.
    function seen(teacher) {
      const date = state.date;
      if (teacher) seenReady.then(mark => mark(teacher,date));
    }
    $('#staff-date').addEventListener('change',e=>{
      if (!e.target.value || !e.target.validity.valid) { e.target.value = state.date; return; }
      if (!state.week) showDay(e.target.value);
      else { state.date = e.target.value; showWeek(state.teacher); }
    });
    document.querySelectorAll('[data-date]').forEach(b=>b.addEventListener('click',()=>showDay(b.dataset.date === 'tomorrow' ? nextSchoolIso(todayIso()) : todayIso())));
    $('[data-view="week"]').addEventListener('click',()=>{
      if (!state.week) showWeek(state.open || state.pinned || state.teacher);
    });
    $('#week-teacher').addEventListener('change',e=>showWeek(e.target.value));
    document.querySelectorAll('[data-week-shift]').forEach(b=>b.addEventListener('click',()=>{
      const shift = +b.dataset.weekShift, today = todayIso();
      state.date = shift ? isoOf(site.addUtcDays(dateOf(weekDates(state.date)[0]),shift)) : today;
      showWeek(state.teacher,weekDates(state.date).includes(today)?today:state.date);
    }));
    $('[data-week-list]').addEventListener('toggle',event=>{
      const iso = event.target.dataset.weekday;
      if (iso && event.target.isConnected) {
        if (event.target.open) state.expanded.add(iso); else state.expanded.delete(iso);
      }
    },true);
    $('#staff-search').addEventListener('input',e=>{
      state.search = e.target.value; state.open = ''; state.mine = false;
      updateUrl(); render();
    });
    $('[data-only-changed]').addEventListener('change',e=>{
      state.onlyChanged = e.target.checked; state.open = ''; state.mine = false;
      updateUrl(); render();
    });
    $('[data-summary]').addEventListener('click',()=>{
      state.summary = !state.summary; state.open = ''; state.mine = false; state.onlyChanged = false;
      updateUrl(); render();
    });
    $('[data-my-only]').addEventListener('click',()=>{
      const mine = !state.mine;
      resetFilter(); state.mine = mine; state.open = mine ? state.pinned : '';
      updateUrl(); render();
      $('[data-content]').scrollIntoView({block:'start'});
    });
    $('[data-content]').addEventListener('click',e=>{
      const button = e.target.closest('button');
      if (!button) return;
      const data = button.dataset;
      let focusKey = '', focusName = '';
      if ('openWeek' in data) {
        showWeek(data.openWeek,data.iso || state.date);
        $('#week-teacher').focus({preventScroll:true});
        $('[data-content]').scrollIntoView({block:'start'});
        return;
      } else if ('star' in data) {
        const name = known(data.star);
        if (!name) return;
        state.pinned = state.pinned === name ? '' : name;
        if (state.pinned) { site.storageSet(STORE_TEACHER,name); if (!state.week) seen(name); }
        else site.storageRemove(STORE_TEACHER);
        focusKey = 'star'; focusName = name;
      } else if ('person' in data || 'close' in data) {
        const name = known(data.person || data.close);
        state.open = state.open === name ? '' : name;
        if (!state.open) state.mine = false;
        focusKey = 'person'; focusName = name;
      } else if ('shift' in data) {
        state.shift = +data.shift; state.manualShift = true;
        if (!state.mine) state.open = '';
      } else return;
      updateUrl(); render();
      if (focusKey) {
        const target = Array.from(document.querySelectorAll('[data-'+focusKey+']')).find(b=>b.dataset[focusKey] === focusName && b.offsetWidth);
        target?.focus({preventScroll:true});
        if (target && focusKey==='person' && state.open) {
          const pane = target.closest('.st-scroll'), row = target.closest('tr');
          if (pane && row) pane.scrollTop += row.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.querySelector('thead').offsetHeight;
          else target.scrollIntoView({block:'nearest'});
        }
      }
    });
    $('[data-teacher-link]').addEventListener('click',async ()=>{
      const link = new URL('staff.html',location.href);
      link.searchParams.set('teacher',state.week ? state.teacher : state.open || state.pinned);
      link.searchParams.set('mine','1');
      if (state.week) link.searchParams.set('view','week');
      try { await navigator.clipboard.writeText(link.href); setStatus('Персональная ссылка скопирована'); }
      catch (_) { prompt('Скопируйте персональную ссылку',link.href); }
    });
    $('[data-refresh]').addEventListener('click',()=>{ load(true); window.SiteShell?.refreshFreshness(); window.SiteShell?.refreshNotices(); });
    $('[data-print]').addEventListener('click',()=>window.print());
    await load();
    site.onSheetsUpdated?.(names=>{
      if ([PUBLIC_SHEET,BASE_TEACHERS,SCHEDULE,'Звонки','Звонки_даты'].some(n=>names.has(n))) load();
    });
    if (state.teachers.length && !state.week) {
      if (state.mine) seen(state.open);
      else if (!params.has('teacher')) seen(state.pinned);
    }
    setInterval(()=>{
      if (state.teachers.length && (state.date === todayIso() || state.week)) render();
    },60000);
  });
})();
