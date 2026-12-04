(async () => {
  const P = IntertitlePrefs;
  const status = document.querySelector('[role=status]');
  const state = document.getElementById('state'),
    here = document.getElementById('here'),
    hereSwitch = here.querySelector('input'),
    hint = document.getElementById('hint'),
    list = document.querySelector('.services');
  const first = document.getElementById('first'),
    second = document.getElementById('second'),
    swap = document.getElementById('swap'),
    openButton = document.getElementById('open');
  const fail = () => (status.textContent = 'Chrome could not save this setting.');
  document.getElementById('words').onclick = () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('words.html') });
    window.close();
  };

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
  let current = '';
  try {
    current = P.service(new URL(tab?.url || '').hostname);
  } catch {}

  // The site in this tab gets the large switch. The others are listed below it.
  const switches = {};
  if (current) {
    here.hidden = false;
    here.querySelector('span').textContent = 'LingoByLine on ' + P.services[current];
    hereSwitch.onchange = () => P.set({ ['enabled.' + current]: hereSwitch.checked }).catch(fail);
    switches[current] = hereSwitch;
  }
  document.getElementById('services-title').textContent = current ? 'Other sites' : 'Turn on for';
  for (const [id, label] of Object.entries(P.services)) {
    if (id === current) continue;
    const item = document.createElement('li'),
      row = document.createElement('label'),
      text = document.createElement('span'),
      input = document.createElement('input');
    row.className = 'switch';
    text.textContent = label;
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    input.onchange = () => P.set({ ['enabled.' + id]: input.checked }).catch(fail);
    row.append(text, input);
    item.append(row);
    list.append(item);
    switches[id] = input;
  }
  function sync() {
    for (const [id, input] of Object.entries(switches)) input.checked = P.get('enabled.' + id);
    const on = current && P.get('enabled.' + current);
    state.textContent = current ? (on ? 'On · ' : 'Off · ') + P.services[current] : 'Open a supported site';
    state.classList.toggle('on', Boolean(on));
    const codes = P.languageOptions();
    for (const select of [first, second]) {
      const options = codes.map((c) => new Option(P.name(c), c));
      options.unshift(new Option(select === first ? 'Choose a language' : 'None', ''));
      select.replaceChildren(...options);
    }
    first.value = P.get('lang.first');
    second.value = P.get('lang.second');
    swap.disabled = !P.get('lang.first') || !P.get('lang.second');
    hint.hidden = Boolean(P.get('lang.first'));
  }
  first.onchange = () => P.set({ 'lang.first': first.value }).catch(fail);
  second.onchange = () => P.set({ 'lang.second': second.value }).catch(fail);
  swap.onclick = () => P.swapLanguages().catch(fail);
  P.subscribe(sync);
  await P.ready;
  sync();

  // The player may live in a subframe. Use the frame with the largest visible video.
  let frame;
  try {
    const frames = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: () => globalThis.intertitlesPlayer?.score() ?? -1
    });
    frame = frames
      .filter((entry) => entry.result >= 0)
      .sort((a, b) => b.result - a.result || a.frameId - b.frameId)[0];
  } catch {
    /* Internal browser pages and tabs awaiting a reload cannot run scripts. */
  }
  if (!frame) {
    status.textContent =
      'Play a title on Netflix, Prime Video, HBO Max, Disney+, or YouTube. If the tab was open during installation, reload it first.';
    return;
  }
  openButton.disabled = false;
  openButton.onclick = async () => {
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'open-picker', tab: 'general' }, { frameId: frame.frameId });
      window.close();
    } catch {
      status.textContent = 'Reload the streaming tab, then try again.';
    }
  };
})();
