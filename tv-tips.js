// «Твой ход». В каждом выпуске по одной карточке каждой рубрики в порядке ниже.
(() => {
  'use strict';
  const site = window.SchoolSite, menu = window.MenuCore, today = window.TodayCore;
  if (!site || !menu || !today) return;
  const esc = site.escapeHtml;
  const sections = [
    { key: 'food', name: 'Питание', icon: 'M4 3v6a3 3 0 0 0 6 0V3M7 3v18M18 3c-3 0-5 8-4 12h4v6M18 3v12' },
    { key: 'study', name: 'Учёба', icon: 'M12 6C8 3 5 4 2 4v15c3-1 6-1 10 1 4-2 7-2 10-1V4c-3 0-6-1-10 2v14' },
    { key: 'social', name: 'Как поступить', icon: 'M4 17C1 15 1 7 5 5c4-3 12-3 15 1s2 10-2 12c-3 2-6 2-9 1l-6 2zM7 10h10m-10 4h6' },
  ];

  // Each 1254 × 1254 sheet has 4 rows of 4 drawings with slightly uneven margins.
  const cuts = {
    food:   { y: [0,329,625,941,1254], x: [0,314,620,936,1254], 3: [0,306,633,936,1254] },
    study:  { y: [0,330,629,937,1254], x: [0,316,619,949,1254] },
    social: { y: [0,315,637,935,1254], x: [0,315,624,938,1254], 1: [0,326,624,938,1254], 2: [0,338,624,935,1254], 3: [0,308,624,938,1254] },
  };

  function drawing(key, number) {
    const row = Math.floor((number - 1) / 4), col = (number - 1) % 4;
    const sheet = cuts[key], xs = sheet[row] || sheet.x;
    const x = xs[col], y = sheet.y[row] + (key === 'study' && number === 12 ? 1 : 0);
    const w = xs[col + 1] - x, h = sheet.y[row + 1] - y, size = Math.max(w, h);
    const style = `width:${100 * w / size}%;height:${100 * h / size}%;background-size:${125400 / w}% auto;background-position:${100 * x / (1254 - w)}% ${100 * y / (1254 - h)}%`;
    return `<div class="tip-art" aria-hidden="true"><i style="${style}"></i></div>`;
  }

  function card(item, index) {
    const { key, name, icon } = sections[index];
    return `<article class="tv-tip tip-${key}"><div class="tip-label"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icon}"/></svg>${name}<small>${esc(item.topic)}</small></div>
      <div class="tip-copy"><h2>${esc(item.title)}</h2><div class="tip-bottom"><p>${esc(item.body)}</p>${drawing(key, item.art)}</div></div></article>`;
  }

  // The text and drawing share the lower row. Fit both rows after the school fonts load.
  function fit(root) {
    root.querySelectorAll('.tv-tip').forEach((el, i) => {
      const hero = i === 0;
      const copy = el.querySelector('.tip-copy'), title = el.querySelector('h2');
      const lower = el.querySelector('.tip-bottom'), text = el.querySelector('p');
      let heading = hero ? 73 : 42, body = hero ? 43 : 32;
      const apply = () => { title.style.fontSize = heading + 'px'; text.style.fontSize = body + 'px'; };
      apply();
      while (heading > (hero ? 39 : 28) && title.scrollHeight > heading * 2.4) {
        heading--;
        apply();
      }
      while (title.offsetHeight + lower.offsetHeight + (hero ? 26 : 14) > copy.clientHeight) {
        if (body > (hero ? 31 : 24) && text.offsetHeight > (hero ? 366 : 170)) body--;
        else if (heading > (hero ? 36 : 26)) heading--;
        else break;
        apply();
      }
    });
  }

  function valid(item) {
    return item && Number.isInteger(item.art) && item.art >= 1 && item.art <= 16 &&
      ['title', 'topic', 'body'].every((key) => typeof item[key] === 'string' && item[key].trim());
  }

  function create() {
    let library = null, loading = false, focus = 0, lastIssue = 0;
    async function load() {
      if (library || loading) return false;
      loading = true;
      try {
        const res = await today.fetchSoon('data/tv-tips.json?v=1');
        if (!res.ok) return false;
        const data = await res.json();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(data?.start) || !Number.isFinite(Date.parse(data.start)) ||
            !Array.isArray(data.issues) || !data.issues.length ||
            !data.issues.every((row) => Array.isArray(row) && row.length === sections.length && row.every(valid))) return false;
        library = data;
        return true;
      } catch (_) {
        return false; // Retry on the next schedule refresh. Other slides never wait for the library.
      } finally {
        loading = false;
      }
    }

    function render(m, turned) {
      const { start, issues } = library;
      let number = menu.cycleDayFor(m.date, start, issues.length);
      // The menu counter points to the next school day on a break in the calendar.
      if (!m.schoolDay) number = number === 1 ? issues.length : number - 1;
      if (number !== lastIssue) focus = (number - 1) % sections.length;
      else if (turned) focus = (focus + 1) % sections.length;
      lastIssue = number;
      const row = issues[number - 1];
      const order = [focus, ...sections.map((_, i) => i).filter((i) => i !== focus)];
      return {
        head: { kicker: `Выпуск ${String(number).padStart(2, '0')} из ${issues.length}`, title: 'Твой ход', tone: 'day' },
        html: `<section class="tv-tips" data-slide="tips" data-issue="${number}">${order.map((i) => card(row[i], i)).join('')}</section>`
      };
    }

    function afterRender(root) {
      fit(root);
      if (document.fonts?.status === 'loading') document.fonts.ready.then(() => fit(root));
    }
    return { load, available: () => Boolean(library), render, afterRender, period: 20000 };
  }

  window.TvTips = Object.freeze({ create });
})();
