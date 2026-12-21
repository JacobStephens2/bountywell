import * as dayLog from './day-log.js';
import { resolve } from './plan.js';
import * as storage from './storage.js';

export function openTrackerDay(personId, localDay) {
    const date = new Date(localDay);
    const { categories, servings } = resolve(personId);

    function viewOf(log) {
        const progress = dayLog.dayProgress(log, date, categories);
        return {
            categories: categories.map(category => ({
                ...category,
                done: dayLog.servingsDone(log, date, category),
            })),
            progress: { ...progress, complete: dayLog.isComplete(progress) },
        };
    }

    return {
        view: viewOf(storage.loadData(personId)),
        copyServings: () => ({ ...servings }),
        tap(categoryId, index) {
            const category = categories.find(category => category.id === categoryId);
            if (!category || !Number.isInteger(index) || index < 0 || index >= category.servings) return;

            const log = dayLog.tapServing(storage.loadData(personId), date, category, index);
            storage.saveData(personId, log);
            return viewOf(log);
        },
        clear() {
            const log = dayLog.clearDay(storage.loadData(personId), date);
            storage.saveData(personId, log);
            localStorage.removeItem(storage.getCelebrationKey(personId, dayLog.dayKey(date)));
            return viewOf(log);
        },
    };
}
