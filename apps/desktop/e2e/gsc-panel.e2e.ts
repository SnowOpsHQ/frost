// Specs: specs/gsc-panel.spec.ts (GSC_PANEL_COPY, GSC_PANEL_TEXT, GSC_SCOPE_LABELS), specs/gsc.spec.ts (gscDateRange,
// GSC_LIMITS), specs/seo-sidebar.spec.ts (SEO_PANELS), specs/command-palette.spec.ts (FEATURE_PANEL_JUMPS)
// Acceptance: specs/gsc-panel.feature.md (End to end)
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { GSC_DEVICE_LABELS, GSC_FILTER_TEXT, GSC_PANEL_COPY, GSC_RANGE_PRESET_LABELS, gscPresetRange } from '@app/specs/gsc-panel.spec';
import { GSC_COUNTRY_ALPHA3, GSC_LIMITS, gscDateRange, gscRetentionStart, type GscQueryScope, type GscRangeDays } from '@app/specs/gsc.spec';
import { accountHelpers, fakeAccountEnv } from './account-helpers';
import { startFakeBackend, type FakeBackend } from './fake-backend';
import { fakeCountryRows, fakeDateRows, fakeFilterEcho, fakeFiltersOf, startFakeGoogle, type FakeGoogle, type FakeQuery } from './fake-google';
import { closeApp, launchApp, startLoopbackServer } from './harness';
import { atNarrowestPanel, chromeHelpers, cutText } from './helpers';

let backend: FakeBackend;
let google: FakeGoogle;
let site: { origin: string; close(): Promise<void> };
let profile: string;
let app: ElectronApplication | undefined;
let page: Page;
const { go, press, chromeCaughtUp } = chromeHelpers(
  () => app!,
  () => page,
);
const { recordOpenExternal, accountState, connectInSettings } = accountHelpers(
  () => app!,
  () => page,
);

const PAGE_PATH = '/blog/post';
const pageUrl = () => `${site.origin}${PAGE_PATH}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return `${MONTHS[m - 1]} ${d}, ${y}`;
};
const plusDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const panel = () => page.getByTestId('gsc-panel');
const settings = () => page.getByTestId('settings-view');
const railItem = (id: string) => page.locator(`[data-testid="seo-rail-item"][data-panel="${id}"]`);
const scopeButton = (scope: GscQueryScope) => page.locator(`[data-testid="gsc-scope"][data-scope="${scope}"]`);
const rangeButton = (days: number) => page.locator(`[data-testid="gsc-range"][data-days="${days}"]`);
const tile = (metric: string) => page.locator(`[data-testid="gsc-tile"][data-metric="${metric}"]`);
/**
 * Every request to the fake Google's OAuth and Search Console endpoints (`GET /` from a local port
 * probe on the test machine is not Google traffic and not frost's).
 */
const googleCalls = () => google.requests.filter((request) => / \/(o\/oauth2\/|token|revoke|webmasters\/)/.test(request));
/** The fake Google's reads of one dimension, in order. */
const readsOf = (dimension: 'date' | 'query' | 'country') => google.queries.filter((q) => (q.body.dimensions as string[] | undefined)?.[0] === dimension);
/** The fake Google's date-dimension reads, in order. */
const dateQueries = () => readsOf('date');
/** A read's country and device filters. */
const filtersOf = (q: FakeQuery) => {
  const { country, device } = fakeFiltersOf(q.body);
  return { country, device };
};
/** The page's rows (the fake's default): the range's first three days. */
const PAGE_ROWS: FakeGoogle['dateRows'] = (start) => fakeDateRows(start);
/** The property's rows: ten times the page's clicks and impressions. */
const PROPERTY_ROWS: FakeGoogle['dateRows'] = (start) => fakeDateRows(start).map((row) => ({ ...row, clicks: row.clicks * 10, impressions: row.impressions * 10 }));

/** Opens the sidebar on the Search Console panel (from the rail). */
async function openPanel(): Promise<void> {
  if ((await page.getByTestId('seo-sidebar').getAttribute('data-open')) !== 'true' || (await page.getByTestId('seo-panel').getAttribute('data-panel')) !== 'search-console') await railItem('search-console').click();
  await expect(page.getByTestId('seo-panel')).toHaveAttribute('data-panel', 'search-console');
  await expect(panel()).toBeVisible();
}

/**
 * A connected test's own starting point: the loopback page in the panel with `scope`, `days` and the
 * clicks chart chosen, and the fake answering the page's rows to page reads and the property's to
 * property reads.
 */
async function showData(scope: GscQueryScope, days: GscRangeDays): Promise<void> {
  // A read with a page filter is this page's; one without, the property's (both echo a country or device filter).
  google.dateRows = (start, end, filters) => fakeFilterEcho(filters.page === null ? PROPERTY_ROWS(start, end, filters) : PAGE_ROWS(start, end, filters), filters);
  await openPanel();
  if (!(await page.getByTestId('address').inputValue()).includes(`${new URL(site.origin).host}${PAGE_PATH}`)) await go(pageUrl());
  await scopeButton(scope).click();
  await page.getByTestId('gsc-range-select').click();
  await rangeButton(days).click();
  await expect(scopeButton(scope)).toHaveAttribute('aria-pressed', 'true');
  await expect(rangeButton(days)).toHaveAttribute('aria-pressed', 'true');
  await expect(panel()).toHaveAttribute('data-state', 'data');
  await expect(panel()).toHaveAttribute('data-pending', 'false');
  if ((await tile('clicks').getAttribute('aria-pressed')) !== 'true') await tile('clicks').click();
}

// One serial sequence, documented, never signed in to frost (Search Console needs no account): not
// connected, then connected (through the panel's own button and Settings). Every test after
// `gsc-panel-page-totals-and-chart` sets up the scope, range, metric and fake rows it needs itself
// (`showData`), so those can run in any order.
test.describe.serial('the Search Console panel', () => {
  test.beforeAll(async () => {
    backend = await startFakeBackend();
    google = await startFakeGoogle();
    site = await startLoopbackServer();
    google.sites = [{ siteUrl: `${site.origin}/`, permissionLevel: 'siteOwner' }];
    profile = await mkdtemp(path.join(tmpdir(), 'frost-e2e-gsc-panel-'));
    ({ app, page } = await launchApp([], { userDataDir: profile, env: fakeAccountEnv(backend, google) }));
    await page.waitForLoadState('domcontentloaded');
    await recordOpenExternal();
    await chromeCaughtUp();
  });

  test.afterAll(async () => {
    await closeApp(app);
    await backend?.close();
    await google?.close();
    await site?.close();
    if (profile) await rm(profile, { recursive: true, force: true });
  });

  test('gsc-panel-not-connected', async () => {
    // Never signed in to frost: Search Console needs no account (2026-10-29).
    expect((await accountState()).status).toBe('signed-out');
    await go(pageUrl());
    // specs/workspace-feedback.feature.md — cold-start-docks
    await railItem('overview').click();
    // The audit is ready: Overview has its dot, the rerun button and the audit's footer …
    await expect(railItem('overview')).toHaveAttribute('data-status', /^(pass|warn|error)$/);
    await expect(page.getByTestId('seo-rerun')).toBeVisible();
    await expect(page.getByTestId('seo-duration')).toBeVisible();
    // … but Search Console has no rules: no dot, no rerun button, no audit footer.
    await expect(railItem('search-console')).not.toHaveAttribute('data-status', /.*/);
    await expect(railItem('search-console').locator('.seo-rail-dot')).toHaveCount(0);
    await openPanel();
    await expect(page.getByTestId('seo-rerun')).toHaveCount(0);
    await expect(page.getByTestId('seo-duration')).toHaveCount(0);
    await expect(panel()).toHaveAttribute('data-state', 'not-connected');
    await expect(page.getByTestId('gsc-notice-title')).toHaveText(GSC_PANEL_COPY['not-connected'].title);
    // No controls without a connection.
    await expect(page.getByTestId('gsc-scopes')).toHaveCount(0);
    await expect(page.getByTestId('gsc-action')).toHaveText('Connect in Settings');
    expect(googleCalls()).toEqual([]);
    // Connect opens Settings on Search Console (connecting itself needs the click there).
    await page.getByTestId('gsc-action').click();
    await expect(settings()).toBeVisible();
    await expect(page.locator('#settings-section-search-console')).toBeFocused();
    await expect(page.getByTestId('gsc-connect')).toBeVisible();
  });

  test('gsc-panel-page-totals-and-chart', async () => {
    // Connect (in the Settings sheet the panel opened).
    if ((await settings().count()) === 0) await page.getByTestId('gsc-action').click();
    await connectInSettings();
    await page.getByTestId('settings-close').click();
    await expect(settings()).toHaveCount(0);
    await showData('page', 28);
    const range = gscDateRange(28, Date.now());
    // The read: this page (its URL-prefix property), the 28-day range, the page filter.
    const read = dateQueries().filter((q) => q.body.startDate === range.start && q.body.dimensionFilterGroups !== undefined).at(-1)!;
    expect(read.siteUrl).toBe(`${site.origin}/`);
    expect(read.body).toMatchObject({ startDate: range.start, endDate: range.end, dimensionFilterGroups: [{ filters: [{ dimension: 'page', operator: 'equals', expression: pageUrl() }] }] });
    await expect(page.getByTestId('gsc-property-site')).toHaveText(`${site.origin}/`);
    // Totals of the fake rows: 10 + 20 + 30 clicks over 100 + 200 + 300 impressions; position weighted (2·100 + 3·200 + 4·300) / 600.
    await expect(page.getByTestId('gsc-total-clicks')).toHaveText('60');
    await expect(page.getByTestId('gsc-total-impressions')).toHaveText('600');
    await expect(page.getByTestId('gsc-total-ctr')).toHaveText('10.0%');
    await expect(page.getByTestId('gsc-total-position')).toHaveText('3.3');
    // The fake answers the range's first three days only: data through the third, said so.
    const last = plusDays(range.start, 2);
    await expect(page.getByRole('group', { name: `Totals, through ${day(last)}` })).toBeVisible();
    // Under the chart: how many days it has and why not more; on it, those days, the last one's value and the days without.
    await expect(page.getByTestId('gsc-reported')).toHaveText('3 of 28 days reported.');
    await expect(page.locator('.gsc-note')).toContainText('Days without impressions are left out.');
    await expect(page.locator('.gsc-note')).toContainText('A lower position is better.');
    await expect(page.getByTestId('gsc-dot')).toHaveCount(3);
    await expect(page.getByTestId('gsc-last')).toHaveText(`30 on ${day(last).split(',')[0]}`);
    await expect(page.getByTestId('gsc-gap-label')).toHaveText(`No data for ${day(plusDays(last, 1)).split(',')[0]} – ${day(range.end).split(',')[0]}`);
    await expect(page.getByTestId('gsc-freshness')).toHaveText(`Search Console data lags about two days; range ${day(range.start)} – ${day(range.end)}, data through ${day(last)}.`);
    // The chart: clicks, one line over the three answered days (it ends there: no false drop to 0).
    const chart = page.getByTestId('gsc-chart');
    await expect(chart).toHaveAttribute('data-metric', 'clicks');
    await expect(chart).toHaveAttribute('data-inverted', 'false');
    await expect(page.getByTestId('gsc-line')).toHaveCount(1);
    expect((await page.getByTestId('gsc-line').getAttribute('d'))!.match(/[ML]/g)).toHaveLength(3);
    await expect(page.getByTestId('gsc-chart-svg')).toHaveAttribute('role', 'img');
    await expect(page.getByTestId('gsc-chart-svg').locator('title')).toHaveCount(0);
    await expect(page.getByTestId('gsc-chart-svg')).toHaveAttribute('aria-label', new RegExp(`^Clicks per day, ${day(range.start)} to ${day(range.end)}, data through ${day(last)}: 60 in total;`));
    await expect(page.getByTestId('gsc-chart-table').locator('caption')).toHaveText('Clicks per day');
    const fake = fakeDateRows(range.start);
    const rows = page.getByTestId('gsc-chart-row');
    await expect(rows).toHaveCount(fake.length);
    for (const [i, row] of fake.entries()) {
      await expect(rows.nth(i)).toHaveAttribute('data-date', row.keys[0]!);
      await expect(rows.nth(i)).toHaveAttribute('data-value', String(row.clicks));
    }
    await expect(page.getByTestId('gsc-x-tick')).toHaveCount(3);
  });

  test('gsc-panel-property-scope', async () => {
    await showData('page', 28);
    const before = dateQueries().length;
    await scopeButton('property').click();
    await expect(scopeButton('property')).toHaveAttribute('aria-pressed', 'true');
    await expect(scopeButton('property')).toHaveAttribute('title', `${site.origin}/`);
    await expect(page.getByTestId('gsc-total-clicks')).toHaveText('600');
    await expect(page.getByTestId('gsc-total-impressions')).toHaveText('6,000');
    await expect(page.getByTestId('gsc-property-site')).toHaveText(`${site.origin}/`);
    // At most one read (none if main still holds the property's answer), without a page filter.
    expect(dateQueries().length - before).toBeLessThanOrEqual(1);
    expect(dateQueries().filter((q) => q.body.dimensionFilterGroups === undefined).length).toBeGreaterThan(0);
    // Back to this page: the page's totals again.
    await scopeButton('page').click();
    await expect(page.getByTestId('gsc-total-clicks')).toHaveText('60');
  });

  test('gsc-panel-range-change', async () => {
    await showData('page', 28);
    const before = dateQueries().length;
    // The fake holds the new read until it is released, so the pending state is there to see.
    const release = google.holdQueries();
    try {
      await page.getByTestId('gsc-range-select').click();
      await rangeButton(7).click();
      await expect(rangeButton(7)).toHaveAttribute('aria-pressed', 'true');
      // The last data stays shown, dimmed, until the new read answers.
      await expect.poll(() => dateQueries().length).toBe(before + 1);
      await expect(panel()).toHaveAttribute('data-pending', 'true');
      await expect(page.getByTestId('gsc-total-clicks')).toBeVisible();
    } finally {
      release();
    }
    const range = gscDateRange(7, Date.now());
    expect(dateQueries().at(-1)!.body).toMatchObject({ startDate: range.start, endDate: range.end });
    await expect(panel()).toHaveAttribute('data-pending', 'false');
    await expect(panel()).toHaveAttribute('data-state', 'data');
    await expect(page.getByTestId('gsc-freshness')).toContainText(`${day(range.start)} – ${day(range.end)}`);
    // No polling: nothing more is asked while the panel just shows.
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(dateQueries().length).toBe(before + 1);
  });

  test('gsc-panel-top-queries', async () => {
    await showData('page', 7);
    const rows = page.getByTestId('gsc-query-row');
    await expect(rows).toHaveCount(GSC_LIMITS.maxTopQueries);
    await expect(page.getByTestId('gsc-query-text').first()).toHaveText('fake query 1');
    await expect(page.getByTestId('gsc-query-clicks').first()).toHaveText('1,000');
    await expect(page.getByTestId('gsc-query-text').nth(1)).toHaveText('fake query 2');
    // seo-sheet-workflows.feature.md 14C. Clicks, impressions and position without opening anything; the full table adds CTR.
    await expect(rows.first().locator('td')).toHaveText(['1,000', '10,000', '1.0']);
    const queries = page.getByTestId('gsc-queries');
    await expect(queries.getByRole('columnheader')).toHaveText(['Query', 'Clicks', 'Impr.', 'Pos.']);
    const whole = async () => {
      expect(await cutText(page.locator('.gsc-data'))).toEqual([]);
      expect(await page.locator('.seo-body').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    };
    await whole();
    await atNarrowestPanel(page, whole);
    await page.getByRole('button', { name: 'Full table' }).click();
    await expect(queries.getByRole('columnheader')).toHaveText(['Query', 'Clicks', 'Impr.', 'CTR', 'Pos.']);
    await expect(rows.first().getByTestId('gsc-query-ctr')).toHaveText('10.0%');
    await expect(page.locator('.gsc-queries-table thead')).toHaveCSS('position', 'sticky');
    await page.getByRole('button', { name: 'Full table' }).click();
    const read = google.queries.filter((q) => (q.body.dimensions as string[] | undefined)?.[0] === 'query' && q.body.startDate === gscDateRange(7, Date.now()).start).at(-1)!;
    expect(read.body).toMatchObject({ rowLimit: GSC_LIMITS.maxTopQueries });
  });

  test('gsc-panel-position-inverted', async () => {
    await showData('page', 28);
    const before = google.queries.length;
    await tile('position').click();
    await expect(tile('position')).toHaveAttribute('aria-pressed', 'true');
    const chart = page.getByTestId('gsc-chart');
    await expect(chart).toHaveAttribute('data-metric', 'position');
    await expect(chart).toHaveAttribute('data-inverted', 'true');
    await expect(page.getByTestId('gsc-chart-svg')).toHaveAttribute('aria-label', /lower is better/);
    // The best position's tick is drawn above the worst's, and the ticks are evenly spaced.
    const ticks = await page.getByTestId('gsc-y-tick').evaluateAll((nodes) =>
      nodes.map((node) => ({ value: Number(node.getAttribute('data-value')), y: Number(node.querySelector('line')!.getAttribute('y1')) })),
    );
    const best = ticks.reduce((a, b) => (a.value < b.value ? a : b));
    const worst = ticks.reduce((a, b) => (a.value > b.value ? a : b));
    expect(best.y).toBeLessThan(worst.y);
    const gaps = ticks.slice(1).map((t, i) => t.value - ticks[i]!.value);
    expect(new Set(gaps.map((g) => g.toFixed(6))).size).toBe(1);
    // Choosing a metric reads nothing.
    expect(google.queries.length).toBe(before);
    await tile('clicks').click();
  });

  test('gsc-panel-no-property-and-not-web', async () => {
    await openPanel();
    const port = new URL(site.origin).port;
    await go(`http://localhost:${port}/elsewhere`);
    await expect(panel()).toHaveAttribute('data-state', 'no-property');
    await expect(page.getByTestId('gsc-notice-message')).toHaveText(`None of your Search Console properties covers localhost:${port}.`);
    await expect(page.getByTestId('gsc-scopes')).toHaveCount(0);
    // A new, empty tab: no web page.
    await press('chrome', 'T', ['mod']);
    await expect(panel()).toHaveAttribute('data-state', 'not-a-web-page');
    await expect(page.getByTestId('gsc-notice-message')).toHaveText(GSC_PANEL_COPY['not-a-web-page'].message);
    await press('chrome', 'W', ['mod']);
    await go(pageUrl());
    await expect(panel()).toHaveAttribute('data-state', 'data');
  });

  test('gsc-panel-palette-whole-property', async () => {
    await showData('page', 28);
    await railItem('overview').click();
    await expect(page.getByTestId('seo-panel')).toHaveAttribute('data-panel', 'overview');
    await press('chrome', 'K', ['mod']);
    await expect(page.getByTestId('command-palette')).toBeVisible();
    await page.getByTestId('command-palette-input').fill('whole property');
    await page.locator('[data-testid="command-palette-option"][data-action="search-console.whole-property"]').click();
    await expect(page.getByTestId('command-palette')).toHaveCount(0);
    await expect(page.getByTestId('seo-panel')).toHaveAttribute('data-panel', 'search-console');
    await expect(scopeButton('property')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('gsc-total-clicks')).toHaveText('600');
    // The panel's own jump.
    await railItem('overview').click();
    await press('chrome', 'K', ['mod']);
    await page.getByTestId('command-palette-input').fill('search console panel');
    await page.locator('[data-testid="command-palette-option"][data-action="panel.search-console"]').click();
    await expect(page.getByTestId('seo-panel')).toHaveAttribute('data-panel', 'search-console');
    await expect(railItem('search-console')).toBeFocused();
  });
  test('gsc-panel-custom-range', async () => {
    await showData('page', 28);
    const before = dateQueries().length;
    // The calendar opens only from its button (a dialog popup), with focus inside it.
    const opener = page.getByTestId('gsc-custom-range');
    await expect(opener).toHaveText(GSC_FILTER_TEXT.customOption);
    await expect(opener).toHaveAttribute('aria-expanded', 'false');
    await page.getByTestId('gsc-range-select').click();
    await opener.click();
    const calendar = page.getByTestId('gsc-calendar');
    await expect(calendar).toBeVisible();
    await expect(opener).toHaveAttribute('aria-expanded', 'true');
    await expect(calendar.locator('td:focus')).toHaveCount(1);
    // Opening it reads nothing.
    expect(dateQueries().length).toBe(before);
    // The month before the lag day's is wholly within reach: pick its 5th, then its 20th.
    await page.getByTestId('gsc-calendar-previous').click();
    const start = (await calendar.locator('td.gsc-cal-day[data-date$="-05"]').getAttribute('data-date'))!;
    const end = (await calendar.locator('td.gsc-cal-day[data-date$="-20"]').getAttribute('data-date'))!;
    await calendar.locator(`td[data-date="${start}"]`).click();
    await expect(calendar.locator(`td[data-date="${start}"]`)).toHaveAttribute('aria-selected', 'true');
    await expect(calendar).toBeVisible();
    await calendar.locator(`td[data-date="${end}"]`).click();
    // The second pick applies the range and closes the calendar; focus goes back to its button.
    await expect(calendar).toHaveCount(0);
    await expect(page.getByTestId('gsc-range-select')).toBeFocused();
    await expect(opener).toHaveAttribute('aria-expanded', 'false');
    await expect(opener).toHaveAttribute('data-active', 'true');
    await expect(opener).toHaveAttribute('aria-label', `${GSC_FILTER_TEXT.customButton}: ${day(start)} – ${day(end)}`);
    // No day preset is chosen any more.
    await expect(page.locator('[data-testid="gsc-range"][aria-pressed="true"]')).toHaveCount(0);
    // One read over exactly the picked days, and the panel says so.
    await expect.poll(() => dateQueries().length).toBe(before + 1);
    expect(dateQueries().at(-1)!.body).toMatchObject({ startDate: start, endDate: end });
    await expect(panel()).toHaveAttribute('data-pending', 'false');
    await expect(page.getByTestId('gsc-freshness')).toContainText(`range ${day(start)} – ${day(end)}`);
    await expect(page.getByTestId('gsc-total-clicks')).toHaveText('60');
  });

  test('gsc-panel-16m-preset', async () => {
    await showData('page', 28);
    const before = dateQueries().length;
    const select = page.getByTestId('gsc-range-select');
    await select.click();
    const months = page.locator('[data-testid="gsc-range"][data-days="16m"]');
    await expect(months).toHaveText(GSC_RANGE_PRESET_LABELS['16m']);
    await months.click();
    await expect(select).toContainText(GSC_RANGE_PRESET_LABELS['16m']);
    await expect(page.getByTestId('gsc-calendar')).toHaveCount(0);
    await expect(rangeButton(28)).toHaveAttribute('aria-pressed', 'false');
    // One read, from the first day Search Console still holds to the lag day.
    const range = gscPresetRange('16m', Date.now());
    expect(range.start).toBe(gscRetentionStart(Date.now()));
    expect(range.end).toBe(gscDateRange(1, Date.now()).end);
    await expect.poll(() => dateQueries().length).toBe(before + 1);
    expect(dateQueries().at(-1)!.body).toMatchObject({ startDate: range.start, endDate: range.end });
    await expect(panel()).toHaveAttribute('data-pending', 'false');
    await expect(page.getByTestId('gsc-freshness')).toContainText(`range ${day(range.start)} – ${day(range.end)}`);
    // The fake answers the range's first three days: the chart's table has them.
    await expect(page.getByTestId('gsc-chart-row').first()).toHaveAttribute('data-date', range.start);
  });

  test('gsc-panel-country-device-filters', async () => {
    await showData('page', 28);
    await page.getByTestId('gsc-filter-summary').click();
    const country = page.getByTestId('gsc-country');
    const device = page.getByTestId('gsc-device');
    // The countries the fake answered for this page and range, named (in name order); no filter yet.
    await expect(country.locator('option')).toHaveText([GSC_FILTER_TEXT.allCountries, 'Germany', 'India', 'United Kingdom', 'United States']);
    await expect(device.locator('option')).toHaveText([GSC_FILTER_TEXT.allDevices, ...Object.values(GSC_DEVICE_LABELS)]);
    await expect(page.getByTestId('gsc-clear-filters')).toHaveCount(0);
    expect(filtersOf(readsOf('country').at(-1)!)).toEqual({ country: null, device: null });

    // A country: one performance read and one top-queries read with it; the countries are not read again.
    let counts = { date: readsOf('date').length, query: readsOf('query').length, country: readsOf('country').length };
    await country.selectOption('gbr');
    await expect(country).toHaveAttribute('data-active', 'true');
    // The fake's echo: a country halves the clicks and names itself in the queries.
    await expect(page.getByTestId('gsc-total-clicks')).toHaveText('30');
    await expect(page.getByTestId('gsc-total-impressions')).toHaveText('300');
    await expect(page.getByTestId('gsc-query-text').first()).toHaveText('fake query 1 (gbr)');
    expect(readsOf('date').length - counts.date).toBe(1);
    expect(readsOf('query').length - counts.query).toBe(1);
    expect(readsOf('country').length - counts.country).toBe(0);
    expect(filtersOf(readsOf('date').at(-1)!)).toEqual({ country: 'gbr', device: null });
    expect(filtersOf(readsOf('query').at(-1)!)).toEqual({ country: 'gbr', device: null });
    // Still this page's read.
    expect(fakeFiltersOf(readsOf('date').at(-1)!.body).page).toBe(pageUrl());

    // A device too: one more of each, and the countries again (for the device).
    counts = { date: readsOf('date').length, query: readsOf('query').length, country: readsOf('country').length };
    await device.selectOption('MOBILE');
    await expect(device).toHaveAttribute('data-active', 'true');
    await expect(page.getByTestId('gsc-total-clicks')).toHaveText('6');
    await expect(page.getByTestId('gsc-query-text').first()).toHaveText('fake query 1 (gbr, MOBILE)');
    await expect.poll(() => readsOf('country').length - counts.country).toBe(1);
    expect(readsOf('date').length - counts.date).toBe(1);
    expect(readsOf('query').length - counts.query).toBe(1);
    expect(filtersOf(readsOf('date').at(-1)!)).toEqual({ country: 'gbr', device: 'MOBILE' });
    expect(filtersOf(readsOf('country').at(-1)!)).toEqual({ country: null, device: 'MOBILE' });
    // The chosen country stays chosen while the countries are read again.
    await expect(country).toHaveValue('gbr');
    await expect(page.getByTestId('gsc-clear-filters')).toHaveText(GSC_FILTER_TEXT.clear);
    // Every control's label whole ("United Kingdom", the dates, the filters in force), at the default width and at
    // 300px, where the rows wrap (design-tokens.feature.md, The panels at 300px).
    const controls = page.locator('.gsc-controls');
    expect(await cutText(controls)).toEqual([]);
    await atNarrowestPanel(page, async () => {
      expect(await cutText(controls)).toEqual([]);
      expect(await page.locator('.seo-body').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    });

    // Leaves no filter for the other tests.
    if (await page.getByTestId('gsc-clear-filters').isHidden()) await page.getByTestId('gsc-filter-summary').click();
    await page.getByTestId('gsc-clear-filters').click();
    await expect(page.getByTestId('gsc-total-clicks')).toHaveText('60');

    // Every country Search Console names (GSC_COUNTRY_ALPHA3, some 240). The filters' split is the
    // stylesheet's (design-tokens.feature.md, The panels at 300px): at the default width two equal columns
    // on one line whatever is chosen, on every OS; at 300px a line each. "United Kingdom" is whole at both,
    // the longest name ends in an ellipsis inside its select, and changing the choice moves nothing.
    google.countryRows = () => Object.keys(GSC_COUNTRY_ALPHA3).map((code, i) => ({ keys: [code], clicks: 1_000 - i, impressions: 10_000, ctr: 0.1, position: 3 }));
    // A device not chosen before in this test, so main reads the countries again (it keeps each answer).
    await device.selectOption('TABLET');
    await expect.poll(() => country.locator('option').count()).toBeGreaterThan(200);
    const layout = () =>
      page.locator('.gsc-controls').evaluate((controls) => {
        const box = (selector: string) => {
          const b = controls.querySelector(selector)!.getBoundingClientRect();
          return { x: Math.round(b.x * 10) / 10, y: Math.round(b.y * 10) / 10, w: Math.round(b.width * 10) / 10 };
        };
        return { row: box('.gsc-filter-row'), country: box('[data-testid="gsc-country"]'), device: box('[data-testid="gsc-device"]'), clear: box('[data-testid="gsc-clear-filters"]'), below: box('[data-testid="gsc-property-whole"]') };
      });
    const choose = async (code: string) => {
      await country.selectOption(code);
      await expect(panel()).toHaveAttribute('data-pending', 'false');
    };
    const longest = await country.evaluate((select: HTMLSelectElement) => [...select.options].reduce((a, b) => (b.text.length > a.text.length ? b : a)).value);
    const split = async (narrow: boolean) => {
      const seen: Awaited<ReturnType<typeof layout>>[] = [];
      for (const code of ['', 'gbr', longest, 'vct']) {
        await choose(code);
        const at = await layout();
        const widths = `country ${at.country.w}px, device ${at.device.w}px, row ${at.row.w}px (${code || 'all'}, ${narrow ? '300px' : 'default'})`;
        // In the run's log on every OS (the split is the stylesheet's; this says what each drew).
        console.log(`gsc filter split on ${process.platform}: ${widths}`);
        if (narrow) {
          // A line each, the row's width.
          expect(at.device.y, widths).toBeGreaterThan(at.country.y);
          expect(Math.abs(at.country.w - at.row.w), widths).toBeLessThanOrEqual(1);
          expect(Math.abs(at.device.w - at.row.w), widths).toBeLessThanOrEqual(1);
        } else {
          // One line, 1:1 to the pixel.
          expect(Math.abs(at.country.y - at.device.y), widths).toBeLessThanOrEqual(1);
          expect(Math.abs(at.country.w - at.device.w), widths).toBeLessThanOrEqual(1);
        }
        if (code === 'gbr') expect(await cutText(controls), widths).toEqual([]);
        seen.push(at);
      }
      // Nothing moved as the choice changed: the selects, "Clear filters" and the line under them.
      expect(seen.map((at) => JSON.stringify(at)), 'boxes per choice').toEqual(seen.map(() => JSON.stringify(seen[0])));
    };
    await split(false);
    await atNarrowestPanel(page, async () => {
      await split(true);
      expect(await page.locator('.seo-body').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    });
    google.countryRows = () => fakeCountryRows();
    if (await page.getByTestId('gsc-clear-filters').isHidden()) await page.getByTestId('gsc-filter-summary').click();
    await page.getByTestId('gsc-clear-filters').click();
    await expect(page.getByTestId('gsc-total-clicks')).toHaveText('60');
  });

  test('gsc-panel-clear-filters', async () => {
    await showData('property', 28);
    if (await page.getByTestId('gsc-country').isHidden()) await page.getByTestId('gsc-filter-summary').click();
    await page.getByTestId('gsc-country').selectOption('usa');
    await page.getByTestId('gsc-device').selectOption('DESKTOP');
    // The property's rows, with both filters echoed: 600 clicks / 10.
    await expect(page.getByTestId('gsc-total-clicks')).toHaveText('60');
    const counts = { date: readsOf('date').length, query: readsOf('query').length, country: readsOf('country').length };
    const clear = page.getByTestId('gsc-clear-filters');
    await clear.click();
    // Both filters reset (not the scope or the range), the button goes, focus stays in the filters.
    await expect(clear).toHaveCount(0);
    await expect(page.getByTestId('gsc-country')).toBeFocused();
    await expect(page.getByTestId('gsc-country')).toHaveValue('');
    await expect(page.getByTestId('gsc-device')).toHaveValue('');
    await expect(page.getByTestId('gsc-country')).not.toHaveAttribute('data-active', 'true');
    await expect(scopeButton('property')).toHaveAttribute('aria-pressed', 'true');
    await expect(rangeButton(28)).toHaveAttribute('aria-pressed', 'true');
    // The unfiltered property again: at most one read of each (none where main still holds the
    // unfiltered answer from before), each without a country or device.
    await expect(page.getByTestId('gsc-total-clicks')).toHaveText('600');
    await expect(page.getByTestId('gsc-query-text').first()).toHaveText('fake query 1');
    await expect(page.getByTestId('gsc-country').locator('option')).toHaveCount(5);
    for (const dimension of ['date', 'query', 'country'] as const) {
      const reads = readsOf(dimension).slice(counts[dimension]);
      expect(reads.length, dimension).toBeLessThanOrEqual(1);
      for (const read of reads) expect(filtersOf(read), dimension).toEqual({ country: null, device: null });
    }
  });
});
