(() => {
  const F = IntertitleFormats,
    T = IntertitleTracks,
    P = IntertitlePrefs,
    W = IntertitleWordStore,
    L = IntertitleLexicon;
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
  const translateOption = ':translate';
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
    customSelection,
    editingSelection = false,
    trackLoadError = false,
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
        native: t,
        element: [...video.querySelectorAll('track')].find((el) => el.track === t)
      });
    }
    tracks = list;
    const sig = JSON.stringify(list.map((t) => [t.id, t.lang, t.label, t.kind]));
    if (sig === signature) return;
    signature = sig;
    const previous = [ui.first.value, ui.second.value, ui.source.value];
    const labels = list.map(trackLabel);
    for (const select of [ui.first, ui.second, ui.source])
      select.replaceChildren(...list.map((t, i) => new Option(labels[i], t.id)));
    if (!list.length) {
      ui.first.add(new Option(key ? 'No tracks found' : 'Waiting for tracks…', ''));
      ui.status.textContent = key
        ? 'This video has no readable subtitles.'
        : 'Start the video, then rescan for subtitles.';
    } else {
      ui.second.prepend(new Option('None', ''));
      ui.second.add(new Option('Translate with Chrome…', translateOption));
      if (!run && !trackLoadError && !translationProblem) ui.status.textContent = '';
    }
    if (editingSelection && list.some((t) => t.id === previous[0])) {
      ui.first.value = previous[0];
      ui.second.value = [...ui.second.options].some((o) => o.value === previous[1]) ? previous[1] : '';
      ui.source.value = list.some((t) => t.id === previous[2]) ? previous[2] : previous[0];
      updatePairs();
    } else {
      syncSelection();
    }
    syncLanguages();
    if (run?.auto && run.ids.some((id) => !list.some((t) => t.id === id))) {
      stop();
      autoState = {};
    }
    autoStart();
  }
  function trackLabel(t) {
    const base = F.trackName(t.lang, t.label);
    const kind = t.kind?.replace(/closedcaptions?|sdh/i, 'CC').replace(/^subtitles?$/i, '');
    const redundantAuto = /^auto$/i.test(kind || '') && /auto|自動|자동/i.test(base);
    return kind && !redundantAuto && !base.toLowerCase().includes(kind.toLowerCase()) ? base + ' · ' + kind : base;
  }
  function syncSelection(selection = run?.selection ?? customSelection) {
    const defaultFirst = match(P.get('lang.first'));
    ui.first.value = selection?.first?.id ?? defaultFirst?.id ?? tracks[0]?.id ?? '';
    if (ui.first.selectedIndex < 0) ui.first.selectedIndex = 0;
    const first = pick(ui.first);
    const defaultSecond = match(P.get('lang.second'), first?.id);
    const second = defaultSecond ?? (!defaultFirst && tracks.find((t) => t.lang !== first?.lang));
    ui.second.value = selection
      ? selection.target ? translateOption : selection.second?.id ?? ''
      : second?.id ?? '';
    if (ui.second.selectedIndex < 0) ui.second.value = '';
    ui.source.value = (selection?.target ? selection.second?.id : first?.id) ?? '';
    if (ui.source.selectedIndex < 0) ui.source.value = ui.first.value;
    ui.first.dataset.previousTrack = ui.first.value;
    updatePairs(selection?.target || P.get('lang.second'));
  }
  function pick(select) {
    return tracks.find((t) => t.id === select.value);
  }
  // A selection named by language. second is '' for a single line.
  function languagePair(selection) {
    const first = normalize(selection.first.lang || ''),
      second = selection.target || normalize(selection.second?.lang || '');
    // A track without a language, or two tracks in one language, cannot be named this way.
    if (first && first !== second && Boolean(second) === Boolean(selection.second)) return { first, second };
  }
  function selectedLanguages() {
    const selection = run?.readers && !translationProblem && (customSelection || carryUsed) && run.selection;
    const pair = selection && languagePair(selection);
    if (pair) return { 'lang.first': pair.first, 'lang.second': pair.second };
  }
  // The form shows exactly what is playing, so applying it would change nothing.
  function unchanged(translation) {
    const playing = run?.readers && !translationProblem && run.selection;
    if (!playing || playing.first.id !== ui.first.value) return false;
    return translation
      ? playing.target === ui.target.value && playing.second?.id === ui.source.value
      : !playing.target && (playing.second?.id ?? '') === ui.second.value;
  }
  function controls() {
    syncToggle();
    const on = enabledHere(),
      translation = ui.second.value === translateOption,
      first = pick(ui.first);
    for (const op of ui.second.options) op.disabled = Boolean(first && op.value === first.id);
    if (ui.second.selectedOptions[0]?.disabled) ui.second.value = '';
    ui.options.hidden = !translation;
    const allowed = !translation || Boolean(pick(ui.source) && ui.target.value && !ui.target.selectedOptions[0]?.disabled);
    ui.apply.disabled = !on || loading || !video || !first || !allowed || unchanged(translation);
    for (const field of [ui.first, ui.second, ui.source, ui.target, ui.refresh]) field.disabled = loading;
    const custom = Boolean(customSelection) || carryUsed;
    const mode = !on
      ? 'LingoByLine is off on ' + provider
      : customSelection ? 'Custom for this video'
        : carryUsed ? 'Custom, kept from earlier in this tab' : 'Following defaults';
    if (ui.videoMode.textContent !== mode) ui.videoMode.textContent = mode;
    ui.enableVideo.hidden = on;
    ui.useDefaults.hidden = ui.customNote.hidden = !on || !custom;
    ui.useDefaults.disabled = ui.generalUseDefaults.disabled = loading;
    const languages = selectedLanguages();
    ui.saveDefaults.hidden = !languages ||
      Object.entries(languages).every(([key, value]) => P.get(key) === value);
    ui.refresh.hidden = !trackLoadError && Boolean(tracks.length);
    const active = run?.readers && run.selection;
    ui.playingSources[0].textContent = active
      ? trackLabel(active.first) + ' · ' + provider + ' subtitles'
      : 'No subtitles playing';
    ui.playingSources[1].textContent = active?.target
      ? P.name(active.target) + ' · Chrome translation' + (translationProblem ? ' stopped' : '')
      : active?.second ? trackLabel(active.second) + ' · ' + provider + ' subtitles' : 'No subtitles playing';
    syncQuick();
  }
  async function updatePairs(before = ui.target.value) {
    const version = ++pairVersion;
    controls();
    if (ui.panel.hidden || ui.second.value !== translateOption) return;
    const sourceLanguage = normalize(pick(ui.source)?.lang || '');
    ui.target.replaceChildren();
    ui.apply.disabled = true;
    ui.useProvider.hidden = true;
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
      P.get('lang.second'),
      normalize(navigator.language),
      'en',
      ...targets
    ].find((c) => targets.includes(c) && results[targets.indexOf(c)] !== 'unavailable');
    ui.target.selectedIndex = preferred ? targets.indexOf(preferred) : -1;
    ui.useProvider.hidden = (Boolean(preferred) && !translationProblem) || !tracks.some((t) => t.id !== ui.first.value);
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
    notice = '';
    cueStore = new Map();
    lastCueList = null;
    if (ui) {
      ui.transcript.reset();
      closeCard();
      lookup?.abort();
      splitting?.abort();
      delete ui.host.dataset.words;
      ui.lines.forEach((l) => (l.textContent = ''));
      document.documentElement.classList.remove('intertitles-active');
      syncNativeVisibility();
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
        leaveTitle();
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
  // A custom pick belongs to its title. Its language pair stays with the tab for the ones after it.
  function leaveTitle() {
    customSelection = undefined;
    carryUsed = false;
    turnedOffHere = false;
    editingSelection = trackLoadError = translationProblem = false;
    autoVersion++;
    autoState = {};
  }
  function resetRoute() {
    leaveTitle();
    hideToast();
    stop();
    masterRead?.abort();
    scanVersion++;
    packetStamp = '';
    key = '';
    catalog = [];
    signature = 'reset';
    path = currentPath();
    if (!onWatch() && ui) {
      closeQuick();
      if (!ui.panel.hidden) close();
    }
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
      pointerUntil = performance.now() + 2500;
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
    .intertitles-started video::-webkit-media-text-track-container,.intertitles-active video::-webkit-media-text-track-container{visibility:hidden!important}
    .intertitles-started :is(.player-timedtext,.atvwebplayersdk-captions-overlay,.atvwebplayersdk-captions-text,.dss-subtitle-renderer,.shaka-text-container,.vjs-text-track-display,.bmpui-ui-subtitle-overlay,[data-testid="subtitles-container"],.ytp-caption-window-container,.caption-window),.intertitles-active :is(.player-timedtext,.atvwebplayersdk-captions-overlay,.atvwebplayersdk-captions-text,.dss-subtitle-renderer,.shaka-text-container,.vjs-text-track-display,.bmpui-ui-subtitle-overlay,[data-testid="subtitles-container"],.ytp-caption-window-container,.caption-window),[data-intertitles-resolving] :is(.ytp-caption-window-container,.caption-window){visibility:hidden!important}
  `);
  // The site's own captions give way while LingoByLine loads or shows its lines, and stay when it has none to show.
  function syncNativeVisibility() {
    document.documentElement.classList.toggle('intertitles-started', Boolean(run) && enabledHere());
  }
  function setLine(index, text) {
    const line = ui.lines[index];
    const same = line.textContent === text;
    if (index === 0) {
      // Line 1 is built from word spans when word cards can work on it. Its text stays the same.
      const lang = text && wordsLanguage();
      const stamp = lang ? [lang, W.revision, joinsRevision].join(':') : '';
      if (same && (line.dataset.words || '') === stamp) return false;
      if (!same) closeCard();
      writeWords(line, text, stamp);
      if (card) markCard();
      return !same;
    }
    if (same) return false;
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
          if (run === s) translationFailed(s);
        })
        .finally(() => {
          s.translating = false;
        });
    }
    return '';
  }
  function translationFailed(s) {
    // A line and a batch can fail together when the model goes away.
    if (!s.translator) return;
    s.translator.destroy();
    s.translator = null;
    setLine(1, '');
    showError(
      quickOpen()
        ? 'Chrome translation stopped. Pick the translation again to retry.'
        : 'Chrome translation stopped. Choose Apply to this video to retry.',
      { translation: true, keepPlaying: true }
    );
  }
  // One request for a batch of cues, each behind a numbered marker. Chrome can fold line breaks,
  // so every marker is checked before any cue is given its text. Returns nothing when they do not line up.
  async function translateBatch(s, batch) {
    const text = batch.length === 1
      ? batch[0].text
      : batch.map((cue, i) => '⟦' + (i + 1) + '⟧ ' + cue.text).join('\n');
    const result = (await s.translator.translate(text, { signal: s.controller.signal })).trim();
    if (!result) return;
    if (batch.length === 1) return [result];
    const markers = [...result.matchAll(/⟦(\d+)⟧/g)];
    if (
      markers.length !== batch.length ||
      markers[0].index !== 0 ||
      markers.some((mark, i) => mark[1] !== String(i + 1))
    ) return;
    const texts = markers.map((mark, i) => result.slice(mark.index + mark[0].length, markers[i + 1]?.index).trim());
    if (texts.every((text) => text && !/[⟦⟧]/.test(text))) return texts;
  }
  // A complete track is translated in the background, a batch at a time, starting where playback is.
  // Lines that play before their batch is in are translated one at a time, as they are for a live track.
  const trackBatch = 40,
    translatingTrack = 'Translating the subtitle track…';
  async function translateTrack(s) {
    try {
      const all = await s.readers[1].all();
      if (run !== s || !s.translator) return;
      const cues = all.filter((cue) => cue.text.trim() && !/[⟦⟧]/.test(cue.text));
      const batches = [];
      for (let i = 0; i < cues.length; i += trackBatch) batches.push(cues.slice(i, i + trackBatch));
      const done = [];
      while (batches.length) {
        // Playback may have moved since the last batch. The lines about to play come first.
        const now = (s.native[1] ? video?.currentTime : titleTime) || 0;
        const ahead = batches.findIndex((batch) => batch.at(-1).end > now);
        const [batch] = batches.splice(Math.max(0, ahead), 1);
        const texts = await translateBatch(s, batch);
        if (run !== s || !s.translator) return;
        if (!texts) continue;
        batch.forEach((cue, i) => done.push({ ...cue, text: texts[i] }));
        s.translatedTrack = T.indexed([...done]);
      }
    } catch (error) {
      if (run === s && error?.name !== 'QuotaExceededError') translationFailed(s);
    } finally {
      if (run === s && ui.status.textContent === translatingTrack) ui.status.textContent = '';
    }
  }
  function readSecond(s, time, request = false) {
    if (!s.translate) return s.readers[1](time);
    if (!s.translator) return '';
    const ready = s.translatedTrack?.(time);
    if (ready) return ready;
    const source = s.readers[1](time);
    return request ? translated(s, source) : s.cache.get(source) || '';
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
    // The sample in Appearance shows the whole frame, also while part of the video is off screen
    // or clipped by its player (YouTube parks an unstarted video above its own player).
    const frameWidth = rect.width / scaleX,
      frameHeight = rect.height / scaleY;
    if (!ui.panel.hidden && frameWidth && frameHeight) {
      const geometry = frameWidth + ':' + frameHeight;
      if (geometry !== previewGeometry) {
        previewGeometry = geometry;
        const size = Math.min(50, Math.max(15, frameWidth * 0.027));
        ui.host.style.setProperty('--preview-font-ratio', 100 * size / frameHeight);
        ui.host.style.setProperty('--preview-pixel-ratio', 100 / frameHeight);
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
      second = showing && run === s ? readSecond(s, s.native[1] ? time : titleTime, true) : '';
    if (run !== s) return;
    const layout = [width, height, ui.appearance.revision, side.right, side.bottom].join(':');
    const changed = layout !== s.layout;
    s.layout = layout;
    if (showing) autoPause(s, s.native[0] ? time : titleTime);
    const laneBottom = videoBottom - side.bottom * scaleY;
    if (setLine(0, top) || changed) fitLine(0, videoTop, laneBottom);
    if (setLine(1, second) || changed) fitLine(1, videoTop, laneBottom);
    // Words take the pointer only while the video is paused on a line.
    const hover = Boolean(ui.lines[0].dataset.words) && video.paused && !video.ended && !video.seeking;
    if (hover !== ('words' in ui.host.dataset)) {
      if (hover) ui.host.dataset.words = '';
      else {
        delete ui.host.dataset.words;
        closeCard();
      }
    }
    if (card) placeCard();
    if (hover) regroup();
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
    return readSecond(s, (cue.start + cue.end) / 2);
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
    if (path.includes(ui.panel) || path.includes(ui.quick) || path.includes(ui.welcome)) return;
    if (!P.get('shortcuts.enabled')) return;
    const action = Object.keys(P.shortcuts).find((a) => P.get('shortcut.' + a) === e.code);
    if (!action) return;
    // While LingoByLine is off, keys belong to the player (Netflix skips intros with S).
    // The toggle key only undoes a switch-off made on this page.
    if (!enabledHere() && !(action === 'toggle' && turnedOffHere)) return;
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
    ui.shortcutsEnabled.onchange = () => {
      editingShortcut = null;
      ui.shortcutsStatus.textContent = '';
      P.set({ 'shortcuts.enabled': ui.shortcutsEnabled.checked }).catch(() => {
        ui.shortcutsStatus.textContent = 'Chrome could not save your shortcut setting.';
      });
    };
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

  // translation: Chrome's translator failed, and the subtitle tracks themselves are fine.
  function showError(message, { translation = false, keepPlaying = false } = {}) {
    const failed = run;
    translationProblem = translation;
    trackLoadError = !translation;
    if (!keepPlaying) stop();
    message ||= 'Could not load these subtitles. Rescan and try again.';
    notice = message;
    ui.status.textContent = message;
    // The button's tooltip gives the reason too.
    syncToggle();
    if (failed?.auto && ui.panel.hidden) {
      toast(message, 'Open settings', () => open('tracks'));
      return;
    }
    if (!ui.panel.hidden && ui.editingAppearance) ui.status.textContent += ' Open This video to continue.';
    const opened = ui.panel.hidden && !quickOpen();
    if (opened) {
      previousFocus = document.activeElement;
      ui.showTracks(false);
      ui.panel.hidden = false;
    }
    // The form shows the pick that failed, ready to retry. A panel that was closed has lists to fill first.
    if ((translation || opened) && failed) {
      editingSelection = false;
      syncSelection(failed.selection);
    }
    controls();
  }
  function apply() {
    if (ui.apply.disabled) return;
    const translation = ui.second.value === translateOption;
    const selection = {
      first: pick(ui.first),
      second: pick(translation ? ui.source : ui.second),
      target: translation ? ui.target.value : ''
    };
    return choose(selection);
  }
  // A pick made by hand for this video, from settings or the options popover.
  function choose(selection) {
    autoVersion++;
    editingSelection = false;
    customSelection = selection;
    carryUsed = false;
    const pair = languagePair(selection);
    setCarry(pair && { ...pair, translated: Boolean(selection.target) });
    autoState = { done: true };
    return start(selection);
  }

  // The options popover: tracks for this video, applied the moment one is picked.
  const quickTranslate = 'quick:translate',
    quickOther = 'quick:other';
  const quickOpen = () => Boolean(ui && !ui.quick.hidden);
  const quickAvailability = new Map();
  let quickSignature = '';
  // What plays, or what would start: the same selection the This video tab shows.
  function shownSelection() {
    if (run?.selection) return run.selection;
    const translation = ui.second.value === translateOption;
    return {
      first: pick(ui.first),
      second: pick(translation ? ui.source : ui.second),
      target: translation ? ui.target.value || P.get('lang.second') : ''
    };
  }
  // One entry translates line 1's own track into the default line 2 language.
  function quickTarget(first) {
    const native = P.get('lang.second'),
      source = normalize(first?.lang || '');
    if (!globalThis.Translator || !native || !source || native === source) return;
    if (!targets.includes(native) || !targets.includes(source)) return;
    const pair = source + '>' + native;
    if (!quickAvailability.has(pair)) {
      quickAvailability.set(pair, '');
      globalThis.Translator.availability({ sourceLanguage: source, targetLanguage: native })
        .catch(() => 'unavailable')
        .then((state) => {
          quickAvailability.set(pair, state);
          syncQuick();
        });
    }
    return { native, unavailable: quickAvailability.get(pair) === 'unavailable' };
  }
  function syncQuick() {
    if (!quickOpen()) return;
    const on = enabledHere(),
      shown = shownSelection(),
      first = shown.first,
      // A translation that failed is not playing. Showing None lets the same entry be picked again.
      second = translationProblem ? undefined : shown.second,
      target = translationProblem ? '' : shown.target,
      offer = quickTarget(first),
      oneTap = Boolean(target && offer && target === offer.native && second?.id === first?.id),
      other = target && !oneTap ? 'Chrome translation · ' + P.name(target) : '';
    const sig = JSON.stringify([tracks.map((t) => [t.id, trackLabel(t)]), first?.id, offer, other, ui.first.options[0]?.text]);
    if (sig !== quickSignature) {
      quickSignature = sig;
      const options = () => tracks.map((t) => new Option(trackLabel(t), t.id));
      ui.quickFirst.replaceChildren(...(tracks.length ? options() : [new Option(ui.first.options[0]?.text || '', '')]));
      const seconds = [new Option('None', ''), ...options()];
      for (const op of seconds) op.disabled = Boolean(first && op.value === first.id);
      if (offer) {
        const op = new Option('Translate to ' + P.name(offer.native) + (offer.unavailable ? ' · unavailable' : ''), quickTranslate);
        op.disabled = offer.unavailable && !oneTap;
        seconds.push(op);
      }
      if (other) seconds.push(new Option(other, quickOther));
      ui.quickSecond.replaceChildren(...seconds);
    }
    ui.quickFirst.value = first?.id ?? '';
    ui.quickSecond.value = oneTap ? quickTranslate : other ? quickOther : second?.id ?? '';
    ui.quickEnable.hidden = on;
    ui.quickFirst.disabled = ui.quickSecond.disabled = !on || !tracks.length;
    for (const input of ui.quick.querySelectorAll('input')) input.disabled = !on;
  }
  function quickChoose() {
    const first = tracks.find((t) => t.id === ui.quickFirst.value);
    if (!first || !enabledHere()) return syncQuick();
    const value = ui.quickSecond.value,
      shown = shownSelection();
    let selection = { first, second: tracks.find((t) => t.id === value && t.id !== first.id), target: '' };
    if (value === quickTranslate) {
      const offer = quickTarget(first);
      if (offer && !offer.unavailable) selection = { first, second: first, target: offer.native };
    } else if (value === quickOther && shown.second) selection = { first, second: shown.second, target: shown.target };
    // Create the translator inside this change event, so Chrome may download a language pack.
    choose(selection);
    syncSelection(selection);
  }
  function placeQuick() {
    const b = toggle.more.getBoundingClientRect();
    if (!b.width) return closeQuick();
    const host = ui.host.getBoundingClientRect();
    const scaleX = host.width / ui.host.offsetWidth || 1,
      scaleY = host.height / ui.host.offsetHeight || 1;
    ui.quick.style.maxHeight = ui.host.offsetHeight - 16 + 'px';
    const width = ui.quick.offsetWidth,
      height = ui.quick.offsetHeight;
    const right = (b.right - host.left) / scaleX;
    const above = (b.top - host.top) / scaleY - height - 8,
      below = (b.bottom - host.top) / scaleY + 8;
    ui.quick.style.left = Math.max(8, Math.min(right - width, ui.host.offsetWidth - width - 8)) + 'px';
    ui.quick.style.top = (above >= 8 || below + height > ui.host.offsetHeight ? Math.max(8, above) : below) + 'px';
  }
  function openQuick() {
    if (!onWatch()) return;
    ui.quick.hidden = false;
    toggle.more.setAttribute('aria-expanded', 'true');
    ui.quickStatus.textContent = ui.status.textContent;
    scan();
    mount();
    syncQuick();
    placeQuick();
    (ui.quickEnable.hidden ? ui.quickFirst : ui.quickEnable).focus({ preventScroll: true });
  }
  function closeQuick(restoreFocus = false) {
    if (!quickOpen()) return;
    ui.quick.hidden = true;
    ui.quickStatus.textContent = '';
    toggle.more.setAttribute('aria-expanded', String(!ui.panel.hidden));
    if (restoreFocus) toggle.more.focus({ preventScroll: true });
  }
  // selection: { first, second (track, or translation source when target is set), target }
  async function start(selection, auto = false) {
    if (!video) return;
    stop();
    hideToast();
    loading = true;
    const ai = Boolean(selection.target);
    trackLoadError = translationProblem = false;
    const s = {
      controller: new AbortController(),
      modes: new Map(),
      cache: new Map(),
      translate: ai,
      auto,
      selection,
      ids: [selection.first, selection.second].filter(Boolean).map((t) => t.id)
    };
    run = s;
    syncNativeVisibility();
    if (auto && !editingSelection) syncSelection(selection);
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
      ui.status.textContent = ai && second.all ? translatingTrack : '';
      if (ai && second.all) void translateTrack(s);
      render();
      void syncWordsHint();
      if (sceneTime !== undefined) {
        const time = sceneTime;
        sceneTime = undefined;
        seekTo(time);
      }
    } catch (error) {
      if (run === s)
        showError(
          modelFailed
            ? 'Chrome could not start this language pair. Check the connection for the first download, then ' +
                (quickOpen() ? 'pick it again' : 'choose Apply to this video') + ' to retry.'
            : error?.message,
          { translation: modelFailed }
        );
    }
  }
  function close() {
    if (ui.panel.hidden) return;
    ui.panel.hidden = true;
    toggle.more.setAttribute('aria-expanded', 'false');
    editingSelection = false;
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    if (!run) {
      clearInterval(timer);
      timer = null;
    }
  }

  // Automatic start with the saved default languages.
  let autoState = {},
    autoVersion = 0;
  // The last custom pick in this tab, by language: { first, second, translated }, second '' for one line.
  // Later titles that have the same languages start with it in place of the defaults, until Use defaults.
  let carry,
    carryLoaded = false,
    carryUsed = false;
  const validPair = (v) =>
    typeof v?.first === 'string' && Boolean(v.first) && normalize(v.first) === v.first &&
    typeof v.second === 'string' && (!v.second || normalize(v.second) === v.second) && v.first !== v.second &&
    typeof v.translated === 'boolean';
  // A title can play the pair when it has line 1's language and, unless Chrome translated line 2, line 2's.
  function carries() {
    const first = carry && match(carry.first);
    return Boolean(first && (carry.translated || !carry.second || match(carry.second, first.id)));
  }
  function tabLanguages(message) {
    try {
      return chrome.runtime.sendMessage({ type: 'tab-languages', ...message }).catch(() => {});
    } catch {
      // The extension was reloaded under this page.
      return Promise.resolve();
    }
  }
  const carryReady = tabLanguages().then((saved) => {
    // A pick made before this answer arrived is newer than what was saved.
    if (!carryLoaded && validPair(saved?.value)) {
      const { first, second, translated } = saved.value;
      carry = { first, second, translated };
    }
    carryLoaded = true;
  });
  function setCarry(pair) {
    const same = ['first', 'second', 'translated'].every((k) => pair?.[k] === carry?.[k]);
    if (carryLoaded && same) return;
    carryLoaded = true;
    carry = pair;
    tabLanguages({ value: pair ?? null });
  }
  function match(code, exclude) {
    if (!code) return;
    const candidates = tracks.filter((t) => t.id !== exclude && normalize(t.lang || '') === code);
    return candidates.find((t) => !/forced/i.test(t.kind || '')) || candidates[0];
  }
  function autoStart(force = false) {
    if (!ui || !video || run || loading || !enabledHere() || !autoAllowed() || !onWatch()) return;
    if (customSelection) {
      if (autoState.done && !force) return;
      if (!tracks.length) return;
      // A player that replaces its video gives its native tracks new ids. The same track is found again by its name.
      const again = (t, taken) =>
        tracks.find((x) => x.id === t.id) ||
        tracks.find((x) => x !== taken && x.lang === t.lang && x.label === t.label && x.kind === t.kind);
      const { first, second, target } = customSelection;
      const currentFirst = again(first),
        currentSecond = second && (second.id === first.id ? currentFirst : again(second, currentFirst));
      if (currentFirst && (!second || currentSecond)) {
        customSelection = { first: currentFirst, second: currentSecond, target };
        autoState = { done: true };
        start(customSelection);
        // The form was filled before the pick was found again.
        if (!editingSelection) syncSelection();
        return;
      }
      // The pick is gone from this title. Its languages, kept for the tab, or the defaults take over below.
      customSelection = undefined;
    }
    const id = currentPath() + '\n' + key;
    if (!force && autoState.id === id && (autoState.done || autoState.sig === signature)) return;
    autoState = { id, sig: signature, done: false };
    if (!tracks.length) return;
    carryUsed = carries();
    const learning = carryUsed ? carry.first : P.get('lang.first'),
      native = carryUsed ? carry.second : P.get('lang.second');
    if (!learning) {
      // The first-run card asks the same question.
      if (welcomeDue()) return;
      autoState.done = true;
      toast('Choose the languages LingoByLine should show.', 'Choose languages', () => open('general'));
      return;
    }
    const first = match(learning);
    // The catalog can still grow, so a missing language is retried on the next change.
    if (!first) {
      notice = 'This title has no ' + P.name(learning) + ' subtitles.';
      syncToggle();
      toast(notice, 'Choose subtitles for this video', () => open('tracks'));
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
        start({ first }, true);
        if (state === 'unavailable') toast(missing + ', and Chrome cannot translate into it here.');
        // Downloading a language pack needs a click.
        else toast(missing + '. Chrome can translate them on this device.', 'Translate', translate);
      });
  }
  // Set when LingoByLine is switched off from this page. Its shortcut switches it back on while the
  // message that says so is showing. After that the key belongs to the site's player again.
  let turnedOffHere = false;
  function setEnabled(on) {
    if (on === enabledHere()) return;
    // The change applies at once: onPrefs has already run when set() returns.
    P.set({ [enabledKey]: on }).catch(() => toast('Chrome could not save this setting.'));
    if (!on) {
      const code = P.get('shortcuts.enabled') && playerPage() && P.get('shortcut.toggle');
      toast('LingoByLine off' + (code ? ' · press ' + P.keyLabel(code) + ' to turn it back on' : ''));
      turnedOffHere = true;
    } else if (ui.toast.hidden) toast('LingoByLine on');
  }
  // The button shows whether subtitles are on, and whether there is anything to show.
  let notice = '';
  function syncToggle() {
    if (!toggle) return;
    if (!enabledHere()) return toggle.setState('off');
    if (run?.readers) return toggle.setState('on');
    const why = loading
      ? 'Loading subtitles…'
      : !customSelection && !carryUsed && !P.get('lang.first')
        ? 'Choose your languages in settings.'
        : notice || (tracks.length ? 'No subtitles are showing.' : 'No subtitles found for this title yet.');
    toggle.setState('waiting', 'LingoByLine is on. ' + why);
  }
  // First run: no learning language yet, and the card has not been answered.
  const welcomeDue = () => !P.get('lang.first') && !P.get('onboarding.done');
  function syncWelcome() {
    const codes = P.languageOptions(tracks.map((t) => normalize(t.lang || '')).filter(Boolean));
    for (const select of [ui.welcomeFirst, ui.welcomeSecond]) {
      // The card always sets up two lines, so a default of none falls back to the browser's language.
      const before = select.options.length
        ? select.value
        : select === ui.welcomeFirst ? '' : P.get('lang.second') || normalize(navigator.language) || 'en';
      const options = codes.map((c) => new Option(P.name(c), c));
      if (select === ui.welcomeFirst) options.unshift(new Option('Choose a language', ''));
      select.replaceChildren(...options);
      select.value = before;
      if (select.selectedIndex < 0) select.selectedIndex = 0;
    }
    ui.welcomeStart.disabled = !ui.welcomeFirst.value || ui.welcomeFirst.value === ui.welcomeSecond.value;
  }

  // Toast and floating button live over the video.
  let toastTimer;
  function toast(text, label, action) {
    if (!ui) return;
    turnedOffHere = false;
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
    turnedOffHere = false;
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
    pointerUntil = 0;
  // The button lives in the player's own control bar when one is found, and floats over the video otherwise.
  // mode 'layout' keeps a docked button where it is. 'quick' looks for the bar without walking shadow roots.
  function dock(box, mode) {
    const host = toggle.host;
    // A small player has no room for the name.
    host.toggleAttribute('data-brief', box.width < 640);
    if (mode === 'layout' && host.isConnected && host.dataset.native) return true;
    const spot = IntertitleControlBar.locate(service, video, { deep: mode !== 'quick' });
    if (spot) {
      barSeen = true;
      host.dataset.native = 'true';
      host.style.setProperty('--h', spot.height + 'px');
      if (host.parentNode !== spot.parent || host.nextSibling !== spot.before) {
        const focused = host.shadowRoot.activeElement;
        spot.parent.insertBefore(host, spot.before);
        focused?.focus({ preventScroll: true });
      }
      return true;
    }
    if (barSeen && !host.shadowRoot.activeElement && !quickOpen()) {
      // The player hides its controls while idle. Ours hides with them, and must not stay behind on its own.
      if (host.parentNode !== ui.float && host.getClientRects().length) host.remove();
      return true;
    }
    if (host.parentNode !== ui.float) {
      delete host.dataset.native;
      host.style.removeProperty('--h');
      ui.float.append(host);
    }
    return false;
  }
  function place(mode) {
    if (!ui || !toggle) return;
    if (!video?.isConnected || !playerPage()) {
      if (toggle.host.parentNode !== ui.float) toggle.host.remove();
      ui.float.hidden = ui.toast.hidden = ui.welcome.hidden = ui.transcript.panel.hidden = true;
      closeQuick();
      return;
    }
    const box = videoBox();
    const docked = dock(box, mode);
    ui.float.hidden = !box.width || !box.height || docked;
    placeTranscript(box);
    if (!run?.readers && !ui.transcript.panel.hidden) ui.transcript.setCues([]);
    if (!ui.float.hidden) {
      // Bottom right, above where control bars sit. A short video has no room there.
      const side = lane(box.width, box.height),
        low = box.height - side.bottom >= 220;
      ui.float.style.left = box.left + box.width - side.right - 12 + 'px';
      ui.float.style.top = (low ? box.top + box.height - side.bottom - 88 - 34 : box.top + 12) + 'px';
      ui.float.style.transform = 'translateX(-100%)';
      const awake = video.paused || performance.now() < pointerUntil || toggle.host.shadowRoot.activeElement || quickOpen();
      ui.float.classList.toggle('idle', !awake);
    }
    const welcome = welcomeDue() && box.width >= 300 && box.height >= 240;
    if (welcome && ui.welcome.hidden) syncWelcome();
    ui.welcome.hidden = !welcome;
    if (welcome) {
      ui.welcome.style.left = box.left + box.width / 2 + 'px';
      ui.welcome.style.top = box.top + 16 + 'px';
    }
    if (!ui.toast.hidden) {
      ui.toast.style.left = box.left + box.width / 2 + 'px';
      ui.toast.style.top = box.top + 16 + (welcome ? ui.welcome.offsetHeight + 8 : 0) + 'px';
    }
    if (quickOpen()) placeQuick();
  }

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
        options.unshift(new Option(select === ui.langFirst ? 'Choose a language' : 'None', ''));
        select.replaceChildren(...options);
      }
      // The first-run card lists the same languages, and keeps what was chosen on it.
      if (!ui.welcome.hidden) syncWelcome();
    }
    ui.langFirst.value = P.get('lang.first');
    ui.langSecond.value = P.get('lang.second');
    ui.swap.disabled = !P.get('lang.first') || !P.get('lang.second');
  }
  function syncPrefs() {
    if (!ui) return;
    syncToggle();
    ui.enabled.checked = enabledHere();
    for (const [id, input] of Object.entries(ui.serviceSwitches)) input.checked = P.get('enabled.' + id);
    for (const line of ['first', 'second']) {
      const value = P.get('visibility.' + line);
      ui.host.dataset[line] = value;
      for (const inputs of ui.visibility[line]) inputs[value].checked = true;
    }
    for (const input of ui.autoPause) input.checked = P.get('autoPause');
    for (const input of ui.transcriptSwitch) input.checked = transcriptOpen();
    for (const input of ui.wordsSwitch) input.checked = P.get('words.enabled');
    ui.wordsLanguage.value = P.get('words.language');
    ui.wordsLanguage.disabled = !P.get('words.enabled');
    void syncWordsHint();
    ui.shortcutsEnabled.checked = P.get('shortcuts.enabled');
    syncShortcuts();
    syncLanguages();
    controls();
  }
  function onPrefs(changed) {
    syncPrefs();
    if (changed.some((k) => k.startsWith('words.'))) closeCard();
    if (changed.includes('transcript.open')) {
      place();
      if (run) run.layout = '';
      render();
    }
    if (changed.some((k) => k === 'lang.first' || k === 'onboarding.done')) {
      // Languages chosen anywhere answer the first-run card for good.
      if (P.get('lang.first') && !P.get('onboarding.done')) P.set({ 'onboarding.done': true }).catch(() => {});
      place('layout');
    }
    if (changed.includes(enabledKey)) {
      syncNativeVisibility();
      if (enabledHere()) {
        turnedOffHere = false;
        autoState = {};
        if (!run && !loading && !tracks.length) scan();
        autoStart(true);
      } else {
        autoVersion++;
        stop();
        hideToast();
        ui.status.textContent = '';
      }
    } else if (
      !customSelection && !carryUsed && changed.some((k) => k.startsWith('lang.')) && enabledHere() && autoAllowed()
    ) {
      autoVersion++;
      trackLoadError = translationProblem = false;
      hideToast();
      ui.status.textContent = '';
      stop();
      if (!editingSelection) syncSelection();
      autoStart(true);
    }
  }
  // Word cards. While the video is paused, the words of line 1 take the pointer: resting on one opens
  // a card written by Chrome's on-device model, and a click keeps the card open.
  const segmenters = new Map();
  // card: the open card. lookup: the request still being written, which outlives a closed card
  // so that coming back to the word finds it ready.
  let card = null,
    lookup,
    dwell,
    leave;
  // The language of line 1 when word cards can work on it.
  let wordsTag, wordsCode;
  function wordsLanguage() {
    if (!P.get('words.enabled') || !run?.readers) return '';
    // Asked on every tick, so the track's language tag is normalized once.
    const tag = ui.lines[0].lang || '';
    if (tag !== wordsTag) wordsCode = normalize((wordsTag = tag));
    return P.modelLanguages.includes(wordsCode) ? wordsCode : '';
  }
  // Pieces of a line that belong together as one word: [start, end) ranges, by language and text.
  // The model's regrouping of a line and the stretch a card names for its headword both land here.
  const joins = new Map();
  let joinsRevision = 0;
  const lineKey = (lang, text) => lang + '\n' + text;
  function join(key, ranges) {
    const merged = [];
    for (const [start, end] of [...(joins.get(key) || []), ...ranges].sort((a, b) => a[0] - b[0])) {
      const last = merged.at(-1);
      if (last && start < last[1]) last[1] = Math.max(last[1], end);
      else merged.push([start, end]);
    }
    if (!joins.has(key) && joins.size >= 300) joins.delete(joins.keys().next().value);
    joins.set(key, merged);
    joinsRevision++;
  }
  // The browser's own word pieces of a line.
  function pieces(lang, text) {
    if (!segmenters.has(lang)) segmenters.set(lang, new Intl.Segmenter(lang, { granularity: 'word' }));
    const list = [];
    for (const { segment, index, isWordLike } of segmenters.get(lang).segment(text))
      if (isWordLike) list.push({ start: index, end: index + segment.length });
    return list;
  }
  // Where saved words stand in a line. A saved word is found in the text itself, however the line is
  // cut, as long as it starts where a piece starts.
  function savedRanges(lang, text, list) {
    const { whole, stems } = W.marks(lang);
    const hay = text.toLowerCase().replace(/\s/g, ' ');
    if (!whole.size || hay.length !== text.length) return [];
    const starts = new Set(list.map((p) => p.start)),
      ends = new Set(list.map((p) => p.end)),
      found = [];
    const scan = (needle, fits) => {
      for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1))
        if (starts.has(i) && fits(i + needle.length)) found.push([i, i + needle.length]);
    };
    for (const word of whole) scan(word, (end) => ends.has(end));
    // A stem counts when an ending follows it: 書 in 書いた, not in 書類.
    for (const stem of stems) scan(stem, (end) => /\p{Script=Hiragana}/u.test(hay[end] || ''));
    return found;
  }
  // stamp: '<language>:<saved-words revision>:<joins revision>', or '' for plain text.
  function writeWords(line, text, stamp) {
    if (!stamp) {
      line.textContent = text;
      delete line.dataset.words;
      return;
    }
    const lang = stamp.slice(0, stamp.indexOf(':')),
      list = pieces(lang, text),
      together = joins.get(lineKey(lang, text)) || [],
      saved = savedRanges(lang, text, list);
    const words = [];
    for (const piece of list) {
      const group = together.find(([start, end]) => piece.start >= start && piece.end <= end),
        last = words.at(-1);
      // Pieces inside one range make one word, with whatever stands between them.
      if (group && last?.group === group) last.end = piece.end;
      else words.push({ start: piece.start, end: piece.end, group });
    }
    const parts = [];
    let at = 0;
    for (const { start, end } of words) {
      if (start > at) parts.push(text.slice(at, start));
      const word = document.createElement('span');
      word.className = saved.some(([from, to]) => start < to && end > from) ? 'w saved' : 'w';
      word.textContent = text.slice(start, end);
      word.dataset.at = start;
      parts.push(word);
      at = end;
    }
    if (at < text.length) parts.push(text.slice(at));
    line.replaceChildren(...parts);
    line.dataset.words = stamp;
  }
  // The word under the card. Words are found by their place in the line, since pieces can merge.
  const cardWord = () =>
    card &&
    [...ui.lines[0].querySelectorAll('.w')].find(
      (word) => +word.dataset.at <= card.at && card.at < +word.dataset.at + word.textContent.length
    );
  // Japanese is written without spaces, and the browser cuts its words into small pieces. While the
  // video is paused on a line, the model regroups the pieces. A card lookup always goes first.
  const grouped = new Set();
  let splitting,
    writing = 0,
    splitAfter = 0;
  function regroup() {
    const lang = wordsLanguage(),
      text = ui.lines[0].textContent,
      key = lineKey(lang, text);
    if (!L.splits(lang) || splitting || writing || grouped.has(key) || performance.now() < splitAfter) return;
    const controller = (splitting = new AbortController());
    L.split(lang, text, controller.signal)
      .then(
        (ranges) => {
          // No answer yet: the model is not ready, so ask again in a while.
          if (ranges === undefined) return void (splitAfter = performance.now() + 2000);
          // An answer that is not the line it was given is dropped, and not asked for again.
          if (grouped.size >= 300) grouped.clear();
          grouped.add(key);
          if (ranges) join(key, ranges);
        },
        () => {}
      )
      .finally(() => splitting === controller && (splitting = null));
  }
  function markCard() {
    const word = cardWord();
    if (word) word.classList.add('on');
    else closeCard();
  }
  function closeCard() {
    clearTimeout(dwell);
    clearTimeout(leave);
    if (!card) return;
    card = null;
    ui.lines[0].querySelector('.w.on')?.classList.remove('on');
    ui.card.panel.hidden = true;
  }
  function placeCard() {
    const word = cardWord();
    if (!word) return closeCard();
    const box = videoBox(),
      at = word.getBoundingClientRect(),
      width = Math.max(200, Math.min(360, box.width - 16)),
      center = ((at.left + at.right) / 2 - box.host.left) / box.scaleX,
      lineTop = (ui.lines[0].getBoundingClientRect().top - box.host.top) / box.scaleY;
    // The card stays where it opened when its word grows into an expression.
    card.center ??= center;
    const left = Math.max(box.left + 8, Math.min(card.center - width / 2, box.left + box.width - width - 8));
    // Anchored by its bottom edge, so the card grows upward as the model answers.
    const place = [width, left, ui.host.offsetHeight - lineTop + 8, Math.max(140, lineTop - box.top - 16)].join(':');
    if (place === card.place) return;
    card.place = place;
    const style = ui.card.panel.style;
    [style.width, style.left, style.bottom, style.maxHeight] = place.split(':').map((n) => n + 'px');
  }
  function scene() {
    const t = playhead() ?? 0;
    const url = new URL(location.href);
    url.hash = '';
    let title = document.title
      .replace(/^\(\d+\)\s*/, '')
      .replace(/\s*[-|–—]\s*(YouTube|Netflix|Prime Video|Disney\+|HBO Max|Max)\s*$/i, '')
      .trim();
    if (Object.values(P.services).includes(title)) title = '';
    // The start of the line, so the link replays it.
    return { service, title: title.slice(0, 200), url: url.href, time: Math.floor(cueAt(cues(t), t)?.start ?? t) };
  }
  function openCard(word, pin) {
    const line = ui.lines[0];
    if (!word.isConnected || !('words' in ui.host.dataset)) return;
    if (cardWord() === word) {
      if (pin) ui.card.setPinned((card.pinned = true));
      return;
    }
    closeCard();
    const at = +word.dataset.at,
      sentence = line.textContent,
      before = sentence.slice(0, at),
      segment = word.textContent,
      learn = wordsLanguage(),
      explain = P.get('words.language'),
      second = ui.lines[1],
      secondLang = normalize(second.lang || '');
    card = {
      at,
      pinned: pin,
      sentence,
      translation: second.textContent,
      source: scene(),
      request: {
        learn,
        explain,
        before,
        segment,
        after: sentence.slice(before.length + segment.length),
        // Line 2 helps pick the right sense when the model reads its language.
        hint: secondLang !== learn && ['en', L.writes(explain)].includes(secondLang) ? second.textContent : ''
      }
    };
    word.classList.add('on');
    ui.card.open(segment, learn, explain);
    ui.card.setPinned(pin);
    placeCard();
    void writeCard(card);
  }
  const cardNotes = {
    missing: 'Word cards need Chrome 148 or newer on a computer.',
    unavailable:
      'Chrome’s on-device AI can’t run here. It needs about 22 GB of free disk space and a recent graphics card or 16 GB of memory.',
    unsupported: 'Word cards are not available for this language.'
  };
  async function writeCard(c, prepared = false) {
    const { learn, explain } = c.request;
    try {
      if (!prepared) {
        const state = await L.status(learn, explain);
        if (card !== c) return;
        if (state === 'download') return offerDownload(c);
        if (state !== 'ready')
          return ui.card.message(
            state === 'untranslatable'
              ? 'Chrome can’t translate cards into ' + P.name(explain) + ' on this device. Choose another language in General.'
              : cardNotes[state]
          );
      }
      ui.card.message('Looking up…');
      // One request at a time: the model answers them in turn.
      lookup?.abort();
      splitting?.abort();
      const controller = (lookup = new AbortController());
      writing++;
      try {
        await L.lookup(c.request, controller.signal, (data, done) => {
          // A word starred before its examples arrived gets them now.
          if (done && W.has(data.lang, data.headword))
            W.update(W.id(data.lang, data.headword), { senses: data.senses, usage: data.usage, examples: data.examples }).catch(() => {});
          if (!c.widened) {
            c.widened = true;
            c.wide = widen(c, data.span);
          }
          // The finished card also answers for the wider word, which is what the pointer finds next.
          if (done && c.wide) L.remember({ ...c.request, ...c.wide }, data);
          if (card !== c) return;
          c.data = data;
          ui.card.fill(data, done);
          ui.card.setSaved(W.has(data.lang, data.headword));
        });
      } finally {
        writing--;
      }
    } catch {
      if (card !== c) return;
      ui.card.message('Chrome could not write this card.', 'Try again');
      ui.card.action.onclick = () => card === c && writeCard(c);
    }
  }
  // The card names the stretch of the line its headword covers: 'give up' for a card opened on 'give'.
  // The hovered word grows to that stretch. Returns the wider word as the parts of a request.
  function widen(c, stretch) {
    const { learn, segment } = c.request,
      text = c.sentence,
      tokens = (stretch || '').trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return;
    const list = pieces(learn, text);
    const pattern = new RegExp(tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'gi');
    for (const match of text.matchAll(pattern)) {
      const start = match.index,
        end = start + match[0].length;
      if (start > c.at || end < c.at + segment.length || end - start <= segment.length) continue;
      // Most of a line is a clause, not an expression.
      const inside = list.filter((p) => p.start >= start && p.end <= end).length;
      if (list.length >= 4 && inside > list.length * 0.6) return;
      join(lineKey(learn, text), [[start, end]]);
      return { before: text.slice(0, start), segment: text.slice(start, end), after: text.slice(end) };
    }
  }
  function offerDownload(c) {
    ui.card.message('Word cards are written by Chrome’s AI on this computer. It needs a one-time download.', 'Download');
    ui.card.action.onclick = () => {
      if (card !== c) return;
      // The download may only start inside this click. Keep the card open to show its progress.
      const ready = L.prepare(c.request.learn, c.request.explain, (what, loaded) => {
        if (card === c)
          ui.card.message(
            (what === 'model' ? 'Downloading Chrome’s AI model · ' : 'Downloading language pack · ') +
              Math.round(loaded * 100) + '%'
          );
      });
      ui.card.setPinned((c.pinned = true));
      ui.card.message('Preparing Chrome’s AI…');
      ready.then(
        () => card === c && writeCard(c, true),
        () => {
          if (card !== c) return;
          ui.card.message('Chrome could not download its AI model. Check your connection and free disk space.', 'Try again');
        }
      );
    };
  }
  // The Open scene link of a saved word carries the time of its line.
  let sceneTime = Number(/(?:^#|&)lingobyline-t=(\d+(?:\.\d+)?)/.exec(location.hash)?.[1] ?? NaN);
  if (!Number.isFinite(sceneTime)) sceneTime = undefined;
  let hintVersion = 0;
  async function syncWordsHint() {
    if (!ui) return;
    const version = ++hintVersion;
    const lang = run?.readers ? normalize(ui.lines[0].lang || '') : '';
    const supported = new Intl.ListFormat('en', { type: 'disjunction' }).format(P.modelLanguages.map(P.name).sort());
    let text = 'Works when line 1 is ' + supported + '.';
    if (!P.get('words.enabled')) text = '';
    else if (lang && !P.modelLanguages.includes(lang)) text = 'Not available for ' + P.name(lang) + '. ' + text;
    else {
      const state = await L.status(lang || 'en', P.get('words.language'));
      if (version !== hintVersion) return;
      text =
        state === 'ready'
          ? lang ? '' : text
          : state === 'download'
            ? 'Chrome downloads what it needs the first time you open a card.'
            : state === 'untranslatable'
              ? 'Chrome can’t translate cards into ' + P.name(P.get('words.language')) + ' on this device.'
              : cardNotes[state];
    }
    ui.wordsHint.textContent = text;
  }
  function wireWords() {
    const line = ui.lines[0],
      panel = ui.card.panel;
    const wordAt = (e) => (e.target instanceof Element ? e.target.closest('.w') : null);
    const later = () => {
      clearTimeout(leave);
      if (card && !card.pinned) leave = setTimeout(closeCard, 250);
    };
    line.addEventListener('pointerover', (e) => {
      const word = wordAt(e);
      clearTimeout(dwell);
      if (!word) return;
      // A pinned card stays on its word until another word is clicked.
      if (card?.pinned) return;
      if (cardWord() === word) return clearTimeout(leave);
      dwell = setTimeout(() => openCard(word, false), 300);
    });
    line.addEventListener('pointerout', () => {
      clearTimeout(dwell);
      later();
    });
    line.addEventListener('click', (e) => {
      const word = wordAt(e);
      if (!word) return;
      clearTimeout(dwell);
      clearTimeout(leave);
      openCard(word, true);
    });
    panel.addEventListener('pointerenter', () => clearTimeout(leave));
    panel.addEventListener('pointerleave', later);
    ui.card.close.onclick = closeCard;
    ui.card.star.onclick = () => {
      const data = card?.data;
      if (!data) return;
      const failed = () => toast('Chrome could not save this word.');
      if (W.has(data.lang, data.headword)) W.remove(W.id(data.lang, data.headword)).catch(failed);
      else
        W.save({
          ...data,
          surface: cardWord()?.textContent || data.surface,
          sentence: card.sentence,
          translation: card.translation,
          source: card.source
        }).catch(failed);
    };
    W.subscribe(() => card?.data && ui.card.setSaved(W.has(card.data.lang, card.data.headword)));
    ui.wordsOpen.onclick = ui.card.words.onclick = () =>
      chrome.runtime.sendMessage({ type: 'open-words' }).catch(() => {});
    for (const input of ui.wordsSwitch)
      input.onchange = () => P.set({ 'words.enabled': input.checked }).catch(() => {});
    ui.wordsLanguage.onchange = () => P.set({ 'words.language': ui.wordsLanguage.value }).catch(() => {});
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (card && !e.composedPath().some((n) => n === panel || n === line)) closeCard();
      },
      true
    );
    addEventListener(
      'keydown',
      (e) => {
        if (!card || e.key !== 'Escape') return;
        e.preventDefault();
        e.stopImmediatePropagation();
        closeCard();
      },
      true
    );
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
    ui = IntertitlePicker.create(provider, service);
    toggle = IntertitlePicker.createToggle();
    ui.float.append(toggle.host);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, hideNative];
    syncNativeVisibility();
    if (youtube) {
      for (const event of ['yt-navigate-finish', 'popstate']) window.addEventListener(event, () => scan());
    }
    ui.close.onclick = close;
    ui.done.onclick = close;
    ui.generalDone.onclick = close;
    // The clicked button hides itself. Line 1 is disabled while subtitles load, so the tab takes the focus then.
    const focusTracks = () => (ui.first.disabled ? ui.showTracks(true) : ui.first.focus({ preventScroll: true }));
    ui.enableVideo.onclick = () => {
      setEnabled(true);
      focusTracks();
    };
    // Back to the defaults, in this video and in the ones after it.
    const useDefaults = () => {
      customSelection = undefined;
      carryUsed = false;
      setCarry();
      editingSelection = trackLoadError = translationProblem = false;
      autoVersion++;
      ui.status.textContent = '';
      stop();
      syncSelection();
      autoStart(true);
    };
    ui.useDefaults.onclick = () => {
      useDefaults();
      focusTracks();
    };
    ui.generalUseDefaults.onclick = () => {
      useDefaults();
      // The button hides itself, so focus moves to the languages it gave way to.
      ui.langFirst.focus({ preventScroll: true });
    };
    ui.saveDefaults.onclick = async () => {
      const languages = selectedLanguages();
      if (!languages) return;
      const selection = run;
      try {
        await P.set(languages);
        if (run === selection) ui.status.textContent = 'Default languages saved.';
      } catch {
        if (run === selection) ui.status.textContent = 'Chrome could not save your default languages.';
      }
    };
    ui.refresh.onclick = () => {
      signature = 'rescan';
      packetStamp = '';
      scan();
    };
    ui.tracksForm.onsubmit = (event) => {
      event.preventDefault();
      apply();
    };
    ui.useProvider.onclick = () => {
      if (loading) stop();
      translationProblem = false;
      const providerTrack = match(P.get('lang.second'), ui.first.value) ??
        tracks.find((t) => t.id !== ui.first.value);
      ui.second.value = providerTrack?.id ?? '';
      ui.second.onchange();
      ui.second.focus();
    };
    ui.first.onchange = () => {
      editingSelection = true;
      if (ui.source.value === ui.first.dataset.previousTrack || !pick(ui.source)) {
        ui.source.value = ui.first.value;
        updatePairs();
      } else controls();
      ui.first.dataset.previousTrack = ui.first.value;
    };
    ui.second.onchange = () => {
      editingSelection = true;
      updatePairs(P.get('lang.second'));
    };
    ui.source.onchange = () => {
      editingSelection = true;
      updatePairs();
    };
    ui.target.onchange = () => {
      editingSelection = true;
      controls();
    };
    ui.panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        close();
      }
    });
    ui.enabled.onchange = () => setEnabled(ui.enabled.checked);
    for (const [id, input] of Object.entries(ui.serviceSwitches))
      input.onchange = () => P.set({ ['enabled.' + id]: input.checked }).catch(() => {
        ui.status.textContent = 'Chrome could not save this setting.';
      });
    for (const line of ['first', 'second'])
      for (const input of ui.visibility[line].flatMap(Object.values))
        input.onchange = () => P.set({ ['visibility.' + line]: input.value }).catch(() => {});
    ui.langFirst.onchange = () => P.set({ 'lang.first': ui.langFirst.value }).catch(() => {});
    ui.langSecond.onchange = () => P.set({ 'lang.second': ui.langSecond.value }).catch(() => {});
    ui.swap.onclick = () => P.swapLanguages().catch(() => {});
    for (const input of ui.autoPause) input.onchange = () => P.set({ autoPause: input.checked }).catch(() => {});
    for (const input of ui.transcriptSwitch)
      input.onchange = () => P.set({ 'transcript.open': input.checked }).catch(() => {});
    ui.transcript.close.onclick = () => P.set({ 'transcript.open': false }).catch(() => {});
    editShortcuts();
    wireWords();
    ui.toastDismiss.onclick = hideToast;
    toggle.main.onclick = () => setEnabled(!enabledHere());
    // The popover needs a docked button and room above it. Otherwise the button opens settings.
    toggle.more.onclick = () => {
      if (quickOpen()) return closeQuick(true);
      const box = video && videoBox();
      if (toggle.host.dataset.native && ui.panel.hidden && box?.width >= 340 && box.height >= 360) openQuick();
      else open('tracks');
    };
    ui.quickFirst.onchange = ui.quickSecond.onchange = quickChoose;
    ui.quickEnable.onclick = () => {
      setEnabled(true);
      // Line 1 stays disabled while the title has no tracks.
      (ui.quickFirst.disabled ? ui.quickSettings : ui.quickFirst).focus({ preventScroll: true });
    };
    ui.quickSettings.onclick = () => open('general');
    // The popover shows the same messages as settings, while it is open.
    new MutationObserver(() => (ui.quickStatus.textContent = quickOpen() ? ui.status.textContent : '')).observe(ui.status, {
      childList: true,
      characterData: true,
      subtree: true
    });
    ui.quick.addEventListener('focusout', () =>
      setTimeout(() => {
        if (!ui.quick.contains(ui.shadow.activeElement) && !toggle.host.shadowRoot.activeElement) closeQuick();
      })
    );
    ui.quick.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeQuick(true);
      }
    });
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (quickOpen() && !e.composedPath().some((n) => n === ui.quick || n === toggle.host)) closeQuick();
      },
      true
    );
    for (const select of [ui.welcomeFirst, ui.welcomeSecond]) select.onchange = syncWelcome;
    ui.welcomeStart.onclick = () => {
      const entries = { 'lang.first': ui.welcomeFirst.value, 'lang.second': ui.welcomeSecond.value, 'onboarding.done': true };
      for (const id of Object.keys(P.services)) entries['enabled.' + id] = true;
      P.set(entries).catch(() => toast('Chrome could not save this setting.'));
    };
    ui.welcomeClose.onclick = () => P.set({ 'onboarding.done': true }).catch(() => {});
    ui.welcome.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        ui.welcomeClose.click();
      }
    });
    document.addEventListener(
      'pointermove',
      (e) => {
        if (!video) return;
        const r = video.getBoundingClientRect();
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
          pointerUntil = performance.now() + 2500;
          if (!ui.float.hidden && ui.float.classList.contains('idle')) place('layout');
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
    const fromQuick = quickOpen();
    closeQuick();
    if (ui.panel.hidden)
      previousFocus = fromQuick ? toggle.more : toggle.host.shadowRoot.activeElement || document.activeElement;
    if (ui.panel.hidden) editingSelection = false;
    ui.panel.hidden = false;
    toggle.more.setAttribute('aria-expanded', 'true');
    signature = 'rescan';
    scan();
    mount();
    ui.showTab(tab, true);
    void syncWordsHint();
    render();
    startTimer();
  }

  // Always-on watcher: keeps the overlay on the video and starts subtitles for new titles.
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
  Promise.all([P.ready, carryReady]).then(() => {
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
        // A docked button stays put: only what floats over the video is repositioned.
        if (toggle.host.isConnected && toggle.host.dataset.native) return place('layout');
        // Once the bar is known, only look for it again. Finding the video is left to the interval.
        if (barSeen) return place('quick');
        // Reposition immediately and throttle finding a video that the player inserted or moved.
        const wait = 250 - (performance.now() - lastMutation);
        if (wait > 0) {
          place('quick');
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
