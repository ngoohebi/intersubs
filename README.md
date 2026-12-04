# LingoByLine

LingoByLine is a Chrome extension that shows subtitles in two languages at the same time on Netflix, YouTube, Prime Video, Disney+ and HBO Max. Put the language you're learning on top and your own language underneath, and pick up new words from the shows you already watch. Every feature is **100% free forever**. LingoByLine is open source under the [MIT License](LICENSE).

For what’s new in **2.0.0**, see the [changelog](CHANGELOG.md).

## What you can do

- **Watch with two subtitles at once.** Each language has its own spot near the bottom of the video, so the lines never jump around.
- **Set your languages once.** LingoByLine looks for them whenever you start a video. Choose **None** for the second language to watch with one line.
- **Translate when a language is missing.** If a show has no subtitles in your language, Chrome can translate the top line on your computer when it supports the language pair.
- **Practice at your own pace.** Replay a line, skip to the next, or pause after every line.
- **Test yourself.** Blur or hide either line. A blurred line clears when you point at it.
- **Look up and save words.** Pause and hover over a word in the top line for its meaning in context and examples. Save it with the subtitle and return to the scene later from **My words**.
- **Read the whole episode.** Open a transcript next to the video and click any line to jump there.
- **Make it look your way.** Change the size, color, font and position of each line.

## Install

1. Download [LingoByLine.zip](downloads/LingoByLine.zip) and unzip it.
2. In Chrome on your computer (version 120 or newer), type `chrome://extensions` in the address bar and turn on **Developer mode** at the top right.
3. Click **Load unpacked** and choose the LingoByLine folder you unzipped.
4. Reload any open streaming tab and play something. A card over the video asks for your two languages, and the LingoByLine button appears in the player's control bar.

Building from source? Run `npm run build` and load the **dist** folder instead.

## Turn it on

The first time you play something, a card over the video asks for the language you're learning and your own. Pick both and press **Turn on LingoByLine**. That turns it on for all five sites.

After that, use the LingoByLine button in the player's control bar, next to the site's own subtitle button. It has two halves:

- **The left half**, with the LingoByLine name and logo, turns it on or off for that site. Turning it off brings back the normal subtitles. Each streaming site remembers its own setting.
  - White outline: off.
  - Green outline: on. If no subtitles appear, hover over the button to see why. The site's own subtitles stay on screen until LingoByLine has lines to show.
- **The right half**, with the sliders, opens the options for the video you're watching:
  - **Line 1** and **Line 2**: the subtitles for each line. A pick plays at once. Line 2 offers **None** and, for supported language pairs, **Translate to** your native language.
  - **Show**, **Blur** or **Hide** for each line.
  - **Pause after each line**, **Transcript** and **Word cards**.
  - **All settings** opens the full settings.

  While LingoByLine is off for the site, it offers **Turn on** first. In a small player it opens the settings directly.

If LingoByLine can't find a site's control bar, the button floats over the lower right of the video instead, and its right half opens the settings.

You can also click the LingoByLine icon in Chrome's toolbar to turn it on or off for each site and choose your languages.

## Choose your languages

In the toolbar popup or in **General**, pick:

- **Learning language** for the top line
- **Native language** for the bottom line, or **None** to show a single line

The **⇅** button swaps them. LingoByLine looks for your default languages when you start a new video.

- If a show doesn't have subtitles in your native language, Chrome translates the top line for you. The first time, Chrome may need to download the language. Click **Translate** when asked.
- If a show doesn't have your learning language, LingoByLine lets you know and offers **Choose subtitles for this video** so you can pick something else.
- Taigi is in the list too. Chrome can't translate into or out of Taigi, so it shows only when the video has Taigi subtitles of its own.

Open **This video** in the settings to see the active subtitle source for each line. To change it there, choose **Line 1** and **Line 2**, then click **Apply to this video**. The button is available once your choice differs from what is playing. Choose **None** for line 2 to use a single line.

A custom choice stays with its browser tab. Later videos in that tab that have the same languages start with it, and reloading the page keeps it. A video without those languages starts with your defaults. Select **Use defaults**, in **This video** or in **General**, to go back to your defaults for this video and the ones after it, or **Save languages as defaults** to make your current language pair the default. Other tabs follow your defaults.

## Keyboard shortcuts

These work while LingoByLine is on:

| Key | What it does |
|---|---|
| A / D | Go to the previous / next line |
| R | Replay the current line |
| S | Turn LingoByLine off, and back on |
| 1 / 2 | Show, blur or hide the top / bottom line |
| P | Pause after each line |
| Q | Show or hide the transcript |

Use the **Keyboard shortcuts** switch in **Shortcuts** to turn all shortcuts on or off while keeping your assigned keys. You can also change or disable shortcuts individually. Shortcuts don't fire while you're typing in a search box, and they never use Shift, Ctrl, Alt or Cmd. When LingoByLine is off, the player's own keys work as normal (for example, S still skips the intro on Netflix). The one exception: while the "LingoByLine off" message is showing, right after you turn it off on a page, S turns it back on.

**Pause after each line** stops the video at the end of every line so you have time to read. Press play to continue.

## Transcript

Press **Q**, or turn on **Transcript** in **General**, to see all the lines of the episode next to the video. Each entry shows both languages, follows along as you watch, and jumps to that moment when you click it. Blurred or hidden lines stay that way in the transcript too.

## Word cards

Pause the video and hover over a word in line 1. The card explains what the word means in that line and can show its dictionary form, pronunciation, other meanings and examples. Click the word to keep the card open while you move the pointer away. Press **Esc** or resume playback to close it.

Cards are written by Chrome's built-in AI model on your own computer, so they can be wrong.

When the model is ready, it can group Japanese subtitles into larger units after you pause, keeping forms such as 食べてしまった together. In any supported language, a card can also highlight the whole expression when you hover over one part, such as “give” in “give up.”

- **Subtitle languages** include English, French, German, Japanese and Spanish on line 1.
- **Explanation language** defaults to English. Change it in **General › Explain words in**. The model writes directly in the five languages above. For other supported explanation languages, Chrome translates the English explanation on your computer.
- **Requirements** include desktop Chrome 148 or newer and a device that can run Chrome’s built-in model. Select **Download** on the card if prompted. See [Chrome’s hardware and download requirements](https://developer.chrome.com/docs/ai/prompt-api#review_the_hardware_requirements).
- **Word cards** are on by default. Switch them off in **General** or in the player’s options menu.

### My words

Select ☆ on a card to save the word with the subtitle and the line 2 translation when available. Saved words are underlined in later line 1 subtitles. This can also match inflected forms of Japanese words.

Open **My words** from a card, **General** or the toolbar popup. Search your list, filter by language, add notes or delete entries. Use **Open scene** to return to the saved moment when a scene link is available. **Export for Anki (TSV)** and **Export CSV** download the entries shown by your current search and language filter.

## Change how subtitles look

Open **Appearance** to change each line's size and color, plus the font, outline, background, spacing and distance from the bottom of the video. You see a live preview, and your changes are saved. **Reset defaults** puts everything back.

## Translation

Translation uses Chrome's built-in translator and needs Chrome 138 or newer. It runs entirely on your computer. The first time you use a language, Chrome downloads it; keep the tab open until it finishes. If translation isn't available for your languages, pick two subtitle tracks from the show instead.

When a complete subtitle track is available, LingoByLine translates it in the background, a batch of lines at a time, starting from where you are watching. The translated lines keep their original timestamps, so you can seek through the video without translating them again. Until a line's batch is ready, and for live tracks or when Chrome cannot return an aligned result, LingoByLine translates each line as it plays.

In **This video**, select **Translate with Chrome…** under **Line 2** to choose the source and target language. The target list shows which languages are ready or need a download.

## Privacy

LingoByLine has no account, tracking or cloud service. Chrome translates subtitles and generates word cards on your computer. LingoByLine reads subtitle tracks from the streaming service and keeps them in memory for playback. When you save a word, its card, subtitle, video address and timestamp are stored in your local Chrome profile with any note you add. **My words** lets you delete individual entries or clear the list.

## Good to know

- Which subtitles are available depends on the show and your country.
- On YouTube, LingoByLine works on normal video pages and can use both uploaded and auto-generated captions.
- **Forced** subtitles only cover signs or short foreign-language moments, not the whole show.
- Subtitles that are part of the picture (burned in or image-based) can't be used.
- LingoByLine doesn't show in the picture-in-picture window.
- It works in the full player only, not on browse pages, previews or Amazon product videos.

## Verification

The browser suite installs the unpacked extension in an isolated Chrome for Testing profile. It checks track selection, fixed subtitle positions, appearance preferences, seeking, provider changes, the player toggle and saved preferences, automatic starts, shortcuts, auto-pause, the transcript, translation availability, and word cards and saved words with a stand-in for Chrome's language model, using controlled Netflix, Prime Video, HBO Max, Disney+, and YouTube responses.

```sh
npm ci
npx playwright install chromium
npm test
```

Earlier builds were checked live with the English and Traditional Chinese tracks on Netflix’s public *Stranger Things* trailer and actual Spanish-to-English translation in desktop Chrome. The HLS and DASH readers were also exercised with Apple’s BipBop and Shaka’s Angel One streams.

Still to check on the real sites:

- **Netflix line jumps:** these go through Netflix’s own player.
- **Signed-in playback:** subscription titles on Prime Video, Disney+ and HBO Max.
- **Word cards with Chrome's real model:** the quality and speed of the cards, and the model download.

## Related projects

- [Language Reactor](https://www.languagereactor.com/) is the reference for the dual-subtitle viewing workflow.
- [asbplayer](https://github.com/asbplayer/asbplayer) is an open-source subtitle study tool. Its [compatibility guide](https://docs.asbplayer.dev/docs/compatibility/) covers all four services.
- [MultiSubtitle](https://github.com/Arthur0099/MultiSubtitle-Chrome-Extension) is an open-source project focused on displaying a second Netflix subtitle track.
