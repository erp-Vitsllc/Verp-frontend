import { DEFAULT_MOM_TASKS } from './momTasks.js';

export function dateKey(value) {
    const key = String(value || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : '';
}

/** Calendar days from a point's start to its end. Same day is 0. */
export function daysBetween(start, end) {
    if (!start || !end) return null;
    const from = Date.parse(`${start}T00:00:00Z`);
    const to = Date.parse(`${end}T00:00:00Z`);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return null;
    return Math.round((to - from) / 86400000);
}

function savedTaskRows(order) {
    return (Array.isArray(order?.mom) ? order.mom : []).map((row, index) => {
        if (String(row?.kind || '') === 'header') {
            return {
                id: String(row?.id || `header-${index}`),
                kind: 'header',
                taskName: String(row?.title || ''),
            };
        }
        return {
            id: String(row?.id || `row-${index}`),
            taskName: String(row?.taskName || ''),
            assigned: String(row?.assigneeName || ''),
            completion: dateKey(row?.completionDate),
            taskStatus: String(row?.taskStatus || '').trim().toLowerCase(),
            pendingWith: String(row?.pendingWithName || '').trim(),
        };
    });
}

function momWasSubmitted(status) {
    return status === 'pending' || status === 'approved' || status === 'rejected';
}

function taskRows(order) {
    if (order?.momPublishedReady) return savedTaskRows({ mom: order.momPublished });
    if (momWasSubmitted(order?.momStatus) && order?.momReady) return savedTaskRows(order);
    return DEFAULT_MOM_TASKS.map((taskName, index) => ({
        id: `default-${index}`,
        taskName,
        assigned: '',
        completion: '',
    }));
}

function momAssigned(order) {
    if (order?.momStatus === 'approved') {
        return String(order?.momDecidedByName || order?.projectManagerName || '');
    }
    if (order?.momStatus === 'pending' || order?.momStatus === 'rejected') {
        return String(order?.projectManagerName || '');
    }
    return '';
}

function named(value) {
    const text = String(value || '').trim();
    if (!text || text.toLowerCase() === 'completed') return '';
    return text;
}

/** Completed, or Pending on the person who still has the point. */
export function workflowStatus(completed, pendingOn) {
    if (completed) return { completed: true, statusLabel: 'Completed' };
    const name = named(pendingOn);
    return {
        completed: false,
        statusLabel: name ? `Pending on ${name}` : 'Pending',
    };
}

function taskPendingOn(row) {
    if (row.taskStatus === 'pending') return named(row.pendingWith) || named(row.assigned);
    return named(row.assigned);
}

/**
 * Workflow points in order: WO creation, sales kick off, MOM, then the MOM tasks.
 * Days taken is the gap from the previous point's completion to this completion.
 */
export function workflowPoints(order) {
    const created = dateKey(order?.createdOn || order?.createdAt);
    const kick = order?.salesKickOff || {};
    const kickEnd = kick.status === 'completed' ? dateKey(kick.completedAt) : '';
    const momEnd = order?.momStatus === 'approved' ? dateKey(order?.momDecidedAt) : '';
    const momPendingOn = order?.momStatus === 'pending'
        ? String(order?.projectManagerName || '')
        : order?.momStatus === 'rejected'
            ? String(order?.momRequestedByName || '')
            : '';
    const fixed = [
        {
            id: 'create',
            taskName: 'WO creation',
            completion: created,
            assigned: String(order?.createdByName || ''),
            ...workflowStatus(Boolean(created), ''),
        },
        {
            id: 'sales',
            taskName: 'Sales kick off',
            completion: kickEnd,
            assigned: String(kick.pendingWith || ''),
            ...workflowStatus(kick.status === 'completed', kick.pendingWith),
        },
        {
            id: 'mom',
            taskName: 'MOM',
            completion: momEnd,
            assigned: momAssigned(order),
            ...workflowStatus(order?.momStatus === 'approved', momPendingOn),
        },
    ];

    let previous = '';
    const points = fixed.map((point) => {
        const daysTaken = point.id === 'create'
            ? daysBetween(point.completion, point.completion)
            : daysBetween(previous, point.completion);
        if (point.completion) previous = point.completion;
        return { ...point, daysTaken };
    });

    for (const row of taskRows(order)) {
        if (row.kind === 'header') {
            points.push({
                id: row.id,
                kind: 'header',
                taskName: row.taskName,
                completion: '',
                assigned: '',
                daysTaken: null,
            });
            continue;
        }
        points.push({
            id: row.id,
            taskName: row.taskName,
            completion: row.completion,
            assigned: row.assigned,
            daysTaken: daysBetween(previous, row.completion),
            ...workflowStatus(row.taskStatus === 'completed', taskPendingOn(row)),
        });
        if (row.completion) previous = row.completion;
    }
    return points;
}
