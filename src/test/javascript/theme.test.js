const fs = require('fs');
const path = require('path');
const { loadApp, requireApp, readIndexHtml, APP_PATH } = require('./setup/loadApp');

const THEME_KEY = 'ops-dashboard-theme';
const CSS_PATH = path.join(path.dirname(APP_PATH), 'style.css');
const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;

function html() {
  return document.documentElement;
}

function toggle() {
  return document.getElementById('theme-toggle');
}

function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Every `selector { body }` block in a stylesheet (style.css has no nested blocks). */
function cssBlocks(cssText) {
  const css = stripComments(cssText === undefined ? fs.readFileSync(CSS_PATH, 'utf8') : cssText);
  const blocks = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = re.exec(css)) !== null) {
    blocks.push({ selector: match[1].trim(), body: match[2] });
  }
  return blocks;
}

function declarations(body) {
  return body.split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
    const i = d.indexOf(':');
    return { prop: d.slice(0, i).trim(), value: d.slice(i + 1).trim() };
  });
}

/** Only these selectors may hold colour values, and only as variable definitions. */
const THEME_SELECTORS = [':root', '[data-theme="light"]', '[data-theme="dark"]'];

function isThemeBlock(block) {
  return block.selector.split(',').every((s) => THEME_SELECTORS.includes(s.trim()));
}

/** Properties whose value is (or contains) a colour. */
const COLOR_PROP = /^(color|background(-color)?|fill|stroke|outline(-color)?|caret-color|text-decoration-color|box-shadow|text-shadow|border(-(top|right|bottom|left))?(-color)?)$/;
/** Tokens a colour property may contain besides var(--...): lengths, line styles and colour-free keywords. */
const NON_COLOR_TOKEN = /^(-?\d*\.?\d+(px|rem|em|%)?|solid|dashed|dotted|double|none|inherit|initial|unset|currentcolor|transparent|inset)$/i;

/**
 * Every place a stylesheet sets a colour without a variable. Theme blocks may only
 * define custom properties and color-scheme; every other colour property must take its
 * colour from var(--...). Catches hex, rgb()/hsl() and named colours alike.
 */
function colourOffenders(cssText) {
  const offenders = [];
  for (const block of cssBlocks(cssText)) {
    for (const { prop, value } of declarations(block.body)) {
      if (isThemeBlock(block)) {
        if (!prop.startsWith('--') && prop !== 'color-scheme') {
          offenders.push(`${block.selector} { ${prop} }`);
        }
        continue;
      }
      const rest = value.replace(/var\(--[\w-]+\)/g, ' ').split(/\s+/).filter(Boolean);
      const hasLiteral = COLOR_LITERAL.test(value);
      const hasUnknownToken = COLOR_PROP.test(prop) && rest.some((t) => !NON_COLOR_TOKEN.test(t));
      if (hasLiteral || hasUnknownToken) {
        offenders.push(`${block.selector} { ${prop}: ${value} }`);
      }
    }
  }
  return offenders;
}

function varNames(body) {
  return (body.match(/--[\w-]+(?=\s*:)/g) || []).sort();
}

function ruleFor(selector) {
  return cssBlocks().find((b) => b.selector.split(',').map((s) => s.trim()).includes(selector));
}

function kpiCalls(api) {
  return api.calls.filter((c) => c.path === '/api/kpis').length;
}

beforeEach(() => {
  localStorage.clear();
  html().removeAttribute('data-theme');
});

afterEach(() => {
  jest.restoreAllMocks();
  delete window.matchMedia;
});

describe('AC-1: theme toggle button', () => {
  test('there is a #theme-toggle button in the header that does not submit the range form', async () => {
    await loadApp();
    const button = toggle();
    expect(button).not.toBeNull();
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('type')).toBe('button');
    expect(document.getElementById('app-header').contains(button)).toBe(true);
    expect(document.getElementById('range-form').contains(button)).toBe(false);
  });

  test('clicking switches between dark and light, and back', async () => {
    await loadApp();
    expect(html().getAttribute('data-theme')).toBe('dark');
    toggle().click();
    expect(html().getAttribute('data-theme')).toBe('light');
    toggle().click();
    expect(html().getAttribute('data-theme')).toBe('dark');
  });

  test('the label names the theme you will get when you click', async () => {
    await loadApp();
    expect(toggle().textContent.trim()).toBe('Light theme');
    expect(toggle().getAttribute('aria-label')).toBe('Switch to light theme');
    toggle().click();
    expect(toggle().textContent.trim()).toBe('Dark theme');
    expect(toggle().getAttribute('aria-label')).toBe('Switch to dark theme');
  });

  test('clicking does not reload the dashboard data', async () => {
    const { api } = await loadApp();
    const before = kpiCalls(api);
    toggle().click();
    await Promise.resolve();
    expect(kpiCalls(api)).toBe(before);
  });
});

describe('AC-2: data-theme attribute and CSS variables', () => {
  test('the app sets data-theme on <html>', async () => {
    await loadApp();
    expect(['light', 'dark']).toContain(html().getAttribute('data-theme'));
  });

  test('style.css defines a light and a dark theme block', () => {
    const selectors = cssBlocks().filter(isThemeBlock).map((b) => b.selector);
    expect(selectors.some((s) => s.includes('[data-theme="light"]'))).toBe(true);
    expect(selectors.some((s) => s.includes('[data-theme="dark"]'))).toBe(true);
  });

  test('both themes define the same set of variables', () => {
    const blocks = cssBlocks().filter(isThemeBlock);
    const light = blocks.find((b) => b.selector.includes('[data-theme="light"]'));
    const dark = blocks.find((b) => b.selector.includes('[data-theme="dark"]'));
    expect(varNames(light.body).length).toBeGreaterThan(0);
    expect(varNames(dark.body)).toEqual(varNames(light.body));
  });

  test('every colour in style.css comes from a theme variable', () => {
    expect(colourOffenders()).toEqual([]);
  });

  test('the colour check catches named colours, literals in themed rules and colours in theme blocks', () => {
    expect(colourOffenders('.status.error { color: crimson; }')).toHaveLength(1);
    expect(colourOffenders('.vendor { border-left: 4px solid white; }')).toHaveLength(1);
    expect(colourOffenders('[data-theme="dark"] .kpi { background: #000; }')).toHaveLength(1);
    expect(colourOffenders('.kpi { box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2); }')).toHaveLength(1);
    expect(colourOffenders('[data-theme="dark"] { --bg: #000; background: #000; }')).toHaveLength(1);
    expect(colourOffenders('.kpi { border: 1px solid var(--border); color: var(--text); background: transparent; }')).toEqual([]);
  });

  test('both SVG charts take their bar, label and value colours from variables', () => {
    for (const selector of ['.chart-svg .bar', '.chart-svg .bar.warn', '.chart-svg .bar-label', '.chart-svg .bar-value']) {
      const rule = ruleFor(selector);
      expect(rule).toBeDefined();
      expect(rule.body).toMatch(/fill:\s*var\(--[\w-]+\)/);
    }
  });

  test('app.js contains no colour literal', () => {
    const js = stripComments(fs.readFileSync(APP_PATH, 'utf8'));
    expect(js).not.toMatch(COLOR_LITERAL);
  });
});

describe('AC-3: the choice is persisted in localStorage', () => {
  test('clicking stores the new theme', async () => {
    await loadApp();
    toggle().click();
    expect(localStorage.getItem(THEME_KEY)).toBe('light');
    toggle().click();
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
  });

  test('a stored light theme is restored on load', async () => {
    localStorage.setItem(THEME_KEY, 'light');
    await loadApp();
    expect(html().getAttribute('data-theme')).toBe('light');
    expect(toggle().textContent.trim()).toBe('Dark theme');
  });

  test('a refresh keeps the theme the user picked', async () => {
    await loadApp();
    toggle().click();
    html().removeAttribute('data-theme');
    await loadApp();
    expect(html().getAttribute('data-theme')).toBe('light');
  });

  test('the toggle still works when localStorage is unavailable', async () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    const { app } = await loadApp();
    expect(app.state.error).toBeNull();
    expect(html().getAttribute('data-theme')).toBe('dark');
    toggle().click();
    expect(html().getAttribute('data-theme')).toBe('light');
  });
});

describe('AC-4: dark by default, ignoring the OS setting', () => {
  test('with nothing stored the dashboard starts dark', async () => {
    await loadApp();
    expect(html().getAttribute('data-theme')).toBe('dark');
    expect(toggle().textContent.trim()).toBe('Light theme');
  });

  test('an unknown stored value falls back to dark', async () => {
    localStorage.setItem(THEME_KEY, 'blue');
    await loadApp();
    expect(html().getAttribute('data-theme')).toBe('dark');
  });

  test('an OS preference for light is ignored', async () => {
    window.matchMedia = jest.fn((query) => ({
      matches: query.includes('light'),
      media: query,
      addEventListener() {},
      removeEventListener() {}
    }));
    await loadApp();
    expect(html().getAttribute('data-theme')).toBe('dark');
    expect(window.matchMedia).not.toHaveBeenCalled();
  });

  test('style.css does not follow prefers-color-scheme', () => {
    expect(fs.readFileSync(CSS_PATH, 'utf8')).not.toMatch(/prefers-color-scheme/);
  });

  test('index.html starts dark before the script runs', () => {
    expect(readIndexHtml()).toMatch(/<html[^>]*\sdata-theme="dark"/);
  });
});

describe('theme helpers', () => {
  test('resolveTheme keeps a valid stored theme and falls back to dark', () => {
    const { resolveTheme } = requireApp();
    expect(resolveTheme('light')).toBe('light');
    expect(resolveTheme('dark')).toBe('dark');
    expect(resolveTheme(null)).toBe('dark');
    expect(resolveTheme('blue')).toBe('dark');
  });

  test('nextTheme flips between light and dark', () => {
    const { nextTheme } = requireApp();
    expect(nextTheme('light')).toBe('dark');
    expect(nextTheme('dark')).toBe('light');
  });
});
