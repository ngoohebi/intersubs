const IntertitlePicker = (() => {
  function node(tag, text, props = {}) {
    const el = Object.assign(document.createElement(tag), props);
    if (text) el.textContent = text;
    return el;
  }
  const markCss = new CSSStyleSheet();
  markCss.replaceSync(`
    .mark {
      position: relative; display: grid; align-content: center; justify-items: center;
      gap: 2px; padding-top: var(--mark-lower, 3px); box-sizing: border-box;
    }
    .mark::before, .mark::after {
      content: ""; position: absolute; inset: 7% 4%;
      border: var(--mark-stroke, 1.5px) solid currentColor; border-radius: 4px;
    }
    .mark::before { clip-path: polygon(0 0, 100% 0, 100% 62%, 50% 62%, 50% 36%, 0 36%); }
    .mark::after { clip-path: polygon(0 48%, 50% 48%, 50% 75%, 100% 75%, 100% 100%, 0 100%); }
    .mark i {
      width: 65%; height: var(--mark-stroke, 1.5px); border-radius: 1px;
      background: var(--mark-first, currentColor);
    }
    .mark i + i { width: 46%; background: currentColor; }
  `);
  const css = new CSSStyleSheet();
  css.replaceSync(`
    :host{all:initial!important;position:fixed!important;inset:0!important;display:block!important;z-index:2147483647!important;pointer-events:none!important}
    *,*::before,*::after{box-sizing:border-box}
    [hidden]{display:none!important}
    .panel {
      color-scheme: dark;
      position: absolute;
      inset: 12px 12px auto auto;
      display: flex;
      flex-direction: column;
      width: min(360px, calc(100vw - 24px));
      max-height: calc(100vh - 24px);
      overflow: hidden;
      border: 1px solid #435149;
      border-radius: 16px;
      background: #151d19;
      color: #f0f5ee;
      box-shadow: 0 14px 44px #0009;
      font: 14px/1.4 system-ui, sans-serif;
      pointer-events: auto;
      text-align: left;
    }
    .panel-header, .row, .actions, .catalog { display: flex; align-items: center; gap: 10px; }
    .panel-header { padding: 14px 16px 12px; }
    h1 { margin: 0; font-size: 18px; line-height: 1.15; letter-spacing: -.03em; }
    .panel-header small { display: block; margin-top: 3px; color: #bac8bf; font-size: 12px; }
    .mark { --mark-stroke: 2px; --mark-lower: 6px; --mark-first: #f5f4ef; width: 32px; height: 32px; color: #cce9ae; background: #21362d; border-radius: 4px; flex: none; }
    button, select, input, summary { font: inherit; }
    button, select, summary, input { cursor: pointer; }
    button {
      min-height: 34px; border: 1px solid #4a5a50; border-radius: 8px;
      background: #242f28; color: inherit; padding: 6px 11px; font-weight: 600;
    }
    button:hover { filter: brightness(1.15); }
    button:disabled, select:disabled { cursor: default; opacity: .5; }
    .close { width: 34px; margin-left: auto; border-color: transparent; background: transparent; color: #d7e1d9; padding: 0; font-size: 23px; }
    .tabs { display: flex; gap: 4px; margin: 0 16px 12px; padding: 4px; border-radius: 10px; background: #0d1511; }
    .tabs button { flex: 1; border-color: transparent; background: transparent; color: #becbc1; }
    .tabs button[aria-selected="true"] { background: #263b2c; color: #dcf9d4; }
    .screen { display: flex; flex-direction: column; min-height: 0; }
    .screen-body { overflow: auto; overscroll-behavior: contain; padding: 0 16px 12px; }
    .catalog { justify-content: space-between; color: #bac8bf; font-size: 12px; }
    .refresh { background: none; border: none; color: #c0efaf; padding: 4px 6px; }
    .field { display: block; margin: 9px 0; }
    .caption { display: block; margin-bottom: 4px; color: #e1eae3; font-weight: 600; }
    select { width: 100%; min-width: 0; min-height: 36px; padding: 5px 8px; border: 1px solid #4a5a50; border-radius: 7px; background: #202b24; color: #f4f7f3; }
    details { margin-top: 14px; padding: 10px; border: 1px solid #3a4a40; border-radius: 9px; background: #19241d; }
    summary { font-weight: 600; }
    .row { margin-top: 10px; }
    input { accent-color: #c0efaf; }
    .row input { width: 16px; height: 16px; margin: 0; flex: none; }
    .hint, .status { font-size: 12px; color: #bac8bf; margin: 8px 0 0; }
    .use-provider { margin-top: 8px; font-size: 12px; }
    .status:empty { display: none; }
    .actions { justify-content: space-between; padding: 11px 16px; border-top: 1px solid #35443a; }
    .apply { margin-left: auto; background: #c0efaf; border-color: #c0efaf; color: #17341f; }
    :focus-visible { outline: 2px solid #cbf9b9; outline-offset: 2px; }
    .screen-body :focus-visible { outline-offset: 1px; }
    .appearance-body { --preview-height: 170px; scroll-padding-top: calc(var(--preview-height) + 10px); }
    .panel > .status { margin: 0 16px 10px; }
    .panel > .status:empty { display: block; margin: 0; }
    .preview {
      height: var(--preview-height);
      overflow: hidden;
      border: 1px solid #46554b;
      border-radius: 10px;
      background: linear-gradient(125deg, #14242b 8%, #37534d 47%, #867e5e 80%, #b4a287);
      container-type: size;
      text-align: center;
      margin-bottom: 10px;
      position: sticky;
      top: 0;
      z-index: 1;
      box-shadow: 0 6px 10px -4px #151d19;
    }
    @media (max-height: 620px) { .appearance-body { --preview-height: 104px; } }
    @media (max-height: 340px) {
      .appearance-body { scroll-padding-top: 0; }
      .preview { position: relative; }
    }
    /* Use the video's proportions when available and a 480 × 270 example otherwise. */
    .preview .caption-stack {
      position: absolute; left: 2px; right: 2px;
      --video-inset: 0px; --video-height: 100cqh;
      --size: calc(var(--preview-font-ratio, 5.55556) * 1cqh);
      --pixel: calc(var(--preview-pixel-ratio, .37037) * 1cqh);
    }
    fieldset { min-width: 0; margin: 8px 0 0; padding: 4px 10px; border: 1px solid #3a4a40; border-radius: 8px; }
    legend { padding: 0 4px; font-size: 12px; font-weight: 650; color: #c2d5c7; }
    .appearance-field {
      display: grid; grid-template-columns: minmax(0, 1fr) minmax(56px, .7fr) auto;
      align-items: center; gap: 6px; min-height: 36px; font-size: 12px;
    }
    .appearance-field + .appearance-field { border-top: 1px solid #314036; }
    .appearance-field select { grid-column: 2 / 4; min-height: 29px; }
    input[type="range"] { width: 100%; min-width: 0; margin: 0; }
    input[type="color"] { grid-column: 2 / 4; justify-self: end; width: 42px; height: 27px; padding: 3px; border: 1px solid #4a5a50; border-radius: 6px; background: #202b24; }
    .value { min-width: 4em; color: #d2ded4; text-align: right; font-variant-numeric: tabular-nums; }
    /* The upper cue grows up from the split, and the lower cue grows down from it. */
    /* Text size stops growing on large videos, so the bottom distance is measured against at most 1000px. */
    .caption-stack {
      --pixel: 1px;
      --second-line: calc(var(--size) * var(--caption-second-size) * 1.42);
      --second-reserve: calc(var(--size) * var(--caption-second-size) * 2.64);
      --first-line: calc(var(--size) * var(--caption-first-size) * 1.42);
      --gap: min(calc(var(--caption-gap) * var(--pixel)), calc(var(--video-height) * .2));
      --position-span: min(calc(1000 * var(--pixel)), var(--video-height));
      --lower-limit: calc(var(--video-height) - var(--gap) - min(var(--first-line), (var(--video-height) - var(--gap)) / 2));
      /* Keep room for two rows at the default position and leave travel at both slider limits. */
      --lower-origin: min(calc(var(--lower-limit) * .9), max(var(--second-line), calc(var(--second-reserve) - var(--position-span) * .1)));
      --position-travel: min(var(--position-span), calc((var(--lower-limit) - var(--lower-origin)) / .4));
      --lower-space: calc(var(--lower-origin) + var(--position-travel) * var(--caption-offset));
      display: flex; flex-direction: column; align-items: center;
      bottom: calc(var(--video-inset) + var(--lower-space) + var(--gap));
      pointer-events: none; text-align: center;
    }
    .caption-stack > :first-child { flex: none; }
    .caption-stack > :nth-child(2) {
      position: absolute; top: calc(100% + var(--gap)); left: 0; right: 0;
      width: fit-content; margin-inline: auto;
    }
    .subs { position: absolute; }
    :is(.line, .cue) {
      max-width: 95%; padding: .1em .45em; border-radius: .2em;
      background: rgb(8 10 9 / var(--caption-backdrop));
      color: var(--caption-first-color);
      font: var(--caption-weight) calc(var(--size) * var(--caption-first-size))/1.22 var(--caption-font);
      white-space: pre-line; overflow-wrap: anywhere; text-shadow: var(--caption-edge);
    }
    :is(.line, .cue) + :is(.line, .cue) {
      font-size: calc(var(--size) * var(--caption-second-size));
      color: var(--caption-second-color);
    }
    .line:empty { display: none; }
  `);
  const extra = new CSSStyleSheet();
  extra.replaceSync(`
    .switch-row { display: flex; align-items: center; gap: 12px; margin: 4px 0 10px; cursor: pointer; }
    .switch-row > span { flex: 1; font-weight: 600; }
    .switch-row small { display: block; font-weight: 400; color: #bac8bf; font-size: 12px; }
    input[role="switch"] {
      appearance: none; flex: none; width: 38px; height: 22px; margin: 0; border-radius: 11px;
      background: #3a4a40; position: relative; transition: background .15s;
    }
    input[role="switch"]::before {
      content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px;
      border-radius: 50%; background: #e6eee8; transition: transform .15s;
    }
    input[role="switch"]:checked { background: #6fbf5a; }
    input[role="switch"]:checked::before { transform: translateX(16px); background: #fff; }
    .seg-row { display: grid; grid-template-columns: 64px 1fr; align-items: center; gap: 8px; min-height: 36px; }
    .seg-row + .seg-row { border-top: 1px solid #314036; }
    .seg-label { font-size: 12px; font-weight: 600; color: #e1eae3; }
    .segmented { display: flex; padding: 3px; gap: 3px; border-radius: 8px; background: #0d1511; }
    .segmented label { flex: 1; position: relative; }
    .segmented input { position: absolute; inset: 0; opacity: 0; margin: 0; }
    .segmented span { display: block; padding: 4px 6px; border-radius: 6px; text-align: center; font-size: 12px; color: #becbc1; }
    .segmented input:checked + span { background: #263b2c; color: #dcf9d4; font-weight: 600; }
    .segmented input:focus-visible + span { outline: 2px solid #cbf9b9; outline-offset: 1px; }
    .lang-grid { display: grid; grid-template-columns: 1fr auto; gap: 0 8px; align-items: end; }
    .lang-grid .field { margin: 6px 0; }
    .swap { grid-column: 2; grid-row: 1 / 3; align-self: center; padding: 6px 9px; }
    .menu {
      color-scheme: dark; position: absolute; width: 250px; padding: 12px;
      border: 1px solid #435149; border-radius: 14px; background: #151d19; color: #f0f5ee;
      box-shadow: 0 14px 44px #0009; font: 14px/1.4 system-ui, sans-serif; pointer-events: auto; text-align: left;
    }
    .menu .switch-row { margin-top: 0; }
    .menu .settings { width: 100%; margin-top: 10px; }
    .toast {
      color-scheme: dark; position: absolute; display: flex; align-items: center; gap: 8px;
      max-width: min(460px, calc(100% - 24px)); padding: 8px 8px 8px 14px; transform: translateX(-50%);
      border: 1px solid #435149; border-radius: 12px; background: #151d19f0; color: #f0f5ee;
      box-shadow: 0 10px 30px #0008; font: 13px/1.4 system-ui, sans-serif; pointer-events: auto;
    }
    .toast p { margin: 0; flex: 1; }
    .toast .dismiss { min-height: 28px; width: 28px; padding: 0; border-color: transparent; background: transparent; font-size: 18px; }
    .tabs button { padding: 6px 4px; font-size: 13px; }
    .shortcut-row { display: grid; grid-template-columns: 1fr 64px; align-items: center; gap: 8px; min-height: 38px; font-size: 13px; }
    .shortcut-row + .shortcut-row { border-top: 1px solid #314036; }
    .shortcut-row button { min-height: 30px; padding: 3px 8px; font-family: ui-monospace, monospace; }
    .shortcut-row button[aria-pressed="true"] { border-color: #c0efaf; color: #c0efaf; }
    .float { position: absolute; display: flex; pointer-events: auto; transition: opacity .2s; }
    .float.idle { opacity: 0; pointer-events: none; }
    :host([data-first="hide"]) .subs .line:nth-child(1),
    :host([data-second="hide"]) .subs .line:nth-child(2) { visibility: hidden; }
    :host([data-first="blur"]) .subs .line:nth-child(1):not(.reveal),
    :host([data-second="blur"]) .subs .line:nth-child(2):not(.reveal) { filter: blur(.35em); }
  `);
  const toggleCss = new CSSStyleSheet();
  toggleCss.replaceSync(`
    :host { all: initial !important; display: inline-flex !important; align-items: center !important; height: var(--intertitles-height, 36px) !important; vertical-align: middle !important; pointer-events: auto !important; flex: none !important; position: relative !important; z-index: 1 !important; }
    .split { display: inline-flex; align-items: stretch; height: 100%; border-radius: 999px; }
    :host([data-floating]) .split { background: rgb(12 16 14 / .72); border: 1px solid rgb(255 255 255 / .18); height: 34px; }
    button { all: unset; box-sizing: border-box; display: grid; place-items: center; cursor: pointer; height: 100%; color: #fff; border-radius: 999px; }
    button:hover { background: rgb(255 255 255 / .12); }
    button:focus-visible { outline: 2px solid #cbf9b9; outline-offset: -2px; }
    .main { padding: 0 6px 0 10px; }
    .more { padding: 0 8px 0 4px; }
    .mark { width: 22px; height: 16px; opacity: .8; }
    [aria-pressed="true"] .mark { color: #c0efaf; opacity: 1; background: rgb(192 239 175 / .16); }
    svg { width: 12px; height: 12px; fill: none; stroke: currentColor; stroke-width: 2; }
  `);
  const stopEvents = [
    'click',
    'dblclick',
    'mousedown',
    'mouseup',
    'pointerdown',
    'pointerup',
    'keydown',
    'keyup',
    'wheel'
  ];
  function isolate(el) {
    for (const event of stopEvents) el.addEventListener(event, (e) => e.stopPropagation());
  }
  function segmented(label, group) {
    const row = node('div', null, { className: 'seg-row' }),
      title = node('span', label, { className: 'seg-label', id: group + '-label' }),
      box = node('div', null, { className: 'segmented' });
    box.setAttribute('role', 'radiogroup');
    box.setAttribute('aria-labelledby', title.id);
    const inputs = {};
    for (const [value, text] of [
      ['show', 'Show'],
      ['blur', 'Blur'],
      ['hide', 'Hide']
    ]) {
      const wrap = node('label'),
        input = node('input', null, { type: 'radio', name: group, value });
      input.setAttribute('aria-label', label + ' ' + text.toLowerCase());
      wrap.append(input, node('span', text));
      box.append(wrap);
      inputs[value] = input;
    }
    row.append(title, box);
    return { row, inputs };
  }
  function switchRow(text, hint) {
    const row = node('label', null, { className: 'switch-row' }),
      input = node('input', null, { type: 'checkbox' }),
      copy = node('span', text);
    input.setAttribute('role', 'switch');
    if (hint) copy.append(node('small', hint));
    row.append(copy, input);
    return { row, input };
  }
  function field(label) {
    const wrap = node('label', null, { className: 'field' }),
      select = node('select');
    select.setAttribute('aria-label', label);
    wrap.append(node('span', label, { className: 'caption' }), select);
    return { wrap, select };
  }

  function createToggle() {
    const host = node('div');
    host.id = 'intertitles-toggle';
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.adoptedStyleSheets = [markCss, toggleCss];
    const split = node('div', null, { className: 'split' }),
      main = node('button', null, { className: 'main' }),
      more = node('button', null, { className: 'more' }),
      mark = node('span', null, { className: 'mark' });
    mark.setAttribute('aria-hidden', 'true');
    mark.append(node('i'), node('i'));
    main.append(mark);
    main.setAttribute('aria-label', 'LingoByLine subtitles');
    main.setAttribute('aria-pressed', 'false');
    more.setAttribute('aria-label', 'LingoByLine menu');
    more.setAttribute('aria-haspopup', 'dialog');
    more.setAttribute('aria-expanded', 'false');
    more.innerHTML = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5"/></svg>';
    split.append(main, more);
    shadow.append(split);
    isolate(split);
    return {
      host,
      main,
      more,
      setOn(on) {
        main.setAttribute('aria-pressed', String(on));
        main.title = on ? 'Turn LingoByLine off' : 'Turn LingoByLine on';
      }
    };
  }

  function create(provider) {
    const host = node('div');
    host.id = 'intertitles-controls';
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.adoptedStyleSheets = [markCss, css, extra];
    const panel = node('section', null, { className: 'panel', hidden: true });
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'LingoByLine settings');
    const head = node('div', null, { className: 'panel-header' }),
      brand = node('div'),
      icon = node('span', null, { className: 'mark' });
    icon.setAttribute('aria-hidden', 'true');
    icon.append(node('i'), node('i'));
    brand.append(node('h1', 'LingoByLine'), node('small', provider));
    const close = node('button', '×', { className: 'close', title: 'Close settings' });
    close.setAttribute('aria-label', 'Close settings');
    head.append(icon, brand, close);

    // General
    const enabled = switchRow('Show LingoByLine on ' + provider, 'New titles start with your default languages.');
    const langFieldset = node('fieldset'),
      langGrid = node('div', null, { className: 'lang-grid' }),
      langFirst = field('Learning language · line 1'),
      langSecond = field('Native language · line 2'),
      swap = node('button', '⇅', { className: 'swap', title: 'Swap lines' });
    swap.setAttribute('aria-label', 'Swap lines');
    langGrid.append(langFirst.wrap, swap, langSecond.wrap);
    langFieldset.append(
      node('legend', 'Default languages'),
      langGrid,
      node('p', 'Chrome translates line 2 on this device when a title has no track for it.', {
        className: 'hint'
      })
    );
    const visFieldset = node('fieldset'),
      visFirst = segmented('Line 1', 'general-first'),
      visSecond = segmented('Line 2', 'general-second');
    visFieldset.append(node('legend', 'Line visibility'), visFirst.row, visSecond.row);
    const autoPause = switchRow('Pause after each line', 'Press the player’s play key to continue.');
    const generalBody = node('div', null, { className: 'screen-body' });
    generalBody.append(enabled.row, langFieldset, visFieldset, autoPause.row);
    const generalDone = node('button', 'Done', { className: 'apply' });
    const generalActions = node('div', null, { className: 'actions' });
    generalActions.append(generalDone);

    // Tracks
    const catalog = node('div', null, { className: 'catalog' }),
      count = node('span'),
      refresh = node('button', 'Rescan', { className: 'refresh' });
    catalog.append(count, refresh);
    const first = field('First line'),
      second = field('Second line'),
      source = field('Translate from'),
      target = field('Translate into');
    const advanced = node('details'),
      summary = node('summary', 'Advanced translation');
    const toggle = node('label', null, { className: 'row' }),
      ai = node('input', null, { type: 'checkbox' });
    toggle.append(ai, document.createTextNode('Translate the second line with Chrome'));
    const options = node('div', null, { hidden: true }),
      hint = node('p', null, { className: 'hint' }),
      useProvider = node('button', 'Use provider tracks', { className: 'use-provider', hidden: true });
    hint.setAttribute('role', 'status');
    options.append(source.wrap, target.wrap, hint, useProvider);
    advanced.append(summary, toggle, options);
    const status = node('p', null, { className: 'status' });
    status.setAttribute('role', 'status');
    // A plain container: a footer here would add a contentinfo landmark to the host page.
    const buttons = node('div', null, { className: 'actions' }),
      stop = node('button', 'Turn off', { hidden: true }),
      apply = node('button', 'Show subtitles', { className: 'apply' });
    buttons.append(stop, apply);
    const tracksBody = node('div', null, { className: 'screen-body' });
    tracksBody.append(catalog, first.wrap, second.wrap, advanced);

    // Appearance
    const appearance = IntertitleAppearance.create(node, host);
    appearance.body.classList.add('screen-body');
    const done = node('button', 'Done', { className: 'apply' });
    const appearanceActions = node('div', null, { className: 'actions' });
    appearanceActions.append(appearance.reset, done);

    // Shortcuts
    const shortcutsBody = node('div', null, { className: 'screen-body' }),
      shortcutKeys = {};
    const shortcutsSet = node('fieldset');
    shortcutsSet.append(node('legend', 'Keys while a title plays'));
    for (const [action, { label }] of Object.entries(IntertitlePrefs.shortcuts)) {
      const row = node('div', null, { className: 'shortcut-row' }),
        title = node('span', label, { id: 'shortcut-' + action }),
        key = node('button');
      key.setAttribute('aria-describedby', title.id);
      key.dataset.action = action;
      row.append(title, key);
      shortcutsSet.append(row);
      shortcutKeys[action] = key;
    }
    const shortcutsHint = node(
      'p',
      'Choose a key, then press a new one. Backspace turns a shortcut off. Shortcuts replace the player’s own use of a key.',
      { className: 'hint' }
    );
    const shortcutsStatus = node('p', null, { className: 'status' });
    shortcutsStatus.setAttribute('role', 'status');
    shortcutsBody.append(shortcutsSet, shortcutsHint, shortcutsStatus);
    const shortcutsReset = node('button', 'Reset shortcuts'),
      shortcutsDone = node('button', 'Done', { className: 'apply' }),
      shortcutsActions = node('div', null, { className: 'actions' });
    shortcutsActions.append(shortcutsReset, shortcutsDone);

    const tabs = node('div', null, { className: 'tabs' });
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Subtitle settings');
    const views = [
      ['General', generalBody, generalActions],
      ['Tracks', tracksBody, buttons],
      ['Appearance', appearance.body, appearanceActions],
      ['Shortcuts', shortcutsBody, shortcutsActions]
    ].map(([label, body, actions]) => {
      const id = label.toLowerCase();
      const tab = node('button', label, { id: id + '-tab' });
      const screen = node('div', null, { id, className: 'screen' });
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', id);
      screen.setAttribute('role', 'tabpanel');
      screen.setAttribute('aria-labelledby', tab.id);
      screen.append(body, actions);
      tabs.append(tab);
      return { id, tab, screen };
    });
    let active = 0;
    function showTab(index, focus = false) {
      if (typeof index === 'string') index = Math.max(0, views.findIndex((v) => v.id === index));
      // Hiding the panel that holds focus would drop focus to the page.
      if (!views[index].screen.contains(shadow.activeElement) && panel.contains(shadow.activeElement))
        focus = true;
      active = index;
      views.forEach(({ tab, screen }, i) => {
        const selected = index === i;
        tab.setAttribute('aria-selected', selected);
        tab.tabIndex = selected ? 0 : -1;
        screen.hidden = !selected;
      });
      if (focus) views[index].tab.focus({ preventScroll: true });
    }
    views.forEach(({ tab }, index) => {
      tab.onclick = () => showTab(index);
      tab.onkeydown = (e) => {
        const last = views.length - 1;
        const next = {
          ArrowLeft: index ? index - 1 : last,
          ArrowRight: index === last ? 0 : index + 1,
          Home: 0,
          End: last
        }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        showTab(next, true);
      };
    });
    showTab(1);
    panel.append(head, tabs, status, ...views.map(({ screen }) => screen));

    // Quick menu opened from the control-bar button.
    const menu = node('section', null, { className: 'menu', hidden: true });
    menu.setAttribute('role', 'dialog');
    menu.setAttribute('aria-label', 'LingoByLine quick menu');
    const menuEnabled = switchRow('Subtitles on ' + provider),
      menuFirst = segmented('Line 1', 'menu-first'),
      menuSecond = segmented('Line 2', 'menu-second'),
      menuPause = switchRow('Pause after each line'),
      menuTranscript = switchRow('Transcript'),
      settings = node('button', 'Open settings', { className: 'settings' });
    menu.append(menuEnabled.row, menuFirst.row, menuSecond.row, menuPause.row, menuTranscript.row, settings);

    const toast = node('div', null, { className: 'toast', hidden: true }),
      toastText = node('p'),
      toastAction = node('button', null, { hidden: true }),
      toastDismiss = node('button', '×', { className: 'dismiss' });
    toastText.setAttribute('role', 'status');
    toastDismiss.setAttribute('aria-label', 'Dismiss');
    toast.append(toastText, toastAction, toastDismiss);

    const float = node('div', null, { className: 'float', hidden: true });

    const subs = node('div', null, { className: 'subs caption-stack' }),
      lines = [
        node('div', null, { className: 'line', dir: 'auto' }),
        node('div', null, { className: 'line', dir: 'auto' })
      ];
    subs.append(...lines);
    const transcript = IntertitleTranscript.create(node, shadow);
    shadow.append(subs, transcript.panel, float, toast, menu, panel);
    for (const el of [panel, menu, toast, transcript.panel]) isolate(el);
    return {
      host,
      shadow,
      panel,
      count,
      refresh,
      close,
      done,
      generalDone,
      showTab,
      showTracks: (focus) => showTab('tracks', focus),
      get activeTab() {
        return views[active].id;
      },
      get editingAppearance() {
        return views[active].id === 'appearance';
      },
      appearance,
      first: first.select,
      second: second.select,
      secondWrap: second.wrap,
      source: source.select,
      target: target.select,
      ai,
      options,
      hint,
      useProvider,
      status,
      stop,
      apply,
      subs,
      lines,
      advanced,
      enabled: [enabled.input, menuEnabled.input],
      autoPause: [autoPause.input, menuPause.input],
      transcriptSwitch: menuTranscript.input,
      transcript,
      shortcutKeys,
      shortcutsStatus,
      shortcutsReset,
      shortcutsDone,
      langFirst: langFirst.select,
      langSecond: langSecond.select,
      swap,
      visibility: { first: [visFirst.inputs, menuFirst.inputs], second: [visSecond.inputs, menuSecond.inputs] },
      menu,
      settings,
      toast,
      toastText,
      toastAction,
      toastDismiss,
      float
    };
  }
  return { create, createToggle };
})();
