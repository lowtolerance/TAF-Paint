# TAF-Paint

Draw 80 × 25 CP437 artwork with a keyboard or a click-capable terminal.
Node 24 or 26 runs the included TAF 1.3 runtime directly. No npm install is needed.

```sh
git clone https://github.com/lowtolerance/TAF-Paint.git
cd TAF-Paint
npm start -- skyline
```

**S** writes skyline.paint.json and skyline.ans in the current directory.
Start with the same name to resume the editable project. Saving replaces that
project and its export. Set TAF_ARTIST before launch for a SAUCE author.
Use at least 80 × 12 cells, preferably 80 × 30 to see all rows at once.

| Keys | Action |
| --- | --- |
| Arrows, Space or Enter | Move, then apply the tool |
| B E F I | Brush, erase, flood fill, pick cell |
| L R | Line or rectangle. Mark two endpoints |
| T | Type printable ASCII. Escape returns to brush |
| [ ] | Previous or next glyph |
| , . and / | Cycle ink and background |
| U Y | Undo and redo up to 100 changes |
| S P Q | Save locally, submit when connected, exit |

Click tools, glyphs, ink swatches and cells on SGR mouse terminals.
Shift-click selects background where the terminal forwards Shift.
Use / if Shift selects terminal text. Drag drawing is not supported.
The standalone keyboard path also works without mouse reporting.

## Post from standalone Paint

1. Save your project. In a separate Nightline SSH session select Files,
   ANSI Art, Upload, then the link method. Leave that screen open.
2. Restart Paint with the same project name and NIGHTLINE_UPLOAD_URL set
   to the single-use HTTPS link. Keep it private. In PowerShell 7 use

   ```powershell
   $env:NIGHTLINE_UPLOAD_URL = Read-Host -MaskInput 'ANSI Art upload link'
   try { node main.js skyline } finally { Remove-Item Env:NIGHTLINE_UPLOAD_URL }
   ```

3. Press P, type a title and press Enter to submit. Finish the description
   and check moderation status in Nightline. A successful transfer can still
   require sysop review. Links expire after ten minutes. Get a fresh link
   after any attempt. Paint accepts only nightlinebbs.com HTTPS upload links.
   The link determines the destination, so verify the area before copying.

## Run inside Nightline

On a clean development checkout of Nightline's feature/nightline-application-catalog
branch, run `node install.js ../Nightline` once and review the diff. Skip this
if the gallery already has the integration. The installer copies the editor,
CP437 encoder and adapter and adds P to the gallery menu. No server is started.

Open ANSI Gallery, press P to create artwork, then P in Paint to submit.
The adapter selects the first readable, uploadable gallery area and checks access
again at submission. It uses the signed-in handle and Nightline's upload checks,
moderation and staff notifications. The embedded session uses Nightline's keyboard
reader. Drafts inside the board are in memory only. Closing the connection loses them.

## Development

Run `npm test`. Tests use the TAF runtime with memory transport and simulated
Nightline services. vendor contains the MIT-licensed runtime subset from
lowtolerance/TAF at 3cbf466cb34d9e9bc79f9027041fffd4583a2c37 with two
package self-imports in measure.js resolved locally. The editor exports paint(ui)
for runApp. Hosts can provide canvas, save(cells), publish(cells,title) and read.


## TAF 1.6 client support

Use `npm start -- --detect` at an interactive terminal to negotiate capabilities once.
Startup stays passive by default. Choose `--ansi` instead for keyboard-only CP437
or add `--keyboard-only` to disable pointer input. Add `--client-report` for a
redacted JSON report on stderr after exit. Use a literal `--` before filenames
matching options. Audio, file access and network permissions remain independent.
The vendored runtime source is pinned in `vendor/TAF-REVISION`. Embedded hosts
own their connection and should supply the scoped TAF app view directly.

### Local terminal settings

Pass `--bytes-per-second=2400` to give TAF an estimated **byte** budget per second. The session updates its suggested frame rate from actual writes and drain pressure. This is a rendering hint, not a transfer limit. `--reduced-motion` sets the caller's motion preference. Both work with passive `--ansi` and with opt-in `--detect`. Use `--` before literal filenames that resemble options. The offline terminal subset is pinned in [TAF-REVISION](vendor/TAF-REVISION).

With negotiated drag support, hold the left button to paint or erase a continuous stroke. Undo restores the whole stroke. Clicks and keyboard drawing remain available.
