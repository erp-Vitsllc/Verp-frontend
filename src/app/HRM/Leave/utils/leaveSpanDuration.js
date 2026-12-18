/** Inclusive day count from start through end. 12 Jan through 9 Feb is every date in that span. */
export function inclusiveLeaveDays(fromKey, toKey) {
    const from = String(fromKey || '').trim().slice(0, 10);
    const to = String(toKey || '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) return 0;
    const [fromYear, fromMonth, fromDay] = from.split('-').map(Number);
    const [toYear, toMonth, toDay] = to.split('-').map(Number);
    const ms = Date.UTC(toYear, toMonth - 1, toDay) - Date.UTC(fromYear, fromMonth - 1, fromDay);
    const days = Math.round(ms / 86400000) + 1;
    return days > 0 ? days : 0;
}

function overlapDays(fromKey, toKey, windowFrom, windowTo) {
    let from = String(fromKey || '').trim().slice(0, 10);
    let to = String(toKey || from).trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return 0;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) to = from;
    const start = String(windowFrom || '').trim().slice(0, 10);
    const end = String(windowTo || '').trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(start) && to < start) return 0;
    if (/^\d{4}-\d{2}-\d{2}$/.test(end) && from > end) return 0;
    if (/^\d{4}-\d{2}-\d{2}$/.test(start) && from < start) from = start;
    if (/^\d{4}-\d{2}-\d{2}$/.test(end) && to > end) to = end;
    return inclusiveLeaveDays(from, to);
}

function dayWeight(row, authorized) {
    const part = String(row?.leaveRequestDayPart || '');
    const fraction = part === 'half' ? 0.5 : part === 'quarter' ? 0.25 : 1;
    const doubled = authorized && Number(row?.leaveDeductionTimes) === 2 ? 2 : 1;
    return fraction * doubled;
}

/**
 * Leave days in one request. Uses the start-to-end span, limited to the
 * selected period, so a 15-day request counts as 15 even when only some of
 * those days have already passed.
 */
export function leaveGroupDayCount(rows, { authorized = false, from = '', to = '' } = {}) {
    const list = Array.isArray(rows) ? rows : [];
    if (!list.length) return 0;
    const partial = list.some((row) => {
        const part = String(row?.leaveRequestDayPart || '');
        return part === 'half' || part === 'quarter';
    });
    if (partial) {
        const seen = new Set();
        let total = 0;
        for (const row of list) {
            const date = String(row?.date || row?.leaveRequestFromDate || '').slice(0, 10);
            if (date && seen.has(date)) continue;
            if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
                if (/^\d{4}-\d{2}-\d{2}$/.test(from) && date < from) continue;
                if (/^\d{4}-\d{2}-\d{2}$/.test(to) && date > to) continue;
                seen.add(date);
            }
            total += dayWeight(row, authorized);
        }
        return Math.round(total * 100) / 100;
    }
    let span = 0;
    const dates = new Set();
    let doubled = false;
    for (const row of list) {
        const start = row?.leaveRequestFromDate || row?.date;
        const end = row?.leaveRequestToDate || row?.date || start;
        span = Math.max(span, overlapDays(start, end, from, to));
        const date = String(row?.date || '').slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(date) && (!from || date >= from) && (!to || date <= to)) {
            dates.add(date);
        }
        if (authorized && Number(row?.leaveDeductionTimes) === 2) doubled = true;
    }
    const days = Math.max(span, dates.size);
    return doubled ? days * 2 : days;
}

/**
 * Requested and approved are the full leave span inside the selected period.
 * Used is only the days already taken. Pass `usedThrough` (yesterday for the
 * current month) so a future approved day stays approved and is not used.
 */
export function tallyLeaveDays(records, key, window = {}) {
    const requestGroups = new Map();
    const usedGroups = new Map();
    for (const row of records || []) {
        const status = String(row?.statusKey || '');
        const requestedKey = String(row?.requestedStatusKey || '');
        const previous = String(row?.previousStatusKey || '');
        const decision = String(row?.leaveRequestStatus || '').toLowerCase();
        const compOffDay = isCompOffPlacement(row);
        if (compOffDay && key !== 'compoff_leave') continue;
        const countsAsUsed =
            decision !== 'rejected' &&
            (status === key || requestedKey === key || previous === key);
        const isRequest = Boolean(decision) && (requestedKey === key || status === key);
        const isDirect = !decision && status === key;
        const id = String(row?.leaveRequestGroupId || `${row?.date || ''}-${key}`);
        if (countsAsUsed) {
            const bucket = usedGroups.get(id) || [];
            bucket.push(row);
            usedGroups.set(id, bucket);
        }
        if (!isRequest && !isDirect) continue;
        const prev = requestGroups.get(id) || { rows: [], status: isDirect ? 'direct' : decision };
        prev.rows.push(row);
        if (decision === 'pending') prev.status = 'pending';
        else if (prev.status !== 'pending') prev.status = isDirect ? 'direct' : decision || prev.status;
        requestGroups.set(id, prev);
    }
    const authorized = key === 'authorized_leave';
    const options = { authorized, from: window.from || '', to: window.to || '' };
    let requested = 0;
    let approved = 0;
    let pending = 0;
    for (const group of requestGroups.values()) {
        if (group.status === 'rejected') continue;
        const days = leaveGroupDayCount(group.rows, options);
        requested += days;
        if (group.status === 'approved' || group.status === 'direct') approved += days;
        if (group.status === 'pending') pending += days;
    }
    const hasUsedCutoff = Object.prototype.hasOwnProperty.call(window, 'usedThrough');
    const usedTo = hasUsedCutoff ? String(window.usedThrough || '') : options.to;
    let used = 0;
    if (usedTo) {
        const usedOptions = { authorized, from: options.from, to: usedTo };
        for (const rows of usedGroups.values()) {
            used += leaveGroupDayCount(rows, usedOptions);
        }
    }
    const round = (value) => Math.round((Number(value) || 0) * 100) / 100;
    return {
        requested: round(requested),
        approved: round(approved),
        used: round(used),
        pending: round(pending),
    };
}

const EMPLOYEE_LEAVE_KEYS = new Set([
    'on_leave',
    'sick_leave',
    'authorized_leave',
    'unauthorized_leave',
    'compoff_leave',
]);

const EMPLOYEE_LEAVE_LABELS = {
    on_leave: 'Annual Leave',
    sick_leave: 'Sick Leave',
    authorized_leave: 'Authorize Leave',
    unauthorized_leave: 'Unauthorized Leave',
    compoff_leave: 'Comp Off Leave',
};

/** Overtime placed on this day. It is comp off, not a second leave on top of authorized leave. */
function isCompOffPlacement(row) {
    if (String(row?.statusKey || '') === 'compoff_leave') return true;
    if (String(row?.flexibleFromOtDate || '').trim()) return true;
    const timeIn = String(row?.timeIn || '').trim();
    const timeOut = String(row?.timeOut || '').trim();
    return timeIn === 'OT' && timeOut === 'OT';
}

function dateKeyOnly(value) {
    const raw = String(value || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    const time = new Date(raw).getTime();
    if (!raw || Number.isNaN(time)) return '';
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dubai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date(time));
}

function shiftDateKey(dateKey, days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) return '';
    const [year, month, day] = dateKey.split('-').map(Number);
    const next = new Date(Date.UTC(year, month - 1, day + Number(days || 0)));
    return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
}

function splitTakenDays(from, to, yesterday, part) {
    const fraction = part === 'half' ? 0.5 : part === 'quarter' ? 0.25 : 1;
    const span = inclusiveLeaveDays(from, to);
    const daysTaken = Math.round(span * fraction * 100) / 100;
    if (!daysTaken) return { daysTaken: 0, used: 0, unused: 0 };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(yesterday) || to <= yesterday) {
        return { daysTaken, used: daysTaken, unused: 0 };
    }
    if (from > yesterday) return { daysTaken, used: 0, unused: daysTaken };
    const usedDays = inclusiveLeaveDays(from, yesterday);
    const used = Math.round(usedDays * fraction * 100) / 100;
    return { daysTaken, used, unused: Math.round((daysTaken - used) * 100) / 100 };
}

/** One row per leave request: applied date, the date span, and how many days are used or still ahead. */
export function buildEmployeeLeaveRows(records, { todayKey = '' } = {}) {
    const yesterday = shiftDateKey(todayKey, -1);
    const groups = new Map();
    for (const row of records || []) {
        const decision = String(row?.leaveRequestStatus || '').toLowerCase();
        if (decision === 'rejected') continue;
        const status = String(row?.statusKey || '');
        const requested = String(row?.requestedStatusKey || '');
        const compOffDay = isCompOffPlacement(row);
        const key = compOffDay
            ? 'compoff_leave'
            : EMPLOYEE_LEAVE_KEYS.has(status)
              ? status
              : decision && EMPLOYEE_LEAVE_KEYS.has(requested)
                ? requested
                : '';
        if (!key) continue;
        const date = dateKeyOnly(row?.date);
        const from = dateKeyOnly(row?.leaveRequestFromDate || date);
        const to = dateKeyOnly(row?.leaveRequestToDate || date || from);
        if (!from || !to) continue;
        const groupId = String(row?.leaveRequestGroupId || '').trim();
        const singleDay = from === to;
        const id = compOffDay && singleDay
            ? `${from}|compoff_leave`
            : groupId || (from !== to ? `${from}|${to}|${key}` : `${date || from}|${key}`);
        const appliedAt = row?.leaveRequestedAt || row?.createdAt || '';
        const prev = groups.get(id) || {
            id,
            statusKey: key,
            groupId,
            from,
            to,
            appliedAt: '',
            part: '',
        };
        if (from < prev.from) prev.from = from;
        if (to > prev.to) prev.to = to;
        const part = String(row?.leaveRequestDayPart || '');
        if (part === 'half' || part === 'quarter') prev.part = part;
        const appliedKey = dateKeyOnly(appliedAt);
        const currentApplied = dateKeyOnly(prev.appliedAt);
        if (appliedKey && (!currentApplied || appliedKey < currentApplied)) prev.appliedAt = appliedAt;
        groups.set(id, prev);
    }
    return [...groups.values()]
        .map((group) => {
            const counts = splitTakenDays(group.from, group.to, yesterday, group.part);
            return {
                id: group.id,
                leaveType: EMPLOYEE_LEAVE_LABELS[group.statusKey] || 'Leave',
                statusKey: group.statusKey,
                groupId: group.groupId,
                appliedKey: dateKeyOnly(group.appliedAt),
                fromKey: group.from,
                toKey: group.to,
                ...counts,
            };
        })
        .sort((left, right) => String(right.fromKey).localeCompare(String(left.fromKey)));
}

/** Leave duration for a request: half and quarter days stay fractional, otherwise the start-to-end count. */
export function leaveDurationLabel({ startDateKey = '', endDateKey = '', endDate = '' } = {}) {
    const endLabel = String(endDate || '').trim();
    if (/^quarter day/i.test(endLabel)) return '0.25 day';
    if (/^half day/i.test(endLabel)) return '0.5 day';
    const days = inclusiveLeaveDays(startDateKey, endDateKey);
    if (!days) return '';
    return days === 1 ? '1 day' : `${days} days`;
}
