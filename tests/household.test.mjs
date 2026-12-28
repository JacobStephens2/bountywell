import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as storage from '../js/storage.js';
import { people, snapshot, apply as applyHousehold, commit } from '../js/household.js';
import { countsAreInRange } from '../js/plan.js';
import { createMemoryStorage } from './helpers/memory-storage.mjs';

const apply = record => applyHousehold(record, countsAreInRange);

const DAY = 'Sun Oct 04 2026';
const ADA_LOG = { [DAY]: { beans: [0] } };
const ADA_PLAN = { beans: 2 };

function installStorage() {
    globalThis.localStorage = createMemoryStorage();
}

function dumpStorage() {
    const dump = {};
    for (const key of Object.keys(localStorage).sort()) {
        dump[key] = localStorage.getItem(key);
    }
    return dump;
}

function seedHousehold() {
    storage.saveProfiles({
        ada: { name: 'Ada', color: '#38672a', emoji: '🫘' },
        bo: { name: 'Bo', color: '#7c5724' },
    });
    storage.saveDietType('ada', 'vegan');
    storage.saveCustomServings('ada', ADA_PLAN);
    storage.saveData('ada', ADA_LOG);
    storage.saveCurrentProfile('ada');
}

function adaAndBo() {
    return {
        ada: {
            name: 'Ada',
            color: '#38672a',
            emoji: '🫘',
            dietType: 'vegan',
            customServings: { beans: 2 },
            data: { [DAY]: { beans: [0] } },
        },
        bo: {
            name: 'Bo',
            color: '#7c5724',
            emoji: '👤',
            dietType: 'standard',
            customServings: null,
            data: {},
        },
    };
}

beforeEach(() => {
    installStorage();
});

test('Person reads repair obsolete selection and round-trip an empty id through Household replacement', () => {
    assert.equal(people.read().selectedId, 'user');
    localStorage.removeItem(storage.STORAGE_KEYS.CURRENT_PROFILE);
    storage.saveProfiles({ first: { name: 'First' }, user: { name: 'Second' } });
    assert.equal(people.read().selectedId, 'first');
    assert.equal(storage.loadCurrentProfile(), 'first');
    seedHousehold();
    storage.saveCurrentProfile('constructor');
    const view = people.read();
    assert.equal(view.selectedId, 'ada');
    assert.equal(storage.loadCurrentProfile(), 'ada');
    view.profiles.ada.name = 'Detached';
    assert.equal(people.read().profiles.ada.name, 'Ada');

    const { ada, bo } = adaAndBo();
    commit(apply({ profiles: { ada, '': bo } }));
    const before = dumpStorage();
    assert.equal(people.select('').changed, false);
    assert.deepEqual(dumpStorage(), { ...before, [storage.STORAGE_KEYS.CURRENT_PROFILE]: '' });
    commit(apply({ profiles: { ada, '': bo } }));
    assert.equal(people.read().selectedId, '');
    assert.equal(storage.loadCurrentProfile(), '');
});

test('adding selects the new Person using the first available color and the current membership', () => {
    seedHousehold();
    const added = people.add({ name: '', emoji: '🐱' });
    assert.equal(added.changed, true);
    assert.equal(storage.loadCurrentProfile(), added.selectedId);
    assert.deepEqual(added.profiles[added.selectedId], { name: 'New person', emoji: '🐱', color: '#3a5f7d' });
    assert.deepEqual(storage.loadProfiles(), added.profiles);
    assert.deepEqual(snapshot().profiles.ada, adaAndBo().ada);

    storage.saveProfiles(Object.fromEntries(storage.PROFILE_COLORS.map((color, i) => [i, { name: 'Bo', color }])));
    const full = people.add({ name: 'Cy', emoji: '👤' });
    assert.equal(full.profiles[full.selectedId].color, '#38672a');
    assert.equal(Object.keys(full.profiles).length, storage.PROFILE_COLORS.length + 1);
});

test('edit checks the displayed details and only writes a real profile change', t => {
    seedHousehold();
    const bo = { id: 'bo', name: 'Bo', emoji: '👤' };
    const writes = t.mock.method(localStorage, 'setItem');
    for (const id of ['ada', 'constructor', 'missing']) assert.equal(people.select(id).selectedId, 'ada');
    assert.equal(people.edit(bo, { name: '', emoji: '👤' }).changed, false);
    assert.equal(writes.mock.callCount(), 0);
    writes.mock.restore();

    const edited = people.edit(bo, { name: '', emoji: '🐱' });
    assert.equal(edited.changed, true);
    assert.equal(edited.selectedId, 'ada');
    assert.deepEqual(edited.profiles.bo, { name: 'Bo', color: '#7c5724', emoji: '🐱' });
    assert.equal(people.edit(bo, { name: 'Late', emoji: '👤' }).changed, false);
    const ada = { id: 'ada', name: 'Ada', emoji: '🫘' };
    assert.equal(people.edit(ada, { name: 'Ada Lee', emoji: '🫘' }).changed, true);
    const expected = adaAndBo();
    expected.ada.name = 'Ada Lee';
    expected.bo.emoji = '🐱';
    assert.deepEqual(snapshot().profiles, expected);
    assert.equal(people.edit(ada, { name: 'Late', emoji: '👤' }).profiles.ada.name, 'Ada Lee');
});

for (const selected of ['ada', 'ada_jr']) {
    test(`removal with ${selected} selected cleans only the removed Person and protects the survivor`, () => {
        const { ada, bo } = adaAndBo();
        commit(apply({ profiles: { ada, ada_jr: bo } }));
        storage.saveCurrentProfile(selected);
        const removedFlag = storage.getCelebrationKey('ada', DAY);
        const keptFlag = storage.getCelebrationKey('ada_jr', DAY);
        localStorage.setItem(removedFlag, '1');
        localStorage.setItem(keptFlag, '1');
        const target = { id: 'ada', name: 'Ada', emoji: '🫘' };
        const before = dumpStorage();
        assert.equal(people.remove({ ...target, emoji: '🐱' }).changed, false);
        assert.equal(people.remove({ ...target, name: 'Older' }).changed, false);
        assert.deepEqual(dumpStorage(), before);

        const result = people.remove(target);
        assert.equal(result.changed, true);
        assert.equal(result.selectedId, 'ada_jr');
        assert.equal(storage.loadCurrentProfile(), 'ada_jr');
        assert.deepEqual(snapshot(), { profiles: { ada_jr: bo } });
        assert.equal(localStorage.getItem(storage.getProfileStorageKey('ada')), null);
        assert.equal(localStorage.getItem(storage.getDietTypeStorageKey('ada')), null);
        assert.equal(localStorage.getItem('dailyDozenCustomServings_ada'), null);
        assert.equal(localStorage.getItem(removedFlag), null);
        assert.equal(localStorage.getItem(keptFlag), '1');

        const after = dumpStorage();
        assert.equal(people.remove(target).changed, false);
        assert.equal(people.remove({ id: 'ada_jr', name: 'Bo', emoji: '👤' }).changed, false);
        assert.deepEqual(dumpStorage(), after);
    });
}

test('snapshot emits a Plan, a null Plan, and an emoji', () => {
    seedHousehold();

    assert.deepEqual(snapshot(), { profiles: adaAndBo() });
});

test('snapshot fills a missing name and color with the default person', () => {
    storage.saveProfiles({ ada: { emoji: '🫘' } });

    const person = snapshot().profiles.ada;
    assert.equal(person.name, 'You');
    assert.equal(person.color, '#38672a');
    assert.equal(person.emoji, '🫘');
    assert.equal(person.customServings, null);
    assert.deepEqual(person.data, {});
});

test('a round trip through apply and commit keeps the Plan and emoji', () => {
    seedHousehold();
    const before = snapshot();
    const stored = dumpStorage();

    const result = apply(before);
    assert.equal(result.applied, true);
    assert.deepEqual(dumpStorage(), stored);

    commit(result);
    assert.deepEqual(snapshot(), before);
    assert.equal(storage.loadCurrentProfile(), 'ada');
});

test('an old record with no emoji or Plan keeps the emoji and a stored legacy count', () => {
    seedHousehold();
    storage.saveCustomServings('ada', { beans: 12 });
    const stored = dumpStorage();

    const result = apply({
        profiles: {
            ada: {
                name: 'Ada',
                color: '#38672a',
                dietType: 'vegan',
                data: { [DAY]: { beans: [0] } },
            },
            bo: {
                name: 'Bo',
                color: '#7c5724',
                dietType: 'standard',
                data: {},
            },
        },
    });
    assert.equal(result.applied, true);
    assert.deepEqual(dumpStorage(), stored);

    commit(result);
    const profiles = snapshot().profiles;
    assert.equal(profiles.ada.emoji, '🫘');
    assert.deepEqual(profiles.ada.customServings, { beans: 12 });
    assert.equal(profiles.bo.emoji, '👤');
    assert.equal(profiles.bo.customServings, null);
});

test('null customServings clears the Plan and leaves the Day log', () => {
    seedHousehold();
    storage.saveCurrentProfile('ada');
    localStorage.setItem(storage.getCelebrationKey('ada', DAY), '1');

    const result = apply({
        profiles: {
            ada: {
                name: 'Ada',
                color: '#38672a',
                emoji: '🫘',
                dietType: 'vegan',
                customServings: null,
                data: { [DAY]: { beans: [0] } },
            },
            bo: {
                name: 'Bo',
                color: '#7c5724',
                emoji: '👤',
                dietType: 'standard',
                customServings: null,
                data: {},
            },
        },
    });
    assert.equal(result.applied, true);
    commit(result);

    const ada = snapshot().profiles.ada;
    assert.equal(ada.customServings, null);
    assert.deepEqual(ada.data, { [DAY]: { beans: [0] } });
    assert.equal(ada.dietType, 'vegan');
    assert.equal(localStorage.getItem(storage.getCelebrationKey('ada', DAY)), '1');
});

test('a present Plan may ask for 0 or 9 Servings and retain an unknown Category', () => {
    seedHousehold();

    const plan = { beans: 0, beverages: 9, 'extra-category': 7 };
    const result = apply({
        profiles: {
            ada: {
                name: 'Ada',
                color: '#38672a',
                emoji: '🫘',
                dietType: 'vegan',
                customServings: plan,
                data: { [DAY]: { beans: [0] } },
            },
            bo: adaAndBo().bo,
        },
    });
    assert.equal(result.applied, true);
    commit(result);

    assert.deepEqual(snapshot().profiles.ada.customServings, { beans: 0, beverages: 9, 'extra-category': 7 });
});

test('a present Plan and emoji replace what was stored', () => {
    seedHousehold();

    const result = apply({
        profiles: {
            ada: {
                name: 'Ada',
                color: '#38672a',
                emoji: '🦊',
                dietType: 'modified',
                customServings: { beans: 9 },
                data: { [DAY]: { beans: [0] } },
            },
            bo: adaAndBo().bo,
        },
    });
    assert.equal(result.applied, true);
    commit(result);

    const ada = snapshot().profiles.ada;
    assert.equal(ada.emoji, '🦊');
    assert.equal(ada.dietType, 'modified');
    assert.deepEqual(ada.customServings, { beans: 9 });
    assert.deepEqual(ada.data, { [DAY]: { beans: [0] } });
});

test('an absent diet type keeps the stored seed and does not become a Plan', () => {
    seedHousehold();
    const record = structuredClone(snapshot());
    delete record.profiles.ada.dietType;
    delete record.profiles.ada.customServings;

    commit(apply(record));

    const ada = snapshot().profiles.ada;
    assert.equal(ada.dietType, 'vegan');
    assert.deepEqual(ada.customServings, { beans: 2 });
});

test('a new person with no emoji, Plan, or diet type gets the defaults', () => {
    seedHousehold();
    const record = structuredClone(snapshot());
    record.profiles.cy = { name: 'Cy', color: '#3a5f7d' };

    commit(apply(record));

    assert.deepEqual(snapshot().profiles.cy, {
        name: 'Cy',
        color: '#3a5f7d',
        emoji: '👤',
        dietType: 'standard',
        customServings: null,
        data: {},
    });
    assert.deepEqual(snapshot().profiles.ada.customServings, { beans: 2 });
    assert.equal(snapshot().profiles.ada.emoji, '🫘');
});

test('an absent Day log becomes empty', () => {
    seedHousehold();
    const record = structuredClone(snapshot());
    delete record.profiles.ada.data;

    commit(apply(record));

    const ada = snapshot().profiles.ada;
    assert.deepEqual(ada.data, {});
    assert.deepEqual(ada.customServings, { beans: 2 });
});

test('a present Day log is stored as given', () => {
    seedHousehold();
    const given = { 'Not A Day': { beans: [9, 9, 9] }, leftover: true };
    const record = structuredClone(snapshot());
    record.profiles.ada.data = given;

    commit(apply(record));

    assert.deepEqual(snapshot().profiles.ada.data, given);
});

test('a record that drops a person removes that person and a celebration flag', () => {
    seedHousehold();
    storage.saveCustomServings('bo', { greens: 4 });
    storage.saveProfiles({
        ada: { name: 'Ada', color: '#38672a', emoji: '🫘' },
        bo: { name: 'Bo', color: '#7c5724', emoji: '🦊' },
    });
    localStorage.setItem(storage.getCelebrationKey('ada', DAY), '1');
    localStorage.setItem(storage.getCelebrationKey('bo', DAY), '1');

    const result = apply({
        profiles: {
            bo: {
                name: 'Bo',
                color: '#7c5724',
                emoji: '🦊',
                dietType: 'standard',
                customServings: { greens: 4 },
                data: {},
            },
        },
    });
    assert.equal(result.applied, true);
    commit(result);

    assert.equal(snapshot().profiles.ada, undefined);
    assert.equal(storage.loadDietType('ada'), 'standard');
    assert.equal(storage.loadCustomServings('ada'), null);
    assert.deepEqual(storage.loadData('ada'), {});
    assert.equal(localStorage.getItem(storage.getCelebrationKey('ada', DAY)), null);
    assert.equal(localStorage.getItem(storage.getCelebrationKey('bo', DAY)), '1');
    assert.deepEqual(snapshot().profiles.bo.customServings, { greens: 4 });
});

test('a removed selected person becomes the first remaining id', () => {
    seedHousehold();
    storage.saveCurrentProfile('ada');

    commit(apply({
        profiles: {
            bo: {
                name: 'Bo',
                color: '#7c5724',
                emoji: '🦊',
                dietType: 'standard',
                customServings: null,
                data: {},
            },
            cy: {
                name: 'Cy',
                color: '#3a5f7d',
                emoji: '🌿',
                dietType: 'standard',
                customServings: null,
                data: {},
            },
        },
    }));

    assert.equal(storage.loadCurrentProfile(), 'bo');
    assert.equal(snapshot().profiles.user, undefined);
});

test('a selected person who remains stays selected', () => {
    seedHousehold();
    storage.saveCurrentProfile('ada');
    const record = structuredClone(snapshot());
    const profiles = {
        bo: record.profiles.bo,
        ada: record.profiles.ada,
    };

    commit(apply({ profiles }));

    assert.equal(storage.loadCurrentProfile(), 'ada');
});

test('exportDate does not change anyone', () => {
    seedHousehold();
    const before = snapshot();
    const record = structuredClone(before);
    record.exportDate = '2019-05-05T00:00:00.000Z';
    record.extra = true;
    record.profiles.ada.futureField = 'nope';

    const result = apply(record);
    assert.equal(result.applied, true);
    assert.deepEqual(record.profiles.ada.futureField, 'nope');
    commit(result);

    assert.deepEqual(snapshot(), before);
    assert.equal(storage.loadProfiles().ada.futureField, undefined);
    assert.equal(storage.loadCurrentProfile(), 'ada');
});

test('empty, missing, and invalid records are refused and leave storage unchanged', () => {
    seedHousehold();
    localStorage.setItem(storage.getCelebrationKey('ada', DAY), '1');
    const stored = dumpStorage();

    const person = { name: 'Ada', color: '#38672a' };
    const cases = [
        ['missing record', undefined],
        ['null record', null],
        ['array record', []],
        ['string record', 'profiles'],
        ['missing profiles', {}],
        ['null profiles', { profiles: null }],
        ['array profiles', { profiles: [] }],
        ['string profiles', { profiles: 'ada' }],
        ['empty profiles', { profiles: {} }],
        ['person is null', { profiles: { ada: null } }],
        ['person is an array', { profiles: { ada: [] } }],
        ['missing name', { profiles: { ada: { color: '#38672a' } } }],
        ['empty name', { profiles: { ada: { name: '', color: '#38672a' } } }],
        ['numeric name', { profiles: { ada: { name: 1, color: '#38672a' } } }],
        ['missing color', { profiles: { ada: { name: 'Ada' } } }],
        ['empty color', { profiles: { ada: { name: 'Ada', color: '' } } }],
        ['empty emoji', { profiles: { ada: { ...person, emoji: '' } } }],
        ['numeric emoji', { profiles: { ada: { ...person, emoji: 3 } } }],
        ['empty dietType', { profiles: { ada: { ...person, dietType: '' } } }],
        ['numeric dietType', { profiles: { ada: { ...person, dietType: 1 } } }],
        ['array plan', { profiles: { ada: { ...person, customServings: [] } } }],
        ['string plan', { profiles: { ada: { ...person, customServings: 'beans' } } }],
        ['count above 9', { profiles: { ada: { ...person, customServings: { beans: 10 } } } }],
        ['count below 0', { profiles: { ada: { ...person, customServings: { beans: -1 } } } }],
        ['fractional count', { profiles: { ada: { ...person, customServings: { beans: 1.5 } } } }],
        ['string count', { profiles: { ada: { ...person, customServings: { beans: '2' } } } }],
        ['boolean count', { profiles: { ada: { ...person, customServings: { beans: true } } } }],
        ['null count', { profiles: { ada: { ...person, customServings: { beans: null } } } }],
        ['one bad count in a Plan', { profiles: { ada: { ...person, customServings: { beans: 2, greens: 10 } } } }],
        ['one person asks for 10 Servings in an unknown Category', {
            profiles: {
                ada: {
                    name: 'Ada',
                    color: '#38672a',
                    emoji: '🫘',
                    dietType: 'vegan',
                    customServings: { beans: 2 },
                    data: { [DAY]: { beans: [0] } },
                },
                bo: { name: 'Bo', color: '#7c5724', customServings: { 'extra-category': 10 } },
            },
        }],
        ['array day log', { profiles: { ada: { ...person, data: [] } } }],
        ['null day log', { profiles: { ada: { ...person, data: null } } }],
        ['proto profile id', JSON.parse('{"profiles":{"__proto__":{"name":"Neta","color":"#112233","emoji":"🙂","dietType":"standard","customServings":null,"data":{}}}}')],
        ['proto id beside a valid person', JSON.parse('{"profiles":{"ada":{"name":"Ada","color":"#38672a","emoji":"🫘","dietType":"vegan","customServings":{"beans":2},"data":{}},"__proto__":{"name":"Neta","color":"#112233","emoji":"🙂","dietType":"standard","customServings":null,"data":{}}}}')],
        ['one invalid person', {
            profiles: {
                ada: {
                    name: 'Ada',
                    color: '#38672a',
                    emoji: '🫘',
                    dietType: 'vegan',
                    customServings: { beans: 2 },
                    data: { [DAY]: { beans: [0] } },
                },
                bo: { name: 'Bo', color: '#7c5724', customServings: [] },
            },
        }],
    ];

    for (const [label, record] of cases) {
        const result = apply(record);
        assert.deepEqual(result, { applied: false }, label);
        commit(result);
        assert.deepEqual(dumpStorage(), stored, label);
    }
});
