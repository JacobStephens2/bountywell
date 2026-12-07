import { test } from 'node:test';
import { runInTimeZone } from './helpers/time-zone.mjs';

const moduleUrl = new URL('../js/local-day.js', import.meta.url).href;

function inTimeZone(timeZone, check) {
    runInTimeZone(timeZone, `
        import * as localDay from ${JSON.stringify(moduleUrl)};
        (${check})(assert, localDay);
    `);
}

test('steps over the skipped Apia date in both directions and stops at today', () => {
    inTimeZone('Pacific/Apia', (assert, { stepLocalDay }) => {
        const today = new Date(2011, 11, 31, 19);
        const previous = stepLocalDay(today, -1);
        assert.deepEqual(previous, new Date(2011, 11, 29));
        assert.deepEqual(stepLocalDay(previous, 1, today), new Date(2011, 11, 31));
        assert.equal(stepLocalDay(previous, 1, new Date(2011, 11, 29, 23)), null);
        assert.equal(stepLocalDay(today, 1, today), null);
        assert.deepEqual(today, new Date(2011, 11, 31, 19));
    });
});

test('stepping stops at the Date range limits', () => {
    inTimeZone('UTC', (assert, { stepLocalDay }) => {
        assert.equal(stepLocalDay(new Date(-8.64e15), -1), null);
        assert.equal(stepLocalDay(new Date(8.64e15), 1), null);
    });
});

test('stepping can reach the first representable Local day in either offset direction', () => {
    for (const zone of ['America/New_York', 'Asia/Tokyo']) {
        inTimeZone(zone, (assert, { stepLocalDay }) => {
            const first = new Date(-8.64e15);
            const following = new Date(first.getTime() + 86_400_000);
            assert.deepEqual(stepLocalDay(following, -1), first);
            assert.equal(stepLocalDay(first, -1), null);
        });
    }
});

test('steps inward from the earliest local day in New York', () => {
    inTimeZone('America/New_York', (assert, { stepLocalDay }) => {
        const start = new Date(-8.64e15 + 3_600_000);
        assert.equal(start.getDate(), 19);
        assert.deepEqual(stepLocalDay(start, 1), new Date(-271821, 3, 20));
    });
});

test('picker resolves exact existing days through today in Apia', () => {
    inTimeZone('Pacific/Apia', (assert, { resolvePickerDay }) => {
        const today = new Date(2011, 11, 31, 19);
        assert.deepEqual(resolvePickerDay('2011-12-31', today), new Date(2011, 11, 31));
        assert.equal(resolvePickerDay('2011-12-30', today), null);
        assert.equal(resolvePickerDay('2012-01-01', today), null);
        assert.deepEqual(today, new Date(2011, 11, 31, 19));
    });
});

test('picker requires a positive year and exact calendar fields, including for low years', () => {
    inTimeZone('UTC', (assert, { resolvePickerDay }) => {
        const today = new Date(10000, 0, 1);
        const lowYear = resolvePickerDay('0099-03-01', today);
        assert.equal(lowYear.toISOString(), '0099-03-01T00:00:00.000Z');
        assert.deepEqual(resolvePickerDay('10000-01-01', today), today);
        for (const invalid of ['', '0000-01-01', '99-03-01', '0099-3-01', '0099-03-1',
            '0099-03-01\n', '0099-13-01', '0099-03-00', '0099-02-29', '2024-02-30']) {
            assert.equal(resolvePickerDay(invalid, today), null, JSON.stringify(invalid));
        }
        assert.equal(resolvePickerDay('2024-02-29', today).getDate(), 29);
    });
});

test('picker and traversal accept a day whose local midnight is skipped', () => {
    inTimeZone('America/Sao_Paulo', (assert, { stepLocalDay, resolvePickerDay }) => {
        const today = new Date(2018, 10, 4, 18);
        const firstLocalTime = new Date(2018, 10, 4, 1);
        assert.deepEqual(resolvePickerDay('2018-11-04', today), firstLocalTime);
        assert.deepEqual(stepLocalDay(new Date(2018, 10, 3, 23), 1, today), firstLocalTime);
        assert.deepEqual(stepLocalDay(today, -1), new Date(2018, 10, 3));
    });
});

test('month geometry leaves a civil slot for Apia’s skipped day', () => {
    inTimeZone('Pacific/Apia', (assert, { getLocalMonthPage }) => {
        const today = new Date(2011, 11, 29, 9);
        const futureRequest = new Date(2012, 0, 31, 18);
        const page = getLocalMonthPage({ today, requestedMonth: futureRequest });
        assert.deepEqual(page.month, new Date(2011, 11, 1));
        assert.deepEqual(page.previous, new Date(2011, 10, 1));
        assert.equal(page.next, null);
        assert.equal(page.leadingBlankCount, 4);
        assert.equal(page.slots.length, 31);
        assert.deepEqual(page.slots.slice(28), [
            { date: new Date(2011, 11, 29), isToday: true, canEdit: true },
            null,
            { date: new Date(2011, 11, 31), isToday: false, canEdit: false },
        ]);
        assert.deepEqual(today, new Date(2011, 11, 29, 9));
        assert.deepEqual(futureRequest, new Date(2012, 0, 31, 18));
    });
});

test('month geometry keeps a midnight-gap day editable through today', () => {
    inTimeZone('America/Sao_Paulo', (assert, { getLocalMonthPage }) => {
        const page = getLocalMonthPage({ today: new Date(2018, 10, 4, 18) });
        assert.deepEqual(page.slots[3], {
            date: new Date(2018, 10, 4, 1), isToday: true, canEdit: true,
        });
        assert.equal(page.slots[4].canEdit, false);
    });
});

test('month geometry preserves low years, December rollover, and leap and common February', () => {
    inTimeZone('UTC', (assert, { getLocalMonthPage }) => {
        const today = new Date('0097-02-28T23:30:00Z');
        const common = getLocalMonthPage({ today });
        assert.equal(common.month.toISOString(), '0097-02-01T00:00:00.000Z');
        assert.equal(common.slots.length, 28);
        assert.equal(common.slots[27].date.toISOString(), '0097-02-28T00:00:00.000Z');
        const january = getLocalMonthPage({ today, requestedMonth: common.previous });
        assert.equal(january.previous.toISOString(), '0096-12-01T00:00:00.000Z');
        assert.deepEqual(january.next, common.month);
        const leap = getLocalMonthPage({ today, requestedMonth: new Date('0096-02-29T12:00:00Z') });
        assert.equal(leap.slots.length, 29);
        assert.equal(leap.slots[28].date.toISOString(), '0096-02-29T00:00:00.000Z');
        assert.equal(leap.slots[28].canEdit, true);
    });
});

test('pages to the earliest representable UTC month with its full civil geometry', () => {
    inTimeZone('UTC', (assert, { getLocalMonthPage }) => {
        const first = new Date(-8.64e15);
        const page = getLocalMonthPage({ today: new Date(2026, 11, 7), requestedMonth: first });
        assert.deepEqual(page.month, first);
        assert.equal(page.previous, null);
        assert.equal(page.next.toISOString(), '-271821-05-01T00:00:00.000Z');
        assert.equal(page.slots.length, 30);
        assert.equal(page.slots[18], null);
        assert.deepEqual(page.slots[19].date, first);
    });
});

test('the last representable UTC month retains its remaining civil slots', () => {
    inTimeZone('UTC', (assert, { getLocalMonthPage }) => {
        const today = new Date(8.64e15);
        const page = getLocalMonthPage({ today });
        assert.equal(page.slots.length, 30);
        assert.deepEqual(page.slots[12], { date: today, isToday: true, canEdit: true });
        assert.equal(page.slots[13], null);
        assert.equal(page.next, null);
    });
});
