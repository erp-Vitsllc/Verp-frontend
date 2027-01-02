'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
    AlertTriangle,
    Briefcase,
    Building2,
    Calendar,
    Check,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    CircleCheck,
    Clock,
    ExternalLink,
    FileText,
    Flag,
    GitBranch,
    IdCard,
    LayoutGrid,
    List,
    Mail,
    MessageCircle,
    MoreHorizontal,
    Paperclip,
    Pencil,
    RefreshCw,
    Tag,
    Trash2,
    Unlink,
    UserPlus,
    UserRound,
    X,
} from 'lucide-react';
import CreateTaskModal from '@/app/task-manager/CreateTaskModal';
import Sidebar from '@/components/Sidebar';
import Navbar from '@/components/Navbar';
import PermissionGuard from '@/components/PermissionGuard';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { useListReturnBack } from '@/hooks/useListReturnBack';
import { useRegisterErpBackHandler } from '@/contexts/ErpBackHandlerContext';
import { handleNavigateFromTaskSectionClick } from '@/utils/listReturnNavigation';
import LinkedText from '@/app/task-manager/linkedText';
import { taskNameLines } from '@/app/task-manager/taskNameLines';
import { listedTaskNumber, taskNameWithChecklistSection, workOrderPendingTitle } from '@/app/task-manager/workOrderTaskLabel';
import { listStatus, taskStatusPresentation } from '@/app/task-manager/pendingHoldLine';
import { pinnedAssignee, taskWaitingOnRequester, viewerRequestedTask } from '@/app/task-manager/taskInbox';
import { isSystemSuperUser } from '@/utils/permissions';
import { toNextImageProfileSrc } from '@/utils/employeeProfileImage';
import { buildEmployeeProfileHref } from '@/utils/employeeProfileHref';
import { latestTaskFirst, readTaskNavOrder, saveTaskNavOrder, taskNavIndex, taskNavRows } from '@/app/task-manager/taskManagerNav';

const TABS = [
    { id: 'overview', label: 'Overview', icon: FileText },
    { id: 'updates', label: 'Work Updates', icon: MessageCircle },
    { id: 'email', label: 'Emails', icon: Mail },
];

const PENDING_STYLE = 'bg-yellow-100 text-yellow-800';

const STATUS_STYLE = {
    Pending: PENDING_STYLE,
    'Pending Due': PENDING_STYLE,
    Overdue: PENDING_STYLE,
    'In Progress': PENDING_STYLE,
    Reopened: PENDING_STYLE,
    'Pending Review': PENDING_STYLE,
    Open: PENDING_STYLE,
    'On Hold': PENDING_STYLE,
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

function groupTaskPreview(current, key, number, cache) {
    const cached = cache?.get(key);
    if (cached && !cached.switching) return cached;
    if (!current) return null;
    const rows = Array.isArray(current.subtasks) ? current.subtasks : [];
    const currentKey = String(current.actionId || '').trim();
    const parentKey = String(current.parentTaskKey || '').trim() || currentKey;
    const row = rows.find((item) => String(item.actionId || '') === key);
    const shared = {
        subtasks: rows,
        notifications: current.notifications,
        switching: true,
        history: [],
        updates: [],
        comments: [],
        emails: [],
        canEdit: false,
        canCancel: false,
        canDelete: false,
        canManageTask: false,
        canDetach: false,
        canChangeCompletionDate: false,
        canAddWorkUpdate: false,
        canCompleteGeneral: false,
        canCloseUnassigned: false,
    };
    if (row) {
        return {
            ...shared,
            actionId: row.actionId,
            taskNumber: row.taskNumber || number || '',
            taskName: row.taskName || '',
            description: '',
            taskCategory: 'General Task',
            taskType: row.taskType || 'General Task',
            priority: row.priority || '',
            status: row.status || 'Pending',
            displayStatus: row.status || 'Pending',
            assigneeId: row.assigneeId || '',
            assigneeEmpId: row.assigneeEmpId || '',
            assigneeName: row.assigneeName || '',
            requesterName: row.requestedByName || '',
            requestedByName: row.requestedByName || '',
            completionDate: row.completionDate || null,
            parentTaskKey: parentKey,
            parentTaskNumber: current.parentTaskNumber || (currentKey === parentKey ? current.taskNumber : '') || '',
            parentTaskName: current.parentTaskName || (currentKey === parentKey ? current.taskName : '') || '',
        };
    }
    if (key && key === parentKey && currentKey !== parentKey) {
        return {
            ...shared,
            actionId: parentKey,
            taskNumber: current.parentTaskNumber || number || '',
            taskName: current.parentTaskName || 'Main task',
            description: '',
            taskCategory: current.taskCategory || '',
            status: 'Pending',
            displayStatus: 'Pending',
            parentTaskKey: '',
            parentTaskNumber: '',
            parentTaskName: '',
        };
    }
    return null;
}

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

function dateInputValue(value) {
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

function formatClock(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('en-US', {
        hour: 'numeric',
        minute: '2-digit',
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
    return String(text || '')
        .replace(/completion date/gi, (match) => {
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

function ActivityTimeline({ items }) {
    if (!items.length) return null;
    return (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="mb-3 flex items-center gap-2 font-semibold text-[#2563EB]">
                <GitBranch size={16} /> Activity Timeline
            </p>
            <ol className="relative max-h-[320px] space-y-4 overflow-y-auto pl-1">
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

function formatStamp(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    const day = new Intl.DateTimeFormat('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Dubai',
    }).format(date);
    return `${day}, ${formatClock(value)}`;
}

function Avatar({ name, photo, size = 'h-9 w-9' }) {
    const [failed, setFailed] = useState(false);
    const initials = String(name || '?').trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
    const src = toNextImageProfileSrc(photo);
    if (src && !failed) {
        return <img src={src} alt="" onError={() => setFailed(true)} className={`${size} rounded-full object-cover`} />;
    }
    return <span className={`flex ${size} items-center justify-center rounded-full bg-blue-100 text-xs font-semibold text-blue-700`}>{initials}</span>;
}

function UpdateAvatar({ name }) {
    const initials = String(name || 'SY').trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'SY';
    return <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-xs font-semibold text-blue-700">{initials}</span>;
}

function Toggle({ checked, onChange, label, disabled }) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label={label}
            disabled={disabled}
            onClick={() => { if (!disabled) onChange(!checked); }}
            className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:cursor-not-allowed disabled:opacity-40 ${checked ? 'bg-[#2563EB]' : 'bg-slate-300'}`}
        >
            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${checked ? 'left-5' : 'left-0.5'}`} />
        </button>
    );
}

function SourcePendingNotice({ notice, onNavigate, title }) {
    if (!notice?.message) return null;
    return (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-[#FFF8E8] px-4 py-3 text-sm text-amber-950">
            <AlertTriangle className="shrink-0 text-amber-500" size={18} />
            <div className="min-w-0 flex-1">
                {title ? <p className="font-semibold text-slate-800">{title}</p> : null}
                <p className={title ? 'mt-0.5 text-amber-900' : ''}>{notice.message}</p>
            </div>
            {notice.link ? (
                <a
                    href={notice.link}
                    onClick={(event) => onNavigate?.(event, notice.link)}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 text-sm font-semibold text-white"
                >
                    <ExternalLink size={14} /> Locate the page
                </a>
            ) : null}
        </div>
    );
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

function overviewEmployeeHref(rows, task) {
    const idRow = rows.find((row) => /employee id/i.test(row.label));
    const nameRow = rows.find((row) => /^employee$/i.test(row.label) || /employee name/i.test(row.label));
    if (idRow?.value) {
        return buildEmployeeProfileHref({ employeeId: idRow.value, name: nameRow?.value || '' });
    }
    const path = String(task?.accessPath || '');
    return path.startsWith('/emp/') ? path : '';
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

function pendingFromError(err, fallbackPath) {
    const data = err?.response?.data;
    if (!data?.sourcePending) return null;
    return {
        message: data.message || 'This task is already on Pending. You can go to the task.',
        link: data.sourceLink || fallbackPath || '',
    };
}

function assigneeCloseLabel(task, fallbackName) {
    const name = String(fallbackName || task?.assigneeName || '').trim();
    const empId = String(task?.assigneeEmpId || '').trim();
    if (name && empId && !name.includes(`(${empId})`)) return `${name} (${empId})`;
    return name || '—';
}

function RequestTaskClosureModal({ task, number, statusText, statusTone, assigneeName, busy, onClose, onSubmit }) {
    const [remarks, setRemarks] = useState('');
    const [error, setError] = useState('');
    const taskLabel = [number, task?.taskName].filter(Boolean).join(' : ') || 'Task';

    const submit = (event) => {
        event.preventDefault();
        if (!remarks.trim()) {
            setError('Completion remarks are required.');
            return;
        }
        onSubmit(remarks.trim());
    };

    return (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/45 p-4" onClick={(event) => {
            if (event.target === event.currentTarget && !busy) onClose();
        }}>
            <form
                onSubmit={submit}
                className="w-full max-w-[520px] overflow-hidden rounded-lg bg-white shadow-2xl"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
                    <h2 className="text-[16px] font-semibold text-slate-900">Request Task Closure</h2>
                    <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-50 hover:text-slate-700 disabled:opacity-60">
                        <X size={18} />
                    </button>
                </div>
                <div className="space-y-3 px-5 py-4">
                    <div className="grid grid-cols-[140px_minmax(0,1fr)] items-center gap-2 text-sm">
                        <p className="text-slate-500">Current Task</p>
                        <p className="font-medium text-slate-800">{taskLabel}</p>
                    </div>
                    <div className="grid grid-cols-[140px_minmax(0,1fr)] items-center gap-2 text-sm">
                        <p className="text-slate-500">Current Assignee</p>
                        <p className="font-medium text-slate-800">{assigneeName}</p>
                    </div>
                    <div className="grid grid-cols-[140px_minmax(0,1fr)] items-center gap-2 text-sm">
                        <p className="text-slate-500">Status</p>
                        <span className={`w-fit rounded-full px-2 py-0.5 text-xs font-semibold ${statusTone}`}>{statusText}</span>
                    </div>
                    <label className="block pt-1">
                        <span className="mb-1.5 block text-sm font-semibold text-slate-800">
                            Completion Remarks <span className="text-rose-500">*</span>
                        </span>
                        <textarea
                            value={remarks}
                            maxLength={500}
                            disabled={busy}
                            rows={3}
                            placeholder="Enter completion remarks"
                            onChange={(event) => {
                                setRemarks(event.target.value);
                                setError('');
                            }}
                            className="w-full resize-none rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-500"
                        />
                    </label>
                    {error ? <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}
                </div>
                <div className="flex justify-end gap-3 px-5 py-4">
                    <button type="button" onClick={onClose} disabled={busy} className="h-9 rounded-md border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                        Cancel
                    </button>
                    <button type="submit" disabled={busy} className="h-9 rounded-md bg-[#2563EB] px-4 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60">
                        {busy ? 'Submitting...' : 'Submit Closing Request'}
                    </button>
                </div>
            </form>
        </div>
    );
}

function NoteModal({ title, hint, submitLabel, busy, onClose, onSubmit, fieldLabel = 'Description', notice, onNavigate }) {
    const [text, setText] = useState('');
    const [error, setError] = useState('');
    return (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 p-4" onClick={(event) => {
            if (event.target === event.currentTarget && !busy) onClose();
        }}>
            <form
                onSubmit={(event) => {
                    event.preventDefault();
                    if (!text.trim()) {
                        setError(`${fieldLabel} is required.`);
                        return;
                    }
                    onSubmit(text.trim());
                }}
                className="w-full max-w-[520px] rounded-xl bg-white shadow-2xl"
            >
                <div className="flex items-center justify-between rounded-t-xl bg-[#2563EB] px-5 py-3.5 text-white">
                    <h2 className="text-[calc(16px*var(--erp-ui))] font-semibold">{title}</h2>
                    <button type="button" aria-label="Close" onClick={onClose} className="rounded-md p-1 hover:bg-white/15">
                        <X size={18} />
                    </button>
                </div>
                <div className="space-y-3 px-5 py-4">
                    <p className="text-sm text-slate-500">{hint}</p>
                    <SourcePendingNotice notice={notice} onNavigate={onNavigate} />
                    <label className="block">
                        <span className="mb-1.5 flex items-center justify-between text-[calc(13px*var(--erp-ui))] font-semibold text-slate-800">
                            <span>{fieldLabel} <span className="text-rose-500">*</span></span>
                            <span className="font-normal text-slate-400">{text.length}/500</span>
                        </span>
                        <textarea
                            value={text}
                            maxLength={500}
                            onChange={(event) => {
                                setText(event.target.value);
                                setError('');
                            }}
                            rows={4}
                            placeholder={`${fieldLabel} is required`}
                            className="w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500"
                        />
                    </label>
                    {error ? <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}
                </div>
                <div className="flex justify-end gap-3 border-t border-slate-100 px-5 py-4">
                    <button type="button" onClick={onClose} disabled={busy} className="h-10 rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-700">Cancel</button>
                    <button type="submit" disabled={busy} className="h-10 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white disabled:opacity-60">
                        {busy ? 'Saving...' : submitLabel}
                    </button>
                </div>
            </form>
        </div>
    );
}

function taskListReturnHref() {
    if (typeof window === 'undefined') return '';
    const value = String(new URLSearchParams(window.location.search).get('return') || '').trim();
    if (value === '/task-manager' || value.startsWith('/task-manager?')) return value;
    return '';
}

function taskPageHref(key, number) {
    const query = new URLSearchParams();
    if (number) query.set('no', number);
    const listReturn = taskListReturnHref();
    if (listReturn) query.set('return', listReturn);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return `/task-manager/${encodeURIComponent(key)}${suffix}`;
}

function TaskDetailsPage() {
    const params = useParams();
    const router = useRouter();
    const { toast } = useToast();
    const backToTaskList = useCallback(() => router.push(taskListReturnHref() || '/task-manager'), [router]);
    const handleBackToList = useListReturnBack(backToTaskList);
    useRegisterErpBackHandler(handleBackToList);
    const routeTaskKey = decodeURIComponent(String(params?.taskKey || ''));
    const [taskKey, setTaskKey] = useState(routeTaskKey);
    const routeTaskKeyRef = useRef(routeTaskKey);
    const taskRef = useRef(null);
    const loadSeq = useRef(0);
    const taskCache = useRef(new Map());
    const [taskNumber, setTaskNumber] = useState('');
    const [listedNumber, setListedNumber] = useState('');
    const [tab, setTab] = useState('overview');
    const [moreOpen, setMoreOpen] = useState(false);
    const [navOrder, setNavOrder] = useState([]);
    const [task, setTask] = useState(null);
    const [error, setError] = useState('');
    const [editOpen, setEditOpen] = useState(false);
    const [subtaskOpen, setSubtaskOpen] = useState(false);
    const [noteAction, setNoteAction] = useState(null);
    const [menuOpen, setMenuOpen] = useState(false);
    const [updateText, setUpdateText] = useState('');
    const [people, setPeople] = useState([]);
    const [mentionIds, setMentionIds] = useState([]);
    const [busy, setBusy] = useState(false);
    const [sourceBlock, setSourceBlock] = useState(null);
    const [cancelOpen, setCancelOpen] = useState(false);
    const [cancelling, setCancelling] = useState(false);
    const [dateOpen, setDateOpen] = useState(false);
    const [dateReviewOpen, setDateReviewOpen] = useState(false);
    const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
    const [closureOpen, setClosureOpen] = useState(false);
    const [detachOpen, setDetachOpen] = useState(false);
    const [detachKey, setDetachKey] = useState('');
    const [detaching, setDetaching] = useState(false);
    const [viewer, setViewer] = useState(null);

    useEffect(() => {
        try {
            const raw = localStorage.getItem('user') || localStorage.getItem('employeeUser');
            setViewer(raw ? JSON.parse(raw) : null);
        } catch {
            setViewer(null);
        }
    }, []);

    const load = useCallback(async () => {
        const seq = loadSeq.current;
        const res = await axiosInstance.get(`/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}`, { skipToast: true });
        if (seq !== loadSeq.current) return;
        const next = res.data?.task || null;
        if (next?.actionId) taskCache.current.set(String(next.actionId), next);
        taskRef.current = next;
        setTask(next);
        setSourceBlock(null);
    }, [taskKey]);

    const openGroupTask = useCallback((nextKey, nextNumber) => {
        const key = String(nextKey || '').trim();
        if (!key || key === taskKey) return;
        window.history.pushState({ taskKey: key }, '', taskPageHref(key, nextNumber));
        const preview = groupTaskPreview(taskRef.current, key, nextNumber, taskCache.current);
        if (preview) {
            taskRef.current = preview;
            setTask(preview);
        }
        setTaskKey(key);
        setTaskNumber(nextNumber || '');
        setListedNumber('');
        setTab('overview');
        setError('');
    }, [taskKey]);

    const openNeighborTask = useCallback((nextKey, nextNumber) => {
        const key = String(nextKey || '').trim();
        if (!key || key === taskKey) return;
        window.history.pushState({ taskKey: key }, '', taskPageHref(key, nextNumber));
        const cached = taskCache.current.get(key);
        if (cached && !cached.switching) {
            taskRef.current = cached;
            setTask(cached);
        } else {
            taskRef.current = null;
            setTask(null);
        }
        setTaskKey(key);
        setTaskNumber(nextNumber || '');
        setListedNumber('');
        setTab('overview');
        setMoreOpen(false);
        setError('');
    }, [taskKey]);

    useEffect(() => {
        let cancelled = false;
        const currentKey = String(task?.actionId || taskKey || '').trim();
        const saved = readTaskNavOrder();
        if (taskNavIndex(saved, taskKey, currentKey) >= 0) {
            setNavOrder(saved);
            return undefined;
        }
        (async () => {
            try {
                const openRes = await axiosInstance.get('/Employee/task-manager/notifications', {
                    params: { scope: 'open' },
                    skipToast: true,
                });
                const openTasks = Array.isArray(openRes.data?.tasks) ? openRes.data.tasks : [];
                let rows = openTasks;
                try {
                    const closedRes = await axiosInstance.get('/Employee/task-manager/notifications', {
                        params: { scope: 'closed' },
                        skipToast: true,
                    });
                    const closedTasks = Array.isArray(closedRes.data?.tasks) ? closedRes.data.tasks : [];
                    const seen = new Set(openTasks.map((item) => String(item.actionId || '')));
                    rows = [
                        ...openTasks,
                        ...closedTasks.filter((item) => !seen.has(String(item.actionId || ''))),
                    ];
                } catch {
                    rows = openTasks;
                }
                if (cancelled) return;
                const ordered = taskNavRows([...rows].sort(latestTaskFirst));
                saveTaskNavOrder(ordered.map((item) => ({ actionId: item.key, taskNumber: item.number })));
                setNavOrder(ordered);
            } catch {
                if (!cancelled) setNavOrder(saved);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [taskKey, task?.actionId]);

    useEffect(() => {
        taskRef.current = task;
    }, [task]);

    useEffect(() => {
        if (!routeTaskKey || routeTaskKey === routeTaskKeyRef.current) return;
        routeTaskKeyRef.current = routeTaskKey;
        setTaskKey(routeTaskKey);
    }, [routeTaskKey]);

    useEffect(() => {
        const onPopState = () => {
            const match = window.location.pathname.match(/\/task-manager\/([^/?#]+)/);
            if (!match) return;
            const nextKey = decodeURIComponent(match[1]);
            const query = new URLSearchParams(window.location.search);
            setTaskKey(nextKey);
            setTaskNumber(query.get('no') || '');
            setListedNumber(query.get('label') || '');
        };
        window.addEventListener('popstate', onPopState);
        return () => window.removeEventListener('popstate', onPopState);
    }, []);

    useEffect(() => {
        const query = new URLSearchParams(window.location.search);
        setTaskNumber(query.get('no') || '');
        setListedNumber(query.get('label') || '');
        const requested = query.get('tab');
        if (requested === 'comments') setTab('updates');
        else if (requested === 'subtasks') setTab('overview');
        else if (TABS.some((item) => item.id === requested)) setTab(requested);
        else setTab('overview');
    }, [taskKey]);

    useEffect(() => {
        const saved = String(task?.taskNumber || '').trim();
        if (!saved) return;
        const query = new URLSearchParams(window.location.search);
        if (query.get('no') === saved) return;
        query.set('no', saved);
        const next = `${window.location.pathname}?${query.toString()}`;
        window.history.replaceState(window.history.state, '', next);
    }, [task?.taskNumber]);

    useEffect(() => {
        if (!task?.canReturn) return;
        const query = new URLSearchParams(window.location.search);
        if (query.get('return') === '1') setNoteAction('return');
    }, [task]);

    useEffect(() => {
        let cancelled = false;
        loadSeq.current += 1;
        setError('');
        setDetachOpen(false);
        setDetachKey('');
        load().catch((err) => {
            if (cancelled) return;
            const message = err?.response?.data?.message || 'Could not load this task.';
            if (taskRef.current) {
                toast({ title: 'Could not open this task', description: message });
                return;
            }
            setError(message);
        });
        return () => {
            cancelled = true;
        };
    }, [load]);

    const saveNotifications = async (next) => {
        const previous = task;
        setTask((current) => ({ ...current, notifications: next }));
        try {
            const res = await axiosInstance.patch(
                `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/notifications`,
                next,
                { skipToast: true },
            );
            setTask(res.data?.task || previous);
        } catch (err) {
            setTask(previous);
            toast({ title: 'Could not update notifications', description: err?.response?.data?.message || 'Try again.' });
        }
    };

    useEffect(() => {
        if (tab !== 'updates' || people.length) return undefined;
        let cancelled = false;
        axiosInstance.get('/Employee/task-manager/assignees', { skipToast: true })
            .then((res) => {
                if (!cancelled) setPeople(Array.isArray(res.data?.employees) ? res.data.employees : []);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [tab, people.length]);

    const pendingMention = (updateText.match(/(?:^|\s)@([^\n@]*)$/) || [])[1];
    const mentionChoices = pendingMention == null
        ? []
        : people.filter((person) => person.name.toLowerCase().includes(pendingMention.trim().toLowerCase())).slice(0, 8);

    const chooseMention = (person) => {
        setUpdateText((current) => current.replace(/(^|\s)@[^\n@]*$/, `$1@${person.name} `));
        setMentionIds((current) => (current.includes(person.id) ? current : [...current, person.id]));
    };

    const addUpdate = async () => {
        if (!updateText.trim()) return;
        const mentioned = people
            .filter((person) => updateText.toLowerCase().includes(`@${String(person.name || '').toLowerCase()}`))
            .map((person) => person.id);
        const mentions = [...new Set([...mentionIds, ...mentioned])];
        setBusy(true);
        try {
            const res = await axiosInstance.post(
                `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/updates`,
                { text: updateText.trim(), mentions },
                { skipToast: true },
            );
            setTask(res.data?.task || null);
            setUpdateText('');
            setMentionIds([]);
            toast({
                title: 'Work update added',
                description: res.data?.task?.notifications?.workUpdate === false
                    ? 'Email notifications are off.'
                    : mentions.length
                        ? 'The mentioned people were emailed with the task link.'
                        : 'The current assignee was emailed with the task link.',
            });
        } catch (err) {
            toast({ title: 'Could not add the update', description: err?.response?.data?.message || 'Try again.' });
        } finally {
            setBusy(false);
        }
    };

    const closeRequest = async (step) => {
        setBusy(true);
        try {
            const res = await axiosInstance.post(
                `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/close`,
                { step },
                { skipToast: true },
            );
            setTask(res.data?.task || null);
            setTab('updates');
            toast({
                title: step === 'finish' ? 'Request closed' : 'Close request sent',
                description: res.data?.message || 'Updated.',
            });
        } catch (err) {
            toast({ title: 'Could not close the request', description: err?.response?.data?.message || 'Try again.' });
        } finally {
            setBusy(false);
        }
    };

    const submitClosureRequest = async (description) => {
        setBusy(true);
        try {
            const res = await axiosInstance.post(
                `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/completion`,
                { description },
                { skipToast: true },
            );
            setTask(res.data?.task || null);
            setClosureOpen(false);
            setTab('updates');
            toast({
                title: 'Closing request submitted',
                description: res.data?.message || 'The requester was asked to review this task.',
            });
        } catch (err) {
            const pending = pendingFromError(err, task?.accessPath);
            if (pending) setSourceBlock(pending);
            toast({ title: 'Could not submit the closing request', description: err?.response?.data?.message || 'Try again.' });
        } finally {
            setBusy(false);
        }
    };

    const submitNoteAction = async (description) => {
        const action = noteAction;
        if (!action) return;
        if (action === 'detach-reject') {
            setBusy(true);
            try {
                const res = await axiosInstance.post(
                    `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/detach/decision`,
                    { decision: 'reject', reason: description },
                    { skipToast: true },
                );
                setTask(res.data?.task || null);
                setNoteAction(null);
                toast({ title: 'Detach rejected', description: res.data?.message || 'The subtask stays with the main task.' });
            } catch (err) {
                toast({ title: 'Could not reject the detach', description: err?.response?.data?.message || 'Try again.' });
            } finally {
                setBusy(false);
            }
            return;
        }
        if (action === 'reject-date') {
            setBusy(true);
            try {
                const res = await axiosInstance.post(
                    `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/completion-date/decision`,
                    { decision: 'reject', description },
                    { skipToast: true },
                );
                setTask(res.data?.task || null);
                setNoteAction(null);
                setDateReviewOpen(false);
                setTab('updates');
                toast({
                    title: 'Date change rejected',
                    description: res.data?.message || 'The due date was not changed.',
                });
            } catch (err) {
                toast({ title: 'Could not reject the date', description: err?.response?.data?.message || 'Try again.' });
            } finally {
                setBusy(false);
            }
            return;
        }
        const path = action === 'return'
            ? 'return'
            : action === 'reject'
                ? 'status'
                : action === 'reject-completion'
                    ? 'confirm-completion'
                    : action === 'complete' || action === 'general-complete' || action === 'close-now' || action === 'hand-back'
                        ? 'completion'
                        : action === 'general-reject'
                            ? 'review'
                            : action === 'reopen'
                                ? 'reopen'
                                : 'confirm-completion';
        const body = action === 'general-reject'
            ? { decision: 'reject', description }
            : action === 'reject-completion'
                ? { decision: 'reject', description }
                : action === 'reject'
                    ? { status: 'Rejected', description }
                    : { description };
        setBusy(true);
        try {
            const res = await axiosInstance.post(
                `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/${path}`,
                body,
                { skipToast: true },
            );
            setTask(res.data?.task || null);
            setNoteAction(null);
            setTab('updates');
            toast({
                title: action === 'return'
                    ? 'Task returned'
                    : action === 'reject' || action === 'general-reject' || action === 'reject-completion'
                        ? 'Task rejected'
                        : action === 'reopen'
                            ? 'Task reopened'
                            : action === 'hand-back'
                                ? 'Sent to the original assignee'
                                : action === 'close-now'
                                    ? 'Task closed'
                                    : action === 'general-complete'
                                        ? 'Sent for review'
                                        : action === 'complete'
                                            ? 'Sent for approval'
                                            : 'Task closed',
                description: res.data?.message || 'Updated.',
            });
        } catch (err) {
            const pending = pendingFromError(err, task?.accessPath);
            if (pending) setSourceBlock(pending);
            toast({ title: 'Could not update the task', description: err?.response?.data?.message || 'Try again.' });
        } finally {
            setBusy(false);
        }
    };

    const approveDateChange = async () => {
        setBusy(true);
        try {
            const res = await axiosInstance.post(
                `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/completion-date/decision`,
                { decision: 'approve' },
                { skipToast: true },
            );
            setTask(res.data?.task || null);
            setDateReviewOpen(false);
            setTab('updates');
            toast({
                title: 'Date change approved',
                description: res.data?.message || 'The due date was changed.',
            });
        } catch (err) {
            toast({ title: 'Could not approve the date', description: err?.response?.data?.message || 'Try again.' });
        } finally {
            setBusy(false);
        }
    };

    const rejectDateChange = async (description) => {
        setBusy(true);
        try {
            const res = await axiosInstance.post(
                `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/completion-date/decision`,
                { decision: 'reject', description },
                { skipToast: true },
            );
            setTask(res.data?.task || null);
            setDateReviewOpen(false);
            setTab('updates');
            toast({
                title: 'Date change rejected',
                description: res.data?.message || 'The due date was not changed.',
            });
        } catch (err) {
            toast({ title: 'Could not reject the date', description: err?.response?.data?.message || 'Try again.' });
        } finally {
            setBusy(false);
        }
    };

    const reopenNow = async () => {
        setBusy(true);
        try {
            const res = await axiosInstance.post(
                `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/reopen`,
                {},
                { skipToast: true },
            );
            setTask(res.data?.task || null);
            setTab('updates');
            toast({ title: 'Task reopened', description: res.data?.message || 'The task is open again.' });
        } catch (err) {
            toast({ title: 'Could not reopen the task', description: err?.response?.data?.message || 'Try again.' });
        } finally {
            setBusy(false);
        }
    };

    const recallCompletion = async () => {
        setBusy(true);
        try {
            const res = await axiosInstance.post(
                `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/recall`,
                {},
                { skipToast: true },
            );
            setTask(res.data?.task || null);
            setTab('updates');
            toast({ title: 'Task recalled', description: res.data?.message || 'The completion request was removed.' });
        } catch (err) {
            toast({ title: 'Could not recall the task', description: err?.response?.data?.message || 'Try again.' });
        } finally {
            setBusy(false);
        }
    };

    const approveCompletion = async () => {
        setBusy(true);
        try {
            const res = await axiosInstance.post(
                `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/confirm-completion`,
                { decision: 'approve' },
                { skipToast: true },
            );
            setTask(res.data?.task || null);
            setTab('updates');
            toast({ title: 'Approved', description: res.data?.message || 'The reassigned employee is no longer an assignee.' });
        } catch (err) {
            toast({ title: 'Could not approve', description: err?.response?.data?.message || 'Try again.' });
        } finally {
            setBusy(false);
        }
    };

    const confirmCloseTask = async () => {
        setBusy(true);
        try {
            const res = await axiosInstance.post(
                `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/completion`,
                { confirmClose: true },
                { skipToast: true },
            );
            setTask(res.data?.task || null);
            setConfirmCloseOpen(false);
            setTab('updates');
            toast({ title: 'Task closed', description: res.data?.message || 'The requester was emailed.' });
        } catch (err) {
            const pending = pendingFromError(err, task?.accessPath);
            if (pending) setSourceBlock(pending);
            toast({ title: 'Could not close the task', description: err?.response?.data?.message || 'Try again.' });
        } finally {
            setBusy(false);
        }
    };

    const closeUnassigned = async () => {
        setBusy(true);
        try {
            const res = await axiosInstance.post(
                `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/review`,
                { decision: 'close' },
                { skipToast: true },
            );
            setTask(res.data?.task || null);
            setTab('updates');
            toast({ title: 'Task closed', description: res.data?.message || 'The task is completed.' });
        } catch (err) {
            const pending = pendingFromError(err, task?.accessPath);
            if (pending) setSourceBlock(pending);
            toast({ title: 'Could not close the task', description: err?.response?.data?.message || 'Try again.' });
        } finally {
            setBusy(false);
        }
    };

    const approveGeneral = async () => {
        setBusy(true);
        try {
            const res = await axiosInstance.post(
                `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/review`,
                { decision: 'approve' },
                { skipToast: true },
            );
            setTask(res.data?.task || null);
            setTab('updates');
            toast({ title: 'Closed', description: res.data?.message || 'The completion was accepted and the task is closed.' });
        } catch (err) {
            const pending = pendingFromError(err, task?.accessPath);
            if (pending) setSourceBlock(pending);
            toast({ title: 'Could not approve the task', description: err?.response?.data?.message || 'Try again.' });
        } finally {
            setBusy(false);
        }
    };

    const setStatus = async (status) => {
        setMenuOpen(false);
        setBusy(true);
        try {
            const res = await axiosInstance.post(
                `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/status`,
                { status },
                { skipToast: true },
            );
            setTask(res.data?.task || null);
            setTab('updates');
            toast({ title: 'Status updated', description: `Marked as ${status}.` });
        } catch (err) {
            const pending = pendingFromError(err, task?.accessPath);
            if (pending) setSourceBlock(pending);
            toast({ title: 'Could not update status', description: err?.response?.data?.message || 'Try again.' });
        } finally {
            setBusy(false);
        }
    };

    if (error) {
        return (
            <Shell>
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>
            </Shell>
        );
    }
    if (!task) {
        return <Shell><p className="text-sm text-slate-500">Loading task...</p></Shell>;
    }

    const notes = task.notifications || { workUpdate: true, comment: true };
    const workOrderTask = Boolean(String(task.workOrderNo || '').trim()) || /^Work Order\b/i.test(String(task.requestType || ''));
    const isSubtask = Boolean(String(task.parentTaskKey || '').trim());
    const generalTask = !workOrderTask && (isSubtask || task.taskCategory === 'General Task');
    const sourceApplies = !generalTask && (
        task.taskCategory === 'Workflow Task'
        || task.taskCategory === 'Work Flow Task'
        || task.taskCategory === 'System Task'
    );
    const taskRecordDone = ['Completed', 'Rejected', 'Cancelled'].includes(listStatus(task));
    const sourceNotice = sourceApplies && !taskRecordDone
        ? (sourceBlock || (task.sourcePending ? {
            message: task.sourcePendingMessage,
            link: task.sourceLink || task.accessPath || '',
        } : null))
        : null;
    const openSource = (event, path) => handleNavigateFromTaskSectionClick(event, router, path);
    const mrTitle = /^Work Order MR\b/i.test(String(task.requestType || '')) ? workOrderPendingTitle(task, '') : '';
    const nameLines = taskNameLines(task, taskNameWithChecklistSection(task, mrTitle || task.taskName));
    const presented = taskStatusPresentation(task, viewerRequestedTask(task, viewer));
    const statusText = presented.text;
    const statusTone = STATUS_STYLE[presented.tone] || 'bg-slate-100 text-slate-600';
    const generalClosed = generalTask && (task.displayStatus === 'Closed' || task.status === 'Completed');
    const taskFinished = generalClosed || task.displayStatus === 'Closed' || task.displayStatus === 'Completed' || task.status === 'Completed' || task.status === 'Cancelled' || task.status === 'Rejected' || task.closeScheduled || task.completionPending || task.reviewPending;
    const updatesLocked = generalClosed || task.displayStatus === 'Closed' || task.displayStatus === 'Completed' || task.status === 'Completed' || task.status === 'Closed' || task.status === 'Cancelled' || task.status === 'Rejected';
    const waitingForRequester = taskWaitingOnRequester(task);
    const shownStatus = listStatus(task);
    const actionLocked = Boolean(task.switching) || generalClosed
        || task.displayStatus === 'Closed'
        || task.displayStatus === 'Completed'
        || task.status === 'Completed'
        || task.status === 'Closed'
        || task.status === 'Cancelled'
        || task.status === 'Rejected'
        || shownStatus === 'Completed'
        || shownStatus === 'Closed'
        || shownStatus === 'Cancelled'
        || shownStatus === 'Rejected';
    const showEdit = generalTask && Boolean(task.canEdit) && !actionLocked;
    const viewerIds = [viewer?.employeeObjectId, viewer?.empObjectId, viewer?._id, viewer?.id, viewer?.userId].map((value) => String(value || '')).filter(Boolean);
    const viewerIsMainAssignee = viewerIds.includes(String(task.assigneeId || task.mainAssigneeId || ''))
        || String(viewer?.name || '').trim().toLowerCase() === String(task.mainAssigneeName || task.assigneeName || '').trim().toLowerCase();
    const visibleTabs = TABS;
    const subtasks = Array.isArray(task.subtasks) ? task.subtasks : [];
    const showSubtask = !actionLocked && !isSubtask && Boolean(task.canManageTask);
    const showSubtaskTabs = isSubtask ? Boolean(String(task.parentTaskKey || '').trim()) : subtasks.length > 0;
    const detachableSubtasks = subtasks.filter((item) => !['Completed', 'Cancelled', 'Rejected', 'Closed'].includes(String(item.status || '')));
    const blockedByOpenSubtasks = !isSubtask && detachableSubtasks.length > 0;
    const groupTask = isSubtask || subtasks.length > 0;
    const showDetach = groupTask && Boolean(task.canDetach) && !actionLocked && detachableSubtasks.length > 0;
    const mainTabName = isSubtask
        ? (String(task.parentTaskName || '').trim() || task.parentTaskNumber || 'Main task')
        : (nameLines[0] || 'Task');
    const mainTabKey = isSubtask ? String(task.parentTaskKey || '') : String(task.actionId || taskKey);
    const mainTabNumber = isSubtask
        ? (String(task.parentTaskNumber || '').trim() || '')
        : (listedNumber || listedTaskNumber({ ...task, taskNumber: task.taskNumber || taskNumber }) || task.taskNumber || taskNumber || '');
    const mainTaskBox = {
        key: mainTabKey,
        number: mainTabNumber,
        name: mainTabName,
        active: !isSubtask,
        href: `/task-manager/${encodeURIComponent(mainTabKey)}${mainTabNumber ? `?no=${encodeURIComponent(mainTabNumber)}` : ''}`,
    };
    const siblingBoxes = subtasks.map((item) => ({
        key: item.actionId,
        number: item.taskNumber || '',
        name: item.taskName || item.taskNumber || 'Subtask',
        active: String(item.actionId || '') === String(task.actionId || taskKey),
        href: `/task-manager/${encodeURIComponent(item.actionId)}${item.taskNumber ? `?no=${encodeURIComponent(item.taskNumber)}` : ''}`,
    }));
    const taskBoxes = !showSubtaskTabs
        ? []
        : [mainTaskBox, ...siblingBoxes.filter((item) => item.key !== mainTaskBox.key)];
    const pinned = pinnedAssignee(task);
    const updates = Array.isArray(task.updates) ? task.updates : [];
    const comments = Array.isArray(task.comments) ? task.comments : [];
    const number = task.taskNumber || taskNumber || '';
    const shownNumber = listedNumber || listedTaskNumber({ ...task, taskNumber: number }) || number;
    const projectName = String(task.projectName || '').trim();
    const showProject = projectName && !String(nameLines[0] || '').toLowerCase().includes(projectName.toLowerCase());
    const sentEmails = Array.isArray(task.emails) ? task.emails : [];
    const updateMails = sentEmails.length ? [] : [
        ...updates.filter((item) => item.emailSent).map((item) => ({ ...item, channel: 'Task updated' })),
        ...comments.filter((item) => item.emailSent).map((item) => ({ ...item, channel: 'New comment' })),
    ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const descriptionView = descriptionParts(task.description);
    const overviewText = overviewDescriptionText(descriptionView, task.description);
    const assigneeLabel = pinned?.name || (waitingForRequester ? '' : (task.assigneeName || task.mainAssigneeName || ''));
    const timelineItems = activityTimelineItems(task, { isSubtask, assigneeLabel });
    const overviewRows = overviewDetailRows(descriptionView, task, assigneeLabel);
    const employeeRecordHref = overviewEmployeeHref(overviewRows, task);
    const headerClose = generalTask && task.canCloseUnassigned && !blockedByOpenSubtasks && !actionLocked ? closeUnassigned : null;
    const showClosureRequest = generalTask && Boolean(task.canCompleteGeneral) && !blockedByOpenSubtasks && !actionLocked;
    const navIndex = taskNavIndex(navOrder, taskKey, task.actionId);
    const previousTask = navIndex > 0 ? navOrder[navIndex - 1] : null;
    const nextTask = navIndex >= 0 && navIndex < navOrder.length - 1 ? navOrder[navIndex + 1] : null;
    return (
        <Shell>
            <div className="mb-3 flex shrink-0 flex-wrap items-center gap-1.5 text-sm text-slate-500">
                <button type="button" onClick={handleBackToList} className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900">
                    <ChevronLeft size={16} /> Task Manager
                </button>
                <span>›</span>
                <span>Tasks</span>
                <span>›</span>
                <span className="font-semibold text-slate-800">{shownNumber || 'Task'}</span>
                {previousTask || nextTask ? (
                    <div className="ml-auto flex items-center gap-1.5">
                        {previousTask ? (
                            <button
                                type="button"
                                onClick={() => openNeighborTask(previousTask.key, previousTask.number)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-[#2563EB] hover:text-[#2563EB]"
                            >
                                <ChevronLeft size={14} /> Previous
                            </button>
                        ) : null}
                        {nextTask ? (
                            <button
                                type="button"
                                onClick={() => openNeighborTask(nextTask.key, nextTask.number)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-[#2563EB] hover:text-[#2563EB]"
                            >
                                Next <ChevronRight size={14} />
                            </button>
                        ) : null}
                    </div>
                ) : null}
            </div>
            <div className="space-y-2">
                <section className="@container min-w-0">
                    <div className="flex flex-nowrap items-center gap-3">
                        <div className="min-w-0 shrink">
                            <div className="flex flex-nowrap items-center gap-2">
                                {isSubtask ? (
                                    <div className="min-w-0">
                                        <h1 className="truncate text-[clamp(1.2rem,2.6cqw,1.55rem)] font-bold leading-tight text-slate-900">
                                            {shownNumber || 'Task'}
                                        </h1>
                                        {nameLines[0] ? <p className="mt-0.5 truncate text-[clamp(1.05rem,2.2cqw,1.35rem)] font-bold leading-tight text-slate-900">{nameLines[0]}</p> : null}
                                    </div>
                                ) : (
                                    <h1 className="truncate text-[clamp(1.2rem,2.6cqw,1.55rem)] font-bold leading-tight text-slate-900">
                                        {shownNumber || 'Task'}
                                        {nameLines[0] ? <span className="font-bold text-[#2563EB]"> | {nameLines[0]}</span> : null}
                                    </h1>
                                )}
                                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold leading-5 ${statusTone}`}>
                                    {statusText}
                                </span>
                            </div>
                            {showProject ? <p className="mt-1 text-sm text-slate-500">{projectName}</p> : null}
                            {nameLines.length > 1 ? (
                                <p className="mt-1 text-sm text-slate-500">{nameLines.slice(1).join(' · ')}</p>
                            ) : null}
                            {task.closeMessage ? <p className="mt-1 text-sm leading-5 text-slate-500">{task.closeMessage}</p> : null}
                        </div>
                        <div className="ml-auto flex shrink-0 items-center">
                        <div className="task-action-bar flex flex-nowrap items-center justify-end gap-1.5">
                            {showClosureRequest ? (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setClosureOpen(true)}
                                    className="inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-lg bg-[#2563EB] px-3.5 text-sm font-semibold text-white disabled:opacity-40"
                                >
                                    Request Task Closure
                                </button>
                            ) : null}
                            {showEdit ? (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setEditOpen(true)}
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    <Pencil size={14} /> Edit
                                </button>
                            ) : null}
                            {showSubtask ? (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setSubtaskOpen(true)}
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    <UserPlus size={14} /> Create subtask
                                </button>
                            ) : null}
                            {showDetach && !isSubtask ? (
                                <button
                                    type="button"
                                    disabled={busy || detaching}
                                    onClick={() => {
                                        setDetachKey('');
                                        setDetachOpen(true);
                                    }}
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    <Unlink size={14} /> Detach
                                </button>
                            ) : null}
                            {task.canChangeCompletionDate && !actionLocked ? (
                                <button
                                    type="button"
                                    onClick={() => setDateOpen(true)}
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700"
                                >
                                    <Calendar size={14} /> Change Date: {formatDay(task.completionDate)}
                                </button>
                            ) : null}
                            {headerClose ? (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={headerClose}
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#2563EB] bg-white px-3 text-sm font-semibold text-[#2563EB] disabled:opacity-40"
                                >
                                    <CircleCheck size={14} /> Close task
                                </button>
                            ) : null}
                            {task.canReopen && !actionLocked && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    title={task.reopenNeedsReason ? 'Enter a reason to reopen this task' : 'Reopen this task'}
                                    onClick={() => (task.reopenNeedsReason ? setNoteAction('reopen') : reopenNow())}
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    <RefreshCw size={14} /> Reopen the task
                                </button>
                            )}
                            {task.canReturn && !actionLocked && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setNoteAction('return')}
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 disabled:opacity-40"
                                >
                                    <RefreshCw size={14} /> Return to assignee
                                </button>
                            )}
                            {task.canApproveGeneral && !blockedByOpenSubtasks && !actionLocked && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={approveGeneral}
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3 text-sm font-semibold text-white disabled:opacity-40"
                                >
                                    <Check size={14} /> Accept & Close
                                </button>
                            )}
                            {task.canRejectGeneral && !actionLocked && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setNoteAction('general-reject')}
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-rose-200 px-3 text-sm font-semibold text-rose-700 disabled:opacity-40"
                                >
                                    Reject
                                </button>
                            )}
                            {task.canSubmitCompletion && !blockedByOpenSubtasks && !actionLocked && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setNoteAction('complete')}
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3 text-sm font-semibold text-white disabled:opacity-40"
                                >
                                    <Check size={14} /> Complete my task
                                </button>
                            )}
                            {(task.canRecallCompletion || task.canRecallGeneral) && !actionLocked && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={recallCompletion}
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 disabled:opacity-40"
                                >
                                    <RefreshCw size={14} /> Recall the task
                                </button>
                            )}
                            {task.canApproveCompletion && !blockedByOpenSubtasks && !actionLocked && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={approveCompletion}
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3 text-sm font-semibold text-white disabled:opacity-40"
                                >
                                    <Check size={14} /> Approve
                                </button>
                            )}
                            {task.canRejectCompletion && !actionLocked && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setNoteAction('reject-completion')}
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-rose-200 px-3 text-sm font-semibold text-rose-700 disabled:opacity-40"
                                >
                                    Reject
                                </button>
                            )}
                            {task.canHandBackToOriginal && !blockedByOpenSubtasks && !actionLocked && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setNoteAction('hand-back')}
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3 text-sm font-semibold text-white disabled:opacity-40"
                                >
                                    <Check size={14} /> Complete
                                </button>
                            )}
                            {task.canRejectWithNote && !actionLocked && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setNoteAction('reject')}
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-rose-200 px-3 text-sm font-semibold text-rose-700 disabled:opacity-40"
                                >
                                    Reject
                                </button>
                            )}
                            {isSubtask && ((showDetach) || (task.canCancel && !actionLocked)) ? (
                                <div className="relative">
                                    <button
                                        type="button"
                                        onClick={() => setMoreOpen((open) => !open)}
                                        className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700"
                                    >
                                        <MoreHorizontal size={14} /> More <ChevronDown size={14} />
                                    </button>
                                    {moreOpen ? (
                                        <div className="absolute right-0 z-20 mt-1 w-52 rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                                            {showDetach ? (
                                                <button
                                                    type="button"
                                                    disabled={busy || detaching}
                                                    onClick={() => {
                                                        setMoreOpen(false);
                                                        setDetachKey(String(task.actionId || taskKey));
                                                        setDetachOpen(true);
                                                    }}
                                                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50"
                                                >
                                                    <Unlink size={14} /> Detach from parent
                                                </button>
                                            ) : null}
                                            {task.canCancel && !actionLocked ? (
                                                <button
                                                    type="button"
                                                    disabled={busy || cancelling}
                                                    onClick={() => {
                                                        setMoreOpen(false);
                                                        setCancelOpen(true);
                                                    }}
                                                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium text-rose-600 hover:bg-rose-50"
                                                >
                                                    <Trash2 size={14} /> Cancel Task
                                                </button>
                                            ) : null}
                                        </div>
                                    ) : null}
                                </div>
                            ) : null}
                            {task.canCancel && !isSubtask && !actionLocked && (
                                <button
                                    type="button"
                                    disabled={busy || cancelling}
                                    title="Cancel this task"
                                    onClick={() => setCancelOpen(true)}
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-rose-200 bg-white px-3 text-sm font-semibold text-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    Cancel
                                </button>
                            )}
                        </div>
                        </div>
                    </div>
                    <div className="mt-1.5">
                        <div className="min-w-0">
                            {task.detachPending && task.detachRequest ? (
                                <div className="mt-3 max-w-xl rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                                    <p className="font-semibold">
                                        {task.detachRequest.requestedByName || 'Someone'} asked to detach this subtask.
                                    </p>
                                    <p className="mt-1 text-xs text-amber-800">
                                        {task.canDecideDetach
                                            ? 'Approve the detach, or reject it with a reason.'
                                            : 'Waiting for the subtask requester to approve or reject this detach.'}
                                    </p>
                                    {task.canDecideDetach && !actionLocked ? (
                                        <div className="mt-2 flex gap-2">
                                            <button
                                                type="button"
                                                disabled={busy || detaching}
                                                onClick={async () => {
                                                    setDetaching(true);
                                                    try {
                                                        const decided = await axiosInstance.post(
                                                            `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/detach/decision`,
                                                            { decision: 'approve' },
                                                            { skipToast: true },
                                                        );
                                                        toast({ title: 'Subtask detached', description: decided?.data?.message || 'The subtask is now a separate task.' });
                                                        await load();
                                                    } catch (err) {
                                                        toast({ title: 'Could not approve the detach', description: err?.response?.data?.message || 'Try again.' });
                                                    } finally {
                                                        setDetaching(false);
                                                    }
                                                }}
                                                className="inline-flex h-8 items-center rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white disabled:opacity-40"
                                            >
                                                Approve detach
                                            </button>
                                            <button
                                                type="button"
                                                disabled={busy || detaching}
                                                onClick={() => setNoteAction('detach-reject')}
                                                className="inline-flex h-8 items-center rounded-lg border border-amber-300 px-3 text-xs font-semibold text-amber-900 disabled:opacity-40"
                                            >
                                                Reject
                                            </button>
                                        </div>
                                    ) : null}
                                </div>
                            ) : null}
                            {task.dateChangePending && task.dateChangeProposal ? (
                                <div className="mt-3 max-w-xl rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                                    <p className="font-semibold">
                                        {task.dateChangeProposal.requestedByName || 'Someone'} asked to change the due date.
                                    </p>
                                    <p className="mt-1 text-xs text-amber-800">
                                        {task.canDecideDateChange
                                            ? 'Open the request to see the employee, the dates, and the update, then approve or reject it.'
                                            : task.dateChangeProposal.requestedByRole === 'reassignee'
                                                ? 'Waiting for the assignee to approve, or reject with a reason.'
                                                : 'Waiting for the requester to approve, or reject with a reason.'}
                                    </p>
                                    {task.canDecideDateChange && !actionLocked ? (
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => setDateReviewOpen(true)}
                                            className="mt-2 inline-flex h-8 items-center rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white disabled:opacity-40"
                                        >
                                            Review date change
                                        </button>
                                    ) : null}
                                </div>
                            ) : null}
                        </div>
                    </div>

                    {showSubtaskTabs ? (
                        <div className="mt-3 flex w-full min-w-0 flex-nowrap items-center gap-2 overflow-x-auto border-y border-slate-200 bg-white px-3 py-2">
                            <span className="shrink-0 text-sm font-semibold text-slate-800">Related tasks</span>
                            {taskBoxes.map((item) => {
                                const current = String(item.key) === String(task.actionId || taskKey) || String(item.key) === String(taskKey);
                                const role = current ? 'Current' : (isSubtask && item.key === mainTaskBox.key ? 'Parent' : 'Related');
                                return (
                                    <button
                                        key={item.key}
                                        type="button"
                                        onClick={() => openGroupTask(item.key, item.number)}
                                        title={item.name || item.number || 'Task'}
                                        className={`inline-flex h-8 shrink-0 items-center gap-2 rounded-full border bg-white px-3 text-xs font-semibold ${current ? 'border-[#2563EB] border-b-2 text-[#2563EB]' : 'border-slate-200 text-slate-700 hover:border-[#2563EB] hover:text-[#2563EB]'}`}
                                    >
                                        <span>{item.number || 'Task'}</span>
                                        <span className={current ? 'font-medium text-[#2563EB]' : 'font-medium text-slate-400'}>{role}</span>
                                    </button>
                                );
                            })}
                        </div>
                    ) : null}

                    <div className="mt-3 flex flex-nowrap gap-1 overflow-x-auto border-b border-slate-200">
                        {visibleTabs.map((item) => {
                            const Icon = item.icon;
                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => setTab(item.id)}
                                    className={`inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-[clamp(0.5rem,1.4cqw,0.75rem)] py-2 text-[clamp(12px,1.7cqw,14px)] font-semibold ${tab === item.id ? 'border-[#2563EB] text-[#2563EB]' : 'border-transparent text-slate-500'}`}
                                >
                                    {Icon ? <Icon size={15} /> : null}
                                    {item.label}
                                </button>
                            );
                        })}
                    </div>

                    <div className={`mt-2 grid items-start gap-3 ${tab === 'overview' ? '@min-[46rem]:grid-cols-[minmax(0,1.45fr)_minmax(260px,0.75fr)]' : ''}`}>
                    <div className="min-w-0">
                    <div>
                        {tab === 'overview' && (
                            <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-700">
                                <div className="flex items-start justify-between gap-3">
                                    <p className="flex items-center gap-2 text-base font-semibold text-slate-800">
                                        <FileText size={16} className="text-[#2563EB]" />
                                        Task Description
                                    </p>
                                    {task.accessPath && !generalTask ? (
                                        <a
                                            href={task.accessPath}
                                            onClick={(event) => handleNavigateFromTaskSectionClick(event, router, task.accessPath)}
                                            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700"
                                        >
                                            <ExternalLink size={13} /> Locate the page
                                        </a>
                                    ) : null}
                                </div>
                                {overviewText ? (
                                    <LinkedText text={overviewText} className="mt-2 block font-semibold leading-6 text-slate-800" />
                                ) : (
                                    <p className="mt-2 leading-6 text-slate-500">No description.</p>
                                )}
                                {overviewRows.length ? (
                                    <div className="mt-3 border-t border-slate-200">
                                        {overviewRows.map((row) => {
                                            const Icon = overviewRowIcon(row.label);
                                            const employeeName = /^employee$/i.test(row.label) || /employee name/i.test(row.label);
                                            return (
                                                <div
                                                    key={`${row.label}-${row.value}`}
                                                    className="grid grid-cols-[minmax(140px,0.72fr)_minmax(0,1.28fr)] items-center gap-3 border-b border-slate-200 py-3"
                                                >
                                                    <p className="flex items-center gap-2 text-slate-600">
                                                        <Icon size={15} className="shrink-0 text-slate-400" />
                                                        {row.label}
                                                    </p>
                                                    {employeeName && employeeRecordHref ? (
                                                        <a
                                                            href={employeeRecordHref}
                                                            onClick={(event) => handleNavigateFromTaskSectionClick(event, router, employeeRecordHref)}
                                                            className="font-semibold text-[#2563EB]"
                                                        >
                                                            {row.value}
                                                        </a>
                                                    ) : (
                                                        <LinkedText
                                                            text={row.value}
                                                            className={employeeName ? 'font-semibold text-[#2563EB]' : 'font-medium text-slate-800'}
                                                        />
                                                    )}
                                                </div>
                                            );
                                        })}
                                        {employeeRecordHref ? (
                                            <a
                                                href={employeeRecordHref}
                                                onClick={(event) => handleNavigateFromTaskSectionClick(event, router, employeeRecordHref)}
                                                className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-[#2563EB]"
                                            >
                                                <ExternalLink size={14} />
                                                Open employee record
                                            </a>
                                        ) : null}
                                    </div>
                                ) : null}
                            </div>
                        )}
                        {tab === 'updates' && (
                            <div className="grid items-stretch gap-4 lg:grid-cols-2">
                                <section className="flex max-h-[calc(100vh-240px)] min-h-[320px] flex-col rounded-xl border border-slate-200 bg-white p-4">
                                    <h3 className="mb-3 shrink-0 text-base font-semibold text-slate-800">Work Updates ({updates.length})</h3>
                                    {updates.length === 0 ? (
                                        <p className="text-sm text-slate-500">No work updates yet.</p>
                                    ) : (
                                        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
                                            {updates.map((item, index) => (
                                                <article key={`${item.createdAt}-${index}`} className="flex items-start gap-3 rounded-lg border border-slate-200 px-3 py-2.5">
                                                    <UpdateAvatar name={item.authorName} />
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                                            <p className="text-sm font-semibold text-slate-800">{item.authorName || 'System'}</p>
                                                            <p className="text-xs text-slate-400">{formatStamp(item.createdAt)}</p>
                                                        </div>
                                                        <LinkedText text={dueDateWording(item.text)} className="mt-1 whitespace-pre-wrap text-sm text-slate-700" />
                                                        {(item.attachments || []).map((file, fileIndex) => (
                                                            <a
                                                                key={`${file.fileName}-${fileIndex}`}
                                                                href={file.url || undefined}
                                                                target="_blank"
                                                                rel="noreferrer"
                                                                className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[#2563EB]"
                                                            >
                                                                <Paperclip size={12} /> {file.fileName || 'Attachment'}
                                                            </a>
                                                        ))}
                                                    </div>
                                                </article>
                                            ))}
                                        </div>
                                    )}
                                </section>
                                {!updatesLocked && !actionLocked && task.canAddWorkUpdate ? (
                                <section className="rounded-xl border border-slate-200 bg-white p-4">
                                    <h3 className="mb-3 text-base font-semibold text-slate-800">Add Work Update</h3>
                                    <textarea
                                        value={updateText}
                                        onChange={(event) => setUpdateText(event.target.value)}
                                        rows={5}
                                        placeholder="Enter an update or remarks..."
                                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500 disabled:bg-slate-50"
                                    />
                                    {mentionChoices.length > 0 && (
                                        <div className="mt-1 max-h-40 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                                            {mentionChoices.map((person) => (
                                                <button
                                                    key={person.id}
                                                    type="button"
                                                    onClick={() => chooseMention(person)}
                                                    className="block w-full px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
                                                >
                                                    @{person.name}{person.employeeId ? ` (${person.employeeId})` : ''}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                    <p className="mt-1 text-xs text-slate-500">Type @Name to email that person. With no @, the email goes to the current assignee.</p>
                                    <div className="mt-3 flex justify-end">
                                        <button type="button" disabled={busy || !updateText.trim()} onClick={addUpdate} className="h-9 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white disabled:opacity-60">Post update</button>
                                    </div>
                                </section>
                                ) : null}
                            </div>
                        )}
                        {tab === 'email' && (
                            <EmailInbox
                                sentEmails={sentEmails}
                                updateMails={updateMails}
                                task={task}
                                number={shownNumber || number}
                            />
                        )}
                    </div>
                    </div>
                    {tab === 'overview' ? (
                    <aside className="space-y-4">
                        <div className="rounded-xl border border-slate-200 bg-white p-4">
                            <p className="mb-3 flex items-center gap-2 font-semibold text-slate-800">
                                <FileText size={16} className="text-[#2563EB]" /> Task Details
                            </p>
                            <DetailRow icon={FileText} label="Task Type" value={isSubtask ? 'General Task' : (task.taskCategory === 'Work Flow Task' ? 'Workflow Task' : task.taskCategory)} />
                            {generalTask ? null : (
                                <>
                                    <DetailRow
                                        icon={Flag}
                                        label="Priority"
                                        value={task.priority}
                                        pill={PRIORITY_STYLE[task.priority] || 'bg-slate-100 text-slate-600'}
                                    />
                                    <DetailRow icon={UserRound} label="Requester" value={task.parentTaskKey ? (task.requesterName || task.taskOwnerName) : (task.taskOwnerName || task.requesterName)} />
                                    <DetailRow icon={UserRound} label="Assignee" value={assigneeLabel || '—'} />
                                </>
                            )}
                            <DetailRow icon={Tag} label="Category" value={task.department || '—'} />
                            <DetailRow icon={LayoutGrid} label="Module" value={task.moduleLabel || task.relatedTo || '—'} />
                            {generalTask ? null : <DetailRow icon={Calendar} label="Due Date" value={formatDay(task.completionDate)} />}
                            <DetailRow icon={Clock} label="Last Updated" value={formatWhen(task.updatedAt || task.requestDate)} />
                        </div>
                        <ActivityTimeline items={timelineItems} />
                    </aside>
                    ) : null}
                    </div>

                </section>
            </div>
            {dateReviewOpen && task?.dateChangeProposal ? (
                <DateChangeApprovalModal
                    task={task}
                    busy={busy}
                    onClose={() => {
                        if (!busy) setDateReviewOpen(false);
                    }}
                    onApprove={approveDateChange}
                    onReject={rejectDateChange}
                />
            ) : null}
            {dateOpen && (
                <ChangeCompletionDateModal
                    task={task}
                    busy={busy}
                    onClose={() => {
                        if (!busy) setDateOpen(false);
                    }}
                    onSave={async (value, description) => {
                        setBusy(true);
                        try {
                            const res = await axiosInstance.post(
                                `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/completion-date`,
                                { completionDate: value, description },
                                { skipToast: true },
                            );
                            if (res.data?.task) setTask(res.data.task);
                            setDateOpen(false);
                            setTab('updates');
                            toast({
                                title: res.data?.outcome === 'pending' ? 'Sent for approval' : 'Due date changed',
                                description: res.data?.message || 'The due date was updated.',
                            });
                        } catch (err) {
                            toast({
                                title: 'Could not change the date',
                                description: err?.response?.data?.message || 'Try again.',
                            });
                        } finally {
                            setBusy(false);
                        }
                    }}
                />
            )}
            {detachOpen && (
                <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 p-4">
                    <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-2xl">
                        <h2 className="text-base font-semibold text-slate-800">Detach subtask</h2>
                        <p className="mt-2 text-sm text-slate-600">
                            {task.detachNeedsRequest
                                ? 'Choose a task number, then send a detach request. The subtask requester must approve it before the task becomes separate.'
                                : 'Choose a task number, then detach it. The detached task gets a new number and becomes a separate task.'}
                        </p>
                        <div className="mt-3 max-h-64 overflow-y-auto rounded-lg border border-slate-200">
                            {detachableSubtasks.map((item) => {
                                const selected = String(item.actionId || '') === String(detachKey);
                                return (
                                    <button
                                        key={item.actionId}
                                        type="button"
                                        onClick={() => setDetachKey(String(item.actionId || ''))}
                                        className={`flex w-full items-start justify-between gap-3 border-b border-slate-100 px-3 py-2 text-left last:border-b-0 ${selected ? 'bg-blue-50' : 'bg-white'}`}
                                    >
                                        <span className="text-sm font-semibold text-slate-800">{item.taskNumber || 'Task'}</span>
                                        <span className="min-w-0 truncate text-sm text-slate-500">{item.taskName || ''}</span>
                                    </button>
                                );
                            })}
                        </div>
                        <div className="mt-4 flex justify-end gap-2">
                            <button
                                type="button"
                                disabled={detaching}
                                onClick={() => {
                                    setDetachOpen(false);
                                    setDetachKey('');
                                }}
                                className="h-9 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={detaching || !detachKey}
                                onClick={async () => {
                                    setDetaching(true);
                                    try {
                                        const detached = await axiosInstance.post(
                                            `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/detach`,
                                            { subtaskKey: detachKey },
                                            { skipToast: true },
                                        );
                                        setDetachOpen(false);
                                        setDetachKey('');
                                        if (detached?.data?.requested) {
                                            toast({
                                                title: 'Detach request sent',
                                                description: detached?.data?.message || 'The subtask requester was asked to approve the detach.',
                                            });
                                            await load();
                                            return;
                                        }
                                        const nextKey = detached?.data?.taskKey || detachKey;
                                        const nextNumber = detached?.data?.taskNumber || '';
                                        toast({
                                            title: 'Subtask detached',
                                            description: detached?.data?.message || 'The subtask is now a separate task.',
                                        });
                                        router.push(taskPageHref(nextKey, nextNumber));
                                    } catch (err) {
                                        toast({
                                            title: 'Could not detach the subtask',
                                            description: err?.response?.data?.message || 'Try again.',
                                        });
                                    } finally {
                                        setDetaching(false);
                                    }
                                }}
                                className="h-9 rounded-lg bg-[#2563EB] px-3 text-sm font-semibold text-white disabled:opacity-40"
                            >
                                {detaching ? 'Detaching...' : 'Detach'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {cancelOpen && (
                <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 p-4">
                    <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-2xl">
                        <h2 className="text-base font-semibold text-slate-800">Cancel task</h2>
                        <p className="mt-2 text-sm text-slate-600">
                            Are you sure to cancel this task?
                        </p>
                        <div className="mt-4 flex justify-end gap-2">
                            <button
                                type="button"
                                disabled={cancelling}
                                onClick={() => setCancelOpen(false)}
                                className="h-9 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700"
                            >
                                No
                            </button>
                            <button
                                type="button"
                                disabled={cancelling}
                                onClick={async () => {
                                    setCancelling(true);
                                    try {
                                        const cancelled = await axiosInstance.post(
                                            `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/cancel`,
                                            {},
                                            { skipToast: true },
                                        );
                                        toast({ title: 'Task cancelled', description: cancelled?.data?.message || 'This task is cancelled.' });
                                        setCancelOpen(false);
                                        setTask(cancelled?.data?.task || task);
                                    } catch (err) {
                                        toast({
                                            title: 'Could not cancel the task',
                                            description: err?.response?.data?.message || 'Try again.',
                                        });
                                    } finally {
                                        setCancelling(false);
                                    }
                                }}
                                className="h-9 rounded-lg bg-rose-600 px-3 text-sm font-semibold text-white disabled:opacity-60"
                            >
                                {cancelling ? 'Cancelling...' : 'Yes, cancel'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {(editOpen || subtaskOpen) && (
                <CreateTaskModal
                    open
                    mode={subtaskOpen ? 'subtask' : 'edit'}
                    initialTask={subtaskOpen ? null : task}
                    parentTask={subtaskOpen ? task : null}
                    parentTaskNumber={subtaskOpen ? shownNumber : ''}
                    onClose={() => {
                        setEditOpen(false);
                        setSubtaskOpen(false);
                    }}
                    onCreated={() => {
                        if (subtaskOpen) setTab('overview');
                        load();
                    }}
                />
            )}
            {closureOpen && generalTask ? (
                <RequestTaskClosureModal
                    task={task}
                    number={shownNumber}
                    statusText={statusText}
                    statusTone={statusTone}
                    assigneeName={assigneeCloseLabel(task, assigneeLabel)}
                    busy={busy}
                    onClose={() => { if (!busy) setClosureOpen(false); }}
                    onSubmit={submitClosureRequest}
                />
            ) : null}
            {confirmCloseOpen && (
                <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 p-4" onClick={(event) => {
                    if (event.target === event.currentTarget && !busy) setConfirmCloseOpen(false);
                }}>
                    <section className="w-full max-w-[480px] rounded-xl bg-white shadow-2xl">
                        <div className="flex items-center justify-between rounded-t-xl bg-[#2563EB] px-5 py-3.5 text-white">
                            <h2 className="text-[calc(16px*var(--erp-ui))] font-semibold">Close task</h2>
                            <button type="button" aria-label="Close" onClick={() => { if (!busy) setConfirmCloseOpen(false); }} className="rounded-md p-1 hover:bg-white/15">
                                <X size={18} />
                            </button>
                        </div>
                        <p className="px-5 py-4 text-sm text-slate-600">
                            Close this task and email the requester? They can reopen it, and the task returns to the stage it was in before it closed.
                        </p>
                        <div className="flex justify-end gap-3 border-t border-slate-100 px-5 py-4">
                            <button type="button" disabled={busy} onClick={() => setConfirmCloseOpen(false)} className="h-10 rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-700">Cancel</button>
                            <button type="button" disabled={busy} onClick={confirmCloseTask} className="h-10 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white disabled:opacity-60">
                                {busy ? 'Closing...' : 'Close task'}
                            </button>
                        </div>
                    </section>
                </div>
            )}
            {noteAction && (
                <NoteModal
                    fieldLabel={noteAction === 'reject-date' || noteAction === 'detach-reject' || noteAction === 'reopen' || noteAction === 'reject-completion' ? 'Reason' : 'Description'}
                    title={noteAction === 'detach-reject'
                        ? 'Reject detach'
                        : noteAction === 'reject-date'
                        ? 'Reject date change'
                        : noteAction === 'reopen'
                        ? 'Reopen the task'
                        : noteAction === 'return'
                        ? 'Return Task'
                        : noteAction === 'reject' || noteAction === 'general-reject' || noteAction === 'reject-completion'
                            ? 'Reject Task'
                            : noteAction === 'hand-back'
                                ? 'Complete Task'
                                : noteAction === 'close-now'
                                    ? 'Close Task'
                                    : noteAction === 'general-complete'
                                        ? 'Complete Task'
                                        : noteAction === 'complete'
                                            ? 'Complete my task'
                                            : 'Confirm Close'}
                    hint={noteAction === 'detach-reject'
                        ? 'A reason is required. The subtask stays with the main task.'
                        : noteAction === 'reject-date'
                        ? 'A reason is required. The due date stays the same, and the person who asked is emailed that reason at their company address.'
                        : noteAction === 'reopen'
                        ? 'A reason is required. The task becomes Open again. The original assignee is emailed the task number and a link to this page.'
                        : noteAction === 'reject-completion'
                        ? 'A reason is required. It is emailed to the reassigned employee, saved in Emails, and shown in Work Updates. They get Complete my task again.'
                        : noteAction === 'reject' && ['System Task', 'Workflow Task', 'Work Flow Task'].includes(task?.taskCategory)
                        ? 'A comment is required. The status becomes Cancelled.'
                        : noteAction === 'reject' || noteAction === 'general-reject'
                        ? 'A comment is required. It is saved in Work Updates.'
                        : noteAction === 'hand-back'
                            ? 'This sends the task to the original assignee and emails them. Your comment is saved in Work Updates.'
                            : noteAction === 'close-now'
                                ? 'This closes the task and emails the requester. Your comment is saved in Work Updates.'
                                : noteAction === 'general-complete'
                                    ? 'Your reply is saved in Work Updates and emailed to the requester. They approve or reject the task.'
                                    : noteAction === 'return'
                                        ? 'This returns the task to the original assignee. They receive the description by email and on their notification.'
                                        : noteAction === 'complete'
                                            ? 'This sends the completed task to the original assignee. They can approve or reject it. Your note is saved in Work Updates.'
                                            : sourceNotice
                                                ? 'This task is still Pending. Open the related task and finish it. It can be completed only when that status is Completed or Closed.'
                                                : 'Confirming closes this task for both of you. It leaves the open task list.'}
                    submitLabel={noteAction === 'detach-reject' || noteAction === 'reject-date'
                        ? 'Reject'
                        : noteAction === 'reopen'
                        ? 'Reopen the task'
                        : noteAction === 'reject' || noteAction === 'general-reject' || noteAction === 'reject-completion'
                        ? 'Reject'
                        : noteAction === 'hand-back'
                            ? 'Send to original assignee'
                            : noteAction === 'close-now'
                                ? 'Close task'
                                : noteAction === 'general-complete'
                                    ? 'Send for review'
                                    : noteAction === 'return'
                                        ? 'Return'
                                        : noteAction === 'complete'
                                            ? 'Complete my task'
                                            : 'Confirm Close'}
                    busy={busy}
                    notice={noteAction === 'reject-date' || generalTask ? null : sourceNotice}
                    onNavigate={openSource}
                    onClose={() => { if (!busy) setNoteAction(null); }}
                    onSubmit={submitNoteAction}
                />
            )}
        </Shell>
    );
}

function Shell({ children }) {
    return (
        <div className="flex min-h-screen w-full bg-[#F4F7FB]">
            <Sidebar />
            <div className="flex min-w-0 flex-1 flex-col">
                <Navbar />
                <div className="@container px-[clamp(0.75rem,2cqw,2rem)] py-[clamp(0.75rem,1.6cqw,1.25rem)]">{children}</div>
            </div>
        </div>
    );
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

function Fact({ label, value, pill, icon: Icon, note }) {
    return (
        <div className="min-w-0">
            <p className="wrap-normal text-[clamp(10px,2.4cqw,12px)] leading-tight text-slate-400">{label}</p>
            <p className="mt-1 flex min-w-0 items-start gap-1 wrap-normal text-[clamp(11px,2.8cqw,14px)] font-semibold leading-snug text-slate-800">
                {Icon ? <Icon className="mt-0.5 size-[clamp(12px,2.6cqw,14px)] shrink-0 text-slate-400" /> : null}
                {pill ? <span className={`max-w-full wrap-normal rounded-full px-2 py-0.5 text-[clamp(10px,2.4cqw,12px)] leading-5 ${pill}`}>{value || '—'}</span> : <span className="min-w-0 wrap-normal">{value || '—'}</span>}
            </p>
            {note ? <p className="mt-1 wrap-normal text-[clamp(10px,2.2cqw,12px)] leading-snug text-slate-500">{note}</p> : null}
        </div>
    );
}

function DateChangeApprovalModal({ task, busy, onClose, onApprove, onReject }) {
    const proposal = task.dateChangeProposal || {};
    const [rejecting, setRejecting] = useState(false);
    const [reason, setReason] = useState('');
    const [error, setError] = useState('');
    const role = proposal.requestedByRole === 'reassignee' ? 'Reassigned employee' : 'Assignee';
    const empId = String(proposal.requestedByEmpId || '').trim();
    const designation = String(proposal.requestedByDesignation || '').trim();
    const submitReject = () => {
        if (!reason.trim()) {
            setError('A reason is required.');
            return;
        }
        onReject(reason.trim());
    };
    return (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 p-4" onClick={onClose}>
            <section
                className="w-full max-w-[520px] overflow-hidden rounded-xl bg-white shadow-2xl"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="flex items-center justify-between bg-[#2563EB] px-5 py-3.5 text-white">
                    <h2 className="text-[calc(16px*var(--erp-ui))] font-semibold">Date change approval</h2>
                    <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="rounded-md p-1 hover:bg-white/15 disabled:opacity-60">
                        <X size={18} />
                    </button>
                </div>
                <div className="px-5 py-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Employee</p>
                    <div className="mt-2 flex items-center gap-3">
                        <Avatar name={proposal.requestedByName} photo={proposal.requestedByPhoto} size="h-10 w-10" />
                        <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900">{proposal.requestedByName || 'Employee'}</p>
                            <p className="text-xs text-slate-500">
                                {[empId, role, designation].filter(Boolean).join(' · ')}
                            </p>
                        </div>
                    </div>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                        <label className="block text-xs font-semibold text-slate-500">
                            Current date
                            <input
                                type="text"
                                readOnly
                                value={formatDay(proposal.previousDate)}
                                className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700"
                            />
                        </label>
                        <label className="block text-xs font-semibold text-slate-500">
                            Approve date
                            <input
                                type="text"
                                readOnly
                                value={formatDay(proposal.proposedDate)}
                                className="mt-1 h-10 w-full rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-sm font-semibold text-emerald-800"
                            />
                        </label>
                    </div>
                    <div className="mt-3">
                        <p className="text-xs font-semibold text-slate-500">Date change update</p>
                        <p className="mt-1 min-h-[64px] whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800">
                            {proposal.description || 'No update was added.'}
                        </p>
                    </div>
                    {rejecting ? (
                        <label className="mt-3 block text-xs font-semibold text-slate-500">
                            <span className="flex items-center justify-between">
                                <span>Reason <span className="text-rose-500">*</span></span>
                                <span className="font-normal text-slate-400">{reason.length}/500</span>
                            </span>
                            <textarea
                                value={reason}
                                maxLength={500}
                                disabled={busy}
                                rows={3}
                                placeholder="Reason is required"
                                onChange={(event) => {
                                    setReason(event.target.value);
                                    setError('');
                                }}
                                className="mt-1 w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-500"
                            />
                        </label>
                    ) : null}
                    {error ? <p className="mt-2 text-sm text-rose-600">{error}</p> : null}
                    <p className="mt-3 text-xs text-slate-500">
                        Approve changes the due date to the requested date. Reject keeps the current date and emails the reason to this employee.
                    </p>
                </div>
                <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-4">
                    <button
                        type="button"
                        disabled={busy}
                        onClick={rejecting ? () => { setRejecting(false); setError(''); } : onClose}
                        className="h-9 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 disabled:opacity-60"
                    >
                        {rejecting ? 'Back' : 'Cancel'}
                    </button>
                    {rejecting ? (
                        <button
                            type="button"
                            disabled={busy || !reason.trim()}
                            onClick={submitReject}
                            className="h-9 rounded-lg bg-rose-600 px-3 text-sm font-semibold text-white disabled:opacity-60"
                        >
                            {busy ? 'Saving...' : 'Reject date'}
                        </button>
                    ) : (
                        <>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => setRejecting(true)}
                                className="h-9 rounded-lg border border-rose-200 px-3 text-sm font-semibold text-rose-700 disabled:opacity-60"
                            >
                                Reject date
                            </button>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={onApprove}
                                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-sm font-semibold text-white disabled:opacity-60"
                            >
                                <Check size={14} /> {busy ? 'Saving...' : 'Approve date'}
                            </button>
                        </>
                    )}
                </div>
            </section>
        </div>
    );
}

function ChangeCompletionDateModal({ task, busy, onClose, onSave }) {
    const current = dateInputValue(task.completionDate);
    const [value, setValue] = useState(current);
    const [description, setDescription] = useState('');
    const [error, setError] = useState('');
    const hasReassignee = Boolean(String(task.reassignedAssigneeName || '').trim());
    const hint = hasReassignee
        ? 'A description is required. The requester is emailed at their company address to approve or reject this change. If it is approved, the assignee and reassignee are emailed.'
        : 'A description is required. The requester is emailed at their company address to approve or reject this change. If it is approved, the assignee is emailed.';
    const submit = () => {
        if (!description.trim()) {
            setError('Description is required.');
            return;
        }
        onSave(value, description.trim());
    };
    return (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 p-4" onClick={onClose}>
            <div
                className="w-full max-w-md rounded-xl bg-white p-5 shadow-2xl"
                onClick={(event) => event.stopPropagation()}
            >
                <h2 className="text-base font-semibold text-slate-800">Change due date</h2>
                <p className="mt-1 text-sm text-slate-500">{hint}</p>
                <label className="mt-4 block text-xs font-semibold text-slate-500">
                    Current due date
                    <input
                        type="text"
                        readOnly
                        value={formatDay(task.completionDate)}
                        className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700"
                    />
                </label>
                {task.originalCompletionDate ? (
                    <label className="mt-3 block text-xs font-semibold text-slate-500">
                        Original due date
                        <input
                            type="text"
                            readOnly
                            value={formatDay(task.originalCompletionDate)}
                            className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700"
                        />
                    </label>
                ) : null}
                <label className="mt-3 block text-xs font-semibold text-slate-500">
                    Changed date
                    <input
                        type="date"
                        value={value}
                        disabled={busy}
                        onChange={(event) => setValue(event.target.value)}
                        className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-800"
                    />
                </label>
                <label className="mt-3 block text-xs font-semibold text-slate-500">
                    <span className="flex items-center justify-between">
                        <span>Description <span className="text-rose-500">*</span></span>
                        <span className="font-normal text-slate-400">{description.length}/500</span>
                    </span>
                    <textarea
                        value={description}
                        maxLength={500}
                        disabled={busy}
                        rows={4}
                        placeholder="Description is required"
                        onChange={(event) => {
                            setDescription(event.target.value);
                            setError('');
                        }}
                        className="mt-1 w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-500"
                    />
                </label>
                {error ? <p className="mt-2 text-sm text-rose-600">{error}</p> : null}
                <div className="mt-4 flex justify-end gap-2">
                    <button
                        type="button"
                        disabled={busy}
                        onClick={onClose}
                        className="h-9 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 disabled:opacity-60"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        disabled={busy || !value || value === current || !description.trim()}
                        onClick={submit}
                        className="h-9 rounded-lg bg-[#2563EB] px-3 text-sm font-semibold text-white disabled:opacity-60"
                    >
                        {busy ? 'Saving...' : 'Send for approval'}
                    </button>
                </div>
            </div>
        </div>
    );
}

function PersonFact({ label, name, role, photo, extraName, extraPhoto, extraRole }) {
    return (
        <div className="min-w-0">
            <p className="wrap-normal text-[clamp(10px,2.4cqw,12px)] leading-tight text-slate-400">{label}</p>
            <div className="mt-1 flex min-w-0 items-center gap-2">
                <Avatar name={name} photo={photo} size="size-[clamp(1.5rem,5cqw,2rem)]" />
                <div className="min-w-0">
                    <p className="wrap-normal text-[clamp(11px,2.8cqw,14px)] font-semibold leading-snug text-slate-800">{name || '—'}</p>
                    <p className="wrap-normal text-[clamp(10px,2.2cqw,12px)] leading-snug text-slate-500">{role || '—'}</p>
                </div>
            </div>
            {extraName ? (
                <div className="mt-2 ml-4 border-l border-slate-200 pl-2">
                    <p className="text-[calc(11px*var(--erp-ui))] font-medium text-slate-400">Reassigned</p>
                    <div className="mt-1 flex items-center gap-2">
                        <Avatar name={extraName} photo={extraPhoto} size="h-7 w-7" />
                        <div>
                            <p className="text-sm font-semibold text-slate-800">{extraName}</p>
                            {extraRole ? <p className="text-xs text-slate-500">{extraRole}</p> : null}
                        </div>
                    </div>
                </div>
            ) : null}
        </div>
    );
}

function SettingRow({ title, hint, checked, onChange, disabled }) {
    return (
        <div className="mt-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
                <p className="flex items-center gap-1.5 wrap-normal text-[clamp(12px,4.2cqw,14px)] font-medium leading-snug text-slate-800"><Mail size={14} className="shrink-0 text-slate-400" /> {title}</p>
                <p className="wrap-normal text-[clamp(10px,3.6cqw,12px)] leading-snug text-slate-500">{hint}</p>
            </div>
            <Toggle checked={checked} onChange={onChange} label={title} disabled={disabled} />
        </div>
    );
}

function Recipient({ name, role, email, photo, active }) {
    return (
        <div className="mb-3 flex items-start gap-2">
            <Avatar name={name} photo={photo} />
            <div className="min-w-0 flex-1">
                <p className="wrap-normal text-[clamp(11px,4.4cqw,14px)] font-semibold leading-snug text-slate-800">{name || '—'} <span className="font-normal text-slate-500">({role})</span></p>
                <p className="wrap-normal text-[clamp(10px,3.6cqw,12px)] leading-snug text-slate-500">{email || 'No company email'}</p>
            </div>
            <span className={`inline-flex max-w-[46%] items-center gap-1 text-right text-[clamp(9px,3.4cqw,12px)] font-semibold leading-tight ${active && email ? 'text-emerald-600' : 'text-slate-400'}`}>
                {active && email ? <Check className="size-[clamp(12px,4cqw,14px)] shrink-0" /> : <UserRound className="size-[clamp(12px,4cqw,14px)] shrink-0" />}
                {active && email ? 'Will be notified' : 'Not notified'}
            </span>
        </div>
    );
}

function emailPlain(value) {
    const text = String(value || '')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/\r?\n/g, ' ')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|tr|h[1-6]|li|table|section|header|footer)>/gi, '\n')
        .replace(/<\/t[dh]>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&quot;/gi, '"')
        .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
        .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)));
    return text
        .split('\n')
        .map((line) => line.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .join('\n');
}

function namedEmail(address, task) {
    const email = String(address || '').trim();
    if (!email) return '';
    const lower = email.toLowerCase();
    const assigneeEmail = String(task?.assigneeEmail || '').trim().toLowerCase();
    const requesterEmail = String(task?.requesterEmail || '').trim().toLowerCase();
    if (assigneeEmail && lower === assigneeEmail && task.assigneeName) return `${task.assigneeName} (${email})`;
    const requesterName = task.requesterBaseName || task.requesterName || task.taskOwnerName;
    if (requesterEmail && lower === requesterEmail && requesterName) return `${requesterName} (${email})`;
    return email;
}

function emailListName(address, task) {
    const named = namedEmail(address, task);
    return named.replace(/\s*\([^)]*@[^)]*\)\s*$/, '').trim() || named;
}

function emailAddressLine(addresses, task) {
    const labels = (addresses || []).map((address) => namedEmail(address, task)).filter(Boolean);
    return labels.join(', ') || '—';
}

function EmailInbox({ sentEmails, updateMails, task, number }) {
    const inboxRef = useRef(null);
    const [inboxHeight, setInboxHeight] = useState(null);
    const [selectedKey, setSelectedKey] = useState('');
    const rows = [
        ...sentEmails.map((item, index) => ({
            key: String(item.id || `sent-${item.subject || 'email'}-${item.sentAt || index}`),
            kind: 'sent',
            subject: item.subject || 'Email',
            to: (item.to || []).filter(Boolean),
            cc: (item.cc || []).filter(Boolean),
            when: item.sentAt,
            failed: Boolean(item.failed),
            message: dueDateWording(emailPlain(item.html) || item.emailType || ''),
            html: item.html || '',
            item,
        })),
        ...updateMails.map((item, index) => ({
            key: `preview-${item.createdAt || index}-${index}`,
            kind: 'preview',
            subject: item.channel === 'New comment'
                ? `New Comment: ${number || task.taskName}`
                : `Task Updated: ${number || task.taskName}`,
            to: [task.assigneeEmail, task.requesterEmail].filter(Boolean),
            cc: [],
            when: item.createdAt,
            failed: !item.emailSent,
            message: dueDateWording(String(item.text || '').trim()),
            html: '',
            item,
        })),
    ].sort((a, b) => new Date(b.when || 0) - new Date(a.when || 0));
    const selected = rows.find((row) => row.key === selectedKey) || rows[0] || null;
    const rowKeys = rows.map((row) => row.key).join('|');

    useEffect(() => {
        const place = () => {
            const top = inboxRef.current?.getBoundingClientRect().top || 0;
            if (!top) return;
            setInboxHeight(Math.max(320, Math.round(window.innerHeight - top - 16)));
        };
        place();
        const frame = requestAnimationFrame(place);
        window.addEventListener('resize', place);
        return () => {
            cancelAnimationFrame(frame);
            window.removeEventListener('resize', place);
        };
    }, [rows.length]);

    useEffect(() => {
        const keys = rowKeys ? rowKeys.split('|') : [];
        if (!keys.length) {
            if (selectedKey) setSelectedKey('');
            return;
        }
        if (!keys.includes(selectedKey)) setSelectedKey(keys[0]);
    }, [rowKeys, selectedKey]);

    if (rows.length === 0) {
        return (
            <div
                ref={inboxRef}
                style={inboxHeight ? { height: inboxHeight } : undefined}
                className="overflow-y-auto rounded-xl border border-slate-200 bg-white p-4"
            >
                <h3 className="mb-3 text-base font-semibold text-slate-800">Emails (0)</h3>
                <p className="text-sm text-slate-500">No emails have been sent for this task yet.</p>
            </div>
        );
    }

    return (
        <div
            ref={inboxRef}
            style={inboxHeight ? { height: inboxHeight } : undefined}
            className="grid min-h-0 overflow-hidden rounded-xl border border-slate-200 bg-white lg:grid-cols-[minmax(240px,34%)_minmax(0,1fr)]"
        >
            <div className="flex min-h-0 flex-col border-b border-slate-200 lg:border-b-0 lg:border-r">
                <h3 className="shrink-0 border-b border-slate-100 px-4 py-3 text-base font-semibold text-slate-800">Emails ({rows.length})</h3>
                <div className="min-h-0 flex-1 overflow-y-auto">
                    {rows.map((row) => {
                        const active = selected?.key === row.key;
                        const toLabel = row.to.map((address) => emailListName(address, task)).filter(Boolean).join(', ') || '—';
                        return (
                            <button
                                key={row.key}
                                type="button"
                                onClick={() => setSelectedKey(row.key)}
                                className={`flex w-full items-start gap-3 border-b border-slate-100 px-4 py-3 text-left ${active ? 'border-l-4 border-l-[#2563EB] bg-[#EFF6FF]' : 'border-l-4 border-l-transparent bg-white hover:bg-slate-50'}`}
                            >
                                <Mail size={16} className={`mt-0.5 shrink-0 ${active ? 'text-[#2563EB]' : 'text-slate-400'}`} />
                                <span className="min-w-0 flex-1">
                                    <span className="flex items-start justify-between gap-2">
                                        <span className="text-xs text-slate-500">{formatStamp(row.when)}</span>
                                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${row.failed ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-700'}`}>
                                            {row.failed ? 'Failed' : 'Sent'}
                                        </span>
                                    </span>
                                    <span className="mt-1 block truncate text-sm font-semibold text-slate-900">{row.subject}</span>
                                    <span className="mt-0.5 block truncate text-xs text-slate-500">To: {toLabel}</span>
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>
            <div className="flex min-h-0 flex-col">
                {selected ? (
                    <>
                        <div className="shrink-0 border-b border-slate-100 px-5 py-4">
                            <h4 className="text-lg font-semibold text-slate-900">{selected.subject}</h4>
                            <dl className="mt-3 space-y-1 text-sm text-slate-600">
                                <div className="grid grid-cols-[52px_minmax(0,1fr)] gap-2">
                                    <dt className="text-slate-400">To</dt>
                                    <dd className="min-w-0 break-words">{emailAddressLine(selected.to, task)}</dd>
                                </div>
                                <div className="grid grid-cols-[52px_minmax(0,1fr)] gap-2">
                                    <dt className="text-slate-400">CC</dt>
                                    <dd className="min-w-0 break-words">{emailAddressLine(selected.cc, task)}</dd>
                                </div>
                                <div className="grid grid-cols-[52px_minmax(0,1fr)] gap-2">
                                    <dt className="text-slate-400">Sent</dt>
                                    <dd>{formatStamp(selected.when)}</dd>
                                </div>
                            </dl>
                        </div>
                        <div className="min-h-0 flex-1 overflow-y-auto bg-[#f3f4f6]">
                            {selected.html ? (
                                <iframe
                                    title={selected.subject}
                                    srcDoc={selected.html}
                                    sandbox="allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation"
                                    className="h-full min-h-[520px] w-full border-0 bg-[#f3f4f6]"
                                />
                            ) : (
                                <p className="whitespace-pre-wrap p-5 text-sm leading-6 text-slate-600">{selected.message || 'No message copy was saved for this email.'}</p>
                            )}
                        </div>
                    </>
                ) : null}
            </div>
        </div>
    );
}

export default function TaskDetailsRoute() {
    return (
        <PermissionGuard moduleIds={['task_manager', 'hrm']} permissionType="view">
            <TaskDetailsPage />
        </PermissionGuard>
    );
}
