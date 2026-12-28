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

test('refreshed legacy modules still link with only the 2.1.6 cache', () => {
    const cachedPaths = new Set([
        'auth.js', 'categories.js', 'day-log.js', 'focus-trap.js', 'history-calendar.js',
        'history.js', 'household.js', 'local-day.js', 'pwa.js', 'storage.js',
    ]);
    for (const path of cachedPaths) {
        const source = readFileSync(new URL(`../js/${path}`, import.meta.url), 'utf8');
        for (const [, specifier] of source.matchAll(/\bfrom ['"]\.\/([^'"]+)['"]/g)) {
            assert.ok(cachedPaths.has(specifier), `${path} can load ${specifier} from the old cache`);
        }
    }
});

test('the service worker refreshes unversioned app code without bypassing the icon cache', async () => {
    const handlers = new Map();
    let precache;
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    const pwa = readFileSync(new URL('../js/pwa.js', import.meta.url), 'utf8');
    assert.ok(pwa.includes(`const APP_VERSION = 'v${version}'`));
    assert.notEqual(version, '2.1.8', 'the cached 2.1.8 Household lacks the people export');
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
    assert.equal(cacheMode(`/js/household.js?v=${version}`), 'reload');
    assert.equal(cacheMode('/js/household.js'), 'reload');
    assert.equal(cacheMode('/js/storage.js'), 'reload');
    assert.equal(cacheMode(`/js/auth.js?v=${version}`), 'reload');
    assert.equal(cacheMode('/js/history-calendar.js'), 'reload');
    assert.equal(cacheMode('/js/local-day.js'), 'reload');
    assert.equal(cacheMode('/js/plan.js'), 'reload');
    assert.equal(cacheMode('/js/tracker-day.js?v=' + version), 'reload');

    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const [, entry] = html.match(/<script type="module" src="([^"]+)"/);
    assert.equal(entry, 'app.js?v=' + version);
    const origin = 'https://example.test';
    const modules = new Set([new URL(entry, origin).href]);
    for (const url of modules) {
        const request = precache.find(entry => entry.url === url);
        assert.equal(request?.cache, 'reload', url + ' must be in the fresh precache');
        const { pathname } = new URL(url);
        const module = readFileSync(new URL('..' + pathname, import.meta.url), 'utf8');
        for (const [, specifier] of module.matchAll(/\bfrom ['"](\.[^'"]+)['"]/g)) {
            modules.add(new URL(specifier, url).href);
        }
    }
    assert.ok(modules.has(new URL('/js/tracker-day.js?v=' + version, origin).href));
});
