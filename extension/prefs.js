// Shared preferences for content scripts and the popup. Loading this file must not touch the page.
const IntertitlePrefs = (() => {
  const services = {
    netflix: 'Netflix',
    prime: 'Prime Video',
    hbo: 'HBO Max',
    disney: 'Disney+',
    youtube: 'YouTube'
  };
  // Chrome's on-device Translator publishes this language list.
  const translatorLanguages =
    'ar bg bn cs da de el en es fi fr he hi hr hu id it ja kn ko lt mr nl no pl pt ro ru sk sl sv ta te th tr uk vi zh zh-Hant'.split(
      ' '
    );
  // Chrome's on-device language model reads and writes these. Word cards need one of them on line 1.
  const modelLanguages = ['en', 'es', 'ja', 'de', 'fr'];
  // Offered as defaults although Chrome cannot translate them: Taigi.
  const subtitleLanguages = ['nan'];
  const visibilities = ['show', 'blur', 'hide'];
  // Keyboard shortcuts by KeyboardEvent.code, Language Reactor style. '' turns one off.
  const shortcuts = {
    previous: { label: 'Previous line', default: 'KeyA' },
    next: { label: 'Next line', default: 'KeyD' },
    repeat: { label: 'Repeat line', default: 'KeyR' },
    toggle: { label: 'Turn LingoByLine on or off', default: 'KeyS' },
    first: { label: 'Show, blur or hide line 1', default: 'Digit1' },
    second: { label: 'Show, blur or hide line 2', default: 'Digit2' },
    autoPause: { label: 'Auto-pause after each line', default: 'KeyP' },
    transcript: { label: 'Show or hide the transcript', default: 'KeyQ' }
  };
  const keyCode = /^(Key[A-Z]|Digit[0-9]|Comma|Period|Slash|Semicolon|Quote|BracketLeft|BracketRight|Backslash|Minus|Equal|Backquote)?$/;
  function keyLabel(code) {
    if (!code) return 'Off';
    if (/^Key|^Digit/.test(code)) return code.slice(-1);
    return { Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']',
      Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`' }[code] || code;
  }

  function service(hostname = '') {
    if (/(^|\.)netflix\.com$/.test(hostname)) return 'netflix';
    if (/(^|\.)disneyplus\.com$/.test(hostname)) return 'disney';
    if (/(^|\.)(max|hbomax)\.com$/.test(hostname)) return 'hbo';
    if (hostname === 'www.youtube.com') return 'youtube';
    if (/(^|\.)(primevideo\.com|amazon\.[a-z.]+)$/.test(hostname)) return 'prime';
    return '';
  }
  function normalize(code) {
    try {
      const locale = new Intl.Locale(String(code).replaceAll('_', '-'));
      // Undetermined, no linguistic content, multiple and uncoded are not languages to choose or match.
      if (['und', 'zxx', 'mul', 'mis'].includes(locale.language)) return '';
      if (locale.language === 'zh') return locale.maximize().script === 'Hant' ? 'zh-Hant' : 'zh';
      if (locale.language === 'nb') return 'no';
      return locale.language;
    } catch {
      return '';
    }
  }
  function name(code) {
    // Intl calls Taigi Min Nan Chinese.
    if (code === 'nan') return 'Taigi';
    try {
      return (
        new Intl.DisplayNames([navigator.language], { type: 'language' }).of(
          code === 'zh' ? 'zh-Hans' : code
        ) || code
      );
    } catch {
      return code;
    }
  }

  const isLanguage = (v) => typeof v === 'string' && (v === '' || normalize(v) === v);
  const schema = {
    'lang.first': { default: () => '', valid: isLanguage },
    // Line 1 may be unset on first run. Line 2 may be set to none, for a single line.
    'lang.second': { default: () => normalize(navigator.language) || 'en', valid: isLanguage },
    'visibility.first': { default: () => 'show', valid: (v) => visibilities.includes(v) },
    'visibility.second': { default: () => 'show', valid: (v) => visibilities.includes(v) },
    autoPause: { default: () => false, valid: (v) => typeof v === 'boolean' },
    'transcript.open': { default: () => false, valid: (v) => typeof v === 'boolean' },
    'shortcuts.enabled': { default: () => true, valid: (v) => typeof v === 'boolean' },
    // Word cards for line 1, and the language they explain words in.
    'words.enabled': { default: () => true, valid: (v) => typeof v === 'boolean' },
    'words.language': { default: () => 'en', valid: (v) => translatorLanguages.includes(v) },
    // The first-run card has been answered or dismissed.
    'onboarding.done': { default: () => false, valid: (v) => typeof v === 'boolean' }
  };
  for (const [action, { default: code }] of Object.entries(shortcuts))
    schema['shortcut.' + action] = { default: () => code, valid: (v) => typeof v === 'string' && keyCode.test(v) };
  for (const id of Object.keys(services))
    schema['enabled.' + id] = { default: () => false, valid: (v) => typeof v === 'boolean' };
  const keys = Object.keys(schema);

  const values = Object.fromEntries(keys.map((k) => [k, schema[k].default()]));
  const listeners = new Set();
  const pending = new Map();
  let readVersion = 0;
  function notify(changed) {
    if (!changed.length) return;
    for (const fn of listeners) {
      try {
        fn(changed);
      } catch (error) {
        console.error(error);
      }
    }
  }
  function assign(key, raw) {
    const value = schema[key].valid(raw) ? raw : schema[key].default();
    if (values[key] === value) return false;
    values[key] = value;
    return true;
  }
  async function load() {
    const version = ++readVersion;
    const saved = await chrome.storage.local.get(keys);
    if (version !== readVersion) return false;
    // A write still in flight is newer than what storage reported.
    notify(keys.filter((k) => !pending.has(k) && assign(k, saved[k])));
    return true;
  }
  // A storage change during the first read supersedes it. Resolve once a read has applied.
  const ready = (async () => {
    for (let i = 0; i < 5; i++) if (await load()) return;
  })().catch(() => {});
  try {
    chrome.storage.local.onChanged.addListener((changes) => {
      if (keys.some((k) => Object.hasOwn(changes, k))) load().catch(() => {});
    });
  } catch {}

  function get(key) {
    return values[key];
  }
  // Applies immediately so a click handler can act on the new value while it still has user activation.
  async function set(entries) {
    const accepted = Object.fromEntries(
      Object.entries(entries).filter(([k, v]) => Object.hasOwn(schema, k) && schema[k].valid(v))
    );
    const changed = Object.keys(accepted).filter((k) => assign(k, accepted[k]));
    const token = Symbol();
    for (const k of Object.keys(accepted)) pending.set(k, token);
    notify(changed);
    try {
      await chrome.storage.local.set(accepted);
    } catch (error) {
      // Show what storage actually holds instead of the value that failed to save.
      for (const k of Object.keys(accepted)) if (pending.get(k) === token) pending.delete(k);
      load().catch(() => {});
      throw error;
    } finally {
      for (const k of Object.keys(accepted)) if (pending.get(k) === token) pending.delete(k);
    }
  }
  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }
  function swapLanguages() {
    // Swapping with an empty line would leave line 1 without a language.
    if (!values['lang.first'] || !values['lang.second']) return Promise.resolve();
    return set({ 'lang.first': values['lang.second'], 'lang.second': values['lang.first'] });
  }
  // Defaults list: translator languages, Taigi, and anything already chosen or offered by the title.
  function languageOptions(extra = []) {
    const codes = new Set([...translatorLanguages, ...subtitleLanguages]);
    for (const c of [values['lang.first'], values['lang.second'], ...extra]) if (c) codes.add(c);
    return [...codes].sort((a, b) => name(a).localeCompare(name(b)));
  }
  return {
    services,
    translatorLanguages,
    modelLanguages,
    visibilities,
    shortcuts,
    keyCode,
    keyLabel,
    service,
    normalize,
    name,
    ready,
    get,
    set,
    subscribe,
    swapLanguages,
    languageOptions
  };
})();
