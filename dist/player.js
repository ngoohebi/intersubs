(() => {
  const F = IntertitleFormats,
    T = IntertitleTracks,
    P = IntertitlePrefs;
  const youtube = location.hostname === 'www.youtube.com';
  if (youtube && window !== top) return;
  const onWatch = () => !youtube || location.pathname === '/watch';
  const currentPath = () =>
    youtube && location.pathname === '/watch'
      ? '/watch?v=' + (new URLSearchParams(location.search).get('v') || '')
      : location.pathname;
  const service = P.service(location.hostname) || 'prime';
  const provider = P.services[service];
  const enabledKey = 'enabled.' + service;
  const enabledHere = () => P.get(enabledKey);
  // The toggle, shortcuts and automatic starts belong to the full player, not to browse previews,
  // title pages or Amazon product videos. The settings dialog can still be opened from the popup.
  // candidate: a video the watcher found but scan() has not adopted yet.
  function playerPage(candidate = video) {
    if (!onWatch()) return false;
    const p = location.pathname;
    if (service === 'netflix') return p.startsWith('/watch');
    if (service === 'disney') return /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:play|video)\//i.test(p);
    if (service === 'hbo') return /\/video\/watch\//.test(p);
    if (service === 'prime')
      return (
        /(^|\.)primevideo\.com$/.test(location.hostname) ||
        Boolean(candidate?.closest('[class*="atvwebplayersdk"],#dv-web-player,.webPlayerContainer,.webPlayerSDKContainer'))
      );
    return true;
  }
  const autoAllowed = () => playerPage();
  // Chrome publishes a language list and exposes availability per pair.
  const targets = [...P.translatorLanguages];
  const names = new Map(targets.map((code) => [code, F.language(code === 'zh' ? 'zh-Hans' : code)]));
  targets.sort((a, b) => names.get(a).localeCompare(names.get(b)));
  let ui,
    video,
    path = currentPath(),
    catalog = [],
    key = '',
    signature = '',
    tracks = [],
    run,
    timer,
    lastCheck = 0;
  let loading = false,
    translationProblem = false,
    pairVersion = 0,
    scanVersion = 0,
    masterRead,
    packetStamp = '',
    previousFocus;
  const nativeIDs = new WeakMap();
  let nextNative = 0;
  const normalize = P.normalize;
  function area(v) {
    const b = v.getBoundingClientRect();
    return (
      Math.max(0, Math.min(b.right, innerWidth) - Math.max(0, b.left)) *
      Math.max(0, Math.min(b.bottom, innerHeight) - Math.max(0, b.top))
    );
  }
  function findVideo() {
    if (!onWatch()) return;
    if (youtube) {
      return [...document.querySelectorAll('#movie_player video')].find(
        (v) =>
          v.offsetWidth > 0 &&
          v.offsetHeight > 0 &&
          v.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })
      );
    }
    const candidates = [...document.querySelectorAll('video')].filter(
      (v) => area(v) > 0 && v.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })
    );
    // Logged-out previews and episode backgrounds can leave larger paused videos underneath a modal.
    const modal = candidates.filter((v) => v.closest('dialog[open],[aria-modal="true"],[role="dialog"]'));
    return (modal.length ? modal : candidates).sort(
      (a, b) => Number(a.paused || a.ended) - Number(b.paused || b.ended) || area(b) - area(a)
    )[0];
  }
  function mount() {
    // Modal players trap input inside their dialog. Keep our controls in that same subtree.
    const dialog = video?.closest('dialog[open],[aria-modal="true"],[role="dialog"]');
    const parent = document.fullscreenElement || dialog || document.documentElement;
    if (!parent || ui.host.parentNode === parent) return;
    if (ui.host.isConnected && parent.moveBefore) {
      parent.moveBefore(ui.host, null);
    } else {
      const focused = ui.host.shadowRoot.activeElement;
      parent.append(ui.host);
      focused?.focus({ preventScroll: true });
    }
  }
  function collect() {
    if (!ui) return;
    const rank = (t) => (/forced/i.test(t.kind || '') ? 2 : /^auto$/i.test(t.kind || '') ? 1 : 0);
    const list = [...catalog].sort((a, b) => rank(a) - rank(b));
    for (const t of video?.textTracks || []) {
      if (!['subtitles', 'captions'].includes(t.kind)) continue;
      // A player may expose placeholder native tracks alongside its complete manifest.
      if (catalog.some((c) => c.lang?.toLowerCase() === t.language.toLowerCase())) continue;
      if (!nativeIDs.has(t)) nativeIDs.set(t, 'native:' + ++nextNative);
      list.push({
        id: nativeIDs.get(t),
        lang: t.language,
        label: t.label,
        kind: t.kind === 'captions' ? 'CC' : '',
        native: t
      });
    }
    tracks = list;
    const sig = JSON.stringify(list.map((t) => [t.id, t.lang, t.label, t.kind]));
    if (sig === signature) return;
    signature = sig;
    const labels = list.map((t) => {
      const base = t.label || F.language(t.lang);
      const kind = t.kind?.replace(/closedcaptions?|sdh/i, 'CC').replace(/^subtitles?$/i, '');
      const redundantAuto = /^auto$/i.test(kind || '') && /auto|自動|자동/i.test(base);
      const suffix =
        kind && !redundantAuto && !base.toLowerCase().includes(kind.toLowerCase()) ? ' · ' + kind : '';
      return base + suffix;
    });
    for (const select of [ui.first, ui.second, ui.source]) {
      const prev = select.value;
      select.replaceChildren(...list.map((t, i) => new Option(labels[i], t.id)));
      if (list.some((t) => t.id === prev)) select.value = prev;
      else if (select === ui.second) select.selectedIndex = list.findIndex((t) => t.lang !== list[0]?.lang);
    }
    if (!list.length)
      for (const s of [ui.first, ui.second, ui.source])
        s.add(new Option(key ? 'No tracks found' : 'Waiting for tracks…', ''));
    if (list.length === 1 && !ui.ai.checked)
      ui.status.textContent =
        'One provider track is available. Open Advanced translation for a second language.';
    else if (!list.length)
      ui.status.textContent = key
        ? 'The player reported no readable subtitle tracks for this title.'
        : 'Start the title, then rescan. Reload the streaming tab if playback began before installation.';
    else if (!run && !translationProblem) ui.status.textContent = '';
    ui.count.textContent = list.length + ' provider track' + (list.length === 1 ? '' : 's');
    updatePairs();
    syncLanguages();
    if (run?.auto && run.ids?.some((id) => !list.some((t) => t.id === id))) {
      stop();
      autoState = {};
    }
    autoStart();
  }
  function pick(select) {
    return tracks.find((t) => t.id === select.value);
  }
  function controls() {
    const translation = ui.ai.checked,
      first = pick(ui.first);
    for (const op of ui.second.options) op.disabled = op.value === ui.first.value;
    if (ui.second.selectedOptions[0]?.disabled)
      ui.second.selectedIndex = [...ui.second.options].findIndex((o) => !o.disabled);
    ui.options.hidden = !translation;
    ui.secondWrap.hidden = translation;
    const allowed = translation
      ? Boolean(pick(ui.source) && ui.target.value && !ui.target.selectedOptions[0]?.disabled)
      : Boolean(pick(ui.second) && ui.first.value !== ui.second.value);
    ui.apply.disabled = loading || !video || !first || !allowed;
    for (const field of [ui.first, ui.second, ui.ai, ui.source, ui.target, ui.refresh])
      field.disabled = loading;
    ui.stop.hidden = !run;
  }
  async function updatePairs() {
    const version = ++pairVersion;
    controls();
    if (!ui.ai.checked) return;
    const sourceLanguage = normalize(pick(ui.source)?.lang || ''),
      before = ui.target.value;
    ui.target.replaceChildren();
    ui.apply.disabled = true;
    ui.useProvider.hidden = !translationProblem || !pick(ui.second);
    ui.hint.textContent = 'Checking language packs on this device…';
    const api = globalThis.Translator;
    const results = await Promise.all(
      targets.map(async (targetLanguage) => {
        if (!api || !sourceLanguage || sourceLanguage === targetLanguage) return 'unavailable';
        try {
          return await api.availability({ sourceLanguage, targetLanguage });
        } catch {
          return 'unavailable';
        }
      })
    );
    if (version !== pairVersion) return;
    ui.target.replaceChildren(
      ...targets.map((code, i) => {
        const state = results[i],
          disabled = state === 'unavailable';
        const note = disabled
          ? 'unavailable'
          : state === 'available'
            ? 'ready'
            : state === 'downloading'
              ? 'downloading'
              : 'download';
        const op = new Option(names.get(code) + ' · ' + note, code);
        op.disabled = disabled;
        return op;
      })
    );
    const preferred = [
      before,
      normalize(navigator.language),
      normalize(pick(ui.second)?.lang || ''),
      'en',
      ...targets
    ].find((c) => targets.includes(c) && results[targets.indexOf(c)] !== 'unavailable');
    ui.target.selectedIndex = preferred ? targets.indexOf(preferred) : -1;
    ui.useProvider.hidden = (Boolean(preferred) && !translationProblem) || !pick(ui.second);
    ui.hint.textContent = !api
      ? 'Chrome’s built-in Translator is unavailable here. Use desktop Chrome 138 or newer.'
      : !preferred
        ? 'Chrome has no available target for this source on this device.'
        : 'Chrome may download a language pack the first time you use a pair.';
    controls();
  }

  function stop() {
    if (run) {
      run.controller.abort();
      run.translator?.destroy();
      for (const [track, before] of run.modes) if (track.mode === 'hidden') track.mode = before;
      run = null;
    }
    loading = false;
    cueStore = new Map();
    lastCueList = null;
    if (ui) {
      ui.transcript.reset();
      ui.lines.forEach((l) => (l.textContent = ''));
      document.documentElement.classList.remove('intertitles-active');
      controls();
    }
  }
  async function receive(e) {
    let packet;
    try {
      packet = JSON.parse(e.detail);
    } catch {
      return;
    }
    if (!onWatch() || packet.path !== currentPath()) return;
    if (path !== currentPath()) resetRoute();
    const stamp = e.detail;
    if (packetStamp === stamp) return;
    packetStamp = stamp;
    const version = ++scanVersion;
    try {
      let list = packet.tracks;
      if (!list) {
        let data = packet.manifest,
          url = packet.url;
        if (packet.master) {
          url = packet.master;
          masterRead?.abort();
          masterRead = new AbortController();
          data = new TextDecoder().decode(await T.bytes(url, masterRead.signal));
        }
        if (!data) return;
        list = data.trimStart().startsWith('#EXTM3U') ? F.hlsTracks(data, url) : F.dashTracks(data, url);
      }
      if (version !== scanVersion || packet.path !== currentPath() || !Array.isArray(list)) return;
      // An explicitly empty catalog belongs to this title too. A player can load
      // the next episode in place without changing its URL or replacing the video.
      if (key && (key !== packet.key || (!list.length && catalog.length))) {
        translationProblem = false;
        stop();
      } else if (!key && run?.auto) {
        // An automatic start on placeholder tracks gives way to the real catalog.
        stop();
        autoState = {};
      }
      key = packet.key;
      catalog = [...new Map(list.map((t) => [String(t.id), { ...t, id: String(t.id) }])).values()];
      collect();
    } catch {
      if (version === scanVersion) packetStamp = '';
    }
  }
  document.addEventListener('intertitles:catalog', receive);
  function resetRoute() {
    translationProblem = false;
    autoVersion++;
    autoState = {};
    hideToast();
    stop();
    masterRead?.abort();
    scanVersion++;
    packetStamp = '';
    key = '';
    catalog = [];
    signature = 'reset';
    path = currentPath();
    if (!onWatch() && ui && !ui.panel.hidden) close();
  }
  function scan() {
    if (path !== currentPath()) resetRoute();
    const now = findVideo();
    if (video !== now) {
      if (video) {
        stop();
        // A player that swaps its video element keeps the title. Start it again.
        autoVersion++;
        autoState = {};
        hideToast();
      }
      video = now;
      barSeen = false;
      signature = 'rescan';
      if (!video && ui) {
        previewGeometry = undefined;
        ui.host.style.removeProperty('--preview-font-ratio');
        ui.host.style.removeProperty('--preview-pixel-ratio');
      }
    }
    if (onWatch()) document.dispatchEvent(new Event('intertitles:scan'));
    if (!ui) return;
    collect();
    controls();
  }
  const hideNative = new CSSStyleSheet();
  hideNative.replaceSync(`
    .intertitles-active video::-webkit-media-text-track-container{visibility:hidden!important}
    .intertitles-active :is(.player-timedtext,.atvwebplayersdk-captions-overlay,.atvwebplayersdk-captions-text,.dss-subtitle-renderer,.shaka-text-container,.vjs-text-track-display,.bmpui-ui-subtitle-overlay,[data-testid="subtitles-container"],.ytp-caption-window-container,.caption-window),[data-intertitles-resolving] :is(.ytp-caption-window-container,.caption-window){visibility:hidden!important}
  `);
  function setLine(index, text) {
    const line = ui.lines[index];
    if (line.textContent === text) return false;
    line.textContent = text;
    return true;
  }
  function fitLine(index, videoTop, videoBottom) {
    const line = ui.lines[index];
    line.style.removeProperty('font-size');
    line.style.removeProperty('white-space');
    if (!line.textContent) return;
    const bounds = line.getBoundingClientRect();
    const available = index === 0 ? bounds.bottom - videoTop : videoBottom - bounds.top;
    if (bounds.height <= available) return;

    // Preserve authored breaks unless they would push the cue outside its lane at a readable size.
    let high = parseFloat(getComputedStyle(line).fontSize);
    let low = Math.min(9, high);
    line.style.fontSize = low + 'px';
    if (line.getBoundingClientRect().height > available) {
      line.style.whiteSpace = 'normal';
      if (line.getBoundingClientRect().height > available) low = 0;
    }
    for (let i = 0; i < 10; i++) {
      const size = (low + high) / 2;
      line.style.fontSize = size + 'px';
      if (line.getBoundingClientRect().height <= available) low = size;
      else high = size;
    }
    line.style.fontSize = low + 'px';
  }
  function translated(s, source) {
    if (!source || s.cache.has(source)) return s.cache.get(source) || '';
    if (!s.translating) {
      s.translating = true;
      s.translator
        .translate(source, { signal: s.controller.signal })
        .then((result) => {
          if (run !== s) return;
          if (s.cache.size > 250) s.cache.delete(s.cache.keys().next().value);
          s.cache.set(source, result);
        })
        .catch(() => {
          if (run !== s) return;
          s.translator.destroy();
          s.translator = null;
          setLine(1, '');
          translationProblem = true;
          showError('Chrome translation stopped. Press Show subtitles to retry.', true);
        })
        .finally(() => {
          s.translating = false;
        });
    }
    return '';
  }
  const disney = location.hostname.endsWith('disneyplus.com');
  let titleTime;
  let previewGeometry;
  document.addEventListener('intertitles:clock', (e) => {
    if (Number.isFinite(e.detail)) titleTime = e.detail;
  });
  function render() {
    const s = run;
    if (!video || (!s?.readers && ui.panel.hidden)) return;
    const rect = video.getBoundingClientRect();
    // A transformed player dialog can be the containing block for the entire overlay.
    const host = ui.host.getBoundingClientRect();
    const scaleX = host.width / ui.host.offsetWidth || 1;
    const scaleY = host.height / ui.host.offsetHeight || 1;
    const left = Math.max(0, host.left, rect.left);
    const width = Math.max(0, Math.min(innerWidth, host.right, rect.right) - left) / scaleX;
    const videoTop = Math.max(0, host.top, rect.top),
      videoBottom = Math.min(innerHeight, host.bottom, rect.bottom),
      height = Math.max(0, videoBottom - videoTop) / scaleY;
    const size = Math.min(50, Math.max(15, width * 0.027));
    if (!ui.panel.hidden && width && height) {
      const geometry = width + ':' + height;
      if (geometry !== previewGeometry) {
        previewGeometry = geometry;
        ui.host.style.setProperty('--preview-font-ratio', 100 * size / height);
        ui.host.style.setProperty('--preview-pixel-ratio', 100 / height);
      }
    }
    if (!s?.readers) return;
    // An open transcript takes the right side or the bottom of the video. Subtitles use the rest.
    const side = lane(width, height);
    const laneWidth = width - side.right,
      laneSize = Math.min(50, Math.max(15, laneWidth * 0.027));
    ui.subs.style.left = (left - host.left) / scaleX + 'px';
    ui.subs.style.width = laneWidth + 'px';
    ui.subs.style.setProperty('--video-inset', (host.bottom - videoBottom) / scaleY + side.bottom + 'px');
    ui.subs.style.setProperty('--video-height', height - side.bottom + 'px');
    ui.subs.style.setProperty('--size', laneSize + 'px');
    const showing = width && height && !video.ended && !video.seeking && !video.closest('.ad-showing');
    const time = video.currentTime;
    readClock();
    if (!video.paused) s.autoPaused = false;
    const top = showing ? s.readers[0](s.native[0] ? time : titleTime) : '',
      lower = showing && (!s.translate || s.translator) ? s.readers[1](s.native[1] ? time : titleTime) : '';
    if (run !== s) return;
    const layout = [width, height, ui.appearance.revision, side.right, side.bottom].join(':');
    const changed = layout !== s.layout;
    s.layout = layout;
    const second = s.translate ? (s.translator ? translated(s, lower) : '') : lower;
    if (showing) autoPause(s, s.native[0] ? time : titleTime);
    const laneBottom = videoBottom - side.bottom * scaleY;
    if (setLine(0, top) || changed) fitLine(0, videoTop, laneBottom);
    if (setLine(1, second) || changed) fitLine(1, videoTop, laneBottom);
    if (!ui.transcript.panel.hidden) {
      placeTranscript(videoBox());
      refreshTranscript(s.native[0] ? time : titleTime);
    }
  }
  // Cue navigation, seeking and auto-pause follow line 1.
  function cues(t) {
    return run?.readers?.[0]?.list?.(t) || [];
  }
  function cueAt(list, t) {
    let found;
    for (const cue of list) {
      if (cue.start > t + 0.05) break;
      if (cue.end > t) found = cue;
    }
    return found;
  }
  // Disney+ reports the title playhead separately from the video timeline, which includes ads.
  function readClock() {
    titleTime = video.currentTime;
    if (disney && !video.ended) video.dispatchEvent(new Event('intertitles:read-clock', { bubbles: true }));
  }
  const inAd = () => Boolean(video?.closest('.ad-showing'));
  function playhead() {
    if (!run?.readers || !video) return;
    if (run.native[0]) return video.currentTime;
    readClock();
    return titleTime;
  }
  let commandToken = 0;
  function command(op, data = {}) {
    const token = ++commandToken;
    let ok = false;
    const done = (e) => {
      try {
        const reply = JSON.parse(e.detail);
        if (reply.token === token) ok = reply.ok;
      } catch {}
    };
    // The main-world listener answers synchronously during dispatch.
    document.addEventListener('intertitles:commanded', done);
    document.dispatchEvent(
      new CustomEvent('intertitles:command', { detail: JSON.stringify({ op, token, ...data }) })
    );
    document.removeEventListener('intertitles:commanded', done);
    return ok;
  }
  function seekTo(target) {
    const now = playhead();
    if (now === undefined || inAd()) return;
    target = Math.max(0, target);
    run.pausedCue = null;
    const resume = video.paused && run.autoPaused;
    if (service === 'netflix') {
      if (!command('seek', { ms: target * 1000 })) {
        toast('Netflix did not accept the seek. Use the player’s controls.');
        return;
      }
    } else {
      // Disney+ ads shift the video timeline, so move relative to the title playhead.
      video.currentTime = Math.max(0, video.currentTime + target - now);
    }
    if (resume) play();
  }
  function play() {
    run && (run.autoPaused = false);
    if (service === 'netflix' && command('play')) return;
    video.play().catch(() => {});
  }
  function pause() {
    if (service === 'netflix' && command('pause')) return;
    video.pause();
  }
  function navigate(direction) {
    const t = playhead();
    if (t === undefined) return toast('No subtitles are showing yet.');
    // During ads, or while Disney+ is still seeking, cue times do not match the video.
    if (inAd() || (disney && video.seeking)) return;
    const list = cues(t);
    const current = cueAt(list, t);
    let target;
    if (direction === 'repeat') target = current || [...list].reverse().find((c) => c.start <= t);
    else if (direction === 'next') target = list.find((c) => c.start > t + 0.05);
    else {
      const before = current ? current.start - 0.05 : t;
      target = [...list].reverse().find((c) => c.start < before);
    }
    if (target) seekTo(target.start + 0.01);
  }
  function autoPause(s, t) {
    if (!P.get('autoPause') || video.paused) return;
    const cue = cueAt(cues(t), t);
    const id = cue ? cue.start + ':' + cue.end : '';
    const watched = s.watched;
    // Only pause a line that was watched, not one jumped into near its end.
    const due = (w) => w && s.pausedCue !== w.id && w.from <= w.end - 0.4;
    // A tick can land after the next line already began, at speed or under timer jitter.
    if (watched && watched.id !== id && t >= watched.end - 0.15 && t < watched.end + 0.6 && due(watched)) {
      s.watched = null;
      s.pausedCue = watched.id;
      s.autoPaused = true;
      pause();
      return;
    }
    if (!cue) return (s.watched = null);
    if (watched?.id !== id) s.watched = { id, end: cue.end, from: t };
    if (t >= cue.end - 0.15 && due(s.watched)) {
      s.pausedCue = id;
      s.autoPaused = true;
      pause();
    }
  }

  // Transcript beside the video.
  let cueStore = new Map(),
    lastCueList = null,
    transcriptAt = 0;
  const transcriptOpen = () => P.get('transcript.open');
  function lane(width, height) {
    if (!transcriptOpen() || !playerPage()) return { right: 0, bottom: 0 };
    if (width >= 700) return { right: Math.min(360, width * 0.32) + 12, bottom: 0, wide: true };
    return { right: 0, bottom: Math.max(120, height * 0.4) + 56, wide: false };
  }
  function placeTranscript(box) {
    const panel = ui.transcript.panel;
    panel.hidden = !transcriptOpen() || !video || !box.width;
    if (panel.hidden) return;
    const side = lane(box.width, box.height);
    if (side.wide) {
      panel.style.left = box.left + box.width - side.right + 'px';
      panel.style.top = box.top + 8 + 'px';
      panel.style.width = side.right - 12 + 'px';
      // Leave the player's control bar uncovered.
      panel.style.height = Math.max(120, box.height - 80) + 'px';
    } else {
      panel.style.left = box.left + 8 + 'px';
      panel.style.width = box.width - 16 + 'px';
      panel.style.top = box.top + box.height - side.bottom + 'px';
      panel.style.height = side.bottom - 56 + 'px';
    }
  }
  function secondText(cue) {
    const s = run;
    if (!s?.readers) return '';
    const lower = s.readers[1]((cue.start + cue.end) / 2);
    return s.translate ? s.cache.get(lower) || '' : lower;
  }
  function refreshTranscript(t) {
    if (!run?.readers) {
      ui.transcript.setCues([]);
      return;
    }
    if (performance.now() - transcriptAt > 500) {
      transcriptAt = performance.now();
      const list = cues(t);
      // Whole files return the same array each time. Segmented tracks add cues as they load.
      if (list !== lastCueList) {
        lastCueList = list;
        const before = cueStore.size;
        for (const cue of list) cueStore.set(cue.start + '|' + cue.text, cue);
        if (cueStore.size !== before || !before)
          ui.transcript.setCues(
            [...cueStore.values()].sort((a, b) => a.start - b.start),
            (cue) => seekTo(cue.start + 0.01)
          );
      }
      ui.transcript.fillSecond(secondText);
    }
    ui.transcript.highlight(t);
  }

  // Keyboard shortcuts. The capture listener on window runs before the players' own handlers.
  let editingShortcut = null;
  const editable = (el) =>
    el instanceof Element &&
    (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.getAttribute('role') === 'textbox');
  const swallowed = new Set();
  function shortcut(e) {
    const path = e.composedPath();
    if (editable(path[0])) return;
    if (e.repeat && swallowed.has(e.code)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    // Shift and other modifiers stay with the player (YouTube uses Shift+P and Shift+N).
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing) return;
    if (!ui || !video || !playerPage() || !e.code || !P.keyCode.test(e.code)) return;
    if (path.includes(ui.panel) || path.includes(ui.menu)) return;
    const action = Object.keys(P.shortcuts).find((a) => P.get('shortcut.' + a) === e.code);
    // While LingoByLine is off every key belongs to the player, including S for Netflix's Skip Intro.
    if (!action || !enabledHere()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    swallowed.add(e.code);
    if (action === 'toggle') setEnabled(!enabledHere());
    else if (action === 'first' || action === 'second') {
      const list = P.visibilities,
        next = list[(list.indexOf(P.get('visibility.' + action)) + 1) % list.length];
      P.set({ ['visibility.' + action]: next }).catch(() => {});
      toast('Line ' + (action === 'first' ? 1 : 2) + ': ' + { show: 'shown', blur: 'blurred', hide: 'hidden' }[next]);
    } else if (action === 'transcript') {
      P.set({ 'transcript.open': !transcriptOpen() }).catch(() => {});
    } else if (action === 'autoPause') {
      const on = !P.get('autoPause');
      P.set({ autoPause: on }).catch(() => {});
      toast(on ? 'Auto-pause on' : 'Auto-pause off');
    } else navigate(action);
  }
  addEventListener('keydown', shortcut, true);
  addEventListener('blur', () => swallowed.clear());
  addEventListener(
    'keyup',
    (e) => {
      if (!swallowed.delete(e.code)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true
  );
  function syncShortcuts() {
    for (const [action, key] of Object.entries(ui.shortcutKeys)) {
      const editing = editingShortcut === action;
      key.textContent = editing ? '…' : P.keyLabel(P.get('shortcut.' + action));
      key.setAttribute('aria-pressed', String(editing));
      key.setAttribute('aria-label', P.shortcuts[action].label + ': ' + (editing ? 'press a key' : P.keyLabel(P.get('shortcut.' + action))));
    }
  }
  function editShortcuts() {
    for (const [action, key] of Object.entries(ui.shortcutKeys)) {
      key.onclick = () => {
        editingShortcut = editingShortcut === action ? null : action;
        ui.shortcutsStatus.textContent = editingShortcut ? 'Press a key for ' + P.shortcuts[action].label.toLowerCase() + '.' : '';
        syncShortcuts();
      };
      key.onkeydown = (e) => {
        if (editingShortcut !== action || e.key === 'Tab') return;
        e.preventDefault();
        if (e.key === 'Escape') {
          editingShortcut = null;
          ui.shortcutsStatus.textContent = '';
          return syncShortcuts();
        }
        let code = e.code;
        if (e.key === 'Backspace' || e.key === 'Delete') code = '';
        else if (e.ctrlKey || e.metaKey || e.altKey || !P.keyCode.test(code)) {
          ui.shortcutsStatus.textContent = 'Use a letter, digit or punctuation key without modifiers.';
          return;
        }
        const changes = { ['shortcut.' + action]: code };
        // One key, one action: the previous owner of the key loses it.
        const clash = code && Object.keys(P.shortcuts).find((a) => a !== action && P.get('shortcut.' + a) === code);
        if (clash) changes['shortcut.' + clash] = '';
        editingShortcut = null;
        ui.shortcutsStatus.textContent = clash
          ? P.keyLabel(code) + ' moved from ' + P.shortcuts[clash].label.toLowerCase() + ', which is now off.'
          : '';
        P.set(changes).catch(() => {});
        syncShortcuts();
      };
    }
    ui.shortcutsReset.onclick = () => {
      editingShortcut = null;
      P.set(Object.fromEntries(Object.entries(P.shortcuts).map(([a, s]) => ['shortcut.' + a, s.default]))).catch(() => {});
      ui.shortcutsStatus.textContent = 'Shortcuts reset.';
      syncShortcuts();
    };
    ui.shortcutsDone.onclick = close;
  }

  function showError(message, keepPlaying = false) {
    const auto = run?.auto;
    if (!keepPlaying) stop();
    message ||= 'Could not load these subtitles. Rescan and try again.';
    // Automatic starts report problems without covering the video with the full dialog.
    if (auto && ui.panel.hidden) {
      toast(message, 'Open settings', () => open('tracks'));
      return;
    }
    // The retry controls live in Tracks. Leave an open Appearance tab in place.
    if (!ui.panel.hidden && ui.editingAppearance) message += ' Open Tracks to continue.';
    if (ui.panel.hidden) {
      previousFocus = document.activeElement;
      ui.showTracks(false);
      ui.panel.hidden = false;
    }
    if (translationProblem) {
      ui.advanced.open = true;
      ui.useProvider.hidden = !pick(ui.second);
    }
    ui.status.textContent = message;
  }
  let applying = false;
  function apply() {
    if (ui.apply.disabled) return;
    const ai = ui.ai.checked,
      first = pick(ui.first),
      second = pick(ai ? ui.source : ui.second);
    const started = start({ first, second, target: ai ? ui.target.value : '' });
    const remember = { [enabledKey]: true };
    // The first manual choice becomes the default pair.
    if (!P.get('lang.first') && normalize(first.lang || '')) {
      remember['lang.first'] = normalize(first.lang);
      const other = ai ? ui.target.value : normalize(second.lang || '');
      if (other && other !== remember['lang.first']) remember['lang.second'] = other;
    }
    // The write notifies synchronously. It must not restart the run that just began.
    applying = true;
    try {
      P.set(remember).catch(() => {});
    } finally {
      applying = false;
    }
    // A manual choice settles this title. If it fails, the watcher must not start the defaults over the error.
    autoState = { id: currentPath() + '\n' + key, sig: signature, done: true };
    return started;
  }
  // selection: { first, second (track, or translation source when target is set), target }
  async function start(selection, auto = false) {
    if (!video) return;
    stop();
    hideToast();
    loading = true;
    const ai = Boolean(selection.target);
    const s = {
      controller: new AbortController(),
      modes: new Map(),
      cache: new Map(),
      translate: ai,
      auto,
      ids: [selection.first, selection.second].filter(Boolean).map((t) => t.id)
    };
    run = s;
    const signal = s.controller.signal;
    // A seek leaves the watched line behind. Auto-pause starts over where playback lands.
    video.addEventListener('seeking', () => (s.watched = null), { signal });
    const selected = [selection.first, selection.second].filter(Boolean);
    const sourceLanguage = ai ? normalize(selection.second.lang) : '',
      targetLanguage = selection.target;
    controls();
    startTimer();
    ui.status.textContent = ai ? 'Preparing Chrome translation…' : 'Loading subtitles…';
    let modelFailed = false;
    try {
      // Start create() directly in the trusted click handler, before any await.
      const model = ai
        ? (async () => globalThis.Translator.create({
            sourceLanguage,
            targetLanguage,
            signal,
            monitor(m) {
              m.addEventListener('downloadprogress', (e) => {
                if (run === s)
                  ui.status.textContent = 'Downloading language pack · ' + Math.round(e.loaded * 100) + '%';
              });
            }
          }))()
            .then((t) => {
              if (signal.aborted) {
                t.destroy();
                signal.throwIfAborted();
              }
              s.translator = t;
            })
            .catch((e) => {
              modelFailed = !signal.aborted;
              throw e;
            })
        : Promise.resolve();
      const read = new Map();
      for (const t of selected) {
        if (read.has(t.id)) continue;
        if (t.native) {
          s.modes.set(t.native, t.native.mode);
          t.native.mode = 'hidden';
        }
        read.set(
          t.id,
          T.reader(t, key, signal, (e) => {
            if (run === s) showError(e?.message);
          })
        );
      }
      const [, first, second] = await Promise.all([model, ...selected.map((t) => read.get(t.id))]);
      if (run !== s) return;
      s.native = [Boolean(selected[0].native), Boolean(selected[1]?.native)];
      s.readers = [first, second || (() => '')];
      loading = false;
      translationProblem = false;
      ui.useProvider.hidden = true;
      controls();
      document.documentElement.classList.add('intertitles-active');
      ui.lines[0].lang = selected[0].lang || '';
      ui.lines[1].lang = ai ? targetLanguage : selected[1]?.lang || '';
      ui.status.textContent = 'Subtitles are on.';
      if (!auto && !ui.editingAppearance) close();
      render();
    } catch (error) {
      if (run === s) {
        translationProblem = modelFailed;
        showError(modelFailed
          ? 'Chrome could not start this language pair. Check the connection for the first download, then press Show subtitles to retry.'
          : error?.message);
      }
    }
  }
  function close() {
    if (ui.panel.hidden) return;
    ui.panel.hidden = true;
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    if (!run) {
      clearInterval(timer);
      timer = null;
    }
  }

  // Automatic start with the saved default languages.
  let autoState = {},
    autoVersion = 0;
  function match(code, exclude) {
    if (!code) return;
    const candidates = tracks.filter((t) => t.id !== exclude && normalize(t.lang || '') === code);
    return candidates.find((t) => !/forced/i.test(t.kind || '')) || candidates[0];
  }
  function autoStart(force = false) {
    if (!ui || !video || run || loading || !enabledHere() || !autoAllowed() || !onWatch()) return;
    const id = currentPath() + '\n' + key;
    if (!force && autoState.id === id && (autoState.done || autoState.sig === signature)) return;
    autoState = { id, sig: signature, done: false };
    if (!tracks.length) return;
    const learning = P.get('lang.first'),
      native = P.get('lang.second');
    if (!learning) {
      autoState.done = true;
      toast('Choose the languages LingoByLine should show.', 'Choose languages', () => open('general'));
      return;
    }
    const first = match(learning);
    // The catalog can still grow, so a missing language is retried on the next change.
    if (!first) {
      toast('This title has no ' + P.name(learning) + ' subtitles.', 'Choose tracks', () => open('tracks'));
      return;
    }
    autoState.done = true;
    const second = native && native !== learning ? match(native, first.id) : undefined;
    if (second || !native || native === learning) return start({ first, second }, true);
    const sourceLanguage = normalize(first.lang),
      api = globalThis.Translator,
      missing = 'This title has no ' + P.name(native) + ' subtitles';
    if (!api || !targets.includes(native) || !targets.includes(sourceLanguage)) {
      start({ first }, true);
      toast(missing + '.');
      return;
    }
    const version = ++autoVersion,
      videoAt = video,
      keyAt = key;
    const current = () => version === autoVersion && video === videoAt && key === keyAt && autoState.id === id;
    const translate = () => current() && start({ first, second: first, target: native }, true);
    api
      .availability({ sourceLanguage, targetLanguage: native })
      .catch(() => 'unavailable')
      .then((state) => {
        if (!current() || run || loading || !enabledHere()) return;
        if (state === 'available') return translate();
        // A click on our own switch still counts as permission to download.
        if (state !== 'unavailable' && switchedAt > performance.now() - 4000 && navigator.userActivation?.isActive)
          return translate();
        start({ first }, true);
        if (state === 'unavailable') toast(missing + ', and Chrome cannot translate into it here.');
        // Downloading a language pack needs a click.
        else toast(missing + '. Chrome can translate them on this device.', 'Translate', translate);
      });
  }
  let switchedAt = -Infinity;
  function setEnabled(on) {
    if (navigator.userActivation?.isActive) switchedAt = performance.now();
    P.set({ [enabledKey]: on }).catch(() => toast('Chrome could not save this setting.'));
  }

  // Toast and floating button live over the video.
  let toastTimer;
  function toast(text, label, action) {
    if (!ui) return;
    clearTimeout(toastTimer);
    ui.toastText.textContent = text;
    ui.toastAction.hidden = !label;
    ui.toastAction.textContent = label || '';
    ui.toastAction.onclick = () => {
      hideToast();
      action();
    };
    ui.toast.hidden = false;
    place();
    toastTimer = setTimeout(hideToast, label ? 15000 : 7000);
  }
  function hideToast() {
    clearTimeout(toastTimer);
    if (ui) ui.toast.hidden = true;
  }
  function videoBox() {
    const host = ui.host.getBoundingClientRect();
    const scaleX = host.width / ui.host.offsetWidth || 1,
      scaleY = host.height / ui.host.offsetHeight || 1;
    const r = video.getBoundingClientRect();
    const left = Math.max(host.left, r.left, 0),
      top = Math.max(host.top, r.top, 0),
      right = Math.min(host.right, r.right, innerWidth),
      bottom = Math.min(host.bottom, r.bottom, innerHeight);
    return {
      host,
      scaleX,
      scaleY,
      left: (left - host.left) / scaleX,
      top: (top - host.top) / scaleY,
      width: Math.max(0, right - left) / scaleX,
      height: Math.max(0, bottom - top) / scaleY
    };
  }
  let barSeen = false,
    pointerUntil = 0,
    quick = false;
  function place() {
    if (!ui || !toggle) return;
    if (!video?.isConnected || !playerPage()) {
      toggle.host.remove();
      ui.float.hidden = ui.toast.hidden = ui.transcript.panel.hidden = true;
      closeMenu();
      return;
    }
    const menuOpen = !ui.menu.hidden || toggle.host.shadowRoot.activeElement;
    const spot = IntertitleControlBar.locate(service, video, { deep: !quick });
    if (spot) {
      barSeen = true;
      toggle.host.removeAttribute('data-floating');
      toggle.host.style.setProperty('--intertitles-height', spot.height + 'px');
      if (toggle.host.parentNode !== spot.parent || toggle.host.nextSibling !== spot.before)
        spot.parent.insertBefore(toggle.host, spot.before);
      ui.float.hidden = true;
    } else if (barSeen && !menuOpen) {
      // The service hides its controls while idle. Ours hides with them, unless its menu is in use.
      if (toggle.host.parentNode !== ui.float) toggle.host.remove();
      ui.float.hidden = true;
    } else {
      if (toggle.host.parentNode !== ui.float) ui.float.append(toggle.host);
      toggle.host.setAttribute('data-floating', '');
      ui.float.hidden = false;
    }
    const box = videoBox();
    placeTranscript(box);
    if (!run?.readers && !ui.transcript.panel.hidden) ui.transcript.setCues([]);
    if (!ui.float.hidden) {
      ui.float.style.left = box.left + box.width - lane(box.width, box.height).right - 12 + 'px';
      ui.float.style.top = box.top + 12 + 'px';
      ui.float.style.transform = 'translateX(-100%)';
      const awake =
        video.paused ||
        performance.now() < pointerUntil ||
        !ui.menu.hidden ||
        toggle.host.shadowRoot.activeElement;
      ui.float.classList.toggle('idle', !awake);
    }
    if (!ui.toast.hidden) {
      ui.toast.style.left = box.left + box.width / 2 + 'px';
      ui.toast.style.top = box.top + 16 + 'px';
    }
    if (!ui.menu.hidden) placeMenu();
  }
  function placeMenu() {
    const host = ui.host.getBoundingClientRect();
    const scaleX = host.width / ui.host.offsetWidth || 1,
      scaleY = host.height / ui.host.offsetHeight || 1;
    const b = toggle.more.getBoundingClientRect();
    if (!b.width) return closeMenu();
    const width = ui.menu.offsetWidth,
      height = ui.menu.offsetHeight;
    const right = (b.right - host.left) / scaleX;
    const left = Math.min(Math.max(8, right - width), ui.host.offsetWidth - width - 8);
    const below = (b.bottom - host.top) / scaleY + 8,
      above = (b.top - host.top) / scaleY - height - 8;
    ui.menu.style.left = left + 'px';
    ui.menu.style.top = (above >= 8 && below + height > ui.host.offsetHeight ? above : below) + 'px';
  }
  function openMenu() {
    ui.menu.hidden = false;
    toggle.more.setAttribute('aria-expanded', 'true');
    mount();
    placeMenu();
    ui.menu.querySelector('input').focus({ preventScroll: true });
  }
  function closeMenu(restoreFocus = false) {
    if (ui.menu.hidden) return;
    ui.menu.hidden = true;
    toggle.more.setAttribute('aria-expanded', 'false');
    if (restoreFocus) toggle.more.focus({ preventScroll: true });
  }

  // Preferences reflected in the overlay and both control surfaces.
  let languageSignature = '';
  function syncLanguages() {
    if (!ui) return;
    const offered = tracks.map((t) => normalize(t.lang || '')).filter(Boolean);
    const codes = P.languageOptions(offered);
    const sig = codes.join(' ');
    if (sig !== languageSignature) {
      languageSignature = sig;
      for (const select of [ui.langFirst, ui.langSecond]) {
        const options = codes.map((c) => new Option(P.name(c), c));
        if (select === ui.langFirst) options.unshift(new Option('Choose a language', ''));
        select.replaceChildren(...options);
      }
    }
    ui.langFirst.value = P.get('lang.first');
    ui.langSecond.value = P.get('lang.second');
    ui.swap.disabled = !P.get('lang.first');
  }
  function syncPrefs() {
    if (!ui) return;
    const on = enabledHere();
    toggle.setOn(on);
    for (const input of ui.enabled) input.checked = on;
    for (const line of ['first', 'second']) {
      const value = P.get('visibility.' + line);
      ui.host.dataset[line] = value;
      for (const inputs of ui.visibility[line]) inputs[value].checked = true;
    }
    for (const input of ui.autoPause) input.checked = P.get('autoPause');
    ui.transcriptSwitch.checked = transcriptOpen();
    syncShortcuts();
    syncLanguages();
  }
  function onPrefs(changed) {
    syncPrefs();
    if (changed.includes('transcript.open')) {
      place();
      if (run) run.layout = '';
      render();
    }
    if (changed.includes(enabledKey)) {
      if (enabledHere()) {
        autoState = {};
        if (!run && !loading && !tracks.length) scan();
        autoStart(true);
      } else {
        autoVersion++;
        stop();
        hideToast();
        if (!ui.panel.hidden) ui.status.textContent = 'Subtitles are off.';
      }
    } else if (!applying && changed.some((k) => k.startsWith('lang.')) && enabledHere() && autoAllowed()) {
      // Changing the defaults applies them to the current title too.
      autoVersion++;
      hideToast();
      stop();
      autoStart(true);
    }
  }
  function reveal(e) {
    if (!run?.readers) return;
    ui.lines.forEach((line, i) => {
      if (ui.host.dataset[i ? 'second' : 'first'] !== 'blur') return line.classList.remove('reveal');
      const r = line.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      line.classList.toggle('reveal', inside);
    });
  }

  let toggle;
  function ensure() {
    if (ui) return;
    ui = IntertitlePicker.create(provider);
    toggle = IntertitlePicker.createToggle();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, hideNative];
    if (youtube) {
      for (const event of ['yt-navigate-finish', 'popstate']) window.addEventListener(event, () => scan());
    }
    ui.close.onclick = close;
    ui.done.onclick = close;
    ui.generalDone.onclick = close;
    ui.stop.onclick = () => {
      stop();
      setEnabled(false);
      ui.status.textContent = 'Subtitles are off.';
    };
    ui.refresh.onclick = () => {
      signature = 'rescan';
      packetStamp = '';
      scan();
    };
    ui.apply.onclick = apply;
    ui.ai.onchange = updatePairs;
    ui.useProvider.onclick = () => {
      if (loading) stop();
      translationProblem = false;
      ui.ai.checked = false;
      updatePairs();
      ui.status.textContent = 'Select a provider track for the second line, then press Show subtitles.';
      ui.second.focus();
    };
    ui.source.onchange = updatePairs;
    ui.first.onchange = controls;
    ui.second.onchange = controls;
    ui.target.onchange = controls;
    ui.panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        close();
      }
    });
    for (const input of ui.enabled) input.onchange = () => setEnabled(input.checked);
    for (const line of ['first', 'second'])
      for (const inputs of ui.visibility[line])
        for (const input of Object.values(inputs))
          input.onchange = () => P.set({ ['visibility.' + line]: input.value }).catch(() => {});
    ui.langFirst.onchange = () => P.set({ 'lang.first': ui.langFirst.value }).catch(() => {});
    ui.langSecond.onchange = () => P.set({ 'lang.second': ui.langSecond.value }).catch(() => {});
    ui.swap.onclick = () => P.swapLanguages().catch(() => {});
    for (const input of ui.autoPause) input.onchange = () => P.set({ autoPause: input.checked }).catch(() => {});
    ui.transcriptSwitch.onchange = () => P.set({ 'transcript.open': ui.transcriptSwitch.checked }).catch(() => {});
    ui.transcript.close.onclick = () => P.set({ 'transcript.open': false }).catch(() => {});
    editShortcuts();
    ui.toastDismiss.onclick = hideToast;
    toggle.main.onclick = () => setEnabled(!enabledHere());
    toggle.more.onclick = () => (ui.menu.hidden ? openMenu() : closeMenu(true));
    ui.settings.onclick = () => open('general');
    ui.menu.addEventListener('focusout', () =>
      setTimeout(() => {
        if (!ui.menu.contains(ui.shadow.activeElement) && !toggle.host.shadowRoot.activeElement) closeMenu();
      })
    );
    ui.menu.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMenu(true);
      }
    });
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (!ui.menu.hidden && !e.composedPath().some((n) => n === ui.menu || n === toggle.host)) closeMenu();
      },
      true
    );
    document.addEventListener(
      'pointermove',
      (e) => {
        if (!video) return;
        const r = video.getBoundingClientRect();
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
          pointerUntil = performance.now() + 2500;
          if (!ui.float.hidden && ui.float.classList.contains('idle')) place();
        }
        reveal(e);
      },
      { capture: true, passive: true }
    );
    document.addEventListener('fullscreenchange', () => {
      mount();
      render();
      place();
    });
    P.subscribe(onPrefs);
    syncPrefs();
  }
  function startTimer() {
    if (timer) return;
    timer = setInterval(() => {
      if (performance.now() - lastCheck > 1100) {
        lastCheck = performance.now();
        if (
          !ui.panel.hidden ||
          path !== currentPath() ||
          !video?.isConnected ||
          (!youtube && !area(video))
        )
          scan();
        if (ui.panel.hidden && !run && !loading) {
          clearInterval(timer);
          timer = null;
          return;
        }
        mount();
      }
      render();
    }, 80);
  }
  function open(tab = 'tracks') {
    if (!onWatch()) return;
    ensure();
    const fromMenu = !ui.menu.hidden;
    closeMenu();
    if (ui.panel.hidden) previousFocus = fromMenu ? toggle.more : document.activeElement;
    ui.panel.hidden = false;
    signature = 'rescan';
    scan();
    mount();
    ui.showTab(tab, true);
    render();
    startTimer();
  }

  // Always-on watcher: keeps the toggle in the player and starts subtitles for new titles.
  let lastWatch = 0,
    waits = 0;
  function watch() {
    const now = findVideo();
    if ((!now && !video) || !playerPage(now)) {
      if (path !== currentPath()) resetRoute();
      if (ui) place();
      return;
    }
    ensure();
    const waiting = enabledHere() && !run && !loading && !autoState.done && autoAllowed();
    if (!waiting) waits = 0;
    // Keep asking for a late catalog, less often once it has taken a while.
    const every = waits < 5 ? 2000 : 10000;
    if (now !== video || path !== currentPath() || (waiting && performance.now() - lastWatch > every)) {
      if (waiting) waits++;
      lastWatch = performance.now();
      scan();
    }
    mount();
    place();
    autoStart();
  }
  P.ready.then(() => {
    watch();
    setInterval(watch, 1000);
    let pending = false,
      lastMutation = 0,
      trailing;
    const ours = (n) => n === ui?.host || n === toggle?.host;
    // Players rebuild their control bars and move videos into dialogs. Follow within a frame.
    new MutationObserver((records) => {
      if (pending || !ui) return;
      if (records.every((r) => [...r.addedNodes, ...r.removedNodes].every(ours))) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        if (toggle.host.isConnected && !toggle.host.hasAttribute('data-floating')) return;
        const cheap = () => {
          quick = true;
          try {
            place();
          } finally {
            quick = false;
          }
        };
        // Once the bar is known, only look for it again. Finding the video is left to the interval.
        if (barSeen) return cheap();
        const wait = 250 - (performance.now() - lastMutation);
        if (wait > 0) {
          cheap();
          trailing ??= setTimeout(() => {
            trailing = undefined;
            lastMutation = performance.now();
            watch();
          }, wait);
          return;
        }
        lastMutation = performance.now();
        watch();
      });
    }).observe(document.documentElement, { childList: true, subtree: true });
  });

  globalThis.intertitlesPlayer = {
    service,
    score: () => {
      if (!onWatch()) return -1;
      const v = findVideo();
      return v ? area(v) || v.offsetWidth * v.offsetHeight : 0;
    }
  };
  chrome.runtime.onMessage.addListener((m, _sender, respond) => {
    if (m.type === 'open-picker' && onWatch()) {
      open(['general', 'tracks', 'appearance', 'shortcuts'].includes(m.tab) ? m.tab : 'general');
      respond(true);
    }
  });
})();
