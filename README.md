# Panels, Please!

Turn a scanned comic page into individual PNG slides for Instagram. Panel detection, editing and export all run locally in the browser.

## Install and use offline

Open the app once over HTTPS or localhost. Use Add to Home Screen in Safari on iPhone or Install app in a supported browser. After the first successful cache setup, importing a page, trying the sample, detecting panels, editing and exporting work offline. The walkthrough video streams online.

The service worker caches only bundled resources within the app folder. Comics and edits stay in memory, so export before closing or reloading. When releasing changes to cached files, update the revision and any changed asset URLs in `public/sw.js`.

## Run locally

Requires Python 3.

Double-click **Start.command** on macOS, or run `npm run dev` from this folder. Open http://127.0.0.1:5173/ and leave the terminal running. Stop with Control-C. The server requires Python 3 and only serves `public/` on loopback. No npm install is needed. The equivalent command without npm is

```sh
python3 -m http.server 5173 --bind 127.0.0.1 --directory public
```

Open, drop or paste one JPEG, PNG or WebP page. Processing stays in your browser. The current page and edits live in memory. Save your exports before leaving the page.

Press **?** or use the question mark in the editor for the mouse, trackpad and touch guide.

## Canvas navigation

- Scroll to pan. Shift-scroll pans horizontally. Hold Space and drag, use the middle mouse button, or drag the gray background.
- Pinch or hold Command/Ctrl while scrolling to zoom around the pointer.
- On a touchscreen, pinch with two fingers to zoom and move them together to pan.
- Press **+** or **−** to zoom. **0** fits the page. **F** fits the selected panel or pair.

Canvas zoom only changes the view. In Preview, Command/Ctrl-scroll or pinching changes the exported artwork size.

## Panels

The editor detects panels automatically when you import a page. Use Rectangle or Polygon to add missing panels and Select to correct their outlines.

- **Select** a panel to move it. Press Backspace or Delete to remove the selected panel. Drag a corner or edge to resize. Hold Shift to maintain proportions. Option/Alt temporarily disables snapping.
- **Shift-click** a second panel on the canvas or in the panel list, then choose **Merge**. The new outline encloses both panels and the space between them, at the earlier position in reading order. Undo restores both originals.
- Drag a side handle to resize. Drag the **+** to add and position a point in one gesture, or click it to insert a point on the outline. One undo reverses the entire gesture. At a resize handle the **+** moves inward so you can still drag the handle. On touchscreens, hold an edge until the magnifier appears, then drag to place the new point. Drag a point to reshape the outline and see the crop update in the sidebar. Double-tap a polygon point to remove it, or select a point and press Backspace or Delete. A panel needs at least three points.
- **Rectangle** adds a panel by dragging between opposite corners. **Polygon** places a corner per click. Finish with Enter, the first point, or Finish. Backspace removes the last point. Both tools return to Select with the new panel selected.
- Hover over a thumbnail to isolate its outline. Drag thumbnails to reorder, or focus one and press Alt/Option + ↑ or ↓. On phones, hold a thumbnail briefly before dragging it.

Hold H to see the original. Use R for Rectangle, S for Select, P for Polygon, Escape to return to Select, V to toggle Preview, arrow keys for slide selection, and Command or Control Z for undo. Add Shift for redo.

## Preview and export

Choose the aspect ratio or custom dimensions. The 3:4, 4:5 and 1:1 presets export at 2160 × 2880, 2160 × 2700 and 2160 × 2160 pixels respectively. Slides are resampled from the original image with Lanczos-3 and saved as losslessly compressed PNGs. The editor adjusts the whitespace around each drawing on a white background. On phones, use the aspect ratio selector beside Slides. Choose Custom to reveal the width and height fields. Swipe horizontally with two fingers on a trackpad or one finger on a touchscreen to change slides. The side arrows, arrow keys and dots also switch slides.

Choose **Preview slides →** to review your slides. **← Panels** returns to the editor. Preview starts on slide 1 or the selected panel on mobile and shows the local slides in a simulated Instagram post with a sample account and decorative icons. The preview stays out of exports.

Drag the artwork directly with a mouse or pen. Pinch or hold Command/Ctrl while scrolling over the preview to resize. Scroll up to enlarge and down to shrink. The scale appears briefly as you resize. On a touchscreen, move two fingers together to reposition the artwork. Blue guides snap the artwork to the horizontal and vertical centers. Hold Option/Alt to bypass snapping. The dotted slide boundary and guides are preview-only. After moving or resizing artwork, open that slide’s **⋯** menu and choose **Reset scale and position** to restore its automatic framing. On phones, open **Slides** to find it.

**Export** opens the share sheet with individual PNGs on supported mobile devices. Otherwise it downloads numbered PNGs in a ZIP or one PNG for a single slide. Open **…** on any slide in the Preview list and choose **Save slide** to download just that slide without changing your selection. Choose **Edit** in the same menu to return to Panels with that panel selected.

## Detection and tests

The worker analyzes a reduced copy of the image with a 1400 px maximum side. It scores frame lines and groups connected areas of ink separated by paper gutters. Check captions, overlapping drawings and lines inside scenes before saving. Very large scans and custom output sizes can exceed mobile browser memory.

Run `npm test` with Node 22 for the detection and geometry fixtures.

## License and credits

The web app is available under the [GNU General Public License v3.0](LICENSE).
The import markup and styles were adapted from [Watercolor Scan](https://github.com/UARRR/watercolorscan).
The bundled [Fraunces font](public/fraunces-license.txt) and [client-zip](public/client-zip.js) retain their respective licenses.
