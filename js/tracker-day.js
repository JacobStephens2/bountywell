import * as dayLog from './day-log.js?v=2.1.8';
import { resolve } from './plan.js';
import * as storage from './storage.js';

export function openTrackerDay(personId, localDay) {
    const key = dayLog.dayKey(localDay);
    const { categories, servings } = resolve(personId);

    function viewOf(log) {
        const progress = dayLog.dayProgress(log, key, categories);
        return {
            categories: categories.map(category => ({
                ...category,
                done: dayLog.servingsDone(log, key, category),
            })),
            progress: { ...progress, complete: dayLog.isComplete(progress) },
        };
    }

    return {
        key,
        initialView: viewOf(storage.loadData(personId)),
        copyServings: () => ({ ...servings }),
        tap(categoryId, index) {
            const category = categories.find(category => category.id === categoryId);
            if (!category || !Number.isInteger(index) || index < 0 || index >= category.servings) return;

            const log = dayLog.tapServing(storage.loadData(personId), key, category, index);
            storage.saveData(personId, log);
            return viewOf(log);
        },
        clear() {
            const log = dayLog.clearDay(storage.loadData(personId), key);
            storage.saveData(personId, log);
            localStorage.removeItem(storage.getCelebrationKey(personId, key));
            return viewOf(log);
        },
    };
}
