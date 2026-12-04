// Writes word cards with Chrome's on-device model (Prompt API). Nothing leaves the computer.
// The model reads and writes five languages. Cards in any other language are written in English
// and then translated by Chrome's on-device Translator.
const IntertitleLexicon = (() => {
  const model = IntertitlePrefs.modelLanguages;
  const writes = (explain) => (model.includes(explain) ? explain : 'en');
  const english = new Intl.DisplayNames(['en'], { type: 'language' });
  const called = (code) => english.of(code) || code;
  const options = (learn, write) => ({
    // The system prompt is English. The subtitle line is in the learning language.
    expectedInputs: [{ type: 'text', languages: [...new Set(['en', learn, write])] }],
    expectedOutputs: [{ type: 'text', languages: [...new Set([write, learn])] }]
  });

  // ready | download | unavailable | missing | untranslatable | unsupported
  async function status(learn, explain) {
    if (!model.includes(learn)) return 'unsupported';
    const api = globalThis.LanguageModel;
    if (!api) return 'missing';
    const write = writes(explain);
    let state;
    try {
      state = await api.availability(options(learn, write));
    } catch {
      return 'unavailable';
    }
    if (state === 'unavailable') return 'unavailable';
    let pack = 'available';
    if (write !== explain) {
      try {
        pack = await globalThis.Translator.availability({ sourceLanguage: 'en', targetLanguage: explain });
      } catch {
        pack = 'unavailable';
      }
      if (pack === 'unavailable') return 'untranslatable';
    }
    return state === 'available' && pack === 'available' ? 'ready' : 'download';
  }

  function system(learn, write) {
    const L = called(learn),
      W = called(write);
    return (
      'You are a concise, accurate learner’s dictionary for someone learning ' + L + ' from video subtitles. ' +
      'You receive one ' + L + ' subtitle line in which one piece is marked ⟦like this⟧. ' +
      'Explain the word or fixed expression that the marked piece belongs to, as it is used in that line. ' +
      'Write every explanation in ' + W + '. Write headwords and example sentences in ' + L + '. ' +
      'Keep each answer short. Reply with JSON only.'
    );
  }
  const text = { type: 'string' };
  const coreSchema = {
    type: 'object',
    properties: { headword: text, inLine: text, reading: text, partOfSpeech: text, form: text, meaning: text },
    required: ['headword', 'inLine', 'reading', 'partOfSpeech', 'form', 'meaning'],
    additionalProperties: false
  };
  const detailSchema = (translated) => ({
    type: 'object',
    properties: {
      senses: { type: 'array', items: text, maxItems: 3 },
      usage: text,
      examples: {
        type: 'array',
        minItems: 2,
        maxItems: 3,
        items: {
          type: 'object',
          properties: translated ? { text, translation: text } : { text },
          required: translated ? ['text', 'translation'] : ['text'],
          additionalProperties: false
        }
      }
    },
    required: ['senses', 'usage', 'examples'],
    additionalProperties: false
  });
  function ask({ learn, before, segment, after, hint }, write) {
    const L = called(learn),
      W = called(write);
    return (
      'Subtitle line: ' + flat(before + '⟦' + segment + '⟧' + after) + '\n' +
      (hint ? 'A translation of the line: ' + flat(hint) + '\n' : '') +
      'Give:\n' +
      '- headword: the dictionary form, in ' + L + ', of the whole word or fixed expression that contains the marked piece\n' +
      '- inLine: the exact words of the subtitle line that the headword covers, copied from the line without the marks\n' +
      '- reading: ' + (learn === 'ja' ? 'the headword in hiragana' : 'the pronunciation of the headword in IPA') + '\n' +
      '- partOfSpeech: in ' + W + ', such as noun or verb\n' +
      '- form: in ' + W + ', how the form in the line differs from the headword (tense, plural, conjugation). Empty when it is the same.\n' +
      '- meaning: in ' + W + ', what it means in this line, in one short sentence'
    );
  }
  function more(learn, write) {
    const L = called(learn),
      W = called(write);
    return (
      'For the same headword, give:\n' +
      '- senses: up to 3 other common meanings, in ' + W + ', a few words each. An empty list when there are none.\n' +
      '- usage: in ' + W + ', one short remark on register, usage, or the expression it belongs to in the line. Empty when there is nothing useful to say.\n' +
      '- examples: 2 short, natural ' + L + ' sentences that use the headword' +
      (learn === write ? '' : ', each with its ' + W + ' translation')
    );
  }
  const flat = (value) => value.replace(/\s+/g, ' ').trim();
  const clip = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
  function parse(raw) {
    try {
      const value = JSON.parse(raw);
      return value && typeof value === 'object' ? value : {};
    } catch {
      return {};
    }
  }

  // One model session per language pair, and one translator per card language. Both stay loaded.
  const sessions = new Map(),
    translators = new Map();
  function keep(map, key, make, discard) {
    if (!map.has(key)) {
      for (const [other, old] of map) {
        map.delete(other);
        old.then(discard, () => {});
      }
      const made = make();
      map.set(key, made);
      made.catch(() => map.get(key) === made && map.delete(key));
    }
    return map.get(key);
  }
  // Both create() calls start here, before any await: a download needs the caller's click.
  function prepare(learn, explain, onProgress) {
    const write = writes(explain);
    const monitor = (what) => (m) =>
      m.addEventListener('downloadprogress', (e) => onProgress?.(what, e.loaded));
    const jobs = [
      keep(
        sessions,
        learn + '|' + write,
        () =>
          globalThis.LanguageModel.create({
            ...options(learn, write),
            initialPrompts: [{ role: 'system', content: system(learn, write) }],
            monitor: monitor('model')
          }),
        (session) => session.destroy()
      )
    ];
    if (write !== explain)
      jobs.push(
        keep(
          translators,
          explain,
          () =>
            globalThis.Translator.create({
              sourceLanguage: 'en',
              targetLanguage: explain,
              monitor: monitor('pack')
            }),
          (translator) => translator.destroy()
        )
      );
    return Promise.all(jobs);
  }
  function release() {
    for (const map of [sessions, translators, splitters]) {
      for (const made of map.values()) made.then((it) => it.destroy(), () => {});
      map.clear();
    }
  }
  addEventListener('pagehide', release);

  // Languages written without spaces, whose words the browser cuts into small pieces. The model
  // regroups a line into words, guided by these examples.
  const splitExamples = {
    ja: [
      ['彼はケーキを全部食べてしまった。', ['彼', 'は', 'ケーキ', 'を', '全部', '食べてしまった', '。']],
      ['行かなければならないんです。', ['行かなければならない', 'んです', '。']],
      ['昨日、友達と映画を見に行きました。', ['昨日', '、', '友達', 'と', '映画', 'を', '見', 'に', '行きました', '。']]
    ]
  };
  const splits = (lang) => Object.hasOwn(splitExamples, lang);
  const splitOptions = (lang) => ({
    expectedInputs: [{ type: 'text', languages: [...new Set(['en', lang])] }],
    expectedOutputs: [{ type: 'text', languages: [lang] }]
  });
  const splitSchema = {
    type: 'object',
    properties: { words: { type: 'array', items: text } },
    required: ['words'],
    additionalProperties: false
  };
  const splitters = new Map();
  const letters = /[\p{L}\p{N}\p{M}]/u;
  // Resolves with the [start, end) range of each word in the line, with null when the answer is
  // not the line it was given, and with undefined when the model is not ready to be asked.
  // Punctuation and spaces are not compared.
  async function split(lang, line, signal) {
    const api = globalThis.LanguageModel;
    if (!splits(lang) || !api) return;
    try {
      if ((await api.availability(splitOptions(lang))) !== 'available') return;
    } catch {
      return;
    }
    signal.throwIfAborted();
    const root = await keep(
      splitters,
      lang,
      () =>
        api.create({
          ...splitOptions(lang),
          initialPrompts: [
            {
              role: 'system',
              content:
                'You split one ' + called(lang) + ' subtitle line into words for a language learner. ' +
                'Copy the line exactly, changing nothing, as the list of its words in order. ' +
                'Keep a verb or an adjective in one piece with its endings and auxiliary verbs. ' +
                'Keep particles as words of their own. Reply with JSON only.'
            },
            ...splitExamples[lang].flatMap(([sentence, words]) => [
              { role: 'user', content: sentence },
              { role: 'assistant', content: JSON.stringify({ words }) }
            ])
          ]
        }),
      (session) => session.destroy()
    );
    signal.throwIfAborted();
    const session = await root.clone({ signal });
    let words;
    try {
      words = parse(await session.prompt(flat(line), { signal, responseConstraint: splitSchema })).words;
    } finally {
      try {
        session.destroy();
      } catch {}
    }
    if (!Array.isArray(words) || words.some((word) => typeof word !== 'string')) return null;
    // Where each letter of the line sits, so that a word of the answer maps back to its place.
    const at = [];
    let own = '';
    for (let i = 0; i < line.length; i++)
      if (letters.test(line[i])) {
        at.push(i);
        own += line[i];
      }
    const only = (word) => {
      let kept = '';
      for (let i = 0; i < word.length; i++) if (letters.test(word[i])) kept += word[i];
      return kept;
    };
    if (words.map(only).join('') !== own) return null;
    const ranges = [];
    let from = 0;
    for (const word of words) {
      const size = only(word).length;
      // A word this long is a clause the model failed to split.
      if (size > 14) return null;
      if (size) ranges.push([at[from], at[from + size - 1] + 1]);
      from += size;
    }
    return ranges;
  }

  const cache = new Map();
  const cacheKey = (r) => [r.learn, r.explain, r.before, r.segment, r.after].join('\n');
  function remember(request, card) {
    if (cache.size >= 200) cache.delete(cache.keys().next().value);
    cache.set(cacheKey(request), card);
  }
  // request: { learn, explain, before, segment, after, hint }.
  // onPart receives the card once its meaning is known and again when it is complete.
  async function lookup(request, signal, onPart) {
    const { learn, explain, segment } = request;
    const key = cacheKey(request);
    if (cache.has(key)) {
      const card = cache.get(key);
      onPart(card, true);
      return card;
    }
    const write = writes(explain);
    const [root, translator] = await prepare(learn, explain);
    signal.throwIfAborted();
    const say = async (value) =>
      translator && value ? (await translator.translate(value, { signal })).trim() : value;
    let session;
    try {
      session = await root.clone({ signal });
      const core = parse(await session.prompt(ask(request, write), { signal, responseConstraint: coreSchema }));
      const card = {
        lang: learn,
        explain,
        surface: segment,
        headword: clip(core.headword, 80) || segment,
        // The stretch of the line the headword covers. The player widens the hovered word to it.
        span: clip(core.inLine, 80),
        reading: clip(core.reading, 80),
        partOfSpeech: await say(clip(core.partOfSpeech, 60)),
        form: await say(clip(core.form, 200)),
        meaning: await say(clip(core.meaning, 400)),
        senses: [],
        usage: '',
        examples: []
      };
      if (!card.meaning) throw Error('The model returned no meaning.');
      onPart(card, false);
      const translated = learn !== write;
      const details = parse(
        await session.prompt(more(learn, write), { signal, responseConstraint: detailSchema(translated) })
      );
      const full = { ...card };
      for (const sense of Array.isArray(details.senses) ? details.senses.slice(0, 3) : []) {
        const value = await say(clip(sense, 200));
        if (value) full.senses.push(value);
      }
      full.usage = await say(clip(details.usage, 400));
      for (const example of Array.isArray(details.examples) ? details.examples.slice(0, 3) : []) {
        const sentence = clip(example?.text, 300);
        if (sentence)
          full.examples.push({ text: sentence, translation: translated ? await say(clip(example.translation, 300)) : '' });
      }
      remember(request, full);
      onPart(full, true);
      return full;
    } catch (error) {
      // A session that failed for any other reason than a cancelled lookup is not reused.
      if (!signal.aborted && sessions.get(learn + '|' + write)) {
        sessions.delete(learn + '|' + write);
        try {
          root.destroy();
        } catch {}
      }
      throw error;
    } finally {
      try {
        session?.destroy();
      } catch {}
    }
  }
  return { status, prepare, lookup, remember, writes, splits, split };
})();
