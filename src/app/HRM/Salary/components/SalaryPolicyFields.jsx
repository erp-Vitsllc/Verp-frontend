'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Minus, Paperclip, Plus, X } from 'lucide-react';
import Select from 'react-select';
import {
    currentMonthDayOptions,
    cutoffDayForCurrentMonth,
    PAYROLL_MONTH_DAYS,
} from '../utils/payrollMonthDay';
import {
    ATTENDANCE_COMPLETION_CHECKS,
    EMPTY_POLICY_ATTACHMENT,
    HR_RULE_CHECKS,
    PROCESSING_DAY_REMINDER_INDEX,
    REMINDER_FOR_WHOM_OPTIONS,
    REMINDER_LABELS,
    chainedReminderDayOptions,
    clampChainedReminderDays,
    emptyLateRule,
    emptyExtraLateRule,
    toReminderRows,
} from '../utils/salaryPolicyForm';
import { ERP_ATTACHMENT_ACCEPT, ERP_ATTACHMENT_HINT, openAttachmentInNewTab } from '@/utils/attachmentPreview';
import { validateErpUploadFile } from '@/utils/uploadFileTypes';
import axiosInstance from '@/utils/axios';

const inputClass =
    'h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15';
const compactInputClass =
    'h-9 w-[4.75rem] rounded-lg border border-gray-200 bg-white px-2 text-sm text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15';
const compactSelectClass =
    'h-9 min-w-[7.25rem] rounded-lg border border-gray-200 bg-white px-2 text-sm text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15';

const LATE_DEDUCT_OPTIONS = [
    { value: 'quarter', label: 'Quarter' },
    { value: 'half', label: 'Half' },
    { value: 'full', label: 'Full' },
];

function SectionHead({ roman, title }) {
    return (
        <div className="px-3 sm:px-4 py-2.5 bg-gray-50 border-b border-gray-200">
            <h2 className="text-xs sm:text-sm font-bold uppercase tracking-wide text-gray-800">
                {roman}. {title}
            </h2>
        </div>
    );
}

function CheckRow({ checked, label, onChange, indent, number, children }) {
    return (
        <div
            className={`flex flex-wrap items-center gap-3 py-2.5 border-b border-gray-100 last:border-b-0 hover:bg-slate-50 ${
                indent ? 'px-8 sm:px-10' : 'px-3 sm:px-4'
            }`}
        >
            {number != null ? (
                <span className="w-5 shrink-0 text-sm font-semibold text-slate-600 tabular-nums">{number}.</span>
            ) : null}
            <label className="flex min-w-0 cursor-pointer items-center gap-3">
                <input
                    type="checkbox"
                    checked={checked}
                    onChange={onChange}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span className="text-sm text-slate-700">{label}</span>
            </label>
            {children}
        </div>
    );
}

function LetterHead({ letter, title }) {
    return (
        <div className="flex items-center justify-between gap-3 px-3 sm:px-4 py-2.5 bg-[#F7F9FC] border-b border-gray-200">
            <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wide text-gray-800">
                {letter}. {title}
            </h3>
        </div>
    );
}

function FieldRow({ label, hint, children, indent }) {
    return (
        <div
            className={`flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-4 py-2.5 border-b border-gray-100 last:border-b-0 ${
                indent ? 'px-8 sm:px-10' : 'px-3 sm:px-4'
            }`}
        >
            <span className="text-sm text-slate-700 min-w-[220px]">{label}</span>
            <div className="w-full sm:max-w-[240px]">
                {children}
                {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
            </div>
        </div>
    );
}

function NumberedFieldRow({ number, label, hint, indent = true, children }) {
    return (
        <div
            className={`flex flex-col lg:flex-row lg:items-center gap-2 py-2.5 border-b border-gray-100 ${
                indent ? 'px-8 sm:px-10' : 'px-3 sm:px-4'
            }`}
        >
            <div className="flex items-center gap-3 min-w-0 lg:min-w-[260px]">
                <span className="w-5 shrink-0 text-sm font-semibold text-slate-600 tabular-nums">
                    {number != null ? `${number}.` : ''}
                </span>
                <span className="text-sm text-slate-700">{label}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                {children}
                {hint ? <span className="text-xs text-slate-500">{hint}</span> : null}
            </div>
        </div>
    );
}

function LateRuleFields({ row, onChange }) {
    return (
        <>
            <label className="flex items-center gap-1.5">
                <input
                    type="number"
                    min="0"
                    value={row.minutes}
                    onChange={(e) => onChange('minutes', e.target.value)}
                    className={compactInputClass}
                    placeholder="0"
                />
                <span className="text-xs text-slate-500">minutes above</span>
            </label>
            <label className="flex items-center gap-1.5">
                <input
                    type="number"
                    min="0"
                    value={row.events}
                    onChange={(e) => onChange('events', e.target.value)}
                    className={compactInputClass}
                    placeholder="0"
                />
                <span className="text-xs text-slate-500">event deduct</span>
            </label>
            <label className="flex items-center gap-1.5">
                <select
                    value={row.deduct}
                    onChange={(e) => onChange('deduct', e.target.value)}
                    className={compactSelectClass}
                >
                    <option value="">Deduct</option>
                    {LATE_DEDUCT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                            {opt.label}
                        </option>
                    ))}
                </select>
                <span className="text-xs text-slate-500">salary</span>
            </label>
        </>
    );
}

function LateRuleRow({
    number,
    label,
    titleEditable,
    row,
    onFieldChange,
    onTitleChange,
    showAdd,
    showRemove,
    onAdd,
    onRemove,
}) {
    return (
        <div className="flex flex-col lg:flex-row lg:items-center gap-2 py-2.5 px-8 sm:px-10 border-b border-gray-100">
            <div className="flex items-center gap-3 min-w-0 lg:min-w-[280px]">
                <span className="w-5 shrink-0 text-sm font-semibold text-slate-600 tabular-nums">{number}.</span>
                {titleEditable ? (
                    <input
                        value={row.title || ''}
                        onChange={(e) => onTitleChange(e.target.value)}
                        placeholder="Title"
                        className={inputClass}
                    />
                ) : (
                    <span className="text-sm text-slate-700 whitespace-nowrap">{label}</span>
                )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <LateRuleFields row={row} onChange={onFieldChange} />
                {showAdd ? (
                    <button
                        type="button"
                        onClick={onAdd}
                        className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-gray-200 text-teal-600 hover:bg-teal-50"
                        aria-label="Add late rule"
                    >
                        <Plus size={16} />
                    </button>
                ) : null}
                {showRemove ? (
                    <button
                        type="button"
                        onClick={onRemove}
                        className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-gray-200 text-slate-500 hover:bg-slate-50"
                        aria-label="Remove late rule"
                    >
                        <Minus size={16} />
                    </button>
                ) : null}
            </div>
        </div>
    );
}

function DaySelect({ value, days, onChange }) {
    const options = days.length ? days : ['1'];
    const selected = options.includes(String(value || '')) ? String(value) : options[options.length - 1];
    return (
        <select value={selected} onChange={(e) => onChange(e.target.value)} className={inputClass}>
            {options.map((day) => (
                <option key={day} value={day}>
                    {day}
                </option>
            ))}
        </select>
    );
}

function employeeNameOf(emp) {
    const name = `${emp?.firstName || ''} ${emp?.lastName || ''}`.trim();
    return name || String(emp?.name || '').trim() || String(emp?.employeeId || '').trim() || 'Employee';
}

function isCompanyShellName(emp) {
    const last = String(emp?.lastName || '').trim();
    if (/^\(company\)$/i.test(last)) return true;
    const full = `${emp?.firstName || ''} ${emp?.lastName || ''} ${emp?.name || ''}`.trim();
    return /\(company\)\s*$/i.test(full);
}

function employeeExclusionOption(emp) {
    const id = String(emp?.employeeId || emp?.value || '').trim();
    if (!id) return null;
    const name = employeeNameOf(emp);
    return {
        value: id,
        label: `${name} (${id}) · Active`,
        name,
    };
}

const employeeSelectStyles = {
    control: (base, state) => ({
        ...base,
        minHeight: 36,
        borderRadius: '0.5rem',
        borderColor: state.isFocused ? '#93c5fd' : '#e5e7eb',
        boxShadow: state.isFocused ? '0 0 0 2px rgba(59, 130, 246, 0.15)' : 'none',
        backgroundColor: '#fff',
        fontSize: '0.875rem',
        '&:hover': { borderColor: '#93c5fd' },
    }),
    valueContainer: (base) => ({
        ...base,
        padding: '2px 8px',
        gap: 4,
    }),
    multiValue: (base) => ({
        ...base,
        backgroundColor: '#eff6ff',
        borderRadius: 6,
    }),
    multiValueLabel: (base) => ({
        ...base,
        color: '#1e40af',
        fontSize: '0.75rem',
        fontWeight: 600,
    }),
    placeholder: (base) => ({
        ...base,
        color: '#9ca3af',
        fontSize: '0.875rem',
    }),
    menu: (base) => ({
        ...base,
        zIndex: 40,
        borderRadius: '0.5rem',
        overflow: 'hidden',
    }),
    menuPortal: (base) => ({
        ...base,
        zIndex: 9999,
    }),
    option: (base, state) => ({
        ...base,
        fontSize: '0.875rem',
        backgroundColor: state.isSelected ? '#2563eb' : state.isFocused ? '#eff6ff' : '#fff',
        color: state.isSelected ? '#fff' : '#1f2937',
    }),
    indicatorSeparator: () => ({ display: 'none' }),
};

function EmployeeExclusionSelect({ value, onChange, options, placeholder, loading }) {
    const selected = useMemo(() => {
        const wanted = new Set((Array.isArray(value) ? value : []).map((id) => String(id || '').trim()).filter(Boolean));
        const byId = new Map((options || []).map((opt) => [opt.value, opt]));
        return [...wanted].map((id) => byId.get(id) || { value: id, label: id, name: id });
    }, [options, value]);

    return (
        <Select
            isMulti
            isSearchable
            isClearable
            isLoading={loading}
            options={options}
            value={selected}
            onChange={(rows) => onChange((rows || []).map((row) => row.value).filter(Boolean))}
            placeholder={placeholder}
            styles={employeeSelectStyles}
            className="w-full"
            classNamePrefix="salary-exclusion"
            menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
            menuPosition="fixed"
            closeMenuOnSelect={false}
            noOptionsMessage={() => (loading ? 'Loading employees…' : 'No active employees')}
        />
    );
}

function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

export default function SalaryPolicyFields({
    form,
    setForm,
    showGroupLeaveCapFields = true,
    showEmployeeExclusionFields = false,
}) {
    const fileRef = useRef(null);
    const [attachError, setAttachError] = useState('');
    const [employeeOptions, setEmployeeOptions] = useState([]);
    const [employeesLoading, setEmployeesLoading] = useState(false);
    const attachment = form.attachment || EMPTY_POLICY_ATTACHMENT;
    const hasAttachment = Boolean(attachment.name || attachment.publicId || attachment.url || attachment.data);
    const cutoffDays = useMemo(() => currentMonthDayOptions(), []);
    const defaultCutoffDay = cutoffDays[cutoffDays.length - 1] || '28';

    useEffect(() => {
        const next = cutoffDayForCurrentMonth(form.salaryCutoffDate);
        if (String(form.salaryCutoffDate || '') === next) return;
        setForm((prev) =>
            String(prev.salaryCutoffDate || '') === next ? prev : { ...prev, salaryCutoffDate: next },
        );
    }, [form.salaryCutoffDate, setForm]);

    useEffect(() => {
        if (!showEmployeeExclusionFields) return undefined;
        let cancelled = false;
        async function loadActiveEmployees() {
            setEmployeesLoading(true);
            try {
                const res = await axiosInstance.get('/Employee', {
                    params: { profileStatus: 'active', limit: 1000 },
                    skipToast: true,
                });
                const rows = Array.isArray(res.data?.employees)
                    ? res.data.employees
                    : Array.isArray(res.data)
                      ? res.data
                      : [];
                if (cancelled) return;
                setEmployeeOptions(
                    rows
                        .filter((emp) => {
                            if (!emp?.employeeId || isCompanyShellName(emp)) return false;
                            return String(emp.status || '').trim().toLowerCase() !== 'left user';
                        })
                        .map(employeeExclusionOption)
                        .filter(Boolean)
                        .sort((a, b) => String(a.name || a.label).localeCompare(String(b.name || b.label))),
                );
            } catch {
                if (!cancelled) setEmployeeOptions([]);
            } finally {
                if (!cancelled) setEmployeesLoading(false);
            }
        }
        loadActiveEmployees();
        return () => {
            cancelled = true;
        };
    }, [showEmployeeExclusionFields]);

    function toggleRule(key) {
        setForm((prev) => ({
            ...prev,
            processingRules: { ...prev.processingRules, [key]: !prev.processingRules[key] },
        }));
    }

    async function handleAttachmentFile(event) {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        const check = validateErpUploadFile(file);
        if (!check.ok) {
            setAttachError(check.message);
            return;
        }
        setAttachError('');
        const data = await readFileAsDataUrl(file);
        setForm((p) => ({
            ...p,
            attachment: {
                name: file.name,
                mimeType: file.type || (check.kind === 'pdf' ? 'application/pdf' : 'image/jpeg'),
                url: '',
                publicId: '',
                data,
                remove: false,
            },
        }));
    }

    function clearAttachment() {
        setAttachError('');
        setForm((p) => ({ ...p, attachment: { ...EMPTY_POLICY_ATTACHMENT, remove: true } }));
    }

    async function previewAttachment() {
        if (attachment.data) {
            window.open(attachment.data, '_blank', 'noopener,noreferrer');
            return;
        }
        await openAttachmentInNewTab(attachment, {
            name: attachment.name || 'Salary policy attachment',
            mimeType: attachment.mimeType,
        });
    }

    return (
        <div className="space-y-4">
            <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden">
                <SectionHead roman="I" title="General Information" />
                <FieldRow label="Attendance cutoff date" hint={`1–${defaultCutoffDay} for the current month`}>
                    <DaySelect
                        value={form.salaryCutoffDate}
                        days={cutoffDays}
                        onChange={(day) => setForm((p) => ({ ...p, salaryCutoffDate: day }))}
                    />
                </FieldRow>
                {showEmployeeExclusionFields ? (
                    <>
                        <div className="flex flex-col gap-1.5 py-2.5 border-b border-gray-100 px-3 sm:px-4">
                            <span className="text-sm text-slate-700">Exclusion of attendance</span>
                            <EmployeeExclusionSelect
                                value={form.attendanceExclusionEmployeeIds}
                                onChange={(ids) =>
                                    setForm((p) => ({ ...p, attendanceExclusionEmployeeIds: ids }))
                                }
                                options={employeeOptions}
                                loading={employeesLoading}
                                placeholder="Select active employees"
                            />
                            <p className="text-xs text-slate-500">
                                Selected people get full salary. Loan, advance, fine, reward and similar items still apply.
                            </p>
                        </div>
                        <div className="flex flex-col gap-1.5 py-2.5 px-3 sm:px-4">
                            <span className="text-sm text-slate-700">Exclusion of leave</span>
                            <EmployeeExclusionSelect
                                value={form.leaveExclusionEmployeeIds}
                                onChange={(ids) =>
                                    setForm((p) => ({ ...p, leaveExclusionEmployeeIds: ids }))
                                }
                                options={employeeOptions}
                                loading={employeesLoading}
                                placeholder="Select active employees"
                            />
                            <p className="text-xs text-slate-500">
                                Leaves taken by selected people are not shown or deducted on their salary slip.
                            </p>
                        </div>
                    </>
                ) : null}
            </div>

            <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden">
                <SectionHead roman="II" title="Salary Processing Rules" />

                <LetterHead letter="A" title="Attendance completion" />
                {ATTENDANCE_COMPLETION_CHECKS.map((row, index) => (
                    <CheckRow
                        key={row.key}
                        indent
                        number={index + 1}
                        label={row.label}
                        checked={Boolean(form.processingRules[row.key])}
                        onChange={() => toggleRule(row.key)}
                    />
                ))}

                <LetterHead letter="B" title="HR Rules" />
                {HR_RULE_CHECKS.map((row, index) => {
                    const checked = Boolean(form.processingRules[row.key]);
                    return (
                        <CheckRow
                            key={row.key}
                            indent
                            number={index + 1}
                            label={row.label}
                            checked={checked}
                            onChange={() => toggleRule(row.key)}
                        >
                            {row.key === 'allowedSickLeavePerYear' ? (
                                <span className="ml-auto inline-flex items-center gap-2">
                                    <input
                                        type="number"
                                        min="0"
                                        step="1"
                                        disabled={!checked}
                                        value={form.allowedSickLeaveDaysPerYear}
                                        onChange={(e) =>
                                            setForm((p) => ({
                                                ...p,
                                                allowedSickLeaveDaysPerYear: e.target.value,
                                            }))
                                        }
                                        className={`${compactInputClass} disabled:bg-slate-50 disabled:text-slate-400`}
                                        placeholder="0"
                                    />
                                    <span className="text-xs text-slate-500">days / year</span>
                                </span>
                            ) : null}
                        </CheckRow>
                    );
                })}
                <NumberedFieldRow
                    number={9}
                    label="Processing date"
                    hint="Day of the following month salary is processed (default 1st). September salary is processed on 1 October. Reminders count days after that date."
                >
                    <select
                        value={String(form.salaryProcessingDate || '1')}
                        onChange={(e) =>
                            setForm((p) => ({ ...p, salaryProcessingDate: e.target.value || '1' }))
                        }
                        className={compactSelectClass}
                    >
                        {PAYROLL_MONTH_DAYS.map((day) => (
                            <option key={day} value={day}>
                                {day}
                            </option>
                        ))}
                    </select>
                </NumberedFieldRow>
                <NumberedFieldRow
                    number={10}
                    label="Authorized leave deduction"
                    hint="Days deducted for one authorized leave"
                >
                    <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={form.authorizedLeaveDeductionDays}
                        onChange={(e) =>
                            setForm((p) => ({
                                ...p,
                                authorizedLeaveDeductionDays: e.target.value,
                            }))
                        }
                        className={compactInputClass}
                        placeholder="0"
                    />
                    <span className="text-xs text-slate-500">day</span>
                </NumberedFieldRow>
                <NumberedFieldRow
                    number={11}
                    label="Unauth leave deduction"
                    hint="Days deducted for one unauthorized leave"
                >
                    <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={form.unauthorizedLeaveDeductionDays}
                        onChange={(e) =>
                            setForm((p) => ({
                                ...p,
                                unauthorizedLeaveDeductionDays: e.target.value,
                            }))
                        }
                        className={compactInputClass}
                        placeholder="0"
                    />
                    <span className="text-xs text-slate-500">day</span>
                </NumberedFieldRow>
                <NumberedFieldRow
                    number={12}
                    label="Missed punch"
                    hint="Full, half, or quarter day from this employee group. An event count is free; the next missed punch deducts."
                >
                    <label className="flex items-center gap-1.5">
                        <input
                            type="number"
                            min="0"
                            value={form.missedPunchRule?.events ?? ''}
                            onChange={(e) =>
                                setForm((p) => ({
                                    ...p,
                                    missedPunchRule: {
                                        ...(p.missedPunchRule || {}),
                                        events: e.target.value,
                                    },
                                }))
                            }
                            className={compactInputClass}
                            placeholder="0"
                        />
                        <span className="text-xs text-slate-500">event deduct</span>
                    </label>
                    <label className="flex items-center gap-1.5">
                        <select
                            value={form.missedPunchRule?.deduct || ''}
                            onChange={(e) =>
                                setForm((p) => ({
                                    ...p,
                                    missedPunchRule: {
                                        ...(p.missedPunchRule || {}),
                                        deduct: e.target.value,
                                    },
                                }))
                            }
                            className={compactSelectClass}
                        >
                            <option value="">Deduct</option>
                            {LATE_DEDUCT_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                </option>
                            ))}
                        </select>
                        <span className="text-xs text-slate-500">day</span>
                    </label>
                    <label className="flex items-center gap-1.5">
                        <input
                            type="number"
                            min="0"
                            step="1"
                            value={form.missedPunchRule?.maxRequests ?? ''}
                            onChange={(e) =>
                                setForm((p) => ({
                                    ...p,
                                    missedPunchRule: {
                                        ...(p.missedPunchRule || {}),
                                        maxRequests: e.target.value,
                                    },
                                }))
                            }
                            className={compactInputClass}
                            placeholder="0"
                        />
                        <span className="text-xs text-slate-500">times maximum request</span>
                    </label>
                </NumberedFieldRow>
                <LateRuleRow
                    number={13}
                    label="Late in - Late out"
                    row={form.lateInRules[0] || form.lateOutRules[0] || emptyLateRule()}
                    onFieldChange={(field, value) =>
                        setForm((p) => {
                            const next = [
                                {
                                    ...(p.lateInRules[0] || p.lateOutRules[0] || emptyLateRule()),
                                    [field]: value,
                                },
                            ];
                            return { ...p, lateInRules: next, lateOutRules: next };
                        })
                    }
                    showAdd={(form.extraLateRules || []).length === 0}
                    onAdd={() =>
                        setForm((p) => ({
                            ...p,
                            extraLateRules: [...(p.extraLateRules || []), emptyExtraLateRule()],
                        }))
                    }
                />
                <p className="px-8 sm:px-10 pb-2 -mt-1 text-xs text-slate-500">
                    Late in and late out share this monthly count from the salary policy. That many events deduct nothing. The next event deducts the selected part of one day.
                </p>
                {(form.extraLateRules || []).map((row, index) => {
                    const extras = form.extraLateRules || [];
                    const isLast = index === extras.length - 1;
                    return (
                        <LateRuleRow
                            key={`extra-late-${index}`}
                            number={14 + index}
                            titleEditable
                            row={row}
                            onTitleChange={(title) =>
                                setForm((p) => ({
                                    ...p,
                                    extraLateRules: (p.extraLateRules || []).map((item, i) =>
                                        i === index ? { ...item, title } : item,
                                    ),
                                }))
                            }
                            onFieldChange={(field, value) =>
                                setForm((p) => ({
                                    ...p,
                                    extraLateRules: (p.extraLateRules || []).map((item, i) =>
                                        i === index ? { ...item, [field]: value } : item,
                                    ),
                                }))
                            }
                            showAdd={isLast}
                            showRemove
                            onAdd={() =>
                                setForm((p) => ({
                                    ...p,
                                    extraLateRules: [...(p.extraLateRules || []), emptyExtraLateRule()],
                                }))
                            }
                            onRemove={() =>
                                setForm((p) => ({
                                    ...p,
                                    extraLateRules: (p.extraLateRules || []).filter((_, i) => i !== index),
                                }))
                            }
                        />
                    );
                })}
            </div>

            <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden">
                <SectionHead roman="III" title="Account Policy" />
                <p className="px-3 sm:px-4 pt-2.5 text-xs text-slate-500">
                    Reminder emails go out on the processing date of the next month, then days after that date.
                    September salary uses 1 October, not 1 September. Checked flowchart people get the mail at their
                    company email. Pending task user is each enrolled employee for that month who has a company email.
                </p>
                {toReminderRows(form.salaryProcessReminders).map((row, index) => {
                    const selected = Array.isArray(row.forWhom) ? row.forWhom : [];
                    const isProcessingDay = index === PROCESSING_DAY_REMINDER_INDEX;
                    const dayOptions = chainedReminderDayOptions(
                        toReminderRows(form.salaryProcessReminders),
                        index,
                    );
                    const reminderEnabled = isProcessingDay || index === 0 || dayOptions.length > 0;
                    return (
                        <div
                            key={REMINDER_LABELS[index] || `reminder-${index}`}
                            className="flex flex-col gap-2 py-2.5 border-b border-gray-100 px-3 sm:px-4"
                        >
                            <div className="flex flex-col lg:flex-row lg:items-center gap-2">
                                <div className="flex items-center gap-3 min-w-0 lg:min-w-[260px]">
                                    <span className="w-5 shrink-0 text-sm font-semibold text-slate-600 tabular-nums">
                                        {index === 0 ? '1.' : ''}
                                    </span>
                                    <span className="text-sm text-slate-700">{REMINDER_LABELS[index]}</span>
                                </div>
                                {isProcessingDay ? (
                                    <span className="h-9 inline-flex items-center text-sm text-slate-600">
                                        On processing date
                                    </span>
                                ) : (
                                    <select
                                        value={String(row.daysBefore || '')}
                                        disabled={!reminderEnabled}
                                        onChange={(e) =>
                                            setForm((p) => ({
                                                ...p,
                                                salaryProcessReminders: clampChainedReminderDays(
                                                    toReminderRows(p.salaryProcessReminders).map((item, i) =>
                                                        i === index
                                                            ? { ...item, daysBefore: e.target.value }
                                                            : item,
                                                    ),
                                                ),
                                            }))
                                        }
                                        className={`${compactSelectClass} disabled:bg-slate-50 disabled:text-slate-400`}
                                    >
                                        <option value="">
                                            {reminderEnabled
                                                ? 'Days after'
                                                : 'Select previous reminder first'}
                                        </option>
                                        {dayOptions.map((day) => (
                                            <option key={day} value={day}>
                                                {day} days
                                            </option>
                                        ))}
                                    </select>
                                )}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pl-8 lg:pl-[272px]">
                                <span className="text-xs text-slate-500 shrink-0">for whom</span>
                                {REMINDER_FOR_WHOM_OPTIONS.map((opt) => (
                                    <label
                                        key={opt.value}
                                        className={`inline-flex items-center gap-1.5 text-sm text-slate-700 ${
                                            reminderEnabled ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'
                                        }`}
                                    >
                                        <input
                                            type="checkbox"
                                            disabled={!reminderEnabled}
                                            checked={selected.includes(opt.value)}
                                            onChange={() =>
                                                setForm((p) => ({
                                                    ...p,
                                                    salaryProcessReminders: toReminderRows(
                                                        p.salaryProcessReminders,
                                                    ).map((item, i) => {
                                                        if (i !== index) return item;
                                                        const current = Array.isArray(item.forWhom)
                                                            ? item.forWhom
                                                            : [];
                                                        const next = current.includes(opt.value)
                                                            ? current.filter((value) => value !== opt.value)
                                                            : [...current, opt.value];
                                                        return { ...item, forWhom: next };
                                                    }),
                                                }))
                                            }
                                            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 disabled:opacity-50"
                                        />
                                        {opt.label}
                                    </label>
                                ))}
                            </div>
                        </div>
                    );
                })}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-2 py-2.5 border-b border-gray-100 px-3 sm:px-4">
                    <span className="w-5 shrink-0 text-sm font-semibold text-slate-600 tabular-nums">2.</span>
                    <span className="text-sm text-slate-700">Number of working days eligible for leave salary</span>
                    <input
                        type="number"
                        min="0"
                        value={form.leaveSalaryWorkingDays}
                        onChange={(e) =>
                            setForm((p) => ({
                                ...p,
                                leaveSalaryWorkingDays: e.target.value,
                            }))
                        }
                        className={compactInputClass}
                        placeholder="300"
                    />
                    <span className="text-sm text-slate-700">and entitled ticket amount</span>
                    <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={form.airTicketAmount}
                        onChange={(e) =>
                            setForm((p) => ({
                                ...p,
                                airTicketAmount: e.target.value,
                            }))
                        }
                        className={compactInputClass}
                        placeholder="1500"
                    />
                    <span className="text-xs text-slate-500">AED</span>
                </div>
                {showGroupLeaveCapFields ? (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-2 py-2.5 px-3 sm:px-4">
                    <span className="w-5 shrink-0 text-sm font-semibold text-slate-600 tabular-nums">3.</span>
                    <span className="text-sm text-slate-700">Minimum allowed leave per group</span>
                    <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        value={form.minAllowedLeavePerGroupPercent}
                        onChange={(e) =>
                            setForm((p) => ({
                                ...p,
                                minAllowedLeavePerGroupPercent: e.target.value,
                            }))
                        }
                        className={compactInputClass}
                        placeholder="0"
                    />
                    <span className="text-sm text-slate-700">%</span>
                    <span className="text-sm text-slate-700 sm:ml-2">Maximum allowed leave per group</span>
                    <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        value={form.maxAllowedLeavePerGroupPercent}
                        onChange={(e) =>
                            setForm((p) => ({
                                ...p,
                                maxAllowedLeavePerGroupPercent: e.target.value,
                            }))
                        }
                        className={compactInputClass}
                        placeholder="0"
                    />
                    <span className="text-sm text-slate-700">%</span>
                    <span className="basis-full pl-8 text-[calc(11px*var(--erp-ui))] leading-snug text-slate-500">
                        Applied per work location (Office, Site, …). Allowed people = group headcount × %.
                        Values below 1 still allow 1 person; 1.5 and 1.6 count as 1; 2 or above uses the whole number.
                    </span>
                </div>
                ) : null}
            </div>

            <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden">
                <SectionHead roman="IV" title="Attachment" />
                <div className="flex flex-col lg:flex-row lg:items-center gap-2 py-2.5 px-3 sm:px-4">
                    <div className="flex items-center gap-3 min-w-0 lg:min-w-[260px]">
                        <span className="w-5 shrink-0 text-sm font-semibold text-slate-600 tabular-nums">1.</span>
                        <span className="text-sm text-slate-700">Attachment</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <input
                            ref={fileRef}
                            type="file"
                            accept={ERP_ATTACHMENT_ACCEPT}
                            className="hidden"
                            onChange={handleAttachmentFile}
                        />
                        <button
                            type="button"
                            onClick={() => fileRef.current?.click()}
                            className="h-9 px-3 rounded-lg border border-gray-200 bg-white text-sm text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
                        >
                            <Paperclip size={14} className="text-slate-400" />
                            {hasAttachment ? 'Change file' : 'Choose file'}
                        </button>
                        {hasAttachment ? (
                            <>
                                <button
                                    type="button"
                                    onClick={previewAttachment}
                                    className="h-9 px-2.5 rounded-lg border border-gray-200 text-slate-500 hover:bg-slate-50 inline-flex items-center"
                                    aria-label="View attachment"
                                >
                                    <ExternalLink size={14} />
                                </button>
                                <button
                                    type="button"
                                    onClick={clearAttachment}
                                    className="h-9 px-2.5 rounded-lg border border-gray-200 text-slate-500 hover:bg-slate-50 inline-flex items-center"
                                    aria-label="Remove attachment"
                                >
                                    <X size={14} />
                                </button>
                                <span className="text-xs text-slate-600 truncate max-w-[16rem]">
                                    {attachment.name || 'Attached'}
                                </span>
                            </>
                        ) : (
                            <span className="text-xs text-slate-400">Optional</span>
                        )}
                    </div>
                </div>
                <p className="px-3 sm:px-4 pb-3 pl-8 sm:pl-12 text-xs text-slate-400">
                    {attachError || ERP_ATTACHMENT_HINT}
                </p>
            </div>
        </div>
    );
}
