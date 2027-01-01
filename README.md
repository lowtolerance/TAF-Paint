# TAF-Paint

Edit layered, variable-size CP437 art in a terminal, in an offline browser page or inside Nightline. The terminal app includes the runtime from the [TAF 1.6 R1 candidate](https://github.com/lowtolerance/TAF/commit/688c2c0bd3359e7cdb67fa08dcd0c71498060a99). Use Node 24 or 26. No npm install is needed to draw or run the unit tests.

```sh
node main.js skyline
```

**S** saves the editable stack in `skyline.paint.json` and the visible composite in `skyline.ans`. Run the same command to reopen it. Set `TAF_ARTIST` for the SAUCE author. New documents fit the initial workspace. Use `node main.js skyline 80x25` to request a classic canvas or specify a custom size up to 300 × 120. In the browser use New. The editor needs 32 × 12 cells. Rotation and window resizing change the viewport only. Larger screens add a dock where space permits. Smaller screens follow the cursor. Legacy flat arrays and version 2 projects remain 80 × 25. Version 3 stores dimensions for other sizes.

## Layers

Press **A** to open Layers. Try **N** to make a transparent layer, **R** to name it, then Enter to accept and Enter again to draw. Use **J** to inspect it alone against a checkerboard. **W** previews the committed composite without the cursor, tool previews, solo view or selection. Press Esc to return.

| In Layers | Action |
| --- | --- |
| Up / Down or 1–8 | Select by position. The top layer draws last |
| N / D / R | New layer, duplicate, rename |
| H / K | Toggle visibility or protect cells from edits |
| B or Left / Right | Cycle Normal, Screen, Multiply and Add |
| – / + | Change opacity by ten percentage points |
| < / > | Lower or raise the layer in the stack |
| Shift + arrows or Move buttons | Shift artwork by a cell. Edges are clipped. Undo restores them |
| J | Toggle solo and return to drawing |
| X / F | Delete the active layer or flatten the visible stack. Confirm with Y |
| U / Y | Undo or redo |
| Enter / Esc | Return to the canvas |

While drawing, use < and > to **select** layers, backslash to cycle blend, and minus or plus to change opacity. On the sidebar, click a layer name to select it, + or - to change visibility, or the dot or L to change its lock. A lock protects the artwork and prevents deletion or flattening. Unlock before painting. Hidden layers also reject drawing. Flatten discards hidden layers after confirmation. Undo is available until you exit.

TAF blends the visible ink and background colors in RGB, bottom to top. At 50% opacity and above the upper glyph wins. Below that, it tints the glyph underneath. An erased cell is transparent. A typed space paints the background. The final composite uses 16 foreground and eight background colors, matching the ANSI export. Some opacity steps can look identical in this palette. Solo shows the raw active cells. The eyedropper samples the composite.

## Drawing

| Keys | Action |
| --- | --- |
| K / ? | Open the tool picker |
| Arrows, Home / End, PgUp / PgDn | Move, jump to a row edge or page vertically |
| Space / Enter | Apply the current tool |
| Shift + arrows | Draw or erase as you move on supported keyboards |
| B / E / F / I | Brush, erase, flood fill, pick a cell |
| L / R / D / O | Line, box, solid box, ellipse. Set two endpoints or drag |
| C / V | Copy a rectangle from the active layer, then stamp copies. V reuses the clipboard |
| M | Mirror brush and eraser across the center of the canvas |
| T | Type printable ASCII. Backspace erases, Enter starts a line, Esc returns to brush |
| G | Pick from 36 glyphs and both palettes |
| [ / ] | Previous or next glyph |
| Comma / period | Previous or next ink |
| / | Cycle the background |
| U / Y | Undo and redo up to 100 changes |
| S / P / Q | Save locally, post when connected, exit |

Drag on capable clients. A complete stroke takes one undo. Press Esc during a drag to cancel. Two clicks or two Space presses set corners without dragging. Paste skips transparent cells and clips to the canvas. Click an ink swatch to select it or Shift-click for a background where supported. All controls have a keyboard path.

## Projects and ANSI import

Legacy flat project arrays open as one layer. Saving writes a **version 2** JSON project with up to eight named layers, their settings and the active index. Older Paint builds cannot reopen v2. Make a copy first if you need the original file. Undo history and clipboard contents stay in memory.

```sh
node main.js --import existing.ans newname
```

Import creates a new unsaved project. Use a fresh name. Paint refuses to overwrite the source or an occupied destination on the first save. Input is limited to 512 KiB of art with SAUCE dimensions up to 300 × 120 (80 × 25 by default), printable ASCII, supported CP437 glyphs, common ANSI colors and cursor controls. Unsupported styles, control strings and excess drawing work are rejected. Export generates fresh SAUCE metadata. The project limit is 3 MiB.

Subsequent saves replace the project and its ANSI export. Paint stages both writes before replacing an existing project. If replacing the ANSI file fails after the project was updated, fix the destination and press S again. Avoid editing the same existing project in two sessions.

## Terminal options

Startup is passive. Use `--detect` to negotiate once, `--ansi` for keyboard-only CP437, `--keyboard-only` to suppress pointer input, or `--plain` for a text reader with Ctrl+L to repeat. Detection is incompatible with forced ANSI or plain output. `--bytes-per-second=2400` sets a link estimate for adaptive motion updates. `--reduced-motion` sets the caller preference. Paint has no animation loop. `--client-report` logs redacted diagnostics on stderr after terminal cleanup. A literal `--` ends option parsing.

With `--detect`, a client that supports RBI, such as Relay's experimental build, draws the app from
instructions. Add `--no-rbi` to stay in text, for example to copy from a Relay build without `VIEW1`.
Every other terminal gets the same output as before.

## Offline browser edition

Open the generated HTML file locally. It starts with an editable six-layer lighthouse. Try hiding **Light beam** or changing its blend. **New** starts blank. **Open** reads a Paint project or supported ANSI file. **Save project** requests a JSON download and **Export ANSI** downloads the flattened art. The browser cannot confirm that you kept a download, so check the file before dismissing a discard warning. The page has no upload service. On narrow portrait screens tap the overview to center the editing area. Select Text, then Keys for the software keyboard.

To build, use an adjacent TAF checkout at the commit in `vendor/TAF-REVISION` with its development dependencies installed. The optional browser check uses an external Playwright installation and Chromium. Set `TAF_CHROMIUM` to a browser executable if needed.

```sh
npm ci --prefix ../TAF --ignore-scripts
npm run build:web -- ../TAF
node web/check.mjs /path/to/playwright-project
```

The build outputs `dist/TAF-Paint-1.6.html` with TAF's page host, cell painter and browser shims bundled inside.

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
composition modules, CP437 encoder and adapter and adds P to the gallery menu. No server is started.

Open ANSI Gallery, press P to create artwork, then P in Paint to submit.
The adapter selects the first readable, uploadable gallery area and checks access
again at submission. It uses the signed-in handle and Nightline's upload checks,
moderation and staff notifications. The embedded session uses Nightline's keyboard
reader. Drafts inside the board are in memory only. Closing the connection loses them.

Gallery posts contain only flattened ANSI. Posting a layered draft leaves the discard warning active.

## Development

Run `npm test`. The tests exercise memory and byte transports, the CLI, simulated gallery services, file recovery, drawing and compositing. The MIT-licensed subset in `vendor` is pinned by `vendor/TAF-REVISION`. Its package map resolves TAF's own imports. The optional web build runs the same Paint application with TAF's Web host.

Embed `paint(ui)` through `runApp`. Hosts may provide `canvas`, `name`, `dirty`, `save(flatCells, project)`, `publish(flatCells, title)`, a keyboard `read` adapter and a semantic `describe` callback. The first save argument keeps the original flat format. Store the second argument to preserve layers. The caller owns the session and all permissions.

### Linked projects

A trusted host can launch Paint with `services.destination` set to
`/paint/project/<id>` and a caller-scoped `readProject(id)` service.
Recheck authorization and return the saved layer snapshot or flat cells
when called. Only identifiers made of lowercase letters, digits, hyphens or
underscores are accepted, starting with a letter or digit and up to 64
characters long. A link never selects a filesystem path. It opens a copy
with no shared undo history and cannot overwrite a different open project.
Explicit downloads and gallery publication remain available when granted.
Use `/paint` or omit the destination for a normal launch.
