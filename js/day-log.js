// Day log: which servings a person checked, per category, per day.
//
// Stored shape (synced, exported and read by older cached builds, so it
// must not change): { [Day key]: { [categoryId]: number[] } }, where a Day
// key is Date.toDateString().
// A category's state is a count of servings done; writes store it as the
// index prefix [0 .. done-1]. Counts are clamped to the current Plan, so
// indices left over from a larger Plan are ignored until the next write.
//
// Pure functions only: callers load and save the log through storage.js.

import { stepLocalDay } from './local-day.js';

export function dayKey(date) {
    return date.toDateString();
}

// An open Tracker day can supply its captured Day key so a time-zone change
// cannot redirect an edit. Calendar callers can still supply a local Date.
function logKey(day) {
    return typeof day === 'string' ? day : dayKey(day);
}

export function servingsDone(log, day, category) {
    const stored = log[logKey(day)]?.[category.id];
    if (!Array.isArray(stored)) return 0;
    const inPlan = stored.filter(i => Number.isInteger(i) && i >= 0 && i < category.servings);
    return new Set(inPlan).size;
}

// With c servings done and box `index` tapped: tapping at or beyond the
// done count fills up to that box; tapping the first or last done box
// clears the category; tapping a box in the middle trims back to it.
export function tapServing(log, day, category, index) {
    const key = logKey(day);
    const done = servingsDone(log, key, category);
    let next;
    if (index >= done) next = index + 1;
    else if (index === 0 || index === done - 1) next = 0;
    else next = index + 1;
    return writeServings(log, key, category.id, next);
}

export function clearDay(log, day) {
    const { [logKey(day)]: _cleared, ...rest } = log;
    return rest;
}

export function dayProgress(log, day, categories) {
    const key = logKey(day);
    let done = 0;
    let total = 0;
    for (const category of categories) {
        done += servingsDone(log, key, category);
        total += category.servings;
    }
    return { done, total };
}

export function isComplete({ done, total }) {
    return total > 0 && done >= total;
}

// Consecutive Complete days ending yesterday, plus today if today is
// already complete. An incomplete today does not break the streak.
export function streak(log, categories, today) {
    let count = isComplete(dayProgress(log, today, categories)) ? 1 : 0;
    let date = stepLocalDay(today, -1);
    while (date && isComplete(dayProgress(log, date, categories))) {
        count++;
        date = stepLocalDay(date, -1);
    }
    return count;
}

function writeServings(log, key, categoryId, done) {
    const day = { ...log[key], [categoryId]: Array.from({ length: done }, (_, i) => i) };
    for (const id of Object.keys(day)) {
        if (!Array.isArray(day[id]) || day[id].length === 0) delete day[id];
    }

    const { [key]: _old, ...rest } = log;
    return Object.keys(day).length > 0 ? { ...rest, [key]: day } : rest;
}
