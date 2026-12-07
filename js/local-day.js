// UTC midnight is a cursor over nominal civil dates, even dates skipped locally.
function civilDate(year, month, day) {
    const cursor = new Date(0);
    cursor.setUTCFullYear(year, month, day);
    return cursor;
}

function civilDateOf(date) {
    return civilDate(date.getFullYear(), date.getMonth(), date.getDate());
}

function resolveCivilDay(cursor) {
    const year = cursor.getUTCFullYear();
    const month = cursor.getUTCMonth();
    const day = cursor.getUTCDate();
    const date = new Date(0);
    date.setHours(0, 0, 0, 0);
    date.setFullYear(year, month, day);

    // Midnight can move forward within an existing day. A changed date
    // indicates that the whole civil day was skipped.
    if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) {
        return null;
    }
    return date;
}

export function stepLocalDay(date, direction, ceiling) {
    const cursor = civilDateOf(date);
    const lastDay = ceiling ? civilDateOf(ceiling) : null;
    while (Number.isFinite(cursor.setUTCDate(cursor.getUTCDate() + direction))) {
        if (lastDay && cursor > lastDay) return null;
        const target = resolveCivilDay(cursor);
        if (target) return target;
    }
    return null;
}

export function resolvePickerDay(value, today) {
    const fields = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(value);
    if (!fields) return null;

    const year = Number(fields[1]);
    const month = Number(fields[2]) - 1;
    const day = Number(fields[3]);
    if (year < 1) return null;

    const cursor = civilDate(year, month, day);
    if (!(cursor <= civilDateOf(today))) return null;
    if (cursor.getUTCFullYear() !== year || cursor.getUTCMonth() !== month || cursor.getUTCDate() !== day) {
        return null;
    }
    return resolveCivilDay(cursor);
}

function* civilDaysInMonth(firstDay) {
    const month = firstDay.getUTCMonth();
    const cursor = new Date(firstDay);
    while (cursor.getUTCMonth() === month) {
        yield cursor;
        cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
}

function firstLocalDayOfMonth(year, month) {
    for (const cursor of civilDaysInMonth(civilDate(year, month, 1))) {
        const date = resolveCivilDay(cursor);
        if (date) return date;
    }
    return null;
}

export function getLocalMonthPage({ today, requestedMonth = today }) {
    const todayCursor = civilDateOf(today);
    const current = civilDate(today.getFullYear(), today.getMonth(), 1);
    const requested = civilDate(requestedMonth.getFullYear(), requestedMonth.getMonth(), 1);
    const firstDay = requested < current ? requested : current;
    const year = firstDay.getUTCFullYear();
    const month = firstDay.getUTCMonth();
    const slots = [];
    for (const cursor of civilDaysInMonth(firstDay)) {
        const date = resolveCivilDay(cursor);
        slots.push(date ? { date, isToday: +cursor === +todayCursor, canEdit: cursor <= todayCursor } : null);
    }

    return {
        month: slots.find(Boolean)?.date ?? null,
        previous: firstLocalDayOfMonth(year, month - 1),
        next: firstDay < current ? firstLocalDayOfMonth(year, month + 1) : null,
        leadingBlankCount: firstDay.getUTCDay(),
        slots,
    };
}
