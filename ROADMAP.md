# MiniQR Roadmap

Forward-looking work tracked outside of the [open issues](https://github.com/lyqht/mini-qr/issues). Each item has a rough effort estimate and a pointer into the codebase so a contributor can pick it up. Items move off this list when they're shipped — check `git log` for the implementation details.

## Internal QR library: future phases

The internal renderer lives at [`src/lib/qr-code/`](src/lib/qr-code/). See [CONTRIBUTING.md → Internal QR library](CONTRIBUTING.md#internal-qr-library-architecture) for the architecture and the build-vs-vendor split.

### Publish the library to npm — [#242](https://github.com/lyqht/mini-qr/issues/242)

**Effort: ~1 day.**

So consumers can `npm install @lyqht/mini-qr-lib` and pull in the renderer without the Vue app. Needs:

- A `vite.lib.config.ts` with `build.lib` mode targeting `src/lib/qr-code/index.ts`, dual ESM + CJS output
- `package.json#exports` + `types` pointing at the bundled `.d.ts`
- A dedicated `README` aimed at npm consumers (separate from the app README), with the `createQRCode` API surface and one minimal usage example
- A `prepublishOnly` script that runs vitest, type-check, and `vite build`
- CI release workflow (optional — can ship manually first)

The library is already DOM-agnostic except for `createQRCode` (which calls `DOMParser`) and `render/canvas.ts` (which uses `Image` + `<canvas>`). Pure SVG-string output (`buildSvgExportString`, `renderQrFragment`) is already SSR-safe.

### Migrate `QRCodeFrame.vue` to the library's frame primitive

**Effort: 1–2 days.**

The Vue `QRCodeFrame.vue` component still renders the in-app preview via Tailwind/flexbox. The library's frame primitive ([`src/lib/qr-code/frame.ts`](src/lib/qr-code/frame.ts)) is already used for SVG / PNG / JPG exports. Replacing the Vue component's internals with the lib primitive would:

- Eliminate a per-frame visual delta between preview and export
- Reduce the surface that has to be kept in sync when frame fields change
- Make the Vue component a thin shim, the same way `StyledQRCode.vue` is

Risks: the in-app preview is currently text-laid-out by the browser (real font metrics), while the lib primitive uses a `chars × 0.6 × fontSize` width heuristic. Replacing one with the other will shift visible padding slightly; expect to re-baseline the preview Playwright snapshots.

## Want to suggest something?

Open an issue at [lyqht/mini-qr/issues](https://github.com/lyqht/mini-qr/issues) and tag it `enhancement`. If it's a roadmap-shaped item (not a small bug or single-PR feature), maintainers will move it onto this file after triage.
