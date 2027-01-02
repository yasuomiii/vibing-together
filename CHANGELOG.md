# Changelog

All notable changes to Vibing Together. Newest first.

## 2027-01-02 (2)

- **Fix recordings from a saved round:** after "Weitermachen" the recordings made earlier can be edited with "Stelle ausbessern" and get a voice effect. An effect that was on a recording when it was saved is part of its sound and stays. Service worker version 92.

## 2027-01-02

- **Fixed: recording could stop working during a round.** The microphone is now checked before every recording and restarted if it is gone (headphones unplugged or disconnected), paused by the phone (call), sends nothing or only total silence. If the device disappears, it is restarted right away, also on the host. Before, every attempt ended with "Ich habe fast nichts gehört".
- **Fixed: "Stelle ausbessern" at the very beginning of a line** (first quarter of a second) never started recording and hung.
- **Fixed:** a video that never reports that it has started no longer blocks the recording.
- Service worker version 91.

## 2027-01-01 (3)

- **Remove or ban:** players removed with the ✕ can now join again with the room code; in a round their takes and role are kept. A new red hammer bans a player from the room for good (it asks first). The help explains both.
- **Room code box:** it is shown again every time someone joins a room instead of staying closed for good.
- Service worker version 90.

## 2027-01-01 (2)

- **Room code easier to spot for players:** in the lobby the code and "Freunde einladen" are in a box right below "Du bist dabei". The cross closes the box; the code then stands in the top bar, and tapping it brings the box back. Remembered per device. The tutorial picture shows it. README: Dub Together named as a model. Service worker version 89.

## 2027-01-01

- **Patch notes sorted by importance:** new features first, then "Außerdem", and at the bottom "Kleinigkeiten (3)" with the number of small changes, which unfolds on tap (already open if there is nothing else). Everyone only sees what is new for them, also across several missed updates; without anything new there is no box. Service worker version 88.

## 2026-12-31 (7)

- **Patch notes in the update notice:** the large "Neue Version verfügbar" notice shows what is new in a box next to it (on phones below it), in all 7 languages. The box always has the same size; longer lists scroll inside. The small notice has a "Patch Notes" button that opens the same box. With "Später" the box is pulled into the small notice together with the rest. The large notice first shows them with the update after this one. Service worker version 87.

## 2026-12-31 (6)

- **Fix a part of a take, simpler:** the part is now selected in red directly on the big waveform. "Aufnahme" then records only this part, as often as you like; each attempt replaces the one before. The green "Fertig" button (in the place of "Weiter") ends it.
- **Selections can be moved:** drag the middle of a selection to move it without changing its size, also for the voice effect. Drag the edges to resize it, or drag beside it to draw a new one.
- **Tutorial and help:** new step "Stelle ausbessern", part of the voice effect mentioned, new pictures in all 7 languages. Service worker version 86.

## 2026-12-31 (5)

- **Voice effect for a part:** the part is now also marked in purple in the waveform on the recording screen, not only in the voice effect window. Service worker version 85.

## 2026-12-31 (4)

- **Fix a part of a take:** the new "Stelle ausbessern" button under the recording buttons shows your take as a waveform. Drag over a wrong word, then cut it out or record only this part again: your take plays from about 2 seconds before, then you speak. The new word moves to the place of the old one; if it is longer, the rest of the sentence moves back a little into the next pause. "Rückgängig" restores the take before. Service worker version 84.

## 2026-12-31 (3)

### Added
- **Voice effect for a part of the take:** "Nur ein Teil" in the voice effect window shows the take as a waveform; drag over the part that should get the effect.
- **Waveform:** the position line now also moves while the original plays. Tapping the waveform plays from that spot (original or own take).
- **Preferred roles:** a line below the roles shows about how many lines the selection means.
- **Room code for players:** everyone who joined sees the room code in the lobby and can copy the invite link.

### Changed
- **Auto-sync** places each sentence separately when the pauses of the take match the original. Otherwise the whole take is moved as before.
- **Imported subtitles** are shown to everyone in the room, whatever language they use. Lines that were translated automatically are marked while checking.
- **"Abgegeben!"** appears only after every take has arrived at the host. Until then it says "Wird gesendet …".

### Fixed
- The small update notice no longer covers buttons: it has its own space and waits until a round is over.
- Dub pack buttons no longer stick out of the card in medium-sized windows, and the top bar fits on very narrow phones.
- Service worker version 83.

## 2026-12-31 (2)

- **Imported subtitles** now replace both the original text and the automatic translation, during the recording, in the picture and in the preview. Lines missing in the file get the automatic translation. Checking the lines is optional and folded away. Service worker version 82.

## 2026-12-31

### Added
- **Import subtitles for a dub pack:** every pack in the lobby has a new "Untertitel" button. It opens an internet search for the movie's subtitles in a new tab and imports the downloaded file (.srt, .vtt or ZIP). The game finds the scene in the movie by itself and shows the text from the file under each line instead of the automatic translation. All lines can be checked and changed before saving, and the import can be removed again. Service worker version 81.

## 2026-12-30 (6)

- **Small update notice:** after "Später" it lights up only once again. Service worker version 80.

## 2026-12-30 (5)

- **Small update notice:** after "Später" it now lights up twice in quick succession instead of three times slowly. Service worker version 79.

## 2026-12-30 (4)

- **"Später" in the large update notice:** the color shrinks into the small notice faster (0.75 instead of 1.1 seconds), and the small notice then lights up three times instead of once, in a stronger purple in the light theme. Service worker version 78.

## 2026-12-30 (3)

- **"Später" in the large update notice** now lets the color and the text shrink down into the small notice at the bottom, as one soft blob of color. Devices set to reduced motion or without WebGL 2 keep the short fade. Service worker version 77.

## 2026-12-30 (2)

### Fixed
- Pack maker: the back-to-top arrow is at the bottom of the screen again (it had moved to the middle), and the large empty space at the end of the page is gone.
- The small "New version available" notice uses the full width on phones instead of wrapping into four lines.

## 2026-12-30

### Changed
- Lobby: a round "i" button next to "Dub packs" explains what dub packs are.
- Start page: the "Find dub packs" link is gone. The only way to GameBanana is now "Download dub packs" in the lobby. The tutorial shows this, too.

## 2026-12-29 (14)

### Changed
- The large "New version available" notice appears with an animation: the gradient grows from the middle, then the text and the button follow. The button lights up softly twice. "Later" fades the notice out.

## 2026-12-29 (13)

### Changed
- The large "New version available" notice is purple in the light theme, too, so the gradient is easy to see.

## 2026-12-29 (12)

### Changed
- "New version available" is now a large, see-through notice over the start page with "Update now" and "Later". In rooms and in the pack maker the small notice at the bottom stays.

## 2026-12-29 (11)

### Fixed
- Background music keeps playing without a break when a room is created or joined (it used to stop and start again).
- Background music continues at the same position after leaving a room for the start page, if the browser allows sound right away; otherwise it starts with the first tap, as before.

## 2026-12-29 (10)

### Added
- Tutorial: volume slider for its music and sounds. It starts with the volume of the background music (25 % by default).

## 2026-12-29 (9)

### Changed
- New, livelier background music with a whistled melody for the start page and the lobby (`audio/music/lobby.mp3`, made for this game). The generated music only plays if the file cannot be loaded.

## 2026-12-29 (8)

### Changed
- Start page: the tutorial has its own button at the top left, next to the question mark. On phones the buttons at the top are in two tidy rows.
- Tutorial: the last part takes 4 instead of 10 seconds.

### Fixed
- Tutorial: "Separate voices and background" is shown and clicked first, then "Done" appears.

## 2026-12-29 (7)

### Added
- Tutorial: own music (`tutorial/music.mp3`, made for this game) and sounds for clicks and scene changes, also when the background music is switched off. A speaker button turns both off.
- Tutorial: new scene about creating your own dub pack (separating voices, subtitles).

### Changed
- Tutorial: all pictures and texts match the current version (result screen, voice effect button, recording).

## 2026-12-29 (6)

### Changed
- Dub pack creator and subtitles: the green "Done" button is raised like the purple buttons, and the back-to-top arrow is round.

## 2026-12-29 (5)

### Added
- Dub pack creator and subtitles: an arrow at the bottom of the screen jumps back to the top.

### Changed
- Creating subtitles: the button turns green and says "Done" when the subtitles are ready. Another file, accuracy or language makes it usable again.

### Fixed
- Opening the creator or taking over subtitles now really starts at the top of the page.

## 2026-12-29 (4)

### Changed
- Dub pack creator: after separating the voices the button turns green and says "Done", so it is not pressed again by accident.
- Dub pack creator: the video chosen for the pack is already selected when creating subtitles.

## 2026-12-29 (3)

### Changed
- Dub pack creator: clearer instructions (upload the video first, then separate the voices).

## 2026-12-29 (2)

### Changed
- The former voice effect Choir is back as "Possessed 2".

## 2026-12-29

### Added
- Voice effects that suit series and films: Villain, Possessed, Behind the door, Thoughts and Old film.

### Changed
- The voice effect window is wider and less tall.

### Removed
- Voice effects Monster, Alien, Ghost, Whisper and Choir, which were hard to understand or sounded alike.

## 2026-12-28 (13)

### Changed
- Dub pack creator: videos longer than 15 minutes can be separated into voices and background too, after a warning and a second click.

### Fixed
- Dub pack creator: the selected option under "Sound" stays highlighted, and large video files under 15 minutes can be separated.

## 2026-12-28 (12)

### Added
- Dub pack creator: separate voices and background directly in the browser (on computers, videos up to 15 minutes).
- Voice effect window: a button that sets the pitch back to normal.

### Changed
- The video of the selected pack is sent to the players while they are still in the lobby, so a round starts faster.
- Role assignment "Random": characters nobody asked for are shared out evenly by lines among the players who chose "Surprise me".
- Clearer text for the role assignment "Fair".
- Tutorial: new pictures of the lobby.

### Fixed
- Playback on devices that report a wrong sound delay or whose sound output is stuck.
- Voice effect window: no more scrollbar at the bottom.
- Dub pack creator: several texts were always shown in German.

## 2026-12-28 (11)

### Added
- Voice: a pitch slider for your own voice and eight new effects (Monster, Alien, Ghost, Whisper, Choir, Underwater, Walkie-talkie, Megaphone). Slider and effect can be combined.
- Lobby: players see which dub pack the host has selected, with picture and name.
- Role assignment "Fair": everyone gets about the same number of lines.

### Changed
- Role assignment "Random" gives everyone whole roles; a character is no longer split between two players unless there are more players than characters or several players want it.

### Fixed
- Firefox without speakers or headphones: preparing a round no longer waits two seconds for every line.

### Removed
- Role assignment "In order".

## 2026-12-28 (10)

### Changed
- Lobby: the area for adding dub packs is above the loaded packs again.

### Fixed
- Lobby: the page scrolls normally again while the mouse is over the dub packs.

## 2026-12-28 (9)

### Fixed
- Dub packs: the highlighted pack is no longer cut off at the edge of the list after "Surprise me".
- Switches such as "All packs / Favorites": the purple field has the same space above and below.

## 2026-12-28 (8)

### Changed
- The translator is no longer downloaded when the page is opened (about 30 MB for every visitor), but in the lobby once a pack is selected. It is still ready when the game starts. Privacy notice adjusted.
- The button of the selected pack matches the other buttons when pressed: even edge, white text, green that keeps the text readable.

### Fixed
- Pack maker: opening the guide or the links no longer stretches the box next to it.

## 2026-12-28 (7)

### Changed
- **The translator is ready before the game starts.** Computers download it when the page is opened, for the language that is set; changing the language downloads the new one. In the lobby the selected pack is already translated, for the host and for phones that have joined.
- Privacy notice: explains what is downloaded for the translation and where it is stored.
- The button of the selected pack is a lighter green.

## 2026-12-28 (6)

### Changed
- Lobby: "Assign characters" with the preferred roles is above the dub packs again, so it no longer moves down when there are several packs. The bottom bar always stays at the bottom of the screen.
- Dub packs: "Select" comes before "Preview". The selected pack has a green button that looks pressed in.

## 2026-12-28 (5)

Full review of the whole code: bugs fixed, dead code removed.

### Fixed
- **Rounds.** Sounds, pictures and recordings still on their way from the previous round no longer end up in the next one. Big transfers are no longer dropped after a minute on slow connections.
- **Reconnecting.** Many recordings are sent one after another, so none get lost after reloading. Whoever reconnects right at the premiere now gets the result, too.
- **Recording.** Stopping a second recording immediately no longer uses parts of the previous one. Auto-sync takes silence at the start of the original line into account again.
- **Host.** Removing your own device with the ✕ no longer locks it out of the room. The card of a removed player disappears. No false warning when a round ends while saving. If a room cannot be started, you return to the start page.
- **Lobby.** The pack list no longer jumps when you star a pack.
- **Joining.** Tapping "Back" while connecting really cancels; old error messages disappear.
- **Pack maker.** Changes made after building are included when you use or save the pack. Choosing another video while one is loading no longer shows a false error. Subtitle lines after the end of the video are skipped.
- **Subtitles tool.** Leaving the page stops the recognition for good.
- The microphone processing stops completely after leaving, generated music no longer plays missed notes at once, and local storage recovers after an error.

### Removed
- Unused functions, texts and styles.

## 2026-12-28 (4)

### Changed
- **Translation without an outside service.** Subtitles are now translated locally with the technology of Firefox Translations (`vendor/bergamot`) instead of MyMemory: no daily limit, no text leaves the devices, all seven languages in every direction. Phones let the host translate. Privacy notice updated.

### Fixed
- In long movies some lines were never translated: once the daily limit of the old service was reached, those lines were not tried again. All lines are now translated ahead of time, starting at the current one, and failed downloads are retried.
- The language is recognized from the whole scene, so short lines are no longer mistaken for another language.

## 2026-12-28 (3)

### Changed
- **Things are where you need them.**
  - Lobby: choosing a dub pack comes first, then the characters. The list of packs is above the upload area, the filter only shows with two or more packs. "Remove this device" moved from the top to the bottom of the player box.
  - Player lobby: microphone check and noise filter, preferred roles, then "I'm ready", which stays visible with many roles.
  - Result: player names are no longer shown twice, so the picture is bigger.
  - Phones: room code next to the QR code; no more single buttons in a second row in the pack maker.
  - Help: "Close" is always visible.

## 2026-12-28 (2)

### Changed
- **Calmer result screen for the host.** One row of four smaller buttons instead of six large ones: "Watch again" (for everyone / just for me), hide roles, "Save" (video / audio only) and back to the lobby. The second pause button in the bottom bar is gone; key P still works. The picture is bigger.
- On phones the picture uses the full width without black bars, and all buttons are visible at once.

### Fixed
- Arrow keys now move through the small menus (voice effects, save, watch again).

## 2026-12-28

### Added
- **Premiere controls for every scene.** Pause, progress bar, arrow keys, and tapping the picture (left: back, middle: pause, right: forward). In short scenes all devices pause and jump together.
- **Hide voiced roles** (eye button next to "Watch again"): the picture gets bigger. The frame now matches the shape of the video.
- **Several preferred roles** per player.
- **Roles of missing players are kept.** When continuing a saved game, the host chooses per missing player: keep the role (default) or hand it over. Whoever joins later with the same name continues there, even in the middle of a round.
- **Saved game as a file** ("As a file" in the lobby); it is loaded like a dub pack.

### Changed
- **One character at a time.** Each player records all lines of one character before the next one starts.
- **Voice effects** are available from the start; every round begins with "None".
- **Saving as video is much faster** for formats that used to be converted in real time (Ogg packs, short WebM, MKV content): about 4 to 14 times real time in tests, and it goes on in a hidden tab. New: `js/transcode.js`.
- **Firefox and browsers based on it** save MP4 with AAC sound (`vendor/aac`), which every player can open.

### Fixed
- **Choppy recordings.** The noise filter ran live while recording and swallowed quiet or whispered syllables. It now runs afterwards on the untouched recording and keeps part of the original. Larger audio buffer, no cut-off line endings on slow devices, and a hint if the device was overloaded.
- Saving a movie fell back to real time when the final check of the file took longer than 30 seconds, or when temporary storage failed.
- A long, steady scream was reported as "heard almost nothing".
- Key P did nothing right after clicking a button. Hosts without speakers got stuck in Firefox while the room was created.

## 2026-12-27

### Added
- **Whole movies.** Videos up to 1300 MB (about 2 hours) work from start to finish: build the pack, record, watch, save. Scenes longer than 15 minutes (`game.longSec`) never load the movie or its sound into memory: files are read piece by piece (`js/media.js`, `js/zip.js`), the sound is mixed while playing (`js/longplay.js`), with pause and seek. Phones fetch their lines one by one and see still images.
- **Saved progress.** Every take is stored on the host's device right away (`js/saves.js`), so nothing is lost after a crash. "Save & quit" during recording, then "Continue" in the lobby picks up at the first open line, also with other devices. Short rounds that end normally clean up after themselves; movies and saved rounds stay until deleted.

### Changed
- **Saving as video** keeps the original pictures and only replaces the sound for MP4 (H.264) packs, and for long WebM packs: no quality loss, and a 2-hour movie takes about a minute instead of 2 hours. The file is checked before it is downloaded.
- Limits: video 1300 MB, ZIP 2600 MB, 5000 lines per pack.

### Fixed
- Saving other formats failed at the very end in recent Chrome versions and then recorded everything a second time.
- Saving could cut off the video when the browser was slower than real time or the tab was in the background.
- Lines longer than 50 seconds lost their beginning; takes over 125 seconds never reached the host.
- The result stayed black for Ogg videos when the host had reloaded the page and did not play along.
- Subtitle files in the old Windows encoding lost their umlauts.
- Pack maker: slow with many lines, and the pack could be built before the sound was read.
- Recordings of players who leave during a round stay in the result; those of kicked players do not.
- English: "Zeile 1/3" is now "Line 1/3". On narrow phones the top bar no longer overflows during a game.

## 2026-12-12

### Added
- **Tutorial** ("Tutorial ansehen" in the start page footer): about 84 s animated walkthrough, no audio, all 7 languages. The script (`js/tutorial.js`) and the pictures (`tutorial/*.webp`, only the page language) are loaded only when someone taps the link.
- **Privacy notice** (link "Datenschutz" in the footer and on the join page), all 7 languages; service names link to their own privacy pages.
- **"What are dub packs?" dialog** behind "Dub-Packs finden" (start page and lobby), with "Don't show again".

### Changed
- Start page: one calm footer line, dub pack link next to "Raum erstellen", calmer "Dub-Pack erstellen" button (purple border).
- Pack maker: example placeholders in the title and name fields. Join errors without an answer from the host now include a short tip.

## 2026-11-28

### Changed
- **Code audit (no change to look, texts or behavior).** Whole code base checked for errors, dead code and needless work.
  - `style.css`: removed leftovers of the old background sparks (`.bg-spark-*`, their variables and keyframes) and unused rules (`.mk-tools`, `.mk-warn-t`); merged duplicate and overridden rules (icon buttons, pack rows, preview bars, host bar, modal padding, favorites bar).
  - Translations: removed keys no language uses (maker, subtitles, "Leertaste", "Nur Favoriten").
  - Small fixes: a removed local player no longer keeps redrawing on language change and frees its scene data; a replaced subtitle video stops playing; the microphone output node is released on stop; MP4 export no longer leaves a hidden video behind if audio preparation fails.
  - `motion.js`: the page-wide observer now needs one search per inserted element instead of six.
  - Service worker version 34.

## 2026-11-21

### Added
- **Shared pack preview.** When the host taps "Preview" in the lobby, the preview now plays on all connected devices at the same time. Everyone sees and hears what is coming up.
  - The host sends the small data first (sound, texts, stills), then the video, using the same transfer and phone cache as a normal round. A video loaded for the preview is not sent again when the round starts.
  - The host sees how many devices are ready and can start at any time ("Start now"). Otherwise it starts when everyone has the video or after a short wait (`game.previewWaitMs` in `config.js`).
  - The start is synchronized with a lead time, like "Watch again" in the premiere.
  - Devices without the video at the start get a simple version (sound, text, stills) until the end.
  - Only the host controls pause, continue, seek and close. Players see "Preview from the host" with a progress bar.
  - New host button "Watch only on my screen" keeps the preview local (nothing is sent).
  - Starting a round or changing the pack ends the preview everywhere. Lobby music is paused during the preview.
- Maximum video size for transfer to phones raised to 100 MB (`limits.maxBlobBytes`).

- **Subtitles switch** ("CC") in the preview and in the settings, saved per device.
- **Switch the language inside a room** without reloading, so nobody gets kicked out.

### Changed
- **Fluid motion everywhere (new `js/motion.js`, look unchanged).** Selector highlights glide between options; lobby players, pack lists and chips slide into their new places while new entries fade in and removed ones fade out; the old view now fades out as the new one fades in; dialogs grow out of the button that opened them and shrink back; counters and button state changes move briefly; selected role and effect chips spring slightly. Everything respects reduced motion, is skipped while recording, and is cached for offline use (service worker version 21).
- **Visual polish (look and motion only, no changes to features or texts).**
  - Shared motion values (durations and easing) at the top of `style.css`; all buttons, round buttons, role chips and switches now react to hover, focus and press in the same rhythm.
  - Soft fade-in when switching between the start page and the join page; shorter, calmer view transitions in the lobby, recording and result views.
  - Windows fade in without moving the backdrop and never grow taller than the screen (inner scrolling on small phones). Notifications and progress bars no longer overshoot.
  - Lobby bar on phones is one row instead of a tall block; on very narrow phones (360 px) the title makes room for the room code so nothing is cut off.
  - Recording view: the main action stands out (record, then "Done"); "Original", "My take" and "Back" are quieter.
  - Result view: title, picture, speaker chips and buttons appear one after another.
  - Contrast raised to WCAG AA in both themes (hint text in dark, red record button, red/green/orange texts in light).
- Phones with a notch or rounded corners: the top bar, the background and the host stage now respect the safe areas (nothing is hidden under the notch or the bottom bar). The PC layout is unchanged.

### Security
- Player IDs are now secret between the phone and the host; other players only get a public ID.
- Player names are cleaned (no invisible or direction-changing characters, limited stacked accents).
- Incoming data from other devices is checked more strictly: line lists, colors, recordings (length and loudness) and message rate. Spamming devices are disconnected, and the number of connections is limited.
- Pack import is protected against oversized or manipulated ZIP files and overly long audio lines.

### Fixed
- Recording view: "Original", "My take" and "Back" have their 3D edge back (dark, same height and press feel as "Record" and "Next"). Buttons no longer all bounce at once when they are re-enabled after recording or playback; only a button that really switches state (Record/Stop, Original/Stop, My take/Stop) springs briefly. Moving to the next or previous line now slides the line counter, role and caption in the direction of travel instead of switching hard (service worker version 29). "Original" and "My take" now have a solid dark fill instead of a see-through one (service worker version 30).
- Lobby: when switching between "All packs" and "Favorites", the fading copies of removed packs no longer flash over the bottom bar (they are cut off at the bar's edge).
- Wish roles (and warning notes) faded in twice when they re-appeared, e.g. when switching "Allow wish role" off and on, or "Random" / "In order". The fade-in was started backwards and then jumped back; it now plays once. The same fix applies to the spring of selected chips and the theme button (service worker version 31).
- **Help window.** A "?" button at the top left of the start page opens a short explanation of the game and of the buttons (lobby, recording buttons, the icons at the top such as noise filter, settings, full screen, language, and the result). Translated into all seven languages.
- **Voice effect resets every round.** Each new round starts without a voice effect, so it can no longer be left on by accident. A scene that is re-sent after a dropped connection does not reset it.
- **"Watch now" / "Next" on the host screen** is now triggered with the **P** key instead of the space bar (the key hint on the button says P).
- **Language is locked during a round.** The language can still be changed any time on the start page and in the lobby, but not while a game is running (the settings show a short note instead). Service worker version 33.
- Pressing record and stop very quickly no longer shows "Recording could not be processed"; the empty take is ignored and the "hardly heard anything" hint appears instead (service worker version 28).
- **Motion fixes.** Fading-out copies of the old view, closed dialogs and removed list entries no longer replay their fade-in animations; views with their own staggered entrances (lobby, loading, result) no longer fade in twice; redrawing the same view (language switch, a player joining mid-round, replaying the result) no longer fades out and in again; list entries without a stable key are no longer faded out and in at the same time; the selection spring on role and effect chips only plays when the selection really changes. Service worker version 27. Lobby lists rebuilt on a simpler, measured approach: positions are taken right before and right after each redraw, so packs (select, favourite, filter, delete, random), player cards and preferred roles glide from where they really are, even when a second redraw follows or the whole card moves because something above it changed height; the lobby cards themselves now slide instead of jumping, and the page no longer jumps when the content gets shorter while scrolled to the bottom. The player count text fades softly on every change. Lobby: the preferred-role section and notices now fade in gently when they appear (only then, never twice), and keyboard focus stays on the same role button after the list is redrawn. Dialogs (settings, information, preview) are simpler and more reliable: background and window fade in at the same speed (the window only springs slightly), and closing fades the whole dialog out together; the grow-from-button effect was removed. Dialogs: the window now becomes visible together with the dimmed background when opening, and fades out together with it when closing (before, the screen went dark first and the window arrived late, or vanished before the background). When an old view fades out, the new one no longer fades in as well (it only rises slightly), so there is no dip in brightness.
- Lobby music was too loud for the first 1 to 2 seconds. It now fades in cleanly.
- Pack delete now asks for a second tap ("Sure?") to avoid accidental deletion.
- Translation errors are no longer cached, so a failed translation can be retried.
- Several smaller fixes from a full code review: audio of a stopped video, wake lock handling, name length limit from config, cleanup when leaving a game, keyboard focus in the info dialog, contrast of a text color in the light theme, unused translation keys removed.

## Earlier

- Reconnecting phones (screen lock, signal loss, page reload) and "Rejoin?" prompt.
- Pack preview for the host, pack favorites, random pack and preferred role.
- Dub pack maker with subtitles (Whisper in the browser), background music, and six more interface languages.
