// The card for one word of line 1. The player decides when it opens, where it sits and what it shows.
const IntertitleWordCard = (() => {
  const css = new CSSStyleSheet();
  css.replaceSync(`
    .line .w { border-radius: .15em; }
    .line .w.saved {
      text-decoration: underline; text-decoration-color: #c0efaf; text-decoration-thickness: .06em;
      text-underline-offset: .2em;
    }
    :host([data-words]) .subs .line:first-child .w { pointer-events: auto; cursor: help; }
    :host([data-words]) .subs .line:first-child :is(.w:hover, .w.on) { background: #c0efaf52; }
    .wordcard {
      color-scheme: dark; position: absolute; display: flex; flex-direction: column; overflow: hidden;
      border: 1px solid #435149; border-radius: 14px; background: #151d19f7; color: #f0f5ee;
      box-shadow: 0 14px 44px #0009; font: 14px/1.45 system-ui, sans-serif; pointer-events: auto;
      text-align: left;
    }
    .wordcard[data-pinned] { border-color: #c0efaf; }
    .wordcard header { display: flex; align-items: flex-start; gap: 6px; padding: 12px 8px 8px 14px; }
    .wordcard .title { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .wordcard h2 { display: inline; margin: 0 8px 0 0; font-size: 20px; line-height: 1.2; letter-spacing: -.01em; }
    .wordcard .reading { color: #c0efaf; font-size: 14px; }
    .wordcard .kind { display: block; margin-top: 2px; color: #bac8bf; font-size: 12px; }
    .wordcard :is(.reading, .kind, .form, .note, .state, .senses, .examples):empty { display: none; }
    .wordcard header button {
      flex: none; min-height: 30px; width: 30px; padding: 0; border-color: transparent; background: transparent;
      font-size: 18px; line-height: 1;
    }
    .wordcard .star[aria-pressed="true"] { color: #c0efaf; }
    .wordcard .body { padding: 0 14px 10px; overflow: auto; overscroll-behavior: contain; }
    .wordcard p { margin: 0 0 8px; }
    .wordcard .meaning { font-size: 15px; }
    .wordcard .form, .wordcard .note { color: #cfdbd2; font-size: 13px; }
    .wordcard .state { color: #bac8bf; font-size: 13px; }
    .wordcard .action { margin: 0 0 10px; }
    .wordcard h3 { margin: 10px 0 4px; color: #9fb2a5; font-size: 11px; font-weight: 650; letter-spacing: .04em; text-transform: uppercase; }
    .wordcard :is(ul, ol) { margin: 0 0 8px; padding-left: 18px; }
    .wordcard li { margin-bottom: 4px; }
    .wordcard .examples span { display: block; }
    .wordcard .examples .translation { color: #b9d9ad; font-size: 13px; }
    .wordcard footer {
      display: flex; align-items: center; gap: 8px; padding: 7px 8px 7px 14px; border-top: 1px solid #35443a;
      color: #9fb2a5; font-size: 11px;
    }
    .wordcard footer small { flex: 1; font-size: inherit; }
    .wordcard footer button {
      min-height: 0; padding: 3px 6px; border-color: transparent; background: transparent; color: #c0efaf;
      font-size: 12px;
    }
    .wordcard :focus-visible { outline: 2px solid #c0efaf; outline-offset: 1px; }
    .wordcard .translation:empty { display: none; }
    .words-open { margin: 8px 0 6px; }
  `);
  function create(node, shadow) {
    shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, css];
    const panel = node('section', null, { className: 'wordcard', hidden: true });
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Word card');
    const header = node('header'),
      title = node('div', null, { className: 'title' }),
      headword = node('h2'),
      reading = node('span', null, { className: 'reading' }),
      kind = node('span', null, { className: 'kind' }),
      star = node('button', '☆', { className: 'star', type: 'button' }),
      close = node('button', '×', { className: 'close', type: 'button', hidden: true });
    close.setAttribute('aria-label', 'Close word card');
    title.append(headword, reading, kind);
    header.append(title, star, close);
    const body = node('div', null, { className: 'body' }),
      meaning = node('p', null, { className: 'meaning', dir: 'auto' }),
      form = node('p', null, { className: 'form', dir: 'auto' }),
      state = node('p', null, { className: 'state' }),
      action = node('button', null, { className: 'action', type: 'button', hidden: true }),
      sensesTitle = node('h3', 'Also means', { hidden: true }),
      senses = node('ul', null, { className: 'senses', dir: 'auto' }),
      note = node('p', null, { className: 'note', dir: 'auto' }),
      examplesTitle = node('h3', 'Examples', { hidden: true }),
      examples = node('ol', null, { className: 'examples' });
    state.setAttribute('role', 'status');
    body.append(meaning, form, state, action, sensesTitle, senses, note, examplesTitle, examples);
    const footer = node('footer'),
      words = node('button', 'My words', { type: 'button' });
    footer.append(node('small', 'Written by Chrome’s on-device AI. It can be wrong.'), words);
    panel.append(header, body, footer);

    function setSaved(saved, enabled = true) {
      star.textContent = saved ? '★' : '☆';
      star.setAttribute('aria-pressed', String(saved));
      star.setAttribute('aria-label', saved ? 'Remove from My words' : 'Save to My words');
      star.title = saved ? 'Saved. Click to remove.' : 'Save to My words';
      star.disabled = !enabled;
    }
    function setPinned(pinned) {
      panel.toggleAttribute('data-pinned', pinned);
      close.hidden = !pinned;
    }
    function message(text, button) {
      state.textContent = text || '';
      action.hidden = !button;
      action.textContent = button || '';
    }
    // Shows the hovered piece at once. The card fills in as the model answers.
    function open(segment, lang, explain) {
      headword.textContent = segment;
      headword.lang = lang;
      examples.lang = lang;
      for (const el of [meaning, form, senses, note, kind]) el.lang = explain;
      for (const el of [reading, kind, meaning, form, senses, note, examples]) el.replaceChildren();
      sensesTitle.hidden = examplesTitle.hidden = true;
      message('Looking up…');
      setSaved(false, false);
      panel.hidden = false;
      body.scrollTop = 0;
    }
    function fill(card, done) {
      headword.textContent = card.headword;
      reading.textContent = card.reading && card.reading !== card.headword ? card.reading : '';
      kind.textContent = card.partOfSpeech;
      meaning.textContent = card.meaning;
      form.textContent = card.form;
      message(done ? '' : 'Writing examples…');
      senses.replaceChildren(...card.senses.map((sense) => node('li', sense)));
      sensesTitle.hidden = !card.senses.length;
      note.textContent = card.usage;
      examples.replaceChildren(
        ...card.examples.map((example) => {
          const item = node('li');
          item.append(
            node('span', example.text, { dir: 'auto' }),
            node('span', example.translation, { className: 'translation', lang: card.explain, dir: 'auto' })
          );
          return item;
        })
      );
      examplesTitle.hidden = !card.examples.length;
    }
    return { panel, star, close, action, words, open, fill, message, setSaved, setPinned };
  }
  return { create };
})();
