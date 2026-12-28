import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayKey } from '../js/day-log.js';
import * as storage from '../js/storage.js';
import { createMemoryStorage } from './helpers/memory-storage.mjs';

class Element extends EventTarget {
    children = [];
    dataset = {};
    style = { setProperty() {} };
    classList = { add() {}, toggle() {}, contains: name => this.className?.split(' ').includes(name) };
    fields = new Map();
    markup = '';

    get innerHTML() { return this.markup; }
    set innerHTML(markup) {
        this.markup = markup;
        this.children = [];
    }

    append(...children) {
        for (const child of children) {
            this.children.push(child);
            child.parentNode = this;
        }
    }

    appendChild(child) { this.append(child); }
    removeChild(child) { child.remove(); }
    remove() {
        this.parentNode.children = this.parentNode.children.filter(child => child !== this);
    }

    click() { this.dispatchEvent(new Event('click')); }
    setAttribute() {}
    focus() {}
    select() {}
    querySelectorAll() { return []; }

    // Stand in for the fields the app writes into a modal's HTML.
    querySelector(selector) {
        if (!this.markup.includes(selector.slice(1))) return null;
        if (!this.fields.has(selector)) this.fields.set(selector, new Element());
        return this.fields.get(selector);
    }
}

function startTracker(t) {
    const controls = new Map([
        'current-date', 'categories-container', 'profile-selector', 'progress-fill',
        'progress-count', 'total-servings', 'customize-btn', 'date-pill', 'date-picker',
        'date-prev-btn', 'date-next-btn', 'import-btn',
    ].map(id => [id, new Element()]));
    const body = new Element();
    globalThis.document = Object.assign(new EventTarget(), {
        body,
        createElement: () => new Element(),
        getElementById: id => controls.get(id) ?? null,
        querySelector: selector => body.children.find(element => element.classList.contains(selector.slice(1))) ?? null,
    });
    globalThis.window = Object.assign(new EventTarget(), { location: { search: '' }, navigator });
    globalThis.localStorage = createMemoryStorage();
    globalThis.requestAnimationFrame = callback => callback();
    globalThis.confirm = () => true;

    storage.saveProfiles({
        ada: { name: 'Ada', color: '#38672a' },
        bo: { name: 'Bo', color: '#7c5724' },
    });
    storage.saveCurrentProfile('ada');
    storage.saveCustomServings('ada', { beans: 3 });
    storage.saveCustomServings('bo', { greens: 2 });

    return {
        async load() {
            const entry = new URL('../app.js', import.meta.url);
            entry.searchParams.set('test', t.name);
            await import(entry.href);
            document.dispatchEvent(new Event('DOMContentLoaded'));
        },
        control: id => controls.get(id),
    };
}

async function pendingPull(t) {
    const tracker = startTracker(t);
    localStorage.setItem('dailyDozenAuthToken', 'faux-token');
    const { promise: response, resolve: finishPull } = Promise.withResolvers();
    const { promise: requested, resolve: markRequested } = Promise.withResolvers();
    t.mock.method(globalThis, 'fetch', (url, options) => {
        assert.equal(url, '/api/data');
        assert.equal(options.method, undefined);
        markRequested();
        return response;
    });
    await tracker.load();
    await requested;
    return {
        ...tracker,
        pushes: t.mock.method(window.bountywellTracker.auth, 'schedulePush', () => {}).mock,
        async accept(profiles) {
            finishPull({
                ok: true,
                json: async () => ({ data: { profiles }, updatedAt: '2026-12-14T12:00:00' }),
            });
            await new Promise(setImmediate);
        },
    };
}

function editProfile(control, id) {
    const button = control('profile-selector').children.find(button => button.dataset.profileId === id);
    button.children.find(child => child.className === 'edit-profile-btn').click();
    return document.querySelector('.profile-edit-modal');
}

test('a delayed pull removes Ada, closes her editor and opens Bo on the displayed day', async t => {
    const { control, accept, pushes } = await pendingPull(t);
    const picker = control('date-picker');
    picker.value = '2000-11-14';
    picker.dispatchEvent(new Event('change'));
    const editor = editProfile(control, 'ada');
    editor.querySelector('#profile-edit-input').value = 'Ada Marie';
    const save = editor.querySelector('#profile-edit-save');
    const remove = editor.querySelector('#profile-delete');

    await accept({ bo: {
        name: 'Bo', color: '#7c5724', customServings: { greens: 4 },
        data: { 'Tue Nov 14 2000': { greens: [0, 1] } },
    } });

    assert.equal(document.querySelector('.profile-edit-modal'), null);
    save.click();
    remove.click();
    assert.equal(storage.loadCurrentProfile(), 'bo');
    assert.deepEqual(Object.keys(storage.loadProfiles()), ['bo']);
    assert.equal(control('profile-selector').children[0].dataset.profileId, 'bo');
    assert.equal(picker.value, '2000-11-14');
    assert.equal(control('progress-count').textContent, 2);
    assert.equal(control('total-servings').textContent, 4);
    assert.equal(pushes.callCount(), 0);
});

for (const change of [{ name: 'Bobby' }, { emoji: '🐱' }]) {
    test(`a pull changing the edited Person's ${Object.keys(change)[0]} invalidates Save and Remove`, async t => {
        const { control, accept, pushes } = await pendingPull(t);
        const editor = editProfile(control, 'bo');
        editor.querySelector('#profile-edit-input').value = 'Older draft';
        const profiles = storage.loadProfiles();
        Object.assign(profiles.bo, change);
        await accept(profiles);

        assert.equal(document.querySelector('.profile-edit-modal'), null);
        editor.querySelector('#profile-edit-save').click();
        editor.querySelector('#profile-delete').click();
        assert.deepEqual(storage.loadProfiles().bo, { ...profiles.bo, emoji: profiles.bo.emoji || '👤' });
        assert.equal(storage.loadCurrentProfile(), 'ada');
        assert.equal(pushes.callCount(), 0);
    });
}

test('saving an untouched imported name', async t => {
    const { control, accept, pushes } = await pendingPull(t);
    await accept({ ada: { name: ' Ada ', color: '#38672a' } });
    editProfile(control, 'ada').querySelector('#profile-edit-save').click();
    assert.equal(pushes.callCount(), 0);
    assert.equal(storage.loadProfiles().ada.name, ' Ada ');
    assert.equal(document.querySelector('.profile-update-confirmation'), null);
});

test('an unchanged editor saves against the latest Household after a pull', async t => {
    const { control, accept, pushes } = await pendingPull(t);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const editor = editProfile(control, 'ada');
    editor.querySelector('#profile-edit-input').value = 'Ada Marie';
    await accept({
        bo: { name: 'Robert', color: '#7c5724' },
        ada: { name: 'Ada', color: '#3a5f7d', customServings: { greens: 5 } },
    });
    assert.equal(document.querySelector('.profile-edit-modal'), editor);
    assert.equal(control('total-servings').textContent, 5);
    assert.equal(pushes.callCount(), 0);
    editor.querySelector('#profile-edit-save').click();
    assert.deepEqual(storage.loadProfiles().ada, { name: 'Ada Marie', color: '#3a5f7d', emoji: '👤' });
    assert.equal(storage.loadProfiles().bo.name, 'Robert');
    assert.equal(storage.loadCurrentProfile(), 'ada');
    assert.equal(pushes.callCount(), 1);
    assert.ok(document.querySelector('.profile-update-confirmation'));
    t.mock.timers.runAll();
    assert.equal(document.querySelector('.profile-update-confirmation'), null);
});

test('tracker repairs startup, keeps switches local and queues one push per confirmed change', async t => {
    const { load, control } = startTracker(t);
    storage.saveCurrentProfile('obsolete');
    await load();
    assert.equal(storage.loadCurrentProfile(), 'ada');
    assert.equal(control('total-servings').textContent, 3);
    const pushes = t.mock.method(window.bountywellTracker.auth, 'schedulePush', () => {}).mock;
    const selector = control('profile-selector');
    control('customize-btn').click();
    selector.children[1].click();
    assert.equal(document.querySelector('.customize-modal'), null);
    assert.equal(storage.loadCurrentProfile(), 'bo');
    assert.equal(control('total-servings').textContent, 2);
    editProfile(control, 'bo').querySelector('#profile-edit-save').click();
    assert.equal(document.querySelector('.profile-update-confirmation'), null);
    globalThis.confirm = () => false;
    editProfile(control, 'ada').querySelector('#profile-delete').click();
    assert.equal(pushes.callCount(), 0);

    selector.children.at(-1).click();
    const dialog = document.querySelector('.profile-edit-modal');
    dialog.querySelector('#profile-edit-input').value = 'Cy';
    dialog.querySelector('#profile-edit-save').click();
    const added = storage.loadCurrentProfile();
    assert.equal(storage.loadProfiles()[added].name, 'Cy');
    assert.equal(pushes.callCount(), 1);
    storage.saveCustomServings('ada', { beans: 6 });
    globalThis.confirm = () => true;
    editProfile(control, added).querySelector('#profile-delete').click();
    assert.equal(storage.loadCurrentProfile(), 'ada');
    assert.equal(control('total-servings').textContent, 6);
    assert.equal(pushes.callCount(), 2);
});

test('only a confirmed import replaces People, refreshes the day and schedules a push', async t => {
    const { load, control } = startTracker(t);
    await load();
    const pushes = t.mock.method(window.bountywellTracker.auth, 'schedulePush', () => {}).mock;
    globalThis.alert = () => {};
    globalThis.FileReader = class {
        readAsText(file) { this.onload({ target: { result: JSON.stringify(file) } }); }
    };
    const importFile = profiles => {
        const input = new Element();
        const create = t.mock.method(document, 'createElement', () => input);
        control('import-btn').click();
        create.mock.restore();
        input.files = [{ profiles }];
        input.dispatchEvent(new Event('change'));
    };
    const replacement = { bo: { name: 'Bo', color: '#7c5724', customServings: { greens: 7 } } };
    importFile({});
    globalThis.confirm = () => false;
    importFile(replacement);
    assert.equal(pushes.callCount(), 0);
    assert.equal(storage.loadCurrentProfile(), 'ada');
    globalThis.confirm = () => true;
    importFile(replacement);
    assert.equal(storage.loadCurrentProfile(), 'bo');
    assert.equal(control('total-servings').textContent, 7);
    assert.equal(pushes.callCount(), 1);
});

test('an accepted sync that changes the selected Person dismisses their stale Customize draft', async t => {
    const { control, accept } = await pendingPull(t);
    control('customize-btn').click();
    assert.ok(document.querySelector('.customize-modal'));

    await accept({ bo: { name: 'Bo', color: '#7c5724', customServings: { greens: 2 } } });

    assert.equal(document.querySelector('.customize-modal'), null);
    assert.equal(storage.loadCurrentProfile(), 'bo');
    assert.deepEqual(storage.loadCustomServings('bo'), { greens: 2 });
    assert.equal(control('total-servings').textContent, 2);
    assert.match(control('categories-container').children[0].innerHTML, /Greens serving 2 of 2/);
});

test('removing another Person refreshes the selected Person’s Plan', async t => {
    const { load, control } = startTracker(t);
    await load();
    storage.saveCustomServings('ada', { beans: 8 });

    editProfile(control, 'bo').querySelector('#profile-delete').click();

    assert.equal(storage.loadCurrentProfile(), 'ada');
    assert.deepEqual(Object.keys(storage.loadProfiles()), ['ada']);
    assert.equal(control('total-servings').textContent, 8);
    assert.match(control('categories-container').children[0].innerHTML, /Beans serving 8 of 8/);
});

test('opening a day refreshes the selected Person’s Plan and shows that day’s progress', async t => {
    const { load, control } = startTracker(t);
    await load();
    const past = new Date(2000, 10, 14);
    storage.saveCustomServings('ada', { beans: 8 });
    storage.saveData('ada', { [dayKey(past)]: { beans: [0, 1] } });

    const picker = control('date-picker');
    picker.value = '2000-11-14';
    picker.dispatchEvent(new Event('change'));

    assert.match(control('current-date').textContent, /November 14, 2000/);
    assert.equal(control('progress-count').textContent, 2);
    assert.equal(control('total-servings').textContent, 8);
    assert.match(control('categories-container').children[0].innerHTML, /Beans serving 8 of 8/);
});

test('datepicker recovery and arrows use the displayed Local day after a time-zone change', async t => {
    const originalZone = process.env.TZ;
    t.after(() => {
        if (originalZone === undefined) delete process.env.TZ;
        else process.env.TZ = originalZone;
    });
    process.env.TZ = 'America/New_York';
    const { load, control } = startTracker(t);
    storage.saveData('ada', { 'Tue Nov 14 2000': { beans: [0] } });
    await load();
    const picker = control('date-picker');
    picker.value = '2000-11-14';
    picker.dispatchEvent(new Event('change'));
    assert.equal(control('progress-count').textContent, 1);

    process.env.TZ = 'America/Chicago';
    document.dispatchEvent(new Event('visibilitychange'));
    for (const invalid of ['', '9999-11-14']) {
        picker.value = invalid;
        picker.dispatchEvent(new Event('change'));
        assert.equal(picker.value, '2000-11-14');
        assert.match(control('current-date').textContent, /November 14, 2000/);
        assert.equal(control('progress-count').textContent, 1);
    }

    control('date-prev-btn').click();
    assert.equal(picker.value, '2000-11-13');
    assert.equal(control('progress-count').textContent, 0);
    control('date-next-btn').click();
    assert.equal(picker.value, '2000-11-14');
    assert.equal(control('progress-count').textContent, 1);
});
