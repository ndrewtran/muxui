import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import test from 'node:test';
import { awaitFontsAndFrames, launchBrowser, packageRoot, pageShell, startServer } from './harness.mjs';

// Kiritimati is UTC+14 and Pago Pago UTC-11, so server and browser always
// disagree about today. 12:00 UTC on 15 March 2026 is 16 and 15 March; 05:00 UTC
// on 1 May 2026 is 1 May and 30 April, a month boundary. The browser clock is
// fixed, so the expected month never depends on the real date.
const MID_MONTH = Date.UTC(2026, 2, 15, 12);
const MONTH_BOUNDARY = Date.UTC(2026, 4, 1, 5);

// Each calendar records what its forwarded ref holds in a mount effect.
const CALENDAR_FIXTURE = `function RefProbe({ id, component, label }) {
  const ref = React.useRef(null);
  React.useEffect(() => {
    window.__calendarRefs = { ...window.__calendarRefs, [id]: { onMount: ref.current, ref } };
  }, [id]);
  return React.createElement('section', { id }, React.createElement(component, { 'aria-label': label, ref }));
}
function TimezoneFixture({ prefix = '' }) {
  const h = React.createElement;
  return h('main', null,
    h(RefProbe, { id: prefix + 'single', component: Calendar, label: 'Date' }),
    h(RefProbe, { id: prefix + 'range', component: RangeCalendar, label: 'Stay' }));
}`;

// Empty date fields and pickers on a page of their own. The mount effect runs once hydration has committed, so any mismatch is
// reported first.
const PICKER_FIXTURE = `function PickerFixture() {
  const h = React.createElement;
  React.useEffect(() => { document.documentElement.dataset.hydrated = 'true'; }, []);
  return h('main', null,
    h(DateField, { label: 'Start' }),
    h(DatePicker, { label: 'Due' }),
    h(DateRangePicker, { label: 'Stay' }));
}`;

// Server rendering runs in a child process so its timezone and clock are fixed
// before any date code loads.
function serverMarkup(fixedTime) {
  const script = `
    Date.now = () => ${fixedTime};
    const React = (await import('react')).default;
    const { renderToString } = await import('react-dom/server');
    const { Calendar, RangeCalendar } = await import(${JSON.stringify(resolve(packageRoot, 'src/collections.mjs'))});
    const { DateField, DatePicker, DateRangePicker } = await import(${JSON.stringify(resolve(packageRoot, 'src/fields.ts'))});
    ${CALENDAR_FIXTURE}
    ${PICKER_FIXTURE}
    process.stdout.write(JSON.stringify({ calendars: renderToString(React.createElement(TimezoneFixture)), pickers: renderToString(React.createElement(PickerFixture)) }));`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: packageRoot, env: { ...process.env, TZ: 'Pacific/Kiritimati' }, encoding: 'utf8' }));
}

async function hydrateAcrossTimezones(fixedTime, { today, todayLabel, heading, year }) {
  const { calendars: markup, pickers } = serverMarkup(fixedTime);
  assert.doesNotMatch(markup, /data-muxui-state-today|Today,/u, 'the server renders no today marker');
  assert.doesNotMatch(markup, /role="button"[^>]*aria-label/u, 'the server renders no day cells');
  assert.doesNotMatch(markup, /20\d\d</u, 'the server renders no month heading');
  // Hydration waits for the test so the server frame can be measured first.
  const entry = `import React from 'react';
    import { createRoot, hydrateRoot } from 'react-dom/client';
    import { Calendar, RangeCalendar } from '/src/collections.mjs';
    import '/generated/styles.css';
    ${CALENDAR_FIXTURE}
    await new Promise((resolve) => { window.__hydrate = resolve; });
    hydrateRoot(document.getElementById('root'), React.createElement(TimezoneFixture));
    // Client-only calendars give the reference heights after navigation.
    window.__mountClient = () => createRoot(document.getElementById('client')).render(React.createElement(TimezoneFixture, { prefix: 'client-' }));`;
  const pickerEntry = `import React from 'react';
    import { hydrateRoot } from 'react-dom/client';
    import { DateField, DatePicker, DateRangePicker } from '/src/fields.ts';
    import '/generated/styles.css';
    ${PICKER_FIXTURE}
    hydrateRoot(document.getElementById('root'), React.createElement(PickerFixture));`;
  const { url, close } = await startServer({
    entries: ['src/collections.mjs', 'src/fields.ts'],
    pages: {
      '/calendar-timezone.html': pageShell({ head: '<link rel="stylesheet" href="/generated/styles.css">', body: `<div id="root">${markup}</div><div id="client"></div>`, entry: '/calendar-timezone-entry.mjs' }),
      '/date-picker.html': pageShell({ head: '<link rel="stylesheet" href="/generated/styles.css">', body: `<div id="root">${pickers}</div>`, entry: '/date-picker-entry.mjs' }),
    },
    modules: { '/calendar-timezone-entry.mjs': entry, '/date-picker-entry.mjs': pickerEntry },
  });
  let browser;
  try {
    browser = await launchBrowser();
    const context = await browser.newContext({ timezoneId: 'Pacific/Pago_Pago', locale: 'en-US', viewport: { width: 900, height: 900 } });
    const page = await context.newPage();
    await page.clock.setFixedTime(fixedTime);
    const messages = [];
    page.on('pageerror', (error) => messages.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error' || message.type() === 'warning') messages.push(message.text()); });
    await page.goto(`${url}/calendar-timezone.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.__hydrate === 'function');
    await awaitFontsAndFrames(page);
    const heights = () => page.evaluate(() => ['single', 'range'].map((id) => document.querySelector(`#${id} > div`).getBoundingClientRect().height));
    const before = await heights();
    await page.evaluate(() => window.__hydrate());
    await page.locator('#range [data-muxui-state-today]').waitFor();

    for (const id of ['single', 'range']) {
      const todayCell = page.locator(`#${id} [data-muxui-state-today]`);
      assert.equal(await todayCell.count(), 1);
      assert.equal(await todayCell.textContent(), today, `${id} marks the browser's today`);
      assert.match(await todayCell.getAttribute('aria-label'), todayLabel);
      assert.equal(await page.locator(`#${id} .muxui-calendar__heading`).textContent(), heading);
      assert.equal(await page.locator(`#${id} [data-muxui-calendar-placeholder]`).count(), 0);
    }
    assert.deepEqual(await heights(), before, 'the calendar frames keep their server height');

    // Forwarded refs hold the frame root in a mount effect, then the real root.
    for (const id of ['single', 'range']) {
      const ref = await page.evaluate((key) => {
        const { onMount, ref: current } = window.__calendarRefs[key];
        return { onMount: onMount?.tagName ?? null, current: current.current === document.querySelector(`#${key} > div`) };
      }, id);
      assert.deepEqual(ref, { onMount: 'DIV', current: true }, `${id} forwarded ref`);
    }

    // After the first month change the reserve is released, matching client-mounted calendars.
    await page.evaluate(() => window.__mountClient());
    await page.locator('#client-range .muxui-range-calendar__cell[data-muxui-state-today]').waitFor();
    for (const id of ['single', 'range', 'client-single', 'client-range']) await page.locator(`#${id} .muxui-calendar__next`).click();
    await page.waitForFunction(() => ['single', 'range'].every((id) => {
      const height = (key) => document.querySelector(`#${key} > div`).getBoundingClientRect().height;
      return Math.abs(height(id) - height(`client-${id}`)) < 0.5;
    }), null, { timeout: 5000 }).catch(async () => {
      const values = await page.evaluate(() => ['single', 'range', 'client-single', 'client-range'].map((id) => document.querySelector(`#${id} > div`).getBoundingClientRect().height));
      assert.fail(`navigated heights differ: ${values.join(', ')}`);
    });
    assert.deepEqual(messages, [], messages.join('\n'));

    // Empty pickers on their own page, in the same timezone and clock.
    const pickerPage = await context.newPage();
    await pickerPage.clock.setFixedTime(fixedTime);
    const pickerMessages = [];
    pickerPage.on('pageerror', (error) => pickerMessages.push(error.message));
    pickerPage.on('console', (message) => { if (message.type() === 'error' || message.type() === 'warning') pickerMessages.push(message.text()); });
    await pickerPage.goto(`${url}/date-picker.html`, { waitUntil: 'load' });
    await pickerPage.waitForFunction(() => document.documentElement.dataset.hydrated === 'true');
    await pickerPage.locator('.muxui-date-picker .muxui-date-trigger').waitFor();
    await awaitFontsAndFrames(pickerPage);

    // An empty field steps from the current year rather than a fixed one.
    const fieldYear = pickerPage.locator('.muxui-date-field [data-muxui-state-type="year"]');
    await fieldYear.focus();
    await pickerPage.keyboard.press('ArrowUp');
    assert.equal(await fieldYear.textContent(), year, 'an empty DateField year steps from the current year');

    for (const picker of ['date-picker', 'date-range-picker']) {
      await pickerPage.locator(`.muxui-${picker} .muxui-date-trigger`).click();
      const popover = pickerPage.locator('.muxui-date-popover');
      await popover.waitFor();
      assert.equal(await popover.locator('.muxui-calendar__heading').textContent(), heading, `an empty ${picker} opens at the browser's current month`);
      assert.match(await popover.locator('[data-muxui-state-today]').getAttribute('aria-label'), todayLabel, `${picker} marks the browser's today`);
      await pickerPage.keyboard.press('Escape');
      await popover.waitFor({ state: 'detached' });
    }
    assert.deepEqual(pickerMessages, [], pickerMessages.join('\n'));
  } finally {
    await browser?.close();
    await close();
  }
}

test('real browser calendars hydrate across timezones without a today mismatch or layout shift, and empty pickers open at the current month', { timeout: 120_000 }, () => hydrateAcrossTimezones(MID_MONTH, {
  today: '15', todayLabel: /^Today, Sunday, March 15, 2026/u, heading: 'March 2026', year: '2026',
}));

test('real browser calendars hydrate across a month boundary without a heading mismatch or layout shift, and empty pickers open at the browser month', { timeout: 120_000 }, () => hydrateAcrossTimezones(MONTH_BOUNDARY, {
  today: '30', todayLabel: /^Today, Thursday, April 30, 2026/u, heading: 'April 2026', year: '2026',
}));
