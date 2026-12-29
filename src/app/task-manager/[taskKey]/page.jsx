'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
    AlertTriangle,
    Building2,
    Calendar,
    Check,
    ChevronLeft,
    CircleCheck,
    Clock,
    ExternalLink,
    FileText,
    Link2,
    Mail,
    MoreHorizontal,
    Paperclip,
    Pencil,
    RefreshCw,
    UserRound,
    X,
} from 'lucide-react';
import CreateTaskModal from '@/app/task-manager/CreateTaskModal';
import { ERP_ATTACHMENT_ACCEPT, validateErpUploadFile } from '@/utils/uploadFileTypes';
import { WorkflowBoard } from '@/app/task-manager/WorkflowProcessModal';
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
import { deletedTaskToastDescription, refreshAfterTaskDelete } from '@/app/task-manager/refreshAfterTaskDelete';
import { isSystemSuperUser } from '@/utils/permissions';
import { toNextImageProfileSrc } from '@/utils/employeeProfileImage';

const TABS = [
    { id: 'overview', label: 'Overview' },
    { id: 'workflow', label: 'Workflow' },
    { id: 'updates', label: 'Work Updates' },
    { id: 'email', label: 'Emails' },
    { id: 'attachments', label: 'Attachments' },
    { id: 'history', label: 'History' },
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

function Avatar({ name, photo, size = 'h-9 w-9' }) {
    const [failed, setFailed] = useState(false);
    const initials = String(name || '?').trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
    const src = toNextImageProfileSrc(photo);
    if (src && !failed) {
        return <img src={src} alt="" onError={() => setFailed(true)} className={`${size} rounded-full object-cover`} />;
    }
    return <span className={`flex ${size} items-center justify-center rounded-full bg-blue-100 text-xs font-semibold text-blue-700`}>{initials}</span>;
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

function EmailChips({ item }) {
    return (
        <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500">Email notifications sent to</span>
            {item.assigneeName && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[calc(11px*var(--erp-ui))] font-medium text-emerald-700">
                    <Check size={12} /> Assignee ({item.assigneeName})
                </span>
            )}
            {item.requesterName && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[calc(11px*var(--erp-ui))] font-medium text-emerald-700">
                    <Check size={12} /> Requester ({item.requesterName})
                </span>
            )}
            <span className={`ml-auto text-[calc(11px*var(--erp-ui))] font-semibold ${item.emailSent ? 'text-emerald-600' : 'text-slate-400'}`}>
                {item.emailSent ? `Email Sent ${formatClock(item.createdAt)}` : 'Not sent'}
            </span>
        </div>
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
                    <ExternalLink size={14} /> Open task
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

function viewerOwnsSubtask(item, viewer) {
    if (!item || !viewer) return false;
    const ids = [viewer.employeeObjectId, viewer.empObjectId, viewer._id, viewer.id, viewer.userId]
        .map((value) => String(value || ''))
        .filter(Boolean);
    if (item.assigneeId && ids.includes(String(item.assigneeId))) return true;
    const codes = [viewer.employeeId, viewer.empId]
        .map((value) => String(value || '').trim().toLowerCase())
        .filter(Boolean);
    if (item.assigneeEmpId && codes.includes(String(item.assigneeEmpId).trim().toLowerCase())) return true;
    const names = [viewer.name, viewer.username, viewer.fullName]
        .map((value) => String(value || '').trim().toLowerCase())
        .filter(Boolean);
    const assignee = String(item.assigneeName || '').trim().toLowerCase();
    return Boolean(assignee && names.includes(assignee));
}

function TaskBox({ item, tone, onOpen }) {
    const boxClass = tone === 'main'
        ? 'border-blue-300 bg-blue-50'
        : tone === 'mine'
            ? 'border-emerald-300 bg-emerald-50'
            : 'border-slate-200 bg-white';
    return (
        <button
            type="button"
            onClick={onOpen}
            className={`block w-full rounded-2xl border p-4 text-left shadow-sm hover:border-blue-200 ${boxClass}`}
        >
            <div className="flex flex-wrap items-center gap-2">
                <p className="text-base font-bold text-slate-900">{item.taskNumber || 'Task'}</p>
                <span className="rounded-full bg-yellow-100 px-2 py-0.5 text-xs font-semibold text-yellow-800">{item.status || 'Pending'}</span>
            </div>
            <p className="mt-2 text-lg font-bold text-slate-900">{item.taskName}</p>
            <p className="mt-1 text-sm text-slate-500">{item.assigneeName || 'Unassigned'}</p>
            <div className="mt-4 grid grid-cols-2 gap-3 @min-[34rem]:grid-cols-3 @min-[52rem]:grid-cols-5">
                <p><span className="block text-xs text-slate-400">Task Type</span><span className="mt-1 inline-flex rounded-full bg-violet-50 px-2 py-0.5 text-xs font-semibold text-violet-700">{item.taskType || 'General Task'}</span></p>
                <p><span className="block text-xs text-slate-400">Task Priority</span><span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${PRIORITY_STYLE[item.priority] || 'bg-slate-100 text-slate-700'}`}>{item.priority || '—'}</span></p>
                <p><span className="block text-xs text-slate-400">Request Date</span><span className="mt-1 block text-sm text-slate-700">{item.createdAt || item.requestDate ? formatWhen(item.createdAt || item.requestDate) : '—'}</span></p>
                <p><span className="block text-xs text-slate-400">Task Completion Date</span><span className="mt-1 block text-sm text-slate-700">{item.completionDate ? formatDay(item.completionDate) : '—'}</span></p>
                <p><span className="block text-xs text-slate-400">Task Status</span><span className="mt-1 inline-flex rounded-full bg-yellow-100 px-2 py-0.5 text-xs font-semibold text-yellow-800">{item.status || 'Pending'}</span></p>
            </div>
        </button>
    );
}

function pendingFromError(err, fallbackPath) {
    const data = err?.response?.data;
    if (!data?.sourcePending) return null;
    return {
        message: data.message || 'This task is already on Pending. You can go to the task.',
        link: data.sourceLink || fallbackPath || '',
    };
}

function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read the file.'));
        reader.readAsDataURL(file);
    });
}

function assigneeCloseLabel(task, fallbackName) {
    const name = String(fallbackName || task?.assigneeName || '').trim();
    const empId = String(task?.assigneeEmpId || '').trim();
    if (name && empId && !name.includes(`(${empId})`)) return `${name} (${empId})`;
    return name || '—';
}

function RequestTaskClosureModal({ task, number, statusText, statusTone, assigneeName, busy, onClose, onSubmit }) {
    const fileRef = useRef(null);
    const [remarks, setRemarks] = useState('');
    const [file, setFile] = useState(null);
    const [error, setError] = useState('');
    const taskLabel = [number, task?.taskName].filter(Boolean).join(' : ') || 'Task';

    const pickFile = (list) => {
        const next = Array.from(list || [])[0];
        if (!next) return;
        const check = validateErpUploadFile(next);
        if (!check.ok) {
            setError(check.message);
            return;
        }
        setFile(next);
        setError('');
    };

    const submit = async (event) => {
        event.preventDefault();
        if (!remarks.trim()) {
            setError('Completion remarks are required.');
            return;
        }
        const attachments = file
            ? [{ name: file.name, data: await fileToDataUrl(file) }]
            : [];
        onSubmit(remarks.trim(), attachments);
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
                    <div>
                        <p className="mb-1.5 text-sm font-semibold text-slate-800">Supporting Attachment (Optional)</p>
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => fileRef.current?.click()}
                            className="flex h-10 w-full items-center gap-2 rounded-md border border-slate-200 px-3 text-left text-sm text-slate-600 disabled:opacity-60"
                        >
                            <Paperclip size={14} className="shrink-0 text-slate-400" />
                            <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700">Choose File</span>
                            <span className="truncate text-slate-400">{file ? file.name : 'No file chosen'}</span>
                        </button>
                        <input
                            ref={fileRef}
                            type="file"
                            accept={ERP_ATTACHMENT_ACCEPT}
                            className="hidden"
                            onChange={(event) => {
                                pickFile(event.target.files);
                                event.target.value = '';
                            }}
                        />
                    </div>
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

function TaskDetailsPage() {
    const params = useParams();
    const router = useRouter();
    const { toast } = useToast();
    const backToTaskList = useCallback(() => router.push('/task-manager'), [router]);
    const handleBackToList = useListReturnBack(backToTaskList);
    useRegisterErpBackHandler(handleBackToList);
    const taskKey = decodeURIComponent(String(params?.taskKey || ''));
    const [taskNumber, setTaskNumber] = useState('');
    const [listedNumber, setListedNumber] = useState('');
    const [tab, setTab] = useState('overview');
    const [showAllSubtasks, setShowAllSubtasks] = useState(false);
    const [task, setTask] = useState(null);
    const [error, setError] = useState('');
    const [editOpen, setEditOpen] = useState(false);
    const [assignOpen, setAssignOpen] = useState(false);
    const [subtaskOpen, setSubtaskOpen] = useState(false);
    const [noteAction, setNoteAction] = useState(null);
    const [menuOpen, setMenuOpen] = useState(false);
    const [updateText, setUpdateText] = useState('');
    const [people, setPeople] = useState([]);
    const [mentionIds, setMentionIds] = useState([]);
    const [busy, setBusy] = useState(false);
    const [sourceBlock, setSourceBlock] = useState(null);
    const [deleteOpen, setDeleteOpen] = useState(false);
    const [dateOpen, setDateOpen] = useState(false);
    const [dateReviewOpen, setDateReviewOpen] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
    const [closureOpen, setClosureOpen] = useState(false);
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
        const res = await axiosInstance.get(`/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}`, { skipToast: true });
        setTask(res.data?.task || null);
        setSourceBlock(null);
    }, [taskKey]);

    useEffect(() => {
        const query = new URLSearchParams(window.location.search);
        setTaskNumber(query.get('no') || '');
        setListedNumber(query.get('label') || '');
        const requested = query.get('tab');
        if (requested === 'comments') setTab('updates');
        else if (requested === 'subtasks') setTab('overview');
        else if (TABS.some((item) => item.id === requested)) setTab(requested);
    }, []);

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
        setShowAllSubtasks(false);
    }, [taskKey]);

    useEffect(() => {
        let cancelled = false;
        setError('');
        load().catch((err) => {
            if (!cancelled) setError(err?.response?.data?.message || 'Could not load this task.');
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

    const submitClosureRequest = async (description, attachments = []) => {
        setBusy(true);
        try {
            const res = await axiosInstance.post(
                `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}/completion`,
                { description, attachments },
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
                    description: res.data?.message || 'The completion date was not changed.',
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
                description: res.data?.message || 'The completion date was changed.',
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
                description: res.data?.message || 'The completion date was not changed.',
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
    const generalTask = !workOrderTask && task.taskCategory === 'General Task';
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
    const updatesLocked = generalClosed || task.displayStatus === 'Closed' || task.displayStatus === 'Completed' || task.status === 'Completed' || task.status === 'Closed';
    const waitingForRequester = taskWaitingOnRequester(task);
    const actionLocked = generalClosed
        || task.displayStatus === 'Closed'
        || task.displayStatus === 'Completed'
        || task.status === 'Completed'
        || task.status === 'Cancelled'
        || task.status === 'Rejected';
    const showEdit = Boolean(task.canEdit) && !actionLocked;
    const isSubtask = Boolean(String(task.parentTaskKey || '').trim());
    const viewerIds = [viewer?.employeeObjectId, viewer?.empObjectId, viewer?._id, viewer?.id, viewer?.userId].map((value) => String(value || '')).filter(Boolean);
    const viewerIsMainAssignee = viewerIds.includes(String(task.assigneeId || task.mainAssigneeId || ''))
        || String(viewer?.name || '').trim().toLowerCase() === String(task.mainAssigneeName || task.assigneeName || '').trim().toLowerCase();
    const showSubtask = !actionLocked && !isSubtask && (isSystemSuperUser() || viewerIsMainAssignee);
    const visibleTabs = TABS;
    const subtasks = Array.isArray(task.subtasks) ? task.subtasks : [];
    const visibleSubtasks = showAllSubtasks ? subtasks : subtasks.slice(0, 1);
    const showAssign = Boolean(task.canAssign) && !actionLocked;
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
    const timeline = [...(task.history || [])].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    const assigneeLabel = pinned?.name || (waitingForRequester ? '' : (task.mainAssigneeName || task.assigneeName || ''));
    const headerClose = generalTask && task.canCloseUnassigned ? closeUnassigned : null;
    const showClosureRequest = generalTask && Boolean(task.canCompleteGeneral);
    const workflowTitle = task.taskCategory === 'System Task' || task.taskCategory === 'Workflow Task' || task.taskCategory === 'Work Flow Task'
        ? `Linked Workflow: ${nameLines[0] || 'Task'}`
        : '';

    return (
        <Shell>
            <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-slate-500">
                <button type="button" onClick={handleBackToList} className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900">
                    <ChevronLeft size={16} /> Task Manager
                </button>
                <span>›</span>
                <span>Tasks</span>
                <span>›</span>
                <span className="font-semibold text-slate-800">{shownNumber || 'Task'}</span>
            </div>
            <div className="space-y-4">
                <section className="@container min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="flex min-w-0 items-start gap-3">
                            <span className="mt-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#2563EB] text-white">
                                <FileText size={20} />
                            </span>
                            <div className="min-w-0">
                                <p className="text-sm font-semibold text-slate-500">{shownNumber || 'Task'}</p>
                                <div className="mt-0.5 flex flex-wrap items-center gap-2">
                                    <h1 className="wrap-normal text-[clamp(1.25rem,3cqw,1.65rem)] font-bold leading-tight text-slate-900">{nameLines[0]}</h1>
                                    <span className={`max-w-full wrap-normal rounded-full px-2 py-0.5 text-xs font-semibold leading-5 ${statusTone}`}>
                                        {statusText}
                                    </span>
                                    {assigneeLabel ? (
                                        <span className="inline-flex items-center gap-1 text-sm text-slate-600">
                                            <UserRound size={14} /> {assigneeLabel}
                                        </span>
                                    ) : null}
                                </div>
                                {showProject ? <p className="mt-1 text-sm text-slate-500">{projectName}</p> : null}
                                {nameLines.slice(1).map((line) => (
                                    <p key={line} className="text-sm text-slate-500">{line}</p>
                                ))}
                                {task.parentTaskKey ? (
                                    <button
                                        type="button"
                                        onClick={() => router.push(`/task-manager/${encodeURIComponent(task.parentTaskKey)}${task.parentTaskNumber ? `?no=${encodeURIComponent(task.parentTaskNumber)}` : ''}`)}
                                        className="mt-1 text-sm font-semibold text-[#2563EB]"
                                    >
                                        Under {task.parentTaskNumber || task.parentTaskName || 'main task'}
                                    </button>
                                ) : null}
                                {task.closeMessage ? <p className="mt-1 text-sm text-slate-500">{task.closeMessage}</p> : null}
                            </div>
                        </div>
                        <div className="task-action-bar flex flex-wrap items-center justify-end gap-2">
                            {task.canChangeCompletionDate ? (
                                <button
                                    type="button"
                                    onClick={() => setDateOpen(true)}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700"
                                >
                                    <Calendar size={14} /> Change date
                                </button>
                            ) : null}
                            {showSubtask ? (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setSubtaskOpen(true)}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    <UserRound size={14} /> Create subtask
                                </button>
                            ) : null}
                            {showEdit ? (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setEditOpen(true)}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    <Pencil size={14} /> Edit
                                </button>
                            ) : null}
                            {showClosureRequest ? (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setClosureOpen(true)}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#2563EB] bg-white px-3 text-sm font-semibold text-[#2563EB] disabled:opacity-40"
                                >
                                    <CircleCheck size={14} /> Request Task Closure
                                </button>
                            ) : null}
                            {headerClose ? (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={headerClose}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#2563EB] bg-white px-3 text-sm font-semibold text-[#2563EB] disabled:opacity-40"
                                >
                                    <CircleCheck size={14} /> Close task
                                </button>
                            ) : null}
                        </div>
                    </div>
                    {sourceNotice ? (
                        <div className="mt-4">
                            <SourcePendingNotice notice={sourceNotice} onNavigate={openSource} title={workflowTitle} />
                        </div>
                    ) : null}
                    <div className="mt-3">
                        <div className="min-w-0">
                            {task.dateChangePending && task.dateChangeProposal ? (
                                <div className="mt-3 max-w-xl rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                                    <p className="font-semibold">
                                        {task.dateChangeProposal.requestedByName || 'Someone'} asked to change the completion date.
                                    </p>
                                    <p className="mt-1 text-xs text-amber-800">
                                        {task.canDecideDateChange
                                            ? 'Open the request to see the employee, the dates, and the update, then approve or reject it.'
                                            : task.dateChangeProposal.requestedByRole === 'reassignee'
                                                ? 'Waiting for the assignee to approve, or reject with a reason.'
                                                : 'Waiting for the requester to approve, or reject with a reason.'}
                                    </p>
                                    {task.canDecideDateChange ? (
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
                        <div className="task-action-bar mt-3 flex flex-wrap items-center gap-[clamp(0.35rem,1cqw,0.5rem)] empty:hidden">
                            {task.canReopen && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    title={task.reopenNeedsReason ? 'Enter a reason to reopen this task' : 'Reopen this task'}
                                    onClick={() => (task.reopenNeedsReason ? setNoteAction('reopen') : reopenNow())}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    <RefreshCw size={14} /> Reopen the task
                                </button>
                            )}
                            {task.canReturn && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setNoteAction('return')}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 disabled:opacity-40"
                                >
                                    <RefreshCw size={14} /> Return to assignee
                                </button>
                            )}
                            {task.canApproveGeneral && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={approveGeneral}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-sm font-semibold text-white disabled:opacity-40"
                                >
                                    <Check size={14} /> Accept & Close
                                </button>
                            )}
                            {task.canRejectGeneral && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setNoteAction('general-reject')}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-200 px-3 text-sm font-semibold text-rose-700 disabled:opacity-40"
                                >
                                    Reject
                                </button>
                            )}
                            {task.canSubmitCompletion && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setNoteAction('complete')}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-sm font-semibold text-white disabled:opacity-40"
                                >
                                    <Check size={14} /> Complete my task
                                </button>
                            )}
                            {(task.canRecallCompletion || task.canRecallGeneral) && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={recallCompletion}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 disabled:opacity-40"
                                >
                                    <RefreshCw size={14} /> Recall the task
                                </button>
                            )}
                            {task.canApproveCompletion && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={approveCompletion}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-sm font-semibold text-white disabled:opacity-40"
                                >
                                    <Check size={14} /> Approve
                                </button>
                            )}
                            {task.canRejectCompletion && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setNoteAction('reject-completion')}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-200 px-3 text-sm font-semibold text-rose-700 disabled:opacity-40"
                                >
                                    Reject
                                </button>
                            )}
                            {showAssign && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setAssignOpen(true)}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    <UserRound size={14} /> Assign
                                </button>
                            )}
                            {task.canHandBackToOriginal && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setNoteAction('hand-back')}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-sm font-semibold text-white disabled:opacity-40"
                                >
                                    <Check size={14} /> Complete
                                </button>
                            )}
                            {task.canRejectWithNote && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setNoteAction('reject')}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-200 px-3 text-sm font-semibold text-rose-700 disabled:opacity-40"
                                >
                                    Reject
                                </button>
                            )}
                            {task.taskCategory !== 'Project Task' && (task.canDelete || task.deleteBlockedByAssignee) && (
                                <button
                                    type="button"
                                    disabled={busy || deleting || !task.canDelete}
                                    title={task.deleteBlockedByAssignee ? 'This task has an assignee. Delete is disabled.' : 'Delete this task'}
                                    onClick={() => {
                                        if (task.canDelete) setDeleteOpen(true);
                                    }}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-200 px-3 text-sm font-semibold text-rose-700 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    Delete
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="mt-5 grid items-start gap-4 @min-[58rem]:grid-cols-[minmax(0,1.45fr)_minmax(280px,0.75fr)]">
                    <div className="min-w-0">
                    <div className="flex gap-1 overflow-x-auto border-b border-slate-200">
                        {visibleTabs.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => setTab(item.id)}
                                className={`whitespace-nowrap border-b-2 px-[clamp(0.5rem,1.4cqw,0.75rem)] py-2 text-[clamp(12px,1.7cqw,14px)] font-semibold ${tab === item.id ? 'border-[#2563EB] text-[#2563EB]' : 'border-transparent text-slate-500'}`}
                            >
                                {item.label}
                                {item.id === 'attachments' ? ` (${(task.attachments || []).length})` : ''}
                            </button>
                        ))}
                    </div>

                    <div className="pt-4">
                        {tab === 'overview' && !isSubtask && subtasks.length > 0 ? (
                            <div className="mb-4 space-y-3">
                                <TaskBox
                                    tone="main"
                                    item={{
                                        taskNumber: shownNumber,
                                        taskName: nameLines[0],
                                        status: statusText,
                                        assigneeName: assigneeLabel,
                                        taskType: task.taskCategory === 'Work Flow Task' ? 'Workflow Task' : task.taskCategory,
                                        priority: task.priority,
                                        requestDate: task.requestDate,
                                        completionDate: task.completionDate,
                                    }}
                                    onOpen={() => {}}
                                />
                                {visibleSubtasks.map((item) => (
                                    <TaskBox
                                        key={item.actionId}
                                        tone={viewerOwnsSubtask(item, viewer) ? 'mine' : 'other'}
                                        item={item}
                                        onOpen={() => router.push(`/task-manager/${encodeURIComponent(item.actionId)}${item.taskNumber ? `?no=${encodeURIComponent(item.taskNumber)}` : ''}`)}
                                    />
                                ))}
                                {subtasks.length > 1 && !showAllSubtasks ? (
                                    <button
                                        type="button"
                                        onClick={() => setShowAllSubtasks(true)}
                                        className="text-sm font-semibold text-[#2563EB]"
                                    >
                                        More
                                    </button>
                                ) : null}
                            </div>
                        ) : null}
                        {tab === 'overview' && (
                            <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">
                                <p className="flex items-center gap-2 font-semibold text-slate-800">
                                    <FileText size={16} className="text-[#2563EB]" /> Task Description
                                </p>
                                {descriptionView.intro.length ? (
                                    <div className="mt-3 space-y-1">
                                        {descriptionView.intro.map((line) => (
                                            <LinkedText key={line} text={line} className="block leading-6 text-slate-700" />
                                        ))}
                                    </div>
                                ) : null}
                                {!descriptionView.intro.length && !descriptionView.rows.length ? (
                                    <p className="mt-3 leading-6">No description.</p>
                                ) : null}
                                {descriptionView.rows.length ? (
                                    <div className="mt-3 divide-y divide-slate-100">
                                        {descriptionView.rows.map((row) => (
                                            <div key={`${row.label}-${row.value}`} className="grid grid-cols-[minmax(140px,0.8fr)_minmax(0,1.2fr)] items-center gap-3 py-2.5">
                                                <p className="flex items-center gap-2 text-slate-500">
                                                    <FileText size={14} className="text-slate-400" /> {row.label}
                                                </p>
                                                <LinkedText text={row.value} className="font-medium text-slate-800" />
                                            </div>
                                        ))}
                                    </div>
                                ) : null}
                                {task.accessPath && !generalTask ? (
                                    <a
                                        href={task.accessPath}
                                        onClick={(event) => handleNavigateFromTaskSectionClick(event, router, task.accessPath)}
                                        className="mt-3 inline-flex items-center gap-1.5 font-semibold text-[#2563EB]"
                                    >
                                        <ExternalLink size={14} /> Open this section
                                    </a>
                                ) : null}
                            </div>
                        )}
                        {tab === 'workflow' && <WorkflowBoard actionId={task.actionId} />}
                        {tab === 'updates' && (
                            <div>
                                <h3 className="mb-3 text-base font-semibold text-slate-800">Work Updates</h3>
                                <div className={`mb-4 rounded-xl border border-slate-200 p-3 ${updatesLocked ? 'opacity-60' : ''}`}>
                                    <textarea value={updateText} onChange={(event) => setUpdateText(event.target.value)} rows={3} disabled={updatesLocked} placeholder={updatesLocked ? 'This task is closed. An admin super user can reopen it. The requester of a general task can reopen it with a reason.' : 'Write the work update. Type @ and a name to email that person.'} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500 disabled:bg-slate-50" />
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
                                    <div className="mt-2 flex justify-end">
                                        <button type="button" disabled={updatesLocked || busy || !updateText.trim()} onClick={addUpdate} className="h-8 rounded-lg bg-[#2563EB] px-3 text-sm font-semibold text-white disabled:opacity-60">Post update</button>
                                    </div>
                                </div>
                                <div className="space-y-4">
                                    {updates.length === 0 && <p className="text-sm text-slate-500">No work updates yet.</p>}
                                    {updates.map((item, index) => (
                                        <article key={`${item.createdAt}-${index}`} className="grid grid-cols-[88px_16px_minmax(0,1fr)] gap-3">
                                            <div className="text-right text-xs text-slate-400">
                                                <p>{formatDay(item.createdAt)}</p>
                                                <p>{formatClock(item.createdAt)}</p>
                                            </div>
                                            <div className="flex flex-col items-center">
                                                <span className="mt-1 h-3 w-3 rounded-full bg-emerald-500" />
                                                {index < updates.length - 1 && <span className="mt-1 w-px flex-1 bg-sky-200" />}
                                            </div>
                                            <div className="rounded-xl border border-slate-200 p-3">
                                                <div className="flex items-start gap-2">
                                                    <Avatar name={item.authorName} />
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex flex-wrap items-center gap-2">
                                                            <p className="text-sm font-semibold text-slate-800">{item.authorName}</p>
                                                            <span className={`rounded-full px-2 py-0.5 text-[calc(11px*var(--erp-ui))] font-semibold ${item.kind === 'Rejected' ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600'}`}>{item.kind || 'Work Update'}</span>
                                                            {item.badge && item.badge !== item.kind ? (
                                                                <span className={`rounded-full px-2 py-0.5 text-[calc(11px*var(--erp-ui))] font-semibold ${item.badge === 'Rejected' ? 'bg-rose-50 text-rose-700' : 'bg-sky-50 text-sky-700'}`}>{item.badge}</span>
                                                            ) : null}
                                                        </div>
                                                        <p className="text-xs text-slate-500">{item.authorRole || '—'}</p>
                                                        <LinkedText text={item.text} className="mt-1 whitespace-pre-wrap text-sm text-slate-700" />
                                                        <EmailChips item={item} />
                                                    </div>
                                                </div>
                                            </div>
                                        </article>
                                    ))}
                                </div>
                            </div>
                        )}
                        {tab === 'email' && (
                            <div>
                                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                                    <h3 className="inline-flex items-center gap-2 text-base font-semibold text-slate-800"><Mail size={16} /> Emails for this task</h3>
                                    {task.accessPath && !generalTask ? (
                                        <a href={task.accessPath} onClick={(event) => handleNavigateFromTaskSectionClick(event, router, task.accessPath)} className="text-sm font-semibold text-[#2563EB]">Open the related page</a>
                                    ) : null}
                                </div>
                                <EmailInbox
                                    sentEmails={sentEmails}
                                    updateMails={updateMails}
                                    task={task}
                                    number={number}
                                    statusText={statusText}
                                />
                            </div>
                        )}
                        {tab === 'attachments' && (
                            <div className="space-y-2">
                                {(task.attachments || []).length === 0 && <p className="text-sm text-slate-500">No attachments.</p>}
                                {(task.attachments || []).map((file, index) => (
                                    <a key={`${file.fileName}-${index}`} href={file.url || undefined} target="_blank" rel="noreferrer" className="block rounded-lg border border-slate-200 px-3 py-2 text-sm text-blue-700">
                                        {file.fileName || 'Attachment'}
                                    </a>
                                ))}
                            </div>
                        )}
                        {tab === 'history' && (
                            <div className="space-y-3">
                                {(task.history || []).length === 0 && <p className="text-sm text-slate-500">No history yet.</p>}
                                {(task.history || []).map((item, index) => (
                                    <div key={`${item.createdAt}-${index}`} className="border-l-2 border-blue-200 pl-3">
                                        <p className="text-sm font-semibold text-slate-800">{item.event}</p>
                                        <p className="text-sm text-slate-600">{item.detail}</p>
                                        <p className="text-xs text-slate-400">{item.actorName} · {formatWhen(item.createdAt)}</p>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                    </div>
                    <aside className="space-y-4">
                        <div className="rounded-xl border border-slate-200 bg-white p-4">
                            <p className="mb-3 flex items-center gap-2 font-semibold text-slate-800">
                                <FileText size={16} className="text-[#2563EB]" /> Task Details
                            </p>
                            <DetailRow icon={FileText} label="Task Type" value={task.taskCategory === 'Work Flow Task' ? 'Workflow Task' : task.taskCategory} />
                            <DetailRow icon={AlertTriangle} label="Priority" value={task.priority} />
                            <DetailRow icon={UserRound} label="Requester" value={task.parentTaskKey ? (task.requesterName || task.taskOwnerName) : (task.taskOwnerName || task.requesterName)} />
                            <DetailRow icon={UserRound} label="Assignee" value={assigneeLabel || '—'} />
                            <DetailRow icon={Building2} label="Department" value={task.department || '—'} />
                            <DetailRow icon={Link2} label="Related To" value={task.relatedTo || task.moduleLabel || '—'} />
                            <DetailRow icon={Calendar} label="Request Date" value={formatWhen(task.requestDate)} />
                            <DetailRow icon={Calendar} label="Due Date" value={formatDay(task.completionDate)} />
                            <DetailRow icon={Clock} label="Last Update" value={formatWhen(task.updatedAt || task.requestDate)} />
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-white p-4">
                            <p className="mb-3 flex items-center gap-2 font-semibold text-slate-800">
                                <Clock size={16} className="text-[#2563EB]" /> Activity Timeline
                            </p>
                            {timeline.length === 0 ? (
                                <p className="text-sm text-slate-500">No activity yet.</p>
                            ) : (
                                <div className="space-y-4">
                                    {timeline.map((item, index) => (
                                        <div key={`${item.createdAt}-${index}`} className="grid grid-cols-[12px_minmax(0,1fr)_auto] gap-3">
                                            <span className="mt-1.5 h-2.5 w-2.5 rounded-full bg-[#2563EB]" />
                                            <div className="min-w-0">
                                                <p className="text-sm font-semibold text-slate-800">{item.event || 'Updated'}</p>
                                                <p className="text-xs text-slate-500">{item.detail || (item.actorName ? `by ${item.actorName}` : '')}</p>
                                            </div>
                                            <p className="whitespace-nowrap text-xs text-slate-400">{formatWhen(item.createdAt)}</p>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </aside>
                    </div>

                    <div className="mt-4 grid gap-3 @min-[40rem]:grid-cols-2">
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-[clamp(0.75rem,3cqw,1rem)]">
                        <div className="flex gap-2">
                            <Mail className="mt-0.5 text-emerald-600" size={18} />
                            <div>
                                <p className="wrap-normal text-[clamp(12px,4.2cqw,14px)] font-semibold leading-snug text-emerald-800">Automatic email notification on every work update</p>
                                <p className="mt-1 wrap-normal text-[clamp(11px,3.6cqw,12px)] leading-snug text-emerald-700">A mentioned person receives the email. If nobody is mentioned, the current assignee receives it, with the task link.</p>
                            </div>
                        </div>
                    </div>
                    <div className="rounded-2xl bg-white p-[clamp(0.75rem,3cqw,1rem)] shadow-sm">
                        <h3 className="wrap-normal text-[clamp(12px,4.2cqw,14px)] font-semibold text-slate-800">Notification Settings</h3>
                        <SettingRow
                            title="Send email on work update"
                            hint="Notify a mentioned person, or the assignee"
                            checked={notes.workUpdate !== false}
                            disabled={taskFinished}
                            onChange={(workUpdate) => { if (!taskFinished) saveNotifications({ ...notes, workUpdate }); }}
                        />
                        <h3 className="mb-2 mt-4 wrap-normal text-[clamp(12px,4.2cqw,14px)] font-semibold text-slate-800">Notification Recipients</h3>
                        <Recipient
                            name={task.requesterBaseName || String(task.requesterName || '').replace(/\s*\([^)]*\)\s*$/, '').trim()}
                            role="Requester"
                            email={task.requesterEmail}
                            photo={task.requesterPhoto}
                            active={notes.workUpdate !== false || notes.comment !== false}
                        />
                        {(Array.isArray(task.handoff) && task.handoff.length ? task.handoff : [{
                            personName: task.assigneeName,
                            personRole: 'Assignee',
                            role: 'Assignee',
                            personPhoto: task.assigneePhoto,
                            current: true,
                        }]).map((person, index) => (
                            <Recipient
                                key={`${person.personName || person.role}-${index}`}
                                name={person.personName}
                                role={person.role || person.personRole || 'Assignee'}
                                email={person.email || (person.current ? task.assigneeEmail : '')}
                                photo={person.personPhoto}
                                active={Boolean(person.current) && (notes.workUpdate !== false || notes.comment !== false)}
                            />
                        ))}
                    </div>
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
                                title: res.data?.outcome === 'pending' ? 'Sent for approval' : 'Completion date changed',
                                description: res.data?.message || 'The completion date was updated.',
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
            {deleteOpen && (
                <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 p-4">
                    <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-2xl">
                        <h2 className="text-base font-semibold text-slate-800">Delete task</h2>
                        <p className="mt-2 text-sm text-slate-600">
                            Delete {shownNumber ? `${shownNumber} — ` : ''}{task.taskName}?{' '}
                            {generalTask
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
                                onClick={() => setDeleteOpen(false)}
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
                                            `/Employee/task-manager/tasks/${encodeURIComponent(taskKey)}`,
                                            { skipToast: true },
                                        );
                                        toast({
                                            title: 'Task deleted',
                                            description: deletedTaskToastDescription(task.taskCategory, deleted?.data),
                                        });
                                        refreshAfterTaskDelete();
                                        router.push('/task-manager');
                                    } catch (err) {
                                        toast({
                                            title: 'Could not delete the task',
                                            description: err?.response?.data?.message || 'Try again.',
                                        });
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
            {(editOpen || assignOpen || subtaskOpen) && (
                <CreateTaskModal
                    open
                    mode={subtaskOpen ? 'subtask' : assignOpen ? 'assign' : 'edit'}
                    initialTask={subtaskOpen ? null : task}
                    parentTask={subtaskOpen ? task : null}
                    onClose={() => {
                        setEditOpen(false);
                        setAssignOpen(false);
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
                    fieldLabel={noteAction === 'reject-date' || noteAction === 'reopen' || noteAction === 'reject-completion' ? 'Reason' : 'Description'}
                    title={noteAction === 'reject-date'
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
                    hint={noteAction === 'reject-date'
                        ? 'A reason is required. The completion date stays the same, and the person who asked is emailed that reason at their company address.'
                        : noteAction === 'reopen'
                        ? 'A reason is required. The task becomes Open again. The original assignee is emailed the task number and a link to this page.'
                        : noteAction === 'reject-completion'
                        ? 'A reason is required. It is emailed to the reassigned employee, saved in Emails, and shown in Work Updates. They get Complete my task again.'
                        : noteAction === 'reject' && ['System Task', 'Workflow Task', 'Work Flow Task'].includes(task?.taskCategory)
                        ? 'A comment is required. The status becomes Rejected.'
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
                    submitLabel={noteAction === 'reject-date'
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

function DetailRow({ icon: Icon, label, value }) {
    return (
        <div className="grid grid-cols-[minmax(90px,0.9fr)_minmax(0,1.1fr)] items-center gap-2 py-1.5 text-sm">
            <p className="text-slate-500">{label}</p>
            <p className="flex min-w-0 items-center gap-1.5 font-medium text-slate-800">
                {Icon ? <Icon size={14} className="shrink-0 text-slate-400" /> : null}
                <span className="min-w-0 wrap-normal">{value || '—'}</span>
            </p>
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
                        Approve changes the completion date to the requested date. Reject keeps the current date and emails the reason to this employee.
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
    const hint = task.dateChangeRole === 'requester'
        ? (hasReassignee
            ? 'A description is required. The date changes now. The requester, assignee, and reassignee are emailed at their company address.'
            : 'A description is required. The date changes now. The requester and assignee are emailed at their company address.')
        : task.dateChangeRole === 'reassignee'
            ? 'A description is required. The assignee is emailed at their company address to approve or reject this change. If it is approved, the requester and reassignee are emailed.'
            : (hasReassignee
                ? 'A description is required. The requester is emailed at their company address to approve or reject this change. If it is approved, the assignee and reassignee are emailed.'
                : 'A description is required. The requester is emailed at their company address to approve or reject this change. If it is approved, the assignee is emailed.');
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
                <h2 className="text-base font-semibold text-slate-800">Change completion date</h2>
                <p className="mt-1 text-sm text-slate-500">{hint}</p>
                <label className="mt-4 block text-xs font-semibold text-slate-500">
                    Current completion date
                    <input
                        type="text"
                        readOnly
                        value={formatDay(task.completionDate)}
                        className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700"
                    />
                </label>
                {task.originalCompletionDate ? (
                    <label className="mt-3 block text-xs font-semibold text-slate-500">
                        Original completion date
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
                        {busy ? 'Saving...' : (task.dateChangeRole === 'requester' ? 'Change date' : 'Send for approval')}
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

function senderLabel(from) {
    const raw = String(from || '').trim();
    if (!raw) return 'VeRP';
    const named = raw.match(/^\s*"?([^"<]+)"?\s*</);
    if (named?.[1]?.trim()) return named[1].trim();
    if (/verp|vitsllc|vegadigital|no-?reply/i.test(raw)) return 'VeRP';
    return raw;
}

function emailPlain(value) {
    return String(value || '')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&quot;/gi, '"')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function emailSnippet(value, limit = 120) {
    const text = String(value || '')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&quot;/gi, '"')
        .replace(/\s+/g, ' ')
        .trim();
    if (!text || text.length <= limit) return text;
    return `${text.slice(0, limit).trim()}…`;
}

function formatListTime(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const dayKey = (input) => new Intl.DateTimeFormat('en-CA', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        timeZone: 'Asia/Dubai',
    }).format(input);
    if (dayKey(date) === dayKey(new Date())) return formatClock(value);
    const year = new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: 'Asia/Dubai' }).format(date);
    const thisYear = new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: 'Asia/Dubai' }).format(new Date());
    const options = { month: 'short', day: 'numeric', timeZone: 'Asia/Dubai' };
    if (year !== thisYear) options.year = 'numeric';
    return new Intl.DateTimeFormat('en-US', options).format(date);
}

function EmailInbox({ sentEmails, updateMails, task, number, statusText }) {
    const [openKey, setOpenKey] = useState(null);
    const rows = [
        ...sentEmails.map((item, index) => ({
            key: String(item.id || `sent-${item.subject || 'email'}-${item.sentAt || index}`),
            kind: 'sent',
            from: senderLabel(item.from),
            subject: item.subject || 'Email',
            preview: emailSnippet(item.html) || item.emailType || '',
            when: item.sentAt,
            item,
        })),
        ...updateMails.map((item, index) => ({
            key: `preview-${item.createdAt || index}-${index}`,
            kind: 'preview',
            from: 'VeRP',
            subject: item.channel === 'New comment'
                ? `New Comment: ${number || task.taskName}`
                : `Task Updated: ${number || task.taskName}`,
            preview: emailSnippet(item.text),
            when: item.createdAt,
            item,
            mode: item.channel === 'New comment' ? 'comment' : 'update',
        })),
    ].sort((a, b) => new Date(b.when || 0) - new Date(a.when || 0));

    if (rows.length === 0) {
        return <p className="text-sm text-slate-500">No emails have been sent for this task yet.</p>;
    }

    const open = rows.find((row) => row.key === openKey);
    if (open) {
        return (
            <div>
                <button
                    type="button"
                    onClick={() => setOpenKey(null)}
                    className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-[#2563EB]"
                >
                    <ChevronLeft size={16} /> All emails
                </button>
                {open.kind === 'sent' ? (
                    <SentEmailBlock email={open.item} />
                ) : (
                    <EmailPreview mode={open.mode} task={task} number={number} item={open.item} statusText={statusText} />
                )}
            </div>
        );
    }

    return (
        <div className="overflow-hidden rounded-xl border border-slate-200">
            {rows.map((row) => (
                <button
                    key={row.key}
                    type="button"
                    onClick={() => setOpenKey(row.key)}
                    className="flex w-full items-center gap-3 border-b border-slate-100 px-3 py-3 text-left last:border-b-0 hover:bg-slate-50"
                >
                    <span className="hidden w-28 shrink-0 truncate text-sm font-semibold text-slate-800 sm:block">{row.from}</span>
                    <span className="min-w-0 flex-1">
                        <span className="flex items-baseline gap-2 sm:hidden">
                            <span className="truncate text-sm font-semibold text-slate-800">{row.from}</span>
                            <span className="ml-auto shrink-0 text-xs text-slate-500">{formatListTime(row.when)}</span>
                        </span>
                        <span className="block truncate text-sm text-slate-800">
                            <span className="font-medium">{row.subject}</span>
                            {row.preview ? <span className="font-normal text-slate-500"> — {row.preview}</span> : null}
                        </span>
                    </span>
                    <span className="hidden shrink-0 text-xs font-medium text-slate-500 sm:block">{formatListTime(row.when)}</span>
                </button>
            ))}
        </div>
    );
}

function emailSrcDoc(html) {
    const body = String(html || '');
    if (/<html[\s>]/i.test(body)) return body;
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><base target="_blank"></head><body style="margin:16px;font-family:Segoe UI,Tahoma,sans-serif;font-size:14px;line-height:1.5;color:#1e293b;">${body}</body></html>`;
}

function SentEmailFrame({ title, html }) {
    const frameRef = useRef(null);
    const fit = () => {
        const frame = frameRef.current;
        const height = frame?.contentDocument?.documentElement?.scrollHeight;
        if (height) frame.style.height = `${height}px`;
    };
    return (
        <iframe
            ref={frameRef}
            title={title || 'Sent email'}
            sandbox="allow-popups allow-popups-to-escape-sandbox allow-same-origin"
            srcDoc={emailSrcDoc(html)}
            onLoad={fit}
            className="w-full border-0 bg-white"
            style={{ height: '8rem' }}
        />
    );
}

function SentEmailBlock({ email }) {
    const to = (email.to || []).filter(Boolean).join(', ') || '—';
    const cc = (email.cc || []).filter(Boolean).join(', ');
    return (
        <article className="overflow-hidden rounded-xl border border-slate-200">
            <div className="border-b border-slate-100 px-4 py-3">
                <p className="text-sm font-semibold text-slate-800">{email.subject || 'Email'}</p>
                {email.emailType ? <p className="text-xs text-slate-500">{email.emailType}</p> : null}
            </div>
            <div className="space-y-1 px-4 py-3 text-sm text-slate-600">
                <p><span className="text-slate-400">From:</span> {email.from || 'VeRP Notifications'}</p>
                <p><span className="text-slate-400">To:</span> {to}</p>
                {cc ? <p><span className="text-slate-400">Cc:</span> {cc}</p> : null}
                <p><span className="text-slate-400">Date:</span> {formatWhen(email.sentAt)}</p>
            </div>
            {email.html ? (
                <div className="border-t border-slate-100 bg-white">
                    <SentEmailFrame title={email.subject || 'Sent email'} html={email.html} />
                </div>
            ) : (
                <p className="px-4 pb-4 text-sm text-slate-500">This email was sent before the message copy was saved. The subject and recipients above are the record of it.</p>
            )}
        </article>
    );
}

function EmailPreview({ mode, task, number, item, statusText }) {
    const to = [task.assigneeEmail, task.requesterEmail].filter(Boolean).join(', ') || 'No company email on file';
    const nameLines = taskNameLines(task);
    const body = item?.text ? String(item.text).replace(/<[^>]+>/g, '') : 'No update has been posted yet.';
    return (
        <div className="overflow-hidden rounded-xl border border-slate-200">
            <div className="border-b border-slate-100 px-4 py-3">
                <p className="text-sm font-semibold text-slate-800">{mode === 'update' ? `Task Updated: ${number || task.taskName}` : `New Comment: ${number || task.taskName}`}</p>
                <p className="text-sm text-slate-500">{nameLines.join(' · ')}</p>
            </div>
            <div className="space-y-1 px-4 py-3 text-sm text-slate-600">
                <p><span className="text-slate-400">From:</span> no-reply@vegadigital.ae</p>
                <p><span className="text-slate-400">To:</span> {to}</p>
                <p><span className="text-slate-400">Date:</span> {formatWhen(item?.createdAt || task.updatedAt)}</p>
            </div>
            <div className="px-4 pb-4 text-sm text-slate-700">
                <p>Hi,</p>
                <p className="mt-2">{mode === 'update' ? 'The following task has been updated:' : 'A new comment was added:'}</p>
                <dl className="mt-3 grid grid-cols-[140px_1fr] gap-y-1">
                    <dt className="text-slate-400">Task Number</dt><dd>{number || '—'}</dd>
                    <dt className="text-slate-400">Task Name</dt><dd>{nameLines.map((line) => <span key={line} className="block">{line}</span>)}</dd>
                    <dt className="text-slate-400">{mode === 'update' ? 'Update By' : 'Comment By'}</dt><dd>{item?.authorName || '—'}</dd>
                    <dt className="text-slate-400">{mode === 'update' ? 'Update Details' : 'Comment'}</dt><dd>{body}</dd>
                    <dt className="text-slate-400">Current Status</dt><dd>{statusText}</dd>
                    <dt className="text-slate-400">Updated On</dt><dd>{formatWhen(item?.createdAt || task.updatedAt)}</dd>
                </dl>
                <p className="mt-4 text-xs text-slate-400">This is an automated notification from the Vega Digital Task Management System.</p>
                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                    <p className="text-sm font-bold text-[#1D4ED8]">VEGA DIGITAL</p>
                    <p className="text-xs text-slate-400">Your Trusted Technology Partner</p>
                </div>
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
