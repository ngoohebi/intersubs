import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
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

test('the fetch observer passes extension resources through and skips extension responses', async () => {
  const extensionURL = 'chrome-extension://example/_locales/en/messages.json';
  let inspected = false;
  const response = {
    ok: true,
    url: extensionURL,
    get headers() {
      inspected = true;
      return new Headers();
    }
  };
  const original = Promise.resolve(response);
  const window = { fetch: () => original };
  const source = await readFile(new URL('../extension/observe.js', import.meta.url), 'utf8');
  runInNewContext(source, {
    window,
    location: new URL(serviceURL.prime),
    URL,
    Request,
    document: { addEventListener() {} },
    XMLHttpRequest: class { open() {} }
  });

  for (const input of [extensionURL, new URL(extensionURL), new Request(extensionURL)]) {
    assert.equal(window.fetch(input), original);
  }
  assert.equal(await window.fetch('/redirect'), response);
  assert.equal(inspected, false);
});

test('Taigi track names are replaced whole in any browser language, and untagged tracks name no language', async () => {
  const formats = (await readFile(new URL('../extension/formats.js', import.meta.url), 'utf8')) + ';globalThis.F = IntertitleFormats;';
  for (const language of ['en', 'de', 'zh-TW', 'ja', 'fr', 'es', 'ko']) {
    const world = { navigator: { language }, Intl, TextDecoder, URL };
    runInNewContext(formats, world);
    const local = (code) => new Intl.DisplayNames([language], { type: 'language' }).of(code);
    for (const [code, label, expected] of [
      ['nan-TW', 'Min Nan Chinese (Taiwan)', 'Taigi'],
      ['nan-TW', 'Min Nan Chinese (Taiwan) - POJ', 'Taigi - POJ'],
      ['nan', '閩南語 (台灣)', 'Taigi'],
      ['nan', '閩南語（台灣）', 'Taigi'],
      ['nan-TW', local('nan-TW'), 'Taigi'],
      ['nan', local('nan') + ' - POJ', 'Taigi - POJ'],
      ['nan-TW', '台語漢字', '台語漢字'],
      ['zh-TW', 'Chinese (Taiwan)', 'Chinese (Taiwan)']
    ])
      assert.equal(world.F.trackName(code, label), expected, language + ': ' + label);
  }

  const prefs = (await readFile(new URL('../extension/prefs.js', import.meta.url), 'utf8')) + ';globalThis.P = IntertitlePrefs;';
  const world = {
    navigator: { language: 'en' },
    Intl,
    chrome: { storage: { local: { get: async () => ({}), set: async () => {}, onChanged: { addListener() {} } } } }
  };
  runInNewContext(prefs, world);
  // DASH gives a track without a language the code und. It is not a language to save or to match.
  for (const code of ['und', 'zxx', 'mul', 'mis', 'und-Latn']) assert.equal(world.P.normalize(code), '', code);
  assert.deepEqual(['en-US', 'zh-TW', 'nb', 'nan-Latn'].map(world.P.normalize), ['en', 'zh-Hant', 'no', 'nan']);
});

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
async function open(page, tab = 'This video') {
  await page.bringToFront();
  const settings = page.getByRole('dialog', { name: 'LingoByLine settings' });
  if (!(await settings.isVisible())) {
    await page.getByRole('button', { name: 'LingoByLine options' }).click();
    await settings.waitFor();
  }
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
  'shortcuts.enabled',
  'words.enabled',
  'words.language',
  'onboarding.done',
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
  // The first-run card has its own test. Elsewhere it would cover the video.
  await setPrefs({ 'onboarding.done': true, ...(settings ? { ['enabled.' + service]: true } : {}), ...prefs });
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
      const first = page.getByRole('combobox', { name: 'Line 1', exact: true }),
        second = page.getByRole('combobox', { name: 'Line 2', exact: true });
      assert.deepEqual(await first.locator('option').allTextContents(), Object.values(tracks));
      await first.selectOption({ label: 'Español' });
      await second.selectOption({ label: 'Français' });
      await page.getByRole('button', { name: 'Apply to this video' }).click();
      await lines(page, ['es line 1', 'fr line 1']);
      await seek(page, 12);
      await lines(page, ['es line 2', 'fr line 2']);
      await seek(page, 9);
      await lines(page, ['', '']);
      await seek(page, 2);
      await lines(page, ['es line 1', 'fr line 1']);
      await page.getByRole('button', { name: 'Close settings' }).click();
      await page.getByRole('button', { name: 'LingoByLine', exact: true }).click();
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
    await page.getByRole('tab', { name: 'This video' }).click();
    const first = page.locator('.subs .line').first();
    const second = page.locator('.subs .line').last();
    await page.getByRole('button', { name: 'Apply to this video' }).click();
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
    const tracksTab = page.getByRole('tab', { name: 'This video' });
    const firstSize = page.getByLabel('First line size');
    const firstColor = page.getByLabel('First line color');
    const preview = page.locator('.preview .cue').first();
    const overlay = page.locator('.subs .line').first();

    await tracksTab.press('ArrowRight');
    await page.getByRole('tab', { name: 'General' }).press('ArrowRight');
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
    await page.getByRole('button', { name: 'Apply to this video' }).click();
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
        getComputedStyle(root.querySelector('.subs .line:first-child')).color === 'rgb(248, 239, 233)' &&
        getComputedStyle(root.querySelector('.subs .line:nth-child(2)')).color === 'rgb(198, 223, 181)';
    });
    await appearance.press('Escape');
    assert.equal(await page.getByRole('dialog', { name: 'LingoByLine settings' }).isVisible(), false);
  } finally {
    await other?.close();
    await page.close();
  }
});

test('the appearance sample keeps the frame proportions while the video is partly off screen', async () => {
  const page = await load('netflix');
  try {
    await page.getByRole('tab', { name: 'Appearance' }).click();
    const sample = () =>
      page.locator('.preview .cue').first().evaluate((el) => {
        const frame = el.closest('.preview').clientHeight;
        return Math.round((parseFloat(getComputedStyle(el).fontSize) / frame) * 1000) / 10;
      });
    // 720 x 405 video: 19.44px text on a 405px frame.
    await page.waitForFunction(() => document.querySelector('#intertitles-controls').style.getPropertyValue('--preview-font-ratio'));
    assert.equal(await sample(), 4.8);
    // Only a strip of the video stays on screen, as on a scrolled page or an unstarted YouTube video.
    await page.locator('video[src]').evaluate((v) => (v.style.marginTop = '-350px'));
    await page.waitForTimeout(400);
    assert.equal(await sample(), 4.8);
  } finally {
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
    await page.getByRole('tab', { name: 'This video' }).click();
    await page.getByRole('button', { name: 'Apply to this video' }).click();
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

test('Line 2 translation handles unavailable Chrome translation and discards late translations', async () => {
  const page = await load('prime');
  try {
    // Only the translation model is substituted. The extension, controls, network and video clock are real.
    const evaluate = await playerWorld(page);
    await evaluate('globalThis.Translator = undefined');
    const translate = page.getByRole('combobox', { name: 'Line 2', exact: true });
    const show = page.getByRole('button', { name: 'Apply to this video' });
    await translate.selectOption({ label: 'Translate with Chrome…' });
    await page.getByText('Chrome’s built-in Translator is unavailable here.', { exact: false }).waitFor();
    assert.equal(await show.isDisabled(), true);
    await page.getByRole('button', { name: 'Use provider tracks' }).click();
    assert.notEqual(await translate.inputValue(), ':translate');
    assert.equal(await page.getByRole('combobox', { name: 'Line 2', exact: true }).isVisible(), true);
    assert.equal(await show.isEnabled(), true);

    await evaluate(`
      globalThis.Translator={availability:async ({sourceLanguage,targetLanguage})=>sourceLanguage==='es' && targetLanguage==='ja'?'available':'unavailable',
        create:async p=>({destroy(){},translate:async text=>{await new Promise(r=>setTimeout(r,480));return p.sourceLanguage+'>'+p.targetLanguage+' '+text;}})}
    `);
    await translate.selectOption({ label: 'Translate with Chrome…' });
    await page.getByText('Chrome has no available target for this source on this device.').waitFor();
    assert.equal(await show.isDisabled(), true);
    await page.getByLabel('Translate from').selectOption({ label: 'Español' });
    const target = page.getByLabel('Translate into');
    await page.waitForFunction(
      () =>
        document.querySelector('#intertitles-controls').shadowRoot.querySelector('#input-translate-into').value ===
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
    await page.getByRole('combobox', { name: 'Line 2', exact: true }).selectOption({ label: 'Translate with Chrome…' });
    const show = page.getByRole('button', { name: 'Apply to this video' });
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
    assert.equal(await page.getByRole('combobox', { name: 'Line 2', exact: true }).isVisible(), true);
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
    await page.getByRole('combobox', { name: 'Line 2', exact: true }).selectOption({ label: 'Translate with Chrome…' });
    await page.getByRole('button', { name: 'Apply to this video' }).click();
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

test('a short finished subtitle playlist is translated in one request, including cues beyond the playhead', async () => {
  const disney = fixture('disney');
  disney.files['/es-2.vtt'] = disney.files['/es-2.vtt'].replace('es line 2', 'es line 1');
  const page = await load('disney', disney);
  try {
    const evaluate = await playerWorld(page);
    await evaluate(`
      globalThis.requests = [];
      globalThis.Translator = {
        availability: async () => 'available',
        create: async () => ({
          destroy() {},
          translate: async text => {
            requests.push(text);
            return '⟦1⟧ first translation ⟦2⟧ second translation';
          }
        })
      };
    `);
    await seek(page, 9);
    await page.getByRole('combobox', { name: 'Line 2', exact: true }).selectOption({ label: 'Translate with Chrome…' });
    await page.getByLabel('Translate from').selectOption({ label: 'Español' });
    await page.getByRole('button', { name: 'Apply to this video' }).click();
    await page.waitForFunction(() => document.documentElement.classList.contains('intertitles-active'));
    await lines(page, ['', '']);
    // A line that plays before the track is done would be translated on its own.
    await page.getByText('Translating the subtitle track…').waitFor({ state: 'hidden' });
    await seek(page, 12);
    await lines(page, ['en line 2', 'second translation']);
    await seek(page, 2);
    await lines(page, ['en line 1', 'first translation']);
    assert.deepEqual(JSON.parse(await evaluate('JSON.stringify(requests)')), ['⟦1⟧ es line 1\n⟦2⟧ es line 1']);
  } finally {
    await page.close();
  }
});

test('a long track is translated in batches from the playhead, and lines play translated meanwhile', async () => {
  const prime = fixture('prime');
  const stamp = (t) => '00:00:' + t.toFixed(3).padStart(6, '0');
  // 100 cues of 0.18 s. One request holds 40 of them.
  const cues = (word) =>
    'WEBVTT\n\n' +
    Array.from({ length: 100 }, (_, i) => stamp(i * 0.18) + ' --> ' + stamp(i * 0.18 + 0.18) + '\n' + word + ' ' + (i + 1)).join('\n\n') +
    '\n';
  prime.files['/en.vtt'] = cues('cue');
  prime.files['/es.vtt'] = cues('cue');
  const page = await load('prime', prime);
  try {
    const evaluate = await playerWorld(page);
    await evaluate(`
      globalThis.requests = [];
      globalThis.release = [];
      globalThis.Translator = {
        availability: async () => 'available',
        create: async () => ({
          destroy() {},
          translate: async (text) => {
            requests.push(text);
            // Batches wait to be released. A single line answers at once.
            if (text.startsWith('⟦')) await new Promise((resolve) => release.push(resolve));
            return text.replaceAll('cue', 'tr');
          }
        })
      };
    `);
    // Cue 91 plays from 16.2 s.
    await seek(page, 16.29);
    await page.getByRole('combobox', { name: 'Line 2', exact: true }).selectOption({ label: 'Translate with Chrome…' });
    await page.getByRole('button', { name: 'Apply to this video' }).click();
    // The whole track is still waiting, and the line that is playing already has its translation.
    await lines(page, ['cue 91', 'tr 91']);
    const requests = async () => JSON.parse(await evaluate('JSON.stringify(requests)'));
    const batches = async () => (await requests()).filter((text) => text.startsWith('⟦'));
    assert.deepEqual((await requests()).filter((text) => !text.startsWith('⟦')), ['cue 91']);
    // The batch around the playhead goes first, then the rest of the track.
    assert.equal((await batches()).length, 1);
    assert.ok((await batches())[0].startsWith('⟦1⟧ cue 81\n'));
    assert.equal((await batches())[0].split('\n').length, 20);
    for (let i = 0; i < 3; i++) {
      for (let tries = 0; !(await evaluate('release.length > ' + i)); tries++) {
        assert.ok(tries < 60, 'batch ' + (i + 1) + ' was not requested');
        await page.waitForTimeout(50);
      }
      await evaluate('release[' + i + ']()');
    }
    await page.getByText('Translating the subtitle track…').waitFor({ state: 'hidden' });
    assert.deepEqual((await batches()).map((text) => [text.split('\n')[0], text.split('\n').length]), [
      ['⟦1⟧ cue 81', 20],
      ['⟦1⟧ cue 1', 40],
      ['⟦1⟧ cue 41', 40]
    ]);
    // Lines from the finished track need no request of their own.
    await seek(page, 1.9);
    await lines(page, ['cue 11', 'tr 11']);
    assert.equal((await requests()).length, 4);
  } finally {
    await page.close();
  }
});

test('a track that fails after its translation stopped offers Rescan', async () => {
  const disney = fixture('disney');
  delete disney.files['/en-2.vtt'];
  const page = await load('disney', disney);
  try {
    const evaluate = await playerWorld(page);
    await evaluate(`globalThis.Translator = {
      availability: async () => 'available',
      create: async () => ({ destroy() {}, translate: async () => { throw Error('Session ended'); } })
    }`);
    await page.getByRole('combobox', { name: 'Line 2', exact: true }).selectOption({ label: 'Translate with Chrome…' });
    await page.getByLabel('Translate from').selectOption({ label: 'Español' });
    await page.getByRole('button', { name: 'Apply to this video' }).click();
    await page.getByRole('button', { name: 'Use provider tracks' }).waitFor();
    await lines(page, ['en line 1', '']);
    assert.equal(await page.getByRole('button', { name: 'Rescan' }).isVisible(), false);
    // Line 1's next segment cannot be loaded. That is a track problem, not a translation one.
    await seek(page, 12);
    await page.getByRole('button', { name: 'Rescan' }).waitFor();
    await lines(page, ['', '']);
  } finally {
    await page.close();
  }
});

test('a failed translation stops requesting segments from its live source track', async () => {
  const disney = fixture('disney');
  disney.files['/es.m3u8'] = disney.files['/es.m3u8'].replace('#EXT-X-ENDLIST', '');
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
    await page.getByRole('combobox', { name: 'Line 2', exact: true }).selectOption({ label: 'Translate with Chrome…' });
    await page.getByLabel('Translate from').selectOption({ label: 'Español' });
    await page.getByRole('button', { name: 'Apply to this video' }).click();
    await page.getByRole('button', { name: 'Use provider tracks' }).waitFor();
    await lines(page, ['en line 1', '']);
    await seek(page, 12);
    await lines(page, ['en line 2', '']);
    assert.equal(requestedSecondSegment, false);
    assert.ok(await page.getByRole('button', { name: 'Use defaults' }).isVisible());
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
    await page.getByRole('button', { name: 'Apply to this video' }).click();
    await lines(page, ['en line 1', 'fr line 1']);
    assert.equal(await page.locator('body').getAttribute('data-active'), 'off');
  } finally {
    await page.close();
  }
});

test('native tracks keep a custom pair on the next title and restore their modes with the defaults', async () => {
  const page = await load('disney', {
    files: {},
    script: `
    const v=document.querySelector('video'); for(const lang of ['en','es']){const t=v.addTextTrack('subtitles',lang,lang);
    t.addCue(new VTTCue(0,8,lang));t.mode=lang==='en'?'showing':'disabled';}
  `
  }, { prefs: { 'lang.first': 'ja', 'lang.second': 'ko' } });
  try {
    await page.getByRole('button', { name: 'Apply to this video' }).click();
    await lines(page, ['en', 'es']);
    // The next title has the same two languages, so the pair goes with it.
    await page.evaluate(() => history.pushState({}, '', '/play/next'));
    await page.getByText('Custom, kept from earlier in this tab').waitFor();
    await lines(page, ['en', 'es']);
    // The defaults match nothing here: the pair is dropped and the player's own tracks return.
    await page.getByRole('button', { name: 'Use defaults' }).click();
    await page.getByText('Following defaults').waitFor();
    await lines(page, ['', '']);
    assert.deepEqual(await page.locator('video').evaluate((v) => [...v.textTracks].map((t) => t.mode)), [
      'showing',
      'disabled'
    ]);
    await page.evaluate(() => history.pushState({}, '', '/play/third'));
    await page.waitForTimeout(1500);
    await lines(page, ['', '']);
    await page.getByText('Following defaults').waitFor();
  } finally {
    await page.close();
  }
});

test('a custom pick on native tracks is found again when the player replaces its video', async () => {
  const page = await load('disney', {
    files: {},
    script: `
    window.addTracks = (v) => { for (const lang of ['en','es']) { const t = v.addTextTrack('subtitles', lang, lang);
      t.addCue(new VTTCue(0, 8, lang)); t.mode = 'disabled'; } };
    addTracks(document.querySelector('video'));
  `
  }, { prefs: { 'lang.first': 'ja', 'lang.second': 'ko' } });
  try {
    const first = page.getByRole('combobox', { name: 'Line 1', exact: true });
    await first.selectOption({ label: 'es' });
    await page.getByRole('combobox', { name: 'Line 2', exact: true }).selectOption({ label: 'en' });
    await page.getByRole('button', { name: 'Apply to this video' }).click();
    await lines(page, ['es', 'en']);
    // The new video brings new track objects, which get new ids.
    await page.evaluate(() => {
      const old = document.querySelector('video');
      const next = old.cloneNode();
      old.replaceWith(next);
      addTracks(next);
    });
    await page.waitForFunction(() => document.querySelector('video[src]').readyState >= 2);
    await page.waitForFunction(() => [...document.querySelector('video').textTracks].every((t) => t.mode === 'hidden'));
    await lines(page, ['es', 'en']);
    await page.getByText('Custom for this video').waitFor();
    assert.equal(await first.locator('option:checked').textContent(), 'es');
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
    assert.equal(await page.getByRole('button', { name: 'LingoByLine options' }).count(), 0);
    await openFromExtension(page);
    await page.getByRole('button', { name: 'Turn on', exact: true }).click();
    await page.getByRole('button', { name: 'Apply to this video' }).click();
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
    await page.getByRole('button', { name: 'Apply to this video' }).click();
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
    await page.getByRole('button', { name: 'Apply to this video' }).click();
    await lines(page, ['en line 1', 'fr line 1']);
    await page.evaluate(() => fetch('/next/playerChromeResources?entityId=next').then((r) => r.json()));
    await lines(page, ['', '']);
    await open(page);
    assert.deepEqual(await page.getByRole('combobox', { name: 'Line 1', exact: true }).locator('option').allTextContents(), [
      'No tracks found'
    ]);
    assert.equal(await page.getByRole('button', { name: 'Apply to this video' }).isDisabled(), true);
    await page.getByRole('button', { name: 'Rescan' }).waitFor();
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
    const first = page.getByRole('combobox', { name: 'Line 1', exact: true });
    const second = page.getByRole('combobox', { name: 'Line 2', exact: true });
    assert.deepEqual(await first.locator('option').allTextContents(), [
      'Français',
      'English (auto-generated)',
      '日本語 · Auto'
    ]);
    // On for YouTube with no languages chosen: nothing to show, so YouTube's own captions stay.
    assert.equal(
      await page.locator('.ytp-caption-window-container').evaluate((el) => getComputedStyle(el).visibility),
      'visible'
    );
    await second.selectOption({ label: 'English (auto-generated)' });
    await page.getByRole('button', { name: 'Apply to this video' }).click();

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
    await page.getByRole('button', { name: 'Apply to this video' }).click();
    await lines(page, ['Bonjour\nÀ tous', 'こんにちは']);

    await page.getByRole('button', { name: 'Close settings' }).click();
    await page.getByRole('button', { name: 'LingoByLine', exact: true }).click();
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
    await page.getByRole('button', { name: 'Apply to this video' }).click();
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

    await setPrefs({ 'lang.first': 'es', 'lang.second': 'en' }, false);
    await lines(page, ['en line 1', 'fr line 1']);
    await page.evaluate(async () => {
      const next = fetch('/youtubei/v1/player');
      document.dispatchEvent(new Event('intertitles:scan'));
      history.pushState({}, '', '/watch?v=202');
      window.dispatchEvent(new Event('yt-navigate-finish'));
      await (await next).json();
    });
    await lines(page, ['next es', 'next en']);
    await page.getByText('Following defaults').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Use defaults' }).isVisible(), false);
    const first = page.getByRole('combobox', { name: 'Line 1', exact: true });
    assert.deepEqual(await first.locator('option').allTextContents(), ['English', 'Español']);
    assert.equal(await first.locator('option:checked').textContent(), 'Español');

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
    await page.getByRole('button', { name: 'Apply to this video' }).click();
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
    const toggle = page.getByRole('button', { name: 'LingoByLine', exact: true });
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

test('current-video changes require explicit enablement and can be saved as defaults', async () => {
  const page = await load('disney', undefined, { prefs: { 'enabled.disney': false } });
  try {
    const first = page.getByRole('combobox', { name: 'Line 1', exact: true });
    const second = page.getByRole('combobox', { name: 'Line 2', exact: true });
    const apply = page.getByRole('button', { name: 'Apply to this video' });
    await page.getByRole('tab', { name: 'This video', selected: true }).waitFor();
    assert.equal(await apply.isDisabled(), true);
    await first.selectOption({ label: 'Español' });
    await second.selectOption({ label: 'English' });
    assert.equal(await apply.isDisabled(), true);
    assert.deepEqual(await stored(['enabled.disney', 'lang.first', 'lang.second']), { 'enabled.disney': false });

    await page.getByRole('button', { name: 'Turn on', exact: true }).click();
    await apply.click();
    await lines(page, ['es line 1', 'en line 1']);
    await page.getByText('Custom for this video').waitFor();
    await page.getByText('Español · Disney+ subtitles').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Rescan' }).isVisible(), false);
    assert.deepEqual(await stored(['enabled.disney', 'lang.first', 'lang.second']), { 'enabled.disney': true });

    await page.getByRole('button', { name: 'Save languages as defaults' }).click();
    await page.getByText('Default languages saved.').waitFor();
    assert.deepEqual(await stored(['lang.first', 'lang.second']), { 'lang.first': 'es', 'lang.second': 'en' });
    await page.getByRole('tab', { name: 'General' }).click();
    assert.equal(await page.getByLabel('Learning language · line 1').inputValue(), 'es');
    await page.getByRole('button', { name: 'Swap lines' }).click();
    await lines(page, ['es line 1', 'en line 1']);
    const note = page.getByText('This video uses a custom selection and ignores these languages.');
    await note.waitFor();
    await page.getByRole('button', { name: 'Close settings' }).click();
    await open(page);
    assert.equal(await first.locator('option:checked').textContent(), 'Español');
    await page.getByRole('button', { name: 'Use defaults' }).click();
    // The button hides itself and Line 1 is loading. Focus stays inside the dialog.
    assert.ok(
      await page.locator('#intertitles-controls').evaluate((el) => el.shadowRoot.querySelector('.panel').contains(el.shadowRoot.activeElement))
    );
    await lines(page, ['en line 1', 'es line 1']);
    await page.getByText('Following defaults').waitFor();
    assert.equal(await first.locator('option:checked').textContent(), 'English');

    // One line can be saved as the default too.
    await second.selectOption({ label: 'None' });
    await apply.click();
    await lines(page, ['en line 1', '']);
    await page.getByRole('button', { name: 'Save languages as defaults' }).click();
    await page.getByText('Default languages saved.').waitFor();
    assert.deepEqual(await stored(['lang.first', 'lang.second']), { 'lang.first': 'en', 'lang.second': '' });
    await page.getByRole('tab', { name: 'General' }).click();
    assert.equal(await page.getByLabel('Native language · line 2').locator('option:checked').textContent(), 'None');
    assert.equal(await page.getByRole('button', { name: 'Swap lines' }).isDisabled(), true);

    // General offers the way back while the video is custom.
    await note.waitFor();
    await page.getByRole('button', { name: 'Use defaults' }).click();
    await note.waitFor({ state: 'hidden' });
    await lines(page, ['en line 1', '']);
    await page.getByRole('tab', { name: 'This video' }).click();
    await page.getByText('Following defaults').waitFor();
  } finally {
    await page.close();
  }
});

test('a custom pair follows its tab across a reload and to later titles that have its languages', async () => {
  const prime = fixture('prime');
  // Titles that load in place, each with its own subtitle files.
  const title = (name, langs) => {
    for (const lang of langs) prime.files['/' + name + '-' + lang + '.vtt'] = vtt(name + ' ' + lang);
    prime.files['/' + name + '/playerChromeResources'] = JSON.stringify({
      resources: {
        playbackResources: {
          subtitleUrls: langs.map((lang) => ({
            languageCode: lang,
            displayName: tracks[lang],
            url: new URL('/' + name + '-' + lang + '.vtt', serviceURL.prime).href
          })),
          forcedNarrativeUrls: []
        }
      }
    });
  };
  title('second', ['en', 'es', 'fr']);
  title('third', ['en', 'fr']);
  title('fourth', ['en', 'es', 'fr']);
  const play = (page, name) =>
    page.evaluate((name) => fetch('/' + name + '/playerChromeResources?entityId=' + name).then((r) => r.json()), name);
  const page = await load('prime', prime, { prefs: { 'lang.first': 'fr', 'lang.second': 'en' } });
  try {
    const apply = page.getByRole('button', { name: 'Apply to this video' });
    await lines(page, ['fr line 1', 'en line 1']);
    await page.getByText('Following defaults').waitFor();
    // The form shows what is playing, so there is nothing to apply.
    assert.equal(await apply.isDisabled(), true);
    await page.getByRole('combobox', { name: 'Line 1', exact: true }).selectOption({ label: 'Español' });
    assert.equal(await apply.isDisabled(), false);
    await apply.click();
    await lines(page, ['es line 1', 'en line 1']);
    await page.getByText('Custom for this video').waitFor();
    assert.equal(await apply.isDisabled(), true);

    await page.reload();
    await lines(page, ['es line 1', 'en line 1']);
    await open(page);
    await page.getByText('Custom, kept from earlier in this tab').waitFor();
    assert.ok(await page.getByRole('button', { name: 'Use defaults' }).isVisible());

    await play(page, 'second');
    await lines(page, ['second es line 1', 'second en line 1']);
    await page.getByText('Custom, kept from earlier in this tab').waitFor();

    // A title without Spanish follows the defaults. The pair returns with the next title that has it.
    await play(page, 'third');
    await lines(page, ['third fr line 1', 'third en line 1']);
    await page.getByText('Following defaults').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Use defaults' }).isVisible(), false);
    await play(page, 'fourth');
    await lines(page, ['fourth es line 1', 'fourth en line 1']);
    await page.getByText('Custom, kept from earlier in this tab').waitFor();

    // Use defaults ends it for this tab, reloads included.
    await page.getByRole('button', { name: 'Use defaults' }).click();
    await lines(page, ['fourth fr line 1', 'fourth en line 1']);
    await page.reload();
    await lines(page, ['fr line 1', 'en line 1']);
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

test('Taigi is a default language, matches nan tracks and is never a translation target', async () => {
  const langs = ['nan-Latn', 'en'];
  const files = {
    '/movie.mpd':
      '<MPD mediaPresentationDuration="PT20S"><Period>' +
      langs
        .map(
          (lang) =>
            '<AdaptationSet lang="' +
            lang +
            '" mimeType="text/vtt"><SegmentTemplate media="$RepresentationID$-$Number$.vtt"><SegmentTimeline><S d="10" r="1"/></SegmentTimeline></SegmentTemplate><Representation id="' +
            lang +
            '"/></AdaptationSet>'
        )
        .join('') +
      '</Period></MPD>'
  };
  for (const lang of langs)
    for (const i of [1, 2]) files['/' + lang + '-' + i + '.vtt'] = 'WEBVTT\n\n00:00:00.000 --> 00:00:08.000\n' + lang + ' line ' + i;
  const script =
    'const xhr=new XMLHttpRequest();xhr.open("GET","/movie.mpd");xhr.responseType="arraybuffer";xhr.send();';
  const page = await load('hbo', { files, script }, {
    prefs: { 'enabled.hbo': true, 'lang.first': 'nan', 'lang.second': 'en' },
    settings: false
  });
  const popup = await context.newPage();
  try {
    await lines(page, ['nan-Latn line 1', 'en line 1']);
    await open(page);
    const line1 = page.getByRole('combobox', { name: 'Line 1', exact: true });
    assert.equal(await line1.locator('option:checked').textContent(), 'Taigi (Latin)');
    await page.getByRole('tab', { name: 'General' }).click();
    assert.equal(await page.getByLabel('Learning language · line 1').locator('option:checked').textContent(), 'Taigi');
    await page.getByRole('button', { name: 'Close settings' }).click();

    // A title without Taigi subtitles shows line 1 alone: Chrome has no Taigi translator.
    await setPrefs({ 'lang.first': 'en', 'lang.second': 'nan' }, false);
    await lines(page, ['en line 1', 'nan-Latn line 1']);
    await page.close();
    const other = await load('prime', undefined, {
      prefs: { 'enabled.prime': true, 'lang.first': 'fr', 'lang.second': 'nan' },
      settings: false
    });
    try {
      await other.getByText('This title has no Taigi subtitles.', { exact: true }).waitFor();
      await lines(other, ['fr line 1', '']);
      await open(other);
      await other.getByRole('combobox', { name: 'Line 2', exact: true }).selectOption(':translate');
      const targets = other.getByRole('combobox', { name: 'Translate into' });
      await targets.locator('option').first().waitFor({ state: 'attached' });
      assert.equal(await targets.locator('option[value="nan"]').count(), 0);
    } finally {
      await other.close();
    }

    // The lists offer Taigi before it is chosen or seen in a title.
    await setPrefs({ 'lang.first': 'fr', 'lang.second': 'en' }, false);
    await popup.goto('chrome-extension://' + id + '/popup.html');
    assert.equal(await popup.getByLabel('Native language · line 2').locator('option[value="nan"]').textContent(), 'Taigi');
  } finally {
    await popup.close();
    await page.close();
  }
});

test('site names for Taigi tracks read Taigi, and the uploader\'s own track names are kept', async () => {
  const names = ['Min Nan Chinese (Taiwan)', 'Min Nan Chinese (Taiwan) - POJ', '閩南語 (台灣)', '台語漢字'];
  const captionTracks = [
    ...names.map((text, i) => ({
      languageCode: i === 2 ? 'nan' : 'nan-TW',
      vssId: '.nan.' + i,
      name: { simpleText: text },
      baseUrl: 'https://www.youtube.com/api/timedtext?v=101&lang=nan-TW&name=' + i
    })),
    { languageCode: 'zh-TW', vssId: '.zh-TW', name: { simpleText: 'Chinese (Taiwan)' }, baseUrl: 'https://www.youtube.com/api/timedtext?v=101&lang=zh-TW' }
  ];
  const script =
    "const p=document.createElement('div');p.id='movie_player';const v=document.querySelector('video');v.before(p);p.append(v);" +
    'window.ytInitialPlayerResponse=' +
    JSON.stringify({ videoDetails: { videoId: '101' }, captions: { playerCaptionsTracklistRenderer: { captionTracks } } }) +
    ';';
  const page = await load('youtube', { files: {}, script });
  try {
    const line1 = page.getByRole('combobox', { name: 'Line 1', exact: true });
    await line1.locator('option').nth(4).waitFor({ state: 'attached' });
    assert.deepEqual(await line1.locator('option').allTextContents(), [
      'Taigi',
      'Taigi - POJ',
      'Taigi',
      '台語漢字',
      'Chinese (Taiwan)'
    ]);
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
    await open(page);
    await page.getByText('Japanese · Chrome translation', { exact: true }).waitFor();
    assert.equal(await page.getByRole('combobox', { name: 'Line 2', exact: true }).inputValue(), ':translate');
    await page.getByRole('button', { name: 'Close settings' }).click();

    await page.getByRole('button', { name: 'LingoByLine', exact: true }).click();
    await lines(page, ['', '']);
    await evaluate(`globalThis.state = 'available'`);
    await setPrefs({ 'enabled.prime': true }, false);
    await lines(page, ['fr line 1', 'ja:fr line 1']);
  } finally {
    await page.close();
  }
});

test('line visibility switches from settings and is stored', async () => {
  const page = await load('prime', undefined, {
    prefs: { 'enabled.prime': true, 'lang.first': 'fr', 'lang.second': 'en', 'visibility.second': 'bogus' },
    settings: false
  });
  try {
    await lines(page, ['fr line 1', 'en line 1']);
    const host = page.locator('#intertitles-controls');
    assert.equal(await host.getAttribute('data-second'), 'show');
    await page.getByRole('button', { name: 'LingoByLine options' }).click();
    await page.getByRole('tab', { name: 'General' }).click();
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
    await page.getByRole('button', { name: 'Done' }).click();
    assert.equal(await page.getByRole('dialog', { name: 'LingoByLine settings' }).isVisible(), false);
  } finally {
    await page.close();
  }
});

test('the toggle sits before the YouTube CC button, shows its state and returns when the bar is rebuilt', async () => {
  const yt = fixture('youtube');
  yt.script += `
    const bar = () => { const chrome = document.createElement('div'); chrome.className = 'ytp-chrome-controls';
      chrome.style.cssText = 'position:relative;width:720px;height:48px';
      const left = document.createElement('div'); left.className = 'ytp-left-controls';
      left.style.cssText = 'display:flex;align-items:center;height:48px';
      left.innerHTML = '<button class="ytp-play-button">Play</button><span class="ytp-time-display">0:00 / 1:00</span>';
      const c = document.createElement('div'); c.className = 'ytp-right-controls';
      c.style.cssText = 'position:absolute;right:0;top:0;display:flex;height:48px';
      c.innerHTML = '<button class="ytp-subtitles-button" style="width:48px;height:48px">CC</button><button class="ytp-settings-button" style="width:48px;height:48px">Gear</button><button class="ytp-fullscreen-button" style="width:48px;height:48px">FS</button>';
      const captionGroup = document.createElement('span'); captionGroup.style.display = 'flex';
      captionGroup.append(c.querySelector('.ytp-subtitles-button'));
      c.prepend(captionGroup);
      chrome.append(left, c); document.getElementById('movie_player').append(chrome); return chrome; };
    window.rebuildBar = () => { document.querySelector('.ytp-chrome-controls').remove(); bar(); };
    bar();
  `;
  const page = await load('youtube', yt, { prefs: { 'lang.first': 'fr', 'lang.second': 'en' }, settings: false });
  try {
    const toggle = page.locator('#intertitles-toggle');
    const main = page.getByRole('button', { name: 'LingoByLine', exact: true });
    const placed = () =>
      page.waitForFunction(
        () => document.querySelector('.ytp-right-controls .ytp-subtitles-button')?.previousElementSibling?.id === 'intertitles-toggle'
      );
    const state = () => toggle.evaluate((el) => el.shadowRoot.querySelector('.group').dataset.state);
    await placed();
    assert.equal(await page.locator('.ytp-left-controls #intertitles-toggle').count(), 0);
    assert.equal(await toggle.getAttribute('data-native'), 'true');
    // Sized from the site's own button, and no taller than the bar.
    const box = await toggle.boundingBox();
    assert.equal(Math.round(box.height), 48);
    assert.equal(await state(), 'off');
    assert.equal(await main.getAttribute('aria-pressed'), 'false');
    assert.equal(await main.getAttribute('title'), 'Turn LingoByLine on');

    await main.click();
    await lines(page, ['fr line 1', 'en line 1']);
    assert.equal(await state(), 'on');
    assert.equal(await main.getAttribute('aria-pressed'), 'true');
    assert.equal(await main.getAttribute('title'), 'Turn LingoByLine off');

    // On with nothing to show: the title has no subtitles in the learning language.
    await setPrefs({ 'lang.first': 'ja' }, false);
    await page.getByText('This title has no Japanese subtitles.').waitFor();
    assert.equal(await state(), 'waiting');
    assert.equal(await main.getAttribute('aria-pressed'), 'true');
    assert.equal(await main.getAttribute('title'), 'LingoByLine is on. This title has no Japanese subtitles.');

    await page.evaluate(() => window.rebuildBar());
    await placed();
    assert.equal(await page.locator('.ytp-right-controls').getByRole('button', { name: 'CC' }).count(), 1);
    await page.getByRole('button', { name: 'LingoByLine options' }).click();
    const options = page.getByRole('dialog', { name: 'LingoByLine options' });
    await options.waitFor();

    // A video with no captions has no CC button. Settings is the next anchor.
    await page.keyboard.press('Escape');
    await options.waitFor({ state: 'hidden' });
    await page.evaluate(() => (document.querySelector('.ytp-subtitles-button').style.display = 'none'));
    await page.waitForFunction(
      () => document.querySelector('.ytp-settings-button')?.previousElementSibling?.id === 'intertitles-toggle'
    );
  } finally {
    await page.close();
  }
});

test('the toggle sits before the Netflix audio and subtitles button, and floats low on the video without a bar', async () => {
  const netflix = fixture('netflix');
  // The player shell holds the video and, later, its control row.
  netflix.script =
    "const shell=document.createElement('div');const held=document.querySelector('video');held.before(shell);shell.append(held);" +
    netflix.script;
  netflix.script += `
    window.addBar = () => { const row = document.createElement('div'); row.id = 'bar';
      row.style.cssText = 'display:flex;align-items:center;width:720px;height:64px';
      row.innerHTML = '<div style="flex:1"></div><div class="slot"><button data-uia="control-audio-subtitle" style="width:64px;height:64px">Audio</button></div><div class="slot"><button data-uia="control-fullscreen-enter" style="width:64px;height:64px">FS</button></div>';
      shell.append(row); };
  `;
  const page = await load('netflix', netflix, { settings: false });
  try {
    // No control bar: the button floats over the lower right of the video.
    const toggle = page.locator('#intertitles-toggle');
    await page.locator('#intertitles-controls .float > #intertitles-toggle').waitFor();
    const video = await page.locator('video[src]').boundingBox();
    const floating = await toggle.boundingBox();
    assert.ok(floating.y > video.y + video.height / 2);
    assert.ok(floating.y + floating.height < video.y + video.height - 60);
    assert.ok(floating.x + floating.width <= video.x + video.width - 11);
    assert.ok(floating.x > video.x + video.width / 2);

    await page.evaluate(() => window.addBar());
    // The button joins the row that holds the site's own buttons, one slot before audio and subtitles.
    await page.waitForFunction(() => {
      const slot = document.querySelector('[data-uia="control-audio-subtitle"]').parentElement;
      return slot.previousElementSibling?.id === 'intertitles-toggle';
    });
    assert.equal(await toggle.getAttribute('data-native'), 'true');
    const docked = await toggle.boundingBox();
    assert.equal(Math.round(docked.height), 56);
    await page.getByRole('button', { name: 'LingoByLine', exact: true }).click();
    assert.equal((await stored(['enabled.netflix']))['enabled.netflix'], true);

    // A small player drops the name and keeps both halves of the button.
    const name = () => toggle.evaluate((el) => getComputedStyle(el.shadowRoot.querySelector('.name')).display);
    assert.notEqual(await name(), 'none');
    await page.locator('video[src]').evaluate((v) => {
      v.style.width = '320px';
      v.style.height = '180px';
    });
    await page.waitForFunction(() => document.querySelector('#intertitles-toggle').hasAttribute('data-brief'));
    assert.equal(await name(), 'none');
    assert.equal(await page.getByRole('button', { name: 'LingoByLine options' }).isVisible(), true);
  } finally {
    await page.close();
  }
});

test('the first-run card sets both languages and turns every site on, and can be dismissed', async () => {
  const page = await load('prime', undefined, { prefs: { 'onboarding.done': false }, settings: false });
  try {
    const card = page.getByRole('dialog', { name: 'Set up LingoByLine' });
    await card.waitFor();
    const start = card.getByRole('button', { name: 'Turn on LingoByLine' });
    assert.equal(await start.isDisabled(), true);
    await card.getByLabel('Learning language').selectOption('fr');
    await card.getByLabel('Native language').selectOption('fr');
    assert.equal(await start.isDisabled(), true);
    await card.getByLabel('Native language').selectOption('en');
    await start.click();
    await lines(page, ['fr line 1', 'en line 1']);
    assert.equal(await card.isVisible(), false);
    assert.deepEqual(await stored([...prefKeys.filter((k) => k.startsWith('enabled.')), 'lang.first', 'lang.second', 'onboarding.done']), {
      'enabled.netflix': true,
      'enabled.prime': true,
      'enabled.hbo': true,
      'enabled.disney': true,
      'enabled.youtube': true,
      'lang.first': 'fr',
      'lang.second': 'en',
      'onboarding.done': true
    });

    await setPrefs({ 'onboarding.done': false });
    await page.reload();
    await card.waitFor();
    await card.getByRole('button', { name: 'Not now' }).click();
    await page.waitForFunction(() => !document.querySelector('#intertitles-controls').shadowRoot.querySelector('.welcome:not([hidden])'));
    assert.deepEqual(await stored(['enabled.prime', 'lang.first', 'onboarding.done']), { 'onboarding.done': true });
  } finally {
    await page.close();
  }
});

test('the first-run card adds the languages of a title whose tracks arrive after it', async () => {
  const prime = fixture('prime');
  prime.files['/yue.vtt'] = vtt('yue');
  prime.files['/GetVodPlaybackResources'] = JSON.stringify({
    timedTextUrls: {
      result: {
        subtitleUrls: ['en', 'yue'].map((lang) => ({
          languageCode: lang,
          displayName: lang,
          url: new URL('/' + lang + '.vtt', serviceURL.prime).href
        }))
      }
    }
  });
  prime.script = 'window.loadTracks = () => ' + prime.script;
  const page = await load('prime', prime, { prefs: { 'onboarding.done': false }, settings: false });
  try {
    const card = page.getByRole('dialog', { name: 'Set up LingoByLine' });
    await card.waitFor();
    const learning = card.getByLabel('Learning language');
    assert.equal(await learning.locator('option[value="yue"]').count(), 0);
    await card.getByLabel('Native language').selectOption('fr');
    await page.evaluate(() => loadTracks());
    await learning.locator('option[value="yue"]').waitFor({ state: 'attached' });
    // What was already chosen on the card stays.
    assert.equal(await card.getByLabel('Native language').inputValue(), 'fr');
    await learning.selectOption('yue');
    await card.getByRole('button', { name: 'Turn on LingoByLine' }).click();
    await lines(page, ['yue line 1', '']);
  } finally {
    await page.close();
  }
});

test('the popup switches services and edits default languages', async () => {
  const page = await load('prime', undefined, { prefs: { 'lang.first': 'es', 'lang.second': 'fr' }, settings: false });
  const popup = await context.newPage();
  try {
    // Opened as a page, the popup has no streaming tab: every site is listed.
    await popup.goto('chrome-extension://' + id + '/popup.html');
    await popup.getByText('Open a supported site').waitFor();
    assert.equal(await popup.getByRole('switch').count(), 5);
    await popup.getByRole('switch', { name: 'Prime Video' }).check();
    await lines(page, ['es line 1', 'fr line 1']);
    await popup.getByRole('button', { name: 'Swap lines' }).click();
    await lines(page, ['fr line 1', 'es line 1']);
    assert.equal(await popup.getByLabel('Learning language · line 1').inputValue(), 'fr');
    await popup.getByRole('switch', { name: 'Prime Video' }).uncheck();
    await lines(page, ['', '']);

    // On a streaming tab the site gets the main switch, and the popup stays open.
    // Clicking the toolbar icon grants the popup the tab's address. A page opened by the test has to be told.
    await popup.addInitScript((url) => {
      chrome.tabs.query = async () => [{ id: 0, url }];
    }, page.url());
    await popup.reload();
    await popup.getByText('Off · Prime Video').waitFor();
    assert.equal(await popup.getByRole('switch').count(), 5);
    assert.equal(await popup.getByRole('heading', { name: 'Other sites' }).count(), 1);
    const here = popup.getByRole('switch', { name: 'LingoByLine on Prime Video' });
    await here.check();
    await lines(page, ['fr line 1', 'es line 1']);
    await popup.getByText('On · Prime Video').waitFor();
    assert.equal((await stored(['enabled.prime']))['enabled.prime'], true);

    // Line 2 can be none: one line by default, with nothing to swap.
    await popup.getByLabel('Native language · line 2').selectOption({ label: 'None' });
    await lines(page, ['fr line 1', '']);
    assert.equal((await stored(['lang.second']))['lang.second'], '');
    assert.equal(await popup.getByRole('button', { name: 'Swap lines' }).isDisabled(), true);
  } finally {
    await popup.close();
    await page.close();
  }
});

const time =(page) => page.locator('video[src]').evaluate((v) => v.currentTime);

test('shortcuts move between lines, cycle visibility and switch off and back on, but not while typing', async () => {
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
    await page.getByText('LingoByLine off · press S to turn it back on').waitFor();
    // While off, the other keys belong to the player.
    await page.keyboard.press('d');
    assert.ok((await time(page)) < 0.1);
    // S undoes a switch-off made on this page.
    await page.keyboard.press('s');
    await lines(page, ['fr line 1', 'en line 1']);
    await page.getByText('LingoByLine on', { exact: true }).waitFor();
    assert.equal((await stored(['enabled.prime']))['enabled.prime'], true);

    // Once the message is gone, S is the player's key again.
    await page.keyboard.press('s');
    await lines(page, ['', '']);
    await page.getByRole('button', { name: 'Dismiss' }).click();
    await page.mouse.click(900, 600);
    await page.keyboard.press('s');
    await page.waitForTimeout(300);
    assert.equal((await stored(['enabled.prime']))['enabled.prime'], false);

    // A site that was already off when the page loaded keeps S for its own player (Netflix skips intros with it).
    await setPrefs({ 'enabled.prime': false }, false);
    await lines(page, ['', '']);
    await page.reload();
    await page.getByRole('button', { name: 'LingoByLine', exact: true }).waitFor();
    await page.mouse.click(900, 600);
    await page.keyboard.press('s');
    await page.waitForTimeout(300);
    assert.equal((await stored(['enabled.prime']))['enabled.prime'], false);
    await page.getByRole('button', { name: 'LingoByLine', exact: true }).click();
    await lines(page, ['fr line 1', 'en line 1']);
    // Shift+key stays with the player (YouTube's Shift+P).
    await page.keyboard.press('Shift+P');
    assert.equal((await stored(['autoPause'])).autoPause, undefined);
  } finally {
    await page.close();
  }
});

test('the shortcut switch passes keys to the player and keeps bindings after reload', async () => {
  const page = await load('prime', undefined, {
    prefs: { 'enabled.prime': true, 'lang.first': 'fr', 'lang.second': 'en', 'shortcut.next': 'KeyN' },
    settings: false
  });
  const enabled = page.getByRole('switch', { name: /^Keyboard shortcuts/ });
  try {
    await lines(page, ['fr line 1', 'en line 1']);
    await open(page, 'Shortcuts');
    assert.equal(await enabled.isChecked(), true);
    await enabled.uncheck();
    await page.getByRole('button', { name: 'Close settings' }).click();
    await page.locator('video[src]').evaluate((video) => {
      video.tabIndex = 0;
      video.focus();
      window.playerShortcut = '';
      video.addEventListener('keydown', (event) => { window.playerShortcut = event.code; });
    });
    await page.keyboard.press('n');
    assert.equal(await page.evaluate(() => window.playerShortcut), 'KeyN');
    assert.ok((await time(page)) < 0.1);

    await page.reload();
    await lines(page, ['fr line 1', 'en line 1']);
    await open(page, 'Shortcuts');
    assert.equal(await enabled.isChecked(), false);
    await page.getByRole('button', { name: 'Next line: N' }).waitFor();
    await enabled.check();
    await page.getByRole('button', { name: 'Close settings' }).click();
    await page.keyboard.press('n');
    await lines(page, ['fr line 2', 'en line 2']);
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

test('Apply keeps the manual pick when the service is on without default languages', async () => {
  const page = await load('prime', undefined, { prefs: { 'enabled.prime': true } });
  try {
    await page.getByRole('combobox', { name: 'Line 1', exact: true }).selectOption({ label: 'Español' });
    await page.getByRole('combobox', { name: 'Line 2', exact: true }).selectOption({ label: 'English' });
    await page.getByRole('button', { name: 'Apply to this video' }).click();
    await lines(page, ['es line 1', 'en line 1']);
    await page.waitForTimeout(1500);
    await lines(page, ['es line 1', 'en line 1']);
    assert.equal(await dialogVisible(page), true);
    assert.equal((await stored(['lang.first']))['lang.first'], undefined);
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
    assert.equal(await page.getByRole('button', { name: 'LingoByLine options' }).count(), 0);
    await page.keyboard.press('d');
    await page.evaluate(() => history.pushState({}, '', '/watch/101'));
    await page.evaluate(() => document.dispatchEvent(new Event('intertitles:scan')));
    await lines(page, ['fr line 1', 'en line 1']);
    await page.getByRole('button', { name: 'LingoByLine options' }).waitFor();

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

const youtubeBar = `
  const c = document.createElement('div'); c.className = 'ytp-right-controls';
  c.innerHTML = '<button class="ytp-subtitles-button" style="width:48px;height:40px">CC</button>';
  document.getElementById('movie_player').append(c);
`;
async function withBar(options) {
  const yt = fixture('youtube');
  yt.script += youtubeBar;
  const page = await load('youtube', yt, { settings: false, ...options });
  await page.waitForFunction(
    () => document.querySelector('.ytp-subtitles-button')?.previousElementSibling?.id === 'intertitles-toggle'
  );
  return page;
}

test('the options popover turns the site on, applies track picks at once and leads to settings', async () => {
  const page = await withBar({ prefs: { 'lang.first': 'fr', 'lang.second': 'en' } });
  try {
    const button = page.getByRole('button', { name: 'LingoByLine options' }),
      options = page.getByRole('dialog', { name: 'LingoByLine options' }),
      settings = page.getByRole('dialog', { name: 'LingoByLine settings' }),
      first = options.getByRole('combobox', { name: 'Line 1' }),
      second = options.getByRole('combobox', { name: 'Line 2' });
    await button.click();
    await options.waitFor();
    assert.equal(await settings.isVisible(), false);
    assert.equal(await button.getAttribute('aria-expanded'), 'true');

    // Off for this site: only turning it on is offered.
    const turnOn = options.getByRole('button', { name: 'Turn on for YouTube' });
    assert.equal(await first.isDisabled(), true);
    assert.equal(await second.isDisabled(), true);
    assert.equal(await options.getByRole('radio', { name: 'Line 2 blur' }).isDisabled(), true);
    assert.equal(await options.getByRole('switch', { name: 'Transcript' }).isDisabled(), true);
    await turnOn.click();
    await lines(page, ['fr line 1', 'en line 1']);
    assert.equal(await turnOn.isVisible(), false);
    assert.equal(await options.isVisible(), true);
    assert.equal(await first.locator('option:checked').textContent(), 'Français');
    assert.equal(await second.locator('option:checked').textContent(), 'English');

    // A pick plays at once, with no Apply.
    await first.selectOption({ label: 'Español' });
    await lines(page, ['es line 1', 'en line 1']);
    await second.selectOption({ label: 'None' });
    await lines(page, ['es line 1', '']);
    await second.selectOption({ label: 'Français' });
    await lines(page, ['es line 1', 'fr line 1']);
    assert.equal(await options.isVisible(), true);

    await options.getByRole('radio', { name: 'Line 2 blur' }).check();
    await options.getByRole('switch', { name: 'Pause after each line' }).check();
    assert.equal(await page.locator('#intertitles-controls').getAttribute('data-second'), 'blur');
    assert.deepEqual(await stored(['visibility.second', 'autoPause', 'enabled.youtube']), {
      'visibility.second': 'blur',
      autoPause: true,
      'enabled.youtube': true
    });

    // Escape and a click elsewhere close it.
    await page.keyboard.press('Escape');
    await options.waitFor({ state: 'hidden' });
    assert.equal(await button.getAttribute('aria-expanded'), 'false');
    assert.equal(
      await page.locator('#intertitles-toggle').evaluate((el) => el.shadowRoot.activeElement?.className),
      'more'
    );
    await button.click();
    await options.waitFor();
    await page.mouse.click(20, 20);
    await options.waitFor({ state: 'hidden' });

    // It stays while the player hides its controls.
    await button.click();
    await options.waitFor();
    await page.evaluate(() => document.querySelector('.ytp-right-controls').remove());
    await page.waitForTimeout(1300);
    assert.equal(await options.isVisible(), true);

    // Settings show the same choices.
    await options.getByRole('button', { name: 'All settings' }).click();
    await settings.waitFor();
    assert.equal(await options.isVisible(), false);
    await page.getByRole('tab', { name: 'General', selected: true }).waitFor();
    assert.equal(await settings.getByRole('radio', { name: 'Line 2 blur' }).isChecked(), true);
    assert.equal(await settings.getByRole('switch', { name: 'Pause after each line' }).isChecked(), true);
    await settings.getByRole('radio', { name: 'Line 2 show' }).check();
    await page.getByRole('tab', { name: 'This video' }).click();
    assert.equal(
      await settings.getByRole('combobox', { name: 'Line 1', exact: true }).locator('option:checked').textContent(),
      'Español'
    );
    assert.equal(
      await settings.getByRole('combobox', { name: 'Line 2', exact: true }).locator('option:checked').textContent(),
      'Français'
    );
    await page.getByText('Custom for this video').waitFor();
  } finally {
    await page.close();
  }
});

test('the options popover translates line 1 into the default language in one pick', async () => {
  const page = await withBar({ prefs: { 'lang.first': 'fr', 'lang.second': 'ja' } });
  try {
    const evaluate = await playerWorld(page);
    await evaluate(`
      globalThis.Translator = { availability: async () => globalThis.state,
        create: async (p) => ({ destroy() {}, translate: async (t) => p.targetLanguage + ':' + t }) };
      globalThis.state = 'available';
    `);
    await setPrefs({ 'enabled.youtube': true }, false);
    await lines(page, ['fr line 1', 'ja:fr line 1']);
    await page.getByRole('button', { name: 'LingoByLine options' }).click();
    const options = page.getByRole('dialog', { name: 'LingoByLine options' }),
      first = options.getByRole('combobox', { name: 'Line 1' }),
      second = options.getByRole('combobox', { name: 'Line 2' }),
      entry = second.locator('option[value="quick:translate"]');
    await options.waitFor();
    assert.equal(await second.locator('option:checked').textContent(), 'Translate to Japanese');
    await second.selectOption({ label: 'English' });
    await lines(page, ['fr line 1', 'en line 1']);
    await second.selectOption({ label: 'Translate to Japanese' });
    await lines(page, ['fr line 1', 'ja:fr line 1']);

    // A translation that fails to start says how to retry from here, and can be picked again.
    await second.selectOption({ label: 'English' });
    await lines(page, ['fr line 1', 'en line 1']);
    await evaluate(`globalThis.create = Translator.create; Translator.create = async () => { throw new Error('Offline'); }`);
    await second.selectOption({ label: 'Translate to Japanese' });
    await options.getByText('then pick it again to retry.', { exact: false }).waitFor();
    assert.equal(await second.locator('option:checked').textContent(), 'None');
    assert.equal(await page.getByRole('dialog', { name: 'LingoByLine settings' }).isVisible(), false);
    await evaluate(`Translator.create = globalThis.create`);
    await second.selectOption({ label: 'Translate to Japanese' });
    await lines(page, ['fr line 1', 'ja:fr line 1']);

    // Chrome cannot translate every pair.
    await second.selectOption({ label: 'English' });
    await evaluate(`globalThis.state = 'unavailable'`);
    await first.selectOption({ label: 'Español' });
    await lines(page, ['es line 1', 'en line 1']);
    await page.waitForFunction(
      () => {
        const root = document.querySelector('#intertitles-controls').shadowRoot;
        const op = root.querySelector('.quick option[value="quick:translate"]');
        return op?.disabled && op.textContent === 'Translate to Japanese · unavailable';
      }
    );
    assert.equal(await entry.count(), 1);
  } finally {
    await page.close();
  }
});

test('settings that open on a load error show the translation picked in the popover, ready to retry', async () => {
  const page = await withBar({ prefs: { 'lang.first': 'fr', 'lang.second': 'ja' } });
  try {
    const evaluate = await playerWorld(page);
    await evaluate(`
      globalThis.Translator = { availability: async () => 'available',
        create: async (p) => ({ destroy() {}, translate: async (t) => p.targetLanguage + ':' + t }) };
    `);
    await setPrefs({ 'enabled.youtube': true }, false);
    await lines(page, ['fr line 1', 'ja:fr line 1']);
    // A pick in the popover, with settings never opened.
    await page.getByRole('button', { name: 'LingoByLine options' }).click();
    const options = page.getByRole('dialog', { name: 'LingoByLine options' });
    await options.getByRole('combobox', { name: 'Line 1' }).selectOption({ label: 'Español' });
    await lines(page, ['es line 1', 'ja:es line 1']);
    await page.keyboard.press('Escape');
    await options.waitFor({ state: 'hidden' });

    // The player replaces its video, and this time the subtitle file does not load.
    await page.route('**/api/timedtext*', (r) => r.abort());
    await page.evaluate(() => {
      const old = document.querySelector('video');
      const next = old.cloneNode();
      old.replaceWith(next);
    });
    const settings = page.getByRole('dialog', { name: 'LingoByLine settings' });
    await settings.waitFor();
    await page.getByRole('tab', { name: 'This video', selected: true }).waitFor();
    assert.equal(await settings.getByRole('combobox', { name: 'Line 2', exact: true }).inputValue(), ':translate');
    const target = settings.getByLabel('Translate into');
    await page.waitForFunction(
      () => document.querySelector('#intertitles-controls').shadowRoot.querySelector('#input-translate-into').value === 'ja'
    );
    assert.ok((await target.locator('option').count()) > 30);
    assert.equal(await settings.getByRole('button', { name: 'Apply to this video' }).isEnabled(), true);
  } finally {
    await page.close();
  }
});

test('the button says why nothing shows after an automatic start fails', async () => {
  const prime = fixture('prime');
  delete prime.files['/fr.vtt'];
  const page = await load('prime', prime, {
    prefs: { 'enabled.prime': true, 'lang.first': 'fr', 'lang.second': 'en' },
    settings: false
  });
  try {
    await page.getByRole('button', { name: 'Open settings' }).waitFor();
    const message = await page.locator('#intertitles-controls .toast p').textContent();
    assert.ok(message);
    assert.equal(
      await page.getByRole('button', { name: 'LingoByLine', exact: true }).getAttribute('title'),
      'LingoByLine is on. ' + message
    );
    assert.equal(await dialogVisible(page), false);
  } finally {
    await page.close();
  }
});

test('a small player opens settings from the control button', async () => {
  const page = await withBar();
  try {
    await page.locator('video').evaluate((v) => (v.style.width = '300px'));
    await page.getByRole('button', { name: 'LingoByLine options' }).click();
    await page.getByRole('tab', { name: 'This video', selected: true }).waitFor();
    assert.equal(await page.getByRole('dialog', { name: 'LingoByLine options' }).isVisible(), false);
    await page.getByRole('button', { name: 'Close settings' }).click();
    assert.equal(await page.getByRole('button', { name: 'LingoByLine options' }).getAttribute('aria-expanded'), 'false');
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
    assert.equal(await page.getByRole('button', { name: 'LingoByLine options' }).count(), 0);
    await page.evaluate(() => (document.getElementById('shell').className = 'webPlayerSDKContainer'));
    await lines(page, ['fr line 1', 'en line 1']);
    await page.getByRole('button', { name: 'LingoByLine options' }).waitFor();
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
  const page = await load('prime', undefined, { prefs: { 'lang.first': 'fr', 'lang.second': 'en' } });
  try {
    await lines(page, ['fr line 1', 'en line 1']);
    const evaluate = await playerWorld(page);
    await evaluate(`globalThis.Translator = {
      availability: async () => 'available',
      create: async () => { throw new Error('Download failed'); }
    }`);
    await page.getByRole('combobox', { name: 'Line 2', exact: true }).selectOption({ label: 'Translate with Chrome…' });
    await page.getByRole('button', { name: 'Apply to this video' }).click();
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

test('the floating toggle stays with the Disney+ modal player while settings open and close', async () => {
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
    await page.getByRole('button', { name: 'LingoByLine options' }).waitFor();
    // The floating control follows the video into the player modal.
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

// Word cards. Only Chrome's language model is substituted: it answers with one fixed card.
const wordModel = `
  globalThis.modelLog = [];
  globalThis.modelState = 'available';
  globalThis.LanguageModel = {
    availability: async () => globalThis.modelState,
    create: async (options) => {
      modelLog.push({ create: options.expectedOutputs[0].languages.join(), system: options.initialPrompts[0].content });
      options.monitor?.({ addEventListener: (_name, fn) => (globalThis.modelProgress = fn) });
      if (globalThis.modelState !== 'available') await new Promise((done) => (globalThis.modelDownloaded = done));
      globalThis.modelState = 'available';
      const session = {
        destroy() {},
        clone: async () => session,
        prompt: async (text, { signal, responseConstraint }) => {
          modelLog.push({ prompt: text });
          await new Promise((done) => setTimeout(done, 150));
          signal.throwIfAborted();
          if ('words' in responseConstraint.properties) return JSON.stringify({ words: globalThis.modelSplit(text) });
          return JSON.stringify('headword' in responseConstraint.properties
            ? { headword: globalThis.modelHeadword ?? 'ligne', inLine: globalThis.modelInLine ?? '', reading: 'liɲ',
                partOfSpeech: 'noun', form: 'singular', meaning: 'a line of text' }
            : { senses: ['a queue'], usage: 'an everyday word', examples: [
                { text: 'Une ligne.', translation: 'A line.' }, { text: 'La ligne deux.', translation: 'Line two.' }] });
        }
      };
      return session;
    }
  };
`;
const words = (page) => page.locator('#intertitles-controls .line:first-child .w');
const wordCard = (page) => page.getByRole('dialog', { name: 'Word card' });
async function wordsPage(prefs = {}, custom) {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await worker.evaluate(async () => {
    const all = await chrome.storage.local.get(null);
    await chrome.storage.local.remove(Object.keys(all).filter((key) => key.startsWith('word:')));
  });
  const page = await load('prime', custom, {
    prefs: { 'enabled.prime': true, 'lang.first': 'fr', 'lang.second': 'en', ...prefs },
    settings: false
  });
  const evaluate = await playerWorld(page);
  await evaluate(wordModel);
  return { page, evaluate };
}
const paused = (page) => page.locator('video').evaluate((v) => v.paused);

test('a paused word opens a card on hover, a click pins it and playback closes it', async () => {
  const { page, evaluate } = await wordsPage();
  try {
    await lines(page, ['fr line 1', 'en line 1']);
    // Line 1 is split into words and still reads the same.
    assert.deepEqual(await words(page).allTextContents(), ['fr', 'line', '1']);
    await page.evaluate(() => {
      window.pageClicks = 0;
      document.addEventListener('click', () => window.pageClicks++);
    });
    const card = wordCard(page);
    await words(page).nth(1).hover();
    await card.getByText('a line of text').waitFor();
    await card.getByText('La ligne deux.').waitFor();
    assert.equal(await card.getByRole('heading', { name: 'ligne', exact: true }).isVisible(), true);
    for (const text of ['liɲ', 'noun', 'singular', 'a queue', 'an everyday word', 'Line two.'])
      assert.equal(await card.getByText(text, { exact: true }).isVisible(), true, text);
    // The model sees the line with the hovered word marked, and line 2 as a hint.
    const prompts = JSON.parse(await evaluate('JSON.stringify(modelLog)'));
    assert.equal(prompts[0].create, 'en,fr');
    assert.match(prompts[1].prompt, /Subtitle line: fr ⟦line⟧ 1\nA translation of the line: en line 1\n/);

    // Leaving the word closes a card that is not pinned.
    await page.mouse.move(5, 5);
    await card.waitFor({ state: 'hidden' });
    // The second visit comes from the cache, with no new request.
    await words(page).nth(1).click();
    await card.getByText('La ligne deux.').waitFor();
    assert.equal(JSON.parse(await evaluate('JSON.stringify(modelLog)')).length, prompts.length);
    assert.equal(await page.evaluate(() => window.pageClicks), 0);
    assert.equal(await paused(page), true);
    await page.mouse.move(5, 5);
    await page.waitForTimeout(500);
    assert.equal(await card.isVisible(), true);
    await page.keyboard.press('Escape');
    await card.waitFor({ state: 'hidden' });

    // Playing closes the card, and words do nothing while the video plays.
    await words(page).nth(1).click();
    await card.waitFor();
    await page.locator('video').evaluate((v) => v.play());
    await card.waitFor({ state: 'hidden' });
    const box = await words(page).nth(1).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(600);
    assert.equal(await card.isVisible(), false);
  } finally {
    await page.close();
  }
});

test('word cards need a supported line 1 language and can be switched off', async () => {
  const custom = fixture('prime');
  custom.files['/GetVodPlaybackResources'] = JSON.stringify({
    timedTextUrls: {
      result: {
        subtitleUrls: [
          { languageCode: 'it', displayName: 'Italiano', url: new URL('/fr.vtt', serviceURL.prime).href },
          { languageCode: 'en', displayName: 'English', url: new URL('/en.vtt', serviceURL.prime).href }
        ]
      }
    }
  });
  const italian = await wordsPage({ 'lang.first': 'it' }, custom);
  try {
    await lines(italian.page, ['fr line 1', 'en line 1']);
    assert.equal(await words(italian.page).count(), 0);
    await open(italian.page, 'General');
    await italian.page.getByText('Not available for Italian. Works when line 1 is', { exact: false }).waitFor();
  } finally {
    await italian.page.close();
  }
  const { page } = await wordsPage();
  try {
    await lines(page, ['fr line 1', 'en line 1']);
    assert.equal(await words(page).count(), 3);
    await open(page, 'General');
    await page.getByRole('switch', { name: /^Word cards/ }).uncheck();
    await page.waitForFunction(
      () => !document.querySelector('#intertitles-controls').shadowRoot.querySelector('.line .w')
    );
    await lines(page, ['fr line 1', 'en line 1']);
    assert.equal((await stored(['words.enabled']))['words.enabled'], false);
  } finally {
    await page.close();
  }
});

test('a card in another language is written in English and translated on this device', async () => {
  const { page, evaluate } = await wordsPage({ 'words.language': 'zh-Hant' });
  try {
    await evaluate(`globalThis.Translator = {
      availability: async () => 'available',
      create: async (p) => ({ destroy() {}, translate: async (text) => p.sourceLanguage + '>' + p.targetLanguage + ' ' + text })
    }`);
    await lines(page, ['fr line 1', 'en line 1']);
    await words(page).nth(1).hover();
    const card = wordCard(page);
    await card.getByText('en>zh-Hant a line of text', { exact: true }).waitFor();
    await card.getByText('en>zh-Hant Line two.', { exact: true }).waitFor();
    // Headword, reading and example sentences stay in the learning language.
    for (const text of ['ligne', 'liɲ', 'La ligne deux.'])
      assert.equal(await card.getByText(text, { exact: true }).isVisible(), true, text);
    assert.equal(JSON.parse(await evaluate('JSON.stringify(modelLog)'))[0].create, 'en,fr');
  } finally {
    await page.close();
  }
});

test('the model download waits for a click on the card and shows its progress', async () => {
  const { page, evaluate } = await wordsPage();
  try {
    await evaluate("globalThis.modelState = 'downloadable'");
    await lines(page, ['fr line 1', 'en line 1']);
    await words(page).nth(1).hover();
    const card = wordCard(page);
    await card.getByRole('button', { name: 'Download' }).waitFor();
    assert.equal(await evaluate('modelLog.length'), 0);
    await card.getByRole('button', { name: 'Download' }).click();
    await evaluate('modelProgress({ loaded: 0.5 })');
    await card.getByText('Downloading Chrome’s AI model · 50%').waitFor();
    // The card stays open during the download, also when the pointer leaves.
    await page.mouse.move(5, 5);
    await page.waitForTimeout(400);
    await evaluate('modelDownloaded()');
    await card.getByText('La ligne deux.').waitFor();
  } finally {
    await page.close();
  }
});

test('a starred word is saved, underlined, listed in My words, exported and linked to its scene', async () => {
  const { page } = await wordsPage();
  const list = await context.newPage();
  try {
    await lines(page, ['fr line 1', 'en line 1']);
    await words(page).nth(1).click();
    const card = wordCard(page);
    await card.getByText('a line of text').waitFor();
    // Starred before the examples arrive. They are added to the saved word.
    await card.getByRole('button', { name: 'Save to My words' }).click();
    await card.getByRole('button', { name: 'Remove from My words' }).waitFor();
    await card.getByText('La ligne deux.').waitFor();
    await page.locator('#intertitles-controls .line:first-child .w.saved').waitFor();
    assert.equal(await card.isVisible(), true);
    let saved;
    for (let i = 0; i < 20 && !saved?.examples?.length; i++) {
      await page.waitForTimeout(50);
      saved = (await stored(['word:fr:ligne']))['word:fr:ligne'];
    }
    assert.equal(saved.sentence, 'fr line 1');
    assert.equal(saved.translation, 'en line 1');
    assert.equal(saved.examples.length, 2);
    assert.deepEqual(saved.source, { service: 'prime', title: '', url: serviceURL.prime, time: 0 });
    // The saved word is underlined again in a later line.
    await seek(page, 12);
    await lines(page, ['fr line 2', 'en line 2']);
    assert.deepEqual(await page.locator('#intertitles-controls .line:first-child .w.saved').allTextContents(), ['line']);

    list.setDefaultTimeout(6000);
    await list.goto('chrome-extension://' + id + '/words.html');
    await list.getByRole('heading', { name: 'ligne', exact: true }).waitFor();
    assert.equal(await list.getByText('1 word', { exact: true }).isVisible(), true);
    assert.equal(await list.getByText('fr line 1', { exact: true }).isVisible(), true);
    assert.equal(
      await list.getByRole('link', { name: 'Open scene' }).getAttribute('href'),
      serviceURL.prime + '#lingobyline-t=0'
    );
    const note = list.getByLabel('Your note');
    await note.fill('ma note');
    await note.blur();
    await assert.doesNotReject(async () => {
      for (let i = 0; i < 40; i++) {
        if ((await stored(['word:fr:ligne']))['word:fr:ligne'].note === 'ma note') return;
        await list.waitForTimeout(50);
      }
      throw Error('The note was not saved.');
    });
    const file = async (button) => {
      const [download] = await Promise.all([list.waitForEvent('download'), list.getByRole('button', { name: button }).click()]);
      return readFile(await download.path(), 'utf8');
    };
    const tsv = await file('Export for Anki (TSV)');
    assert.ok(tsv.startsWith('#separator:tab\n#html:false\n#columns:Word\tReading\t'));
    assert.ok(tsv.includes('\nligne\tliɲ\tnoun\ta line of text\tsingular\ta queue\tan everyday word\tUne ligne. — A line. | La ligne deux. — Line two.\tfr line 1\ten line 1\tma note\t'));
    const csv = await file('Export CSV');
    assert.ok(csv.startsWith('﻿"Word","Reading",'));
    assert.ok(csv.includes('\r\n"ligne","liɲ","noun","a line of text",'));

    await list.getByRole('button', { name: 'Delete ligne' }).click();
    await list.getByText('No saved words yet.', { exact: false }).waitFor();
    assert.equal((await stored(['word:fr:ligne']))['word:fr:ligne'], undefined);
    await page.waitForFunction(
      () => !document.querySelector('#intertitles-controls').shadowRoot.querySelector('.line .w.saved')
    );

    // The scene link carries the time of the line, and the player seeks to it.
    await page.goto('about:blank');
    await page.goto(serviceURL.prime + '#lingobyline-t=12');
    await lines(page, ['fr line 2', 'en line 2']);
  } finally {
    await page.close();
    await list.close();
  }
});

test('a paused Japanese line is regrouped into words, and its saved words are found in later lines', async () => {
  const custom = fixture('prime');
  const cue = (from, text) => '00:00:' + from + '.000 --> 00:00:' + (Number(from) + 8) + '.000\n' + text;
  custom.files['/ja.vtt'] = 'WEBVTT\n\n' + cue('00', '彼はケーキを全部食べてしまった。') + '\n\n' + cue('10', '毎日パンを食べます。') + '\n';
  custom.files['/GetVodPlaybackResources'] = JSON.stringify({
    timedTextUrls: {
      result: {
        subtitleUrls: [
          { languageCode: 'ja', displayName: '日本語', url: new URL('/ja.vtt', serviceURL.prime).href },
          { languageCode: 'en', displayName: 'English', url: new URL('/en.vtt', serviceURL.prime).href }
        ]
      }
    }
  });
  const { page, evaluate } = await wordsPage({ 'lang.first': 'ja' }, custom);
  try {
    // The first line gets a good answer. The second gets one that is not the line.
    await evaluate(`
      globalThis.modelHeadword = '食べる';
      globalThis.modelSplit = (line) => line.startsWith('彼')
        ? ['彼', 'は', 'ケーキ', 'を', '全部', '食べてしまった', '。'] : ['毎日', 'パン', 'を', '飲みます', '。'];
    `);
    await lines(page, ['彼はケーキを全部食べてしまった。', 'en line 1']);
    await page.waitForFunction(
      () =>
        [...document.querySelector('#intertitles-controls').shadowRoot.querySelectorAll('.line:first-child .w')]
          .map((w) => w.textContent)
          .join('|') === '彼|は|ケーキ|を|全部|食べてしまった'
    );
    // The model was shown how to split, then given the line alone.
    const log = JSON.parse(await evaluate('JSON.stringify(modelLog)'));
    assert.equal(log[0].create, 'ja');
    assert.equal(log[1].prompt, '彼はケーキを全部食べてしまった。');

    // The whole word goes to the card, and is saved as it stands in the line.
    await words(page).nth(5).click();
    const card = wordCard(page);
    await card.getByText('La ligne deux.').waitFor();
    const prompts = JSON.parse(await evaluate('JSON.stringify(modelLog)')).map((entry) => entry.prompt || '');
    assert.ok(prompts.some((prompt) => prompt.includes('Subtitle line: 彼はケーキを全部⟦食べてしまった⟧。')));
    await card.getByRole('button', { name: 'Save to My words' }).click();
    await card.getByRole('button', { name: 'Remove from My words' }).waitFor();
    assert.equal((await stored(['word:ja:食べる']))['word:ja:食べる'].surface, '食べてしまった');

    // A wrong answer leaves the browser's pieces. The saved verb is still found by its stem.
    await seek(page, 12);
    await lines(page, ['毎日パンを食べます。', 'en line 2']);
    await page.waitForTimeout(500);
    const pieces = await words(page).allTextContents();
    assert.ok(pieces.length > 4 && !pieces.includes('飲みます'), pieces.join('|'));
    const saved = await page.locator('#intertitles-controls .line:first-child .w.saved').allTextContents();
    assert.ok(saved.join('').startsWith('食べ') && !saved.includes('パン'), saved.join('|'));
  } finally {
    await page.close();
  }
});

test('a card widens its word to the expression the model names', async () => {
  const { page, evaluate } = await wordsPage({ 'lang.first': 'en', 'lang.second': 'fr' });
  try {
    await evaluate("globalThis.modelInLine = 'line 1'");
    await lines(page, ['en line 1', 'fr line 1']);
    assert.deepEqual(await words(page).allTextContents(), ['en', 'line', '1']);
    await words(page).nth(1).click();
    const card = wordCard(page);
    await card.getByText('La ligne deux.').waitFor();
    await page.waitForFunction(
      () =>
        document.querySelector('#intertitles-controls').shadowRoot.querySelector('.line:first-child .w.on')
          ?.textContent === 'line 1'
    );
    assert.deepEqual(await words(page).allTextContents(), ['en', 'line 1']);
    assert.equal(await card.isVisible(), true);
    // The wider word opens the same card without asking the model again.
    const asked = await evaluate('modelLog.length');
    await page.keyboard.press('Escape');
    await card.waitFor({ state: 'hidden' });
    await words(page).nth(1).click();
    await card.getByText('La ligne deux.').waitFor();
    assert.equal(await evaluate('modelLog.length'), asked);
    await card.getByRole('button', { name: 'Save to My words' }).click();
    await card.getByRole('button', { name: 'Remove from My words' }).waitFor();
    assert.equal((await stored(['word:en:ligne']))['word:en:ligne'].surface, 'line 1');
  } finally {
    await page.close();
  }
});
