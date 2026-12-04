// A custom language pair follows its tab, so the next video there starts with it.
// Session storage forgets it when the browser closes.
const tabLanguages = (id) => 'tab-languages.' + id;
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== 'tab-languages' || !sender.tab || sender.id !== chrome.runtime.id) return;
  const key = tabLanguages(sender.tab.id);
  const store = chrome.storage.session;
  (Object.hasOwn(message, 'value')
    ? message.value ? store.set({ [key]: message.value }) : store.remove(key)
    : store.get(key).then((saved) => saved[key])
  ).then(
    (value) => reply({ value }),
    () => reply({})
  );
  return true;
});
chrome.tabs.onRemoved.addListener((id) => chrome.storage.session.remove(tabLanguages(id)).catch(() => {}));

// The saved-word list is an extension page, which a streaming page cannot open by itself.
chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type !== 'open-words' || sender.id !== chrome.runtime.id) return;
  chrome.tabs
    .create({
      url: chrome.runtime.getURL('words.html'),
      ...(sender.tab ? { index: sender.tab.index + 1, openerTabId: sender.tab.id } : {})
    })
    .catch(() => {});
});

// Some signed subtitle CDNs permit the player to load text but omit CORS headers.
const cdns = chrome.runtime.getManifest().host_permissions.map((pattern) => pattern.slice(10, -2));
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== 'read-subtitles' || !sender.tab || sender.id !== chrome.runtime.id) return;
  (async () => {
    const url = new URL(message.url);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      !cdns.some((domain) => url.hostname === domain || url.hostname.endsWith('.' + domain))
    ) {
      throw Error('This subtitle server requires access through the player.');
    }
    const response = await fetch(url, {
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw Error('Subtitle server returned ' + response.status + '.');
    if (Number(response.headers.get('Content-Length')) > 16 * 1024 * 1024)
      throw Error('Subtitle document is too large.');
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > 16 * 1024 * 1024) throw Error('Subtitle document is too large.');
    if (bytes.toBase64) return bytes.toBase64();
    const chunks = [];
    for (let i = 0; i < bytes.length; i += 0x6000)
      chunks.push(String.fromCharCode(...bytes.subarray(i, i + 0x6000)));
    return btoa(chunks.join(''));
  })().then(
    (data) => reply({ data }),
    (error) => reply({ error: error.message })
  );
  return true;
});
