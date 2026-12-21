import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTrackerDay } from '../js/tracker-day.js';
import * as storage from '../js/storage.js';
import { dayKey } from '../js/day-log.js';
import { createMemoryStorage } from './helpers/memory-storage.mjs';

test('opening a past Tracker day uses the current Plan and the saved Serving indices', () => {
    globalThis.localStorage = createMemoryStorage();
    const past = new Date(2026, 10, 14);
    const log = { [dayKey(past)]: { beans: [2, 2, 4, -1, '0'], greens: [0] } };
    storage.saveData('ada', log);
    storage.saveCustomServings('ada', { beans: 3 });

    const opened = openTrackerDay('ada', past);
    assert.deepEqual(
        opened.initialView.categories.map(({ id, servings, done }) => ({ id, servings, done })),
        [{ id: 'beans', servings: 3, done: 1 }],
    );
    assert.deepEqual(opened.initialView.progress, { done: 1, total: 3, complete: false });
    const draft = opened.copyServings();
    draft.beans = 10;
    assert.deepEqual(opened.copyServings(), { beans: 3 });

    storage.saveCustomServings('ada', { beans: 5, greens: 1 });
    const reopened = openTrackerDay('ada', past);
    assert.deepEqual(reopened.initialView.progress, { done: 3, total: 6, complete: false });
    assert.deepEqual(storage.loadData('ada'), log);
});

test('tapping uses the displayed boxes and the latest log for the bound Person and day', () => {
    globalThis.localStorage = createMemoryStorage();
    const past = new Date(2026, 10, 14);
    const other = dayKey(new Date(2026, 10, 15));
    const key = dayKey(past);
    storage.saveCustomServings('ada', { beans: 3, greens: 1 });
    storage.saveData('ada', { [key]: { beans: [0] } });
    const opened = openTrackerDay('ada', past);

    storage.saveCurrentProfile('bo');
    const boLog = { [key]: { greens: [0] } };
    storage.saveData('bo', boLog);
    storage.saveCustomServings('ada', { beans: 9 });
    const latest = { [key]: { beans: [0, 1], greens: [0] }, [other]: { beans: [0] } };
    storage.saveData('ada', latest);

    for (const [category, index] of [['beans', 3], ['berries', 0], ['beans', -1], ['beans', 1.5]]) {
        assert.equal(opened.tap(category, index), undefined);
    }
    assert.deepEqual(storage.loadData('ada'), latest);
    assert.deepEqual(opened.tap('beans', 1).progress, { done: 1, total: 4, complete: false });
    assert.deepEqual(storage.loadData('ada'), { [key]: { greens: [0] }, [other]: { beans: [0] } });
    assert.deepEqual(opened.tap('beans', 2).progress, { done: 4, total: 4, complete: true });
    assert.deepEqual(storage.loadData('bo'), boLog);
});

test('clearing an empty Plan removes only the bound day and celebration from the latest log', () => {
    globalThis.localStorage = createMemoryStorage();
    const date = new Date(2026, 10, 14);
    const key = dayKey(date);
    const other = dayKey(new Date(2026, 10, 15));
    storage.saveCustomServings('ada', {});
    storage.saveData('ada', { [key]: { beans: [0] } });
    const opened = openTrackerDay('ada', date);
    const empty = { categories: [], progress: { done: 0, total: 0, complete: false } };
    assert.deepEqual(opened.initialView, empty);

    const otherDay = { beans: [0, 1] };
    storage.saveData('ada', { [key]: { beans: [0] }, [other]: otherDay });
    storage.saveData('bo', { [key]: otherDay });
    const clearedMarker = storage.getCelebrationKey('ada', key);
    const markersToKeep = [storage.getCelebrationKey('ada', other), storage.getCelebrationKey('bo', key)];
    for (const marker of [clearedMarker, ...markersToKeep]) localStorage.setItem(marker, 'true');

    date.setDate(15);
    assert.deepEqual(opened.clear(), empty);
    assert.deepEqual(storage.loadData('ada'), { [other]: otherDay });
    assert.deepEqual(storage.loadData('bo'), { [key]: otherDay });
    assert.equal(localStorage.getItem(clearedMarker), null);
    for (const marker of markersToKeep) assert.equal(localStorage.getItem(marker), 'true');
});

test('opening a Person without a saved Plan uses their legacy seed', () => {
    globalThis.localStorage = createMemoryStorage();
    storage.saveDietType('bo', 'modified');

    const { initialView, copyServings } = openTrackerDay('bo', new Date(2026, 10, 14));
    assert.equal(copyServings().protein, 2);
    assert.equal(initialView.categories.some(category => category.id === 'beans'), false);
    assert.equal(initialView.progress.done, 0);
    assert.equal(storage.loadCustomServings('bo'), null);
});

for (const edit of ['tap', 'clear']) {
    test(`${edit} keeps the Local day opened before a time-zone change`, t => {
        const originalZone = process.env.TZ;
        t.after(() => {
            if (originalZone === undefined) delete process.env.TZ;
            else process.env.TZ = originalZone;
        });
        globalThis.localStorage = createMemoryStorage();
        process.env.TZ = 'America/New_York';
        const date = new Date(2026, 10, 14);
        const openedKey = dayKey(date);
        const neighborKey = dayKey(new Date(2026, 10, 13));
        const openedMarker = storage.getCelebrationKey('ada', openedKey);
        const neighborMarker = storage.getCelebrationKey('ada', neighborKey);
        const neighborLog = { greens: [0] };
        storage.saveCustomServings('ada', { beans: 2 });
        storage.saveData('ada', { [openedKey]: { beans: [0] }, [neighborKey]: neighborLog });
        localStorage.setItem(openedMarker, 'true');
        localStorage.setItem(neighborMarker, 'true');
        const opened = openTrackerDay('ada', date);
        assert.equal(opened.initialView.progress.done, 1);

        process.env.TZ = 'America/Chicago';
        if (edit === 'tap') {
            assert.equal(opened.tap('beans', 1).progress.done, 2);
            assert.deepEqual(storage.loadData('ada'), {
                [openedKey]: { beans: [0, 1] },
                [neighborKey]: neighborLog,
            });
        } else {
            assert.equal(opened.clear().progress.done, 0);
            assert.deepEqual(storage.loadData('ada'), { [neighborKey]: neighborLog });
            assert.equal(localStorage.getItem(openedMarker), null);
        }
        assert.equal(localStorage.getItem(neighborMarker), 'true');
    });
}
