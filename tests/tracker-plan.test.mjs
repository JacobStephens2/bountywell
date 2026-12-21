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
        'date-prev-btn', 'date-next-btn',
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

test('an accepted sync that changes the selected Person dismisses their stale Customize draft', async t => {
    const { load, control } = startTracker(t);
    localStorage.setItem('dailyDozenAuthToken', 'faux-token');
    const { promise: response, resolve: finishPull } = Promise.withResolvers();
    const { promise: requested, resolve: markRequested } = Promise.withResolvers();
    t.mock.method(globalThis, 'fetch', (url, options) => {
        assert.equal(url, '/api/data');
        assert.equal(options.method, undefined);
        markRequested();
        return response;
    });
    await load();
    await requested;
    control('customize-btn').click();
    assert.ok(document.querySelector('.customize-modal'));

    finishPull({
        ok: true,
        json: async () => ({
            data: { profiles: { bo: { name: 'Bo', color: '#7c5724', customServings: { greens: 2 } } } },
            updatedAt: '2026-12-14T12:00:00',
        }),
    });
    await new Promise(setImmediate);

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

    const boButton = control('profile-selector').children.find(button => button.dataset.profileId === 'bo');
    boButton.children.find(child => child.className === 'edit-profile-btn').click();
    document.querySelector('.profile-edit-modal').querySelector('#profile-delete').click();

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
