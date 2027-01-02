'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Info, Search, X } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { DatePicker } from '@/components/ui/date-picker';
import LinkedText from '@/app/task-manager/linkedText';

const TASK_TYPE = 'General Task';
const TASK_NAME_MAX = 50;
const PRIORITIES = ['Low', 'Medium', 'High'];
const PRIORITY_DOT = {
    Low: 'accent-emerald-600',
    Medium: 'accent-amber-500',
    High: 'accent-rose-500',
};

const EMPTY_FORM = {
    taskType: TASK_TYPE,
    priority: 'Medium',
    taskName: '',
    description: '',
    assigneeId: '',
    completionDate: '',
};

function storedMainTaskNumber(parentTask, fallback = '') {
    const saved = String(parentTask?.taskNumber || '').trim();
    if (/^TSK-\d{2}-\d+$/i.test(saved)) return saved;
    const shown = String(fallback || '').trim();
    if (/^TSK-\d{2}-\d+$/i.test(shown)) return shown;
    return saved || shown;
}

function nextSubtaskNumberOf(parentTask, fallback = '') {
    const parentNumber = storedMainTaskNumber(parentTask, fallback);
    if (!/^TSK-\d{2}-\d+$/i.test(parentNumber)) return '';
    let max = 0;
    (Array.isArray(parentTask?.subtasks) ? parentTask.subtasks : []).forEach((row) => {
        const match = new RegExp(`^${parentNumber.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d{2,})$`, 'i').exec(String(row?.taskNumber || '').trim());
        if (!match) return;
        max = Math.max(max, Number(match[1]) || 0);
    });
    return `${parentNumber}-${String(max + 1).padStart(2, '0')}`;
}

const DESCRIPTION_PLACEHOLDER = 'Enter task description';

function DescriptionField({ value, onChange }) {
    const [editing, setEditing] = useState(false);
    const areaRef = useRef(null);

    useEffect(() => {
        if (editing) areaRef.current?.focus();
    }, [editing]);

    const edit = () => setEditing(true);

    return (
        <div className={`w-full rounded-md border px-3 py-2 text-sm text-slate-800 ${editing ? 'border-blue-500' : 'border-slate-200'}`}>
            {editing ? (
                <textarea
                    ref={areaRef}
                    value={value}
                    onChange={(event) => onChange(event.target.value)}
                    onBlur={() => {
                        window.setTimeout(() => setEditing(false), 0);
                    }}
                    rows={3}
                    placeholder={DESCRIPTION_PLACEHOLDER}
                    className="w-full resize-none bg-transparent outline-none placeholder:text-slate-400"
                />
            ) : (
                <div
                    role="textbox"
                    aria-label="Description"
                    tabIndex={0}
                    onClick={(event) => {
                        if (event.target.closest('a')) return;
                        edit();
                    }}
                    onKeyDown={(event) => {
                        if (event.target.closest('a')) return;
                        if (event.key === 'Enter' || event.key === ' ') edit();
                    }}
                    className="min-h-[72px] cursor-text"
                >
                    {String(value || '').trim() ? (
                        <LinkedText text={value} className="whitespace-pre-wrap leading-6" />
                    ) : (
                        <span className="text-slate-400">{DESCRIPTION_PLACEHOLDER}</span>
                    )}
                </div>
            )}
        </div>
    );
}

function FieldLabel({ children, required }) {
    return (
        <span className="mb-1.5 block text-[13px] font-semibold text-slate-800">
            {children}
            {required ? <span className="text-rose-500"> *</span> : null}
        </span>
    );
}

function toDateInput(value) {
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

export default function CreateTaskModal({ open, onClose, onCreated, initialTask = null, mode = '', parentTask = null, parentTaskNumber = '' }) {
    const { toast } = useToast();
    const pickerRef = useRef(null);
    const dueDateRef = useRef(null);
    const justPickedRef = useRef(false);
    const [form, setForm] = useState(EMPTY_FORM);
    const [employees, setEmployees] = useState([]);
    const [loadingPeople, setLoadingPeople] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');
    const [pickerOpen, setPickerOpen] = useState(false);
    const [employeeQuery, setEmployeeQuery] = useState('');

    useEffect(() => {
        if (!open) return undefined;
        setForm(
            initialTask
                ? {
                      taskType: TASK_TYPE,
                      priority: initialTask.priority || 'Medium',
                      taskName: initialTask.taskName || '',
                      description: initialTask.description || '',
                      assigneeId: initialTask.assigneeId || '',
                      completionDate: toDateInput(initialTask.completionDate || initialTask.requestDate),
                  }
                : EMPTY_FORM,
        );
        setError('');
        setSubmitting(false);
        setPickerOpen(false);
        setEmployeeQuery('');
    }, [open, initialTask]);

    useEffect(() => {
        if (!open) return undefined;
        let cancelled = false;
        setLoadingPeople(true);
        axiosInstance
            .get('/Employee/task-manager/assignees', { skipToast: true })
            .then((res) => {
                if (!cancelled) setEmployees(Array.isArray(res.data?.employees) ? res.data.employees : []);
            })
            .catch((err) => {
                if (!cancelled) setError(err?.response?.data?.message || 'Could not load assignees.');
            })
            .finally(() => {
                if (!cancelled) setLoadingPeople(false);
            });
        return () => {
            cancelled = true;
        };
    }, [open]);

    useEffect(() => {
        if (!open) return undefined;
        const button = dueDateRef.current?.querySelector('button');
        if (button) button.type = 'button';
        return undefined;
    }, [open, form.completionDate, initialTask, mode]);

    useEffect(() => {
        if (!pickerOpen) return undefined;
        const close = (event) => {
            if (pickerRef.current && !pickerRef.current.contains(event.target)) setPickerOpen(false);
        };
        window.addEventListener('mousedown', close);
        return () => window.removeEventListener('mousedown', close);
    }, [pickerOpen]);

    const selectEmployee = (employeeId) => {
        // Safari sends a second click to the assignee button after a choice inside a menu.
        // That click would toggle the menu open again, so ignore it.
        justPickedRef.current = true;
        setField('assigneeId', employeeId);
        setEmployeeQuery('');
        setPickerOpen(false);
        window.setTimeout(() => {
            justPickedRef.current = false;
        }, 300);
    };

    const assigning = mode === 'assign';
    const creatingSubtask = mode === 'subtask';
    const dateLocked = Boolean(initialTask) && !creatingSubtask;
    const assigneeLocked = !assigning && mode === 'edit' && initialTask?.canEdit === false;
    const assigneeOptions = [...employees];
    if (
        initialTask?.assigneeId &&
        !assigneeOptions.some((employee) => employee.id === initialTask.assigneeId)
    ) {
        assigneeOptions.unshift({
            id: initialTask.assigneeId,
            name: initialTask.assigneeName || 'Current assignee',
            employeeId: initialTask.assigneeEmpId || '',
        });
    }
    const selectedEmployee = assigneeOptions.find((employee) => employee.id === form.assigneeId) || null;
    const visibleEmployees = useMemo(() => {
        const needle = employeeQuery.trim().toLowerCase();
        if (!needle) return assigneeOptions;
        return assigneeOptions.filter((employee) => {
            const label = `${employee.name || ''} ${employee.employeeId || ''}`.toLowerCase();
            return label.includes(needle);
        });
    }, [assigneeOptions, employeeQuery]);

    if (!open) return null;

    const setField = (key, value) => {
        setForm((current) => ({ ...current, [key]: value }));
        setError('');
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        // DatePicker opens from a button with no type, so a calendar click would submit this form.
        const submitter = event.nativeEvent?.submitter;
        if (submitter && submitter.getAttribute('data-slot') === 'button') return;
        if (!form.taskName.trim()) {
            setError('Task name is required.');
            return;
        }
        if (form.taskName.trim().length > TASK_NAME_MAX) {
            setError('Task name must be 50 characters or less.');
            return;
        }
        if (!form.assigneeId) {
            setError('Select an assignee.');
            return;
        }
        if (!form.completionDate) {
            setError('Due date is required.');
            return;
        }
        setSubmitting(true);
        setError('');
        try {
            const priority = form.priority;
            const payload = {
                taskType: TASK_TYPE,
                priority,
                taskName: form.taskName.trim(),
                description: form.description.trim(),
                assigneeId: form.assigneeId,
                completionDate: form.completionDate,
                attachments: [],
                ...(assigning ? { assign: true } : {}),
                ...(creatingSubtask && parentTask?.actionId ? { parentTaskKey: parentTask.actionId } : {}),
            };
            const editing = Boolean(initialTask?.actionId);
            const res = editing
                ? await axiosInstance.patch(`/Employee/task-manager/tasks/${encodeURIComponent(initialTask.actionId)}`, payload, { skipToast: true })
                : await axiosInstance.post('/Employee/task-manager/tasks', payload, { skipToast: true });
            toast({
                title: assigning ? 'Task assigned' : editing ? 'Task updated' : creatingSubtask ? 'Subtask created' : 'Task created',
                description: assigning
                    ? `${form.taskName.trim()} was assigned.`
                    : creatingSubtask
                        ? `${form.taskName.trim()} was added under this task.`
                        : `${form.taskName.trim()} is listed under ${priority} priority.`,
            });
            onCreated?.(res.data?.task || {
                actionId: initialTask?.actionId,
                taskType: TASK_TYPE,
                priority,
                taskName: form.taskName,
            });
            onClose();
        } catch (err) {
            setError(err?.response?.data?.message || 'Could not create the task.');
        } finally {
            setSubmitting(false);
        }
    };

    const modalTitle = assigning ? 'Assign Task' : creatingSubtask ? 'Create Subtask' : initialTask ? 'Edit Task' : 'Create General Task';
    const fieldClass = 'h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-500 disabled:bg-slate-50 disabled:text-slate-500';
    const mainTaskNumber = creatingSubtask ? String(parentTaskNumber || parentTask?.taskNumber || '').trim() : '';
    const subtaskNumber = creatingSubtask ? nextSubtaskNumberOf(parentTask, parentTaskNumber) : '';

    return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/45 p-4">
            <form
                onSubmit={handleSubmit}
                className="flex max-h-[92dvh] w-full max-w-[520px] flex-col overflow-hidden rounded-lg bg-white shadow-2xl"
            >
                <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
                    <h2 className="text-[16px] font-semibold text-slate-900">{modalTitle}</h2>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close"
                        className="rounded-md p-1 text-slate-400 hover:bg-slate-50 hover:text-slate-700"
                    >
                        <X size={18} />
                    </button>
                </div>

                <div className="space-y-4 overflow-y-auto px-5 py-4">
                    {creatingSubtask ? (
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <label>
                                <FieldLabel>Main Task No</FieldLabel>
                                <input value={mainTaskNumber || '—'} readOnly className={`${fieldClass} bg-slate-50`} />
                            </label>
                            <label>
                                <FieldLabel>Subtask No</FieldLabel>
                                <input value={subtaskNumber || '—'} readOnly className={`${fieldClass} bg-slate-50`} />
                            </label>
                        </div>
                    ) : null}
                    <label className="block">
                        <FieldLabel required>Task Name</FieldLabel>
                        <input
                            value={form.taskName}
                            onChange={(event) => setField('taskName', event.target.value.slice(0, TASK_NAME_MAX))}
                            placeholder="Enter task name"
                            maxLength={TASK_NAME_MAX}
                            className={fieldClass}
                        />
                    </label>

                    <div className="block">
                        <FieldLabel>Task Description</FieldLabel>
                        {initialTask ? (
                            <DescriptionField value={form.description} onChange={(next) => setField('description', next)} />
                        ) : (
                            <textarea
                                value={form.description}
                                onChange={(event) => setField('description', event.target.value)}
                                rows={3}
                                placeholder={DESCRIPTION_PLACEHOLDER}
                                className="w-full resize-none rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-500"
                            />
                        )}
                    </div>

                    <div>
                        <FieldLabel required>Assignee</FieldLabel>
                        <div className="relative" ref={pickerRef}>
                            <button
                                type="button"
                                disabled={loadingPeople || assigneeLocked}
                                onClick={() => {
                                    if (justPickedRef.current) {
                                        setPickerOpen(false);
                                        return;
                                    }
                                    setPickerOpen((open) => !open);
                                }}
                                className={`${fieldClass} text-left`}
                            >
                                <span className={selectedEmployee ? 'truncate text-slate-800' : 'truncate text-slate-400'}>
                                    {loadingPeople
                                        ? 'Loading users...'
                                        : selectedEmployee
                                          ? `${selectedEmployee.name}${selectedEmployee.employeeId ? ` (${selectedEmployee.employeeId})` : ''}`
                                          : 'Select assignee'}
                                </span>
                            </button>
                            {pickerOpen && !assigneeLocked ? (
                                <div className="absolute bottom-full z-30 mb-1 w-full overflow-hidden rounded-md border border-slate-200 bg-white shadow-lg">
                                    <div className="relative border-b border-slate-100 p-2">
                                        <Search size={14} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                                        <input
                                            autoFocus
                                            value={employeeQuery}
                                            onChange={(event) => setEmployeeQuery(event.target.value)}
                                            placeholder="Search employee"
                                            aria-label="Search employee"
                                            className="h-9 w-full rounded-md border border-slate-200 pl-8 pr-2 text-sm text-slate-800 outline-none focus:border-blue-500"
                                        />
                                    </div>
                                    <ul className="max-h-52 overflow-y-auto py-1">
                                        {visibleEmployees.length === 0 ? (
                                            <li className="px-3 py-2 text-sm text-slate-500">No employees found</li>
                                        ) : visibleEmployees.map((employee) => (
                                            <li key={employee.id}>
                                                <button
                                                    type="button"
                                                    onMouseDown={(event) => {
                                                        event.preventDefault();
                                                        selectEmployee(employee.id);
                                                    }}
                                                    onClick={() => selectEmployee(employee.id)}
                                                    className={`block w-full px-3 py-2 text-left text-sm hover:bg-slate-50 ${
                                                        employee.id === form.assigneeId ? 'bg-blue-50 font-semibold text-[#2563EB]' : 'text-slate-700'
                                                    }`}
                                                >
                                                    {employee.name}{employee.employeeId ? ` (${employee.employeeId})` : ''}
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            ) : null}
                        </div>
                        {assigneeLocked ? (
                            <p className="mt-1 text-xs text-slate-500">Only the current assignee or admin super user can change the assignee.</p>
                        ) : null}
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div>
                            <FieldLabel required>Priority</FieldLabel>
                            <div className="flex h-10 flex-wrap items-center gap-3">
                                {PRIORITIES.map((item) => (
                                    <label key={item} className="inline-flex items-center gap-1.5 text-sm text-slate-700">
                                        <input
                                            type="radio"
                                            name="task-priority"
                                            value={item}
                                            checked={form.priority === item}
                                            onChange={() => setField('priority', item)}
                                            className={PRIORITY_DOT[item]}
                                        />
                                        {item}
                                    </label>
                                ))}
                            </div>
                        </div>
                        <div ref={dueDateRef}>
                            <FieldLabel required>Due Date</FieldLabel>
                            <DatePicker
                                value={form.completionDate}
                                onChange={(next) => setField('completionDate', next)}
                                disabled={dateLocked}
                                placeholder="Pick a date"
                                className={fieldClass}
                            />
                        </div>
                    </div>

                    <p className="flex items-start gap-1.5 text-xs text-slate-500">
                        <Info size={13} className="mt-0.5 shrink-0" />
                        System and Workflow tasks are created automatically by ERP.
                    </p>

                    {error && (
                        <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>
                    )}
                </div>

                <div className="flex justify-end gap-3 px-5 py-4">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={submitting}
                        className="h-9 rounded-md border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        disabled={submitting}
                        className="h-9 rounded-md bg-[#2563EB] px-4 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                    >
                        {submitting ? (assigning ? 'Assigning...' : 'Saving...') : assigning ? 'Assign' : initialTask ? 'Save Task' : 'Create Task'}
                    </button>
                </div>
            </form>
        </div>
    );
}
