# LingoByLine

LingoByLine is a free Chrome extension that shows subtitles in two languages at the same time on Netflix, YouTube, Prime Video, Disney+ and HBO Max. Put the language you're learning on top and your own language underneath, and pick up new words from the shows you already watch.

Current version: **1.1.0**. See the [changelog](CHANGELOG.md).

## What you can do

- **Watch with two subtitles at once.** Each language has its own spot near the bottom of the video, so the lines never jump around.
- **Set your languages once.** Every show starts with your two languages automatically.
- **Translate when a language is missing.** If a show has no subtitles in your language, Chrome translates them on your computer.
- **Practice at your own pace.** Replay a line, skip to the next, or pause after every line.
- **Test yourself.** Blur or hide either line. A blurred line clears when you point at it.
- **Read the whole episode.** Open a transcript next to the video and click any line to jump there.
- **Make it look your way.** Change the size, color, font and position of each line.

## Install

1. Download [LingoByLine.zip](downloads/LingoByLine.zip) and unzip it.
2. In Chrome on your computer (version 120 or newer), type `chrome://extensions` in the address bar and turn on **Developer mode** at the top right.
3. Click **Load unpacked** and choose the LingoByLine folder you unzipped.
4. Reload any open streaming tab and play something. A LingoByLine button appears in the player.

Building from source? Run `npm run build` and load the **dist** folder instead.

## Turn it on

Look for the LingoByLine subtitle icon in the player's control bar, next to the normal subtitle button.

- **Click the icon** to turn LingoByLine on or off. Turning it off brings back the normal subtitles. Each streaming site remembers its own setting.
- **Click the small arrow** next to it for a quick menu: on/off, **Show**, **Blur** or **Hide** for each line, the transcript, and **Open settings**.

You can also click the LingoByLine icon in Chrome's toolbar to turn it on for each site and choose your languages.

If the button isn't in the control bar, it floats at the top right of the video when you move the mouse or pause.

## Choose your languages

In the toolbar popup or in **General** settings, pick:

- **Learning language** for the top line
- **Native language** for the bottom line

The **⇅** button swaps them. From then on, every show starts with these languages.

- If a show doesn't have subtitles in your native language, Chrome translates the top line for you. The first time, Chrome may need to download the language. Click **Translate** when asked.
- If a show doesn't have your learning language, LingoByLine lets you know and offers **Choose tracks** so you can pick something else.

To pick subtitles for just one show, open **Tracks**, choose a **First line** and a **Second line**, and click **Show subtitles**.

## Keyboard shortcuts

These work while LingoByLine is on:

| Key | What it does |
|---|---|
| A / D | Go to the previous / next line |
| R | Replay the current line |
| S | Turn LingoByLine off |
| 1 / 2 | Show, blur or hide the top / bottom line |
| P | Pause after each line |
| Q | Show or hide the transcript |

You can change or turn off any shortcut in **Shortcuts**. Shortcuts don't fire while you're typing in a search box, and they never use Shift, Ctrl, Alt or Cmd. When LingoByLine is off, the player's own keys work as normal (for example, S still skips the intro on Netflix).

**Pause after each line** stops the video at the end of every line so you have time to read. Press play to continue.

## Transcript

Press **Q**, or turn on **Transcript** in the quick menu, to see all the lines of the episode next to the video. Each entry shows both languages, follows along as you watch, and jumps to that moment when you click it. Blurred or hidden lines stay that way in the transcript too.

## Change how subtitles look

Open **Appearance** to change each line's size and color, plus the font, outline, background, spacing and distance from the bottom of the video. You see a live preview, and your changes are saved. **Reset defaults** puts everything back.

## Translation

Translation uses Chrome's built-in translator and needs Chrome 138 or newer. It runs entirely on your computer. The first time you use a language, Chrome downloads it; keep the tab open until it finishes. If translation isn't available for your languages, pick two subtitle tracks from the show instead.

For more control, open **Tracks** > **Advanced translation**. There you can choose which subtitle to translate from and see which languages are ready to use.

## Privacy

LingoByLine has no account, no tracking and no cloud service. Subtitles are read from the video player and kept only while the tab is open. Translation happens on your own computer.

## Good to know

- Which subtitles are available depends on the show and your country.
- On YouTube, LingoByLine works on normal video pages and can use both uploaded and auto-generated captions.
- **Forced** subtitles only cover signs or short foreign-language moments, not the whole show.
- Subtitles that are part of the picture (burned in or image-based) can't be used.
- LingoByLine doesn't show in the picture-in-picture window.
- It works in the full player only, not on browse pages, previews or Amazon product videos.

## Verification

The browser suite installs the unpacked extension in an isolated Chrome for Testing profile. It checks track selection, fixed subtitle positions, appearance preferences, seeking, provider changes, the player toggle and saved preferences, automatic starts, shortcuts, auto-pause, the transcript, and translation availability using controlled Netflix, Prime Video, HBO Max, Disney+, and YouTube responses.

```sh
npm ci
npx playwright install chromium
npm test
```

Earlier builds were checked live with the English and Traditional Chinese tracks on Netflix’s public *Stranger Things* trailer and actual Spanish-to-English translation in desktop Chrome. The HLS and DASH readers were also exercised with Apple’s BipBop and Shaka’s Angel One streams.

Still to check on the real sites:

- **Player button:** where it lands in each site’s control bar. The positions are based on each player’s current page structure; if one is off, the button floats over the video instead.
- **Netflix line jumps:** these go through Netflix’s own player.
- **Signed-in playback:** subscription titles on Prime Video, Disney+ and HBO Max.

## Related projects

- [Language Reactor](https://www.languagereactor.com/) is the reference for the dual-subtitle viewing workflow.
- [asbplayer](https://github.com/asbplayer/asbplayer) is an open-source subtitle study tool. Its [compatibility guide](https://docs.asbplayer.dev/docs/compatibility/) covers all four services.
- [MultiSubtitle](https://github.com/Arthur0099/MultiSubtitle-Chrome-Extension) is an open-source project focused on displaying a second Netflix subtitle track.
