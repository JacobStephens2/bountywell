import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import * as storage from '../js/storage.js';
import { customize, resolve } from '../js/plan.js';
import { snapshot } from '../js/household.js';
import { createMemoryStorage } from './helpers/memory-storage.mjs';

beforeEach(() => {
    globalThis.localStorage = createMemoryStorage();
});

test('a seed supplies a missing Plan without saving it', () => {
    storage.saveProfiles({ ada: { name: 'Ada' } });
    storage.saveDietType('ada', 'modified');
    const before = Object.entries(localStorage);

    const { servings, categories } = resolve('ada');

    assert.equal(servings.beans, 0);
    assert.equal(servings.protein, 2);
    assert.deepEqual(categories.slice(0, 2).map(({ id }) => id), ['protein', 'berries']);
    assert.deepEqual(Object.entries(localStorage), before);
    assert.equal(snapshot().profiles.ada.customServings, null);
    assert.equal(snapshot().profiles.ada.dietType, 'modified');
});

test('a cleared Plan falls back to standard for an unknown seed', () => {
    for (const seed of ['retired-preset', 'constructor']) {
        storage.saveDietType('ada', seed);
        storage.saveCustomServings('ada', null);
        const before = Object.entries(localStorage);

        const { servings, categories } = resolve('ada');

        assert.equal(servings.beans, 3);
        assert.equal(servings.protein, 0);
        assert.equal(servings.beverages, 5);
        assert.equal(categories[0].id, 'beans');
        assert.deepEqual(Object.entries(localStorage), before);
    }
});

test('a saved empty or sparse Plan takes precedence over the seed', () => {
    storage.saveDietType('ada', 'modified');
    storage.saveCustomServings('ada', {});
    assert.deepEqual(resolve('ada'), { servings: {}, categories: [] });

    const saved = { beverages: 4, 'extra-category': 7, beans: 12, protein: 0 };
    storage.saveCustomServings('ada', saved);
    const { servings, categories } = resolve('ada');
    assert.deepEqual(servings, saved);
    assert.deepEqual(categories.map(({ id, servings }) => [id, servings]), [['beans', 12], ['beverages', 4]]);

    servings.beans = 1;
    categories[0].examples.push('Extra example');
    const fresh = resolve('ada');
    assert.equal(fresh.servings.beans, 12);
    assert.equal(fresh.categories[0].examples.includes('Extra example'), false);
});

test('Customize opens a detached draft with one row per Category and the five presets in order', () => {
    const servings = { beans: 12, 'extra-category': 2 };
    const draft = customize(servings);

    assert.deepEqual(draft.servings, servings);
    assert.deepEqual(draft.rows.map(({ id }) => id), [
        'beans', 'protein', 'berries', 'other-fruits', 'greens', 'cruciferous',
        'other-vegetables', 'flaxseed', 'nuts-seeds', 'herbs-spices', 'whole-grains', 'beverages', 'exercise',
    ]);
    assert.equal(draft.rows[0].count, 12);
    assert.equal(draft.rows[1].count, 0);
    assert.equal(draft.total, 14);
    assert.deepEqual(draft.presets.map(({ id, name }) => [id, name]), [
        ['standard', 'Daily Dozen–inspired'],
        ['modified', 'Modified'],
        ['one-bean', 'One Bean'],
        ['one-bean-two-protein', 'One Bean + Two Protein'],
        ['one-bean-two-protein-one-flax', 'One Bean + Two Protein + Flax'],
    ]);
    draft.servings.beans = 4;
    assert.equal(servings.beans, 12);
});

test('Customize steps one Category and clamps only the edited count', () => {
    const servings = { beans: 12, berries: 8, 'extra-category': 3 };
    const change = (categoryId, delta) => customize(servings, { type: 'step', categoryId, delta });

    assert.deepEqual(change('greens', -1).servings, { ...servings, greens: 0 });
    assert.deepEqual(change('greens', 1).servings, { ...servings, greens: 1 });
    assert.equal(change('berries', -1).servings.berries, 7);
    const upper = change('berries', 1);
    assert.deepEqual(upper.servings, { beans: 12, berries: 9, 'extra-category': 3 });
    assert.equal(customize(upper.servings, { type: 'step', categoryId: 'berries', delta: 1 }).servings.berries, 9);
    const legacy = change('beans', -1);
    assert.deepEqual(legacy.servings, { beans: 9, berries: 8, 'extra-category': 3 });
    assert.equal(legacy.total, 20);
    assert.deepEqual(servings, { beans: 12, berries: 8, 'extra-category': 3 });
});

test('a preset overlays known counts, preserves other keys and keeps its own counts detached', () => {
    const servings = { beans: 12, protein: 0, 'extra-category': 4 };
    const action = { type: 'preset', presetId: 'one-bean-two-protein-one-flax' };
    const draft = customize(servings, action);

    assert.equal(draft.servings.beans, 1);
    assert.equal(draft.servings.protein, 2);
    assert.equal(draft.servings.flaxseed, 1);
    assert.equal(draft.servings['extra-category'], 4);
    assert.equal(draft.total, 28);
    assert.deepEqual(servings, { beans: 12, protein: 0, 'extra-category': 4 });

    draft.servings.beans = 9;
    assert.equal(customize({}, action).servings.beans, 1);
    storage.saveDietType('ada', action.presetId);
    const seeded = resolve('ada');
    seeded.servings.beans = 7;
    assert.equal(resolve('ada').servings.beans, 1);
});
