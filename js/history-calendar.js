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
    const daysInMonth = localDate(year, monthIndex + 1, 0).getDate();
    const days = [];
    let daysTracked = 0;
    let completeDays = 0;

    for (let day = 1; day <= daysInMonth; day++) {
        const date = localDate(year, monthIndex, day);
        const canEdit = date <= todayDate;
        const { done, total } = dayLog.dayProgress(log, date, categories);
        const tracked = done > 0;

        // Imported future entries still contribute to the monthly totals.
        if (tracked) {
            daysTracked++;
            if (done >= total) completeDays++;
        }

        days.push({
            date,
            isToday: date.getTime() === todayDate.getTime(),
            canEdit,
            percentage: canEdit && tracked ? Math.round((done / total) * 100) : null,
        });
    }

    return {
        month,
        previous: localDate(year, monthIndex - 1),
        next: month < currentMonth ? localDate(year, monthIndex + 1) : null,
        leadingBlankCount: month.getDay(),
        days,
        daysTracked,
        completeDays,
        streak: dayLog.streak(log, categories, todayDate),
    };
}
