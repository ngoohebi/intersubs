// Scrollable list of line 1 cues beside the video. The player supplies cues and the playhead.
const IntertitleTranscript = (() => {
  const css = new CSSStyleSheet();
  css.replaceSync(`
    .transcript {
      color-scheme: dark; position: absolute; display: flex; flex-direction: column;
      border: 1px solid #435149; border-radius: 14px; background: #151d19eb; color: #f0f5ee;
      box-shadow: 0 10px 34px #0008; font: 14px/1.4 system-ui, sans-serif; pointer-events: auto;
      text-align: left; overflow: hidden;
    }
    .transcript header { display: flex; align-items: center; gap: 8px; padding: 8px 8px 8px 14px; border-bottom: 1px solid #35443a; }
    .transcript h2 { margin: 0; flex: 1; font-size: 14px; }
    .transcript header button { min-height: 28px; width: 28px; padding: 0; border-color: transparent; background: transparent; font-size: 18px; }
    .transcript ol { flex: 1; margin: 0; padding: 4px; list-style: none; overflow: auto; overscroll-behavior: contain; }
    .transcript li button {
      all: unset; box-sizing: border-box; display: grid; grid-template-columns: 44px 1fr; gap: 0 8px;
      width: 100%; padding: 6px 8px; border-radius: 8px; cursor: pointer;
    }
    .transcript li button:hover { background: #ffffff12; }
    .transcript li button:focus-visible { outline: 2px solid #cbf9b9; outline-offset: -2px; }
    .transcript li button[aria-current="true"] { background: #263b2c; }
    .transcript time { grid-row: span 2; color: #9fb2a5; font-size: 11px; font-variant-numeric: tabular-nums; padding-top: 2px; }
    .transcript .t1 { color: #f4f7f3; white-space: pre-line; }
    .transcript .t2 { color: #b9d9ad; font-size: 13px; white-space: pre-line; }
    .transcript .t2:empty { display: none; }
    :host([data-second="hide"]) .transcript .t2 { display: none; }
    :host([data-second="blur"]) .transcript li:not(:hover) .t2 { filter: blur(.3em); }
    :host([data-first="blur"]) .transcript li:not(:hover) .t1 { filter: blur(.3em); }
    .transcript .empty { padding: 14px; color: #bac8bf; font-size: 13px; }
  `);
  function clock(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    const h = Math.floor(s / 3600),
      m = Math.floor((s % 3600) / 60),
      sec = String(s % 60).padStart(2, '0');
    return h ? h + ':' + String(m).padStart(2, '0') + ':' + sec : m + ':' + sec;
  }
  function create(node, shadow) {
    shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, css];
    const panel = node('section', null, { className: 'transcript', hidden: true });
    panel.setAttribute('aria-label', 'Transcript');
    const header = node('header'),
      close = node('button', '×');
    close.setAttribute('aria-label', 'Close transcript');
    header.append(node('h2', 'Transcript'), close);
    const list = node('ol'),
      empty = node('p', 'Switch LingoByLine on to see the lines of this title.', { className: 'empty' });
    panel.append(header, empty, list);

    let rows = [],
      active = -1,
      manualUntil = 0,
      seek = () => {};
    // A reader scrolling the list keeps their place for a few seconds.
    for (const event of ['wheel', 'touchmove', 'keydown'])
      list.addEventListener(event, () => (manualUntil = performance.now() + 4000), { passive: true });

    const id = (cue) => cue.start + '|' + cue.end + '|' + cue.text;
    function row(cue) {
      const item = node('li'),
        button = node('button'),
        time = node('time', clock(cue.start)),
        first = node('div', cue.text, { className: 't1', dir: 'auto' }),
        second = node('div', null, { className: 't2', dir: 'auto' });
      button.append(time, first, second);
      button.onclick = () => seek(cue);
      item.append(button);
      return { id: id(cue), cue, item, button, second };
    }
    // Streamed tracks add cues as segments load. Existing rows stay in place, with their focus and text.
    function setCues(cues, onSeek) {
      if (onSeek) seek = onSeek;
      empty.hidden = Boolean(cues.length);
      const old = new Map(rows.map((r) => [r.id, r]));
      const next = cues.map((cue) => old.get(id(cue)) || row(cue));
      const keep = new Set(next);
      if (next.length === rows.length && next.every((r, i) => r === rows[i])) return;
      const current = rows[active];
      for (const r of rows) if (!keep.has(r)) r.item.remove();
      let ref = list.firstChild;
      for (const r of next) {
        if (r.item === ref) ref = ref.nextSibling;
        else list.insertBefore(r.item, ref);
      }
      rows = next;
      active = current ? rows.indexOf(current) : -1;
    }
    // Line 2 is filled only for rows near the visible part of the list.
    function fillSecond(text) {
      if (!rows.length) return;
      // Rows differ in height, so find the visible ones by position.
      const top = list.offsetTop + list.scrollTop,
        bottom = top + list.clientHeight;
      const firstWhere = (test) => {
        let lo = 0,
          hi = rows.length;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (test(rows[mid].item)) hi = mid;
          else lo = mid + 1;
        }
        return lo;
      };
      const from = Math.max(0, firstWhere((item) => item.offsetTop + item.offsetHeight > top) - 10),
        to = Math.min(rows.length, firstWhere((item) => item.offsetTop >= bottom) + 20);
      for (let i = from; i < to; i++) {
        const row = rows[i];
        if (row.second.textContent) continue;
        const value = text(row.cue);
        if (value) row.second.textContent = value;
      }
    }
    function highlight(t) {
      let index = -1;
      for (let i = 0; i < rows.length && rows[i].cue.start <= t + 0.05; i++) index = i;
      if (index === active) return;
      rows[active]?.button.removeAttribute('aria-current');
      active = index;
      const row = rows[index];
      if (!row) return;
      row.button.setAttribute('aria-current', 'true');
      if (performance.now() > manualUntil && !panel.hidden)
        list.scrollTop = row.button.offsetTop - list.offsetTop - list.clientHeight / 2 + row.button.offsetHeight / 2;
    }
    function reset() {
      rows = [];
      active = -1;
      list.replaceChildren();
      empty.hidden = false;
    }
    return { panel, close, setCues, fillSecond, highlight, reset };
  }
  return { create };
})();
