// The cached 2.1.6 tracker still imports these names at this URL.
export { getAllCategories, getCategoryNameHtml } from './category-catalog.js';
export { getActiveCategories } from './plan.js';
import { customize } from './plan.js';

// The 2.1.6 tracker imports this name without calling it.
export const getCategoriesForDietType = undefined;

export const PRESETS = Object.fromEntries(customize({}).presets.map(({ id, name }) => [
    id,
    { name, servings: customize({}, { type: 'preset', presetId: id }).servings },
]));
