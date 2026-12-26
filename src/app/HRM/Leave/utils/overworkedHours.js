/**
 * Overworked hours on the HR employee profile.
 *
 * Worked hours minus hours already given as comp off, then minus the day length:
 * site staff 10 hours, everyone else that day's scheduled hours.
 * A week off or holiday has no scheduled hours, so the remaining worked time is overworked.
 */

import { leaveDatesTakenByOvertime } from './weeklySalaryAddition.js';

export const SITE_DAY_MINUTES = 10 * 60;
export const DEFAULT_OFFICE_DAY_MINUTES = 9 * 60;
export const COMP_OFF_DAY_MINUTES = 10 * 60;

const WEEKDAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function money2(value) {
    return Math.round((Number(value) || 0) * 100) / 100;
}

export function clockToMinutes(value) {
    const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})/);
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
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

function weekdayKey(dateKey) {
    return WEEKDAY_KEYS[new Date(`${dateKey}T12:00:00Z`).getUTCDay()];
}

function isFlexibleWeek(week) {
    return String(week?.timingMode || '').toLowerCase() === 'flexible';
}

function flexibleDayMinutes(week, dateKey) {
    if (!isFlexibleWeek(week) || !week || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) return 0;
    const day = week[weekdayKey(dateKey)];
    if (!day || day.isOffDay) return 0;
    const hours = Number(day.workingHours);
    if (Number.isFinite(hours) && hours > 0) return Math.round(Math.min(24, hours) * 60);
    const weekHours = Number(week.hoursPerDay);
    if (Number.isFinite(weekHours) && weekHours > 0) return Math.round(Math.min(24, weekHours) * 60);
    return DEFAULT_OFFICE_DAY_MINUTES;
}

function scheduledShiftMinutes(week, dateKey) {
    if (!week || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) return DEFAULT_OFFICE_DAY_MINUTES;
    const day = week[weekdayKey(dateKey)];
    if (!day) return DEFAULT_OFFICE_DAY_MINUTES;
    if (day.isOffDay) return 0;
    if (isFlexibleWeek(week)) return flexibleDayMinutes(week, dateKey);
    const start = dayPartToMinutes(day, 'start');
    const end = dayPartToMinutes(day, 'end');
    if (start == null || end == null) return DEFAULT_OFFICE_DAY_MINUTES;
    let diff = end - start;
    if (diff <= 0) diff += 24 * 60;
    return diff;
}

function isWeeklyOffDate(dateKey, scheduleWeek, offWeekdays) {
    const key = weekdayKey(dateKey);
    if (offWeekdays && typeof offWeekdays.has === 'function' && offWeekdays.has(key)) return true;
    const day = scheduleWeek?.[key];
    return Boolean(day?.isOffDay);
}

/** Site staff always use 10 hours. Other staff use that day's scheduled hours, or 0 on a week off or holiday. */
export function scheduledDayMinutes(dateKey, {
    staffType = 'office',
    scheduleWeek = null,
    holidayDates = null,
    offWeekdays = null,
} = {}) {
    if (isSiteStaffType(staffType)) return SITE_DAY_MINUTES;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) return DEFAULT_OFFICE_DAY_MINUTES;
    if (holidayDates && typeof holidayDates.has === 'function' && holidayDates.has(dateKey)) return 0;
    if (isWeeklyOffDate(dateKey, scheduleWeek, offWeekdays)) return 0;
    return scheduledShiftMinutes(scheduleWeek, dateKey);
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

function hoursToMinutes(hours) {
    return Math.max(0, Math.round((Number(hours) || 0) * 60));
}

/**
 * Hours from this day that already cover another day as comp off.
 * A whole-day placement takes the extra worked time, or the approved hours, whichever is larger.
 */
export function compOffMinutesTaken(record, uses = [], note = null, workedMinutes = 0, baselineMinutes = 0) {
    let minutes = 0;
    let whole = Boolean(String(record?.flexibleOtNextDayDate || '').trim())
        || Boolean(String(note?.givenTo || '').trim());
    (uses || []).forEach((use) => {
        const hours = Number(use?.hours) || 0;
        if (hours > 0) minutes += hoursToMinutes(hours);
        else whole = true;
    });
    if (whole) {
        const approved = hoursToMinutes(record?.flexibleOtApprovedHours);
        const extra = Math.max(0, (Number(workedMinutes) || 0) - (Number(baselineMinutes) || 0));
        minutes = Math.max(minutes, approved, extra);
        if (!(minutes > 0)) minutes = COMP_OFF_DAY_MINUTES;
    }
    return Math.min(Math.max(0, Number(workedMinutes) || 0), minutes);
}

/**
 * Minutes past the day length after comp-off hours are removed from worked time.
 * Returns 0 when the day is not overworked.
 */
export function overworkedMinutesForRecord(record, {
    staffType = 'office',
    scheduleWeek = null,
    holidayDates = null,
    offWeekdays = null,
    uses = [],
    note = null,
} = {}) {
    if (!record || !hasRealPunch(record)) return 0;
    const worked = recordWorkedMinutes(record);
    if (worked == null) return 0;
    const baseline = scheduledDayMinutes(record.date, { staffType, scheduleWeek, holidayDates, offWeekdays });
    const taken = compOffMinutesTaken(record, uses, note, worked, baseline);
    return Math.max(0, worked - taken - baseline);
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
    holidayDates = null,
    offWeekdays = null,
    notesByDate = null,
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

    const taken = leaveDatesTakenByOvertime(records, monthKey);
    return [...byDate.values()]
        .map((row) => {
            const overworkedMinutes = overworkedMinutesForRecord(row, {
                staffType,
                scheduleWeek,
                holidayDates,
                offWeekdays,
                uses: taken.get(row.date) || [],
                note: notesByDate?.[row.date] || null,
            });
            if (!(overworkedMinutes > 0)) return null;
            const workedMinutes = recordWorkedMinutes(row);
            const scheduledMinutes = scheduledDayMinutes(row.date, {
                staffType,
                scheduleWeek,
                holidayDates,
                offWeekdays,
            });
            return {
                id: String(row._id || row.date),
                date: row.date,
                timeIn: row.timeIn || '',
                timeOut: row.timeOut || '',
                timeOutDate: row.timeOutDate || '',
                workedMinutes,
                overworkedMinutes,
                overworkedHours: overworkedMinutes / 60,
                scheduledMinutes,
                rule: isSiteStaffType(staffType) ? 'site' : 'scheduled',
            };
        })
        .filter(Boolean)
        .sort((left, right) => String(right.date).localeCompare(String(left.date)));
}
