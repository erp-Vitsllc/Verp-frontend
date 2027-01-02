export function policyTaskType(value) {
    const text = String(value || '').trim();
    if (text === 'Work Flow Task') return 'Workflow Task';
    return text;
}

export function isAutoClosedTaskType(value) {
    const type = policyTaskType(value);
    return type === 'System Task' || type === 'Workflow Task' || type === 'Project Task';
}

export function taskAllowsManualClose(value) {
    return policyTaskType(value) === 'General Task';
}

export function taskAllowsDelete(value) {
    return policyTaskType(value) === 'General Task';
}

export function taskAllowsEdit(value) {
    return policyTaskType(value) === 'General Task';
}

export function taskAllowsManualReassign(value) {
    const type = policyTaskType(value);
    return type === 'System Task' || type === 'General Task';
}

export function taskAllowsDateChange(value) {
    const type = policyTaskType(value);
    return Boolean(type) && type !== 'System Task';
}

export function dueDatePassed(dueDate, today = new Date()) {
    if (!dueDate) return false;
    const due = dueDate instanceof Date ? dueDate : new Date(dueDate);
    if (Number.isNaN(due.getTime())) return false;
    const dueKey = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dubai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(due);
    const todayKey = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dubai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(today);
    return dueKey < todayKey;
}
