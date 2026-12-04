const IntertitlePicker = (() => {
  function node(tag, text, props = {}) {
    const el = Object.assign(document.createElement(tag), props);
    if (text) el.textContent = text;
    return el;
  }
  const markCss = new CSSStyleSheet();
  markCss.replaceSync(`
    .mark {
      display: grid; align-content: center; justify-items: center;
      gap: var(--mark-gap, 2px); padding-top: var(--mark-lower, 3px); box-sizing: border-box;
    }
    .mark i {
      width: 76%; height: var(--mark-stroke, 1.5px); border-radius: 999px;
      background: var(--mark-first, currentColor);
    }
    .mark i + i { width: 45%; height: var(--mark-second-stroke, var(--mark-stroke, 1.5px)); }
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
      width: min(390px, calc(100vw - 24px));
      max-height: calc(100vh - 24px);
      overflow: hidden;
      border: 1px solid #536454;
      border-radius: 18px;
      background: #17211b;
      color: #f0f5ee;
      box-shadow: 0 18px 56px #000a;
      font: 14px/1.4 system-ui, sans-serif;
      pointer-events: auto;
      text-align: left;
    }
    .panel-header, .actions, .video-state { display: flex; align-items: center; gap: 10px; }
    .panel-header { padding: 16px; border-bottom: 1px solid #35443a; }
    h1 { margin: 0; font-size: 18px; line-height: 1.15; letter-spacing: -.03em; }
    .panel-header small { display: block; margin-top: 3px; color: #bac8bf; font-size: 12px; }
    .mark {
      --mark-stroke: 4.25px; --mark-second-stroke: 3.6px; --mark-gap: 2px; --mark-lower: 2.5px;
      --mark-first: #17341f;
      width: 32px; height: 32px; background: #c0efaf; border-radius: 6px; flex: none;
    }
    button, select, input { font: inherit; }
    button, select, input { cursor: pointer; }
    button {
      min-height: 34px; border: 1px solid #4a5a50; border-radius: 8px;
      background: #242f28; color: inherit; padding: 6px 11px; font-weight: 600;
    }
    button:hover { filter: brightness(1.15); }
    button:disabled, select:disabled { cursor: default; opacity: .5; }
    .panel-header .power { margin-left: auto; }
    .close { width: 34px; border-color: transparent; background: transparent; color: #d7e1d9; padding: 0; font-size: 23px; }
    .tabs { display: flex; gap: 4px; margin: 0 16px 12px; padding: 4px; border-radius: 10px; background: #0d1511; }
    .tabs button {
      flex: 1 1 auto; min-width: 0; padding-inline: 5px; border-color: transparent;
      background: transparent; color: #becbc1; font-size: 13px; white-space: nowrap;
    }
    @media (max-width: 360px) {
      .tabs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    .tabs button[aria-selected="true"] { background: #263b2c; color: #dcf9d4; }
    .screen { display: flex; flex-direction: column; min-height: 0; }
    .screen-body { overflow: auto; overscroll-behavior: contain; padding: 0 16px 12px; }
    .video-state { justify-content: space-between; flex-wrap: wrap; margin-bottom: 12px; }
    .video-mode { margin: 0; color: #d6e9d2; font-weight: 600; }
    .playing-source { display: block; color: #bac8bf; font-size: 12px; margin: -2px 0 5px; overflow-wrap: anywhere; }
    .translation-options { padding-inline-start: 10px; border-inline-start: 2px solid #435149; }
    .video-tools { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .refresh { background: none; border: none; color: #c0efaf; padding: 4px 6px; }
    .field { display: block; margin: 9px 0; }
    .caption { display: block; margin-bottom: 4px; color: #e1eae3; font-weight: 600; }
    select { width: 100%; min-width: 0; min-height: 36px; padding: 5px 8px; border: 1px solid #4a5a50; border-radius: 7px; background: #202b24; color: #f4f7f3; }
    input { accent-color: #c0efaf; }
    .hint, .status { font-size: 12px; color: #bac8bf; margin: 8px 0 0; }
    .use-provider, .custom-note button { margin-top: 8px; font-size: 12px; }
    .custom-note { margin-bottom: 6px; }
    .status:empty { display: none; }
    .actions { justify-content: space-between; padding: 11px 16px; border-top: 1px solid #35443a; }
    .apply { margin-left: auto; background: #c0efaf; border-color: #c0efaf; color: #17341f; }
    :focus-visible { outline: 2px solid #c0efaf; outline-offset: 2px; }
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
    input[role="switch"]:checked { background: #c0efaf; }
    input[role="switch"]:checked::before { transform: translateX(16px); background: #17341f; }
    .seg-row { display: grid; grid-template-columns: 64px 1fr; align-items: center; gap: 8px; min-height: 36px; }
    .seg-row + .seg-row { border-top: 1px solid #314036; }
    .seg-label { font-size: 12px; font-weight: 600; color: #e1eae3; }
    .segmented { display: flex; padding: 3px; gap: 3px; border-radius: 8px; background: #0d1511; }
    .segmented label { flex: 1; position: relative; }
    .segmented input { position: absolute; inset: 0; opacity: 0; margin: 0; }
    .segmented span { display: block; padding: 4px 6px; border-radius: 6px; text-align: center; font-size: 12px; color: #becbc1; }
    .segmented input:checked + span { background: #263b2c; color: #dcf9d4; font-weight: 600; }
    .segmented input:focus-visible + span { outline: 2px solid #c0efaf; outline-offset: 1px; }
    .service-list { margin-top: 14px; padding-top: 10px; border-top: 1px solid #35443a; }
    .service-title { margin: 0 0 2px; font-size: 13px; font-weight: 650; }
    .service-note { margin: 0 0 6px; color: #bac8bf; font-size: 12px; }
    .lang-grid { display: grid; grid-template-columns: 1fr auto; gap: 0 8px; align-items: end; }
    .lang-grid .field { margin: 6px 0; }
    .swap { grid-column: 2; grid-row: 1 / 3; align-self: center; padding: 6px 9px; }
    .welcome {
      color-scheme: dark; position: absolute; width: min(340px, calc(100% - 24px)); padding: 14px;
      transform: translateX(-50%); border: 1px solid #435149; border-radius: 14px; background: #151d19;
      color: #f0f5ee; box-shadow: 0 14px 44px #0009; font: 14px/1.4 system-ui, sans-serif;
      pointer-events: auto; text-align: left;
    }
    .welcome-head { display: flex; align-items: center; gap: 10px; }
    .welcome h2 { margin: 0; flex: 1; font-size: 16px; line-height: 1.2; letter-spacing: -.02em; }
    .welcome .mark { width: 28px; height: 28px; --mark-stroke: 3.7px; --mark-second-stroke: 3.2px; --mark-lower: 2px; }
    .welcome .close { margin-right: -6px; }
    .welcome p { margin: 8px 0 4px; color: #bac8bf; font-size: 12.5px; }
    .welcome .field { margin: 8px 0; }
    .welcome .apply { width: 100%; margin-top: 8px; min-height: 38px; }
    .quick {
      color-scheme: dark; position: absolute; width: 280px; max-width: calc(100% - 16px); padding: 12px; overflow: auto;
      border: 1px solid #435149; border-radius: 14px; background: #151d19; color: #f0f5ee;
      box-shadow: 0 14px 44px #0009; font: 14px/1.4 system-ui, sans-serif; pointer-events: auto; text-align: left;
    }
    .quick .field { margin: 0 0 4px; }
    .quick .field:not(:first-of-type) { margin-top: 10px; }
    .quick .caption { font-size: 12px; }
    .quick .seg-row { grid-template-columns: 1fr; min-height: 0; border-top: 0; }
    .quick .seg-label { display: none; }
    .quick .switch-row { margin: 0; min-height: 34px; }
    .quick .toggles, .quick .all { margin-top: 10px; padding-top: 8px; border-top: 1px solid #314036; }
    .quick .turn-on { width: 100%; margin-bottom: 10px; }
    .quick .all { display: flex; justify-content: space-between; width: 100%; min-height: 0; padding: 8px 2px 0;
      border-width: 1px 0 0; border-radius: 0; background: none; color: #c0efaf; }
    .quick .status { margin-top: 6px; }
    .quick :is(.segmented, .switch-row):has(input:disabled) { opacity: .5; cursor: default; }
    .quick input:disabled { cursor: default; }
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
    .float { position: absolute; display: flex; pointer-events: auto; }
    @media (prefers-reduced-motion: no-preference) {
      .float { transition: opacity .2s; }
    }
    @media (hover: hover) {
      .float.idle:not(:focus-within) { opacity: 0; pointer-events: none; }
    }
    :host([data-first="hide"]) .subs .line:nth-child(1),
    :host([data-second="hide"]) .subs .line:nth-child(2) { visibility: hidden; }
    :host([data-first="blur"]) .subs .line:nth-child(1):not(.reveal),
    :host([data-second="blur"]) .subs .line:nth-child(2):not(.reveal) { filter: blur(.35em); }
  `);
  // The player button: [ LingoByLine logo | options ] in one outlined pill, sized from the site's own controls.
  const toggleCss = new CSSStyleSheet();
  toggleCss.replaceSync(`
    :host {
      all: initial !important; box-sizing: border-box !important; display: inline-flex !important;
      align-items: center !important; justify-content: center !important; flex: none !important;
      height: var(--h, 34px) !important; margin: 0 6px !important; vertical-align: middle !important;
      position: relative !important; z-index: 1 !important; pointer-events: auto !important;
      color: #fff !important; cursor: default !important;
    }
    :host(:not([data-native])) { margin: 0 !important; pointer-events: inherit !important; }
    [hidden] { display: none !important; }
    .group {
      --g: clamp(24px, calc(var(--h, 34px) * .7), 40px);
      box-sizing: border-box; display: inline-flex; align-items: stretch; height: var(--g);
      border: 1.5px solid rgb(255 255 255 / .6); border-radius: 999px;
    }
    :host(:not([data-native])) .group { --g: 34px; background: rgb(12 16 14 / .72); }
    .group[data-state="on"] { border-color: #c0efaf; }
    .group[data-state="waiting"] { border-color: rgb(192 239 175 / .7); }
    button {
      all: unset; box-sizing: border-box; display: grid; place-items: center; cursor: pointer;
      width: calc(var(--g) * 1.15); color: inherit;
    }
    .main {
      display: inline-flex; align-items: center; gap: calc(var(--g) * .2); width: auto;
      padding: 0 calc(var(--g) * .26) 0 calc(var(--g) * .38); border-radius: 999px 0 0 999px;
    }
    .name { color: #c0efaf; font: 650 calc(var(--g) * .37)/1 system-ui, sans-serif; letter-spacing: -.01em; white-space: nowrap; }
    :host([data-brief]) .name { display: none; }
    :host([data-brief]) .main { padding: 0 calc(var(--g) * .26) 0 calc(var(--g) * .3); }
    .more { border-radius: 0 999px 999px 0; padding-right: 2px; border-left: 1px solid rgb(255 255 255 / .3); }
    .group:not([data-state="off"]) .more { border-left-color: rgb(192 239 175 / .45); }
    button:hover { background: rgb(255 255 255 / .14); }
    button:focus-visible { outline: 2px solid #c0efaf; outline-offset: 2px; }
    svg { display: block; fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; }
    .main svg { width: calc(var(--g) * .66); height: calc(var(--g) * .66); stroke-width: 1.8; }
    .more svg { width: calc(var(--g) * .54); height: calc(var(--g) * .54); stroke-width: 2; }
    /* The name and logo keep their colors. The outline carries the state. */
    .tile { fill: #c0efaf; stroke: #c0efaf; }
    .bars { stroke: #17341f; stroke-width: 2.3; }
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
  function field(label, descriptionId, prefix = 'input-') {
    const wrap = node('div', null, { className: 'field' }),
      select = node('select', null, { id: prefix + label.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-') }),
      caption = node('label', label, { className: 'caption', htmlFor: select.id });
    wrap.append(caption);
    const description = descriptionId && node('span', null, { className: 'playing-source', id: descriptionId });
    if (description) {
      select.setAttribute('aria-describedby', description.id);
      wrap.append(description);
    }
    wrap.append(select);
    return { wrap, select, description };
  }

  function createToggle() {
    const host = node('div');
    host.id = 'intertitles-toggle';
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.adoptedStyleSheets = [toggleCss];
    const group = node('div', null, { className: 'group' }),
      main = node('button', null, { className: 'main' }),
      more = node('button', null, { className: 'more' });
    group.dataset.state = 'off';
    main.innerHTML =
      '<span class="name" aria-hidden="true">LingoByLine</span><svg viewBox="0 0 24 24" aria-hidden="true"><rect class="tile" x="2.6" y="5" width="18.8" height="14" rx="3.6"/>' +
      '<path class="bars" d="M6.8 11.3h10.4M9 15.1h6"/></svg>';
    main.setAttribute('aria-label', 'LingoByLine');
    main.setAttribute('aria-pressed', 'false');
    more.setAttribute('aria-label', 'LingoByLine options');
    more.setAttribute('aria-haspopup', 'dialog');
    more.setAttribute('aria-expanded', 'false');
    more.title = 'LingoByLine options';
    // Sliders, not a gear: YouTube's own settings gear sits two buttons away.
    more.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 5h-7M10 5H3M21 12h-9M8 12H3M21 19h-5M12 19H3M14 3v4M8 10v4M16 17v4"/></svg>';
    group.append(main, more);
    shadow.append(group);
    isolate(group);
    return {
      host,
      main,
      more,
      // off: not on for this site. on: subtitles are showing. waiting: on with nothing to show yet.
      setState(state, reason) {
        group.dataset.state = state;
        main.setAttribute('aria-pressed', String(state !== 'off'));
        main.title =
          state === 'off' ? 'Turn LingoByLine on' : state === 'on' ? 'Turn LingoByLine off' : reason || 'LingoByLine is on';
      }
    };
  }

  function create(provider, serviceId) {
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
    // On or off for this site, on every tab.
    const enabled = node('input', null, { type: 'checkbox', className: 'power' });
    enabled.setAttribute('role', 'switch');
    enabled.setAttribute('aria-label', 'LingoByLine on ' + provider);
    enabled.title = 'LingoByLine on ' + provider;
    head.append(icon, brand, enabled, close);

    // General
    const langFieldset = node('fieldset'),
      langGrid = node('div', null, { className: 'lang-grid' }),
      langFirst = field('Learning language · line 1'),
      langSecond = field('Native language · line 2'),
      swap = node('button', '⇅', { className: 'swap', title: 'Swap lines' });
    swap.setAttribute('aria-label', 'Swap lines');
    langGrid.append(langFirst.wrap, swap, langSecond.wrap);
    // Shown while the current video plays a custom pick, which these languages do not change.
    const customNote = node('div', null, { className: 'custom-note', hidden: true }),
      generalUseDefaults = node('button', 'Use defaults', { type: 'button' });
    customNote.append(
      node('p', 'This video uses a custom selection and ignores these languages.', { className: 'hint' }),
      generalUseDefaults
    );
    langFieldset.append(
      node('legend', 'Default languages'),
      langGrid,
      node('p', 'Chrome translates line 2 on this device when a title has no track for it.', {
        className: 'hint'
      }),
      customNote
    );
    const visFieldset = node('fieldset'),
      visFirst = segmented('Line 1', 'general-first'),
      visSecond = segmented('Line 2', 'general-second');
    visFieldset.append(node('legend', 'Line visibility'), visFirst.row, visSecond.row);
    const autoPause = switchRow('Pause after each line', 'Press the player’s play key to continue.');
    const transcriptSetting = switchRow('Transcript');
    // Word cards: hover a word of line 1 while the video is paused.
    const wordsFieldset = node('fieldset'),
      wordsSetting = switchRow('Word cards', 'Pause, then rest the pointer on a word in line 1.'),
      wordsLanguage = field('Explain words in'),
      wordsHint = node('p', null, { className: 'hint' }),
      wordsOpen = node('button', 'My words', { type: 'button', className: 'words-open' });
    wordsLanguage.select.replaceChildren(
      ...IntertitlePrefs.translatorLanguages
        .map((code) => ({ code, direct: IntertitlePrefs.modelLanguages.includes(code), name: IntertitlePrefs.name(code) }))
        .sort((a, b) => b.direct - a.direct || a.name.localeCompare(b.name))
        .map((l) => new Option(l.direct ? l.name : l.name + ' · translated', l.code))
    );
    wordsFieldset.append(node('legend', 'Word cards'), wordsSetting.row, wordsLanguage.wrap, wordsHint, wordsOpen);
    const serviceList = node('section', null, { className: 'service-list' }),
      serviceSwitches = {};
    serviceList.append(
      node('h2', 'Other sites', { className: 'service-title' }),
      node('p', 'LingoByLine works on each site you switch on.', { className: 'service-note' })
    );
    for (const [id, label] of Object.entries(IntertitlePrefs.services)) {
      if (id === serviceId) continue;
      const service = switchRow(label);
      service.input.onchange = () =>
        IntertitlePrefs.set({ ['enabled.' + id]: service.input.checked }).catch(() => {
          status.textContent = 'Chrome could not save this setting.';
        });
      serviceList.append(service.row);
      serviceSwitches[id] = service.input;
    }
    const generalBody = node('div', null, { className: 'screen-body' });
    generalBody.append(langFieldset, visFieldset, autoPause.row, transcriptSetting.row, wordsFieldset, serviceList);
    const generalDone = node('button', 'Done', { className: 'apply' });
    const generalActions = node('div', null, { className: 'actions' });
    generalActions.append(generalDone);

    // This video
    const videoState = node('div', null, { className: 'video-state' }),
      videoMode = node('p', null, { className: 'video-mode' }),
      enableVideo = node('button', 'Turn on', { type: 'button', hidden: true }),
      useDefaults = node('button', 'Use defaults', { type: 'button', hidden: true });
    videoMode.setAttribute('role', 'status');
    videoState.append(videoMode, enableVideo, useDefaults);
    const first = field('Line 1', 'playing-line-1'),
      second = field('Line 2', 'playing-line-2'),
      source = field('Translate from'),
      target = field('Translate into');
    first.select.required = true;
    const options = node('div', null, { className: 'translation-options', hidden: true }),
      hint = node('p', null, { className: 'hint', id: 'translation-hint' }),
      useProvider = node('button', 'Use provider tracks', { type: 'button', className: 'use-provider', hidden: true });
    hint.setAttribute('role', 'status');
    target.select.setAttribute('aria-describedby', hint.id);
    options.append(source.wrap, target.wrap, hint, useProvider);
    const status = node('p', null, { className: 'status' });
    status.setAttribute('role', 'status');
    const tracksBody = node('div', null, { className: 'screen-body' }),
      tools = node('div', null, { className: 'video-tools' }),
      refresh = node('button', 'Rescan', { type: 'button', className: 'refresh', hidden: true }),
      saveDefaults = node('button', 'Save languages as defaults', { type: 'button', hidden: true });
    tools.append(refresh, saveDefaults);
    tracksBody.append(videoState, first.wrap, second.wrap, options, tools);
    const buttons = node('div', null, { className: 'actions' }),
      apply = node('button', 'Apply to this video', { className: 'apply', type: 'submit' });
    buttons.append(apply);
    const tracksForm = node('form', null, { className: 'screen' });
    tracksForm.setAttribute('aria-labelledby', 'tracks-tab');
    tracksForm.append(tracksBody, buttons);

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
    const shortcutsEnabled = switchRow('Keyboard shortcuts', 'Turn off all shortcuts and keep your assigned keys.');
    shortcutsBody.append(shortcutsEnabled.row, shortcutsSet, shortcutsHint, shortcutsStatus);
    const shortcutsReset = node('button', 'Reset shortcuts'),
      shortcutsDone = node('button', 'Done', { className: 'apply' }),
      shortcutsActions = node('div', null, { className: 'actions' });
    shortcutsActions.append(shortcutsReset, shortcutsDone);

    const tabs = node('div', null, { className: 'tabs' });
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Subtitle settings');
    const views = [
      ['tracks', 'This video', tracksForm],
      ['general', 'General', generalBody, generalActions],
      ['appearance', 'Appearance', appearance.body, appearanceActions],
      ['shortcuts', 'Shortcuts', shortcutsBody, shortcutsActions]
    ].map(([id, label, body, actions]) => {
      const tab = node('button', label, { id: id + '-tab' });
      const screen = node('div', null, { id, className: 'screen' });
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', id);
      screen.setAttribute('role', 'tabpanel');
      screen.setAttribute('aria-labelledby', tab.id);
      screen.append(body);
      if (actions) screen.append(actions);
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
    showTab(0);
    panel.append(head, tabs, status, ...views.map(({ screen }) => screen));

    // First run: choose both languages and turn on, without opening settings.
    const welcome = node('section', null, { className: 'welcome', hidden: true }),
      welcomeHead = node('div', null, { className: 'welcome-head' }),
      welcomeIcon = node('span', null, { className: 'mark' }),
      welcomeClose = node('button', '×', { className: 'close', title: 'Not now' }),
      welcomeFirst = field('Learning language'),
      welcomeSecond = field('Native language'),
      welcomeStart = node('button', 'Turn on LingoByLine', { className: 'apply' });
    welcome.setAttribute('role', 'dialog');
    welcome.setAttribute('aria-label', 'Set up LingoByLine');
    welcomeIcon.setAttribute('aria-hidden', 'true');
    welcomeIcon.append(node('i'), node('i'));
    welcomeClose.setAttribute('aria-label', 'Not now');
    welcomeHead.append(welcomeIcon, node('h2', 'Two subtitles at once'), welcomeClose);
    welcome.append(
      welcomeHead,
      node('p', 'Pick the language you’re learning and your own. LingoByLine shows both lines on ' + provider + ' and the other sites it supports.'),
      welcomeFirst.wrap,
      welcomeSecond.wrap,
      welcomeStart
    );

    // Options for the playing title, opened from the control-bar button. Every change applies at once.
    const quick = node('section', null, { className: 'quick', hidden: true });
    quick.setAttribute('role', 'dialog');
    quick.setAttribute('aria-label', 'LingoByLine options');
    const quickEnable = node('button', 'Turn on for ' + provider, { className: 'apply turn-on', hidden: true }),
      quickFirst = field('Line 1', null, 'quick-'),
      quickSecond = field('Line 2', null, 'quick-'),
      quickVisFirst = segmented('Line 1', 'quick-first'),
      quickVisSecond = segmented('Line 2', 'quick-second'),
      quickToggles = node('div', null, { className: 'toggles' }),
      quickPause = switchRow('Pause after each line'),
      quickTranscript = switchRow('Transcript'),
      quickWords = switchRow('Word cards'),
      quickStatus = node('p', null, { className: 'status' }),
      quickSettings = node('button', 'All settings', { className: 'all' });
    quickStatus.setAttribute('role', 'status');
    quickSettings.append(node('span', '›'));
    quickSettings.lastChild.setAttribute('aria-hidden', 'true');
    quickToggles.append(quickPause.row, quickTranscript.row, quickWords.row);
    quick.append(
      quickEnable,
      quickFirst.wrap,
      quickVisFirst.row,
      quickSecond.wrap,
      quickVisSecond.row,
      quickToggles,
      quickStatus,
      quickSettings
    );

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
    const card = IntertitleWordCard.create(node, shadow);
    shadow.append(subs, transcript.panel, card.panel, float, toast, welcome, quick, panel);
    // Only the words of line 1 take the pointer, and only while paused. A click there is not the player's.
    for (const el of [panel, quick, welcome, toast, transcript.panel, card.panel, lines[0]]) isolate(el);
    return {
      host,
      shadow,
      panel,
      videoMode,
      enableVideo,
      useDefaults,
      customNote,
      generalUseDefaults,
      saveDefaults,
      tracksForm,
      playingSources: [first.description, second.description],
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
      source: source.select,
      target: target.select,
      options,
      hint,
      useProvider,
      status,
      apply,
      subs,
      lines,
      enabled,
      serviceSwitches,
      // Settings first, then the options popover.
      autoPause: [autoPause.input, quickPause.input],
      transcriptSwitch: [transcriptSetting.input, quickTranscript.input],
      transcript,
      card,
      wordsSwitch: [wordsSetting.input, quickWords.input],
      wordsLanguage: wordsLanguage.select,
      wordsHint,
      wordsOpen,
      shortcutKeys,
      shortcutsEnabled: shortcutsEnabled.input,
      shortcutsStatus,
      shortcutsReset,
      shortcutsDone,
      langFirst: langFirst.select,
      langSecond: langSecond.select,
      swap,
      visibility: { first: [visFirst.inputs, quickVisFirst.inputs], second: [visSecond.inputs, quickVisSecond.inputs] },
      quick,
      quickEnable,
      quickFirst: quickFirst.select,
      quickSecond: quickSecond.select,
      quickStatus,
      quickSettings,
      welcome,
      welcomeFirst: welcomeFirst.select,
      welcomeSecond: welcomeSecond.select,
      welcomeStart,
      welcomeClose,
      toast,
      toastText,
      toastAction,
      toastDismiss,
      float
    };
  }
  return { create, createToggle };
})();
