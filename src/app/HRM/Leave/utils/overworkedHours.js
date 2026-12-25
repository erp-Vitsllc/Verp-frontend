/**
 * Overworked hours on the HR employee profile.
 *
 * Site staff: a day longer than 10 hours adds the extra time (12:00 → 2:00, 10:30 → 0:30).
 * Office staff: time after that day's HR working-time checkout until the real checkout
 * (checkout 6:00, out at 7:10 → 1:10).
 */

import { isNextDayCheckout } from '../../Attendance/utils/nextDayCheckout.logic.mjs';

export const SITE_DAY_MINUTES = 10 * 60;
export const DEFAULT_OFFICE_CHECKOUT_MINUTES = 18 * 60;

const WEEKDAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function money2(value) {
    return Math.round((Number(value) || 0) * 100) / 100;
}

export function clockToMinutes(value) {
    const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})/);
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
}

export function minutesToClock(totalMinutes) {
    if (totalMinutes == null || !Number.isFinite(Number(totalMinutes))) return '';
    const wrapped = ((Math.round(Number(totalMinutes)) % (24 * 60)) + 24 * 60) % (24 * 60);
    const hours = Math.floor(wrapped / 60);
    const mins = wrapped % 60;
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function isSiteStaffType(staffType) {
    return String(staffType || '').trim().toLowerCase() === 'site';
}

function dayPartToMinutes(day, which) {
    if (!day) return null;
    const isStart = which === 'start';
    let hour = Number(isStart ? day.startHour : day.endHour);
    const minute = Number(isStart ? day.startMinute : day.endMinute);
    const meridiem = String((isStart ? day.startMeridiem : day.endMeridiem) || 'AM').toUpperCase();
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
    if (meridiem === 'AM' && hour === 12) hour = 0;
    if (meridiem === 'PM' && hour !== 12) hour += 12;
    return hour * 60 + minute;
}

/** That weekday's checkout from the HR working-time schedule. Missing days fall back to 6:00 PM. */
export function scheduledCheckoutMinutes(week, dateKey) {
    if (!week || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) {
        return DEFAULT_OFFICE_CHECKOUT_MINUTES;
    }
    const day = week[WEEKDAY_KEYS[new Date(`${dateKey}T12:00:00Z`).getUTCDay()]];
    const end = dayPartToMinutes(day, 'end');
    return end == null ? DEFAULT_OFFICE_CHECKOUT_MINUTES : end;
}

function spanWorkedMinutes(date, span) {
    const inn = String(span?.timeIn || '').trim();
    const out = String(span?.timeOut || '').trim();
    if (!inn || !out || inn === 'OT' || out === 'OT') return null;
    const start = clockToMinutes(inn);
    const end = clockToMinutes(out);
    if (start == null || end == null) return null;
    const outDate = String(span?.timeOutDate || '').trim();
    if (outDate && date && outDate > date) {
        const from = new Date(`${date}T12:00:00.000Z`);
        const to = new Date(`${outDate}T12:00:00.000Z`);
        const days = Math.round((to.getTime() - from.getTime()) / 86400000);
        if (days > 0) return end - start + days * 24 * 60;
    }
    let diff = end - start;
    if (diff <= 0) diff += 24 * 60;
    return diff;
}

export function recordWorkedMinutes(record) {
    const inn = String(record?.timeIn || '').trim();
    const out = String(record?.timeOut || '').trim();
    if (inn === 'OT' || out === 'OT') {
        const hours = Number(record?.flexibleWorkedHours) || 0;
        return hours > 0 ? Math.round(hours * 60) : null;
    }
    const date = String(record?.date || '').trim();
    const spans = [
        ...(Array.isArray(record?.punchSessions) ? record.punchSessions : []),
        { timeIn: record?.timeIn, timeOut: record?.timeOut, timeOutDate: record?.timeOutDate },
    ];
    let total = 0;
    let any = false;
    spans.forEach((span) => {
        const minutes = spanWorkedMinutes(date, span);
        if (minutes == null) return;
        any = true;
        total += minutes;
    });
    if (any) return total;
    const hours = Number(record?.flexibleWorkedHours) || 0;
    return hours > 0 ? Math.round(hours * 60) : null;
}

function punchSpans(record) {
    return [
        ...(Array.isArray(record?.punchSessions) ? record.punchSessions : []),
        { timeIn: record?.timeIn, timeOut: record?.timeOut, timeOutDate: record?.timeOutDate },
    ];
}

/** Latest real checkout on the day, including a checkout that landed after midnight. */
export function lastCheckout(record) {
    const date = String(record?.date || '').trim();
    let best = null;
    punchSpans(record).forEach((span) => {
        const out = String(span?.timeOut || '').trim();
        if (!out || out === 'OT') return;
        const minutes = clockToMinutes(out);
        if (minutes == null) return;
        const nextDay = isNextDayCheckout({
            date,
            timeIn: span?.timeIn,
            timeOut: out,
            timeOutDate: span?.timeOutDate,
        });
        const absolute = minutes + (nextDay ? 24 * 60 : 0);
        if (!best || absolute >= best.absolute) {
            best = {
                timeOut: out,
                timeOutDate: String(span?.timeOutDate || '').trim(),
                minutes,
                nextDay,
                absolute,
            };
        }
    });
    return best;
}

function hasRealPunch(record) {
    const inn = String(record?.timeIn || '').trim();
    const out = String(record?.timeOut || '').trim();
    if ((inn && inn !== 'OT') || (out && out !== 'OT')) return true;
    return (Array.isArray(record?.punchSessions) ? record.punchSessions : []).some((span) => {
        const spanIn = String(span?.timeIn || '').trim();
        const spanOut = String(span?.timeOut || '').trim();
        return (spanIn && spanIn !== 'OT') || (spanOut && spanOut !== 'OT');
    });
}

function punchRowRank(row) {
    const inn = String(row?.timeIn || '').trim();
    return inn && inn !== 'OT' ? 1 : 0;
}

/**
 * Minutes past the site 10-hour day, or minutes after the office checkout.
 * Returns 0 when the day is not overworked.
 */
export function overworkedMinutesForRecord(record, { staffType = 'office', scheduleWeek = null } = {}) {
    if (!record || !hasRealPunch(record)) return 0;
    if (isSiteStaffType(staffType)) {
        const worked = recordWorkedMinutes(record);
        if (worked == null || worked <= SITE_DAY_MINUTES) return 0;
        return worked - SITE_DAY_MINUTES;
    }
    const checkout = lastCheckout(record);
    if (!checkout) return 0;
    const scheduled = scheduledCheckoutMinutes(scheduleWeek, record.date);
    return Math.max(0, checkout.absolute - scheduled);
}

export function overworkedHoursAmount(totalHours, dailyRate) {
    const hours = Number(totalHours) || 0;
    const daily = Number(dailyRate) || 0;
    if (!(hours > 0) || !(daily > 0)) return 0;
    return money2(hours * daily / 10);
}

export function buildOverworkedHourRows(records, monthKey, {
    staffType = 'office',
    scheduleWeek = null,
    countTo = '',
} = {}) {
    const prefix = String(monthKey || '');
    const byDate = new Map();
    (records || []).forEach((row) => {
        const date = String(row?.date || '').trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (prefix && !date.startsWith(prefix))) return;
        if (countTo && date > countTo) return;
        const current = byDate.get(date);
        if (!current || punchRowRank(row) >= punchRowRank(current)) byDate.set(date, row);
    });

    const site = isSiteStaffType(staffType);
    return [...byDate.values()]
        .map((row) => {
            const overworkedMinutes = overworkedMinutesForRecord(row, { staffType, scheduleWeek });
            if (!(overworkedMinutes > 0)) return null;
            const workedMinutes = recordWorkedMinutes(row);
            const checkout = lastCheckout(row);
            const scheduledMinutes = site ? SITE_DAY_MINUTES : scheduledCheckoutMinutes(scheduleWeek, row.date);
            return {
                id: String(row._id || row.date),
                date: row.date,
                timeIn: row.timeIn || '',
                timeOut: checkout?.timeOut || row.timeOut || '',
                timeOutDate: checkout?.timeOutDate || row.timeOutDate || '',
                timeOutNextDay: Boolean(checkout?.nextDay),
                workedMinutes,
                overworkedMinutes,
                overworkedHours: overworkedMinutes / 60,
                scheduledMinutes,
                scheduledClock: minutesToClock(scheduledMinutes),
                rule: site ? 'site' : 'office',
            };
        })
        .filter(Boolean)
        .sort((left, right) => String(right.date).localeCompare(String(left.date)));
}
