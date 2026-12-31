'use client';

import { Calendar, Flag, Monitor, MoreHorizontal, Settings, Workflow } from 'lucide-react';
import { listStatus } from '@/app/task-manager/pendingHoldLine';
import { listedTaskNumber } from '@/app/task-manager/workOrderTaskLabel';
import { taskNameLines } from '@/app/task-manager/taskNameLines';
import { employeeListName } from '@/app/task-manager/taskRolePeople';
import { toNextImageProfileSrc } from '@/utils/employeeProfileImage';

const COLUMN_BARS = {
    mine: 'bg-[#2563EB]',
    requested: 'bg-violet-500',
    today: 'bg-sky-500',
    overdue: 'bg-rose-500',
    review: 'bg-amber-400',
    completed: 'bg-emerald-500',
};

const TYPE_META = {
    'System Task': { label: 'System', icon: Monitor, className: 'bg-sky-50 text-sky-700' },
    'Workflow Task': { label: 'Workflow', icon: Workflow, className: 'bg-emerald-50 text-emerald-700' },
    'Work Flow Task': { label: 'Workflow', icon: Workflow, className: 'bg-emerald-50 text-emerald-700' },
    'General Task': { label: 'General', icon: Settings, className: 'bg-slate-100 text-slate-600' },
    'Project Task': { label: 'Project', icon: Settings, className: 'bg-violet-50 text-violet-700' },
};

const PRIORITY_META = {
    High: 'bg-rose-50 text-rose-600',
    Medium: 'bg-amber-50 text-amber-600',
    Low: 'bg-emerald-50 text-emerald-600',
};

const AVATAR_COLORS = ['#3B82F6', '#8B5CF6', '#F59E0B', '#10B981', '#EF4444', '#0EA5E9', '#EC4899'];

function closedTask(task) {
    if (task?.reviewPending) return false;
    const shown = listStatus(task);
    return shown === 'Completed' || shown === 'Closed' || shown === 'Rejected' || shown === 'Cancelled';
}

export function boardColumnFor(task) {
    if (closedTask(task)) return 'completed';
    if (task?.reviewPending || task?.completionPending || listStatus(task) === 'Pending Review') return 'review';
    if (listStatus(task) === 'Overdue') return 'overdue';
    return 'mine';
}

function formatDue(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Dubai',
    }).format(date);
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

function AssigneeMark({ name, photo }) {
    const src = toNextImageProfileSrc(photo);
    const label = name ? employeeListName(name) : 'Unassigned';
    return (
        <div className="mt-3 flex items-center gap-2">
            {src ? (
                <img src={src} alt="" className="h-7 w-7 rounded-full object-cover bg-slate-100" />
            ) : (
                <span
                    className="flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-semibold text-white"
                    style={{ backgroundColor: colorFor(name || 'Unassigned') }}
                >
                    {initials(name || 'Unassigned')}
                </span>
            )}
            <span className="truncate text-sm text-slate-600">{label}</span>
        </div>
    );
}

function BoardCard({ task, title, overdue, onOpen, parentsWithSubtasks }) {
    const type = TYPE_META[task.taskCategory] || TYPE_META['General Task'];
    const TypeIcon = type.icon;
    const priority = task.priority || 'Medium';
    const assignee = task.mainAssigneeName || task.assigneeName || '';
    const photo = task.mainAssigneePhoto || task.assigneePhoto || '';
    const done = closedTask(task);
    return (
        <button
            type="button"
            onClick={() => onOpen(task)}
            className="w-full rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm hover:border-slate-300"
        >
            <p className="text-sm font-semibold leading-5 text-slate-900">{title}</p>
            <p className="mt-1 text-xs text-slate-400">
                ID: {listedTaskNumber(task) || task.taskNumber || '—'}
                {(String(task?.parentTaskKey || '').trim() || task?.hasSubtasks || parentsWithSubtasks?.has(String(task?.actionId || ''))) ? (
                    <span className="ml-1 text-[length:inherit] font-[inherit] text-emerald-600">(G)</span>
                ) : null}
                {(Boolean(String(task?.workOrderNo || '').trim()) || /^Work Order\b/i.test(String(task?.requestType || '')) || task?.taskCategory === 'Project Task') ? (
                    <span className="ml-1 text-[length:inherit] font-[inherit] text-violet-600">(P)</span>
                ) : null}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${type.className}`}>
                    <TypeIcon size={12} /> {type.label}
                </span>
                {done ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                        Completed
                    </span>
                ) : (
                    <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${PRIORITY_META[priority] || PRIORITY_META.Medium}`}>
                        <Flag size={11} /> {priority}
                    </span>
                )}
            </div>
            <p className={`mt-2 inline-flex items-center gap-1 text-xs ${overdue && !done ? 'font-semibold text-rose-600' : 'text-slate-500'}`}>
                <Calendar size={12} /> Due: {formatDue(task.completionDate)}
            </p>
            <AssigneeMark name={assignee} photo={photo} />
        </button>
    );
}

export default function TaskBoardView({ columns = [], titles, onOpen, parentsWithSubtasks }) {
    const grouped = columns.map((column) => ({
        ...column,
        bar: column.bar || COLUMN_BARS[column.id] || 'bg-slate-300',
        tasks: column.tasks || [],
    }));

    return (
        <div className="flex gap-3 overflow-x-auto pb-2">
            {grouped.map((column) => (
                <section key={column.id} className="flex min-w-[220px] flex-1 flex-col rounded-2xl bg-slate-100/80">
                    <div className={`h-1 rounded-t-2xl ${column.bar}`} />
                    <div className="flex items-center justify-between px-3 py-2.5">
                        <h2 className="text-sm font-semibold text-slate-800">
                            {column.label} ({column.tasks.length})
                        </h2>
                        <MoreHorizontal size={16} className="text-slate-400" />
                    </div>
                    <div className="flex max-h-[calc(100vh-280px)] flex-col gap-2 overflow-y-auto px-2 pb-3">
                        {column.tasks.length === 0 ? (
                            <p className="px-1 py-6 text-center text-xs text-slate-400">No tasks</p>
                        ) : column.tasks.map((task) => {
                            const title = titles.get(task.actionId) || taskNameLines(task)[0] || task.taskName || 'Task';
                            return (
                                <BoardCard
                                    key={task.actionId || task.taskNumber}
                                    task={task}
                                    title={title}
                                    overdue={column.id === 'overdue'}
                                    onOpen={onOpen}
                                    parentsWithSubtasks={parentsWithSubtasks}
                                />
                            );
                        })}
                    </div>
                </section>
            ))}
        </div>
    );
}
