import { getAllCategories } from './category-catalog.js';
import { loadCustomServings, loadDietType } from './storage.js';

const MIN_SERVINGS = 0;
const MAX_SERVINGS = 9;

const PRESETS = {
    standard: {
        name: 'Daily Dozen–inspired',
        servings: { beans: 3, protein: 0, berries: 1, 'other-fruits': 3, greens: 2, cruciferous: 1, 'other-vegetables': 2, flaxseed: 1, 'nuts-seeds': 1, 'herbs-spices': 1, 'whole-grains': 3, beverages: 5, exercise: 1 },
    },
    modified: {
        name: 'Modified',
        servings: { beans: 0, protein: 2, berries: 1, 'other-fruits': 3, greens: 2, cruciferous: 1, 'other-vegetables': 2, flaxseed: 0, 'nuts-seeds': 1, 'herbs-spices': 1, 'whole-grains': 3, beverages: 5, exercise: 1 },
    },
    'one-bean': {
        name: 'One Bean',
        servings: { beans: 1, protein: 1, berries: 1, 'other-fruits': 3, greens: 2, cruciferous: 1, 'other-vegetables': 2, flaxseed: 0, 'nuts-seeds': 1, 'herbs-spices': 1, 'whole-grains': 3, beverages: 5, exercise: 1 },
    },
    'one-bean-two-protein': {
        name: 'One Bean + Two Protein',
        servings: { beans: 1, protein: 2, berries: 1, 'other-fruits': 3, greens: 2, cruciferous: 1, 'other-vegetables': 2, flaxseed: 0, 'nuts-seeds': 1, 'herbs-spices': 1, 'whole-grains': 3, beverages: 5, exercise: 1 },
    },
    'one-bean-two-protein-one-flax': {
        name: 'One Bean + Two Protein + Flax',
        servings: { beans: 1, protein: 2, berries: 1, 'other-fruits': 3, greens: 2, cruciferous: 1, 'other-vegetables': 2, flaxseed: 1, 'nuts-seeds': 1, 'herbs-spices': 1, 'whole-grains': 3, beverages: 5, exercise: 1 },
    },
};

function presetServings(personId) {
    const dietType = loadDietType(personId);
    return Object.hasOwn(PRESETS, dietType) ? PRESETS[dietType].servings : PRESETS.standard.servings;
}

export function resolve(personId) {
    const servings = { ...(loadCustomServings(personId) ?? presetServings(personId)) };
    return { servings, categories: getActiveCategories(servings) };
}

// Also used by the categories.js bridge for a cached 2.1.6 tracker.
export function getActiveCategories(servings) {
    return getAllCategories()
        .filter(category => servings[category.id] > 0)
        .map(category => ({ ...category, servings: servings[category.id] }));
}

export function customize(servings, action) {
    const draft = { ...servings };
    if (action?.type === 'step') {
        const { categoryId, delta } = action;
        const count = (draft[categoryId] || 0) + delta;
        draft[categoryId] = Math.max(MIN_SERVINGS, Math.min(MAX_SERVINGS, count));
    } else if (action?.type === 'preset') {
        Object.assign(draft, PRESETS[action.presetId].servings);
    }

    const rows = getAllCategories().map(({ id, name, icon }) => ({ id, name, icon, count: draft[id] || 0 }));
    const presets = Object.entries(PRESETS).map(([id, { name }]) => ({ id, name }));
    const total = Object.values(draft).reduce((sum, count) => sum + count, 0);
    return { servings: draft, rows, presets, total };
}

export function countsAreInRange(servings) {
    return Object.values(servings).every(count =>
        Number.isInteger(count) && count >= MIN_SERVINGS && count <= MAX_SERVINGS
    );
}
