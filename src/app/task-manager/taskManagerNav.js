const TASK_NAV_KEY = 'verp_task_manager_nav';

function taskSequence(task) {
    const parts = String(task?.taskNumber || '').match(/\d+/g);
    if (!parts?.length) return 0;
    const year = Number(parts.length > 1 ? parts[parts.length - 2] : 0) || 0;
    const sequence = Number(parts[parts.length - 1]) || 0;
    return year * 1000000 + sequence;
}

function timeValue(value) {
    const time = new Date(value || 0).getTime();
    return Number.isNaN(time) ? 0 : time;
}

export function latestTaskFirst(left, right) {
    const timeGap = timeValue(right?.requestDate || right?.createdAt) - timeValue(left?.requestDate || left?.createdAt);
    if (timeGap) return timeGap;
    return taskSequence(right) - taskSequence(left);
}

export function taskNavRows(tasks) {
    const seen = new Set();
    const rows = [];
    (Array.isArray(tasks) ? tasks : []).forEach((task) => {
        const key = String(task?.actionId || '').trim();
        if (!key || seen.has(key)) return;
        seen.add(key);
        rows.push({
            key,
            number: String(task?.taskNumber || '').trim(),
        });
    });
    return rows;
}

function parseTaskNavOrder(raw) {
    try {
        const parsed = JSON.parse(raw || '[]');
        if (!Array.isArray(parsed)) return [];
        return parsed
            .map((item) => ({
                key: String(item?.key || '').trim(),
                number: String(item?.number || '').trim(),
            }))
            .filter((item) => item.key);
    } catch {
        return [];
    }
}

export function saveTaskNavOrder(tasks) {
    if (typeof window === 'undefined') return;
    const payload = JSON.stringify(taskNavRows(tasks));
    try {
        sessionStorage.setItem(TASK_NAV_KEY, payload);
    } catch {
        /* The details tab can still read the last list from local storage. */
    }
    try {
        localStorage.setItem(TASK_NAV_KEY, payload);
    } catch {
        /* Arrow navigation stays hidden when the list order cannot be stored. */
    }
}

export function readTaskNavOrder() {
    if (typeof window === 'undefined') return [];
    const sessionOrder = parseTaskNavOrder(sessionStorage.getItem(TASK_NAV_KEY));
    if (sessionOrder.length) return sessionOrder;
    return parseTaskNavOrder(localStorage.getItem(TASK_NAV_KEY));
}

export function taskNavIndex(order, taskKey, actionId) {
    const keys = [actionId, taskKey].map((value) => String(value || '').trim()).filter(Boolean);
    return (Array.isArray(order) ? order : []).findIndex((item) => keys.includes(item.key));
}
