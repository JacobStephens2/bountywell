import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as cachedTrackerCategories from '../js/categories.js';

test('the Category URL still supports the cached 2.1.6 tracker imports', () => {
    const legacyImports = ['PRESETS', 'getActiveCategories', 'getAllCategories', 'getCategoriesForDietType', 'getCategoryNameHtml'];
    for (const name of legacyImports) {
        assert.ok(Object.hasOwn(cachedTrackerCategories, name), `cached tracker imports ${name}`);
    }
    const { PRESETS, getActiveCategories } = cachedTrackerCategories;
    const categories = getActiveCategories(PRESETS.modified.servings);
    assert.equal(PRESETS.modified.name, 'Modified');
    assert.equal(categories[0].id, 'protein');
    assert.equal(categories[0].servings, 2);
});

test('the service worker refreshes unversioned app code without bypassing the icon cache', async () => {
    const handlers = new Map();
    let precache;
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    const source = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
    runInNewContext(source, {
        self: {
            addEventListener: (type, handler) => handlers.set(type, handler),
            skipWaiting() {},
        },
        caches: { open: async () => ({ addAll: async requests => { precache = requests; } }) },
        Request: class {
            constructor(url, options) {
                return new Request(new URL(url, 'https://example.test'), options);
            }
        },
    });
    let installation;
    handlers.get('install')({ waitUntil(promise) { installation = promise; } });
    await installation;

    const cacheMode = path => {
        const request = precache.find(entry => (typeof entry === 'string' ? entry : entry.url).endsWith(path));
        assert.ok(request, `precache includes ${path}`);
        return typeof request === 'string' ? 'default' : request.cache;
    };
    assert.equal(cacheMode('/assets/icons/icon-512x512.png'), 'default');
    assert.equal(cacheMode(`/js/history.js?v=${version}`), 'reload');
    assert.equal(cacheMode('/js/history-calendar.js'), 'reload');
    assert.equal(cacheMode('/js/local-day.js'), 'reload');
    assert.equal(cacheMode('/js/plan.js'), 'reload');
    assert.equal(cacheMode('/js/category-catalog.js'), 'reload');
});
