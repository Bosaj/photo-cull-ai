# Changelog

All notable changes to this project are documented here. Format: [Keep a Changelog](https://keepachangelog.com/), versioning: [SemVer](https://semver.org/).

## [Unreleased]
### Added
- Browser tab icon and logo: a photo with a green tick (`web/favicon.svg`, `favicon.ico`, `apple-touch-icon.png`, `icon-192/512.png`), a web app manifest, and the logo beside the app name. `tests/web_icons.test.mjs` checks the links and files.

## [0.6.0] - 2026-12-15
### Added
- The browser studio in Arabic (right to left), French and English, with a language switcher; the choice is kept in the browser. Texts live in `web/i18n.js`, checked by `tests/web_i18n.test.mjs`.

## [0.5.0] - 2026-12-14
### Added
- Working browser review studio in `web/` (live at https://photo-cull-ai.vercel.app): choose photos or a folder, score sharpness and exposure, group bursts, pick the best frame, override decisions, export Lightroom XMP sidecars (.zip) and a CSV report. Runs fully on the device.
- RAW support through embedded JPEG previews, EXIF capture time for burst grouping.
- `MultiScaleSharpnessScorer.score_sharpness_photo` and `raw_sharpness`: a log-scale curve calibrated for whole photos.
- Node tests that check the browser engine against the Python engine; CI job for them; Vercel config with a strict Content-Security-Policy.

### Changed
- The old `web/index.html` placeholder (buttons did nothing) is replaced by the working studio.

## [0.1.0] - 2026-10-18
### Added
- Initial repository scaffold: README (with architecture, roadmap and an LLM-handoff section), LICENSE, .gitignore, CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, issue/PR templates, and wiki pages.
