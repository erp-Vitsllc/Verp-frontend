/**
 * Notification clicks open the module pending work.
 * Task Manager copies stay in Task Manager only when the task has no module page.
 */

const MODULE_PENDING_PATH = {
    vehicle: '/HRM/Asset/Vehicle',
    fine: '/HRM/Fine',
    leave: '/HRM/Leave/annual-leave',
    attendance: '/HRM/Attendance',
    loan: '/HRM/LoanAndAdvance',
    reward: '/HRM/Reward',
    salary: '/HRM/Salary',
    utility: '/HRM/Asset/UtilityBills',
    tools: '/HRM/Asset',
    payment: '/Accounts/Payments',
    company: '/Company',
    employees: '/emp',
    inventory: '/inventory/item-master',
    bills: '/inventory/bills',
    workorder: '/production/work-order',
};

function parseMeta(extra3) {
    if (!extra3) return {};
    if (typeof extra3 === 'object') return extra3;
    try {
        const parsed = JSON.parse(String(extra3));
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

export function isTaskManagerHref(path = '') {
    const value = String(path || '').trim();
    return value === '/task-manager' || value.startsWith('/task-manager/') || value.startsWith('/task-manager?');
}

function firstModulePath(candidates = []) {
    for (const candidate of candidates) {
        const path = String(candidate || '').trim();
        if (path.startsWith('/') && !path.startsWith('//') && !isTaskManagerHref(path)) return path;
    }
    return '';
}

function inferModulePathFromType(type = '') {
    const low = String(type || '').trim().toLowerCase();
    if (!low) return '';
    if (low.includes('vehicle') || low.includes('fleet')) return MODULE_PENDING_PATH.vehicle;
    if (low.includes('fine')) return MODULE_PENDING_PATH.fine;
    if (low.includes('leave')) return MODULE_PENDING_PATH.leave;
    if (low.includes('attendance') || low.includes('hour approval') || low.includes('flexible ot')) {
        return MODULE_PENDING_PATH.attendance;
    }
    if (low.includes('loan') || low.includes('advance')) return MODULE_PENDING_PATH.loan;
    if (low.includes('reward')) return MODULE_PENDING_PATH.reward;
    if (low.includes('salary') || low.includes('payroll')) return MODULE_PENDING_PATH.salary;
    if (low.includes('utility')) return MODULE_PENDING_PATH.utility;
    if (low.includes('payment')) return MODULE_PENDING_PATH.payment;
    if (low.includes('company')) return MODULE_PENDING_PATH.company;
    if (low.includes('profile') || low.includes('probation') || low.includes('employee')) {
        return MODULE_PENDING_PATH.employees;
    }
    if (low.includes('inventory bill')) return MODULE_PENDING_PATH.bills;
    if (low.includes('purchase') || low.includes('stock')) return MODULE_PENDING_PATH.inventory;
    if (low.includes('work order')) return MODULE_PENDING_PATH.workorder;
    if (low.includes('asset') || low.includes('tool')) return MODULE_PENDING_PATH.tools;
    return '';
}

/** Pending section for a notification. Empty when the only destination would be Task Manager. */
export function notificationModulePendingPath(item = {}) {
    const raw = item?.raw && typeof item.raw === 'object' ? item.raw : item;
    const meta = parseMeta(raw?.extra3 || item?.extra3);
    const stored = firstModulePath([
        raw?.href,
        item?.href,
        meta.href,
        meta.path,
        meta.detailsPath,
        meta.taskPath,
    ]);
    if (stored) return stored;

    const moduleKey = String(meta.module || '').trim().toLowerCase();
    if (moduleKey && moduleKey !== 'general' && MODULE_PENDING_PATH[moduleKey]) {
        return MODULE_PENDING_PATH[moduleKey];
    }

    return inferModulePathFromType(raw?.type || raw?.requestType || item?.type || item?.requestType);
}

/** Prefer a real module path. Task Manager links are rewritten when a pending section exists. */
export function rewriteNotificationHref(path, item = {}) {
    const href = String(path || '').trim();
    if (!href) return '';
    if (!isTaskManagerHref(href)) return href;
    return notificationModulePendingPath(item) || '';
}

export function dropCoveredTaskManagerCopies(items = []) {
    const list = Array.isArray(items) ? items : [];
    const sourceIds = new Set(
        list
            .filter((item) => String(item?.requestType || item?.type || '').trim() !== 'Task Manager')
            .flatMap((item) => [
                String(item?.dashboardActionId || ''),
                String(item?.actionId || ''),
                String(item?.sourceDashboardActionId || ''),
            ])
            .filter(Boolean),
    );
    return list.filter((item) => {
        if (String(item?.requestType || item?.type || '').trim() !== 'Task Manager') return true;
        const meta = parseMeta(item?.extra3);
        const sourceId = String(item?.sourceDashboardActionId || meta.sourceDashboardActionId || '').trim();
        return !(sourceId && sourceIds.has(sourceId));
    });
}
