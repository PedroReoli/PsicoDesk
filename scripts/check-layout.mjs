import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const { chromium } = createRequire(new URL('../apps/desktop/package.json', import.meta.url))(
  '@playwright/test',
);
import { strict as assert } from 'node:assert';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  for (const root of ['../apps/desktop/dist', '../apps/api/clinic-web']) {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      const name = url.pathname.slice(1) || 'index.html';
      if (
        url.origin !== 'https://healthly.test' ||
        !/^[a-z0-9_/-]+\.(?:js|css|html|svg)$/i.test(name)
      )
        return route.fulfill({ status: 401, json: { error: 'unauthorized' } });
      await route.fulfill({ path: new URL(root + '/' + name, import.meta.url).pathname });
    });
    await page.goto('https://healthly.test/');
    await page.locator('input').first().waitFor({ timeout: 5000 });
    for (const mode of [null, 'Primeiro acesso', ...(root.endsWith('dist') ? ['Recuperar'] : [])]) {
      if (mode)
        await page.getByRole('button', { name: mode, exact: true }).click({ timeout: 5000 });
      for (const width of [320, 390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 720 });
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            ),
        );
        const overflow = await page.evaluate(() =>
          [...document.querySelectorAll('main,form,button,input,h1,h2')]
            .filter(
              (el) =>
                el.clientWidth > 0 &&
                (el.scrollWidth > el.clientWidth + 1 ||
                  el.getBoundingClientRect().right > innerWidth + 1),
            )
            .map((el) => [el.tagName, el.textContent.slice(0, 30), el.scrollWidth, el.clientWidth]),
        );
        console.log(root, mode, width, overflow);
        if (overflow.length) process.exitCode = 1;
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}

const tokens = await readFile(
  new URL('../apps/desktop/src/design-system/tokens/colors.css', import.meta.url),
  'utf8',
);
const palette = Object.fromEntries(
  Array.from(tokens.matchAll(/--color-([\w-]+):\s*#([0-9a-f]{6});/gi), ([, name, value]) => [
    name,
    value,
  ]),
);
function luminance(name) {
  const components = palette[name]
    .match(/../g)
    .map((hex) => parseInt(hex, 16) / 255)
    .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return components[0] * 0.2126 + components[1] * 0.7152 + components[2] * 0.0722;
}
for (const [fg, bg] of [
  ['text', 'surface'],
  ['text-muted', 'surface-subtle'],
  ['surface', 'brand-600'],
  ...['danger', 'warning', 'success', 'info'].map((color) => [color, color + '-soft']),
]) {
  const [dark, light] = [luminance(fg), luminance(bg)].sort((a, b) => a - b);
  const ratio = (light + 0.05) / (dark + 0.05);
  console.log(fg, bg, ratio.toFixed(2));
  assert.ok(ratio >= 4.5);
}
