/**
 * Calendar dates for things the user sees (invoice dates, file names, snapshots).
 * `toISOString()` gives the UTC date, which in Germany is still "yesterday" until
 * 01:00 or 02:00 at night, so user-facing dates use the local calendar day instead.
 */
export function localIsoDate(date: Date = new Date()): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Local date `days` days from now (calendar arithmetic, safe across DST changes). */
export function localIsoDateInDays(days: number, from: Date = new Date()): string {
    return localIsoDate(new Date(from.getFullYear(), from.getMonth(), from.getDate() + days));
}

/** An existing calendar day written as YYYY-MM-DD. */
export function isCalendarDay(value: unknown): value is string {
    return typeof value === "string"
        && /^\d{4}-\d{2}-\d{2}$/.test(value)
        && !Number.isNaN(Date.parse(value))
        && new Date(value).toISOString().slice(0, 10) === value;
}
