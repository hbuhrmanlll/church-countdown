# Jericho

A free church presentation app. Run the countdown and announcements before service, then put song words, Bible verses, and messages on the big screen. No account, no install, nothing to buy.

The name comes from Joshua 6, where the walls came down after the people worshipped together.

**Use it:** https://hbuhrmanlll.github.io/church-countdown/

## What it does

- **Three kinds of countdowns:** every week (like Sunday at 10:30), one date (like Christmas Eve), or a set length (like a 10 minute break).
- **Your words, anywhere.** Add up to 12 pieces of text. Drag them on the preview. Pick from 10 fonts, any color, any size. Set each one to show while counting, at zero, or always.
- **Announcement slides.** Up to 20 announcements (paste a bunch at once) take turns on screen with a small timer. When the time gets close (3 minutes by default, you can change it), the slides fade out and the full countdown takes over.
- **Livestream overlay.** Turn on a see-through background, then add the link to OBS as a Browser Source. Only your words and numbers show over your video.
- **Works without internet.** After the first visit, the app is saved on the device, so a Wi-Fi drop won't blank the church screen. You can also install it like an app.
- **QR code** on the Share tab, so a volunteer can open the countdown on a phone or the booth computer.
- **Numbers only** if you want. Remove all words, or hide the numbers and keep the words.
- **26 backgrounds.** Moving and still ones, including soft lights, waves, color drift, solid color, gradient, spotlight, and color corners.
- **Per-slide looks.** Each announcement slide (and each worship song) can have its own background and its own way of coming in (fade, rise, zoom, slide, blur, or drop), or use one for all.
- **Original 18 animations.**
  - **Epic:** lightspeed, arena lights, glory rays, glory clouds, light tunnel, heartbeat, galaxy, and fireworks. Big, bold motion made for the room and the livestream.
  - **Calm and classic:** soft glow, candlelight, snowfall, still waters, morning light, northern lights, rising embers, night sky, stained glass, and halo rings.
  - Pick colors, speed, and how much is going on.
- **Build up to zero.** In the final minute the background speeds up and brightens, then a soft burst of light fills the screen at zero (one slow fade, never a strobe).
- **The link is the save file.** All settings ride inside the link (after the `#`), so nothing is stored on a server and no account is needed.
- Made for projectors: text scales to any screen size, the screen stays awake, and the mouse hides itself.

## Worship (running the service)

Press **Worship** in the switch at the top. The screen has three columns:

- **Schedule** (left): everything in today's service, in order. Add items with **Find a song online**, **+ Song**, **+ Verse**, **+ Words**, and **+ Video**. The **Timer & Announcements** item plays your whole countdown show, slides and all.
- **Pre-stage** (middle): the slides of the item you picked. Click a slide to put it on stage. **Jump to** buttons take you to Verse 1, Chorus, and so on. Every slide has a **✎ Edit** button for quick fixes, even while it's on stage.
- **On stage** (right): what the room sees now, big **Back** and **Next** buttons, **Hide words**, **Black screen**, **Logo**, and a preview marked **Up next →**.

The slide on stage has an **On stage now** bar and a solid white border. The next one has an **Up next →** bar and a dashed border. Words and shapes mark them, so you never have to tell colors apart.

Press **?** at the top for help, or to take the short tour again. You can skip the tour at any tip.

### Songs

- Every song starts with a title slide: **Song: name**, then **Artist: name** a bit smaller.
- Songs use 2 lines per slide by default, with big words. You can pick 3 or 4 in the song editor.
- **Find a song online** searches LRCLIB, a free lyrics site. Each result shows who sang it. Online lyrics have no labels, so Jericho guesses **Verse**, **Chorus**, and **Bridge** from the pattern of the song (the part that repeats is the Chorus). Change any label with one click before you save. Check the words before Sunday, since they come from recordings. If a song isn't there, use the Google search link or paste the words yourself.

### Bible verses

Press **+ Verse**, type a reference like `John 3:16-18`, and press **Get verses**. Pick 1, 2, or 3 verses per slide.

- Free and ready now: **BSB**, **WEB**, and **KJV**.
- Want the **NLT** or another licensed version? Open **Settings → Bible verses** and follow the steps to get a free API.Bible key. The key stays on this computer and is left out of backups.
- The **NIV** is not part of API.Bible's free plan. Paste NIV verses in with **+ Words**.

### PowerPoint, PDF, and slide pictures

Press **+ Slides** and drop in the pastor's or speaker's slides:

- **PowerPoint (.pptx):** Jericho rebuilds each slide from its words, pictures, shapes, and background, right in your browser. Most slides look just like PowerPoint. Charts and diagrams may not show, and Jericho tells you which slides had them.
- **PDF:** every page comes in exactly as it looks.
- **Pictures:** for an exact copy of a fancy deck, in PowerPoint choose **File → Export → PNG → All Slides**, then pick all the pictures. They go in order by name.

Animations don't carry over. Each slide shows its finished look, with every bullet showing. Videos inside slides don't come over either, so add them with **+ Video**. Older `.ppt` files need to be saved as `.pptx` first, and Keynote decks can be exported to PDF.

### Stage screen and livestream

- **Stage screen** opens a window for the band or speaker: the clock, the words now, and the words coming next.
- **Livestream** opens a lyrics bar on a green background. In OBS, add a **Window Capture** of that window, then add a **Chroma Key** filter. Only the bar shows over your video.

### Countdown before service

Use the **Timer & Announcements | Worship** switch at the top. Put the **Timer & Announcements** item on stage and your whole show loops on the projector while you get songs ready in Pre-stage.

### Your own pictures and videos

Pick **My picture or video** as a background (for the countdown, one announcement slide, the whole plan, or one song) and add a JPG, PNG, or MP4 from your computer. Videos loop without sound. Files are saved in this browser on this computer (IndexedDB). They are not uploaded, and share links and backup files don't include them.

### Videos in the plan

Press **+ Video** in the Schedule. Pick a saved video file (best: works offline, no ads, plays with sound) or paste a YouTube link (needs internet; YouTube may show ads, and some videos can't be played outside YouTube). **Play on screen**, **Pause**, and **Start over** control the projector, and P plays or pauses. Black screen also pauses the video. If the browser blocks sound, click the projector window once. Showing videos in church may need a video license (for example CVLI), which is separate from a CCLI song license.

### Song credits (CCLI)

Only show songs your church is licensed to use. If your church has a CCLI license, open **Settings → Church setup** and type your license number. Each song then shows a small credit line (song name, writers, copyright, CCLI song number, and your license number) on its first or last slide. Jericho keeps a song log each time a song goes on stage. **Settings → Song report** downloads it as a spreadsheet to help with your CCLI report. You still send the report on the CCLI website.

### Install it and keep your songs safe

In Chrome or Edge, press **Install app** (or the install icon in the address bar). Jericho gets its own icon and window and works without internet. Your songs, Schedule, timer show, and pictures are saved on this computer between sessions. Use **Settings → Backup** now and then to save one file with all of it (videos too, if you check the box). Opening that file on another computer brings everything back.

## Keyboard (on the big screen)

| Key | Does |
| --- | --- |
| F | Full screen on or off |
| Space | Start or pause (set length timers) |
| R | Restart (set length timers) |
| Esc | Leave full screen |

## How it's built

Plain HTML, CSS, and JavaScript. No build step, no outside services, no tracking. Hosted on GitHub Pages straight from the `main` branch.

- `index.html` – the page
- `js/config.js` – settings, link encoding, and the checks that clean up anything read from a link
- `js/scenes.js` – the background animations (all drawn in code)
- `js/render.js` – draws the countdown screen
- `js/editor.js`, `js/ui.js` – the editor
- `js/templates.js` – starting points
- `sw.js` – the update keeper: saves whole versions on the computer and only switches when the user presses Update now (Settings → Updates). It has no version number in it, so browsers don't swap it on every release.
- `js/updates.js` – Settings → Updates: check, release notes, the reminder switch, version history, and going back
- `changelog.json` – plain-language notes for every version (newest first)

Releasing a version: add an entry at the top of `changelog.json`, then run `python3 tools/bump-version.py X.Y.Z`. That sets `?v=` everywhere and writes `version.json` with the full file list. After merging, a GitHub Action tags the release (`vX.Y.Z`), so older versions can be downloaded again from Settings → Updates.
- `js/vendor/qrcode.js` – QR code maker by Kazuhiko Arase (MIT License)

To run it on your own computer, serve the folder with any static web server (for example `python -m http.server`) and open `http://localhost:8000`.

## Credits and licenses

Made by Harry Buhrman (HB3). Code: MIT License (see `LICENSE`).

Fonts (all SIL Open Font License 1.1, files from Fontsource): Outfit, Montserrat, Space Grotesk, Oswald, Bebas Neue, Fraunces, Playfair Display, Cormorant Garamond, DM Serif Display, Great Vibes, Figtree. License texts are in `fonts/licenses/`.

All animations, the chime sound, and the icon are original and made in code for this project.

PDF import uses Mozilla's pdf.js (Apache License 2.0), in `js/vendor/pdfjs/` with its license. Its built-in fonts are Liberation (SIL Open Font License) and Foxit (BSD-style license); see the license files in `js/vendor/pdfjs/standard_fonts/`.
