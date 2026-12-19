# Prompter + Garmin remote

A teleprompter that runs in Safari on an iPad or iPhone (installed to the home screen, no App Store),
controlled from a Garmin watch.

```
Garmin watch ──Bluetooth──> iPhone (Garmin Connect app) ──internet──> Supabase Realtime ──> iPad/iPhone prompter
Phone or laptop "Send to Prompter" page ─────────────────────────────> Supabase Realtime ──> prompter
```

## Folders

| Folder | What it is |
| --- | --- |
| `web/` | The prompter (`index.html`) and the phone send page (`send.html`). Plain HTML/JS, no build step. |
| `garmin/` | The Connect IQ watch app (Monkey C). |
| `test/` | A local stand-in for Supabase and an end-to-end test (`node test/e2e.js`). |

## Getting text in (the main complaint about other apps)

1. **Paste**: copy the script anywhere (Google Docs, Notes, Word, email), open the prompter, tap **Paste script**. On a Mac, Universal Clipboard means you can copy on the Mac and paste on the iPad.
2. **Open file / drag and drop**: Word (`.docx`), PDF, `.txt` and `.md` files are read on the device; nothing is uploaded. Only the text is taken: pictures, shapes and charts are skipped, and so are PDF page numbers. Lines that wrap in a PDF are joined back into paragraphs. Older `.doc` and Pages files aren't supported (save as `.docx` or PDF). A scanned PDF has no text in it, and the app says so.
3. **Send from phone**: tap **Send from phone** on the iPad and scan the QR code. The phone page has its own Paste button; tap **Send** and the phone shows "On the prompter ✓" once the iPad has it.

The text is tidied automatically (markdown symbols, extra blank lines, stray spaces). Each line becomes a paragraph, which is what the rewind and next buttons jump between. Lines in `[square brackets]` show in amber as stage directions. Replaced scripts are kept under **Recent scripts**, so nothing is lost.

## Reading guide and mirror

- **Red line, moving (default)**: the text stays still and a red line travels down it at reading speed. When the line gets low, the page glides up and the line carries on near the top.
- **Red line, fixed**: the classic style; the line stays put and the text scrolls under it. Switch with the **Line** button in the toolbar. Speed, rewind and the watch work the same in both.
- **Roll-in**: when he starts from the top, the text glides up from the bottom of the screen and settles into reading speed a little before the first line reaches the reading line. There is no count-in.
- **Start and end**: the top of the script is 3 blank lines above the first line (that's where **Top** goes), and scrolling stops 3 lines below the last line instead of running on into empty space.
- **Mirror** flips the text for beam-splitter glass. The on-screen messages flip too. The setting is remembered on that device.
- **Hiding the controls**: tap **▾ Hide**, swipe down on the control bar, or press H. A small handle stays at the bottom; tap it to bring them back. Tapping the text still plays and pauses while they're hidden. The choice is remembered.

## Watch controls

| Button | Action |
| --- | --- |
| START | Play / pause (rolls in from the bottom when starting from the top) |
| UP | Rewind to the start of the paragraph and pause (press again to go one more back) |
| DOWN | Next paragraph |
| BACK | Rewind, same as UP |
| hold UP | Scroll up smoothly until you let go (pauses while scrolling, carries on playing after if it was playing) |
| hold DOWN | Scroll down smoothly until you let go |
| hold START | Back to the top |
| hold BACK | Close the app (after about a second, while you're still holding) |

Until the watch has reached the prompter once, its screen shows the time, the pairing code just below it
and a one-line status (the last command, with a dot: yellow sending, green sent, red failed and why).
After the first command gets through, the code goes away and the screen shows just a large time
(with a short red reason under it if a press fails). Touch and hold the screen to see the code again for
10 seconds, e.g. to pair another iPad. Speed is set on the touchscreen: the band across the top is the
**Faster** button, the band across the bottom is **Slower**. Tapping the middle plays/pauses;
swipe right = rewind, swipe left = next.
If the watch's touchscreen is switched off in its settings, speed can only be changed on the iPad.

Every press gives a short buzz, so he knows it registered without looking. **Two long buzzes mean the command did not reach the prompter** (usually the phone's Bluetooth or internet), and the watch screen says why.

Commands take roughly half a second to two seconds to arrive, because Garmin routes every request through the phone. The controls are designed around that: each press is one clear action. Hold-to-scroll works too, but the "stop" takes the same route, so the text runs on for that half second to two seconds after you let go. If a "stop" is ever lost, the next press stops the scroll, and the prompter stops by itself after 15 seconds.

Supabase accepts each command with an empty "202 Accepted" reply. Garmin Connect can't read an empty reply and reports it as error -400, so the watch counts -400 as delivered.

The prompter also accepts a keyboard or a Bluetooth presentation clicker: space = play/pause, ↑/↓ = speed, ← = rewind, → = next, Home = top, M = mirror, H = hide or show the controls, Esc = back to the script.

## One-time setup

### 1. Supabase (the free relay)

1. Create a free project at supabase.com.
2. In **Project Settings → API**, copy the **Project URL** and the **anon public** key (or the publishable key).
3. Check **Realtime → Settings** allows public channels (on by default). No tables or SQL are needed; only Realtime "broadcast" is used.
4. Put both values into `web/config.js` and `garmin/source/Config.mc`.

The key is a public key by design. Anyone who has it *and* the 6-character pairing code could send play/pause commands to that prompter, nothing more.

### 2. Host the web app (needs HTTPS)

Any static host works. GitHub Pages: push the repo, then **Settings → Pages**, and serve the `web/` folder
(or copy its contents to the repository root). Then on the iPad or iPhone, open the URL in Safari → **Share → Add to Home Screen**.
It then opens full screen like an app and works offline (only the remote link needs internet).

When you change any web file, bump `VERSION` in `web/sw.js` so installed copies update.

### 3. Build and install the watch app

1. Install Visual Studio Code, the **Monkey C** extension and the **Connect IQ SDK** (via the SDK Manager), and create a developer key when prompted.
2. Open the `garmin/` folder. Open `manifest.xml`, run **Monkey C: Edit Products** and tick his watch model.
3. **Monkey C: Run** opens the simulator. In the simulator, **Settings → Connection Type** must allow the internet for web requests to work.
4. **Monkey C: Build for Device**, connect the watch by USB and copy the `.prg` file into `GARMIN/APPS` on the watch.
   Or publish it privately (as a beta app) on the Connect IQ Store, which avoids the USB step.
5. On the iPhone, the **Garmin Connect** app must be installed and allowed to run in the background with Bluetooth on.

### 4. Pair (once)

Open **Prompter Remote** on the watch: it shows a 6-character code. On the iPad tap **Remote** and type that code, then **Pair**.
Press START on the watch to test.

## Testing locally

```
cd test
npm install
node e2e.js           # checks paste, Word, PDF, phone send, every watch command, hold-to-scroll, roll-in, start and end limits, pairing, keyboard, red line, hiding the controls, mirror
node mock-supabase.js # then open http://localhost:8787 to try it by hand
```

The test sends exactly the request the watch makes, to a local copy of the Supabase broadcast API.

## Not yet checked

- Hold UP on a real watch: Garmin uses a long UP press as its menu shortcut. The app treats that menu
  press as "UP is being held", but this has only been tried in the simulator.
- The watch app builds for every product in `manifest.xml` (Connect IQ SDK 9.3.1) and was tried in the
  simulator and on a fenix 7; the other models have only been seen in the simulator.
