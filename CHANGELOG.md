# Changelog

## 2.0.0

- **Word cards.** Pause and hover over a word in line 1 for its meaning in context, dictionary form, pronunciation and examples. Click the word to pin the card. Chrome generates cards on your computer for English, French, German, Japanese and Spanish subtitles. Word cards require desktop Chrome 148 or newer and a device that can run its built-in model.
- **Word and phrase recognition.** The model can group Japanese subtitles into larger units after you pause, keeping verbs with their endings. A card can also highlight a full expression such as “give up.”
- **Explanation language.** Choose **Explain words in** under **General**. The default is English. Chrome translates English explanations on your device for supported languages the model cannot write directly.
- **My words.** Star a card to save the word with its subtitle and scene. Saved words are underlined in later subtitles, including some Japanese inflections. Search or filter the list, add notes, use **Open scene** where available, and export the entries shown as Anki TSV or CSV.

- **New player button.** A two-part button sits in each site's control bar, before its subtitle button: the left half, with the LingoByLine name and logo, turns it on or off, and the right half opens options for the video. Its outline is white when off and green when on, and its tooltip says why when it is on with nothing to show. It floats over the lower right of the video if the control bar can't be found.
- **First-run card.** The first time you play something, a card asks for your two languages and turns LingoByLine on for all five sites.
- **Toolbar popup.** The popup has a switch for the site you're on, your languages and the other sites again.
- **On/off switch in the settings header**, visible on every tab.
- **S turns LingoByLine back on** right after you turn it off on the same page, while the message that confirms it is showing. On a site that is already off, S stays with the site's own player.
- A short message confirms when LingoByLine is turned on or off.
- Fixed the Appearance sample showing oversized text when part of the video was off screen or the video had not started.
- **Options popover.** Use the right half of the player button to pick tracks, show, blur or hide each line, and toggle **Pause after each line**, **Transcript** and **Word cards**. Line 2 offers **None** or translation into your native language when available. **All settings** opens the full panel. In a small player or when the button floats, it opens settings directly.
- Refined the two-line logo and softened the default subtitle colors: line 1 is a warm off-white and line 2 a muted green. Colors you chose yourself are kept.
- Added a switch to turn all keyboard shortcuts on or off while keeping their bindings.
- **A custom choice follows its tab.** Subtitles you pick in **This video** stay with that browser tab as a language pair. Later videos there that have the same languages start with it, and a reload keeps it, until you select **Use defaults**.
- **One line by default.** Choose **None** as the native language, in **General** or the popup, to show a single line on every video. **Save languages as defaults** keeps a single-line choice too.
- **Apply to this video** is available only when your choice differs from what is playing.
- **General** shows when the current video uses a custom selection, with **Use defaults** beside it.
- **Translation ahead of playback.** A complete subtitle track is translated in the background, a batch of lines at a time, starting from where you are watching. Lines are translated as they play until their batch is ready.
- The site's own subtitles stay on screen while LingoByLine has nothing to show, for example when a title lacks your learning language.
- **Taigi as a default language.** Taigi is in the language lists and matches a title's Taigi (`nan`) subtitle tracks, in Han characters or Roman Orthography. A site's own name for these tracks, such as "Min Nan Chinese (Taiwan)", reads "Taigi". Chrome has no Taigi translator, so it needs a title that carries Taigi subtitles.

## 1.1.0

- Renamed Intersubs to LingoByLine and introduced the two-line subtitle logo.
- Updated the appearance preview to show Japanese above English.
- Set the default second subtitle line to 66% of the base size. Saved preferences are preserved.
- Released the source under the MIT License.

## 1.0.0

The first release of Intersubs.

- **Two subtitles at once** on Netflix, YouTube, Prime Video, Disney+ and HBO Max, each in its own fixed spot near the bottom of the video.
- **One-click switch in the player.** An Intersubs button sits in each site's control bar, or floats over the video if the bar can't be found. Each site remembers whether Intersubs is on.
- **Default languages.** Pick a learning language and a native language once; every show starts with them. When a show has no subtitles in your native language, Chrome translates the top line on your computer.
- **Practice tools.** Replay a line, go to the previous or next line, pause after every line, and show, blur or hide either line.
- **Keyboard shortcuts** (A, D, R, S, 1, 2, P, Q) that only work while Intersubs is on and can be changed in **Shortcuts**.
- **Transcript** of the episode next to the video. Click a line to jump there.
- **Appearance settings** for size, color, font, outline, background, spacing and position, with a live preview.
- **Toolbar popup** to switch Intersubs on per site, choose your languages and open the player settings.
- **Private.** No account, no tracking, no cloud service.
