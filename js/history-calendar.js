import * as dayLog from './day-log.js';
import { getLocalMonthPage } from './local-day.js';

export function getHistoryCalendar({ today, requestedMonth, log, categories }) {
    const { month, previous, next, leadingBlankCount, slots } = getLocalMonthPage({ today, requestedMonth });
    const days = [];
    let blankBefore = 0;
    let daysTracked = 0;
    let completeDays = 0;

    for (const slot of slots) {
        if (!slot) {
            blankBefore++;
            continue;
        }

        const { date, isToday, canEdit } = slot;
        const progress = dayLog.dayProgress(log, date, categories);
        const { done, total } = progress;
        const tracked = done > 0;

        // Imported future entries still contribute to the monthly totals.
        if (tracked) {
            daysTracked++;
            if (dayLog.isComplete(progress)) completeDays++;
        }

        days.push({
            date,
            isToday,
            canEdit,
            percentage: canEdit && tracked ? Math.round((done / total) * 100) : null,
            blankBefore,
        });
        blankBefore = 0;
    }

    return {
        month,
        previous,
        next,
        leadingBlankCount,
        trailingBlankCount: blankBefore,
        days,
        daysTracked,
        completeDays,
        streak: dayLog.streak(log, categories, today),
    };
}
