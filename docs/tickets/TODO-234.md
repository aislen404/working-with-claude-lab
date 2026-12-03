# TODO-234: No dark-theme flash on load for light-theme users

**Type:** Bug
**Area:** Frontend
**Priority:** Low

Follow-up from the code review of TODO-231 (light/dark theme toggle).

## Story

As a member of the operations team who picked the light theme, I want the dashboard
to open in light straight away, so that a refresh on my second monitor does not
flash dark first.

## Current behaviour

`index.html` ships with `data-theme="dark"` on `<html>` (the default, TODO-231 AC-4).
The stored choice (`localStorage['ops-dashboard-theme']`) is only applied by
`initTheme` in `app.js`, which runs from `initApp` on `DOMContentLoaded`, after
`app.js` loads at the end of `<body>`. The browser paints the page in dark first and
then switches to light.

Steps to reproduce:

1. Open http://localhost:8080 and click **Light theme**.
2. Refresh the page (a slow or throttled connection makes it more visible).
3. The page briefly shows dark before turning light.

Users on the default (dark) theme are not affected.

## Acceptance criteria

- **AC-1** With `light` stored, the first paint is already light: `data-theme` is
  set on `<html>` before the stylesheet's first render, not after `DOMContentLoaded`.
- **AC-2** TODO-231 behaviour is unchanged: dark with nothing stored or an unknown
  value, the OS setting is ignored, the toggle and persistence still work, and
  `localStorage` being unavailable does not break the page.
- **AC-3** The storage key and the list of valid themes are defined once. Any early
  script must not duplicate theme logic that drifts from `app.js` (or a test must
  prove both agree).

Fences:

- Both test suites stay green (`./mvnw test` and `npm test`).
- Frontend only: no Java changes.
- No new dependencies.

## Open questions

- Approach: a small inline script in `<head>`, or load a tiny `theme.js` with a
  blocking `<script>` in `<head>` and have `app.js` reuse it? An inline script is
  the fastest but duplicates the key; a separate file avoids duplication but adds a
  request.
- Will a Content Security Policy be added later that forbids inline scripts? If so,
  that rules out the inline option.
- How should the test harness cover it? `loadApp` only mounts `<body>`, so a script
  in `<head>` is not run by the current Jest setup.

## Definition of done

- Run `./mvnw test` and `npm test` and report both counts.
- New element ids, if any, are registered in `src/test/javascript/setup/loadApp.js`.
- Check in the browser with `light` stored and network throttling on: no dark flash.
