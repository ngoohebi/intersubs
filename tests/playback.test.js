import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const extension = fileURLToPath(new URL('../extension', import.meta.url));
const clock = (await readFile(new URL('clock.webm', import.meta.url))).toString('base64');
const tracks = { en: 'English', fr: 'Français', es: 'Español' };
const serviceURL = {
  netflix: 'https://www.netflix.com/watch/101',
  prime: 'https://www.primevideo.com/detail/title',
  disney: 'https://www.disneyplus.com/play/title',
  hbo: 'https://play.hbomax.com/video/watch/title',
  youtube: 'https://www.youtube.com/watch?v=101'
};
const video =
  '<video muted preload="auto" style="width:720px;height:405px" src="data:video/webm;base64,' +
  clock +
  '"></video>';
let context, browser, id;

before(async () => {
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: [
      '--disable-extensions-except=' + extension,
      '--load-extension=' + extension,
      '--enable-unsafe-extension-debugging'
    ]
  });
  browser = await context.browser().newBrowserCDPSession();
  id = (await browser.send('Extensions.getExtensions')).extensions.find((e) => e.path === extension).id;
});
after(async () => await context?.close());

function vtt(lang, start = 0, localMap = '') {
  const cue = (s) => '00:00:' + String(s).padStart(2, '0') + '.000';
  return (
    'WEBVTT\n' +
    localMap +
    '\n' +
    [0, 10]
      .map((s, i) => cue(start + s) + ' --> ' + cue(start + s + 8) + '\n' + lang + ' line ' + (i + 1))
      .join('\n\n') +
    '\n'
  );
}
function fixture(service) {
  const files = {};
  let script;
  for (const lang of Object.keys(tracks)) files['/' + lang + '.vtt'] = vtt(lang);
  if (service === 'netflix') {
    const timedtexttracks = Object.entries(tracks).map(([language, languageDescription]) => ({
      language,
      languageDescription,
      trackId: language,
      ttDownloadables: {
        imsc: { downloadUrls: { a: new URL('/' + language + '.ttml', serviceURL.netflix).href } }
      }
    }));
    script =
      'JSON.parse(' + JSON.stringify(JSON.stringify({ result: { movieId: 101, timedtexttracks } })) + ');';
    for (const lang of Object.keys(tracks))
      files['/' + lang + '.ttml'] =
        '<tt xmlns:ttp="http://www.w3.org/ns/ttml#parameter" ttp:tickRate="10000000"><body><div><p begin="0t" dur="80000000t">' +
        lang +
        ' line 1</p><p begin="100000000t" end="180000000t">' +
        lang +
        ' line 2</p></div></body></tt>';
  } else if (service === 'prime') {
    files['/GetVodPlaybackResources'] = JSON.stringify({
      timedTextUrls: {
        result: {
          subtitleUrls: Object.entries(tracks).map(([lang, label]) => ({
            languageCode: lang,
            displayName: label,
            url: new URL('/' + lang + '.vtt', serviceURL.prime).href
          }))
        }
      }
    });
    script = 'fetch("/GetVodPlaybackResources?titleId=film").then(r=>r.json());';
  } else if (service === 'disney') {
    files['/playback'] = JSON.stringify({
      stream: { sources: [{ complete: { url: new URL('/master.m3u8', serviceURL.disney).href } }] }
    });
    files['/master.m3u8'] =
      '#EXTM3U\n' +
      Object.entries(tracks)
        .map(
          ([lang, name]) =>
            '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",LANGUAGE="' +
            lang +
            '",NAME="' +
            name +
            '",URI="' +
            lang +
            '.m3u8"'
        )
        .join('\n');
    for (const lang of Object.keys(tracks)) {
      files['/' + lang + '.m3u8'] =
        '#EXTM3U\n#EXTINF:10,\n' + lang + '-1.vtt\n#EXTINF:10,\n' + lang + '-2.vtt\n#EXT-X-ENDLIST';
      for (const i of [1, 2])
        files['/' + lang + '-' + i + '.vtt'] =
          'WEBVTT\nX-TIMESTAMP-MAP=LOCAL:00:00:00.000,MPEGTS:' +
          ((i - 1) * 900000 + 90000) +
          '\n\n00:00:00.000 --> 00:00:08.000\n' +
          lang +
          ' line ' +
          i;
    }
    script = 'fetch("/playback").then(r=>r.json());';
  } else if (service === 'youtube') {
    const captionTracks = Object.entries(tracks).map(([languageCode, label], index) => ({
      languageCode,
      vssId: '.' + languageCode,
      name: index === 0 ? { runs: [{ text: label }] } : { simpleText: label },
      baseUrl: 'https://www.youtube.com/api/timedtext?v=101&lang=' + languageCode
    }));
    for (const lang of Object.keys(tracks)) {
      files['/api/timedtext?v=101&lang=' + lang + '&fmt=json3'] = JSON.stringify({
        wireMagic: 'pb3',
        events: [
          { tStartMs: 0, dDurationMs: 8000, segs: [{ utf8: lang + ' line 1' }] },
          { tStartMs: 10000, dDurationMs: 8000, segs: [{ utf8: lang + ' line 2' }] }
        ]
      });
    }
    script =
      "const p=document.createElement('div');p.id='movie_player';const v=document.querySelector('video');v.before(p);p.append(v);" +
      'window.ytInitialPlayerResponse=' +
      JSON.stringify({
        videoDetails: { videoId: '101' },
        captions: { playerCaptionsTracklistRenderer: { captionTracks } }
      }) +
      ';';
  } else {
    files['/movie.mpd'] =
      '<MPD mediaPresentationDuration="PT20S"><Period>' +
      Object.entries(tracks)
        .map(
          ([lang, label]) =>
            '<AdaptationSet lang="' +
            lang +
            '" mimeType="text/vtt"><Label>' +
            label +
            '</Label><SegmentTemplate media="$RepresentationID$-$Number$.vtt"><SegmentTimeline><S d="10" r="1"/></SegmentTimeline></SegmentTemplate><Representation id="' +
            lang +
            '"/></AdaptationSet>'
        )
        .join('') +
      '</Period></MPD>';
    for (const lang of Object.keys(tracks))
      for (const i of [1, 2])
        files['/' + lang + '-' + i + '.vtt'] =
          'WEBVTT\n\n00:00:00.000 --> 00:00:08.000\n' + lang + ' line ' + i;
    script =
      'const xhr=new XMLHttpRequest();xhr.open("GET","/movie.mpd");xhr.responseType="arraybuffer";xhr.send();';
  }
  return { files, script };
}
async function open(page, tab = 'Tracks') {
  await page.bringToFront();
  await page.getByRole('button', { name: 'LingoByLine menu' }).click();
  await page.getByRole('button', { name: 'Open settings' }).click();
  await page.getByRole('dialog', { name: 'LingoByLine settings' }).waitFor();
  if (tab) await page.getByRole('tab', { name: tab }).click();
}
async function openFromExtension(page, tab = 'tracks') {
  const worker = context.serviceWorkers()[0];
  await page.bringToFront();
  // Without the tabs permission URLs are hidden. Only the page under test has a player to answer.
  await worker.evaluate(async (tab) => {
    for (const target of await chrome.tabs.query({}))
      await chrome.tabs.sendMessage(target.id, { type: 'open-picker', tab }, { frameId: 0 }).catch(() => {});
  }, tab);
  await page.getByRole('dialog', { name: 'LingoByLine settings' }).waitFor();
}
const prefKeys = [
  ...['netflix', 'prime', 'hbo', 'disney', 'youtube'].map((s) => 'enabled.' + s),
  'lang.first',
  'lang.second',
  'visibility.first',
  'visibility.second',
  'autoPause',
  'transcript.open',
  ...['previous', 'next', 'repeat', 'toggle', 'first', 'second', 'autoPause', 'transcript'].map((a) => 'shortcut.' + a)
];
async function setPrefs(prefs = {}, reset = true) {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await worker.evaluate(
    async ({ keys, prefs, reset }) => {
      if (reset) await chrome.storage.local.remove(keys);
      await chrome.storage.local.set(prefs);
    },
    { keys: prefKeys, prefs, reset }
  );
}
async function load(service, custom, { prefs, settings = true, url = serviceURL[service] } = {}) {
  await setPrefs(prefs);
  const page = await context.newPage(),
    { files, script } = custom ?? fixture(service);
  page.setDefaultTimeout(6000);
  await page.route('**/*', (r) => {
    const reqUrl = new URL(r.request().url());
    const path = reqUrl.pathname;
    const pathWithQuery = reqUrl.pathname + reqUrl.search;
    if (r.request().url() === url)
      return r.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset=utf-8>' + video + '<script>' + script + '</script>'
      });
    if (pathWithQuery in files) return r.fulfill({ contentType: 'text/plain', body: files[pathWithQuery] });
    if (path in files) return r.fulfill({ contentType: 'text/plain', body: files[path] });
    return r.abort();
  });
  await page.goto(url);
  await page.waitForFunction(() => document.querySelector('video[src]').readyState >= 2);
  if (settings) await open(page);
  return page;
}
async function lines(page, values) {
  await page.waitForFunction(
    (values) => {
      const root = document.querySelector('#intertitles-controls')?.shadowRoot;
      return root && [...root.querySelectorAll('.line')].every((e, i) => e.textContent === values[i]);
    },
    values,
    { timeout: 6000 }
  );
}
async function seek(page, t) {
  await page.locator('video').evaluate((v, time) => {
    v.currentTime = time;
  }, t);
}

for (const service of Object.keys(serviceURL))
  test(service + ' discovers provider languages and plays the selected tracks across seeks', async () => {
    const page = await load(service);
    try {
      const first = page.getByLabel('First line', { exact: true }),
        second = page.getByLabel('Second line', { exact: true });
      assert.deepEqual(await first.locator('option').allTextContents(), Object.values(tracks));
      await first.selectOption({ label: 'Español' });
      await second.selectOption({ label: 'Français' });
      await page.getByRole('button', { name: 'Show subtitles' }).click();
      await lines(page, ['es line 1', 'fr line 1']);
      await seek(page, 12);
      await lines(page, ['es line 2', 'fr line 2']);
      await seek(page, 9);
      await lines(page, ['', '']);
      await seek(page, 2);
      await lines(page, ['es line 1', 'fr line 1']);
      await open(page);
      await page.getByRole('button', { name: 'Turn off' }).click();
      await lines(page, ['', '']);
    } finally {
      await page.close();
    }
  });

test('subtitle lines keep their positions when the other language appears or disappears', async () => {
  const prime = fixture('prime');
  prime.files['/en.vtt'] =
    'WEBVTT\n\n00:00:00.000 --> 00:00:04.000\nEnglish\n\n00:00:06.000 --> 00:00:10.000\nEnglish\n';
  prime.files['/fr.vtt'] =
    'WEBVTT\n\n00:00:02.000 --> 00:00:08.000\nFrançais\n\n00:00:08.000 --> 00:00:10.000\nPremière ligne\nDeuxième ligne\nTroisième ligne\nQuatrième ligne\n';
  const page = await load('prime', prime);
  try {
    await page.locator('video').evaluate((element) => {
      element.style.width = '320px';
      element.style.height = '180px';
    });
    await page.getByRole('tab', { name: 'Appearance' }).click();
    await page.getByLabel('Second line size').press('End');
    await page.getByLabel('Distance from bottom').press('Home');
    await page.getByRole('tab', { name: 'Tracks' }).click();
    const first = page.locator('.subs .line').first();
    const second = page.locator('.subs .line').last();
    await page.getByRole('button', { name: 'Show subtitles' }).click();
    await seek(page, 1);
    await lines(page, ['English', '']);
    const firstPosition = await first.boundingBox();

    await seek(page, 3);
    await lines(page, ['English', 'Français']);
    assert.equal((await first.boundingBox()).y, firstPosition.y);
    const secondPosition = await second.boundingBox();

    await seek(page, 5);
    await lines(page, ['', 'Français']);
    assert.equal((await second.boundingBox()).y, secondPosition.y);

    await seek(page, 7);
    await lines(page, ['English', 'Français']);
    assert.equal((await first.boundingBox()).y, firstPosition.y);
    assert.equal((await second.boundingBox()).y, secondPosition.y);

    await open(page);
    await page.getByRole('tab', { name: 'Appearance' }).click();
    const preview = page.getByRole('group', { name: 'Subtitle preview' });
    const previewCue = preview.locator('.cue').first();
    const previewY = (await previewCue.boundingBox()).y;
    const position = page.getByRole('slider', { name: 'Distance from bottom' });
    await position.fill('15');
    const videoMovement = firstPosition.y - (await first.boundingBox()).y;
    const previewMovement = previewY - (await previewCue.boundingBox()).y;
    assert.ok(videoMovement > 0);
    const previewHeight = await preview.evaluate((element) => element.clientHeight);
    assert.ok(Math.abs(videoMovement / 180 - previewMovement / previewHeight) < .01);
    await position.press('Home');
    await page.getByRole('button', { name: 'Done' }).click();

    await seek(page, 9);
    await lines(page, ['English', 'Première ligne\nDeuxième ligne\nTroisième ligne\nQuatrième ligne']);
    const multiline = await second.boundingBox();
    const video = await page.locator('video').boundingBox();
    assert.equal((await first.boundingBox()).y, firstPosition.y);
    assert.equal(multiline.y, secondPosition.y);
    assert.ok(firstPosition.y + firstPosition.height <= multiline.y);
    assert.ok(multiline.y + multiline.height <= video.y + video.height);
    await open(page);
    await page.getByRole('tab', { name: 'Appearance' }).click();
    await page.getByRole('button', { name: 'Reset defaults' }).click();
    await page.getByRole('button', { name: 'Done' }).click();
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.locator('video').evaluate((element) => {
      document.body.style.margin = '0';
      element.style.width = '100vw';
      element.style.height = '100vh';
    });
    await seek(page, 3);
    await lines(page, ['English', 'Français']);
    const fullscreenSecond = await second.boundingBox();
    assert.ok(Math.abs(1080 - fullscreenSecond.y - fullscreenSecond.height - 100) < 1);
  } finally {
    await page.close();
  }
});

test('appearance previews changes, updates playing subtitles and persists across tabs', async () => {
  const page = await load('netflix');
  let other;
  try {
    const appearance = page.getByRole('tab', { name: 'Appearance' });
    const tracksTab = page.getByRole('tab', { name: 'Tracks' });
    const firstSize = page.getByLabel('First line size');
    const firstColor = page.getByLabel('First line color');
    const preview = page.locator('.preview .cue').first();
    const overlay = page.locator('.subs .line').first();

    await tracksTab.press('ArrowRight');
    assert.equal(await appearance.getAttribute('aria-selected'), 'true');
    await firstSize.press('End');
    await firstColor.fill('#ffcd38');
    await page.getByLabel('Font weight').selectOption('700');
    assert.deepEqual(
      await preview.evaluate((el) => {
        const style = getComputedStyle(el);
        const frameHeight = el.closest('.preview').clientHeight;
        return [Math.round(parseFloat(style.fontSize) / frameHeight * 100), style.color, style.fontWeight];
      }),
      [8, 'rgb(255, 205, 56)', '700']
    );

    await page.getByRole('button', { name: 'Done' }).click();
    await open(page);
    await page.getByRole('button', { name: 'Show subtitles' }).click();
    await lines(page, ['en line 1', 'fr line 1']);
    assert.equal(await overlay.evaluate((el) => getComputedStyle(el).color), 'rgb(255, 205, 56)');

    await open(page);
    await appearance.click();
    await firstSize.press('Home');
    assert.ok(await overlay.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)) < 15);
    const second = page.locator('.subs .line').nth(1);
    const secondSize = await second.evaluate((el) => getComputedStyle(el).fontSize);
    await page.getByLabel('Second line size').press('End');
    assert.notEqual(await second.evaluate((el) => getComputedStyle(el).fontSize), secondSize);

    const stack = page.locator('.subs');
    const originalBottom = await stack.evaluate((el) => parseFloat(getComputedStyle(el).bottom));
    await page.getByLabel('Distance from bottom').press('End');
    assert.ok(await stack.evaluate((el) => parseFloat(getComputedStyle(el).bottom)) > originalBottom);

    other = await load('prime');
    await other.getByRole('tab', { name: 'Appearance' }).click();
    await other.waitForFunction(() => {
      const root = document.querySelector('#intertitles-controls').shadowRoot;
      return root.querySelector('#appearance-firstColor').value === '#ffcd38' &&
        root.querySelector('#appearance-firstSize').value === '60';
    });

    await other.setViewportSize({ width: 350, height: 360 });
    for (const label of ['First line size', 'Second line size', 'Gap between lines'])
      await other.getByLabel(label).press('End');
    const offset = other.getByLabel('Distance from bottom');
    await offset.fill('10');
    const previewCue = other.locator('.preview .cue').first();
    const originalPreviewY = (await previewCue.boundingBox()).y;
    await offset.press('End');
    assert.ok((await previewCue.boundingBox()).y < originalPreviewY);
    const previewBounds = await other.getByRole('group', { name: 'Subtitle preview' }).boundingBox();
    for (const cue of await other.locator('.preview .cue').all()) {
      const sampleBounds = await cue.boundingBox();
      assert.ok(sampleBounds.y >= previewBounds.y);
      assert.ok(sampleBounds.y + sampleBounds.height <= previewBounds.y + previewBounds.height);
    }

    await other.getByRole('button', { name: 'Reset defaults' }).click();
    await page.waitForFunction(() => {
      const root = document.querySelector('#intertitles-controls').shadowRoot;
      return root.querySelector('#appearance-firstSize').value === '100' &&
        root.querySelector('#appearance-secondSize').value === '66' &&
        getComputedStyle(root.querySelector('.subs .line')).color === 'rgb(255, 255, 255)';
    });
    await appearance.press('Escape');
    assert.equal(await page.getByRole('dialog', { name: 'LingoByLine settings' }).isVisible(), false);
  } finally {
    await other?.close();
    await page.close();
  }
});

test('a long lower cue fits in a small player at the smallest subtitle size', async () => {
  const prime = fixture('prime');
  const text = 'Bonne nuit.\nÀ demain.\nMerci.\nAu revoir.';
  prime.files['/fr.vtt'] = 'WEBVTT\n\n00:00:00.000 --> 00:00:08.000\n' + text;
  const page = await load('prime', prime);
  try {
    await page.locator('video').evaluate((v) => { v.style.cssText = 'width:320px;height:180px'; });
    await page.getByRole('tab', { name: 'Appearance' }).click();
    await page.getByLabel('Second line size').press('Home');
    await page.getByLabel('Distance from bottom').press('Home');
    await page.getByRole('tab', { name: 'Tracks' }).click();
    await page.getByRole('button', { name: 'Show subtitles' }).click();
    await lines(page, ['en line 1', text]);
    const cue = page.locator('.subs .line').last();
    const bounds = await cue.boundingBox();
    const videoBounds = await page.locator('video').boundingBox();
    assert.ok(bounds.y + bounds.height <= videoBounds.y + videoBounds.height);
    assert.ok(await cue.evaluate((el) => parseFloat(getComputedStyle(el).fontSize) >= 9));
  } finally {
    await open(page);
    await page.getByRole('tab', { name: 'Appearance' }).click();
    await page.getByRole('button', { name: 'Reset defaults' }).click();
    await page.close();
  }
});

test('the active appearance control keeps focus when the player opens a dialog', async () => {
  const page = await load('prime');
  try {
    await page.getByRole('tab', { name: 'Appearance' }).click();
    const control = page.getByRole('slider', { name: 'First line size' });
    await control.focus();
    await page.locator('video').evaluate((video) => {
      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      video.before(dialog);
      dialog.append(video);
    });
    await page.locator('div[role="dialog"] > #intertitles-controls').waitFor();
    assert.ok(await control.evaluate((el) => el.matches(':focus')));
  } finally {
    await page.close();
  }
});

test('delayed appearance notifications do not roll back newer slider steps', async () => {
  const page = await context.newPage();
  try {
    await page.evaluate(() => {
      let listener;
      const saved = {};
      const pending = [];
      chrome.storage = { local: {
        get: async () => ({ ...saved }),
        onChanged: { addListener: (callback) => { listener = callback; } },
        set: (changes) => {
          Object.assign(saved, changes);
          return new Promise((resolve) => pending.push(() => {
            listener(Object.fromEntries(Object.entries(changes).map(([key, newValue]) => [key, { newValue }])));
            resolve();
          }));
        }
      } };
      globalThis.deliverAppearanceWrite = () => pending.shift()();
      globalThis.writeAppearanceElsewhere = (changes) => {
        Object.assign(saved, changes);
        listener(Object.fromEntries(Object.entries(changes).map(([key, newValue]) => [key, { newValue }])));
      };
    });
    await page.addScriptTag({ path: extension + '/appearance.js' });
    await page.evaluate(() => {
      const node = (tag, text, props) => {
        const el = Object.assign(document.createElement(tag), props);
        if (text) el.textContent = text;
        return el;
      };
      document.body.append(IntertitleAppearance.create(node, document.body).body);
    });
    const size = page.getByRole('slider', { name: 'First line size' });
    await size.press('ArrowRight');
    await size.press('ArrowRight');
    await page.evaluate(() => deliverAppearanceWrite());
    assert.equal(await size.inputValue(), '110');
    await size.press('ArrowRight');
    await page.evaluate(() => {
      deliverAppearanceWrite();
      deliverAppearanceWrite();
    });
    assert.equal(await size.inputValue(), '115');

    // A drag that ends where it began fires no change event and must not block later updates.
    await size.evaluate((input) => {
      input.value = 130;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.value = 115;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('pointerup', { bubbles: true }));
    });
    await page.evaluate(() => writeAppearanceElsewhere({ 'appearance.firstSize': 80 }));
    await assert.doesNotReject(page.waitForFunction((input) => input.value === '80', await size.elementHandle(), { timeout: 2000 }));
  } finally {
    await page.close();
  }
});

async function playerWorld(page) {
  const session = await context.newCDPSession(page);
  const worlds = [];
  session.on('Runtime.executionContextCreated', (e) => worlds.push(e.context));
  await session.send('Runtime.enable');
  let world;
  for (const ctx of worlds) {
    const result = await session.send('Runtime.evaluate', {
      contextId: ctx.id,
      expression: 'typeof intertitlesPlayer'
    });
    if (result.result.value === 'object') world = ctx.id;
  }
  assert.ok(world);
  return async (expression) => {
    const result = await session.send('Runtime.evaluate', { contextId: world, expression });
    assert.equal(result.exceptionDetails, undefined, result.exceptionDetails?.exception?.description);
    return result.result.value;
  };
}

test('Advanced translation handles unavailable Chrome translation and discards late translations', async () => {
  const page = await load('prime');
  try {
    // Only the translation model is substituted. The extension, controls, network and video clock are real.
    const evaluate = await playerWorld(page);
    await evaluate('globalThis.Translator = undefined');
    await page.getByText('Advanced translation', { exact: true }).click();
    const translate = page.getByRole('checkbox', { name: 'Translate the second line with Chrome' });
    const show = page.getByRole('button', { name: 'Show subtitles' });
    await translate.check();
    await page.getByText('Chrome’s built-in Translator is unavailable here.', { exact: false }).waitFor();
    assert.equal(await show.isDisabled(), true);
    await page.getByRole('button', { name: 'Use provider tracks' }).click();
    assert.equal(await translate.isChecked(), false);
    assert.equal(await page.getByLabel('Second line', { exact: true }).isVisible(), true);
    assert.equal(await show.isEnabled(), true);

    await evaluate(`
      globalThis.Translator={availability:async ({sourceLanguage,targetLanguage})=>sourceLanguage==='es' && targetLanguage==='ja'?'available':'unavailable',
        create:async p=>({destroy(){},translate:async text=>{await new Promise(r=>setTimeout(r,480));return p.sourceLanguage+'>'+p.targetLanguage+' '+text;}})}
    `);
    await translate.check();
    await page.getByText('Chrome has no available target for this source on this device.').waitFor();
    assert.equal(await show.isDisabled(), true);
    await page.getByLabel('Translate from').selectOption({ label: 'Español' });
    const target = page.getByLabel('Translate into');
    await page.waitForFunction(
      () =>
        document.querySelector('#intertitles-controls').shadowRoot.querySelector('select[aria-label="Translate into"]').value ===
        'ja'
    );
    assert.equal(await target.locator('option').count(), 39);
    assert.equal(await target.locator('option:not(:disabled)').count(), 1);
    assert.equal(await page.getByRole('button', { name: 'Use provider tracks' }).isVisible(), false);
    await show.click();
    await lines(page, ['en line 1', '']);
    await seek(page, 12);
    await lines(page, ['en line 2', 'es>ja es line 2']);
    await seek(page, 9);
    await lines(page, ['', '']);
  } finally {
    await page.close();
  }
});

test('provider fallback cancels a pending translation retry', async () => {
  const page = await load('prime');
  try {
    const evaluate = await playerWorld(page);
    await evaluate(`globalThis.Translator = {
      availability: async () => 'available',
      create: async () => { throw new Error('Download failed'); }
    }`);
    await page.getByText('Advanced translation', { exact: true }).click();
    await page.getByRole('checkbox').check();
    const show = page.getByRole('button', { name: 'Show subtitles' });
    const fallback = page.getByRole('button', { name: 'Use provider tracks' });
    await show.click();
    await fallback.waitFor();
    await evaluate(`Translator.create = ({ signal }) => new Promise(resolve => {
      signal.addEventListener('abort', () => { document.body.dataset.retryAborted = 'true'; });
      globalThis.finishRetry = () => resolve({
        destroy() { document.body.dataset.retryDestroyed = 'true'; },
        async translate() { return 'Unexpected translation'; }
      });
    })`);
    await show.click();
    await fallback.click();
    assert.equal(await page.locator('body').getAttribute('data-retry-aborted'), 'true');
    await evaluate('finishRetry()');
    await page.locator('body[data-retry-destroyed]').waitFor();
    assert.equal(await page.getByLabel('Second line', { exact: true }).isVisible(), true);
    await show.click();
    await lines(page, ['en line 1', 'fr line 1']);
  } finally {
    await page.close();
  }
});

test('translation completion and failure preserve focus and the first subtitle', async () => {
  const page = await load('prime');
  try {
    const evaluate = await playerWorld(page);
    await evaluate(`globalThis.Translator = {
      availability: async () => 'available',
      create: () => new Promise(resolve => {
        globalThis.finishDownload = () => resolve({
          destroy() {},
          translate: () => new Promise((_, reject) => {
            globalThis.failTranslation = () => reject(new Error('Model session ended'));
            document.body.dataset.translationStarted = 'true';
          })
        });
      })
    }`);
    await page.getByText('Advanced translation', { exact: true }).click();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Show subtitles' }).click();
    await page.getByRole('tab', { name: 'Appearance' }).click();
    const slider = page.getByRole('slider', { name: 'First line size' });
    await slider.focus();
    await evaluate('finishDownload()');
    await page.locator('body[data-translation-started]').waitFor();
    assert.equal(await slider.evaluate((el) => el.matches(':focus')), true);
    await page.getByRole('button', { name: 'Done' }).click();
    await page.locator('video').evaluate((video) => {
      video.tabIndex = 0;
      video.focus();
    });
    await evaluate('failTranslation()');
    await page.getByRole('button', { name: 'Use provider tracks' }).waitFor();
    assert.equal(await page.locator('video').evaluate((video) => video.matches(':focus')), true);
    await lines(page, ['en line 1', '']);
    await seek(page, 12);
    await lines(page, ['en line 2', '']);
  } finally {
    await page.close();
  }
});

test('a failed translation stops requesting segments from its source track', async () => {
  const disney = fixture('disney');
  disney.files['/es-2.vtt'] = 'Unreadable subtitle segment';
  const page = await load('disney', disney);
  try {
    let requestedSecondSegment = false;
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/es-2.vtt') requestedSecondSegment = true;
    });
    const evaluate = await playerWorld(page);
    await evaluate(`globalThis.Translator = {
      availability: async () => 'available',
      create: async () => ({ destroy() {}, translate: async () => { throw Error('Session ended'); } })
    }`);
    await page.getByText('Advanced translation', { exact: true }).click();
    await page.getByRole('checkbox').check();
    await page.getByLabel('Translate from').selectOption({ label: 'Español' });
    await page.getByRole('button', { name: 'Show subtitles' }).click();
    await page.getByRole('button', { name: 'Use provider tracks' }).waitFor();
    await lines(page, ['en line 1', '']);
    await seek(page, 12);
    await lines(page, ['en line 2', '']);
    assert.equal(requestedSecondSegment, false);
    assert.ok(await page.getByRole('button', { name: 'Turn off' }).isVisible());
    assert.equal(await page.getByText('Chrome translation stopped.', { exact: false }).isVisible(), true);
  } finally {
    await page.close();
  }
});

test('Netflix resolves lazy subtitle URLs in sequence and restores the player selection', async () => {
  const page = await load('netflix', {
    files: fixture('prime').files,
    script: `
    const off={isNoneTrack:true,trackId:'off'};
    const options=['en','fr'].map(lang=>({trackId:lang,bcp47:lang,displayName:lang}));
    const root={};let current=off;
    const player={getMovieId:()=>101,getTimedTextTrackList:()=>[off,...options],getTimedTextTrack:()=>current,
      setTimedTextTrack:async t=>{current=t;document.body.dataset.active=t.trackId;root[t.trackId]={type:'timedtext',trackId:t.trackId,urls:[{url:location.origin+'/'+t.trackId+'.vtt'}]}}};
    window.netflix={appContext:{state:{playerApp:{getAPI:()=>({videoPlayer:{getAllPlayerSessionIds:()=>['session'],getVideoPlayerBySessionId:()=>player}}),
      getState:()=>({videoPlayer:{cadmiumPlayerRepository:{playersById:{session:root}}}})}}}};
  `
  });
  try {
    await page.getByRole('button', { name: 'Show subtitles' }).click();
    await lines(page, ['en line 1', 'fr line 1']);
    assert.equal(await page.locator('body').getAttribute('data-active'), 'off');
  } finally {
    await page.close();
  }
});

test('native tracks restore their original modes and a new title clears its predecessor', async () => {
  const page = await load('disney', {
    files: {},
    script: `
    const v=document.querySelector('video'); for(const lang of ['en','es']){const t=v.addTextTrack('subtitles',lang,lang);
    t.addCue(new VTTCue(0,8,lang));t.mode=lang==='en'?'showing':'disabled';}
  `
  }, { prefs: { 'lang.first': 'ja', 'lang.second': 'ko' } });
  try {
    await page.getByRole('button', { name: 'Show subtitles' }).click();
    await lines(page, ['en', 'es']);
    await page.evaluate(() => history.pushState({}, '', '/play/next'));
    await lines(page, ['', '']);
    assert.deepEqual(await page.locator('video').evaluate((v) => [...v.textTracks].map((t) => t.mode)), [
      'showing',
      'disabled'
    ]);
  } finally {
    await page.close();
  }
});

test('a Netflix trailer dialog receives settings clicks and uses current textTracks metadata', async () => {
  const { files } = fixture('prime');
  files['/playapi/cadmium/manifest/1'] = JSON.stringify({
    result: {
      movieId: 202,
      textTracks: Object.entries(tracks).map(([lang, label]) => ({
        id: lang,
        language: lang,
        languageDescription: label,
        downloadables: {
          'webvtt-lssdh-ios8': { urls: [{ url: 'https://www.netflix.com/' + lang + '.vtt' }] }
        }
      }))
    }
  });
  const page = await load('netflix', {
    files,
    script: `
    history.replaceState({},'', '/title/101');
    const modal=document.createElement('div');modal.setAttribute('role','dialog');document.body.append(modal);
    modal.style.cssText = 'width:720px;height:405px;transform:translate(40px,60px) scale(.9);overflow:hidden';
    modal.append(document.querySelector('video'));
    const backdrop=document.createElement('video');backdrop.style='width:100vw;height:100vh';document.body.append(backdrop);
    document.addEventListener('click',e=>{if(!modal.contains(e.target))e.stopImmediatePropagation();},true);
    fetch('/playapi/cadmium/manifest/1').then(r=>r.json());
  `
  }, { settings: false });
  try {
    // A title page is not the player: no toggle, but the popup can still open settings.
    await page.waitForTimeout(1200);
    assert.equal(await page.getByRole('button', { name: 'LingoByLine menu' }).count(), 0);
    await openFromExtension(page);
    await page.getByRole('button', { name: 'Show subtitles' }).click();
    await lines(page, ['en line 1', 'fr line 1']);
    const videoBounds = await page.locator('video[src]').boundingBox();
    const first = await page.locator('.subs .line').first().boundingBox();
    const second = await page.locator('.subs .line').last().boundingBox();
    assert.ok(first.y > videoBounds.y + videoBounds.height / 2);
    assert.ok(second.y + second.height < videoBounds.y + videoBounds.height);
    assert.ok(Math.abs(first.x + first.width / 2 - videoBounds.x - videoBounds.width / 2) < 1);
    assert.equal(
      await page.locator('#intertitles-controls').evaluate((el) => el.parentElement.getAttribute('role')),
      'dialog'
    );
  } finally {
    await page.close();
  }
});

test('Disney subtitle segments use its content playhead after an ad timeline offset', async () => {
  const disney = fixture('disney');
  disney.script +=
    ";document.querySelector('video').__reactFiber$fixture={memoizedProps:{player:{seek(){},timeline:{info:{playheadPositionMs:12000}}}}};";
  const page = await load('disney', disney);
  try {
    await page.getByRole('button', { name: 'Show subtitles' }).click();
    await lines(page, ['en line 2', 'fr line 2']);
  } finally {
    await page.close();
  }
});

test('Prime clears active captions when the next title on the same page reports no tracks', async () => {
  const prime = fixture('prime');
  prime.files['/next/playerChromeResources'] = JSON.stringify({
    resources: { playbackResources: { subtitleUrls: [], forcedNarrativeUrls: [] } }
  });
  const page = await load('prime', prime);
  try {
    await page.getByRole('button', { name: 'Show subtitles' }).click();
    await lines(page, ['en line 1', 'fr line 1']);
    await page.evaluate(() => fetch('/next/playerChromeResources?entityId=next').then((r) => r.json()));
    await lines(page, ['', '']);
    await open(page);
    assert.deepEqual(await page.getByLabel('First line', { exact: true }).locator('option').allTextContents(), [
      'No tracks found'
    ]);
    assert.equal(await page.getByRole('button', { name: 'Show subtitles' }).isDisabled(), true);
  } finally {
    await page.close();
  }
});

test('YouTube orders manual tracks before auto-generated rolling cues and keeps simultaneous manual cues', async () => {
  const files = {
    '/api/timedtext?v=101&lang=en&kind=asr&fmt=json3': JSON.stringify({
      events: [
        { tStartMs: 0, dDurationMs: 7000, wWinId: 1, segs: [{ utf8: 'use ' }, { utf8: '<div class="box">' }] },
        { tStartMs: 2990, dDurationMs: 4010, wWinId: 1, aAppend: 1, segs: [{ utf8: '\n' }] },
        { tStartMs: 3000, dDurationMs: 6000, wWinId: 1, segs: [{ utf8: 'next ' }] },
        { tStartMs: 4000, dDurationMs: 5000, wWinId: 1, aAppend: 1, segs: [{ utf8: 'phrase' }] },
        { tStartMs: 10000, wWinId: 1, segs: [{ utf8: 'tail cue' }] }
      ]
    }),
    '/api/timedtext?v=101&lang=fr&fmt=json3': JSON.stringify({
      events: [
        { tStartMs: 0, dDurationMs: 8000, wWinId: 1, segs: [{ utf8: 'Bonjour' }] },
        { tStartMs: 2000, dDurationMs: 6000, wWinId: 1, segs: [{ utf8: 'À tous' }] }
      ]
    }),
    '/api/timedtext?v=101&lang=ja&kind=asr&fmt=json3':
      '<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body><p t="0" d="8000">こんにちは</p></body></timedtext>'
  };
  const captionTracks = [
    {
      languageCode: 'en',
      vssId: 'a.en',
      kind: 'asr',
      name: { simpleText: 'English (auto-generated)' },
      baseUrl: 'https://www.youtube.com/api/timedtext?v=101&lang=en&kind=asr'
    },
    {
      languageCode: 'fr',
      vssId: '.fr',
      name: { simpleText: 'Français' },
      baseUrl: 'https://www.youtube.com/api/timedtext?v=101&lang=fr'
    },
    {
      languageCode: 'ja',
      vssId: 'a.ja',
      kind: 'asr',
      name: { simpleText: '日本語' },
      baseUrl: 'https://www.youtube.com/api/timedtext?v=101&lang=ja&kind=asr'
    }
  ];
  const script = `
    const player = document.createElement('div');
    player.id = 'movie_player';
    const v = document.querySelector('video');
    v.before(player);
    player.append(v);
    const captionBox = document.createElement('div');
    captionBox.className = 'ytp-caption-window-container';
    captionBox.textContent = 'Native YT caption';
    player.append(captionBox);
    window.ytInitialPlayerResponse = ${JSON.stringify({
      videoDetails: { videoId: '101' },
      captions: { playerCaptionsTracklistRenderer: { captionTracks } }
    })};
  `;
  const page = await load('youtube', { files, script });
  try {
    assert.equal(await page.locator('.panel-header small').textContent(), 'YouTube');
    const first = page.getByLabel('First line', { exact: true });
    const second = page.getByLabel('Second line', { exact: true });
    assert.deepEqual(await first.locator('option').allTextContents(), [
      'Français',
      'English (auto-generated)',
      '日本語 · Auto'
    ]);
    await second.selectOption({ label: 'English (auto-generated)' });
    await page.getByRole('button', { name: 'Show subtitles' }).click();

    await seek(page, 1);
    await lines(page, ['Bonjour', 'use <div class="box">']);
    assert.equal(
      await page.locator('.ytp-caption-window-container').evaluate((el) => getComputedStyle(el).visibility),
      'hidden'
    );
    await seek(page, 5);
    await lines(page, ['Bonjour\nÀ tous', 'next phrase']);
    await seek(page, 11);
    await lines(page, ['', 'tail cue']);

    await seek(page, 5);
    await open(page);
    await second.selectOption({ label: '日本語 · Auto' });
    await page.getByRole('button', { name: 'Show subtitles' }).click();
    await lines(page, ['Bonjour\nÀ tous', 'こんにちは']);

    await open(page);
    await page.getByRole('button', { name: 'Turn off' }).click();
    assert.equal(
      await page.locator('.ytp-caption-window-container').evaluate((el) => getComputedStyle(el).visibility),
      'visible'
    );
  } finally {
    await page.close();
  }
});

test('YouTube keeps captions across page scroll, switches /watch?v= videos, hides during ads, and stops on leaving /watch', async () => {
  const yt = fixture('youtube');
  yt.files['/youtubei/v1/player'] = JSON.stringify({
    videoDetails: { videoId: '202' },
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: [
          {
            languageCode: 'en',
            vssId: '.en',
            name: { simpleText: 'English' },
            baseUrl: 'https://www.youtube.com/api/timedtext?v=202&lang=en'
          },
          {
            languageCode: 'es',
            vssId: '.es',
            name: { simpleText: 'Español' },
            baseUrl: 'https://www.youtube.com/api/timedtext?v=202&lang=es'
          }
        ]
      }
    }
  });
  yt.files['/api/timedtext?v=202&lang=en&fmt=json3'] = JSON.stringify({
    events: [{ tStartMs: 0, dDurationMs: 8000, segs: [{ utf8: 'next en' }] }]
  });
  yt.files['/api/timedtext?v=202&lang=es&fmt=json3'] = JSON.stringify({
    events: [{ tStartMs: 0, dDurationMs: 8000, segs: [{ utf8: 'next es' }] }]
  });
  yt.script += `
    document.body.style.minHeight = '3000px';
    const mainVideo = document.querySelector('#movie_player video');
    const previewWrap = document.createElement('div');
    previewWrap.id = 'inline-preview-player';
    const previewVideo = mainVideo.cloneNode();
    previewWrap.append(previewVideo);
    document.body.append(previewWrap);
    previewVideo.play().catch(() => {});
  `;
  // Defaults the next video cannot match keep it from starting automatically.
  const page = await load('youtube', yt, { prefs: { 'lang.first': 'ja', 'lang.second': 'ko' } });
  let popup;
  try {
    await page.getByRole('button', { name: 'Show subtitles' }).click();
    await lines(page, ['en line 1', 'fr line 1']);

    await page.evaluate(() => window.scrollTo(0, 1400));
    await lines(page, ['', '']);
    await page.waitForTimeout(1250);
    await page.evaluate(() => window.scrollTo(0, 0));
    await lines(page, ['en line 1', 'fr line 1']);

    await page.evaluate(() => document.getElementById('movie_player').classList.add('ad-showing'));
    await lines(page, ['', '']);
    await page.evaluate(() => document.getElementById('movie_player').classList.remove('ad-showing'));
    await lines(page, ['en line 1', 'fr line 1']);

    await page.evaluate(() => history.replaceState({}, '', '/watch?v=101&t=2s'));
    await lines(page, ['en line 1', 'fr line 1']);

    await page.evaluate(async () => {
      const next = fetch('/youtubei/v1/player');
      document.dispatchEvent(new Event('intertitles:scan'));
      history.pushState({}, '', '/watch?v=202');
      window.dispatchEvent(new Event('yt-navigate-finish'));
      await (await next).json();
    });
    await lines(page, ['', '']);
    await open(page);
    assert.deepEqual(await page.getByLabel('First line', { exact: true }).locator('option').allTextContents(), [
      'English',
      'Español'
    ]);
    await page.getByRole('button', { name: 'Show subtitles' }).click();
    await lines(page, ['next en', 'next es']);

    await open(page);
    await page.evaluate(() => {
      history.pushState({}, '', '/');
      window.dispatchEvent(new Event('yt-navigate-finish'));
    });
    await lines(page, ['', '']);
    assert.equal(await page.getByRole('dialog', { name: 'LingoByLine settings' }).isVisible(), false);
    const evaluate = await playerWorld(page);
    assert.equal(await evaluate('intertitlesPlayer.score()'), -1);

    const { targetInfos } = await browser.send('Target.getTargets', { filter: [{ type: 'tab' }] });
    const ytTab = targetInfos.find((t) => t.url === page.url());
    assert.ok(ytTab);
    popup = await context.newPage();
    await popup.addInitScript((url) => {
      const origQuery = chrome.tabs.query.bind(chrome.tabs);
      chrome.tabs.query = async () => {
        const all = await origQuery({});
        return all.filter((t) => t.url === url);
      };
    }, page.url());
    await popup.goto('chrome-extension://' + id + '/popup.html');
    await popup
      .getByText(
        'Play a title on Netflix, Prime Video, HBO Max, Disney+, or YouTube. If the tab was open during installation, reload it first.'
      )
      .waitFor();
  } finally {
    await popup?.close();
    await page.close();
  }
});

test('YouTube resolves empty timedtext responses after async captions module load and ignores non-2xx XHRs', async () => {
  const captionTracks = [
    {
      languageCode: 'en',
      vssId: '.en',
      name: { simpleText: 'English' },
      baseUrl: 'https://www.youtube.com/api/timedtext?v=101&lang=en&exp=xpe'
    },
    {
      languageCode: 'fr',
      vssId: '.fr',
      name: { simpleText: 'Français' },
      baseUrl: 'https://www.youtube.com/api/timedtext?v=101&lang=fr&exp=xpe'
    }
  ];
  const files = {
    '/api/timedtext?v=101&lang=en&exp=xpe&fmt=json3': '',
    '/api/timedtext?v=101&lang=fr&exp=xpe&fmt=json3': '',
    '/api/timedtext?v=101&lang=en&fmt=json3&pot=ok': JSON.stringify({
      events: [{ tStartMs: 0, dDurationMs: 8000, segs: [{ utf8: 'en signed' }] }]
    }),
    '/api/timedtext?v=101&lang=fr&fmt=json3&pot=ok': JSON.stringify({
      events: [{ tStartMs: 0, dDurationMs: 8000, segs: [{ utf8: 'fr signed' }] }]
    })
  };
  const script = `
    const captionBox = document.createElement('div');
    captionBox.className = 'ytp-caption-window-container';
    document.body.append(captionBox);
    const response = ${JSON.stringify({
      videoDetails: { videoId: '101' },
      captions: { playerCaptionsTracklistRenderer: { captionTracks } }
    })};
    const player = document.createElement('div');
    player.id = 'movie_player';
    let current = {},
      modules = [],
      rateLimited = false;
    player.getVideoData = () => ({ video_id: '101' });
    player.getPlayerResponse = () => response;
    player.getOptions = () => modules;
    player.loadModule = (name) => {
      if (name === 'captions' && !modules.includes('captions')) {
        setTimeout(() => { modules = ['captions']; }, 180);
      }
    };
    player.getOption = () => current;
    player.setOption = (_mod, _opt, track) => {
      if (!modules.includes('captions')) return;
      current = track || {};
      document.body.dataset.captionState = current.languageCode || 'off';
      if (current.languageCode) {
        document.body.dataset.captionVisibilityDuringResolve = getComputedStyle(captionBox).visibility;
        if (!rateLimited) {
          rateLimited = true;
          const bad = new XMLHttpRequest();
          bad.open('GET', '/api/timedtext?v=101&lang=' + current.languageCode + '&fmt=json3&pot=429');
          bad.send();
        }
        const xhr = new XMLHttpRequest();
        xhr.open('GET', '/api/timedtext?v=101&lang=' + current.languageCode + '&fmt=json3&pot=ok');
        xhr.responseType = 'json';
        xhr.send();
      }
    };
    const v = document.querySelector('video');
    v.before(player);
    player.append(v);
  `;
  const page = await load('youtube', { files, script });
  await page.route('**/api/timedtext*pot=429*', (r) =>
    r.fulfill({ status: 429, contentType: 'application/json', body: '{"error":"rate limit"}' })
  );
  try {
    await page.getByRole('button', { name: 'Show subtitles' }).click();
    await lines(page, ['en signed', 'fr signed']);
    assert.equal(await page.locator('body').getAttribute('data-caption-state'), 'off');
    assert.equal(
      await page.locator('body').getAttribute('data-caption-visibility-during-resolve'),
      'hidden'
    );
  } finally {
    await page.close();
  }
});

async function stored(keys) {
  const worker = context.serviceWorkers()[0];
  return worker.evaluate((keys) => chrome.storage.local.get(keys), keys);
}
const dialogVisible = (page) => page.getByRole('dialog', { name: 'LingoByLine settings' }).isVisible();

test('an enabled service starts the default languages automatically and the toggle turns it off', async () => {
  const page = await load('prime', undefined, {
    prefs: { 'enabled.prime': true, 'lang.first': 'fr', 'lang.second': 'en' },
    settings: false
  });
  try {
    await lines(page, ['fr line 1', 'en line 1']);
    assert.equal(await dialogVisible(page), false);
    const toggle = page.getByRole('button', { name: 'LingoByLine subtitles' });
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    await toggle.click();
    await lines(page, ['', '']);
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    assert.equal((await stored(['enabled.prime']))['enabled.prime'], false);
    await toggle.click();
    await lines(page, ['fr line 1', 'en line 1']);
  } finally {
    await page.close();
  }
});

test('a second tab follows the stored switch and default-language changes', async () => {
  const prefs = { 'enabled.hbo': true, 'lang.first': 'es', 'lang.second': 'fr' };
  const page = await load('hbo', undefined, { prefs, settings: false });
  try {
    await lines(page, ['es line 1', 'fr line 1']);
    await setPrefs({ 'lang.second': 'en' }, false);
    await lines(page, ['es line 1', 'en line 1']);
    await setPrefs({ 'enabled.hbo': false }, false);
    await lines(page, ['', '']);
  } finally {
    await page.close();
  }
});

test('the first manual choice becomes the default pair and switches the service on', async () => {
  const page = await load('disney');
  try {
    await page.getByLabel('First line', { exact: true }).selectOption({ label: 'Español' });
    await page.getByLabel('Second line', { exact: true }).selectOption({ label: 'English' });
    await page.getByRole('button', { name: 'Show subtitles' }).click();
    await lines(page, ['es line 1', 'en line 1']);
    assert.deepEqual(await stored(['enabled.disney', 'lang.first', 'lang.second']), {
      'enabled.disney': true,
      'lang.first': 'es',
      'lang.second': 'en'
    });
    await open(page, 'General');
    assert.equal(await page.getByLabel('Learning language · line 1').inputValue(), 'es');
    await page.getByRole('button', { name: 'Swap lines' }).click();
    await lines(page, ['en line 1', 'es line 1']);
  } finally {
    await page.close();
  }
});

test('missing defaults ask for languages, and a missing track asks to choose without opening the dialog', async () => {
  const page = await load('prime', undefined, { prefs: { 'enabled.prime': true }, settings: false });
  try {
    await page.getByText('Choose the languages LingoByLine should show.').waitFor();
    await open(page, 'General');
    assert.equal(await page.getByRole('button', { name: 'Swap lines' }).isDisabled(), true);
    await page.getByRole('button', { name: 'Close settings' }).click();
    await page.getByRole('button', { name: 'Choose languages' }).click();
    await page.getByRole('tab', { name: 'General', selected: true }).waitFor();
    await page.getByLabel('Learning language · line 1').selectOption('ja');
    await page.getByText('This title has no Japanese subtitles.').waitFor();
    await lines(page, ['', '']);
  } finally {
    await page.close();
  }
});

test('line 2 falls back to Chrome translation, and a pack download waits for a click', async () => {
  const page = await load('prime', undefined, {
    prefs: { 'lang.first': 'fr', 'lang.second': 'ja' },
    settings: false
  });
  try {
    const evaluate = await playerWorld(page);
    await evaluate(`
      globalThis.created = 0;
      globalThis.Translator = { availability: async () => globalThis.state,
        create: async (p) => { globalThis.created++; return { destroy() {}, translate: async (t) => p.targetLanguage + ':' + t }; } };
      globalThis.state = 'downloadable';
    `);
    await setPrefs({ 'enabled.prime': true }, false);
    await page.getByText('This title has no Japanese subtitles. Chrome can translate them on this device.').waitFor();
    await lines(page, ['fr line 1', '']);
    assert.equal(await evaluate('created'), 0);
    await page.getByRole('button', { name: 'Translate', exact: true }).click();
    await lines(page, ['fr line 1', 'ja:fr line 1']);
    assert.equal(await evaluate('created'), 1);

    await page.getByRole('button', { name: 'LingoByLine subtitles' }).click();
    await lines(page, ['', '']);
    await evaluate(`globalThis.state = 'available'`);
    await setPrefs({ 'enabled.prime': true }, false);
    await lines(page, ['fr line 1', 'ja:fr line 1']);
  } finally {
    await page.close();
  }
});

test('line visibility switches from the quick menu and is stored', async () => {
  const page = await load('prime', undefined, {
    prefs: { 'enabled.prime': true, 'lang.first': 'fr', 'lang.second': 'en', 'visibility.second': 'bogus' },
    settings: false
  });
  try {
    await lines(page, ['fr line 1', 'en line 1']);
    const host = page.locator('#intertitles-controls');
    assert.equal(await host.getAttribute('data-second'), 'show');
    await page.getByRole('button', { name: 'LingoByLine menu' }).click();
    await page.getByRole('radio', { name: 'Line 1 hide' }).check();
    await page.getByRole('radio', { name: 'Line 2 blur' }).check();
    assert.equal(await host.getAttribute('data-first'), 'hide');
    assert.equal(await host.getAttribute('data-second'), 'blur');
    const [firstLine, secondLine] = await page.locator('.subs .line').all();
    assert.equal(await firstLine.evaluate((e) => getComputedStyle(e).visibility), 'hidden');
    assert.match(await secondLine.evaluate((e) => getComputedStyle(e).filter), /blur/);
    assert.deepEqual(await stored(['visibility.first', 'visibility.second']), {
      'visibility.first': 'hide',
      'visibility.second': 'blur'
    });
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('dialog', { name: 'LingoByLine quick menu' }).isVisible(), false);
  } finally {
    await page.close();
  }
});

test('the toggle sits in the YouTube control bar and returns when the bar is rebuilt', async () => {
  const yt = fixture('youtube');
  yt.script += `
    const bar = () => { const c = document.createElement('div'); c.className = 'ytp-right-controls';
      c.innerHTML = '<button class="ytp-subtitles-button" style="width:48px;height:40px">CC</button><button class="ytp-fullscreen-button" style="width:48px;height:40px">FS</button>';
      document.getElementById('movie_player').append(c); return c; };
    window.rebuildBar = () => { document.querySelector('.ytp-right-controls').remove(); bar(); };
    bar();
  `;
  const page = await load('youtube', yt, { settings: false });
  try {
    const placed = () =>
      page.waitForFunction(
        () => document.querySelector('.ytp-subtitles-button')?.previousElementSibling?.id === 'intertitles-toggle'
      );
    await placed();
    await page.evaluate(() => window.rebuildBar());
    await placed();
    await page.getByRole('button', { name: 'LingoByLine menu' }).click();
    await page.getByRole('button', { name: 'Open settings' }).click();
    await page.getByRole('dialog', { name: 'LingoByLine settings' }).waitFor();
  } finally {
    await page.close();
  }
});

test('the popup switches services and edits default languages', async () => {
  const page = await load('prime', undefined, { prefs: { 'lang.first': 'es', 'lang.second': 'fr' }, settings: false });
  const popup = await context.newPage();
  try {
    await popup.goto('chrome-extension://' + id + '/popup.html');
    await popup.getByRole('switch', { name: 'Prime Video' }).check();
    await lines(page, ['es line 1', 'fr line 1']);
    await popup.getByRole('button', { name: 'Swap lines' }).click();
    await lines(page, ['fr line 1', 'es line 1']);
    assert.equal(await popup.getByLabel('Learning language · line 1').inputValue(), 'fr');
    await popup.getByRole('switch', { name: 'Prime Video' }).uncheck();
    await lines(page, ['', '']);
  } finally {
    await popup.close();
    await page.close();
  }
});

const time = (page) => page.locator('video[src]').evaluate((v) => v.currentTime);

test('shortcuts move between lines, cycle visibility and switch off, but not while typing', async () => {
  const page = await load('prime', undefined, {
    prefs: { 'enabled.prime': true, 'lang.first': 'fr', 'lang.second': 'en' },
    settings: false
  });
  try {
    await lines(page, ['fr line 1', 'en line 1']);
    await page.mouse.click(900, 600);
    await page.keyboard.press('d');
    await lines(page, ['fr line 2', 'en line 2']);
    assert.ok(Math.abs((await time(page)) - 10.01) < 0.05);
    await page.keyboard.press('a');
    await lines(page, ['fr line 1', 'en line 1']);
    await seek(page, 5);
    await page.keyboard.press('r');
    assert.ok((await time(page)) < 0.1);
    await page.keyboard.press('1');
    assert.equal(await page.locator('#intertitles-controls').getAttribute('data-first'), 'blur');

    await page.evaluate(() => {
      const input = document.createElement('input');
      input.id = 'search';
      document.body.append(input);
    });
    await page.locator('#search').focus();
    await page.keyboard.press('d');
    assert.equal(await page.locator('#search').inputValue(), 'd');
    assert.ok((await time(page)) < 0.1);
    await page.locator('#search').blur();

    await page.keyboard.press('s');
    await lines(page, ['', '']);
    // While off, keys belong to the player: S does not switch LingoByLine back on.
    await page.keyboard.press('d');
    assert.ok((await time(page)) < 0.1);
    await page.keyboard.press('s');
    await page.waitForTimeout(300);
    assert.equal((await stored(['enabled.prime']))['enabled.prime'], false);
    await page.getByRole('button', { name: 'LingoByLine subtitles' }).click();
    await lines(page, ['fr line 1', 'en line 1']);
    // Shift+key stays with the player (YouTube's Shift+P).
    await page.keyboard.press('Shift+P');
    assert.equal((await stored(['autoPause'])).autoPause, undefined);
  } finally {
    await page.close();
  }
});

test('shortcuts can be rebound, and a taken key moves to the new action', async () => {
  const page = await load('prime', undefined, {
    prefs: { 'enabled.prime': true, 'lang.first': 'fr', 'lang.second': 'en' },
    settings: false
  });
  try {
    await lines(page, ['fr line 1', 'en line 1']);
    await open(page, 'Shortcuts');
    await page.getByRole('button', { name: 'Next line: D' }).click();
    await page.keyboard.press('n');
    await page.getByRole('button', { name: 'Next line: N' }).waitFor();
    await page.getByRole('button', { name: 'Repeat line: R' }).click();
    await page.keyboard.press('a');
    await page.getByText('A moved from previous line, which is now off.').waitFor();
    assert.deepEqual(await stored(['shortcut.next', 'shortcut.repeat', 'shortcut.previous']), {
      'shortcut.next': 'KeyN',
      'shortcut.repeat': 'KeyA',
      'shortcut.previous': ''
    });
    await page.getByRole('button', { name: 'Close settings' }).click();
    await page.keyboard.press('n');
    await lines(page, ['fr line 2', 'en line 2']);
    await open(page, 'Shortcuts');
    await page.getByRole('button', { name: 'Reset shortcuts' }).click();
    await page.getByRole('button', { name: 'Next line: D' }).waitFor();
  } finally {
    await page.close();
  }
});

test('Netflix line navigation seeks through its player and never writes currentTime', async () => {
  const page = await load('netflix', undefined, {
    prefs: { 'enabled.netflix': true, 'lang.first': 'fr', 'lang.second': 'en' },
    settings: false
  });
  try {
    await lines(page, ['fr line 1', 'en line 1']);
    await page.evaluate(() => {
      window.seeks = [];
      window.writes = 0;
      const video = document.querySelector('video');
      const native = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
      Object.defineProperty(video, 'currentTime', {
        get: () => native.get.call(video),
        set: (v) => {
          window.writes++;
          native.set.call(video, v);
        }
      });
      const player = { seek: (ms) => window.seeks.push(ms), getMovieId: () => 999, getTimedTextTrackList: () => [] };
      window.netflix = { appContext: { state: { playerApp: {
        getAPI: () => ({ videoPlayer: { getAllPlayerSessionIds: () => ['s'], getVideoPlayerBySessionId: () => player } }),
        getState: () => ({})
      } } } };
    });
    await page.mouse.click(900, 600);
    await page.keyboard.press('d');
    await page.waitForFunction(() => window.seeks.length === 1);
    assert.deepEqual(await page.evaluate(() => [window.seeks, window.writes]), [[10010], 0]);
  } finally {
    await page.close();
  }
});

test('auto-pause stops at the end of each watched line and resumes with the player', async () => {
  const page = await load('prime', undefined, {
    prefs: { 'enabled.prime': true, 'lang.first': 'fr', 'lang.second': 'en', autoPause: true },
    settings: false
  });
  try {
    await lines(page, ['fr line 1', 'en line 1']);
    await seek(page, 6.5);
    await page.locator('video[src]').evaluate((v) => v.play());
    await page.waitForFunction(() => document.querySelector('video[src]').paused, null, { timeout: 4000 });
    const paused = await time(page);
    assert.ok(paused > 7.6 && paused < 8, String(paused));
    await lines(page, ['fr line 1', 'en line 1']);
    await page.locator('video[src]').evaluate((v) => v.play());
    await lines(page, ['', '']);
    assert.equal(await page.locator('video[src]').evaluate((v) => v.paused), false);
    // A manual pause after the player resumed is the user's: repeating a line keeps it paused.
    await page.locator('video[src]').evaluate((v) => v.pause());
    await page.mouse.click(900, 600);
    await page.keyboard.press('r');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('video[src]').evaluate((v) => v.paused), true);
  } finally {
    await page.close();
  }
});

test('the transcript lists both lines, follows the playhead, seeks on click and makes room for subtitles', async () => {
  const page = await load('prime', undefined, {
    prefs: { 'enabled.prime': true, 'lang.first': 'fr', 'lang.second': 'en' },
    settings: false
  });
  try {
    await lines(page, ['fr line 1', 'en line 1']);
    const subsWidth = () => page.locator('.subs').evaluate((e) => e.getBoundingClientRect().width);
    const full = await subsWidth();
    await page.mouse.click(900, 600);
    await page.keyboard.press('q');
    const transcript = page.getByRole('region', { name: 'Transcript' });
    await transcript.waitFor();
    const rows = transcript.getByRole('button', { name: /line/ });
    await page.waitForFunction(
      () => document.querySelector('#intertitles-controls').shadowRoot.querySelectorAll('.transcript li').length === 2
    );
    assert.deepEqual(await rows.allTextContents(), ['0:00fr line 1en line 1', '0:10fr line 2en line 2']);
    assert.equal(await rows.first().getAttribute('aria-current'), 'true');
    assert.ok((await subsWidth()) < full - 100);

    await rows.last().click();
    await lines(page, ['fr line 2', 'en line 2']);
    await page.waitForFunction(
      () =>
        document.querySelector('#intertitles-controls').shadowRoot.querySelectorAll('.transcript li button')[1]
          .getAttribute('aria-current') === 'true'
    );

    // A narrow player gets a bottom sheet instead of a side panel.
    await page.locator('video[src]').evaluate((v) => {
      v.style.width = '480px';
      v.style.height = '270px';
    });
    await page.waitForFunction(() => {
      const panel = document.querySelector('#intertitles-controls').shadowRoot.querySelector('.transcript');
      const video = document.querySelector('video[src]').getBoundingClientRect();
      const box = panel.getBoundingClientRect();
      return box.top > video.top + video.height / 3 && box.width > video.width - 20;
    });
    await transcript.getByRole('button', { name: 'Close transcript' }).click();
    await transcript.waitFor({ state: 'hidden' });
    assert.equal((await stored(['transcript.open']))['transcript.open'], false);
  } finally {
    await page.close();
  }
});

test('Show subtitles keeps the manual pick when the service is on without default languages', async () => {
  const page = await load('prime', undefined, { prefs: { 'enabled.prime': true } });
  try {
    await page.getByLabel('First line', { exact: true }).selectOption({ label: 'Español' });
    await page.getByLabel('Second line', { exact: true }).selectOption({ label: 'English' });
    await page.getByRole('button', { name: 'Show subtitles' }).click();
    await lines(page, ['es line 1', 'en line 1']);
    await page.waitForTimeout(1500);
    await lines(page, ['es line 1', 'en line 1']);
    assert.equal(await dialogVisible(page), false);
    assert.equal((await stored(['lang.first']))['lang.first'], 'es');
  } finally {
    await page.close();
  }
});

test('the toggle appears only in the player, and subtitles restart when the player swaps its video', async () => {
  const { files, script } = fixture('netflix');
  const page = await load(
    'netflix',
    { files, script: "history.replaceState({}, '', '/browse');" + script },
    { prefs: { 'enabled.netflix': true, 'lang.first': 'fr', 'lang.second': 'en' }, settings: false }
  );
  try {
    await page.waitForTimeout(1200);
    assert.equal(await page.getByRole('button', { name: 'LingoByLine menu' }).count(), 0);
    await page.keyboard.press('d');
    await page.evaluate(() => history.pushState({}, '', '/watch/101'));
    await page.evaluate(() => document.dispatchEvent(new Event('intertitles:scan')));
    await lines(page, ['fr line 1', 'en line 1']);
    await page.getByRole('button', { name: 'LingoByLine menu' }).waitFor();

    await page.evaluate(() => {
      const old = document.querySelector('video');
      const next = old.cloneNode();
      old.replaceWith(next);
    });
    await page.waitForFunction(() => document.querySelector('video[src]').readyState >= 2);
    await lines(page, ['fr line 1', 'en line 1']);
  } finally {
    await page.close();
  }
});

test('line navigation waits out YouTube ads', async () => {
  const page = await load('youtube', undefined, {
    prefs: { 'enabled.youtube': true, 'lang.first': 'fr', 'lang.second': 'en' },
    settings: false
  });
  try {
    await lines(page, ['fr line 1', 'en line 1']);
    await page.evaluate(() => document.getElementById('movie_player').classList.add('ad-showing'));
    await page.mouse.click(900, 600);
    await page.keyboard.press('d');
    await page.waitForTimeout(200);
    assert.ok((await time(page)) < 0.1);
    await page.evaluate(() => document.getElementById('movie_player').classList.remove('ad-showing'));
    await page.keyboard.press('d');
    await lines(page, ['fr line 2', 'en line 2']);
  } finally {
    await page.close();
  }
});

test('the quick menu stays usable when the control bar hides', async () => {
  const yt = fixture('youtube');
  yt.script += `
    const c = document.createElement('div'); c.className = 'ytp-right-controls';
    c.innerHTML = '<button class="ytp-subtitles-button" style="width:48px;height:40px">CC</button>';
    document.getElementById('movie_player').append(c);
  `;
  const page = await load('youtube', yt, { settings: false });
  try {
    await page.waitForFunction(
      () => document.querySelector('.ytp-subtitles-button')?.previousElementSibling?.id === 'intertitles-toggle'
    );
    await page.getByRole('button', { name: 'LingoByLine menu' }).click();
    const menu = page.getByRole('dialog', { name: 'LingoByLine quick menu' });
    await menu.waitFor();
    await page.evaluate(() => document.querySelector('.ytp-right-controls').remove());
    await page.waitForTimeout(1300);
    assert.equal(await menu.isVisible(), true);
    await page.getByRole('radio', { name: 'Line 2 hide' }).check();
    assert.equal((await stored(['visibility.second']))['visibility.second'], 'hide');
  } finally {
    await page.close();
  }
});

test('Amazon gets the toggle and automatic subtitles once its Prime player holds the video', async () => {
  const origin = 'https://www.amazon.com';
  const { files, script } = fixture('prime');
  files['/GetVodPlaybackResources'] = files['/GetVodPlaybackResources'].replaceAll('https://www.primevideo.com', origin);
  const page = await load(
    'prime',
    {
      files,
      script:
        "const c=document.createElement('div');c.id='shell';const v=document.querySelector('video');v.before(c);c.append(v);" +
        script
    },
    {
      prefs: { 'enabled.prime': true, 'lang.first': 'fr', 'lang.second': 'en' },
      settings: false,
      url: origin + '/gp/video/detail/title'
    }
  );
  try {
    // A product or trailer video outside the Prime player gets nothing.
    await page.waitForTimeout(1200);
    assert.equal(await page.getByRole('button', { name: 'LingoByLine menu' }).count(), 0);
    await page.evaluate(() => (document.getElementById('shell').className = 'webPlayerSDKContainer'));
    await lines(page, ['fr line 1', 'en line 1']);
    await page.getByRole('button', { name: 'LingoByLine menu' }).waitFor();
  } finally {
    await page.close();
  }
});

test('moving to the next line does not auto-pause for the line just left', async () => {
  const { files, script } = fixture('prime');
  for (const lang of Object.keys(tracks))
    files['/' + lang + '.vtt'] =
      'WEBVTT\n\n00:00:00.000 --> 00:00:08.000\n' + lang + ' line 1\n\n00:00:08.000 --> 00:00:16.000\n' + lang + ' line 2\n';
  const page = await load(
    'prime',
    { files, script },
    { prefs: { 'enabled.prime': true, 'lang.first': 'fr', 'lang.second': 'en', autoPause: true }, settings: false }
  );
  try {
    await lines(page, ['fr line 1', 'en line 1']);
    await seek(page, 4);
    await page.locator('video[src]').evaluate((v) => v.play());
    await page.waitForFunction(() => document.querySelector('video[src]').currentTime > 4.6);
    await page.mouse.click(900, 600);
    await page.keyboard.press('d');
    await lines(page, ['fr line 2', 'en line 2']);
    await page.waitForFunction(() => document.querySelector('video[src]').currentTime > 9, null, { timeout: 4000 });
    assert.equal(await page.locator('video[src]').evaluate((v) => v.paused), false);
  } finally {
    await page.close();
  }
});

test('a failed manual start keeps its error instead of starting the default languages', async () => {
  const page = await load('prime');
  try {
    const evaluate = await playerWorld(page);
    await evaluate(`globalThis.Translator = {
      availability: async () => 'available',
      create: async () => { throw new Error('Download failed'); }
    }`);
    await page.getByText('Advanced translation', { exact: true }).click();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Show subtitles' }).click();
    const fallback = page.getByRole('button', { name: 'Use provider tracks' });
    await fallback.waitFor();
    assert.equal((await stored(['enabled.prime']))['enabled.prime'], true);
    // The watcher runs every second. It must leave the failed manual choice alone.
    await page.waitForTimeout(1500);
    assert.equal(await fallback.isVisible(), true);
    await lines(page, ['', '']);
  } finally {
    await page.close();
  }
});

test('the Disney+ control search never mistakes the LingoByLine overlay for the player bar', async () => {
  const { files, script } = fixture('disney');
  const page = await load(
    'disney',
    {
      files,
      script:
        "const c=document.createElement('div');c.setAttribute('role','dialog');const v=document.querySelector('video');v.before(c);c.append(v);" +
        script
    },
    { settings: false }
  );
  try {
    const floating = () =>
      page.evaluate(() =>
        Boolean(document.querySelector('#intertitles-controls').shadowRoot.querySelector('.float > #intertitles-toggle'))
      );
    await page.getByRole('button', { name: 'LingoByLine menu' }).waitFor();
    // The overlay sits inside the modal player, within reach of the control search.
    await page.waitForFunction(
      () => document.querySelector('#intertitles-controls').parentElement.getAttribute('role') === 'dialog'
    );
    await open(page, 'General');
    await page.waitForTimeout(1300);
    assert.equal(await floating(), true);
    await page.getByRole('button', { name: 'Done' }).click();
    await page.waitForTimeout(1300);
    assert.equal(await floating(), true);
  } finally {
    await page.close();
  }
});

test('the transcript fills line 2 for rows far down a list of uneven rows', async () => {
  const { files, script } = fixture('prime');
  const stamp = (i) => '00:00:' + (i * 0.08).toFixed(3).padStart(6, '0');
  for (const lang of Object.keys(tracks))
    files['/' + lang + '.vtt'] =
      'WEBVTT\n\n' +
      Array.from(
        { length: 240 },
        (_, i) => stamp(i) + ' --> ' + stamp(i + 1) + '\n' + lang + ' ' + i + (lang === 'fr' && i ? ' mot'.repeat(30) : '')
      ).join('\n\n') +
      '\n';
  const page = await load(
    'prime',
    { files, script },
    { prefs: { 'enabled.prime': true, 'lang.first': 'fr', 'lang.second': 'en', 'transcript.open': true }, settings: false }
  );
  try {
    await lines(page, ['fr 0', 'en 0']);
    await seek(page, 15.06);
    await page.waitForFunction(
      () =>
        document
          .querySelector('#intertitles-controls')
          .shadowRoot.querySelector('.transcript [aria-current="true"] .t2')?.textContent === 'en 188'
    );
  } finally {
    await page.close();
  }
});
