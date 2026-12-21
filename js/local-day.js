const MIN_DATE_TIME = -8.64e15;
const MAX_DATE_TIME = 8.64e15;
const MILLISECONDS_PER_DAY = 86_400_000;
const YEARS_PER_CYCLE = 400;
const DAYS_PER_CYCLE = 146_097;

// Count UTC midnights from the epoch to walk nominal civil dates. Gregorian
// months and weekdays repeat every 400 years, so Date can do the calendar
// arithmetic in a safe year even for civil midnights outside its instant range.
function civilDayNumber(year, month, day) {
    const cycles = Math.trunc(year / YEARS_PER_CYCLE);
    const cursor = new Date(0);
    cursor.setUTCFullYear(year - cycles * YEARS_PER_CYCLE, month, day);
    return cursor.getTime() / MILLISECONDS_PER_DAY + cycles * DAYS_PER_CYCLE;
}

export function civilDayNumberOf(date) {
    return civilDayNumber(date.getFullYear(), date.getMonth(), date.getDate());
}

function civilFields(dayNumber) {
    const cycles = Math.trunc(dayNumber / DAYS_PER_CYCLE);
    const cursor = new Date((dayNumber - cycles * DAYS_PER_CYCLE) * MILLISECONDS_PER_DAY);
    return {
        year: cursor.getUTCFullYear() + cycles * YEARS_PER_CYCLE,
        month: cursor.getUTCMonth(),
        day: cursor.getUTCDate(),
        weekday: cursor.getUTCDay(),
    };
}

function resolveLocalDate(year, month, day) {
    const date = new Date(0);
    date.setHours(0, 0, 0, 0);
    if (!Number.isFinite(date.setFullYear(year, month, day))) {
        // A boundary instant can still be on the requested date.
        date.setTime(year < 0 ? MIN_DATE_TIME : MAX_DATE_TIME);
    }

    // Midnight can move forward within an existing day. A changed date
    // means the requested civil day could not be resolved exactly.
    if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) {
        return null;
    }
    return date;
}

function resolveCivilDay(dayNumber) {
    const { year, month, day } = civilFields(dayNumber);
    return resolveLocalDate(year, month, day);
}

export function stepLocalDay(day, direction, ceiling) {
    // The tracker can step from a captured civil day even after a zone change.
    const start = typeof day === 'number' ? day : civilDayNumberOf(day);
    const firstDay = civilDayNumberOf(new Date(MIN_DATE_TIME));
    const finalDay = civilDayNumberOf(new Date(MAX_DATE_TIME));
    const lastDay = ceiling ? Math.min(finalDay, civilDayNumberOf(ceiling)) : finalDay;
    for (let cursor = start + direction;
        cursor >= firstDay && cursor <= lastDay; cursor += direction) {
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

    const picked = resolveLocalDate(year, month, day);
    return picked && civilDayNumberOf(picked) <= civilDayNumberOf(today) ? picked : null;
}

function* civilDaysInMonth(year, month) {
    const nextMonth = civilDayNumber(year, month + 1, 1);
    for (let cursor = civilDayNumber(year, month, 1); cursor < nextMonth; cursor++) {
        yield cursor;
    }
}

function firstLocalDayOfMonth(year, month) {
    for (const cursor of civilDaysInMonth(year, month)) {
        const date = resolveCivilDay(cursor);
        if (date) return date;
    }
    return null;
}

export function getLocalMonthPage({ today, requestedMonth = today }) {
    const todayCursor = civilDayNumberOf(today);
    const current = civilDayNumber(today.getFullYear(), today.getMonth(), 1);
    const requested = civilDayNumber(requestedMonth.getFullYear(), requestedMonth.getMonth(), 1);
    const firstDay = requested < current ? requested : current;
    const { year, month, weekday } = civilFields(firstDay);
    const slots = [];
    for (const cursor of civilDaysInMonth(year, month)) {
        const date = resolveCivilDay(cursor);
        slots.push(date ? { date, isToday: cursor === todayCursor, canEdit: cursor <= todayCursor } : null);
    }

    return {
        month: slots.find(Boolean)?.date ?? null,
        previous: firstLocalDayOfMonth(year, month - 1),
        next: firstDay < current ? firstLocalDayOfMonth(year, month + 1) : null,
        leadingBlankCount: weekday,
        slots,
    };
}
