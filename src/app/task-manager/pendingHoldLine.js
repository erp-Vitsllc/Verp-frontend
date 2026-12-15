import { taskWaitingOnRequester } from './taskInbox.js';
import { employeeListName, requesterEmployeeName } from './taskRolePeople.js';

const WAITING = new Set([
    'Pending',
    'Pending Due',
    'Pending Review',
    'In Progress',
    'Open',
    'On Hold',
    'Reopened',
    'Overdue',
]);

const APPROVAL_BY_KEY = {
    manager: 'Manager Approval',
    hr: 'HR Approval',
    accounts: 'Accounts Approval',
    admin: 'Admin Approval',
    reportee: 'Reportee Approval',
    assigned: 'Assignee',
    reassigned: 'Reassigned',
    leaveBalance: 'Leave Balance',
};

const ROLE_KEYS = new Set(['manager', 'hr', 'accounts', 'admin', 'reportee']);

export function isWaitingTaskStatus(status) {
    return WAITING.has(String(status || '').trim());
}

function approvalName(step, steps) {
    if (!step) return '';
    const titled = String(step.approvalTitle || '').trim();
    if (titled) return titled;
    if (APPROVAL_BY_KEY[step.key] && ROLE_KEYS.has(step.key)) return APPROVAL_BY_KEY[step.key];
    const samePerson = (Array.isArray(steps) ? steps : []).find((other) => (
        other
        && other !== step
        && other.personId
        && String(other.personId) === String(step.personId || '')
        && (other.approvalTitle || ROLE_KEYS.has(other.key))
    ));
    if (samePerson?.approvalTitle) return String(samePerson.approvalTitle).trim();
    if (samePerson && ROLE_KEYS.has(samePerson.key)) return APPROVAL_BY_KEY[samePerson.key];
    if (step.key === 'reassigned' || /^reassigned to\b/i.test(step.title || '')) return 'Reassigned';
    if (step.key === 'assigned' || /^assignee\b/i.test(step.title || '')) return 'Assignee';
    if (step.key === 'leaveBalance') return 'Leave Balance';
    if (step.key === 'reportee') return 'Reportee Approval';
    return '';
}

const SKIPPED = new Set(['done', 'created', 'leaveBalance']);

function isApprovalStep(step) {
    if (!step) return false;
    if (String(step.approvalTitle || '').trim()) return true;
    return ROLE_KEYS.has(step.key) || step.key === 'reportee';
}

/** People the task is still waiting on: the current holder, then later approvals. */
function waitingSteps(steps) {
    const list = Array.isArray(steps) ? steps : [];
    return list.filter((step) => {
        if (!step?.personName || SKIPPED.has(step.key)) return false;
        if (step.status === 'In Progress' || step.current) return true;
        return step.status === 'Not Started' && isApprovalStep(step);
    });
}

function lineFor(step, steps) {
    const name = String(step?.personName || '').trim();
    if (!name) return null;
    const approval = approvalName(step, steps);
    const short = employeeListName(name);
    return { approval, name, short, text: `Pending with ${short}` };
}

/**
 * Who an open task is waiting on.
 * Example: "Pending with Raseel M, Sara A".
 * A completed or closed task does not show this line.
 */
export function pendingHold({ status, steps, assigneeName, finished = false } = {}) {
    if (finished) return null;
    const label = String(status || '').trim();
    if (label === 'Closed' || label === 'Completed' || label === 'Approved' || label === 'Rejected' || label === 'Cancelled' || label === 'Dismissed') return null;
    if (!isWaitingTaskStatus(label)) return null;
    if (steps == null) return null;
    const lines = [];
    for (const step of waitingSteps(steps)) {
        const line = lineFor(step, steps);
        if (!line || lines.some((item) => item.text === line.text)) continue;
        lines.push(line);
    }
    if (!lines.length) {
        const name = String(assigneeName || '').trim();
        if (!name) return null;
        const short = employeeListName(name);
        lines.push({ approval: '', name, short, text: `Pending with ${short}` });
    }
    const names = [];
    lines.forEach((line) => {
        const short = line.short || employeeListName(line.name);
        if (short && !names.includes(short)) names.push(short);
    });
    return { lines, approval: lines[0].approval, name: lines[0].name, text: `Pending with ${names.join(', ')}` };
}

/** Assignee or reassignee already sent a general task back. The requester has to approve it. */
function awaitingRequesterReview(task) {
    const shown = String(task?.displayStatus || '').trim();
    const stored = String(task?.status || '').trim();
    return Boolean(task?.reviewPending) || shown === 'Pending Review' || stored === 'Pending Review';
}

/**
 * Status while a completion is waiting for the requester or the assignee to accept it.
 * A general-task review names the requester, even when the completion flag is also set.
 * A reassignment completion names the original assignee. The requester sees a completed line.
 * Everyone else sees only who it is waiting for.
 */
export function completionApprovalStatus(task, viewerIsRequester) {
    if (!task) return null;
    const raw = String(task.displayStatus || task.status || '').trim();
    const finished = Boolean(task.closeScheduled)
        || raw === 'Completed'
        || raw === 'Closed'
        || raw === 'Approved'
        || raw === 'Rejected'
        || raw === 'Cancelled'
        || raw === 'Dismissed'
        || task.status === 'Completed'
        || task.status === 'Cancelled'
        || task.status === 'Rejected';
    if (finished) return null;
    const review = awaitingRequesterReview(task);
    const completion = Boolean(task.completionPending);
    if (!review && !completion) return null;
    const rawName = review
        ? requesterEmployeeName(task)
        : (task.originalAssigneeName || task.mainAssigneeName || task.assigneeName || '');
    const name = employeeListName(rawName);
    if (viewerIsRequester) {
        return {
            tone: 'completed',
            text: name ? `Completed, waiting for ${name}` : 'Completed, waiting for approval',
        };
    }
    return {
        tone: 'waiting',
        text: name ? `Waiting for ${name}` : 'Waiting for approval',
    };
}

function terminalListStatus(value) {
    const status = String(value || '').trim();
    if (status === 'Rejected') return 'Rejected';
    if (status === 'Dismissed' || status === 'Cancelled') return 'Cancelled';
    if (status === 'Closed' || status === 'Completed' || status === 'Approved') return 'Completed';
    return '';
}

/** The status word the task list shows when it is not naming who the task is waiting on. */
export function listStatus(task) {
    const display = String(task?.displayStatus || '').trim();
    const stored = String(task?.status || '').trim();
    const terminal = terminalListStatus(stored) || terminalListStatus(display);
    if (terminal) return terminal;
    const status = display || stored;
    if (status === 'Pending Due' || status === 'Overdue') return 'Overdue';
    if (status === 'Pending' || status === 'In Progress' || status === 'On Hold') return 'Pending';
    return status || 'Pending';
}

const OPEN_LIST_STATUSES = new Set([
    'Pending',
    'Overdue',
    'Open',
    'Pending Review',
    'Reopened',
    'On Hold',
    'In Progress',
    'Pending Due',
]);

/** Pending shows open work only. Completed, Rejected, and Cancelled stay on their own choice. */
export function matchesStatusFilter(task, selected) {
    const choice = String(selected || 'All Status').trim() || 'All Status';
    if (choice === 'All Status') return true;
    const shown = listStatus(task);
    if (choice === 'Pending') return OPEN_LIST_STATUSES.has(shown);
    if (choice === 'Completed') return shown === 'Completed';
    if (choice === 'Rejected') return shown === 'Rejected';
    return shown === choice;
}

/** Badge text and colour key shared by the task list and the task details page. */
export function taskStatusPresentation(task, viewerIsRequester) {
    const approval = completionApprovalStatus(task, viewerIsRequester);
    const badge = listStatus(task);
    const waiting = taskWaitingText(task);
    return {
        text: approval?.text || waiting?.text || badge,
        tone: approval?.tone === 'completed' ? 'Completed' : approval?.tone === 'waiting' ? 'Pending' : badge,
    };
}

/** Same waiting sentence for the task list and the task details. */
export function taskWaitingText(task, steps) {
    if (!task) return null;
    const raw = String(task.displayStatus || task.status || '').trim();
    const shown = raw === 'Closed' || raw === 'Completed' ? 'Completed' : raw;
    const finished = Boolean(task.closeScheduled)
        || shown === 'Completed'
        || shown === 'Rejected'
        || shown === 'Cancelled'
        || shown === 'Dismissed'
        || task.status === 'Completed'
        || task.status === 'Cancelled'
        || task.status === 'Rejected';
    if (!finished && task.reviewAccepted && (task.taskCategory === 'General Task' || task.taskCategory === 'Project Task')) {
        const name = employeeListName(requesterEmployeeName(task));
        return {
            approval: '',
            name,
            lines: [],
            text: name ? `Pending with ${name}` : 'Pending with requester',
        };
    }
    if (!finished && taskWaitingOnRequester(task)) {
        const name = employeeListName(requesterEmployeeName(task));
        return {
            approval: '',
            name,
            lines: [],
            text: name ? `Waiting for ${name}` : 'Waiting for requester',
        };
    }
    const source = Array.isArray(steps) ? steps : task.holdSteps;
    const assigneeName = task.completionPending
        ? (task.originalAssigneeName || task.mainAssigneeName || task.assigneeName || '')
        : task.reviewPending
            ? (task.requesterName || task.assigneeName || '')
            : (task.reassignedAssigneeName || task.assigneeName || '');
    return pendingHold({
        status: shown || 'Pending',
        steps: Array.isArray(source) ? source : [],
        assigneeName,
        finished,
    });
}
