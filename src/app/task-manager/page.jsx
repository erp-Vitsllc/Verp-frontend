'use client';

import { Fragment, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter, useSearchParams } from 'next/navigation';
import {
    ArrowDown,
    ArrowUp,
    ChevronDown,
    ChevronRight,
    ChevronUp,
    ClipboardList,
    Briefcase,
    Flag,
    Hourglass,
    Layers,
    LayoutGrid,
    List,
    MoreHorizontal,
    Plus,
    Search,
    Send,
} from 'lucide-react';
import CreateTaskModal from '@/app/task-manager/CreateTaskModal';
import TaskBoardView from '@/app/task-manager/TaskBoardView';
import ListTableRowLink from '@/components/ListTableRowLink';
import Sidebar from '@/components/Sidebar';
import Navbar from '@/components/Navbar';
import PermissionGuard from '@/components/PermissionGuard';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { formatCommandCenterNotificationMessage } from '@/utils/dashboardCommandCenterInbox';
import { taskNameLines } from '@/app/task-manager/taskNameLines';
import { clusterWorkOrderTasks, listedTaskNumber, paginateWorkOrderBlocks, taskNameWithChecklistSection, tasksInBlocks, workOrderDisplayNumbers, workOrderPendingTitle } from '@/app/task-manager/workOrderTaskLabel';
import { completionApprovalStatus, listStatus, matchesStatusFilter, taskStatusPresentation } from '@/app/task-manager/pendingHoldLine';
import { finishedWorkRoles, openTaskTabs, pinnedAssignee, taskHasReassignee, taskWaitingOnRequester, viewerIsCurrentHolder, viewerRequestedTask } from '@/app/task-manager/taskInbox';
import { toNextImageProfileSrc } from '@/utils/employeeProfileImage';
import { basePersonName, employeeListName, listedTaskNameLines, personKey, requesterEmployeeName, taskRolePeople } from '@/app/task-manager/taskRolePeople';
import { usePersistListReturnState } from '@/hooks/usePersistListReturnState';
import { buildListReturnHref } from '@/utils/listReturnNavigation';
import { deletedTaskToastDescription, refreshAfterTaskDelete } from '@/app/task-manager/refreshAfterTaskDelete';
import { isSystemSuperUser } from '@/utils/permissions';
import {
    canViewTaskFolder,
    firstAllowedTaskFolderHref,
    taskFolderForView,
} from '@/app/task-manager/taskManagerAccess';

const PAGE_SIZE_OPTIONS = [
    { id: '10', label: '10' },
    { id: '50', label: '50' },
    { id: '100', label: '100' },
    { id: 'all', label: 'All' },
];
const SCOPES = ['My Task', 'All Task'];
const TASK_BOARDS = [
    { id: 'mine', label: 'My Open Task' },
    { id: 'today', label: 'Due Today' },
    { id: 'overdue', label: 'Over Due' },
    { id: 'review', label: 'Awaiting Approval' },
    { id: 'completed', label: 'Completed Task' },
    { id: 'all', label: 'All Task' },
    { id: 'group', label: 'Group Task' },
    { id: 'allcompleted', label: 'Completed Tasks' },
    { id: 'cancelled', label: 'Cancelled Task' },
    { id: 'requests', label: 'Created by Me' },
    { id: 'reassigned', label: 'Reassigned Tasks' },
    { id: 'acceptance', label: 'Pending Acceptance' },
];
const ALL_USER_BOARDS = ['all', 'group', 'allcompleted', 'cancelled'];
const CLOSED_BOARDS = ['completed', 'allcompleted', 'cancelled'];
const DATE_RANGES = [
    { id: 'all', label: 'All Days' },
    { id: 'today', label: 'Today' },
    { id: 'prevDay', label: 'Prev Day' },
    { id: 'thisMonth', label: 'This Month' },
    { id: 'prevMonth', label: 'Prev Month' },
    { id: 'thisYear', label: 'This Year' },
    { id: 'prevYear', label: 'Prev Year' },
    { id: 'custom', label: 'Custom' },
];
const TYPE_FILTERS = ['All Types', 'System Task', 'Workflow Task', 'General Task', 'Project Task'];
const STATE_FILTERS = [
    { id: 'open', label: 'Open' },
    { id: 'closed', label: 'Closed' },
];
const STATUSES = [
    { value: 'All Status', label: 'All Status' },
    { value: 'Pending', label: 'Pending' },
    { value: 'Completed', label: 'Completed' },
    { value: 'Rejected', label: 'Rejected' },
];
const PRIORITIES = ['All Priority', 'High', 'Medium', 'Low'];

const AVATAR_COLORS = ['#3B82F6', '#8B5CF6', '#F59E0B', '#10B981', '#EF4444', '#0EA5E9', '#EC4899'];

const PENDING_STYLE = 'bg-yellow-100 text-yellow-800';

const STATUS_STYLE = {
    Pending: PENDING_STYLE,
    Open: PENDING_STYLE,
    'Pending Review': PENDING_STYLE,
    'Pending Due': PENDING_STYLE,
    Overdue: PENDING_STYLE,
    'In Progress': PENDING_STYLE,
    Reopened: PENDING_STYLE,
    'On Hold': PENDING_STYLE,
    Completed: 'bg-emerald-50 text-emerald-600',
    Closed: 'bg-emerald-50 text-emerald-700',
    Cancelled: 'bg-slate-100 text-slate-500',
    Rejected: 'bg-rose-50 text-rose-600',
    Dismissed: 'bg-slate-100 text-slate-500',
};

const PRIORITY_STYLE = {
    High: 'bg-rose-50 text-rose-600',
    Medium: 'bg-amber-50 text-amber-600',
    Low: 'bg-emerald-50 text-emerald-600',
};

const TYPE_STYLE = {
    'System Task': 'bg-sky-50 text-sky-700',
    'Workflow Task': 'bg-violet-50 text-violet-700',
    'Work Flow Task': 'bg-violet-50 text-violet-700',
    'General Task': 'bg-orange-50 text-orange-700',
    'Project Task': 'bg-indigo-50 text-indigo-700',
};

function displayTaskType(value) {
    return value === 'Work Flow Task' ? 'Workflow Task' : value || '';
}

function readViewer() {
    if (typeof window === 'undefined') return null;
    try {
        const raw = localStorage.getItem('user') || localStorage.getItem('employeeUser');
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

function isOpenPending(shown) {
    return shown === 'Pending' || shown === 'Overdue' || shown === 'Open' || shown === 'Pending Review' || shown === 'Reopened';
}

/** Finished work: completed, rejected, or cancelled. Pending approval stays open. */
function taskIsClosedState(task) {
    if (task?.reviewPending) return false;
    const shown = listStatus(task);
    return shown === 'Completed' || shown === 'Closed' || shown === 'Rejected' || shown === 'Cancelled';
}

function taskIsOpenState(task) {
    return !taskIsClosedState(task);
}

/** Work-order tasks only. Bills and every other kind stay on the other tabs. */
function isProjectTask(task) {
    const requestType = String(task?.requestType || '').trim();
    if (requestType === 'Inventory Bill Draft') return false;
    if (/^Work Order\b/i.test(requestType)) return true;
    return Boolean(String(task?.workOrderNo || '').trim());
}

/** Pending work-order work, a step waiting on someone, or finished work-order work. */
function projectTaskBucket(task) {
    if (!isProjectTask(task)) return '';
    if (taskIsClosedState(task)) return 'completed';
    if (task?.reviewPending || task?.completionPending || listStatus(task) === 'Pending Review') return 'approval';
    const note = `${task?.extra2 || ''} ${task?.description || ''} ${task?.taskName || ''}`.toLowerCase();
    if (/for your approval|waiting for your approval/.test(note)) return 'approval';
    const requestType = String(task?.requestType || '');
    if (requestType === 'Work Order LPO Approval') return 'approval';
    if (requestType === 'Work Order Actual BOQ' && !/\bdraft\b/.test(note)) return 'approval';
    if (requestType === 'Work Order Actual BOQ Update' && !/\bdraft\b/.test(note)) return 'approval';
    if (requestType === 'Work Order MOM') return 'approval';
    if (/^Work Order MR(?: \d+)?$/.test(requestType) && !/\bdraft\b/.test(note)) return 'approval';
    return 'pending';
}

const PROJECT_BUCKETS = [
    { id: 'pending', label: 'Pending', wrap: 'bg-amber-50 text-amber-800', ring: 'ring-amber-400' },
    { id: 'approval', label: 'Waiting for approval', wrap: 'bg-indigo-50 text-indigo-800', ring: 'ring-indigo-400' },
    { id: 'completed', label: 'Completed', wrap: 'bg-emerald-50 text-emerald-800', ring: 'ring-emerald-400' },
];

function paramValue(params, key, fallback = '') {
    const value = params.get(key);
    if (value == null || value === 'null' || value === 'undefined') return fallback;
    return value;
}

function oneOf(value, allowed, fallback) {
    return allowed.includes(value) ? value : fallback;
}

function statusValue(value, fallback = 'Pending') {
    if (value === 'Overdue') return 'Overdue';
    return STATUSES.some((item) => item.value === value) ? value : fallback;
}

function readTaskListFilters(params) {
    const page = parseInt(paramValue(params, 'page', '1'), 10);
    const size = paramValue(params, 'size', '10');
    const boardIds = TASK_BOARDS.map((item) => item.id);
    const rawBoard = paramValue(params, 'board', '');
    const boardParam = rawBoard === 'acceptance' ? 'review' : rawBoard === 'requests' ? 'mine' : rawBoard;
    const board = boardIds.includes(boardParam)
        ? boardParam
        : paramValue(params, 'scope', '') === 'All Task'
            ? 'all'
            : 'mine';
    const typeFilter = oneOf(paramValue(params, 'type', 'All Types'), TYPE_FILTERS, 'All Types');
    const defaultScope = typeFilter === 'Project Task' || ALL_USER_BOARDS.includes(board) ? 'All Task' : 'My Task';
    const defaultStatus = typeFilter === 'Project Task' ? 'All Status' : 'Pending';
    const stateFallback = typeFilter === 'Project Task'
        ? 'all'
        : (CLOSED_BOARDS.includes(board) ? 'closed' : 'open');
    return {
        board,
        stateFilter: oneOf(paramValue(params, 'state', stateFallback), ['open', 'closed', 'all'], stateFallback),
        scope: oneOf(paramValue(params, 'scope', defaultScope), SCOPES, defaultScope),
        typeFilter,
        query: paramValue(params, 'q'),
        requesterQuery: personKey(paramValue(params, 'requester')),
        assigneeQuery: personKey(paramValue(params, 'assignee')),
        datePreset: oneOf(paramValue(params, 'date', 'all'), DATE_RANGES.map((item) => item.id), 'all'),
        fromDate: paramValue(params, 'from'),
        toDate: paramValue(params, 'to'),
        status: statusValue(paramValue(params, 'status', defaultStatus), defaultStatus),
        priority: oneOf(paramValue(params, 'priority', 'All Priority'), PRIORITIES, 'All Priority'),
        projectBucket: oneOf(paramValue(params, 'project', ''), ['', 'pending', 'approval', 'completed'], ''),
        page: Number.isFinite(page) && page > 0 ? page : 1,
        pageSizeChoice: oneOf(size, PAGE_SIZE_OPTIONS.map((item) => item.id), '10'),
        view: paramValue(params, 'view', '') === 'board' ? 'board' : 'list',
    };
}

function taskManagerListHref({ board = 'mine', type = '', project = '', priority = '', view = '' } = {}) {
    const params = new URLSearchParams();
    if (type === 'Project Task') {
        params.set('board', 'all');
        params.set('type', 'Project Task');
        if (project) params.set('project', project);
    } else {
        if (board && board !== 'mine') params.set('board', board);
        if (type && type !== 'All Types') {
            params.set('board', board === 'mine' ? 'all' : (board || 'all'));
            params.set('type', type);
        }
    }
    if (priority && priority !== 'All Priority') params.set('priority', priority);
    if (view === 'board') params.set('view', 'board');
    const query = params.toString();
    return query ? `/task-manager?${query}` : '/task-manager';
}

function taskDetailsHref(task, tab) {
    const query = new URLSearchParams();
    if (task?.taskNumber) query.set('no', task.taskNumber);
    if (task?.displayTaskNumber) query.set('label', task.displayTaskNumber);
    if (tab) query.set('tab', tab);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return `/task-manager/${encodeURIComponent(task.actionId)}${suffix}`;
}

function taskIsMine(task, viewer) {
    if (task?.reviewPending || task?.completionPending) {
        return openTaskTabs(task, tabRole(task, viewer)).mine;
    }
    if (taskWaitingOnRequester(task)) return false;
    // The stored mine flag is true for both people on a reassigned task. Only the reassignee still has the work.
    if (taskHasReassignee(task)) return viewerIsReassignedHolder(task, viewer);
    if (typeof task?.mine === 'boolean') return task.mine;
    return isMyTask(task, viewer);
}

function viewerNameHits(names, value) {
    const raw = String(value || '').trim().toLowerCase();
    if (!raw) return false;
    if (names.includes(raw)) return true;
    const base = basePersonName(value).toLowerCase();
    if (base && names.includes(base)) return true;
    const listed = employeeListName(value).toLowerCase();
    return Boolean(listed && names.some((name) => employeeListName(name).toLowerCase() === listed));
}

function isMyTask(task, viewer) {
    if (!viewer) return false;
    const ids = [viewer.employeeObjectId, viewer.empObjectId, viewer._id, viewer.id]
        .map((value) => String(value || ''))
        .filter(Boolean);
    const assigneeIds = [task.assigneeId, task.originalAssigneeId, task.reassignedAssigneeId]
        .map((value) => String(value || ''))
        .filter(Boolean);
    if (assigneeIds.some((id) => ids.includes(id))) return true;
    const codes = [viewer.employeeId, viewer.empId]
        .map((value) => String(value || '').trim().toLowerCase())
        .filter(Boolean);
    const assigneeCodes = [task.assigneeEmpId, task.originalAssigneeEmpId]
        .map((value) => String(value || '').trim().toLowerCase())
        .filter(Boolean);
    if (assigneeCodes.some((code) => codes.includes(code))) return true;
    const names = [viewer.name, viewer.username]
        .map((value) => String(value || '').trim().toLowerCase())
        .filter(Boolean);
    if ([task.assigneeName, task.mainAssigneeName, task.originalAssigneeName, task.reassignedAssigneeName]
        .some((value) => viewerNameHits(names, value))) return true;
    if (task.reassignedAssigneeName) return false;
    const assignee = String(task.assigneeName || '').trim().toLowerCase();
    const paren = assignee.match(/\(([^)]+)\)\s*$/);
    if (!paren) return false;
    const lead = assignee.slice(0, assignee.lastIndexOf('(')).trim();
    const inside = paren[1].trim();
    if (names.includes(lead) || names.includes(inside)) return true;
    const requester = String(task.requesterBaseName || task.requesterName || '').trim().toLowerCase();
    return Boolean(requester && names.includes(requester));
}

function viewerIdentity(viewer) {
    return {
        ids: [viewer?.employeeObjectId, viewer?.empObjectId, viewer?._id, viewer?.id, viewer?.userId]
            .map((value) => String(value || ''))
            .filter(Boolean),
        codes: [viewer?.employeeId, viewer?.empId]
            .map((value) => String(value || '').trim().toLowerCase())
            .filter(Boolean),
        names: [viewer?.name, viewer?.username]
            .map((value) => String(value || '').trim().toLowerCase())
            .filter(Boolean),
    };
}

/** Assignee only. A task the employee requested is not their assigned task. */
function assignedToViewer(task, viewer) {
    if (!viewer || !task) return false;
    const { ids, codes, names } = viewerIdentity(viewer);
    const assigneeIds = [task.assigneeId, task.originalAssigneeId, task.reassignedAssigneeId, task.listedAssigneeId]
        .map((value) => String(value || ''))
        .filter(Boolean);
    if (assigneeIds.some((id) => ids.includes(id))) return true;
    const assigneeCodes = [task.assigneeEmpId, task.originalAssigneeEmpId, task.listedAssigneeEmpId]
        .map((value) => String(value || '').trim().toLowerCase())
        .filter(Boolean);
    if (assigneeCodes.some((code) => codes.includes(code))) return true;
    return [task.assigneeName, task.mainAssigneeName, task.originalAssigneeName, task.reassignedAssigneeName, task.listedAssigneeName]
        .some((value) => viewerNameHits(names, value));
}

function viewerIsReassignedHolder(task, viewer) {
    if (!viewer || !task || !taskHasReassignee(task)) return false;
    const { ids, names } = viewerIdentity(viewer);
    const reassignedId = String(task.reassignedAssigneeId || '');
    if (reassignedId && ids.includes(reassignedId)) return true;
    return viewerNameHits(names, task.reassignedAssigneeName);
}

/** The person who still owns a task after handing the work to a reassignee. */
function viewerIsOriginalAssignee(task, viewer) {
    if (!viewer || !task) return false;
    const { ids, codes, names } = viewerIdentity(viewer);
    const originalId = String(task.originalAssigneeId || '');
    if (originalId && ids.includes(originalId)) return true;
    const originalCode = String(task.originalAssigneeEmpId || '').trim().toLowerCase();
    if (originalCode && codes.includes(originalCode)) return true;
    if (viewerNameHits(names, task.originalAssigneeName)) return true;
    return taskHasReassignee(task) && viewerNameHits(names, task.mainAssigneeName);
}

/** When this signed-in person received the task: reassignment, review return, or the original assign date. */
function viewerReceivedDate(task, viewer) {
    if (!task) return '';
    const waitingOnRequester = (task.reviewPending || listStatus(task) === 'Pending Review') && requestedByViewer(task, viewer);
    if (waitingOnRequester) return task.reviewReceivedAt || task.requestDate || '';
    if (viewerIsReassignedHolder(task, viewer) && task.reassignedAt) return task.reassignedAt;
    return task.requestDate || '';
}

function viewerHoldsTask(task, viewer) {
    if (assignedToViewer(task, viewer)) return true;
    return (task?.reviewPending || listStatus(task) === 'Pending Review') && requestedByViewer(task, viewer);
}

function rowDate(task, board, viewer) {
    if (board === 'requests') return task?.requestDate || '';
    if (ALL_USER_BOARDS.includes(board)) {
        return viewerHoldsTask(task, viewer) ? viewerReceivedDate(task, viewer) : (task?.requestDate || '');
    }
    return viewerReceivedDate(task, viewer);
}

function dateColumnLabel(board) {
    if (ALL_USER_BOARDS.includes(board)) return 'Date';
    if (board === 'requests') return 'Requested Date';
    return 'Received Date';
}

function requestedByViewer(task, viewer) {
    if (viewerRequestedTask(task, viewer)) return true;
    if (!viewer || !task) return false;
    const { names } = viewerIdentity(viewer);
    return viewerNameHits(names, task.taskOwnerName) || viewerNameHits(names, task.requesterName);
}

function taskIsCompleted(task) {
    const shown = listStatus(task);
    return shown === 'Completed' || shown === 'Closed';
}

function tabRole(task, viewer) {
    return {
        requester: requestedByViewer(task, viewer),
        reassignedHolder: viewerIsReassignedHolder(task, viewer),
        originalAssignee: viewerIsOriginalAssignee(task, viewer),
        assignee: assignedToViewer(task, viewer),
    };
}

function finishedRoles(task, viewer) {
    return finishedWorkRoles(task, viewerIdentity(viewer));
}

function ownWorkDone(task, viewer) {
    const roles = finishedRoles(task, viewer);
    return roles.includes('assignee') || roles.includes('reassignee');
}

/** In this person's closed list, finished work shows as completed even if someone else still has the task. */
function rowForViewer(task, viewer) {
    if (!ownWorkDone(task, viewer) || taskIsClosedState(task)) return task;
    return { ...task, displayStatus: 'Completed' };
}

function taskDueKey(task) {
    return dateKey(task?.completionDate);
}

/** Current assignee of the task. A previous assignee after reassignment is not the current holder. */
function currentAssigneeIsViewer(task, viewer) {
    if (!viewer || !task) return false;
    const { ids, codes, names } = viewerIdentity(viewer);
    if (taskWaitingOnRequester(task)) {
        const pinned = pinnedAssignee(task);
        return Boolean(pinned?.name && viewerNameHits(names, pinned.name));
    }
    if (taskHasReassignee(task)) {
        const reassignedId = String(task.reassignedAssigneeId || '');
        if (reassignedId && ids.includes(reassignedId)) return true;
        return viewerNameHits(names, task.reassignedAssigneeName);
    }
    const assigneeIds = [task.assigneeId, task.listedAssigneeId, task.mainAssigneeId]
        .map((value) => String(value || ''))
        .filter(Boolean);
    if (assigneeIds.some((id) => ids.includes(id))) return true;
    const assigneeCodes = [task.assigneeEmpId, task.listedAssigneeEmpId]
        .map((value) => String(value || '').trim().toLowerCase())
        .filter(Boolean);
    if (assigneeCodes.some((code) => codes.includes(code))) return true;
    return [task.assigneeName, task.mainAssigneeName, task.listedAssigneeName]
        .some((value) => viewerNameHits(names, value));
}

/** My Open Task folders: assigned to the signed-in user, or requested by that user. */
function myOpenTaskForViewer(task, viewer) {
    return currentAssigneeIsViewer(task, viewer) || requestedByViewer(task, viewer);
}

function taskAwaitingStage(task) {
    if (task?.reviewPending || task?.completionPending) return true;
    if (listStatus(task) === 'Pending Review') return true;
    return Boolean(task.reviewPending) && displayTaskType(task.taskCategory) === 'General Task';
}

function taskDueToday(task) {
    const due = taskDueKey(task);
    return Boolean(due && due === dateKey(new Date()));
}

function taskOverdueByDate(task) {
    const due = taskDueKey(task);
    const today = dateKey(new Date());
    return Boolean(due && today && due < today);
}

function taskInBoard(task, board, viewer) {
    if (board === 'all' || board === 'group') return taskIsOpenState(task);
    if (board === 'completed') return taskIsCompleted(task) && myOpenTaskForViewer(task, viewer);
    if (board === 'allcompleted') return taskIsCompleted(task);
    if (board === 'cancelled') {
        const shown = listStatus(task);
        return shown === 'Cancelled' || shown === 'Rejected';
    }
    if (board === 'today') {
        return taskIsOpenState(task) && myOpenTaskForViewer(task, viewer) && taskDueToday(task);
    }
    if (board === 'overdue') {
        return taskIsOpenState(task) && myOpenTaskForViewer(task, viewer) && (taskOverdueByDate(task) || listStatus(task) === 'Overdue');
    }
    if (board === 'reassigned') {
        return taskHasReassignee(task) && viewerIsOriginalAssignee(task, viewer) && taskIsOpenState(task);
    }
    if (board === 'acceptance') {
        return Boolean(task.reviewPending) && displayTaskType(task.taskCategory) === 'General Task' && myOpenTaskForViewer(task, viewer);
    }
    const tabs = openTaskTabs(task, tabRole(task, viewer));
    if (board === 'mine') {
        if (!myOpenTaskForViewer(task, viewer) || !isOpenPending(listStatus(task))) return false;
        return requestedByViewer(task, viewer) || !ownWorkDone(task, viewer);
    }
    // Card totals match the Open list: pending only. Closed, completed, and rejected stay out.
    if (board === 'requests') {
        return tabs.requests && taskIsOpenState(task) && !finishedRoles(task, viewer).includes('requester');
    }
    if (board === 'review') {
        return taskIsOpenState(task) && myOpenTaskForViewer(task, viewer) && (
            taskAwaitingStage(task)
            || tabs.review
            || projectTaskBucket(task) === 'approval'
        );
    }
    return false;
}

/** Tab membership plus the Open / Closed filter. Review Pending has no state filter. */
function taskOnBoard(task, board, viewer, stateFilter) {
    if (board === 'review' || board === 'acceptance' || board === 'overdue' || board === 'today' || board === 'reassigned') {
        return taskInBoard(task, board, viewer);
    }
    const closed = stateFilter === 'closed';
    if (board === 'all' || board === 'group') {
        if (stateFilter === 'open') return taskIsOpenState(task);
        if (stateFilter === 'closed') return taskIsClosedState(task);
        return true;
    }
    if (board === 'completed' || board === 'allcompleted' || board === 'cancelled') return taskInBoard(task, board, viewer);
    if (board === 'requests') {
        if (taskWaitingOnRequester(task)) return false;
        const requesterDone = finishedRoles(task, viewer).includes('requester');
        if (closed) return (requestedByViewer(task, viewer) && taskIsClosedState(task)) || requesterDone;
        if (requesterDone) return false;
        return openTaskTabs(task, tabRole(task, viewer)).requests && taskIsOpenState(task);
    }
    if (board === 'mine') {
        if (!myOpenTaskForViewer(task, viewer)) return false;
        const done = ownWorkDone(task, viewer);
        if (closed) return done || taskIsClosedState(task);
        if (done && !requestedByViewer(task, viewer)) return false;
        return taskIsOpenState(task);
    }
    return false;
}

/** Main tasks with their subtasks nested. Other folders keep each subtask as its own row. */
function clusterParentTaskGroups(rows = [], catalog = rows) {
    const catalogByKey = new Map();
    (catalog || []).forEach((task) => {
        const key = String(task?.actionId || '').trim();
        if (key) catalogByKey.set(key, task);
    });
    const childrenByParent = new Map();
    const roots = [];
    const seenRoot = new Set();

    rows.forEach((task) => {
        const parentKey = String(task?.parentTaskKey || '').trim();
        if (!parentKey) return;
        if (!childrenByParent.has(parentKey)) childrenByParent.set(parentKey, []);
        childrenByParent.get(parentKey).push(task);
    });

    rows.forEach((task) => {
        if (String(task?.parentTaskKey || '').trim()) return;
        const key = String(task?.actionId || '').trim();
        roots.push(task);
        if (key) seenRoot.add(key);
    });

    childrenByParent.forEach((kids, parentKey) => {
        if (seenRoot.has(parentKey)) return;
        const parent = catalogByKey.get(parentKey);
        if (parent && !isProjectTask(parent)) {
            roots.push(parent);
            seenRoot.add(parentKey);
            return;
        }
        kids.forEach((kid) => {
            if (!roots.some((row) => row.actionId === kid.actionId)) roots.push(kid);
        });
        childrenByParent.delete(parentKey);
    });

    return roots.map((root) => {
        const leaves = (childrenByParent.get(String(root?.actionId || '')) || [])
            .filter((task) => String(task.actionId) !== String(root.actionId));
        if (!leaves.length) return { type: 'task', task: root };
        return {
            type: 'tree',
            workOrderNo: root.actionId,
            root,
            leaves,
        };
    });
}

function addDays(key, days) {
    const [year, month, day] = key.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day + days));
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function monthBounds(year, month) {
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const mm = String(month).padStart(2, '0');
    return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(last).padStart(2, '0')}` };
}

function resolveDateRange(preset, customFrom, customTo) {
    if (preset === 'custom') return { from: customFrom || '', to: customTo || '' };
    if (preset === 'all') return { from: '', to: '' };
    const today = dateKey(new Date());
    if (!today) return { from: '', to: '' };
    const [year, month] = today.split('-').map(Number);
    if (preset === 'today') return { from: today, to: today };
    if (preset === 'prevDay') {
        const prev = addDays(today, -1);
        return { from: prev, to: prev };
    }
    if (preset === 'thisMonth') return monthBounds(year, month);
    if (preset === 'prevMonth') {
        const prevMonth = month === 1 ? 12 : month - 1;
        const prevYear = month === 1 ? year - 1 : year;
        return monthBounds(prevYear, prevMonth);
    }
    if (preset === 'thisYear') return { from: `${year}-01-01`, to: `${year}-12-31` };
    if (preset === 'prevYear') return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
    return { from: '', to: '' };
}

function dateKey(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dubai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(date);
}

function formatDisplayDate(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'Asia/Dubai',
    }).format(date);
}

function CompletionDateCell({ task }) {
    const changed = Boolean(task.originalCompletionDate)
        && dateKey(task.originalCompletionDate) !== dateKey(task.completionDate);
    return (
        <div>
            <p className="text-[calc(13px*var(--erp-ui))] text-slate-600">{formatDisplayDate(changed ? task.originalCompletionDate : task.completionDate) || '—'}</p>
            {changed ? (
                <p className="mt-0.5 text-[calc(12px*var(--erp-ui))] font-medium text-blue-700">Changed {formatDisplayDate(task.completionDate)}</p>
            ) : null}
        </div>
    );
}

const PRIORITY_SORT_RANK = { Low: 0, Medium: 1, High: 2 };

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

/** Reassigned tasks use the latest reassign date. Every other task uses the assign date. */
function listActivityDate(task) {
    if (String(task?.reassignedAssigneeName || '').trim() && task?.reassignedAt) return task.reassignedAt;
    return task?.requestDate;
}

function dateFallsInRange(value, activeRange) {
    const key = dateKey(value);
    if (!key) return false;
    if (activeRange.from && key < activeRange.from) return false;
    if (activeRange.to && key > activeRange.to) return false;
    return true;
}

/** A range matches the request date, the original completion date, or the changed completion date. */
function taskMatchesDateRange(task, activeRange) {
    if (!activeRange?.from && !activeRange?.to) return true;
    return [listActivityDate(task), task?.originalCompletionDate, task?.completionDate]
        .some((value) => dateFallsInRange(value, activeRange));
}

function taskSortValue(task, key, titles, viewer, board) {
    if (key === 'taskNumber') {
        const sequence = taskSequence(task);
        return sequence || null;
    }
    if (key === 'listDate' || key === 'requestDate') {
        const time = timeValue(rowDate(task, board, viewer));
        return time || null;
    }
    if (key === 'completionDate') {
        const time = timeValue(task?.completionDate);
        return time || null;
    }
    if (key === 'priority') {
        return Object.prototype.hasOwnProperty.call(PRIORITY_SORT_RANK, task?.priority)
            ? PRIORITY_SORT_RANK[task.priority]
            : null;
    }
    if (key === 'type') return displayTaskType(task?.taskCategory) || null;
    if (key === 'name') return titles.get(task.actionId) || task?.taskName || null;
    if (key === 'requester') return task?.requesterName || null;
    if (key === 'assignee') return task?.mainAssigneeName || task?.assigneeName || null;
    if (key === 'status') return listStatus(task) || null;
    return null;
}

function compareSortValues(left, right) {
    if (typeof left === 'number' && typeof right === 'number') return left - right;
    return String(left).localeCompare(String(right), undefined, { sensitivity: 'base', numeric: true });
}

function latestTaskFirst(left, right) {
    const timeGap = timeValue(listActivityDate(right)) - timeValue(listActivityDate(left));
    if (timeGap) return timeGap;
    return taskSequence(right) - taskSequence(left);
}

function sortTaskRows(rows, sortKey, sortDirection, titles, viewer, board) {
    const direction = sortDirection === 'asc' ? 1 : -1;
    return [...rows].sort((left, right) => {
        const leftValue = taskSortValue(left, sortKey, titles, viewer, board);
        const rightValue = taskSortValue(right, sortKey, titles, viewer, board);
        if (leftValue == null && rightValue == null) return latestTaskFirst(left, right);
        if (leftValue == null) return 1;
        if (rightValue == null) return -1;
        const gap = compareSortValues(leftValue, rightValue);
        if (gap) return gap * direction;
        return latestTaskFirst(left, right);
    });
}

function ColumnSortArrows({ label, columnKey, sortKey, sortDirection, onSort }) {
    const upOn = sortKey === columnKey && sortDirection === 'asc';
    const downOn = sortKey === columnKey && sortDirection === 'desc';
    const buttonClass = (on) =>
        `flex h-3.5 w-3.5 items-center justify-center rounded-sm leading-none ${on ? 'text-[#2563EB]' : 'text-slate-300 hover:text-slate-500'}`;
    return (
        <span className="inline-flex shrink-0 flex-col">
            <button
                type="button"
                className={buttonClass(upOn)}
                aria-label={`Sort ${label} ascending`}
                aria-pressed={upOn}
                title={`Sort ${label} ascending`}
                onClick={() => onSort(columnKey, 'asc')}
            >
                <ChevronUp size={12} strokeWidth={2.75} />
            </button>
            <button
                type="button"
                className={buttonClass(downOn)}
                aria-label={`Sort ${label} descending`}
                aria-pressed={downOn}
                title={`Sort ${label} descending`}
                onClick={() => onSort(columnKey, 'desc')}
            >
                <ChevronDown size={12} strokeWidth={2.75} />
            </button>
        </span>
    );
}

function SortableTh({ label, columnKey, sortKey, sortDirection, onSort, className = '' }) {
    const active = sortKey === columnKey;
    return (
        <th
            className={className}
            aria-sort={active ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
        >
            <div className="flex items-center gap-0.5 whitespace-nowrap">
                <span>{label}</span>
                <ColumnSortArrows
                    label={label}
                    columnKey={columnKey}
                    sortKey={sortKey}
                    sortDirection={sortDirection}
                    onSort={onSort}
                />
            </div>
        </th>
    );
}

function notificationTitle(task) {
    if (task?.manual) return taskNameWithChecklistSection(task, task.taskName || task.requestType || 'Task');
    const specific = String(task?.taskName || '').trim();
    const type = String(task?.requestType || '').trim();
    if (specific && specific.toLowerCase() !== type.toLowerCase()) return taskNameWithChecklistSection(task, specific);
    try {
        const formatted = formatCommandCenterNotificationMessage(task);
        const title = String(formatted?.title || '').trim();
        if (title && title.toLowerCase() !== type.toLowerCase()) return taskNameWithChecklistSection(task, title);
    } catch {
        /* Stored notification text is the fallback. */
    }
    return taskNameWithChecklistSection(task, specific || type || 'Notification');
}

function TaskNameList({ task, title }) {
    const lines = taskNameLines(task, title);
    const shown = listedTaskNameLines(task, lines);
    const projectName = String(task?.projectName || '').trim();
    const createdWorkOrder = String(task?.requestType || '').trim() === 'Work Order Project';
    const showProject = !createdWorkOrder && projectName && !String(shown[0] || '').toLowerCase().includes(projectName.toLowerCase());
    return (
        <div title={[shown[0], showProject ? projectName : '', ...shown.slice(1)].filter(Boolean).join('\n')}>
            <p className="text-[calc(13px*var(--erp-ui))] font-semibold leading-5 text-slate-800 break-words">{shown[0]}</p>
            {showProject ? (
                <p className="text-[calc(12px*var(--erp-ui))] leading-4 text-slate-500 break-words">{projectName}</p>
            ) : null}
            {shown.slice(1).map((line, index) => (
                <p key={`${lines[index + 1]}-${index}`} className="text-[calc(12px*var(--erp-ui))] leading-4 text-slate-500 break-words">{line}</p>
            ))}
        </div>
    );
}

function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return `${parts[0][0] || ''}${parts[1]?.[0] || ''}`.toUpperCase();
}

function colorFor(name) {
    const text = String(name || '');
    let hash = 0;
    for (let i = 0; i < text.length; i += 1) hash = (hash + text.charCodeAt(i)) % AVATAR_COLORS.length;
    return AVATAR_COLORS[hash];
}

function pageList(current, total) {
    if (total <= 1) return [1];
    const wanted = new Set([1, total, current, current - 1, current + 1]);
    const sorted = [...wanted].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
    const out = [];
    let prev = 0;
    for (const n of sorted) {
        if (prev && n - prev > 1) out.push('…');
        out.push(n);
        prev = n;
    }
    return out;
}

function StatusCell({ task, viewer }) {
    const approval = completionApprovalStatus(task, requestedByViewer(task, viewer));
    const presented = taskStatusPresentation(task, requestedByViewer(task, viewer));
    return (
        <span className={`inline-flex rounded-full px-2.5 py-1 text-left text-[calc(12px*var(--erp-ui))] font-semibold leading-4 ${approval ? 'whitespace-normal' : 'whitespace-nowrap'} ${STATUS_STYLE[presented.tone] || 'bg-slate-100 text-slate-600'}`}>
            {presented.text}
        </span>
    );
}

function AssigneeCell({ task }) {
    const pinned = pinnedAssignee(task);
    if (pinned?.name) {
        return (
            <div className="min-w-[190px]">
                <PersonCell name={pinned.name} photo={pinned.photo} hint={pinned.name} />
            </div>
        );
    }
    if (taskWaitingOnRequester(task)) {
        return (
            <div className="min-w-[190px]">
                <PersonCell name="" />
            </div>
        );
    }
    const reassignedName = String(task.reassignedAssigneeName || '').trim();
    const mainName = task.mainAssigneeName || task.assigneeName;
    const mainPhoto = reassignedName ? task.mainAssigneePhoto : (task.mainAssigneePhoto || task.assigneePhoto);
    const mainHint = reassignedName
        ? mainName
        : (task.assigneeEmpId ? `${mainName} (${task.assigneeEmpId})` : mainName);
    return (
        <div className="min-w-[190px]">
            <PersonCell name={mainName} photo={mainPhoto} hint={mainHint} />
            {reassignedName ? (
                <div className="mt-1.5 ml-4 border-l border-slate-200 pl-2">
                    <p className="text-[calc(11px*var(--erp-ui))] font-medium leading-4 text-slate-400">Reassigned</p>
                    <PersonCell name={reassignedName} photo={task.reassignedAssigneePhoto} hint={`Reassigned: ${reassignedName}`} />
                </div>
            ) : null}
        </div>
    );
}

function PersonCell({ name, photo, hint }) {
    const [failed, setFailed] = useState(false);
    const full = name || '—';
    const label = name ? employeeListName(name) : '—';
    const src = toNextImageProfileSrc(photo);
    return (
        <div className="flex items-center gap-2.5 min-w-0" title={hint || full}>
            {src && !failed ? (
                <img
                    src={src}
                    alt=""
                    className="h-8 w-8 rounded-full object-cover shrink-0 bg-slate-100"
                    onError={() => setFailed(true)}
                />
            ) : (
                <span
                    className="h-8 w-8 rounded-full shrink-0 text-white text-[calc(11px*var(--erp-ui))] font-semibold flex items-center justify-center"
                    style={{ backgroundColor: colorFor(full) }}
                >
                    {initials(full)}
                </span>
            )}
            <span className="truncate text-[calc(13px*var(--erp-ui))] font-medium text-slate-700">{label}</span>
        </div>
    );
}

function percentChange(current, previous) {
    if (!previous && !current) return 0;
    if (!previous) return 100;
    return Math.round(((current - previous) / previous) * 100);
}

function shiftMonthKey(monthKey, delta) {
    const [year, month] = String(monthKey || '').split('-').map(Number);
    if (!year || !month) return '';
    const cursor = new Date(Date.UTC(year, month - 1 + delta, 1));
    return `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`;
}

function taskMatchesListFilters(task, options) {
    const {
        titles,
        viewer,
        scope,
        typeFilter,
        query,
        requesterQuery,
        assigneeQuery,
        activeRange,
        status,
        priority,
        includeStatus,
    } = options;
    const shown = listStatus(task);
    if (scope === 'My Task' && !myOpenTaskForViewer(task, viewer)) return false;
    if (typeFilter === 'Project Task') {
        if (!isProjectTask(task)) return false;
    } else if (isProjectTask(task)) {
        if (!options.keepProjectApproval) return false;
        if (typeFilter !== 'All Types' && typeFilter !== 'Project Task') return false;
    } else if (typeFilter !== 'All Types' && displayTaskType(task.taskCategory) !== typeFilter) {
        return false;
    }
    if (includeStatus && !matchesStatusFilter(task, status)) return false;
    if (priority !== 'All Priority' && task.priority !== priority) return false;
    if (activeRange?.openOnly && !taskIsOpenState(task)) return false;
    if (!taskMatchesDateRange(task, activeRange)) return false;
    const requesterNeedle = personKey(requesterQuery);
    if (requesterNeedle && personKey(requesterEmployeeName(task)) !== requesterNeedle) return false;
    const assigneeNeedle = personKey(assigneeQuery);
    if (assigneeNeedle) {
        const names = [
            task.assigneeName,
            task.assigneeEmpId,
            task.originalAssigneeName,
            task.mainAssigneeName,
            task.reassignedAssigneeName,
        ]
            .map((value) => personKey(basePersonName(value)))
            .filter(Boolean);
        if (!names.includes(assigneeNeedle)) return false;
    }
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) return true;
    const title = (titles.get(task.actionId) || task.taskName || '').toLowerCase();
    return [
        options.workOrderNumbers?.get(task.actionId) || listedTaskNumber(task),
        task.workOrderNo,
        task.taskNumber,
        title,
        task.taskName,
        task.taskSubject,
        task.projectName,
        task.requestType,
        displayTaskType(task.taskCategory),
        shown,
        task.priority,
        task.description,
        task.requesterName,
        task.requesterBaseName,
        task.assigneeName,
        task.mainAssigneeName,
        task.originalAssigneeName,
        task.reassignedAssigneeName,
        workOrderPendingTitle(task, task.mainAssigneeName || task.assigneeName || ''),
    ]
        .join(' ')
        .toLowerCase()
        .includes(needle);
}

function requestMonth(task) {
    return dateKey(task?.requestDate).slice(0, 7);
}

function boardChange(list, dateOf) {
    const thisMonth = dateKey(new Date()).slice(0, 7);
    const lastMonth = shiftMonthKey(thisMonth, -1);
    let current = 0;
    let previous = 0;
    list.forEach((task) => {
        const month = dateOf(task);
        if (month === thisMonth) current += 1;
        else if (month === lastMonth) previous += 1;
    });
    return percentChange(current, previous);
}

function ChangePill({ value, goodWhenUp }) {
    const up = value > 0;
    const down = value < 0;
    const positive = goodWhenUp ? up : down;
    const tone = !up && !down ? 'text-slate-500' : positive ? 'text-emerald-600' : 'text-rose-600';
    const Icon = down ? ArrowDown : ArrowUp;
    return (
        <p className={`mt-[clamp(0.2rem,1.6cqw,0.4rem)] flex items-center gap-0.5 wrap-normal text-[clamp(8px,2.4cqw,10px)] font-medium leading-tight ${tone}`}>
            {(up || down) && <Icon className="size-[clamp(8px,2.2cqw,10px)] shrink-0" strokeWidth={2.5} />}
            <span>{Math.abs(value)}% from last month</span>
        </p>
    );
}

const PRIORITY_CARDS = [
    { id: 'High', wrap: 'bg-rose-50 text-rose-700', ring: 'ring-rose-400' },
    { id: 'Medium', wrap: 'bg-amber-50 text-amber-700', ring: 'ring-amber-400' },
    { id: 'Low', wrap: 'bg-emerald-50 text-emerald-700', ring: 'ring-emerald-400' },
];

function ProjectSummaryCard({ counts, active, activeBucket, onOpen, onSelect }) {
    const total = PROJECT_BUCKETS.reduce((sum, item) => sum + (counts[item.id] || 0), 0);
    return (
        <div className={`@container flex h-full w-full min-w-0 flex-col rounded-2xl bg-[#EEF2FF] px-[clamp(0.5rem,4.5cqw,1rem)] py-[clamp(0.5rem,4cqw,1rem)] ring-2 ${active ? 'ring-indigo-500' : 'ring-transparent'}`}>
            <button type="button" onClick={onOpen} className="flex items-center gap-[clamp(0.35rem,3cqw,0.75rem)] text-left">
                <span className="flex size-[clamp(1.7rem,16cqw,2.75rem)] shrink-0 items-center justify-center rounded-full bg-[#4F46E5] text-white">
                    <Briefcase className="size-[clamp(0.85rem,7cqw,1.25rem)]" />
                </span>
                <div className="min-w-0">
                    <p className="wrap-normal text-[clamp(10px,6.2cqw,13px)] font-medium leading-tight text-slate-500">Project Task</p>
                    <p className="mt-0.5 text-[clamp(1.05rem,12cqw,1.75rem)] font-bold leading-none tabular-nums text-[#4338CA]">{total}</p>
                </div>
            </button>
            <div className="mt-[clamp(0.35rem,3cqw,0.75rem)] grid grid-cols-3 gap-[clamp(0.2rem,1.5cqw,0.375rem)]">
                {PROJECT_BUCKETS.map((item) => {
                    const selected = activeBucket === item.id;
                    return (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => onSelect(item.id)}
                            aria-pressed={selected}
                            className={`@container min-w-0 rounded-lg px-0.5 py-1 text-center ring-2 ${item.wrap} ${selected ? item.ring : 'ring-transparent'}`}
                        >
                            <p className="wrap-normal text-[clamp(7px,18cqw,11px)] font-semibold leading-tight">{item.label}</p>
                            <p className="mt-0.5 text-[clamp(11px,28cqw,15px)] font-bold leading-none tabular-nums">{counts[item.id] || 0}</p>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

function PrioritySummaryCard({ counts, activePriority, onSelect }) {
    const total = PRIORITY_CARDS.reduce((sum, item) => sum + (counts[item.id] || 0), 0);
    return (
        <div className={`@container flex h-full w-full min-w-0 flex-col rounded-2xl bg-[#F4F0FF] px-[clamp(0.5rem,4.5cqw,1rem)] py-[clamp(0.5rem,4cqw,1rem)] ring-2 ${activePriority ? 'ring-violet-500' : 'ring-transparent'}`}>
            <div className="flex items-center gap-[clamp(0.35rem,3cqw,0.75rem)]">
                <span className="flex size-[clamp(1.7rem,16cqw,2.75rem)] shrink-0 items-center justify-center rounded-full bg-[#7C3AED] text-white">
                    <Flag className="size-[clamp(0.85rem,7cqw,1.25rem)]" />
                </span>
                <div className="min-w-0">
                    <p className="wrap-normal text-[clamp(10px,6.2cqw,13px)] font-medium leading-tight text-slate-500">My Priorities</p>
                    <p className="mt-0.5 text-[clamp(1.05rem,12cqw,1.75rem)] font-bold leading-none tabular-nums text-[#6D28D9]">{total}</p>
                </div>
            </div>
            <div className="mt-[clamp(0.35rem,3cqw,0.75rem)] grid grid-cols-3 gap-[clamp(0.2rem,1.5cqw,0.375rem)]">
                {PRIORITY_CARDS.map((item) => {
                    const selected = activePriority === item.id;
                    return (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => onSelect(item.id)}
                            aria-pressed={selected}
                            className={`@container min-w-0 rounded-lg px-0.5 py-1 text-center ring-2 ${item.wrap} ${selected ? item.ring : 'ring-transparent'}`}
                        >
                            <p className="wrap-normal text-[clamp(8px,24cqw,11px)] font-semibold leading-none">{item.id}</p>
                            <p className="mt-0.5 text-[clamp(11px,28cqw,15px)] font-bold leading-none tabular-nums">{counts[item.id] || 0}</p>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

function headerCount(value) {
    const count = Number(value) || 0;
    return count < 10 ? String(count).padStart(2, '0') : String(count);
}

function HeaderCountCard({ label, value, tone, active, onClick }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className={`rounded-xl border bg-white px-4 py-4 text-left shadow-sm ${active ? 'border-blue-400 ring-2 ring-blue-100' : 'border-slate-200'}`}
        >
            <p className="text-sm text-slate-500">{label}</p>
            <p className={`mt-2 text-[32px] font-semibold leading-none tabular-nums ${tone}`}>{headerCount(value)}</p>
        </button>
    );
}

function TypeHeaderCard({ label, open, accent, valueTone, active, onClick }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className={`flex items-stretch gap-3 rounded-xl border bg-white px-4 py-3 text-left shadow-sm ${active ? 'border-blue-400 ring-2 ring-blue-100' : 'border-slate-200'}`}
        >
            <span className={`w-1 shrink-0 rounded-full ${accent}`} />
            <span className="min-w-0">
                <p className="text-sm text-slate-600">{label}</p>
                <p className={`mt-1 text-lg font-semibold leading-none ${valueTone}`}>{open} Open</p>
            </span>
        </button>
    );
}

function PersonFilter({ value, people, onChange, emptyLabel, searchPlaceholder, ariaLabel }) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    const [menuPos, setMenuPos] = useState(null);
    const rootRef = useRef(null);
    const menuRef = useRef(null);
    const searchRef = useRef(null);
    const selected = people.find((person) => person.key === value);
    const selectedLabel = selected?.name || (value ? value.replace(/\b[a-z]/g, (char) => char.toUpperCase()) : '');
    const needle = search.trim().toLowerCase();
    const shown = needle
        ? people.filter((person) => person.name.toLowerCase().includes(needle))
        : people;

    const placeMenu = useCallback(() => {
        const rect = rootRef.current?.getBoundingClientRect();
        if (!rect) return;
        const width = Math.max(rect.width, 260);
        const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
        setMenuPos({ top: rect.bottom + 4, left, width });
    }, []);

    useEffect(() => {
        if (!open) return undefined;
        const frame = requestAnimationFrame(() => searchRef.current?.focus());
        const onPointer = (event) => {
            const target = event.target;
            if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
            setOpen(false);
        };
        const onKey = (event) => {
            if (event.key === 'Escape') setOpen(false);
        };
        window.addEventListener('mousedown', onPointer);
        window.addEventListener('keydown', onKey);
        window.addEventListener('resize', placeMenu);
        window.addEventListener('scroll', placeMenu, true);
        return () => {
            cancelAnimationFrame(frame);
            window.removeEventListener('mousedown', onPointer);
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('resize', placeMenu);
            window.removeEventListener('scroll', placeMenu, true);
        };
    }, [open, placeMenu]);

    const choose = (key) => {
        onChange(key);
        setSearch('');
        setOpen(false);
    };

    return (
        <div className="relative w-[190px] shrink-0" ref={rootRef}>
            <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-label={ariaLabel}
                title={selectedLabel || emptyLabel}
                onClick={() => {
                    if (open) {
                        setOpen(false);
                        return;
                    }
                    setSearch('');
                    placeMenu();
                    setOpen(true);
                }}
                className="flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2 text-left text-[calc(13px*var(--erp-ui))] text-slate-700"
            >
                <span className={`truncate ${selectedLabel ? 'text-slate-700' : 'text-slate-400'}`}>
                    {selectedLabel || emptyLabel}
                </span>
                <ChevronDown size={14} className="shrink-0 text-slate-400" />
            </button>
            {open && menuPos && typeof document !== 'undefined' && createPortal(
                <div
                    ref={menuRef}
                    style={{ position: 'fixed', top: menuPos.top, left: menuPos.left, width: menuPos.width, zIndex: 80 }}
                    className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg"
                >
                    <div className="border-b border-slate-100 p-2">
                        <div className="relative">
                            <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                ref={searchRef}
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                placeholder={searchPlaceholder}
                                aria-label={searchPlaceholder}
                                className="h-8 w-full rounded-md border border-slate-200 bg-white pl-8 pr-2 text-[calc(13px*var(--erp-ui))] text-slate-700 outline-none placeholder:text-slate-400 focus:border-blue-400"
                            />
                        </div>
                    </div>
                    <div className="max-h-64 overflow-y-auto py-1" role="listbox">
                        <button
                            type="button"
                            onClick={() => choose('')}
                            className={`block w-full px-3 py-1.5 text-left text-[calc(13px*var(--erp-ui))] hover:bg-slate-50 ${value ? 'text-slate-600' : 'bg-slate-100 font-medium text-slate-800'}`}
                        >
                            {emptyLabel}
                        </button>
                        {shown.map((person) => (
                            <button
                                key={person.key}
                                type="button"
                                onClick={() => choose(person.key)}
                                title={person.name}
                                className={`block w-full truncate px-3 py-1.5 text-left text-[calc(13px*var(--erp-ui))] hover:bg-slate-50 ${person.key === value ? 'bg-slate-100 font-medium text-slate-800' : 'text-slate-700'}`}
                            >
                                {person.name}
                            </button>
                        ))}
                        {!shown.length && (
                            <p className="px-3 py-2 text-[calc(13px*var(--erp-ui))] text-slate-400">No matches</p>
                        )}
                    </div>
                </div>,
                document.body,
            )}
        </div>
    );
}

function TaskManagerContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const urlKey = searchParams.toString();
    const filtersFromUrl = useMemo(() => readTaskListFilters(searchParams), [searchParams]);
    const urlKeyRef = useRef(urlKey);
    const { toast } = useToast();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [tasks, setTasks] = useState([]);
    const [viewer, setViewer] = useState(null);
    const [board, setBoard] = useState(filtersFromUrl.board);
    const [viewMode, setViewMode] = useState(filtersFromUrl.view);
    const [stateFilter, setStateFilter] = useState(filtersFromUrl.stateFilter);
    const [scope, setScope] = useState(filtersFromUrl.scope);
    const [typeFilter, setTypeFilter] = useState(filtersFromUrl.typeFilter);
    const [query, setQuery] = useState(filtersFromUrl.query);
    const [requesterQuery, setRequesterQuery] = useState(filtersFromUrl.requesterQuery);
    const [assigneeQuery, setAssigneeQuery] = useState(filtersFromUrl.assigneeQuery);
    const [datePreset, setDatePreset] = useState(filtersFromUrl.datePreset);
    const [fromDate, setFromDate] = useState(filtersFromUrl.fromDate);
    const [toDate, setToDate] = useState(filtersFromUrl.toDate);
    const [status, setStatus] = useState(filtersFromUrl.status);
    const [priority, setPriority] = useState(filtersFromUrl.priority);
    const [projectBucket, setProjectBucket] = useState(filtersFromUrl.projectBucket);
    const [pageSizeChoice, setPageSizeChoice] = useState(filtersFromUrl.pageSizeChoice);
    const [page, setPage] = useState(filtersFromUrl.page);
    const [allGroupsOpen, setAllGroupsOpen] = useState(false);
    const [groupOverride, setGroupOverride] = useState({});
    const [sortKey, setSortKey] = useState('listDate');
    const [sortDirection, setSortDirection] = useState('desc');
    const [selected, setSelected] = useState(() => new Set());
    const [openMenu, setOpenMenu] = useState(null);
    const [createOpen, setCreateOpen] = useState(false);
    const [editTask, setEditTask] = useState(null);
    const [assignTask, setAssignTask] = useState(null);
    const [deleteTask, setDeleteTask] = useState(null);
    const [deleting, setDeleting] = useState(false);

    if (urlKeyRef.current !== urlKey) {
        urlKeyRef.current = urlKey;
        setBoard(filtersFromUrl.board);
        setViewMode(filtersFromUrl.view);
        setStateFilter(filtersFromUrl.stateFilter);
        setScope(filtersFromUrl.scope);
        setTypeFilter(filtersFromUrl.typeFilter);
        setQuery(filtersFromUrl.query);
        setRequesterQuery(filtersFromUrl.requesterQuery);
        setAssigneeQuery(filtersFromUrl.assigneeQuery);
        setDatePreset(filtersFromUrl.datePreset);
        setFromDate(filtersFromUrl.fromDate);
        setToDate(filtersFromUrl.toDate);
        setStatus(filtersFromUrl.status);
        setPriority(filtersFromUrl.priority);
        setProjectBucket(filtersFromUrl.projectBucket);
        setPageSizeChoice(filtersFromUrl.pageSizeChoice);
        setPage(filtersFromUrl.page);
    }

    const listReturnParams = useMemo(() => ({
        board: board !== 'mine' ? board : '',
        state: board === 'completed' || stateFilter !== 'open' ? stateFilter : '',
        scope: scope !== (typeFilter === 'Project Task' || ALL_USER_BOARDS.includes(board) ? 'All Task' : 'My Task') ? scope : '',
        type: typeFilter !== 'All Types' ? typeFilter : '',
        q: query || '',
        employee: '',
        requester: requesterQuery || '',
        assignee: assigneeQuery || '',
        date: datePreset !== 'all' ? datePreset : '',
        from: fromDate || '',
        to: toDate || '',
        status: status !== (typeFilter === 'Project Task' ? 'All Status' : 'Pending') ? status : '',
        priority: priority !== 'All Priority' ? priority : '',
        project: projectBucket || '',
        page: page > 1 ? page : '',
        size: pageSizeChoice !== '10' ? pageSizeChoice : '',
        view: viewMode === 'board' ? 'board' : '',
    }), [
        board,
        viewMode,
        stateFilter,
        scope,
        typeFilter,
        query,
        requesterQuery,
        assigneeQuery,
        datePreset,
        fromDate,
        toDate,
        status,
        priority,
        projectBucket,
        page,
        pageSizeChoice,
    ]);

    usePersistListReturnState(listReturnParams);

    useEffect(() => {
        const apply = (params) => {
            const next = readTaskListFilters(params);
            setBoard(next.board);
            setViewMode(next.view);
            setStateFilter(next.stateFilter);
            setScope(next.scope);
            setTypeFilter(next.typeFilter);
            setQuery(next.query);
            setRequesterQuery(next.requesterQuery);
            setAssigneeQuery(next.assigneeQuery);
            setDatePreset(next.datePreset);
            setFromDate(next.fromDate);
            setToDate(next.toDate);
            setStatus(next.status);
            setPriority(next.priority);
            setProjectBucket(next.projectBucket);
            setPageSizeChoice(next.pageSizeChoice);
            setPage(next.page);
        };
        const syncFromAddressBar = () => {
            if (window.location.pathname !== '/task-manager') return;
            apply(new URLSearchParams(window.location.search));
        };
        window.addEventListener('popstate', syncFromAddressBar);
        return () => window.removeEventListener('popstate', syncFromAddressBar);
    }, []);

    const load = useCallback(async () => {
        setError('');
        try {
            const openRes = await axiosInstance.get('/Employee/task-manager/notifications', {
                params: { scope: 'open' },
                skipToast: true,
            });
            const openTasks = Array.isArray(openRes.data?.tasks) ? openRes.data.tasks : [];
            setTasks(openTasks);
            setLoading(false);
            try {
                const closedRes = await axiosInstance.get('/Employee/task-manager/notifications', {
                    params: { scope: 'closed' },
                    skipToast: true,
                });
                const closedTasks = Array.isArray(closedRes.data?.tasks) ? closedRes.data.tasks : [];
                const seen = new Set(openTasks.map((task) => String(task.actionId || task.taskNumber || '')));
                setTasks([
                    ...openTasks,
                    ...closedTasks.filter((task) => !seen.has(String(task.actionId || task.taskNumber || ''))),
                ]);
            } catch {
                /* Open tasks are already on the page. Closed folders fill in on the next refresh. */
            }
        } catch (err) {
            setError(err?.response?.data?.message || 'Could not load notifications.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        document.title = 'Task Manager';
        setViewer(readViewer());
        load();
    }, [load]);

    useEffect(() => {
        if (!openMenu) return undefined;
        const close = () => setOpenMenu(null);
        window.addEventListener('click', close);
        window.addEventListener('scroll', close, true);
        return () => {
            window.removeEventListener('click', close);
            window.removeEventListener('scroll', close, true);
        };
    }, [openMenu]);

    const titles = useMemo(() => {
        const map = new Map();
        tasks.forEach((task) => map.set(task.actionId, notificationTitle(task)));
        return map;
    }, [tasks]);

    useEffect(() => {
        if (loading) return;
        const count = tasks.filter((task) => taskInBoard(task, 'mine', viewer)).length;
        window.dispatchEvent(new CustomEvent('task-manager-assignee-count', { detail: { count } }));
    }, [tasks, viewer, loading]);

    const activeRange = useMemo(() => {
        const range = resolveDateRange(datePreset, fromDate, toDate);
        return {
            ...range,
            openOnly: datePreset === 'custom' && Boolean(range.to),
        };
    }, [datePreset, fromDate, toDate]);

    const listFilter = useMemo(() => ({
        titles,
        viewer,
        scope,
        typeFilter,
        query,
        requesterQuery,
        assigneeQuery,
        activeRange,
        status,
        priority,
    }), [
        titles,
        viewer,
        scope,
        typeFilter,
        query,
        requesterQuery,
        assigneeQuery,
        activeRange,
        status,
        priority,
    ]);

    const requesters = useMemo(
        () => taskRolePeople(
            tasks.filter((task) => taskMatchesListFilters(task, { ...listFilter, requesterQuery: '', includeStatus: true })),
            'requester',
            notificationTitle,
        ),
        [tasks, listFilter],
    );
    const assignees = useMemo(
        () => taskRolePeople(
            tasks.filter((task) => taskMatchesListFilters(task, { ...listFilter, assigneeQuery: '', includeStatus: true })),
            'assignee',
            notificationTitle,
        ),
        [tasks, listFilter],
    );

    const boardSummary = useMemo(() => {
        const otherTasks = tasks.filter((task) => !isProjectTask(task));
        const mine = otherTasks.filter((task) => taskInBoard(task, 'mine', viewer));
        const requests = otherTasks.filter((task) => taskInBoard(task, 'requests', viewer));
        const review = tasks.filter((task) => taskInBoard(task, 'review', viewer));
        const projectScope = typeFilter === 'Project Task' ? scope : 'My Task';
        const projectTasks = tasks.filter((task) => (
            isProjectTask(task) && (projectScope === 'All Task' || taskIsMine(task, viewer))
        ));
        return {
            mine: mine.length,
            requests: requests.length,
            review: review.length,
            all: otherTasks.length,
            high: mine.filter((task) => task.priority === 'High').length,
            medium: mine.filter((task) => task.priority === 'Medium').length,
            low: mine.filter((task) => task.priority === 'Low').length,
            mineChange: boardChange(mine, requestMonth),
            requestsChange: boardChange(requests, requestMonth),
            reviewChange: boardChange(review, requestMonth),
            allChange: boardChange(otherTasks, requestMonth),
            projectPending: projectTasks.filter((task) => projectTaskBucket(task) === 'pending').length,
            projectApproval: projectTasks.filter((task) => projectTaskBucket(task) === 'approval').length,
            projectCompleted: projectTasks.filter((task) => projectTaskBucket(task) === 'completed').length,
            overdue: tasks.filter((task) => taskIsOpenState(task) && (taskOverdueByDate(task) || listStatus(task) === 'Overdue')).length,
            completed: tasks.filter((task) => taskIsCompleted(task)).length,
            open: tasks.filter((task) => taskIsOpenState(task)).length,
            pendingActions: tasks.filter((task) => taskInBoard(task, 'mine', viewer)).length,
        };
    }, [tasks, viewer, typeFilter, scope]);

    const categorySummary = useMemo(() => (
        ['System Task', 'Workflow Task', 'General Task', 'Project Task'].map((type) => {
            const rows = tasks.filter((task) => displayTaskType(task.taskCategory) === type || (type === 'Project Task' && isProjectTask(task)));
            return {
                type,
                open: rows.filter((task) => taskIsOpenState(task)).length,
                closed: rows.filter((task) => taskIsClosedState(task)).length,
            };
        })
    ), [tasks]);

    const workOrderNumbers = useMemo(() => workOrderDisplayNumbers(tasks), [tasks]);

    const filtered = useMemo(() => {
        const searchAndType = {
            titles,
            viewer,
            scope: 'All Task',
            typeFilter,
            query,
            requesterQuery: '',
            assigneeQuery: '',
            activeRange: { from: '', to: '' },
            status: 'All Status',
            priority,
            includeStatus: false,
        };
        const inProjectBucket = (task) => !projectBucket || projectTaskBucket(task) === projectBucket;
        if (typeFilter === 'Project Task') {
            const statusChosen = status !== 'All Status';
            return tasks
                .filter((task) => isProjectTask(task) && inProjectBucket(task))
                .map((task) => rowForViewer(task, viewer))
                .filter((task) => (
                    (statusChosen
                        ? true
                        : stateFilter === 'open'
                            ? taskIsOpenState(task)
                            : stateFilter === 'closed'
                                ? taskIsClosedState(task)
                                : true)
                    && taskMatchesListFilters(task, {
                        ...listFilter,
                        typeFilter: 'Project Task',
                        status,
                        includeStatus: true,
                        workOrderNumbers,
                    })
                ));
        }
        if (board === 'group') {
            const nonProject = tasks.filter((task) => !isProjectTask(task)).map((task) => rowForViewer(task, viewer));
            const childrenByParent = new Map();
            nonProject.forEach((task) => {
                const parentKey = String(task.parentTaskKey || '').trim();
                if (!parentKey) return;
                if (!childrenByParent.has(parentKey)) childrenByParent.set(parentKey, []);
                childrenByParent.get(parentKey).push(task);
            });
            const groupRows = [];
            const seen = new Set();
            nonProject.forEach((task) => {
                if (String(task.parentTaskKey || '').trim()) return;
                const kids = childrenByParent.get(String(task.actionId || '')) || [];
                const parentOpen = taskIsOpenState(task);
                const childOpen = kids.some((kid) => taskIsOpenState(kid));
                if (stateFilter === 'open' && !parentOpen && !childOpen) return;
                if (stateFilter === 'closed' && (parentOpen || childOpen)) return;
                const parentMatches = taskMatchesListFilters(task, { ...searchAndType, workOrderNumbers });
                const matchingKids = kids.filter((kid) => taskMatchesListFilters(kid, { ...searchAndType, workOrderNumbers }));
                if (!parentMatches && !matchingKids.length) return;
                if (!seen.has(task.actionId)) {
                    groupRows.push(task);
                    seen.add(task.actionId);
                }
                (parentMatches ? kids : matchingKids).forEach((kid) => {
                    if (seen.has(kid.actionId)) return;
                    groupRows.push(kid);
                    seen.add(kid.actionId);
                });
            });
            nonProject.forEach((task) => {
                const parentKey = String(task.parentTaskKey || '').trim();
                if (!parentKey || seen.has(task.actionId)) return;
                if (nonProject.some((row) => String(row.actionId) === parentKey)) return;
                if (stateFilter === 'open' && !taskIsOpenState(task)) return;
                if (stateFilter === 'closed' && !taskIsClosedState(task)) return;
                if (!taskMatchesListFilters(task, { ...searchAndType, workOrderNumbers })) return;
                groupRows.push(task);
                seen.add(task.actionId);
            });
            return groupRows;
        }
        if (board !== 'all') {
            return tasks
                .filter((task) => (
                    taskOnBoard(task, board, viewer, stateFilter)
                    && taskMatchesListFilters(task, {
                        ...searchAndType,
                        workOrderNumbers,
                    })
                ))
                .map((task) => rowForViewer(task, viewer));
        }
        return tasks
            .filter((task) => (
                taskOnBoard(task, board, viewer, stateFilter)
                && taskMatchesListFilters(task, { ...listFilter, status, includeStatus: true, workOrderNumbers })
            ))
            .map((task) => rowForViewer(task, viewer));
    }, [tasks, board, viewer, listFilter, titles, typeFilter, query, stateFilter, status, priority, projectBucket, workOrderNumbers]);
    const sorted = useMemo(
        () => sortTaskRows(filtered, sortKey, sortDirection, titles, viewer, board),
        [filtered, sortKey, sortDirection, titles, board, viewer],
    );

    const projectDateFilter = typeFilter === 'Project Task' && datePreset !== 'all';
    const workOrderBlocks = useMemo(() => {
        if (board === 'group' && typeFilter !== 'Project Task') {
            return clusterParentTaskGroups(sorted, tasks);
        }
        if (typeFilter === 'Project Task' && !projectDateFilter) {
            return clusterWorkOrderTasks(sorted, sorted, { showFinished: true });
        }
        return sorted.map((task) => ({ type: 'task', task }));
    }, [projectDateFilter, sorted, titles, viewer, board, typeFilter, tasks]);
    const pageSize = pageSizeChoice === 'all' ? Math.max(sorted.length, 1) : Number(pageSizeChoice);
    const blockPages = useMemo(
        () => paginateWorkOrderBlocks(workOrderBlocks, pageSize),
        [workOrderBlocks, pageSize],
    );
    const pageCount = Math.max(1, blockPages.length);
    const safePage = Math.min(page, pageCount);
    const pageBlocks = blockPages[safePage - 1] || [];
    const pageRows = tasksInBlocks(pageBlocks);
    const tasksBeforePage = blockPages
        .slice(0, safePage - 1)
        .reduce((sum, blocks) => sum + tasksInBlocks(blocks).length, 0);
    const start = sorted.length === 0 ? 0 : tasksBeforePage;

    const listReturnHref = buildListReturnHref('/task-manager', listReturnParams);

    const allPageSelected = pageRows.length > 0 && pageRows.every((row) => selected.has(row.actionId));

    useEffect(() => {
        if (loading) return;
        if (page > pageCount) setPage(pageCount);
    }, [loading, page, pageCount]);

    const showProjectTasks = (bucket = '') => {
        router.push(taskManagerListHref({ type: 'Project Task', project: bucket }));
    };

    const showMyPriority = (level) => {
        router.push(taskManagerListHref({ board: 'mine', priority: level }));
    };

    const selectBoard = (next) => {
        router.push(taskManagerListHref({ board: next, view: viewMode }));
    };

    const selectViewMode = (next) => {
        setViewMode(next);
        const params = new URLSearchParams(window.location.search);
        if (next === 'board') params.set('view', 'board');
        else params.delete('view');
        const query = params.toString();
        router.replace(query ? `/task-manager?${query}` : '/task-manager');
    };

    const boardTasks = useMemo(() => {
        if (typeFilter === 'Project Task') {
            return tasks
                .filter((task) => isProjectTask(task))
                .map((task) => rowForViewer(task, viewer))
                .filter((task) => taskMatchesListFilters(task, {
                    ...listFilter,
                    typeFilter: 'Project Task',
                    status: 'All Status',
                    includeStatus: false,
                    workOrderNumbers,
                }));
        }
        return tasks
            .map((task) => rowForViewer(task, viewer))
            .filter((task) => (
                !isProjectTask(task)
                && taskOnBoard(task, board, viewer, stateFilter)
                && taskMatchesListFilters(task, {
                    ...listFilter,
                    status: 'All Status',
                    includeStatus: false,
                    workOrderNumbers,
                })
            ));
    }, [tasks, viewer, listFilter, workOrderNumbers, typeFilter, board, stateFilter]);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const hasSession = Boolean(localStorage.getItem('user') || localStorage.getItem('employeeUser'));
        if (!hasSession) return;
        const folder = taskFolderForView(board, typeFilter);
        if (!folder || canViewTaskFolder(folder.permissionModule)) return;
        router.replace(firstAllowedTaskFolderHref());
    }, [board, typeFilter, router]);

    const resetFilters = () => {
        const onProject = typeFilter === 'Project Task';
        setScope('All Task');
        setStateFilter(onProject ? 'all' : 'open');
        if (!onProject) setTypeFilter('All Types');
        setPageSizeChoice('10');
        setQuery('');
        setRequesterQuery('');
        setAssigneeQuery('');
        setDatePreset('all');
        setFromDate('');
        setToDate('');
        setStatus('All Status');
        setPriority('All Priority');
        setProjectBucket('');
        setSortKey('listDate');
        setSortDirection('desc');
        setPage(1);
    };

    const sortBy = (columnKey, direction) => {
        setSortKey(columnKey);
        setSortDirection(direction === 'asc' ? 'asc' : 'desc');
        setPage(1);
    };

    const toggleAllPage = () => {
        setSelected((prev) => {
            const next = new Set(prev);
            if (allPageSelected) pageRows.forEach((row) => next.delete(row.actionId));
            else pageRows.forEach((row) => next.add(row.actionId));
            return next;
        });
    };

    const toggleOne = (actionId) => {
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(actionId)) next.delete(actionId);
            else next.add(actionId);
            return next;
        });
    };

    const groupIsOpen = (workOrderNo) => (
        Object.prototype.hasOwnProperty.call(groupOverride, workOrderNo)
            ? Boolean(groupOverride[workOrderNo])
            : allGroupsOpen
    );

    const toggleGroup = (workOrderNo) => {
        const openNow = groupIsOpen(workOrderNo);
        setGroupOverride((current) => ({ ...current, [workOrderNo]: !openNow }));
    };

    const expandAllGroups = () => {
        setAllGroupsOpen(true);
        setGroupOverride({});
    };

    const collapseAllGroups = () => {
        setAllGroupsOpen(false);
        setGroupOverride({});
    };

    const renderTaskRow = (task, nested = false, tree = null) => {
        const pendingTitle = workOrderPendingTitle(
            task,
            employeeListName(task.mainAssigneeName || task.assigneeName || ''),
        );
        const title = pendingTitle || titles.get(task.actionId) || task.taskName || 'Notification';
        return (
            <ListTableRowLink
                key={task.actionId}
                href={taskDetailsHref({
                    ...task,
                    displayTaskNumber: workOrderNumbers.get(task.actionId) || '',
                })}
                router={router}
                listReturnHref={listReturnHref}
            >
                <tr className={`cursor-pointer border-b border-slate-50 hover:bg-slate-50/70 ${nested ? 'border-l-4 border-l-indigo-200 bg-indigo-50/40' : ''}`}>
                    <td className={`py-3.5 ${nested ? 'pl-8 pr-4' : 'px-4'}`}>
                        <input
                            type="checkbox"
                            checked={selected.has(task.actionId)}
                            onChange={() => toggleOne(task.actionId)}
                            aria-label={`Select ${task.taskNumber}`}
                        />
                    </td>
                    <td className={`px-3 py-3.5 ${nested ? 'pl-6' : ''}`}>
                        <div className="flex items-center gap-1.5">
                            {tree?.toggle ? (
                                <button
                                    type="button"
                                    onClick={(event) => {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        tree.toggle();
                                    }}
                                    aria-expanded={tree.open}
                                    aria-label={tree.open ? 'Hide tasks under this project' : 'Show tasks under this project'}
                                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-slate-100"
                                >
                                    {tree.open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                                </button>
                            ) : nested ? (
                                <span className="inline-block h-px w-3 shrink-0 bg-indigo-300" aria-hidden="true" />
                            ) : null}
                            <p className="text-[calc(13px*var(--erp-ui))] font-semibold text-slate-700">{workOrderNumbers.get(task.actionId) || listedTaskNumber(task) || '—'}</p>
                            {tree?.count > 0 ? (
                                <span
                                    className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-indigo-50 px-1.5 text-[calc(11px*var(--erp-ui))] font-semibold text-indigo-700"
                                    title={`${tree.count} task${tree.count === 1 ? '' : 's'} under this work order`}
                                >
                                    {tree.count}
                                </span>
                            ) : null}
                        </div>
                    </td>
                    <td className="min-w-[200px] max-w-[280px] px-3 py-3.5">
                        <TaskNameList task={task} title={title} />
                    </td>
                    {typeFilter === 'Project Task' ? null : (
                        <td className="px-3 py-3.5">
                            <span className={`inline-flex rounded-full px-2.5 py-1 text-[calc(12px*var(--erp-ui))] font-semibold ${TYPE_STYLE[displayTaskType(task.taskCategory)] || TYPE_STYLE[task.taskCategory] || 'bg-slate-100 text-slate-600'}`}>
                                {displayTaskType(task.taskCategory)}
                            </span>
                        </td>
                    )}
                    <td
                        className="px-3 py-3.5 text-[calc(13px*var(--erp-ui))] text-slate-600 whitespace-nowrap"
                        title={dateColumnLabel(board)}
                    >
                        {formatDisplayDate(rowDate(task, board, viewer)) || '—'}
                    </td>
                    <td className="px-3 py-3.5">
                        <PersonCell name={task.parentTaskKey ? (task.requesterName || task.taskOwnerName) : (task.taskOwnerName || task.requesterName)} photo={task.requesterPhoto} />
                    </td>
                    <td className="px-3 py-3.5">
                        <AssigneeCell task={task} />
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap">
                        <CompletionDateCell task={task} />
                    </td>
                    <td className="px-3 py-3.5">
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-[calc(12px*var(--erp-ui))] font-semibold ${PRIORITY_STYLE[task.priority] || ''}`}>
                            {task.priority}
                        </span>
                    </td>
                    <td className="px-3 py-3.5">
                        <StatusCell task={task} viewer={viewer} />
                    </td>
                    <td className="px-3 py-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                            {task.taskCategory !== 'Project Task' && (task.canDelete || task.deleteBlockedByAssignee) ? (
                                <button
                                    type="button"
                                    disabled={!task.canDelete}
                                    title={task.deleteBlockedByAssignee ? 'This task has an assignee. Delete is disabled.' : 'Delete this task'}
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        event.preventDefault();
                                        if (!task.canDelete) return;
                                        setOpenMenu(null);
                                        setDeleteTask(task);
                                    }}
                                    className="inline-flex h-8 items-center rounded-lg border border-rose-200 px-2.5 text-[calc(12px*var(--erp-ui))] font-semibold text-rose-600 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                                >
                                    Delete
                                </button>
                            ) : null}
                            <button
                                type="button"
                                aria-label={`Actions for ${task.taskNumber}`}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    const rect = event.currentTarget.getBoundingClientRect();
                                    setOpenMenu((current) => (
                                        current?.id === task.actionId
                                            ? null
                                            : { id: task.actionId, top: rect.bottom + 4, left: rect.right - 168 }
                                    ));
                                }}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                            >
                                <MoreHorizontal size={16} />
                            </button>
                        </div>
                    </td>
                </tr>
            </ListTableRowLink>
        );
    };

    return (
        <div className="flex min-h-screen w-full max-w-full overflow-x-hidden bg-[#F4F7FB]">
            <Sidebar />
            <div className="flex min-w-0 flex-1 flex-col">
                <Navbar />
                <div className="w-full max-w-full px-4 py-5 sm:px-6 lg:px-8">
                    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
                        <div>
                            <h1 className="text-[calc(26px*var(--erp-ui))] font-bold tracking-tight text-slate-900">Task Manager</h1>
                            <p className="mt-1 text-sm text-slate-500">
                                {viewMode === 'board'
                                    ? 'Plan, track and manage tasks across VEGA ERP'
                                    : (taskFolderForView(board, typeFilter)?.label || 'My Open Task')}
                            </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                                <button
                                    type="button"
                                    onClick={() => selectViewMode('list')}
                                    className={`inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-semibold ${viewMode === 'list' ? 'bg-slate-100 text-slate-800' : 'text-slate-500'}`}
                                >
                                    <List size={15} /> List
                                </button>
                                <button
                                    type="button"
                                    onClick={() => selectViewMode('board')}
                                    className={`inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-semibold ${viewMode === 'board' ? 'bg-sky-50 text-[#2563EB] ring-1 ring-[#2563EB]' : 'text-slate-500'}`}
                                >
                                    <LayoutGrid size={15} /> Board
                                </button>
                            </div>
                            <button
                                type="button"
                                onClick={() => setCreateOpen(true)}
                                className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white shadow-sm hover:bg-[#1D4ED8]"
                            >
                                <Plus size={16} />
                                {viewMode === 'board' ? 'New Task' : 'Create General Task'}
                            </button>
                        </div>
                    </div>

                    {viewMode === 'board' ? (
                        <div>
                            <div className="mb-4 flex flex-wrap items-end gap-3">
                                <div>
                                    <p className="mb-1 text-xs font-semibold text-slate-500">View:</p>
                                    <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                                        <button
                                            type="button"
                                            onClick={() => { setScope('My Task'); setPage(1); }}
                                            className={`h-8 rounded-md px-3 text-sm font-semibold ${scope === 'My Task' ? 'bg-[#2563EB] text-white' : 'text-slate-600'}`}
                                        >
                                            My Tasks
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => { setScope('All Task'); setPage(1); }}
                                            className={`h-8 rounded-md px-3 text-sm font-semibold ${scope === 'All Task' ? 'bg-[#2563EB] text-white' : 'text-slate-600'}`}
                                        >
                                            All Tasks
                                        </button>
                                    </div>
                                </div>
                                <label className="min-w-[150px]">
                                    <span className="mb-1 block text-xs font-semibold text-slate-500">Task Type</span>
                                    <select
                                        value={typeFilter}
                                        onChange={(event) => {
                                            setTypeFilter(event.target.value);
                                            setPage(1);
                                        }}
                                        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700"
                                    >
                                        {TYPE_FILTERS.map((item) => (
                                            <option key={item}>{item}</option>
                                        ))}
                                    </select>
                                </label>
                                <label className="min-w-[140px]">
                                    <span className="mb-1 block text-xs font-semibold text-slate-500">Priority</span>
                                    <select
                                        value={priority}
                                        onChange={(event) => {
                                            setPriority(event.target.value);
                                            setPage(1);
                                        }}
                                        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700"
                                    >
                                        {PRIORITIES.map((item) => (
                                            <option key={item}>{item === 'All Priority' ? 'All Priorities' : item}</option>
                                        ))}
                                    </select>
                                </label>
                                <label className="min-w-[160px]">
                                    <span className="mb-1 block text-xs font-semibold text-slate-500">Assignee</span>
                                    <select
                                        value={assigneeQuery}
                                        onChange={(event) => {
                                            setAssigneeQuery(event.target.value);
                                            setPage(1);
                                        }}
                                        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700"
                                    >
                                        <option value="">All Assignees</option>
                                        {assignees.map((person) => (
                                            <option key={person.key} value={person.key}>{person.name}</option>
                                        ))}
                                    </select>
                                </label>
                                <label className="min-w-[150px]">
                                    <span className="mb-1 block text-xs font-semibold text-slate-500">Due Date</span>
                                    <select
                                        value={datePreset}
                                        onChange={(event) => {
                                            setDatePreset(event.target.value);
                                            setPage(1);
                                        }}
                                        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700"
                                    >
                                        {DATE_RANGES.map((item) => (
                                            <option key={item.id} value={item.id}>{item.id === 'all' ? 'All Dates' : item.label}</option>
                                        ))}
                                    </select>
                                </label>
                            </div>
                            {loading ? (
                                <p className="text-sm text-slate-500">Loading tasks...</p>
                            ) : error ? (
                                <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>
                            ) : (
                                <TaskBoardView
                                    tasks={boardTasks}
                                    titles={titles}
                                    onOpen={(task) => router.push(taskDetailsHref(task))}
                                />
                            )}
                        </div>
                    ) : (
                    <>
                    <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                        <HeaderCountCard
                            label="My Pending Actions"
                            value={boardSummary.pendingActions}
                            tone="text-[#2563EB]"
                            active={board === 'mine' && typeFilter !== 'Project Task'}
                            onClick={() => selectBoard('mine')}
                        />
                        <HeaderCountCard
                            label="Open Tasks"
                            value={boardSummary.open}
                            tone="text-[#7C3AED]"
                            active={board === 'all' && stateFilter === 'open' && typeFilter !== 'Project Task'}
                            onClick={() => router.push(viewMode === 'board' ? '/task-manager?board=all&state=open&view=board' : '/task-manager?board=all&state=open')}
                        />
                        <HeaderCountCard
                            label="Overdue"
                            value={boardSummary.overdue}
                            tone="text-[#DC2626]"
                            active={board === 'overdue'}
                            onClick={() => selectBoard('overdue')}
                        />
                        <HeaderCountCard
                            label="Completed"
                            value={boardSummary.completed}
                            tone="text-[#16A34A]"
                            active={board === 'completed'}
                            onClick={() => selectBoard('completed')}
                        />
                    </div>

                    <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                        {categorySummary.map((item) => {
                            const tone = item.type === 'System Task'
                                ? { accent: 'bg-[#2563EB]', value: 'text-[#2563EB]', label: 'System Tasks' }
                                : item.type === 'Workflow Task'
                                    ? { accent: 'bg-[#7C3AED]', value: 'text-[#7C3AED]', label: 'Workflow Tasks' }
                                    : item.type === 'General Task'
                                        ? { accent: 'bg-[#D97706]', value: 'text-[#D97706]', label: 'General Tasks' }
                                        : { accent: 'bg-[#16A34A]', value: 'text-[#16A34A]', label: 'Project Tasks' };
                            return (
                                <TypeHeaderCard
                                    key={item.type}
                                    label={tone.label}
                                    open={item.open}
                                    accent={tone.accent}
                                    valueTone={tone.value}
                                    active={item.type === 'Project Task' ? typeFilter === 'Project Task' : typeFilter === item.type}
                                    onClick={() => {
                                        if (item.type === 'Project Task') showProjectTasks('');
                                        else router.push(taskManagerListHref({ board: 'all', type: item.type, view: viewMode }));
                                    }}
                                />
                            );
                        })}
                    </div>

                    <div className="mb-4 flex flex-wrap items-center gap-3">
                        <div className="flex min-w-[min(100%,320px)] flex-1 items-center gap-2">
                            <div className="relative min-w-0 flex-1">
                                <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                <input
                                    value={query}
                                    onChange={(event) => {
                                        setQuery(event.target.value);
                                        setPage(1);
                                    }}
                                    placeholder="Search by task name, number..."
                                    aria-label="Search tasks"
                                    className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-[calc(13px*var(--erp-ui))] text-slate-700 outline-none placeholder:text-slate-400 focus:border-blue-400"
                                />
                            </div>
                            {board !== 'review' && board !== 'completed' && board !== 'cancelled' && board !== 'acceptance' && board !== 'overdue' && board !== 'reassigned' ? (
                                <select
                                    value={stateFilter}
                                    onChange={(event) => {
                                        const next = event.target.value;
                                        setStateFilter(next);
                                        if (next === 'closed') setStatus('All Status');
                                        setPage(1);
                                    }}
                                    aria-label="Open or closed tasks"
                                    className="h-9 w-[110px] shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-[calc(13px*var(--erp-ui))] text-slate-700"
                                >
                                    {(board === 'all' ? [{ id: 'all', label: 'All' }, ...STATE_FILTERS] : STATE_FILTERS).map((item) => (
                                        <option key={item.id} value={item.id}>{item.label}</option>
                                    ))}
                                </select>
                            ) : null}
                            {typeFilter === 'Project Task' ? null : (
                            <select
                                value={typeFilter}
                                onChange={(event) => {
                                    const next = event.target.value;
                                    setTypeFilter(next);
                                    if (next !== 'Project Task') setProjectBucket('');
                                    setPage(1);
                                }}
                                aria-label="Task type"
                                className="h-9 w-[158px] shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-[calc(13px*var(--erp-ui))] text-slate-700"
                            >
                                {TYPE_FILTERS.filter((item) => item !== 'Project Task').map((item) => (
                                    <option key={item}>{item}</option>
                                ))}
                            </select>
                            )}
                            <select
                                value={priority}
                                onChange={(event) => {
                                    setPriority(event.target.value);
                                    setPage(1);
                                }}
                                aria-label="Priority"
                                className="h-9 shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-[calc(13px*var(--erp-ui))] text-slate-700"
                            >
                                {PRIORITIES.map((item) => (
                                    <option key={item}>{item}</option>
                                ))}
                            </select>
                        </div>
                    </div>

                    <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm">
                        {board === 'all' ? (
                        <div className="flex flex-nowrap items-center gap-2 overflow-x-auto border-b border-slate-100 px-4 py-3">
                            <PersonFilter
                                value={requesterQuery}
                                people={requesters}
                                emptyLabel="Requester"
                                searchPlaceholder="Search requester"
                                ariaLabel="Requester"
                                onChange={(next) => {
                                    setRequesterQuery(next);
                                    setPage(1);
                                }}
                            />
                            <PersonFilter
                                value={assigneeQuery}
                                people={assignees}
                                emptyLabel="Assignee"
                                searchPlaceholder="Search assignee"
                                ariaLabel="Assignee"
                                onChange={(next) => {
                                    setAssigneeQuery(next);
                                    setPage(1);
                                }}
                            />
                            <select
                                value={scope}
                                onChange={(event) => {
                                    setScope(event.target.value);
                                    setPage(1);
                                }}
                                aria-label="My task or all tasks"
                                className="h-9 shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-[calc(13px*var(--erp-ui))] text-slate-700"
                            >
                                {SCOPES.map((item) => (
                                    <option key={item}>{item}</option>
                                ))}
                            </select>
                            <select
                                value={datePreset}
                                onChange={(event) => {
                                    setDatePreset(event.target.value);
                                    setPage(1);
                                }}
                                aria-label="Date range"
                                title="Matches the request date, the original completion date, or the changed completion date"
                                className="h-9 shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-[calc(13px*var(--erp-ui))] text-slate-700"
                            >
                                {DATE_RANGES.map((item) => (
                                    <option key={item.id} value={item.id}>{item.label}</option>
                                ))}
                            </select>
                            {datePreset === 'custom' ? (
                                <>
                                    <label className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2">
                                        <span className="text-[calc(11px*var(--erp-ui))] font-semibold text-slate-400">Start</span>
                                        <input
                                            type="date"
                                            value={fromDate}
                                            max={toDate || undefined}
                                            onChange={(event) => {
                                                const next = event.target.value;
                                                setFromDate(next);
                                                if (next && toDate && next > toDate) setToDate(next);
                                                setPage(1);
                                            }}
                                            aria-label="Start date"
                                            className="bg-transparent text-[calc(13px*var(--erp-ui))] text-slate-700 outline-none"
                                        />
                                    </label>
                                    <label className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2">
                                        <span className="text-[calc(11px*var(--erp-ui))] font-semibold text-slate-400">End</span>
                                        <input
                                            type="date"
                                            value={toDate}
                                            min={fromDate || undefined}
                                            onChange={(event) => {
                                                setToDate(event.target.value);
                                                setStateFilter('open');
                                                setPage(1);
                                            }}
                                            aria-label="End date"
                                            title="Open tasks from the start date through this date. Completed and closed tasks stay hidden."
                                            className="bg-transparent text-[calc(13px*var(--erp-ui))] text-slate-700 outline-none"
                                        />
                                    </label>
                                </>
                            ) : null}
                            <select
                                value={status}
                                onChange={(event) => {
                                    setStatus(event.target.value);
                                    setPage(1);
                                }}
                                aria-label="Status"
                                className="h-9 shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-[calc(13px*var(--erp-ui))] text-slate-600"
                            >
                                {status === 'Overdue' ? <option value="Overdue" hidden>Pending Due</option> : null}
                                {STATUSES.map((item) => (
                                    <option key={item.value} value={item.value}>{item.label}</option>
                                ))}
                            </select>
                            <button
                                type="button"
                                onClick={resetFilters}
                                className="h-9 shrink-0 px-2 text-[calc(13px*var(--erp-ui))] font-semibold text-[#2563EB]"
                            >
                                Reset
                            </button>
                            {typeFilter === 'Project Task' ? (
                                <div className="ml-1 flex h-9 shrink-0 overflow-hidden rounded-lg border border-slate-200" role="group" aria-label="Expand or collapse projects">
                                    <button
                                        type="button"
                                        onClick={expandAllGroups}
                                        aria-pressed={allGroupsOpen && Object.keys(groupOverride).length === 0}
                                        className={`h-9 px-3 text-[calc(13px*var(--erp-ui))] font-semibold ${allGroupsOpen && Object.keys(groupOverride).length === 0 ? 'bg-indigo-50 text-indigo-700' : 'bg-white text-slate-700 hover:bg-slate-50'}`}
                                    >
                                        Expand all
                                    </button>
                                    <button
                                        type="button"
                                        onClick={collapseAllGroups}
                                        aria-pressed={!allGroupsOpen && Object.keys(groupOverride).length === 0}
                                        className={`h-9 border-l border-slate-200 px-3 text-[calc(13px*var(--erp-ui))] font-semibold ${!allGroupsOpen && Object.keys(groupOverride).length === 0 ? 'bg-indigo-50 text-indigo-700' : 'bg-white text-slate-700 hover:bg-slate-50'}`}
                                    >
                                        Collapse all
                                    </button>
                                </div>
                            ) : null}
                        </div>
                        ) : null}

                        {error && (
                            <div className="mx-4 mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                                {error}
                            </div>
                        )}

                        <div className="overflow-x-auto">
                            <table className="min-w-[1100px] w-full text-left">
                                <thead>
                                    <tr className="border-b border-slate-100 text-[calc(12px*var(--erp-ui))] font-semibold text-slate-400">
                                        <th className="w-10 px-4 py-3">
                                            <input
                                                type="checkbox"
                                                checked={allPageSelected}
                                                onChange={toggleAllPage}
                                                aria-label="Select tasks on this page"
                                            />
                                        </th>
                                        <SortableTh label="Task No" columnKey="taskNumber" sortKey={sortKey} sortDirection={sortDirection} onSort={sortBy} className="px-3 py-3" />
                                        <SortableTh label="Task Name" columnKey="name" sortKey={sortKey} sortDirection={sortDirection} onSort={sortBy} className="px-3 py-3" />
                                        {typeFilter === 'Project Task' ? null : (
                                            <SortableTh label="Task Type" columnKey="type" sortKey={sortKey} sortDirection={sortDirection} onSort={sortBy} className="px-3 py-3" />
                                        )}
                                        <SortableTh label={dateColumnLabel(board)} columnKey="listDate" sortKey={sortKey} sortDirection={sortDirection} onSort={sortBy} className="px-3 py-3" />
                                        <SortableTh label="Task Owner" columnKey="requester" sortKey={sortKey} sortDirection={sortDirection} onSort={sortBy} className="px-3 py-3" />
                                        <SortableTh label="Assignee" columnKey="assignee" sortKey={sortKey} sortDirection={sortDirection} onSort={sortBy} className="px-3 py-3" />
                                        <SortableTh label="Completion Date" columnKey="completionDate" sortKey={sortKey} sortDirection={sortDirection} onSort={sortBy} className="px-3 py-3" />
                                        <SortableTh label="Priority" columnKey="priority" sortKey={sortKey} sortDirection={sortDirection} onSort={sortBy} className="px-3 py-3" />
                                        <SortableTh label="Status" columnKey="status" sortKey={sortKey} sortDirection={sortDirection} onSort={sortBy} className="px-3 py-3" />
                                        <th className="px-3 py-3 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {loading && (
                                        <tr>
                                            <td colSpan={typeFilter === 'Project Task' ? 10 : 11} className="px-4 py-16 text-center text-sm text-slate-500">
                                                Loading notifications...
                                            </td>
                                        </tr>
                                    )}
                                    {!loading && pageRows.length === 0 && (
                                        <tr>
                                            <td colSpan={typeFilter === 'Project Task' ? 10 : 11} className="px-4 py-16 text-center text-sm text-slate-500">
                                                No notifications match these filters.
                                            </td>
                                        </tr>
                                    )}
                                    {!loading &&
                                        pageBlocks.map((block) => {
                                            if (block.type !== 'tree') return renderTaskRow(block.task);
                                            const open = groupIsOpen(block.workOrderNo);
                                            return (
                                                <Fragment key={`wo-${block.workOrderNo}`}>
                                                    {renderTaskRow(block.root, false, {
                                                        open,
                                                        count: block.leaves.length,
                                                        toggle: () => toggleGroup(block.workOrderNo),
                                                    })}
                                                    {open ? block.leaves.map((task) => renderTaskRow(task, true)) : null}
                                                </Fragment>
                                            );
                                        })}
                                </tbody>
                            </table>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[calc(13px*var(--erp-ui))] text-slate-500">
                            <div className="flex flex-wrap items-center gap-3">
                                <p>
                                    Showing {sorted.length === 0 ? 0 : start + 1} to {Math.min(start + pageRows.length, sorted.length)} of {sorted.length} tasks
                                </p>
                                <select
                                    value={pageSizeChoice}
                                    onChange={(event) => {
                                        setPageSizeChoice(event.target.value);
                                        setPage(1);
                                    }}
                                    aria-label="Tasks per page"
                                    className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-[calc(13px*var(--erp-ui))] text-slate-600"
                                >
                                    {PAGE_SIZE_OPTIONS.map((item) => (
                                        <option key={item.id} value={item.id}>{item.label} / page</option>
                                    ))}
                                </select>
                            </div>
                            <div className="flex items-center gap-1">
                                {pageList(safePage, pageCount).map((item, index) =>
                                    item === '…' ? (
                                        <span key={`gap-${index}`} className="px-1.5 text-slate-400">
                                            ...
                                        </span>
                                    ) : (
                                        <button
                                            key={item}
                                            type="button"
                                            onClick={() => setPage(item)}
                                            className={`h-8 min-w-8 rounded-lg px-2 text-[calc(13px*var(--erp-ui))] font-semibold ${
                                                item === safePage
                                                    ? 'bg-[#2563EB] text-white'
                                                    : 'text-slate-600 hover:bg-slate-100'
                                            }`}
                                        >
                                            {item}
                                        </button>
                                    ),
                                )}
                            </div>
                        </div>
                    </div>
                    </>
                    )}
                </div>
            </div>
            <CreateTaskModal
                open={createOpen || Boolean(editTask) || Boolean(assignTask)}
                initialTask={assignTask || editTask}
                mode={assignTask ? 'assign' : editTask ? 'edit' : 'create'}
                onClose={() => {
                    setCreateOpen(false);
                    setEditTask(null);
                    setAssignTask(null);
                }}
                onCreated={(created) => {
                    if (!editTask && !assignTask) {
                        setScope('My Task');
                        setTypeFilter(displayTaskType(created?.taskType || created?.taskCategory) || 'All Types');
                        setQuery('');
                        setRequesterQuery('');
                        setAssigneeQuery('');
                        setDatePreset('all');
                        setFromDate('');
                        setToDate('');
                        setStatus('Pending');
                        setPriority(created?.priority || 'All Priority');
                    }
                    setPage(1);
                    load();
                }}
            />
            {openMenu && (
                <div
                    className="fixed z-50 w-40 rounded-lg border border-slate-200 bg-white py-1 text-left shadow-lg"
                    style={{ top: openMenu.top, left: Math.max(8, openMenu.left) }}
                    onClick={(event) => event.stopPropagation()}
                >
                    {[
                        { id: 'return', label: 'Return to assignee' },
                        { id: 'edit', label: 'Edit' },
                        { id: 'assign', label: 'Assign' },
                    ].map((item) => {
                        const task = tasks.find((row) => row.actionId === openMenu.id);
                        if (item.id === 'return' && !task?.canReturn) return null;
                        if (item.id === 'edit' && !task?.canEdit) return null;
                        if (item.id === 'assign' && !task?.canAssign) return null;
                        return (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                    setOpenMenu(null);
                                    if (!task) return;
                                    if (item.id === 'edit') {
                                        setEditTask(task);
                                    } else if (item.id === 'assign') {
                                        setAssignTask(task);
                                    } else if (item.id === 'return') {
                                        const href = taskDetailsHref(task);
                                        router.push(href.includes('?') ? `${href}&return=1` : `${href}?return=1`);
                                    }
                                }}
                                className="block w-full px-3 py-2 text-left text-[calc(13px*var(--erp-ui))] text-slate-700 hover:bg-slate-50"
                            >
                                {item.label}
                            </button>
                        );
                    })}
                </div>
            )}
            {deleteTask && (
                <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 p-4">
                    <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-2xl">
                        <h2 className="text-base font-semibold text-slate-800">Delete task</h2>
                        <p className="mt-2 text-sm text-slate-600">
                            Delete {deleteTask.taskNumber ? `${deleteTask.taskNumber} — ` : ''}{deleteTask.taskName}?{' '}
                            {['General Task', 'Project Task'].includes(displayTaskType(deleteTask.taskCategory))
                                ? 'This removes the task and its notifications.'
                                : 'This removes the task, its workflow, and its notifications. The record behind it stays.'}
                            {isSystemSuperUser()
                                ? ' The assignee will be emailed that admin deleted this task and they no longer need to work on it.'
                                : ''}
                        </p>
                        <div className="mt-4 flex justify-end gap-2">
                            <button
                                type="button"
                                disabled={deleting}
                                onClick={() => setDeleteTask(null)}
                                className="h-9 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={deleting}
                                onClick={async () => {
                                    setDeleting(true);
                                    try {
                                        const deleted = await axiosInstance.delete(
                                            `/Employee/task-manager/tasks/${encodeURIComponent(deleteTask.actionId)}`,
                                            { skipToast: true },
                                        );
                                        toast({
                                            title: 'Task deleted',
                                            description: deletedTaskToastDescription(
                                                displayTaskType(deleteTask.taskCategory),
                                                deleted?.data,
                                            ),
                                        });
                                        setDeleteTask(null);
                                        refreshAfterTaskDelete();
                                        load();
                                    } catch (err) {
                                        toast({
                                            title: 'Could not delete the task',
                                            description: err?.response?.data?.message || 'Try again.',
                                        });
                                    } finally {
                                        setDeleting(false);
                                    }
                                }}
                                className="h-9 rounded-lg bg-rose-600 px-3 text-sm font-semibold text-white disabled:opacity-60"
                            >
                                {deleting ? 'Deleting...' : 'Delete'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default function TaskManagerPage() {
    return (
        <PermissionGuard moduleIds={['task_manager', 'hrm']} permissionType="view">
            <Suspense fallback={<div className="flex min-h-screen items-center justify-center text-sm text-slate-500">Loading...</div>}>
                <TaskManagerContent />
            </Suspense>
        </PermissionGuard>
    );
}
