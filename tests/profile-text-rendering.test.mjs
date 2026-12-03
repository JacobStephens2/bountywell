import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Regression for GHSA-7fqf-v7vc-pf4v (issue #20): profile fields and the
// account email are attacker-influenceable (a synced or imported Household
// can carry markup in a Person's name, emoji or id), so the profile UI must
// render them as text, never interpolated into innerHTML. No DOM library is
// available to node:test here, so - like tests/service-worker.test.mjs -
// this test works from the source: the vulnerable interpolations must be
// gone and a text assignment for each field must be present instead.

const appSource = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const authSource = readFileSync(new URL('../js/auth.js', import.meta.url), 'utf8');

test('profile selector renders emoji, name and id as text, not interpolated HTML', () => {
    assert.equal(appSource.includes('${profile.emoji'), false);
    assert.equal(appSource.includes('${profile.name}'), false);
    assert.equal(appSource.includes('data-profile-id="${profileId}"'), false);

    assert.match(appSource, /\.textContent\s*=\s*profile\.emoji\s*\|\|\s*'👤'/);
    assert.match(appSource, /\.textContent\s*=\s*profile\.name\b/);
    // Outer profile button already used dataset; the edit button must too.
    const datasetAssignments = appSource.match(/\.dataset\.profileId\s*=\s*profileId\b/g) || [];
    assert.equal(datasetAssignments.length >= 2, true);
});

test('profile confirmation renders the new name as text', () => {
    assert.equal(appSource.includes('${newName}'), false);
    assert.match(appSource, /\.textContent\s*=.*newName/);
});

test('celebration renders the profile name as text', () => {
    assert.equal(appSource.includes('${this.profiles[this.currentProfile].name}'), false);
    assert.match(
        appSource,
        /\.textContent\s*=\s*[\s\S]{0,120}?has completed today's nourishment plan!/,
    );
});

test('account modal renders the email as text', () => {
    assert.equal(authSource.includes('<p class="auth-email">${this.email}</p>'), false);
    assert.match(authSource, /querySelector\('\.auth-email'\)\.textContent\s*=\s*this\.email\b/);
});
