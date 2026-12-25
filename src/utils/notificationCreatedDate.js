function asDate(value) {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

function sameCalendarDay(left, right) {
    if (!left || !right) return false;
    return (
        left.getFullYear() === right.getFullYear() &&
        left.getMonth() === right.getMonth() &&
        left.getDate() === right.getDate()
    );
}

function firstDate(values) {
    for (const value of values) {
        const date = asDate(value);
        if (date) return date;
    }
    return null;
}

function expiryDateFromExtra(extra1 = '') {
    const match = String(extra1 || '').match(/\(Exp:\s*([^)]+)\)/i);
    const raw = match?.[1] ? String(match[1]).trim() : '';
    if (!raw) return null;
    const dmy = raw.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
    if (dmy) {
        const day = Number(dmy[1]);
        const month = Number(dmy[2]);
        const year = Number(dmy[3]);
        const date = new Date(year, month - 1, day);
        if (!Number.isNaN(date.getTime())) return date;
    }
    return asDate(raw);
}

function usableRequestDate(date, expiry) {
    if (!date) return null;
    if (expiry && sameCalendarDay(date, expiry)) return null;
    return date;
}

/**
 * When this notification was requested.
 * requestedDate is the stored request instant. createdAt is only the row insert
 * time, which stays old when the same notification row is reused.
 * A date that is only the document expiry is not the request date.
 */
export function notificationCreatedAt(item) {
    const raw = item?.raw && typeof item.raw === 'object' ? item.raw : item;
    const expiry = expiryDateFromExtra(raw?.extra1 || item?.extra1);
    const requested = usableRequestDate(
        firstDate([
            item?.requestedDate,
            raw?.requestedDate,
            raw?.requestedAt,
            raw?.leaveRequestedAt,
        ]),
        expiry,
    );
    if (requested) return requested;
    return usableRequestDate(
        firstDate([item?.createdAt, raw?.createdAt]),
        expiry,
    );
}
