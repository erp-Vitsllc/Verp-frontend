const parseDate = (value) => {
    if (value == null || String(value).trim() === '') return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
};

/** Same rule as employee documents: expiry must be after the start / issue date. */
export function vehicleExpiryAfterStartError(startDate, expiryDate, startLabel = 'start date') {
    const start = parseDate(startDate);
    const expiry = parseDate(expiryDate);
    if (!start || !expiry) return '';
    start.setHours(0, 0, 0, 0);
    expiry.setHours(0, 0, 0, 0);
    if (expiry <= start) return `Expiry date must be after ${startLabel}`;
    return '';
}
