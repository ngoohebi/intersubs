(async () => {
  const P = IntertitlePrefs;
  const status = document.querySelector('[role=status]');
  const list = document.querySelector('.services');
  const first = document.getElementById('first'),
    second = document.getElementById('second'),
    swap = document.getElementById('swap'),
    openButton = document.getElementById('open');
  const fail = () => (status.textContent = 'Chrome could not save this setting.');

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
  let current = '';
  try {
    current = P.service(new URL(tab?.url || '').hostname);
  } catch {}

  const switches = {};
  for (const [id, label] of Object.entries(P.services)) {
    const item = document.createElement('li'),
      row = document.createElement('label'),
      text = document.createElement('span'),
      input = document.createElement('input');
    row.className = 'switch';
    text.textContent = label;
    if (id === current) {
      const here = document.createElement('span');
      here.className = 'here';
      here.textContent = 'This tab';
      text.append(here);
    }
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    input.onchange = () => P.set({ ['enabled.' + id]: input.checked }).catch(fail);
    row.append(text, input);
    item.append(row);
    // The current service is listed first.
    if (id === current) list.prepend(item);
    else list.append(item);
    switches[id] = input;
  }
  function sync() {
    for (const [id, input] of Object.entries(switches)) input.checked = P.get('enabled.' + id);
    const codes = P.languageOptions();
    for (const select of [first, second]) {
      const options = codes.map((c) => new Option(P.name(c), c));
      if (select === first) options.unshift(new Option('Choose a language', ''));
      select.replaceChildren(...options);
    }
    first.value = P.get('lang.first');
    second.value = P.get('lang.second');
    swap.disabled = !P.get('lang.first');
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
  status.textContent = '';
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
