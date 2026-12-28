// Household: every person on this install, as one record for export, import and sync.
//
// Keys stay name, color, emoji, dietType, customServings and data. emoji and
// customServings were added after the first export, so a missing key keeps the
// stored value. A present null Plan clears only the Plan. A present Plan is
// refused unless every count is an integer from 0 through 9, the range
// Customize clamps an edit to. A bad count is not clamped. exportDate is not
// part of the record; callers add it and apply ignores it.

import * as storage from './storage.js';

const DEFAULT_NAME = 'You';
const DEFAULT_COLOR = '#38672a';
const DEFAULT_EMOJI = '👤';

function isPlainObject(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

function isNonEmptyString(value) {
    return typeof value === 'string' && value.length > 0;
}

function hasOwn(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
}

// Cached 2.1.6 clients call apply without a Plan count check.
function legacyCountsAreInRange(servings) {
    return Object.values(servings).every(count => Number.isInteger(count) && count >= 0 && count <= 9);
}

function refused() {
    return { applied: false };
}

function storedEmoji(profiles, id) {
    const emoji = profiles[id] && profiles[id].emoji;
    return isNonEmptyString(emoji) ? emoji : DEFAULT_EMOJI;
}

function selection(profiles, preferredId) {
    return preferredId !== null && hasOwn(profiles, preferredId) ? preferredId : Object.keys(profiles)[0];
}

function membership(previous, profiles, preferredId) {
    const removedIds = Object.keys(previous).filter(id => !hasOwn(profiles, id));
    return { removedIds, selectedId: selection(profiles, preferredId) };
}

function saveMembership(profiles, { removedIds, selectedId }) {
    storage.saveProfiles(profiles);
    for (const id of removedIds) storage.deleteProfileData(id);
    storage.saveCurrentProfile(selectedId);
}

function replaceMembership(previous, profiles, preferredId) {
    const changes = membership(previous, profiles, preferredId);
    saveMembership(profiles, changes);
    return { profiles, selectedId: changes.selectedId, changed: true };
}

function read() {
    const profiles = storage.loadProfiles();
    const current = storage.loadCurrentProfile(null);
    const selectedId = selection(profiles, current);
    if (selectedId !== current) storage.saveCurrentProfile(selectedId);
    return { profiles, selectedId, changed: false };
}

// An editor can outlive the Household it opened against. Compare only the
// details it displayed, so a newer color, Plan or Day log can be retained.
function matches(profiles, { id, name, emoji }) {
    return hasOwn(profiles, id) && profiles[id].name === name && storedEmoji(profiles, id) === emoji;
}

export const people = {
    read,
    matches,

    add({ name, emoji }) {
        const profiles = storage.loadProfiles();
        const id = storage.createProfileId();
        const used = new Set(Object.values(profiles).map(person => person.color));
        const color = storage.PROFILE_COLORS.find(color => !used.has(color)) || storage.PROFILE_COLORS[0];
        const next = { ...profiles, [id]: { name: name || 'New person', color, emoji } };
        return replaceMembership(profiles, next, id);
    },

    edit(target, { name, emoji }) {
        const view = read();
        if (!matches(view.profiles, target)) return view;
        const person = view.profiles[target.id];
        const nextName = name || person.name;
        if (nextName === person.name && emoji === target.emoji) return view;
        person.name = nextName;
        person.emoji = emoji;
        storage.saveProfiles(view.profiles);
        return { ...view, changed: true };
    },

    remove(target) {
        const view = read();
        const { profiles, selectedId } = view;
        if (!matches(profiles, target) || Object.keys(profiles).length <= 1) return view;
        const next = { ...profiles };
        delete next[target.id];
        return replaceMembership(profiles, next, selectedId);
    },

    select(id) {
        const view = read();
        if (hasOwn(view.profiles, id) && view.selectedId !== id) {
            storage.saveCurrentProfile(id);
            view.selectedId = id;
        }
        return view;
    },
};

export function snapshot() {
    const profiles = storage.loadProfiles();
    const out = {};
    for (const id of Object.keys(profiles)) {
        const person = isPlainObject(profiles[id]) ? profiles[id] : {};
        const plan = storage.loadCustomServings(id);
        out[id] = {
            name: isNonEmptyString(person.name) ? person.name : DEFAULT_NAME,
            color: isNonEmptyString(person.color) ? person.color : DEFAULT_COLOR,
            emoji: isNonEmptyString(person.emoji) ? person.emoji : DEFAULT_EMOJI,
            dietType: storage.loadDietType(id),
            customServings: plan === null ? null : structuredClone(plan),
            data: structuredClone(storage.loadData(id)),
        };
    }
    return { profiles: out };
}

export function apply(record, countsAreInRange = legacyCountsAreInRange) {
    if (!isPlainObject(record) || !isPlainObject(record.profiles)) return refused();

    const ids = Object.keys(record.profiles);
    if (ids.length === 0) return refused();

    const storedProfiles = storage.loadProfiles();
    const people = {};
    const plans = {};
    const dayLogs = {};

    for (const id of ids) {
        // The __proto__ setter does not create an own property, so this id
        // would look accepted and commit would delete everyone else.
        if (id === '__proto__') return refused();

        const person = record.profiles[id];
        if (!isPlainObject(person)) return refused();
        if (!isNonEmptyString(person.name) || !isNonEmptyString(person.color)) return refused();

        let emoji;
        if (!hasOwn(person, 'emoji')) {
            emoji = storedEmoji(storedProfiles, id);
        } else if (isNonEmptyString(person.emoji)) {
            emoji = person.emoji;
        } else {
            return refused();
        }

        let dietType;
        if (!hasOwn(person, 'dietType')) {
            dietType = storage.loadDietType(id);
        } else if (isNonEmptyString(person.dietType)) {
            dietType = person.dietType;
        } else {
            return refused();
        }

        let plan;
        if (!hasOwn(person, 'customServings')) {
            plan = storage.loadCustomServings(id);
        } else if (person.customServings === null) {
            plan = null;
        } else if (isPlainObject(person.customServings) && countsAreInRange(person.customServings)) {
            plan = person.customServings;
        } else {
            return refused();
        }

        let dayLog;
        if (!hasOwn(person, 'data')) {
            dayLog = {};
        } else if (isPlainObject(person.data)) {
            dayLog = person.data;
        } else {
            return refused();
        }

        people[id] = { name: person.name, color: person.color, emoji, dietType };
        plans[id] = plan === null ? null : structuredClone(plan);
        dayLogs[id] = structuredClone(dayLog);
    }

    const changes = membership(storedProfiles, people, storage.loadCurrentProfile(null));
    return { applied: true, people, plans, dayLogs, ...changes };
}

export function commit(result) {
    if (!result || result.applied !== true) return;

    const profiles = {};
    for (const id of Object.keys(result.people)) {
        const person = result.people[id];
        storage.saveDietType(id, person.dietType);
        storage.saveCustomServings(id, result.plans[id]);
        storage.saveData(id, result.dayLogs[id]);
        profiles[id] = { name: person.name, color: person.color, emoji: person.emoji };
    }
    saveMembership(profiles, result);
}
