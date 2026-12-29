# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [5.0.4] - 2026-12-29

### Fixed

- **A long GS1-128 barcode ran off the right edge and no longer scanned.** Since 5.0.0 a barcode was placed by the width of its starting box (the QR's width minus the margins) instead of the width it was drawn at, so every barcode started at the left margin. A barcode wider than the QR (for example 20 digits or 11 letters, or 22 digits with a bottom banner) lost its end, and EAN-13, UPC-A and ITF-14 sat off-centre. Barcodes are centred by their drawn width again, with a 10px quiet zone on each side, as in 4.x.
- **An SVG logo whose root tag sets `fill` gave an SVG that couldn't be parsed.** The logo got a second `fill` attribute (`fill='#000'`), so PNG/JPEG conversion failed with `Attribute fill redefined`. Figma exports set `fill="none"` on the root. Black is now added only when the logo sets no root fill. Outline logos keep `fill="none"`, and a logo's own root colour is kept.
- **An SVG logo whose `viewBox` starts a line got a second `viewBox`.** CorelDRAW exports put it there. The check for an existing `viewBox` only looked for one after a space, so another was added and the SVG couldn't be parsed. Any whitespace before it now counts.
- **An older Illustrator SVG logo that uses entities from its DOCTYPE couldn't be parsed.** The DOCTYPE is cut off when a logo is inlined, so references such as `xmlns:x="&ns_extend;"` were left undefined. The entities the logo declares are now filled in first.

## [5.0.3] - 2026-12-29

### Changed

- **A watermark is drawn as an `<image>` that holds the watermark file** (an `image/svg+xml` data URI). It used to be copied into the QR's SVG, so the file's ids, styles and other content became part of the document that showed the QR. Position, size and opacity are unchanged: checked in Chrome and in librsvg (sharp, `rsvg-convert`). A tool that converts the SVG to another format now has to draw SVG images to show the watermark.

### Fixed

- **A barcode caption containing `&`, `<` or `>` gave an SVG that couldn't be parsed.** The caption (`barcodeText`, or the barcode value for types other than CODE128) was written into the SVG verbatim, so `Tom & Jerry` left a bare `&` and PNG/JPEG conversion failed with `xmlParseEntityRef: no name`. It is now escaped, as frame text already was.

## [5.0.2] - 2026-12-28

### Added

- `ImageIO.skipUnreadableImages` (optional). When true, a logo or background image that can't be fetched or decoded is left out and the QR is still drawn. `BrowserImageIO` sets it.

### Fixed

- **In a browser, a logo or background image the image proxy can't return no longer stops the QR from drawing.** `BrowserImageIO` fetches images through `imageServerURL`. When the proxy can't get an image it answers with an error body, which the browser can't decode, and 5.0.1 then rejected `build()`: for any logo (its size is read first), and for a background image in a circular frame. The QR is now drawn without that image, a circular frame keeps a white disc in place of the background, and a warning is logged. `NodeImageIO` and `FileSystemImageIO` don't set `skipUnreadableImages`, so a server build still rejects, as before.
- **A QR with a watermark failed in the browser with `Buffer is not defined`.** The SVG bytes of watermarks and inline SVG logos are now decoded with `TextDecoder`, which browsers and Node both have. Node output is unchanged.
- **Two circular QRs with background images, inline on one page, could be clipped with the wrong circle.** The clip path id was always `circBgClip`. It is now made from the circle (`circBgClip_<hash>`), as gradient ids are, so different circles get different ids and the same circle keeps the same id between runs.

## [5.0.1] - 2026-12-28

### Changed

- **Breaking for `new FileSystemImageIO('')` only.** An empty `baseDir` now means the current working directory. Before, `path.join('', '/abs/x')` let absolute paths read any file on disk; now they are looked up under the current directory (usually ENOENT). Pass the directory you want to read from. Callers that pass a real `baseDir` are not affected.

### Fixed

- **Circular frames came out as a solid black disc in PDF/EPS made from the SVG.** The ring drawn over the QR had `fill="#ffffff00"`. SVG renderers that don't read 8-digit hex colours (Inkscape 1.2, for one) fall back to the inherited fill, black by default, and painted the whole disc black. The ring now has `fill="none"`. Browser, PNG and SVG output look the same as before.

### Security

- `FileSystemImageIO` no longer reads files outside its `baseDir`: `../` escapes, sibling directories sharing the base name as a prefix (`/x/base` vs `/x/base-evil`) and symlinks pointing outside the base are rejected with `path escapes base directory`. Paths are still joined onto `baseDir` as before, so leading-slash paths such as `/logos/a.svg` keep reading `<baseDir>/logos/a.svg`, and absolute paths elsewhere on disk still resolve under `baseDir` (they never read outside it). A missing file or a dangling symlink now fails with ENOENT from the real-path check, with no unchecked fallback read. Data URIs are unaffected.

## [5.0.0] - 2026-12-17

### Changed

- **No `backgroundColor` now means a transparent background, as in 2.6.x and 4.2.x.** `SvgCanvas.fill()` sets the inherited `fill` on `<svg>` instead of inserting a full-size background `<rect>`. When converting to JPEG (no alpha), flatten onto white.

### Fixed

- **Right-diamond dots were drawn half a module right and down**, so many right-diamond codes didn't scan. The path bbox read only `M`/`L`/`A`; it now walks every command, and the right-diamond path starts at its own top-left. A number in exponent form (`1e-7`) is no longer read as a command.
- **Output matches 2.6.x (the dashboard)** for frames (band inside the border, text baseline, balloon pointers), circular QRs (transparent disc by default, ring drawn on top) and smooth-pattern alignment marks.

- **Browser builds without an `imageServerURL` threw `NodeImageIO is not a constructor`.** Bundlers swap `NodeImageIO.js` for `BrowserImageIO.js` (the `browser` field), so the Node fallback was undefined. In a browser, `BrowserImageIO` is now always used, with the image server when one is given and direct fetches otherwise.
- **Browser output had a fixed root size.** Ported from dashboard_version: in a browser, the root `<svg>` drops `width`/`height` and keeps its `viewBox`, so the QR scales to its container, as it did in 2.6.5. Node output is unchanged.

## [5.0.0-beta.1] - 2026-03-28

### Added

- **SvgBuilder engine** — New `src/svg/` module replacing `svg.js` + `svgdom`:
  - `SvgElement`: Base element class with deterministic (alphabetically-sorted) attribute serialization. Identical input always produces identical SVG output regardless of environment.
  - `SvgCanvas`: Top-level `<svg>` with chainable drawing API (`rect`, `circle`, `ellipse`, `path`, `text`, `image`, `polygon`, `polyline`, `gradient`, `clipPath`, etc.).
  - `SvgGradient`: Content-addressable `<linearGradient>`/`<radialGradient>` builder. Identical gradient configurations produce the same `<defs>` ID, avoiding duplicates.
  - `SvgTextMetrics`: Pre-computed Roboto 400 character width table for `measureText()` without requiring a DOM.
  - `SvgNodeProxy`: Minimal DOM-like interface (`createElement`, `setAttribute`, `appendChild`) for JsBarcode compatibility without pulling in svgdom.

- **ImageIO adapter pattern** — New `src/io/` module for environment-agnostic image operations:
  - `ImageIO` interface: `fetchImage`, `probeSize`, `transcode`, `detectFormat`, `isSvgUrl`, `toBase64DataUri`, `resizeToBase64`.
  - `NodeImageIO`: Node.js implementation using `sharp`, `probe-image-size`, and native `fetch` (with `node-fetch` fallback).
  - `BrowserImageIO`: Browser implementation using `Image`, `canvas`, and optional image-server proxy pattern.
  - Auto-detection via `package.json` `browser` field — bundlers automatically swap `NodeImageIO` for `BrowserImageIO`.

- **New config options**:
  - `skipImageValidation: boolean` — Skip dimension probing for logo images (useful when image server doesn't support HEAD requests).
  - `imageIO: ImageIO` — Inject a custom image I/O adapter for full control over image fetching, resizing, and format detection.
  - `logoBackground: true` added to default config.

- `cellPhoneSVGPath` constant moved to `Constants.ts` (ported from dashboard_version branch).

### Changed

- **Svg.ts fully rewritten** (~2900 lines) to use `SvgCanvas` API instead of `svg.js` DOM manipulation.
  - All `object`-typed method parameters replaced with proper `SvgCanvas` types.
  - Gradient creation uses `SvgGradient.url()` instead of inline svg.js gradient builder.
  - `clipWith()` replaced with standard SVG `<clipPath>` in `<defs>` + `clip-path` attribute.
  - `getComputedTextLength()` replaced with `SvgTextMetrics.measureText()`.
  - `drawBarcode()` uses `SvgNodeProxy` instead of svgdom for JsBarcode rendering.
  - Logo/background loading uses `ImageIO` adapter instead of direct `fetch`/`sharp`/`probe` calls.
  - `addStickerWithConfig()` uses `SvgCanvas.children` instead of `canvas.node.childNodes` DOM API.
- **TypeScript target** upgraded from `es5` to `es2019`.
- **tsconfig.json**: Removed `"dom"` from lib (no longer needed — no DOM dependency).
- **webpack.config.js**: Removed `webpack-node-externals`, replaced with explicit externals for `sharp`, `probe-image-size`, `node-fetch`.
- `Common.ts`: `CanvasUtil.drawSVGAlignProtector` now properly typed with `SvgCanvas` parameter.
- `circle` and `ellipse` elements now correctly use `cx`/`cy` attributes in `move()` instead of `x`/`y`.
- `SvgCanvas.fill()` uses a background `<rect>` element instead of CSS `background` property (compatible with librsvg/sharp rendering pipeline).
- WebP format detection now checks full RIFF+WEBP magic byte signature (bytes 0-3 and 8-11) instead of just "RI" prefix.

### Removed

- **Dependencies removed**:
  - `@svgdotjs/svg.js` — replaced by SvgCanvas.
  - `svgdom` — replaced by SvgBuilder (no DOM needed).
  - `svg.colorat.js` — unused.
  - `xmlhttprequest` — replaced by ImageIO adapter.
  - `filereader` — replaced by ImageIO adapter.
  - `request` — replaced by ImageIO adapter.
- **Dependencies moved to optionalDependencies**: `sharp`, `probe-image-size`, `node-fetch` (only needed by `NodeImageIO`).
- `isNode` constant removed from `Util.ts` (environment detection handled by ImageIO adapter).
- `isSvgFile()` function removed from `Util.ts` (moved to `ImageIO.isSvgUrl()`).
- Dead `isNode` font loading code removed from `Svg.ts`.
- Unused `Gradient` import removed from test files.
- `console.log('No sticker found')` removed (was firing on every non-sticker QR code).

### Fixed

- Test files (`Index.test.ts`, `Circular-SVG.test.ts`) no longer import from removed `@svgdotjs/svg.js`.
- Duplicate `skipImageValidation` field removed from `QRDrawingConfig` in `Types.ts`.
- Outdated JSDoc in `drawBarcode()` no longer references removed dependencies.

---

## [4.2.2] - Previous release

Lambda/Node backend version. Used `svg.js` + `svgdom` for SVG generation.

## [2.6.5] - Previous release (dashboard_version branch)

Browser version. Used native `SVG()` from `svg.js` with browser DOM.
