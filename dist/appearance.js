const IntertitleAppearance = (() => {
  const fonts = {
    default: '"Atkinson Hyperlegible Next", Arial, sans-serif',
    system: 'system-ui, sans-serif',
    serif: 'Georgia, serif',
    mono: '"Courier New", monospace'
  };
  const edges = {
    shadow: '0 var(--pixel, 1px) calc(2 * var(--pixel, 1px)) #000',
    // Relative to the text so the small preview matches the scaled overlay.
    outline: '-.06em -.06em #000, .06em -.06em #000, -.06em .06em #000, .06em .06em #000',
    none: 'none'
  };
  const settings = {
    firstSize: { default: 100, min: 60, max: 160, step: 5, unit: '%', label: 'First line size' },
    firstColor: { default: '#ffffff', label: 'First line color' },
    secondSize: { default: 66, min: 60, max: 160, step: 1, unit: '%', label: 'Second line size' },
    secondColor: { default: '#d6f5c7', label: 'Second line color' },
    font: { default: 'default', options: { default: 'Default', system: 'System', serif: 'Serif', mono: 'Monospace' }, label: 'Font family' },
    weight: { default: '600', options: { 400: 'Regular', 600: 'Semibold', 700: 'Bold' }, label: 'Font weight' },
    edge: { default: 'shadow', options: { shadow: 'Shadow', outline: 'Outline', none: 'None' }, label: 'Text edge' },
    background: { default: 86, min: 0, max: 100, unit: '%', label: 'Backdrop opacity' },
    gap: { default: 3, min: 0, max: 24, unit: 'px', label: 'Gap between lines' },
    offset: { default: 10, min: 0, max: 40, unit: '%', label: 'Distance from bottom' }
  };
  const prefix = 'appearance.';
  const entries = Object.entries(settings);
  const keys = entries.map(([name]) => prefix + name);

  function valueOrDefault(setting, value) {
    if (setting.unit) {
      const valid = Number.isFinite(value) && value >= setting.min && value <= setting.max &&
        (value - setting.min) % (setting.step ?? 1) === 0;
      return valid ? value : setting.default;
    }
    if (typeof value !== 'string') return setting.default;
    if (setting.options) return Object.hasOwn(setting.options, value) ? value : setting.default;
    return /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : setting.default;
  }

  function create(node, host) {
    const preview = node('div', null, { className: 'preview' });
    const sample = node('div', null, { className: 'caption-stack' });
    sample.append(
      node('div', 'また明日。', { className: 'cue', lang: 'ja' }),
      node('div', 'See you tomorrow.', { className: 'cue', lang: 'en' })
    );
    preview.append(sample);
    preview.setAttribute('role', 'group');
    preview.setAttribute('aria-label', 'Subtitle preview');

    const inputs = {};
    const values = {};
    const editStartValues = new Map();
    const pendingWrites = new Map();
    const style = host.style;
    let revision = 0, readVersion = 0, writeVersion = 0;
    function render() {
      revision++;
      style.setProperty('--caption-first-size', values.firstSize / 100);
      style.setProperty('--caption-first-color', values.firstColor);
      style.setProperty('--caption-second-size', values.secondSize / 100);
      style.setProperty('--caption-second-color', values.secondColor);
      style.setProperty('--caption-font', fonts[values.font]);
      style.setProperty('--caption-weight', values.weight);
      style.setProperty('--caption-edge', edges[values.edge]);
      style.setProperty('--caption-backdrop', values.background / 100);
      style.setProperty('--caption-gap', values.gap);
      style.setProperty('--caption-offset', values.offset / 100);
    }
    function update(name, raw) {
      const setting = settings[name];
      const input = inputs[name];
      const value = valueOrDefault(setting, raw);
      input.value = value;
      if (setting.unit) {
        input.nextElementSibling.textContent = value + setting.unit;
        input.setAttribute('aria-valuetext', value + setting.unit);
      }
      const changed = values[name] !== value;
      values[name] = value;
      return changed;
    }
    function control(name) {
      const { label, options, unit, min, max, step } = settings[name];
      const id = 'appearance-' + name;
      const field = node('div', null, { className: 'appearance-field' });
      field.append(node('label', label, { htmlFor: id }));
      const input = options
        ? node('select', null, { id })
        : unit
          ? node('input', null, { id, type: 'range', min, max, step: step ?? 1 })
          : node('input', null, { id, type: 'color' });
      if (options)
        input.append(...Object.entries(options).map(([value, text]) => new Option(text, value)));
      field.append(input);
      if (unit) {
        const readout = node('span', null, { className: 'value' });
        readout.setAttribute('aria-hidden', 'true');
        field.append(readout);
      }
      inputs[name] = input;
      update(name);
      const readInput = () => update(name, unit ? input.valueAsNumber : input.value);
      const discardEdit = () => {
        if (editStartValues.delete(name)) load();
      };
      input.addEventListener('input', () => {
        if (!editStartValues.has(name)) editStartValues.set(name, values[name]);
        if (readInput()) render();
        // Returning a slider or color picker to its starting value can end the edit without a change event.
        if (values[name] === editStartValues.get(name)) discardEdit();
      });
      input.addEventListener('change', () => {
        if (readInput()) render();
        save([name], () => chrome.storage.local.set({ [prefix + name]: values[name] }));
      });
      if (unit) input.addEventListener('pointercancel', discardEdit);
      return field;
    }
    function group(title, names) {
      const fieldset = node('fieldset');
      fieldset.append(node('legend', title), ...names.map(control));
      return fieldset;
    }
    const body = node('div', null, { className: 'appearance-body' });
    const notes = node('p', null, { className: 'status' });
    notes.setAttribute('role', 'status');
    const reportError = () => {
      notes.textContent = 'Chrome could not save or load your subtitle appearance.';
    };
    async function load() {
      const version = ++readVersion;
      try {
        const saved = await chrome.storage.local.get(keys);
        if (version !== readVersion) return;
        let changed = false;
        for (const [name] of entries) {
          if (editStartValues.has(name) || pendingWrites.has(name)) continue;
          if (update(name, saved[prefix + name])) changed = true;
        }
        if (changed) render();
      } catch {
        if (version === readVersion) reportError();
      }
    }
    async function save(names, write, message = '') {
      const version = ++writeVersion;
      for (const name of names) {
        editStartValues.delete(name);
        pendingWrites.set(name, version);
      }
      notes.textContent = '';
      try {
        await write();
        if (message && version === writeVersion) notes.textContent = message;
      } catch {
        if (names.some((name) => pendingWrites.get(name) === version)) reportError();
      } finally {
        for (const name of names)
          if (pendingWrites.get(name) === version) pendingWrites.delete(name);
        load();
      }
    }
    body.append(
      preview,
      group('First line', ['firstSize', 'firstColor']),
      group('Second line', ['secondSize', 'secondColor']),
      group('Typography', ['font', 'weight', 'edge']),
      group('Placement and contrast', ['background', 'gap', 'offset']),
      notes
    );
    render();

    const reset = node('button', 'Reset defaults');
    reset.onclick = () => {
      for (const [name] of entries) update(name);
      render();
      save(entries.map(([name]) => name), () => chrome.storage.local.remove(keys), 'Appearance reset to defaults.');
    };
    try {
      // Change payloads may describe older writes. Read the current values and preserve local edits.
      chrome.storage.local.onChanged.addListener((changes) => {
        if (keys.some((key) => Object.hasOwn(changes, key))) load();
      });
      load();
    } catch {
      reportError();
    }
    return { body, reset, get revision() { return revision; } };
  }

  return { create };
})();
