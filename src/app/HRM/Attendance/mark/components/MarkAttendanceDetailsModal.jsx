'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Paperclip, X } from 'lucide-react';
import Select from 'react-select';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { weekForStaffType, normalizeWorkLocationKey } from '@/utils/workLocations';
import { ERP_PDF_ACCEPT, guardAttachmentFileChange, validateErpPdfFile } from '@/utils/uploadFileTypes';

const WEEKDAY_KEYS = [
    'sunday',
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
    'saturday',
];

function roundMarkHours(value) {
    const hours = Number(value);
    if (!Number.isFinite(hours) || hours < 0) return 0;
    return Math.round(hours * 1e6) / 1e6;
}

function dayHoursForMark(week, dateKey) {
    if (!week || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) return 8;
    const day = week[WEEKDAY_KEYS[new Date(`${dateKey}T12:00:00Z`).getUTCDay()]];
    if (!day || day.isOffDay) return 8;
    const hours = Number(day.workingHours);
    if (Number.isFinite(hours) && hours > 0) return Math.min(24, hours);
    const weekHours = Number(week.hoursPerDay);
    if (Number.isFinite(weekHours) && weekHours > 0) return Math.min(24, weekHours);
    return 8;
}

function hourLabel(hours) {
    const value = roundMarkHours(hours);
    const text = Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
    return `${text} hr`;
}

/** Field rules per mark type. */
export function getMarkFormConfig(markKey, { flowchartHr = false } = {}) {
    if (markKey === 'work_from_home' || markKey === 'on_office') {
        return {
            showTimes: true,
            showReason: false,
            showAttachment: false,
            timesRequired: true,
            reasonOptional: true,
            useWorkingTimeDefaults: true,
        };
    }
    if (markKey === 'late_arrived') {
        return {
            showTimes: true,
            showReason: true,
            showAttachment: false,
            timesRequired: true,
            reasonOptional: true,
            useWorkingTimeDefaults: false,
        };
    }
    if (markKey === 'sick_leave') {
        return {
            showTimes: false,
            showReason: true,
            showAttachment: true,
            attachmentRequired: !flowchartHr,
            timesRequired: false,
            reasonOptional: false,
            useWorkingTimeDefaults: false,
        };
    }
    if (
        markKey === 'compoff_leave' ||
        markKey === 'authorized_leave' ||
        markKey === 'unauthorized_leave' ||
        markKey === 'on_leave'
    ) {
        return {
            showTimes: false,
            showReason: true,
            showAttachment: true,
            attachmentRequired: false,
            timesRequired: false,
            reasonOptional: true,
            useWorkingTimeDefaults: false,
        };
    }
    return null;
}

/** Convert Flowchart HR 12h schedule fields → HTML time input `HH:mm`. */
function scheduleToHHmm(hour, minute, meridiem) {
    let h = Number.parseInt(String(hour || '9'), 10);
    if (!Number.isFinite(h) || h < 1 || h > 12) h = 9;
    const m = String(minute || '00').padStart(2, '0').slice(0, 2);
    const mer = String(meridiem || 'AM').toUpperCase() === 'PM' ? 'PM' : 'AM';
    if (mer === 'AM') {
        if (h === 12) h = 0;
    } else if (h !== 12) {
        h += 12;
    }
    return `${String(h).padStart(2, '0')}:${m}`;
}

function weekdayKeyFromDateKey(dateKey) {
    const date = String(dateKey || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    // Noon UTC keeps calendar day stable for Asia/Dubai (matches backend).
    const dayIndex = new Date(`${date}T12:00:00.000Z`).getUTCDay();
    return WEEKDAY_KEYS[dayIndex] || null;
}

async function loadDefaultPunchTimes({ dateKey, staffType }) {
    const dayKey = weekdayKeyFromDateKey(dateKey);
    if (!dayKey) return { timeIn: '', timeOut: '' };

    try {
        const res = await axiosInstance.get('/WorkingTime', { skipToast: true });
        const workingTime = res.data?.workingTime || {};
        const week = weekForStaffType(workingTime, staffType);
        if (String(week?.timingMode || '').toLowerCase() === 'flexible') {
            return { timeIn: '', timeOut: '' };
        }
        const day = week[dayKey] || {};
        return {
            timeIn: scheduleToHHmm(day.startHour, day.startMinute, day.startMeridiem),
            timeOut: scheduleToHHmm(day.endHour, day.endMinute, day.endMeridiem),
        };
    } catch {
        return {
            timeIn: scheduleToHHmm('09', '00', 'AM'),
            timeOut: scheduleToHHmm('06', '00', 'PM'),
        };
    }
}

const mapSelectStyles = {
    control: (base, state) => ({
        ...base,
        minHeight: 40,
        borderRadius: 10,
        borderColor: state.isFocused ? '#EA3D2F' : '#e5e7eb',
        boxShadow: state.isFocused ? '0 0 0 2px rgba(234, 61, 47, 0.2)' : 'none',
        '&:hover': { borderColor: '#d1d5db' },
    }),
    menu: (base) => ({ ...base, borderRadius: 10, zIndex: 10060 }),
    menuPortal: (base) => ({ ...base, zIndex: 10060 }),
    option: (base, state) => ({
        ...base,
        fontSize: 13,
        backgroundColor: state.isSelected ? '#EA3D2F' : state.isFocused ? '#fff1f0' : 'white',
        color: state.isSelected ? 'white' : '#111827',
    }),
    singleValue: (base) => ({ ...base, fontSize: 13 }),
    placeholder: (base) => ({ ...base, fontSize: 13, color: '#9ca3af' }),
};

export default function MarkAttendanceDetailsModal({
    open,
    employee,
    employeeIds = null,
    employees = [],
    markKey,
    markLabel,
    dateKey = '',
    scheduleWeek = null,
    staffType = 'office',
    holidayDates = [],
    offWeekdays = [],
    flowchartHr = false,
    onClose,
    onSave,
    onMapped,
}) {
    const config = getMarkFormConfig(markKey, { flowchartHr });
    const [timeIn, setTimeIn] = useState('');
    const [timeOut, setTimeOut] = useState('');
    const [reason, setReason] = useState('');
    const [approvalMode, setApprovalMode] = useState('authorized');
    const [approvedHours, setApprovedHours] = useState('');
    const [attachment, setAttachment] = useState(null);
    const [leaveSpan, setLeaveSpan] = useState('single');
    const [fromDate, setFromDate] = useState('');
    const [toDate, setToDate] = useState('');
    const [error, setError] = useState('');
    const [mapOpen, setMapOpen] = useState(false);
    const [mapEmployeeId, setMapEmployeeId] = useState('');
    const [mapError, setMapError] = useState('');
    const [mapNotice, setMapNotice] = useState('');
    const [mapSaving, setMapSaving] = useState(false);
    const fileRef = useRef(null);
    const { toast } = useToast();
    const bulkCount = Array.isArray(employeeIds) ? employeeIds.length : 0;
    const isBulk = bulkCount > 1;
    const resolvedStaffType = normalizeWorkLocationKey(employee?.staffType || staffType);

    useEffect(() => {
        if (!open) return;
        let cancelled = false;

        setReason('');
        setApprovalMode('authorized');
        setApprovedHours('');
        setAttachment(null);
        setLeaveSpan('single');
        setFromDate(dateKey || '');
        setToDate(dateKey || '');
        setError('');
        setMapOpen(false);
        setMapEmployeeId('');
        setMapError('');
        setMapNotice('');
        setMapSaving(false);
        if (fileRef.current) fileRef.current.value = '';

        const needsDefaults = Boolean(config?.useWorkingTimeDefaults);

        if (!needsDefaults) {
            setTimeIn('');
            setTimeOut('');
            return () => {
                cancelled = true;
            };
        }

        setTimeIn('');
        setTimeOut('');
        (async () => {
            const defaults = await loadDefaultPunchTimes({
                dateKey,
                staffType: resolvedStaffType,
            });
            if (cancelled) return;
            setTimeIn(defaults.timeIn || '');
            setTimeOut(defaults.timeOut || '');
        })();

        return () => {
            cancelled = true;
        };
    }, [
        open,
        markKey,
        employee?.id,
        bulkCount,
        dateKey,
        resolvedStaffType,
        config?.useWorkingTimeDefaults,
    ]);

    useEffect(() => {
        if (!open) return;
        const onKey = (e) => {
            if (e.key === 'Escape') onClose?.();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [open, onClose]);

    const mapOptions = useMemo(
        () =>
            (Array.isArray(employees) ? employees : [])
                .filter((row) => row?.id && String(row.id) !== String(employee?.id || ''))
                .map((row) => ({
                    value: row.id,
                    label: `${row.name || 'Employee'}${row.empNo ? ` (${row.empNo})` : ''}`,
                })),
        [employees, employee?.id],
    );
    const selectedMapOption = mapOptions.find((option) => option.value === mapEmployeeId) || null;

    const handleMap = async () => {
        if (!employee?.id || !mapEmployeeId || !dateKey) {
            setMapError('Select an employee.');
            return;
        }
        setMapSaving(true);
        setMapError('');
        try {
            const res = await axiosInstance.post(
                '/Attendance/map-punch',
                {
                    date: dateKey,
                    targetEmployeeMongoId: employee.id,
                    sourceEmployeeMongoId: mapEmployeeId,
                },
                { skipToast: true },
            );
            const pending = Array.isArray(res.data?.pending) ? res.data.pending : [];
            onMapped?.();
            toast({
                title: pending.length ? 'Sent for approval' : 'Attendance mapped',
                description:
                    res.data?.message ||
                    (pending.length
                        ? 'Sent for approval. Attendance stays unchanged until it is approved.'
                        : 'Check-in and check-out copied. Apply OT and next day present stay until overtime is added.'),
            });
            onClose?.();
        } catch (err) {
            setMapError(err?.response?.data?.message || 'Could not map this employee.');
        } finally {
            setMapSaving(false);
        }
    };

    if (!open || !config || typeof document === 'undefined') return null;

    const handleSubmit = (e) => {
        e.preventDefault();
        if (config.showTimes && config.timesRequired) {
            if (!timeIn || !timeOut) {
                setError('Please enter Time In and Time Out.');
                return;
            }
        }
        if (config.attachmentRequired && !attachment) {
            setError('An attachment is required for sick leave.');
            return;
        }
        if (markKey === 'sick_leave' && attachment) {
            const attachmentCheck = validateErpPdfFile(attachment);
            if (!attachmentCheck.ok) {
                setError(attachmentCheck.message);
                return;
            }
        }
        if (config.showReason && !config.reasonOptional && !reason.trim()) {
            setError('Reason is required.');
            return;
        }
        const dayHours = dayHoursForMark(scheduleWeek, dateKey);
        const maxHours = roundMarkHours(dayHours * 2);
        let chosenHours = dayHours;
        if (markKey === 'authorized_leave' && approvalMode === 'custom') {
            const typed = String(approvedHours ?? '').trim();
            if (typed !== '' && !/^\d+(\.\d{1,2})?$/.test(typed)) {
                setError(`Enter hours from 0 up to ${hourLabel(maxHours)}.`);
                return;
            }
            chosenHours = roundMarkHours(typed === '' ? 0 : typed);
            if (chosenHours > maxHours + 0.001) {
                setError(`Enter hours from 0 up to ${hourLabel(maxHours)}.`);
                return;
            }
        }
        onSave?.({
            markKey,
            markLabel,
            timeIn: config.showTimes ? timeIn : null,
            timeOut: config.showTimes ? timeOut : null,
            reason: config.showReason ? reason.trim() : '',
            attachmentName: attachment?.name || '',
            attachmentFile: attachment || null,
            leavePayType: '',
            ...(markKey === 'authorized_leave'
                ? {
                    hourAdjustMode: approvalMode,
                    hoursApproved: approvalMode === 'authorized' ? dayHours : chosenHours,
                    hoursTaken: dayHours,
                    hoursMax: maxHours,
                }
                : {}),
        });
    };

    const dayHours = dayHoursForMark(scheduleWeek, dateKey);
    const maxHours = roundMarkHours(dayHours * 2);
    const chosenHours = markKey === 'authorized_leave' && approvalMode === 'custom'
        ? roundMarkHours(approvedHours)
        : dayHours;
    const deductionDays = dayHours > 0 ? chosenHours / dayHours : 0;

    const subtitle = isBulk
        ? `Applying to ${bulkCount} selected employees`
        : [employee?.name, employee?.empNo].filter(Boolean).join(' · ');

    return createPortal(
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
            <button
                type="button"
                className="absolute inset-0 bg-black/40"
                aria-label="Close"
                onClick={onClose}
            />
            <div
                role="dialog"
                aria-modal="true"
                className="relative w-full max-w-md rounded-xl bg-white shadow-xl border border-gray-200"
            >
                <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-100">
                    <div className="min-w-0">
                        <h2 className="text-base font-semibold text-gray-900">{markLabel}</h2>
                        <p className="text-sm text-gray-500 mt-0.5 truncate">{subtitle}</p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100"
                        aria-label="Close"
                    >
                        <X size={16} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="px-5 py-4 space-y-4">
                    {config.showTimes ? (
                        <div className="grid grid-cols-2 gap-3">
                            <label className="block">
                                <span className="block text-xs font-semibold text-gray-600 mb-1.5">
                                    Time In
                                </span>
                                <input
                                    type="time"
                                    value={timeIn}
                                    onChange={(e) => setTimeIn(e.target.value)}
                                    className="w-full h-10 px-3 rounded-lg border border-gray-200 bg-gray-50 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#EA3D2F]/25 focus:border-[#EA3D2F]"
                                    required={config.timesRequired}
                                />
                            </label>
                            <label className="block">
                                <span className="block text-xs font-semibold text-gray-600 mb-1.5">
                                    Time Out
                                </span>
                                <input
                                    type="time"
                                    value={timeOut}
                                    onChange={(e) => setTimeOut(e.target.value)}
                                    className="w-full h-10 px-3 rounded-lg border border-gray-200 bg-gray-50 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#EA3D2F]/25 focus:border-[#EA3D2F]"
                                    required={config.timesRequired}
                                />
                            </label>
                            {config.useWorkingTimeDefaults ? (
                                <p className="col-span-2 text-[calc(11px*var(--erp-ui))] text-gray-400">
                                    Defaults from Flowchart HR Working Time (
                                    {resolvedStaffType === 'site' ? 'Site' : 'Office'}) — editable.
                                </p>
                            ) : null}
                        </div>
                    ) : null}

                    {markKey === 'sick_leave' ? (
                        <p className="text-xs text-gray-500">
                            Reason and a PDF up to 5 MB are required for this day. This goes to the primary reportee, then HR.
                        </p>
                    ) : null}

                    {markKey === 'authorized_leave' ? (
                        <div className="space-y-3">
                            <div className="rounded-lg border border-gray-100 bg-gray-50 px-3 py-2 text-sm text-gray-700">
                                <div className="flex items-center justify-between gap-3">
                                    <span className="text-xs font-semibold uppercase tracking-wide text-gray-400">Day salary hours</span>
                                    <span className="font-semibold text-gray-900">{hourLabel(dayHours)}</span>
                                </div>
                                <div className="mt-1 flex items-center justify-between gap-3">
                                    <span className="text-xs font-semibold uppercase tracking-wide text-gray-400">Unauthorized maximum</span>
                                    <span className="font-semibold text-gray-900">{hourLabel(maxHours)}</span>
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                                <button
                                    type="button"
                                    onClick={() => setApprovalMode('authorized')}
                                    className={`rounded-lg border px-3 py-2 text-sm font-semibold ${approvalMode === 'authorized' ? 'border-[#EA3D2F] bg-red-50 text-[#EA3D2F]' : 'border-gray-200 text-gray-600'}`}
                                >
                                    Authorize
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setApprovalMode('custom');
                                        setApprovedHours((current) => (String(current).trim() === '' ? String(dayHours) : current));
                                    }}
                                    className={`rounded-lg border px-3 py-2 text-sm font-semibold ${approvalMode === 'custom' ? 'border-[#EA3D2F] bg-red-50 text-[#EA3D2F]' : 'border-gray-200 text-gray-600'}`}
                                >
                                    Custom
                                </button>
                            </div>
                            {approvalMode === 'custom' ? (
                                <label className="block">
                                    <span className="block text-xs font-semibold text-gray-600 mb-1.5">
                                        Hours
                                        <span className="font-normal text-gray-400"> (0 to {hourLabel(maxHours)})</span>
                                    </span>
                                    <input
                                        type="number"
                                        inputMode="decimal"
                                        min="0"
                                        max={maxHours}
                                        step="0.01"
                                        value={approvedHours}
                                        onChange={(event) => {
                                            const next = event.target.value;
                                            if (next !== '' && !/^\d*\.?\d{0,2}$/.test(next)) return;
                                            setApprovedHours(next);
                                        }}
                                        className="w-full h-10 px-3 rounded-lg border border-gray-200 bg-gray-50 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#EA3D2F]/25 focus:border-[#EA3D2F]"
                                    />
                                </label>
                            ) : (
                                <p className="text-sm text-gray-600">
                                    Deducts one day of salary ({hourLabel(dayHours)}).
                                </p>
                            )}
                            <p className="text-sm text-gray-600">
                                {deductionDays > 0
                                    ? `Deduction amount follows the hours: ${deductionDays === 1 ? '1 day' : `${Math.round(deductionDays * 100) / 100} days`} of salary.`
                                    : 'Hours and amount are 0, so nothing is deducted. The calendar shows this day in green with the salary for the day.'}
                            </p>
                        </div>
                    ) : null}

                    {config.showReason ? (
                        <label className="block">
                            <span className="block text-xs font-semibold text-gray-600 mb-1.5">
                                Reason
                                {config.reasonOptional ? (
                                    <span className="font-normal text-gray-400"> (optional)</span>
                                ) : (
                                    <span className="text-red-500"> *</span>
                                )}
                            </span>
                            <textarea
                                value={reason}
                                onChange={(e) => setReason(e.target.value)}
                                rows={3}
                                required={config.showReason && !config.reasonOptional}
                                placeholder="Enter reason…"
                                className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#EA3D2F]/25 focus:border-[#EA3D2F] resize-y min-h-[80px]"
                            />
                        </label>
                    ) : null}

                    {config.showAttachment ? (
                        <div>
                            <span className="block text-xs font-semibold text-gray-600 mb-1.5">
                                Attachment
                                {config.attachmentRequired ? null : (
                                    <span className="font-normal text-gray-400"> (optional)</span>
                                )}
                            </span>
                            <input
                                ref={fileRef}
                                type="file"
                                accept={markKey === 'sick_leave' ? ERP_PDF_ACCEPT : undefined}
                                className="hidden"
                                onChange={(event) => {
                                    if (markKey !== 'sick_leave') {
                                        setAttachment(event.target.files?.[0] || null);
                                        return;
                                    }
                                    const result = guardAttachmentFileChange(
                                        event,
                                        (_, file) => {
                                            setAttachment(file);
                                            if (file) setError('');
                                        },
                                        { allowPdf: true, allowJpeg: false },
                                    );
                                    if (result?.blocked) {
                                        setAttachment(null);
                                        setError(result.message);
                                    }
                                }}
                            />
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => fileRef.current?.click()}
                                    className="inline-flex items-center gap-2 h-10 px-3 rounded-lg border border-gray-200 bg-gray-50 text-sm text-gray-700 hover:bg-gray-100"
                                >
                                    <Paperclip size={14} className="text-gray-500" />
                                    {attachment ? 'Change file' : 'Choose file'}
                                </button>
                                {attachment ? (
                                    <span className="text-xs text-gray-600 truncate max-w-[12rem]">
                                        {attachment.name}
                                    </span>
                                ) : (
                                    <span className="text-xs text-gray-400">
                                        {markKey === 'sick_leave' ? 'PDF only, maximum 5 MB' : 'No file selected'}
                                    </span>
                                )}
                            </div>
                        </div>
                    ) : null}

                    {error ? <p className="text-sm text-red-500">{error}</p> : null}

                    <div className="flex items-center justify-end gap-2 pt-1">
                        {markKey === 'on_office' && !isBulk ? (
                            <button
                                type="button"
                                onClick={() => {
                                    setMapError('');
                                    setMapOpen(true);
                                }}
                                className="h-9 px-4 rounded-lg border border-gray-200 text-sm font-medium text-gray-700 hover:bg-gray-50"
                            >
                                Map with other user
                            </button>
                        ) : null}
                        <button
                            type="button"
                            onClick={onClose}
                            className="h-9 px-4 rounded-lg border border-gray-200 text-sm font-medium text-gray-700 hover:bg-gray-50"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            className="h-9 px-4 rounded-lg bg-[#EA3D2F] hover:bg-[#d43528] text-white text-sm font-semibold"
                        >
                            {isBulk ? `Save for ${bulkCount}` : 'Save'}
                        </button>
                    </div>
                </form>
            </div>
            {mapOpen ? (
                <div className="fixed inset-0 z-[10050] flex items-center justify-center p-4">
                    <button
                        type="button"
                        className="absolute inset-0 bg-black/40"
                        aria-label="Close"
                        onClick={() => {
                            if (!mapSaving) setMapOpen(false);
                        }}
                    />
                    <div
                        role="dialog"
                        aria-modal="true"
                        className="relative w-full max-w-md rounded-xl bg-white shadow-xl border border-gray-200"
                    >
                        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-100">
                            <div className="min-w-0">
                                <h2 className="text-base font-semibold text-gray-900">Map with other user</h2>
                                <p className="text-sm text-gray-500 mt-0.5">
                                    Copy the selected employee’s check-in and check-out for this day onto{' '}
                                    {employee?.name || 'this employee'}. Apply OT and next day present stay until overtime is added.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => {
                                    if (!mapSaving) setMapOpen(false);
                                }}
                                className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100"
                                aria-label="Close"
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <div className="px-5 py-4 space-y-4">
                            <label className="block">
                                <span className="block text-xs font-semibold text-gray-600 mb-1.5">
                                    Employee
                                </span>
                                <Select
                                    instanceId="mark-attendance-map-employee"
                                    options={mapOptions}
                                    value={selectedMapOption}
                                    onChange={(option) => {
                                        setMapEmployeeId(option?.value || '');
                                        setMapError('');
                                    }}
                                    placeholder="Select employee"
                                    isSearchable
                                    styles={mapSelectStyles}
                                    menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                                    menuPosition="fixed"
                                />
                            </label>
                            {mapNotice ? <p className="text-sm text-amber-700">{mapNotice}</p> : null}
                            {mapError ? <p className="text-sm text-red-500">{mapError}</p> : null}
                            <div className="flex items-center justify-end gap-2">
                                <button
                                    type="button"
                                    disabled={mapSaving}
                                    onClick={() => setMapOpen(false)}
                                    className="h-9 px-4 rounded-lg border border-gray-200 text-sm font-medium text-gray-700 hover:bg-gray-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    disabled={mapSaving || !mapEmployeeId}
                                    onClick={handleMap}
                                    className="h-9 px-4 rounded-lg bg-[#EA3D2F] hover:bg-[#d43528] text-white text-sm font-semibold disabled:opacity-50"
                                >
                                    {mapSaving ? 'Mapping…' : 'Map'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            ) : null}
        </div>,
        document.body,
    );
}
