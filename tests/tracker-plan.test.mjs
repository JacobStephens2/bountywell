import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AuthManager } from '../js/auth.js';
import * as storage from '../js/storage.js';
import { createMemoryStorage } from './helpers/memory-storage.mjs';

globalThis.window = { location: { search: '' } };
globalThis.document = { addEventListener() {} };

// Load the browser entry point without adding a production export for the test.
const appUrl = new URL('../app.js', import.meta.url);
const appSource = readFileSync(appUrl, 'utf8').replace(
    /from '(\.\/[^']+)'/g,
    (_, path) => `from '${new URL(path, appUrl).href}'`,
);
const exposedAppSource = `${appSource}\nexport { BountywellTracker };`;
const { BountywellTracker } = await import(
    `data:text/javascript;base64,${Buffer.from(exposedAppSource).toString('base64')}`
);

function createTracker() {
    let modal;
    globalThis.localStorage = createMemoryStorage();
    globalThis.confirm = () => true;
    globalThis.requestAnimationFrame = () => {};
    globalThis.document = {
        addEventListener() {},
        removeEventListener() {},
        querySelector: () => modal,
        body: { appendChild(node) { modal = node; } },
        createElement() {
            const listeners = new Map();
            return {
                listeners,
                addEventListener() {},
                setAttribute() {},
                querySelectorAll: () => [],
                querySelector: selector => ({
                    addEventListener: (event, listener) => listeners.set(selector, listener),
                }),
                remove() { modal = undefined; },
            };
        },
    };

    const profiles = {
        ada: { name: 'Ada', color: '#38672a' },
        bo: { name: 'Bo', color: '#7c5724' },
    };
    storage.saveProfiles(profiles);
    storage.saveCurrentProfile('ada');
    storage.saveCustomServings('ada', { beans: 3 });
    storage.saveCustomServings('bo', { greens: 2 });

    const tracker = Object.assign(Object.create(BountywellTracker.prototype), {
        currentDate: new Date(),
        currentProfile: 'ada',
        profiles,
        renderCategories() {},
        renderDay() {},
        setProfileSelector() {},
        updateHeaderColor() {},
        updateDateDisplay() {},
    });
    tracker.auth = new AuthManager(tracker);
    tracker.renderSelectedPlan();
    return { tracker, saveCustomize: () => modal?.listeners.get('.customize-save-btn')?.() };
}

test('an old Customize draft cannot replace the next Person’s Plan', () => {
    const { tracker, saveCustomize } = createTracker();
    tracker.showCustomizeModal();
    const accepted = tracker.auth.commitAcceptedPull(
        { profiles: { bo: { name: 'Bo', color: '#7c5724', customServings: { greens: 2 } } } },
        '2026-12-14T12:00:00',
    );
    assert.equal(accepted, true);
    assert.equal(tracker.currentProfile, 'bo');

    saveCustomize();

    assert.deepEqual(storage.loadCustomServings('bo'), { greens: 2 });
});

test('removing another Person refreshes the selected Person’s Plan', () => {
    const { tracker } = createTracker();
    storage.saveCustomServings('ada', { beans: 8 });

    tracker.deleteProfile('bo');

    assert.equal(tracker.currentProfile, 'ada');
    assert.deepEqual(tracker.plan.servings, { beans: 8 });
    assert.equal(tracker.plan.categories[0].servings, 8);
});

test('opening a day refreshes the selected Person’s Plan', () => {
    const { tracker } = createTracker();
    storage.saveCustomServings('ada', { beans: 8 });

    tracker.navigateToDate(new Date(2026, 10, 14));

    assert.deepEqual(tracker.plan.servings, { beans: 8 });
    assert.equal(tracker.plan.categories[0].servings, 8);
});
