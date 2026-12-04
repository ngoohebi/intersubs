// Saved words, shared by the player and the My words page. Each word has its own storage key,
// so two tabs saving at once never overwrite each other.
const IntertitleWordStore = (() => {
  const prefix = 'word:';
  const fold = (text) => String(text ?? '').normalize('NFKC').toLowerCase().trim();
  const id = (lang, headword) => prefix + lang + ':' + fold(headword);
  const isEntry = (v) =>
    v && typeof v === 'object' && typeof v.lang === 'string' && typeof v.headword === 'string' && v.headword;

  const entries = new Map();
  const listeners = new Set();
  // Bumps on every change. The player rebuilds its underlines when this moves.
  let revision = 0;
  function changed() {
    revision++;
    for (const fn of listeners) {
      try {
        fn();
      } catch (error) {
        console.error(error);
      }
    }
  }
  const ready = chrome.storage.local
    .get(null)
    .then((all) => {
      for (const [key, value] of Object.entries(all))
        if (key.startsWith(prefix) && isEntry(value)) entries.set(key, value);
      if (entries.size) changed();
    })
    .catch(() => {});
  try {
    chrome.storage.local.onChanged.addListener((changes) => {
      let any = false;
      for (const [key, { newValue }] of Object.entries(changes)) {
        if (!key.startsWith(prefix)) continue;
        any = true;
        if (isEntry(newValue)) entries.set(key, newValue);
        else entries.delete(key);
      }
      if (any) changed();
    });
  } catch {}

  function all() {
    return [...entries].map(([key, value]) => ({ ...value, id: key })).sort((a, b) => b.savedAt - a.savedAt);
  }
  function has(lang, headword) {
    return entries.has(id(lang, headword));
  }
  // The spellings that mark a saved word of this language in a subtitle line: its headword and the
  // form it was saved in, and for Japanese the stem that its inflected forms share.
  let marked = {};
  function marks(lang) {
    if (marked.lang === lang && marked.revision === revision) return marked;
    const whole = new Set(),
      stems = new Set();
    for (const entry of entries.values()) {
      if (entry.lang !== lang) continue;
      const headword = fold(entry.headword),
        surface = fold(entry.surface);
      whole.add(headword);
      // A one-letter piece, such as a Japanese particle, would mark half of every line.
      if (surface.length > 1) whole.add(surface);
      // 食べる is found in 食べます and 食べた by 食べ. A stem of plain kana needs length to mean anything.
      const stem = headword.slice(0, -1);
      if (lang === 'ja' && /\p{Script=Hiragana}$/u.test(headword) && (/\p{Script=Han}/u.test(stem) || stem.length > 2))
        stems.add(stem);
    }
    return (marked = { lang, revision, whole, stems });
  }
  async function save(entry) {
    const key = id(entry.lang, entry.headword);
    const old = entries.get(key);
    // Saving a word again keeps its note and its first date.
    const value = { ...entry, note: old?.note ?? '', savedAt: old?.savedAt ?? Date.now() };
    await chrome.storage.local.set({ [key]: value });
    return key;
  }
  async function update(key, patch) {
    const old = entries.get(key);
    if (old) await chrome.storage.local.set({ [key]: { ...old, ...patch } });
  }
  const remove = (keys) => chrome.storage.local.remove(keys);
  const clear = () => chrome.storage.local.remove([...entries.keys()]);
  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }
  return {
    ready,
    fold,
    id,
    all,
    has,
    marks,
    save,
    update,
    remove,
    clear,
    subscribe,
    get revision() {
      return revision;
    }
  };
})();
