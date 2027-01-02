'use client';

import { useEffect, useState } from 'react';
import {
    Briefcase,
    Building2,
    Calendar,
    Clock,
    FileText,
    Flag,
    GitBranch,
    IdCard,
    LayoutGrid,
    List,
    ExternalLink,
    Tag,
    UserRound,
    X,
} from 'lucide-react';
import axiosInstance from '@/utils/axios';
import LinkedText from '@/app/task-manager/linkedText';
import { taskNameLines } from '@/app/task-manager/taskNameLines';
import { listedTaskNumber, taskNameWithChecklistSection, workOrderPendingTitle } from '@/app/task-manager/workOrderTaskLabel';
import { taskStatusPresentation } from '@/app/task-manager/pendingHoldLine';
import { pinnedAssignee, viewerRequestedTask } from '@/app/task-manager/taskInbox';
import { employeeListName } from '@/app/task-manager/taskRolePeople';

const STATUS_STYLE = {
    Pending: 'bg-yellow-100 text-yellow-800',
    'Pending Due': 'bg-yellow-100 text-yellow-800',
    Overdue: 'bg-yellow-100 text-yellow-800',
    'In Progress': 'bg-yellow-100 text-yellow-800',
    Reopened: 'bg-yellow-100 text-yellow-800',
    'Pending Review': 'bg-yellow-100 text-yellow-800',
    Open: 'bg-yellow-100 text-yellow-800',
    'On Hold': 'bg-yellow-100 text-yellow-800',
    Completed: 'bg-emerald-50 text-emerald-600',
    Closed: 'bg-slate-100 text-slate-700',
    Cancelled: 'bg-slate-100 text-slate-500',
    Rejected: 'bg-rose-50 text-rose-600',
};

const PRIORITY_STYLE = {
    High: 'bg-rose-50 text-rose-600',
    Medium: 'bg-amber-50 text-amber-700',
    Low: 'bg-emerald-50 text-emerald-700',
};

function formatWhen(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZone: 'Asia/Dubai',
    }).format(date);
}

function formatDay(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'Asia/Dubai',
    }).format(date);
}

function formatTimelineWhen(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    const day = new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'Asia/Dubai',
    }).format(date).replace(',', '');
    const clock = new Intl.DateTimeFormat('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Asia/Dubai',
    }).format(date).replace(' ', '');
    return `${day} ${clock}`;
}

function assignedNameFromDetail(detail) {
    const match = String(detail || '').match(/(?:assigned to|changed to)\s+(.+?)\.?$/i);
    return match ? match[1].replace(/\.$/, '').trim() : '';
}

function timelineTitle(event) {
    if (event === 'Created') return 'Task created';
    if (event === 'Assigned' || event === 'Reassigned') return 'Task assigned';
    if (event === 'Edited') return 'Task edited';
    if (event === 'Completion Date') return 'Due date changed';
    if (event === 'Returned') return 'Task returned';
    if (event === 'Pending Review') return 'Sent for review';
    if (event === 'Completed') return 'Task completed';
    if (event === 'Closed') return 'Task closed';
    if (event === 'Rejected' || event === 'Cancelled') return 'Task cancelled';
    if (event === 'Reopened') return 'Task reopened';
    if (event === 'Approved') return 'Task approved';
    if (event === 'Close Request' || event === 'Request Closed') return 'Close requested';
    if (event === 'Status') return 'Status changed';
    return event || 'Task updated';
}

function dueDateWording(text) {
    return String(text || '').replace(/completion date/gi, (match) => {
        if (match === 'Completion Date') return 'Due Date';
        if (match === 'Completion date') return 'Due date';
        if (match === 'COMPLETION DATE') return 'DUE DATE';
        return 'due date';
    })
        .replace(/The status is Rejected/gi, 'The status is Cancelled')
        .replace(/The status becomes Rejected/gi, 'The status becomes Cancelled');
}

function timelineNote(event, detail, actorName) {
    const shownDetail = dueDateWording(detail);
    if (event === 'Created') return actorName ? `by ${actorName}` : '';
    if (event === 'Assigned' || event === 'Reassigned') {
        const name = assignedNameFromDetail(detail);
        return name ? `to ${name}` : (actorName ? `by ${actorName}` : '');
    }
    if (actorName && shownDetail) return `${shownDetail} · ${actorName}`;
    return shownDetail || (actorName ? `by ${actorName}` : '');
}

function activityTimelineItems(task, { isSubtask = false, assigneeLabel = '' } = {}) {
    const items = [];
    const history = Array.isArray(task?.history) ? task.history : [];
    const skip = new Set(['Comment', 'Work Update', 'Requester Notified']);
    let hasCreated = false;
    let hasAssigned = false;

    history.forEach((entry, index) => {
        const event = String(entry?.event || '').trim();
        if (!event || skip.has(event)) return;
        if (event === 'Created') hasCreated = true;
        if (event === 'Assigned' || event === 'Reassigned') hasAssigned = true;
        items.push({
            key: `history-${entry?.createdAt || index}-${index}`,
            title: timelineTitle(event),
            note: timelineNote(event, entry?.detail, entry?.actorName),
            at: entry?.createdAt || task?.requestDate,
        });
        if (event === 'Created' && !history.some((row) => row?.event === 'Assigned' || row?.event === 'Reassigned')) {
            const assignedName = assignedNameFromDetail(entry?.detail) || assigneeLabel;
            if (assignedName) {
                hasAssigned = true;
                items.push({
                    key: `history-assigned-${entry?.createdAt || index}`,
                    title: 'Task assigned',
                    note: `to ${assignedName}`,
                    at: entry?.createdAt || task?.requestDate,
                });
            }
        }
    });

    if (!hasCreated) {
        const creator = task?.parentTaskKey
            ? (task?.requesterName || task?.taskOwnerName || 'System')
            : (task?.taskOwnerName || task?.requesterName || 'System');
        items.push({
            key: 'fallback-created',
            title: 'Task created',
            note: `by ${creator}`,
            at: task?.requestDate || task?.createdAt,
        });
    }
    if (!hasAssigned && assigneeLabel) {
        items.push({
            key: 'fallback-assigned',
            title: 'Task assigned',
            note: `to ${assigneeLabel}`,
            at: task?.requestDate || task?.createdAt,
        });
    }

    if (!isSubtask) {
        (Array.isArray(task?.subtasks) ? task.subtasks : []).forEach((subtask, index) => {
            const label = [subtask.taskNumber, subtask.taskName].filter(Boolean).join(' · ') || 'Subtask';
            const by = subtask.requestedByName ? `by ${subtask.requestedByName}` : '';
            const to = subtask.assigneeName ? `to ${subtask.assigneeName}` : '';
            items.push({
                key: `subtask-${subtask.actionId || index}`,
                title: 'Subtask created',
                note: [label, by || to].filter(Boolean).join(' · '),
                at: subtask.createdAt,
            });
        });
    }

    return items.sort((a, b) => new Date(a.at || 0) - new Date(b.at || 0));
}

function descriptionParts(text) {
    const lines = String(text || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const intro = [];
    const rows = [];
    lines.forEach((line) => {
        const match = line.match(/^([^:]{1,40}):\s*(.+)$/);
        if (match) rows.push({ label: match[1].trim(), value: match[2].trim() });
        else intro.push(line);
    });
    return { intro, rows };
}

function overviewDescriptionText(view, rawDescription) {
    const whatToDo = view.rows.find((row) => row.label === 'What to do');
    if (whatToDo?.value) return whatToDo.value;
    if (view.intro.length) return view.intro.join(' ');
    if (!view.rows.length) return String(rawDescription || '').trim();
    return '';
}

function overviewLabel(label, task) {
    if (/^change requested$/i.test(label)) return 'Changes requested';
    const profileTask = /profile activation/i.test(`${task?.requestType || ''} ${task?.taskName || ''}`);
    if (label === 'Reason' && profileTask) return 'Reason for Reactivation';
    if (/^completion date$/i.test(label)) return 'Due Date';
    return label;
}

function overviewRowIcon(label) {
    const key = String(label || '').toLowerCase();
    if (key.includes('employee id') || key.includes('company id') || key.includes('account')) return IdCard;
    if (key.includes('department') || key === 'company') return Building2;
    if (key.includes('designation')) return Briefcase;
    if (key.includes('change') || key.includes('item')) return List;
    if (key.includes('employee') || key.includes('request') || key.includes('assignee') || key.includes('owner')) return UserRound;
    if (key.includes('date') || key.includes('expiry') || key === 'from' || key === 'to') return Calendar;
    return FileText;
}

function overviewDetailRows(view, task, assigneeLabel) {
    const rows = view.rows
        .filter((row) => row.label !== 'What to do')
        .map((row) => ({
            label: overviewLabel(row.label, task),
            value: row.value,
        }));
    if (rows.length) return rows;
    return [
        { label: 'Task Name', value: task.taskName || '' },
        { label: 'Requested by', value: task.requesterName || task.taskOwnerName || '' },
        { label: 'Assignee', value: assigneeLabel || '' },
        { label: 'Department', value: task.department || '' },
        { label: 'Priority', value: task.priority || '' },
        { label: 'Due Date', value: formatDay(task.completionDate) },
    ].filter((row) => row.value && row.value !== '—');
}

function DetailRow({ icon: Icon, label, value, pill }) {
    return (
        <div className="grid grid-cols-[minmax(110px,0.95fr)_minmax(0,1.05fr)] items-center gap-2 py-1.5 text-sm">
            <p className="flex items-center gap-1.5 text-slate-500">
                {Icon ? <Icon size={14} className="shrink-0 text-slate-400" /> : null}
                {label}
            </p>
            {pill ? (
                <span className={`w-fit rounded-full px-2 py-0.5 text-xs font-semibold ${pill}`}>{value || '—'}</span>
            ) : (
                <p className="min-w-0 wrap-normal font-medium text-slate-800">{value || '—'}</p>
            )}
        </div>
    );
}

function ActivityTimeline({ items }) {
    if (!items.length) return null;
    return (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="mb-3 flex items-center gap-2 font-semibold text-[#2563EB]">
                <GitBranch size={16} /> Activity Timeline
            </p>
            <ol className="relative max-h-[240px] space-y-4 overflow-y-auto pl-1">
                {items.map((item, index) => (
                    <li key={item.key} className="relative flex gap-3">
                        <div className="flex w-3 shrink-0 flex-col items-center">
                            <span className="mt-1.5 h-2.5 w-2.5 rounded-full bg-[#2563EB]" />
                            {index < items.length - 1 ? <span className="mt-1 w-px flex-1 bg-slate-200" /> : null}
                        </div>
                        <div className="min-w-0 flex-1 pb-1">
                            <div className="flex items-start justify-between gap-3">
                                <p className="text-sm font-semibold text-slate-800">{item.title}</p>
                                <p className="shrink-0 text-xs text-slate-400">{formatTimelineWhen(item.at)}</p>
                            </div>
                            {item.note ? <p className="mt-0.5 text-xs text-slate-500">{item.note}</p> : null}
                        </div>
                    </li>
                ))}
            </ol>
        </div>
    );
}

function readViewer() {
    try {
        const raw = localStorage.getItem('user') || localStorage.getItem('employeeUser');
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

export default function TaskOverviewModal({ taskKey, displayNumber = '', listReturnHref = '', onClose }) {
    const [task, setTask] = useState(null);
    const [error, setError] = useState('');
    const [viewer, setViewer] = useState(null);

    useEffect(() => {
        setViewer(readViewer());
    }, []);

    useEffect(() => {
        if (!taskKey) return undefined;
        let cancelled = false;
        setTask(null);
        setError('');
        axiosInstance.get(`/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}`, { skipToast: true })
            .then((res) => {
                if (!cancelled) setTask(res.data?.task || null);
            })
            .catch((err) => {
                if (!cancelled) setError(err?.response?.data?.message || 'Could not load this task.');
            });
        return () => {
            cancelled = true;
        };
    }, [taskKey]);

    useEffect(() => {
        const onKey = (event) => {
            if (event.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    if (!taskKey) return null;

    const isSubtask = Boolean(String(task?.parentTaskKey || '').trim());
    const pendingTitle = task
        ? workOrderPendingTitle(task, employeeListName(task.mainAssigneeName || task.assigneeName || ''))
        : '';
    const nameLines = task
        ? taskNameLines(task, taskNameWithChecklistSection(task, pendingTitle || task.taskName))
        : [];
    const shownNumber = displayNumber
        || (task ? listedTaskNumber(task) : '')
        || task?.taskNumber
        || '';
    const presented = task ? taskStatusPresentation(task, viewerRequestedTask(task, viewer)) : null;
    const statusText = presented?.text || '';
    const statusTone = STATUS_STYLE[presented?.tone] || 'bg-slate-100 text-slate-600';
    const pinned = task ? pinnedAssignee(task) : null;
    const assigneeLabel = pinned?.name || task?.assigneeName || task?.mainAssigneeName || '';
    const descriptionView = descriptionParts(task?.description);
    const overviewText = task ? overviewDescriptionText(descriptionView, task.description) : '';
    const overviewRows = task ? overviewDetailRows(descriptionView, task, assigneeLabel) : [];
    const timelineItems = task ? activityTimelineItems(task, { isSubtask, assigneeLabel }) : [];
    const taskType = isSubtask
        ? 'General Task'
        : (task?.taskCategory === 'Work Flow Task' ? 'Workflow Task' : (task?.taskCategory || '—'));
    const detailsQuery = new URLSearchParams();
    if (task?.taskNumber) detailsQuery.set('no', task.taskNumber);
    if (shownNumber) detailsQuery.set('label', shownNumber);
    const listReturn = String(listReturnHref || '').trim();
    if (listReturn === '/task-manager' || listReturn.startsWith('/task-manager?')) {
        detailsQuery.set('return', listReturn);
    }
    const detailsHref = `/task-manager/${encodeURIComponent(task?.actionId || taskKey)}${detailsQuery.toString() ? `?${detailsQuery.toString()}` : ''}`;

    return (
        <div
            className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/45 p-4"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="task-overview-title"
                className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
                    <h2 id="task-overview-title" className="text-[16px] font-semibold text-slate-900">Task Overview</h2>
                    <div className="flex items-center gap-2">
                        <a
                            href={detailsHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                        >
                            <ExternalLink size={14} />
                            Open task
                        </a>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close"
                            className="rounded-md p-1 text-slate-400 hover:bg-slate-50 hover:text-slate-700"
                        >
                            <X size={18} />
                        </button>
                    </div>
                </div>

                <div className="overflow-y-auto px-5 py-4">
                    {error ? (
                        <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>
                    ) : !task ? (
                        <p className="text-sm text-slate-500">Loading task...</p>
                    ) : (
                        <div className="space-y-4">
                            <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                    <h3 className="text-lg font-bold leading-tight text-slate-900">
                                        {shownNumber ? `${shownNumber} | ` : ''}{nameLines[0]}
                                    </h3>
                                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold leading-5 ${statusTone}`}>
                                        {statusText}
                                    </span>
                                </div>
                                {nameLines.length > 1 ? (
                                    <p className="mt-1 text-sm text-slate-500">{nameLines.slice(1).join(' · ')}</p>
                                ) : null}
                                {task.parentTaskKey ? (
                                    <p className="mt-1 text-sm font-semibold text-[#2563EB]">
                                        Under {task.parentTaskNumber || task.parentTaskName || 'main task'}
                                    </p>
                                ) : null}
                            </div>

                            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(240px,0.75fr)]">
                                <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-700">
                                    <p className="flex items-center gap-2 text-base font-semibold text-slate-800">
                                        <FileText size={16} className="text-[#2563EB]" />
                                        Task Description
                                    </p>
                                    {overviewText ? (
                                        <LinkedText text={overviewText} className="mt-2 block font-semibold leading-6 text-slate-800" />
                                    ) : (
                                        <p className="mt-2 leading-6 text-slate-500">No description.</p>
                                    )}
                                    {overviewRows.length ? (
                                        <div className="mt-3 border-t border-slate-200">
                                            {overviewRows.map((row) => {
                                                const Icon = overviewRowIcon(row.label);
                                                return (
                                                    <div
                                                        key={`${row.label}-${row.value}`}
                                                        className="grid grid-cols-[minmax(140px,0.72fr)_minmax(0,1.28fr)] items-center gap-3 border-b border-slate-200 py-3"
                                                    >
                                                        <p className="flex items-center gap-2 text-slate-600">
                                                            <Icon size={15} className="shrink-0 text-slate-400" />
                                                            {row.label}
                                                        </p>
                                                        <LinkedText text={row.value} className="font-medium text-slate-800" />
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ) : null}
                                </div>

                                <aside className="space-y-4">
                                    <div className="rounded-xl border border-slate-200 bg-white p-4">
                                        <p className="mb-3 flex items-center gap-2 font-semibold text-slate-800">
                                            <FileText size={16} className="text-[#2563EB]" /> Task Details
                                        </p>
                                        <DetailRow icon={FileText} label="Task Type" value={taskType} />
                                        <DetailRow
                                            icon={Flag}
                                            label="Priority"
                                            value={task.priority}
                                            pill={PRIORITY_STYLE[task.priority] || 'bg-slate-100 text-slate-600'}
                                        />
                                        <DetailRow
                                            icon={UserRound}
                                            label="Requester"
                                            value={task.parentTaskKey ? (task.requesterName || task.taskOwnerName) : (task.taskOwnerName || task.requesterName)}
                                        />
                                        <DetailRow icon={UserRound} label="Assignee" value={assigneeLabel || '—'} />
                                        <DetailRow icon={Tag} label="Category" value={task.department || '—'} />
                                        <DetailRow icon={LayoutGrid} label="Module" value={task.moduleLabel || task.relatedTo || '—'} />
                                        <DetailRow icon={Calendar} label="Due Date" value={formatDay(task.completionDate)} />
                                        <DetailRow icon={Clock} label="Last Updated" value={formatWhen(task.updatedAt || task.requestDate)} />
                                    </div>
                                    <ActivityTimeline items={timelineItems} />
                                </aside>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
