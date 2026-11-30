import * as dayLog from './day-log.js';

function localDate(year, month, day = 1) {
    const date = new Date(0);
    date.setHours(0, 0, 0, 0);
    date.setFullYear(year, month, day);
    return date;
}

export function getHistoryCalendar({ today, requestedMonth = today, log, categories }) {
    const currentMonth = localDate(today.getFullYear(), today.getMonth());
    const todayDate = localDate(today.getFullYear(), today.getMonth(), today.getDate());
    const requested = localDate(requestedMonth.getFullYear(), requestedMonth.getMonth());
    const month = requested < currentMonth ? requested : currentMonth;
    const year = month.getFullYear();
    const monthIndex = month.getMonth();

    // Lay out all civil days, including dates skipped in the local time zone.
    const gridDate = new Date(0);
    gridDate.setUTCFullYear(year, monthIndex, 1);
    const leadingBlankCount = gridDate.getUTCDay();
    gridDate.setUTCMonth(monthIndex + 1, 0);
    const daysInMonth = gridDate.getUTCDate();
    const days = [];
    let blankBefore = 0;
    let daysTracked = 0;
    let completeDays = 0;

    for (let day = 1; day <= daysInMonth; day++) {
        const date = localDate(year, monthIndex, day);
        if (date.getDate() !== day) {
            blankBefore++;
            continue;
        }

        const canEdit = date <= todayDate;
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
            isToday: date.getTime() === todayDate.getTime(),
            canEdit,
            percentage: canEdit && tracked ? Math.round((done / total) * 100) : null,
            blankBefore,
        });
        blankBefore = 0;
    }

    return {
        month,
        previous: localDate(year, monthIndex - 1),
        next: month < currentMonth ? localDate(year, monthIndex + 1) : null,
        leadingBlankCount,
        days,
        daysTracked,
        completeDays,
        streak: dayLog.streak(log, categories, todayDate),
    };
}
