// My words: the saved-word list. Everything here is read from this browser's storage.
(async () => {
  const P = IntertitlePrefs,
    W = IntertitleWordStore;
  const $ = (id) => document.getElementById(id);
  const list = $('list'),
    search = $('search'),
    language = $('language'),
    status = document.querySelector('[role=status]');
  function node(tag, text, props = {}) {
    const el = Object.assign(document.createElement(tag), props);
    if (text) el.textContent = text;
    return el;
  }
  function clock(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(s / 3600),
      m = Math.floor((s % 3600) / 60),
      sec = String(s % 60).padStart(2, '0');
    return h ? h + ':' + String(m).padStart(2, '0') + ':' + sec : m + ':' + sec;
  }
  // Only links back to the supported sites are followed, with the line's time for the player to seek to.
  function sceneURL(source) {
    try {
      const url = new URL(source.url);
      if (url.protocol !== 'https:' || !P.service(url.hostname)) return '';
      url.hash = 'lingobyline-t=' + Math.max(0, Math.floor(Number(source.time) || 0));
      return url.href;
    } catch {
      return '';
    }
  }
  const place = (entry) =>
    [P.services[entry.source?.service], entry.source?.title, entry.source && clock(entry.source.time)]
      .filter(Boolean)
      .join(' · ');
  const strings = (value) => (Array.isArray(value) ? value.filter((v) => typeof v === 'string') : []);
  const examples = (entry) =>
    (Array.isArray(entry.examples) ? entry.examples : []).filter((e) => e && typeof e.text === 'string');

  function build(entry) {
    const el = node('article'),
      head = node('header'),
      remove = node('button', 'Delete', { type: 'button' });
    remove.setAttribute('aria-label', 'Delete ' + entry.headword);
    remove.onclick = () => W.remove(entry.id).catch(() => (status.textContent = 'Chrome could not delete this word.'));
    head.append(
      node('h2', entry.headword, { lang: entry.lang }),
      node('span', entry.reading !== entry.headword ? entry.reading : '', { className: 'reading', lang: entry.lang }),
      node('span', entry.partOfSpeech, { className: 'kind' }),
      remove
    );
    el.append(head, node('p', entry.meaning, { dir: 'auto' }), node('p', entry.form, { className: 'form', dir: 'auto' }));
    if (entry.sentence) {
      const quote = node('blockquote');
      quote.append(
        node('span', entry.sentence, { lang: entry.lang, dir: 'auto' }),
        node('span', entry.translation, { className: 'translation', dir: 'auto' })
      );
      el.append(quote);
    }
    const senses = strings(entry.senses),
      shown = examples(entry);
    if (senses.length || shown.length || entry.usage) {
      const more = node('details'),
        inner = node('div');
      more.append(node('summary', 'Other meanings and examples'), inner);
      if (senses.length) {
        const ul = node('ul', null, { dir: 'auto' });
        ul.append(...senses.map((sense) => node('li', sense)));
        inner.append(ul);
      }
      if (entry.usage) inner.append(node('p', entry.usage, { className: 'note-line', dir: 'auto' }));
      if (shown.length) {
        const ol = node('ol');
        ol.append(
          ...shown.map((example) => {
            const item = node('li');
            item.append(
              node('span', example.text, { lang: entry.lang, dir: 'auto' }),
              node('span', example.translation, { className: 'translation', dir: 'auto' })
            );
            return item;
          })
        );
        inner.append(ol);
      }
      el.append(more);
    }
    const label = node('label', 'Your note', { className: 'note' }),
      note = node('textarea', null, { rows: 2, value: entry.note || '' });
    note.onchange = () =>
      W.update(entry.id, { note: note.value }).catch(() => (status.textContent = 'Chrome could not save this note.'));
    label.append(note);
    const foot = node('footer'),
      link = entry.source && sceneURL(entry.source);
    if (link) foot.append(node('a', 'Open scene', { href: link, target: '_blank', rel: 'noopener' }), ' · ');
    foot.append([place(entry), 'Saved ' + new Date(entry.savedAt).toLocaleDateString()].filter(Boolean).join(' · '));
    el.append(label, foot);
    return { el, note };
  }

  const rows = new Map();
  let shown = [];
  function render() {
    const all = W.all();
    // The language list follows what is saved, and keeps the choice while it still exists.
    const codes = [...new Set(all.map((e) => e.lang))].sort((a, b) => P.name(a).localeCompare(P.name(b)));
    const chosen = codes.includes(language.value) ? language.value : '';
    language.replaceChildren(new Option('All languages', ''), ...codes.map((c) => new Option(P.name(c), c)));
    language.value = chosen;
    language.hidden = codes.length < 2;
    const query = W.fold(search.value);
    shown = all.filter(
      (e) =>
        (!chosen || e.lang === chosen) &&
        (!query ||
          [e.headword, e.surface, e.reading, e.meaning, e.sentence, e.translation, e.note].some((v) =>
            W.fold(v).includes(query)
          ))
    );
    const keep = new Set(shown.map((e) => e.id));
    for (const [id, row] of rows)
      if (!keep.has(id)) {
        row.el.remove();
        rows.delete(id);
      }
    let ref = list.firstChild;
    for (const entry of shown) {
      const stamp = JSON.stringify({ ...entry, note: '' });
      let row = rows.get(entry.id);
      if (row?.stamp !== stamp) {
        const made = { ...build(entry), stamp };
        row?.el.replaceWith(made.el);
        if (row && ref === row.el) ref = made.el;
        rows.set(entry.id, (row = made));
      } else if (document.activeElement !== row.note) row.note.value = entry.note || '';
      // Rows already in place are left alone, so a note being typed keeps its focus.
      if (row.el === ref) ref = ref.nextSibling;
      else list.insertBefore(row.el, ref);
    }
    $('count').textContent = all.length === 1 ? '1 word' : all.length + ' words';
    $('empty').hidden = Boolean(all.length);
    $('tsv').disabled = $('csv').disabled = !shown.length;
    $('clear').disabled = !all.length;
  }

  const columns = [
    'Word', 'Reading', 'Part of speech', 'Meaning', 'Form', 'Other meanings', 'Usage', 'Examples',
    'Sentence', 'Sentence translation', 'My note', 'Language', 'Source', 'Link', 'Saved'
  ];
  const cells = (e) =>
    [
      e.headword, e.reading, e.partOfSpeech, e.meaning, e.form,
      strings(e.senses).join('; '),
      e.usage,
      examples(e).map((x) => (x.translation ? x.text + ' — ' + x.translation : x.text)).join(' | '),
      e.sentence, e.translation, e.note, P.name(e.lang), place(e),
      (e.source && sceneURL(e.source)) || '',
      new Date(e.savedAt).toISOString().slice(0, 10)
    ].map((v) => (typeof v === 'string' ? v : ''));
  // Anki reads the three header lines and imports the rest as tab-separated fields.
  const tsv = (entries) =>
    ['#separator:tab', '#html:false', '#columns:' + columns.join('\t')]
      .concat(entries.map((e) => cells(e).map((v) => v.replace(/[\t\r\n]+/g, ' ')).join('\t')))
      .join('\n') + '\n';
  // Subtitles come from anyone. A cell a spreadsheet would run as a formula is made plain text.
  const cell = (v) => '"' + (/^[=+\-@\t\r]/.test(v) ? "'" + v : v).replaceAll('"', '""') + '"';
  const csv = (entries) =>
    '﻿' + [columns, ...entries.map(cells)].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
  function download(text, type, extension) {
    const link = node('a', null, {
      href: URL.createObjectURL(new Blob([text], { type })),
      download: 'lingobyline-words-' + new Date().toISOString().slice(0, 10) + '.' + extension
    });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    status.textContent = 'Exported ' + (shown.length === 1 ? '1 word.' : shown.length + ' words.');
  }
  $('tsv').onclick = () => download(tsv(shown), 'text/tab-separated-values', 'tsv');
  $('csv').onclick = () => download(csv(shown), 'text/csv', 'csv');
  $('clear').onclick = () => {
    const count = W.all().length;
    if (confirm('Delete all ' + count + ' saved words? This cannot be undone.'))
      W.clear().then(
        () => (status.textContent = 'Deleted ' + count + ' words.'),
        () => (status.textContent = 'Chrome could not delete the words.')
      );
  };
  search.oninput = language.onchange = render;
  await Promise.all([P.ready, W.ready]);
  W.subscribe(render);
  render();
})();
