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

function lpoWorkflowRow(order) {
    const source = order?.lpoMom;
    if (!source?.taskName) return null;
    return {
        id: 'mom-lpo',
        taskName: String(source.taskName || ''),
        assigned: String(source.assigneeName || ''),
        completion: dateKey(source.completionDate),
        taskStatus: String(source.taskStatus || '').trim().toLowerCase(),
        pendingWith: String(source.pendingWithName || '').trim(),
    };
}

function taskRows(order) {
    const rows = order?.momPublishedReady
        ? savedTaskRows({ mom: order.momPublished })
        : momWasSubmitted(order?.momStatus) && order?.momReady
            ? savedTaskRows(order)
            : DEFAULT_MOM_TASKS.map((taskName, index) => ({
                id: `default-${index}`,
                taskName,
                assigned: '',
                completion: '',
            }));
    const lpo = lpoWorkflowRow(order);
    if (!lpo) return rows;
    return [lpo, ...rows.filter((row) => row.id !== 'mom-lpo')];
}

function momAssigned(order) {
    const manager = String(order?.projectManagerName || '').trim();
    if (order?.momStatus === 'approved') {
        return String(order?.momDecidedByName || manager);
    }
    return manager;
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

function revisionLabel(number) {
    const value = Number(number) || 1;
    return value <= 1 ? 'MOM' : `MOM ${value}`;
}

/** The MOM name the next submit will use. MOM 2 starts after the current MOM is approved. */
export function nextMomLabel(order) {
    const revisions = Array.isArray(order?.momRevisions) ? order.momRevisions : [];
    const latest = revisions[revisions.length - 1];
    if (order?.momStatus === 'approved' && (!latest || latest.status === 'approved')) {
        const number = revisions.reduce((max, row) => Math.max(max, Number(row?.number) || 0), 0);
        return revisionLabel(Math.max(number, 1) + 1);
    }
    if (latest && latest.status !== 'approved' && Number(latest.number) > 1) return revisionLabel(latest.number);
    return 'MOM';
}

function liveMomRows(order) {
    const live = new Map();
    for (const row of Array.isArray(order?.mom) ? order.mom : []) {
        const id = String(row?.id || '');
        if (id) live.set(id, row);
    }
    return live;
}

function revisionTaskRows(order, revision) {
    const live = liveMomRows(order);
    const rows = (Array.isArray(revision?.rows) ? revision.rows : []).map((row) => {
        const current = live.get(String(row?.id || ''));
        if (!current) return row;
        return {
            ...row,
            taskStatus: current.taskStatus || row.taskStatus,
            pendingWithName: current.pendingWithName || row.pendingWithName,
        };
    });
    return savedTaskRows({ mom: rows });
}

/** Dated MOM rows first, earliest completion date first. Rows with no date keep their order at the end. */
export function byCompletionDate(rows) {
    return rows
        .map((row, index) => ({ row, index }))
        .sort((left, right) => {
            const a = left.row.kind === 'header' ? '' : String(left.row.completion || '');
            const b = right.row.kind === 'header' ? '' : String(right.row.completion || '');
            if (a && b && a !== b) return a < b ? -1 : 1;
            if (a && !b) return -1;
            if (!a && b) return 1;
            return left.index - right.index;
        })
        .map((item) => item.row);
}

function pushTaskPoint(points, row, previous) {
    if (row.kind === 'header') {
        points.push({
            id: row.id,
            kind: 'header',
            taskName: row.taskName,
            completion: '',
            assigned: '',
            daysTaken: null,
        });
        return previous;
    }
    points.push({
        id: row.id,
        taskName: row.taskName,
        completion: row.completion,
        assigned: row.assigned,
        daysTaken: daysBetween(previous, row.completion),
        ...workflowStatus(row.taskStatus === 'completed', taskPendingOn(row)),
    });
    return row.completion || previous;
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
    const revisions = Array.isArray(order?.momRevisions) ? order.momRevisions : [];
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
    ];
    if (!revisions.length) {
        fixed.push({
            id: 'mom',
            taskName: 'MOM',
            completion: momEnd,
            assigned: momAssigned(order),
            ...workflowStatus(order?.momStatus === 'approved', momPendingOn),
        });
    }

    let previous = '';
    const points = fixed.map((point) => {
        const daysTaken = point.id === 'create'
            ? daysBetween(point.completion, point.completion)
            : daysBetween(previous, point.completion);
        if (point.completion) previous = point.completion;
        return { ...point, daysTaken };
    });

    const collected = [];
    if (revisions.length) {
        const manager = String(order?.projectManagerName || '').trim();
        revisions.forEach((revision, index) => {
            const number = Number(revision?.number) || index + 1;
            const status = String(revision?.status || '');
            const approved = status === 'approved';
            const pendingOn = status === 'pending'
                ? manager
                : status === 'rejected'
                    ? String(revision?.requestedByName || order?.momRequestedByName || '')
                    : '';
            const completion = approved ? dateKey(revision?.decidedAt) : '';
            points.push({
                id: number <= 1 ? 'mom' : `mom-${number}`,
                taskName: revisionLabel(number),
                completion,
                assigned: approved ? String(revision?.decidedByName || manager) : manager,
                daysTaken: daysBetween(previous, completion),
                ...workflowStatus(approved, pendingOn),
            });
            if (completion) previous = completion;
            let rows = revisionTaskRows(order, revision);
            if (index === 0) {
                const lpo = lpoWorkflowRow(order);
                if (lpo) rows = [lpo, ...rows.filter((row) => row.id !== 'mom-lpo')];
            }
            collected.push(...rows);
        });
    } else {
        collected.push(...taskRows(order));
    }

    for (const row of byCompletionDate(collected)) previous = pushTaskPoint(points, row, previous);
    return points;
}
