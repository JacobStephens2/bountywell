import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInTimeZone } from './helpers/time-zone.mjs';
import { getHistoryCalendar } from '../js/history-calendar.js';
import { dayKey } from '../js/day-log.js';

test('History opens in the local current month and pages one month from March 31', () => {
    const today = new Date(2026, 2, 31, 23, 45);
    const inputs = { today, log: {}, categories: [] };
    const march = getHistoryCalendar(inputs);

    assert.deepEqual(march.month, new Date(2026, 2, 1));
    assert.deepEqual(march.previous, new Date(2026, 1, 1));
    assert.equal(march.next, null);

    const february = getHistoryCalendar({ ...inputs, requestedMonth: march.previous });
    assert.deepEqual(february.month, new Date(2026, 1, 1));
    assert.deepEqual(february.previous, new Date(2026, 0, 1));
    assert.deepEqual(february.next, march.month);
    assert.deepEqual(today, new Date(2026, 2, 31, 23, 45));
});

test('History pages across years and caps a future request at the current month', () => {
    const today = new Date(2026, 0, 29, 12);
    const requestedMonth = new Date(2026, 8, 30, 23);
    const inputs = { today, log: {}, categories: [] };
    const january = getHistoryCalendar({ ...inputs, requestedMonth });
    assert.deepEqual(january.month, new Date(2026, 0, 1));
    assert.deepEqual(january.previous, new Date(2025, 11, 1));
    assert.equal(january.next, null);
    assert.deepEqual(requestedMonth, new Date(2026, 8, 30, 23));

    const december = getHistoryCalendar({ ...inputs, requestedMonth: january.previous });
    assert.deepEqual(december.month, new Date(2025, 11, 1));
    assert.deepEqual(december.previous, new Date(2025, 10, 1));
    assert.deepEqual(december.next, january.month);
});

test('History returns February day cells and Sunday-based leading blanks', () => {
    const inputs = { today: new Date(2026, 2, 31), log: {}, categories: [] };
    const leap = getHistoryCalendar({ ...inputs, requestedMonth: new Date(2024, 1, 29) });
    assert.equal(leap.leadingBlankCount, 4);
    assert.equal(leap.days.length, 29);
    assert.deepEqual(leap.days[0].date, new Date(2024, 1, 1));
    assert.deepEqual(leap.days[28].date, new Date(2024, 1, 29));

    const common = getHistoryCalendar({ ...inputs, requestedMonth: new Date(2026, 1, 28) });
    assert.equal(common.leadingBlankCount, 0);
    assert.equal(common.days.length, 28);
    assert.deepEqual(common.days[27].date, new Date(2026, 1, 28));
    assert.equal(common.days[27].canEdit, true);
});

test('History shows local dates through today and counts tracked future records only in monthly totals', () => {
    const today = new Date(2026, 2, 3, 23, 45);
    const log = {
        'Sun Mar 01 2026': { beans: [] },
        'Mon Mar 02 2026': { beans: [0, 1] },
        'Tue Mar 03 2026': { beans: [0, 1, 2, 3] },
        'Wed Mar 04 2026': { beans: [0, 1, 2] },
    };
    const categories = [{ id: 'beans', servings: 3 }];
    const calendar = getHistoryCalendar({ today, log, categories });

    assert.deepEqual(calendar.days.slice(0, 4), [
        { date: new Date(2026, 2, 1), isToday: false, canEdit: true, percentage: null, blankBefore: 0 },
        { date: new Date(2026, 2, 2), isToday: false, canEdit: true, percentage: 67, blankBefore: 0 },
        { date: new Date(2026, 2, 3), isToday: true, canEdit: true, percentage: 100, blankBefore: 0 },
        { date: new Date(2026, 2, 4), isToday: false, canEdit: false, percentage: null, blankBefore: 0 },
    ]);
    assert.equal(calendar.daysTracked, 3);
    assert.equal(calendar.completeDays, 2);

    const largerPlan = getHistoryCalendar({ today, log, categories: [{ id: 'beans', servings: 5 }] });
    assert.equal(largerPlan.days[2].percentage, 80);
    assert.equal(largerPlan.daysTracked, 3);
    assert.equal(largerPlan.completeDays, 0);

    const emptyPlan = getHistoryCalendar({ today, log, categories: [] });
    assert.equal(emptyPlan.days[2].percentage, null);
    assert.equal(emptyPlan.daysTracked, 0);
    assert.equal(emptyPlan.completeDays, 0);
    assert.equal(emptyPlan.streak, 0);
});

test('History shows the Streak as of today across a month boundary on every page', () => {
    const today = new Date(2026, 2, 1);
    const log = {
        'Fri Feb 27 2026': { beans: [0] },
        'Sat Feb 28 2026': { beans: [0] },
        'Sun Mar 01 2026': { beans: [0] },
        'Mon Mar 02 2026': { beans: [0] },
    };
    const inputs = { today, log, categories: [{ id: 'beans', servings: 1 }] };
    const march = getHistoryCalendar(inputs);
    const february = getHistoryCalendar({ ...inputs, requestedMonth: march.previous });

    assert.equal(march.streak, 3);
    assert.equal(february.streak, 3);
    assert.equal(february.completeDays, 2);
});

test('History leaves a blank at a skipped local date and counts the following date once', t => {
    const originalTimezone = process.env.TZ;
    t.after(() => {
        if (originalTimezone === undefined) delete process.env.TZ;
        else process.env.TZ = originalTimezone;
    });
    process.env.TZ = 'Pacific/Apia';

    const date = new Date(2011, 11, 31);
    const calendar = getHistoryCalendar({
        today: new Date(2012, 0, 2),
        requestedMonth: new Date(2011, 11, 1),
        log: { [dayKey(date)]: { beans: [0] } },
        categories: [{ id: 'beans', servings: 1 }],
    });

    const december31Cells = calendar.days.filter(day => day.date.getDate() === 31);
    assert.deepEqual(december31Cells.map(day => day.percentage), [100]);
    assert.equal(december31Cells[0].blankBefore, 1);
    assert.equal(calendar.daysTracked, 1);
    assert.equal(calendar.completeDays, 1);
});

test('History counts the Streak across a skipped local date', () => {
    const moduleUrl = new URL('../js/history-calendar.js', import.meta.url).href;
    // A child process timeout catches a Streak that never advances past the skipped date.
    runInTimeZone('Pacific/Apia', `
        import { getHistoryCalendar } from ${JSON.stringify(moduleUrl)};

        const calendar = getHistoryCalendar({
            today: new Date(2012, 0, 1, 12),
            log: { 'Sat Dec 31 2011': { beans: [0] } },
            categories: [{ id: 'beans', servings: 1 }],
        });
        assert.equal(calendar.streak, 1);
    `);
});

test('History renders an empty cell for a skipped last day of the month', () => {
    const moduleUrl = new URL('../js/history.js', import.meta.url).href;
    runInTimeZone('Pacific/Kiritimati', `
        import { HistoryView } from ${JSON.stringify(moduleUrl)};

        const modal = {
            addEventListener() {},
            setAttribute() {},
            querySelector: () => ({ addEventListener() {} }),
            querySelectorAll: () => [],
        };
        globalThis.document = {
            addEventListener() {},
            createElement: () => modal,
            querySelector: () => null,
            body: { appendChild() {} },
        };
        Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null } });
        globalThis.requestAnimationFrame = () => {};
        new HistoryView({ currentProfile: 'user', categories: [] }).render(new Date(1994, 11, 1));
        assert.match(modal.innerHTML, /December 1994/);
        assert.equal([...modal.innerHTML.matchAll(/class="history-day /g)].length, 35);
        assert.equal([...modal.innerHTML.matchAll(/class="history-day empty"/g)].length, 5);
    `);
});

test('History uses the current Person’s Plan when paging', () => {
    const historyUrl = new URL('../js/history.js', import.meta.url).href;
    const planUrl = new URL('../js/plan.js', import.meta.url).href;
    const storageUrl = new URL('../js/storage.js', import.meta.url).href;
    const memoryStorageUrl = new URL('./helpers/memory-storage.mjs', import.meta.url).href;
    runInTimeZone('UTC', `
        import { HistoryView } from ${JSON.stringify(historyUrl)};
        import { resolve } from ${JSON.stringify(planUrl)};
        import * as storage from ${JSON.stringify(storageUrl)};
        import { createMemoryStorage } from ${JSON.stringify(memoryStorageUrl)};

        const RealDate = Date;
        globalThis.Date = class extends RealDate {
            constructor(...args) {
                super(...(args.length ? args : [2026, 10, 15, 12]));
            }
        };
        const clicks = new Map();
        const modal = {
            addEventListener() {},
            setAttribute() {},
            querySelector: selector => ({
                addEventListener: (event, listener) => clicks.set(selector, listener),
            }),
            querySelectorAll: () => [],
        };
        globalThis.document = {
            addEventListener() {},
            removeEventListener() {},
            createElement: () => modal,
            querySelector: () => null,
            body: { appendChild() {} },
        };
        Object.defineProperty(globalThis, 'localStorage', { value: createMemoryStorage() });
        globalThis.requestAnimationFrame = () => {};

        storage.saveCustomServings('ada', { beans: 9 });
        storage.saveCustomServings('bo', { beans: 2 });
        storage.saveData('bo', {
            'Sat Nov 14 2026': { beans: [0] },
            'Sat Oct 31 2026': { beans: [0] },
        });
        const history = new HistoryView({ currentProfile: 'bo' }, resolve);
        history.open();
        assert.match(modal.innerHTML, /50% complete/);

        storage.saveCustomServings('bo', { beans: 1 });
        clicks.get('.history-prev')();
        assert.match(modal.innerHTML, /October 2026/);
        assert.equal(modal.innerHTML.includes('100% complete'), true, 'History shows the saved Plan’s progress');
        assert.deepEqual([...modal.innerHTML.matchAll(/history-stat-value">([0-9]+)/g)].map(match => match[1]), ['1', '1', '1']);
    `);
});
