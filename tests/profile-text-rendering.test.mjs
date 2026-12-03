import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Regression for GHSA-7fqf-v7vc-pf4v (issue #20): profile fields and the
// account email are attacker-influenceable (a synced or imported Household
// can carry markup in a Person's name, emoji or id), so the profile UI must
// render them as text, never interpolated into innerHTML. app.js loads
// against window/document and exports nothing, js/auth.js rendering needs a
// DOM, and node:test here has no DOM library, so this guard works from the
// source, scoped to each rendering function: inside that body the field must
// not be interpolated into a template or assigned to innerHTML, and a
// textContent/dataset assignment of the same field must be present.

const appSource = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const authSource = readFileSync(new URL('../js/auth.js', import.meta.url), 'utf8');

// Slices one method's body (its first {...} block) out of a source file.
// The search anchor is the indented class-method definition, so call sites
// (this.method(...)) are not matched. Brace counting copes with these
// bodies: interpolation braces inside their template literals come in
// balanced ${ } pairs.
function methodBody(source, name) {
    const start = source.indexOf('\n    ' + name);
    assert.notEqual(start, -1, `missing function ${name}`);
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i++) {
        if (source[i] === '{') depth++;
        else if (source[i] === '}') {
            depth--;
            if (depth === 0) return source.slice(open, i + 1);
        }
    }
    assert.fail(`unbalanced braces in ${name}`);
}

function assertRenderedAsText(body, { interpolations, htmlAssignments, textAssignments }) {
    for (const re of interpolations) {
        assert.equal(re.test(body), false, `field interpolated into a template: ${re}`);
    }
    for (const re of htmlAssignments) {
        assert.equal(re.test(body), false, `field assigned to innerHTML: ${re}`);
    }
    for (const re of textAssignments) {
        assert.match(body, re);
    }
}

test('profile selector renders emoji, name and id as text, not interpolated HTML', () => {
    const body = methodBody(appSource, 'setProfileSelector()');
    assertRenderedAsText(body, {
        interpolations: [
            /\$\{\s*profile\.emoji/,
            /\$\{\s*profile\.name\b/,
            /\$\{\s*profileId\b/,
        ],
        htmlAssignments: [
            /innerHTML\s*\+?=[^;]*profile\.(emoji|name)\b/,
            /innerHTML\s*\+?=[^;]*\bprofileId\b/,
        ],
        textAssignments: [
            /\.textContent\s*=\s*profile\.emoji\s*\|\|\s*'👤'/,
            /\.textContent\s*=\s*profile\.name\b/,
            /editBtn\.dataset\.profileId\s*=\s*profileId\b/,
        ],
    });
});

test('profile confirmation renders the new name as text', () => {
    const body = methodBody(appSource, 'showProfileNameUpdated(');
    assertRenderedAsText(body, {
        interpolations: [/\$\{\s*newName\b/],
        htmlAssignments: [/innerHTML\s*\+?=[^;]*\bnewName\b/],
        textAssignments: [/\.textContent\s*=[^;]*\bnewName\b/],
    });
});

test('celebration renders the profile name as text', () => {
    const body = methodBody(appSource, 'showCompletionCelebration()');
    assertRenderedAsText(body, {
        interpolations: [/\$\{\s*this\.profiles\[this\.currentProfile\]\.name\b/],
        htmlAssignments: [/innerHTML\s*\+?=[^;]*this\.profiles\[this\.currentProfile\]\.name\b/],
        textAssignments: [
            /querySelector\('\.celebration-name'\)\.textContent\s*=\s*this\.profiles\[this\.currentProfile\]\.name\s*\+/,
        ],
    });
});

test('account modal renders the email as text', () => {
    const body = methodBody(authSource, 'showAccountModal()');
    assertRenderedAsText(body, {
        interpolations: [/\$\{\s*this\.email\b/],
        htmlAssignments: [/innerHTML\s*\+?=[^;]*this\.email\b/],
        textAssignments: [/querySelector\('\.auth-email'\)\.textContent\s*=\s*this\.email\b/],
    });
});
