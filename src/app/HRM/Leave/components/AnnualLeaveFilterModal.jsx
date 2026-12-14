'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Select from 'react-select';
import { DatePicker } from '@/components/ui/date-picker';
import axiosInstance from '@/utils/axios';
import {
    processingStartForEmployee,
    useLeaveSalaryVisibility,
} from '../utils/leaveSalaryVisibility';
import { buildAnnualLeaveShade, buildAnnualLeaveValidationLines, describeAnnualLeaveRange } from '../utils/annualLeaveShade';
import { LeaveShadeLegend } from '../utils/LeaveShadeLegend';
import { leaveDurationLabel } from '../utils/leaveSpanDuration';

function dateKeyToLocalDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || '').trim())) return null;
    const [year, month, day] = String(value).split('-').map(Number);
    return new Date(year, month - 1, day);
}

function laterDateKey(a, b) {
    if (a && b) return a >= b ? a : b;
    return a || b || '';
}

function formatDateLabel(value) {
    const date = dateKeyToLocalDate(value);
    if (!date) return value || '';
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function mergeDisabled(parts) {
    const list = parts.filter((part) => part != null);
    if (!list.length) return undefined;
    return list.length === 1 ? list[0] : list;
}

function disabledDaysBefore(dateKey) {
    const date = dateKeyToLocalDate(dateKey);
    return date ? { before: date } : undefined;
}

function storedViewerUser() {
    if (typeof window === 'undefined') return null;
    try {
        const raw = localStorage.getItem('user') || localStorage.getItem('employeeUser');
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

function viewerIsDesignatedFlowchartHr(user, holder) {
    if (!user || !holder?.ok) return false;
    const holderId = String(holder.empObjectId || '').trim();
    const myIds = [
        user.employeeObjectId,
        user.empObjectId,
        user._id,
        user.id,
    ]
        .map((value) => String(value || '').trim())
        .filter(Boolean);
    if (holderId && myIds.includes(holderId)) return true;
    const myEid = String(user.employeeId || '').trim().toLowerCase().replace(/\s+/g, '');
    const hrEid = String(holder.employeeId || '').trim().toLowerCase().replace(/\s+/g, '');
    return Boolean(myEid && hrEid && myEid === hrEid);
}

const LEAVE_TYPE_OPTIONS = [
    { value: 'annual', label: 'Annual Leave' },
    { value: 'authorized', label: 'Authorized Leave' },
];

const LEAVE_TYPE_VALUES = new Set(LEAVE_TYPE_OPTIONS.map((opt) => opt.value));

const selectStyles = {
    control: (base, state) => ({
        ...base,
        minHeight: 40,
        borderRadius: 10,
        borderColor: state.isFocused ? '#3b82f6' : '#e5e7eb',
        backgroundColor: '#f9fafb',
        boxShadow: state.isFocused ? '0 0 0 2px rgba(59, 130, 246, 0.2)' : 'none',
        '&:hover': { borderColor: '#d1d5db' },
    }),
    valueContainer: (base) => ({ ...base, padding: '0 10px' }),
    menu: (base) => ({ ...base, borderRadius: 10, overflow: 'hidden', zIndex: 100002 }),
    menuPortal: (base) => ({ ...base, zIndex: 100002 }),
    option: (base, state) => ({
        ...base,
        fontSize: 13,
        backgroundColor: state.isSelected ? '#2563eb' : state.isFocused ? '#eff6ff' : 'white',
        color: state.isSelected ? 'white' : '#111827',
    }),
    singleValue: (base) => ({ ...base, fontSize: 13, color: '#374151' }),
    placeholder: (base) => ({ ...base, fontSize: 13, color: '#9ca3af' }),
};

export default function AnnualLeaveFilterModal({
    open,
    onClose,
    employees = [],
    initialEmployeeId = '',
    initialStartDate = '',
    initialEndDate = '',
    initialLeaveMode = 'annual',
    onApply,
    applyLabel = 'Apply',
    modalTitle = 'Apply Leave',
    submitting = false,
    salaryVisibility: salaryVisibilityProp,
    requestedLeaveLabel = '',
    requestedDateLabel = '',
    requestedOnLabel = '',
    requestReason = '',
    requestAttachmentName = '',
    showReject = false,
    onReject,
    rejectLabel = 'Reject',
    enableAnnualEligibilityGate = false,
    embedded = false,
    note = '',
    revisingApproved = false,
    serverFlowchartHr = false,
}) {
    const rootRef = useRef(null);
    const loadedSalaryVisibility = useLeaveSalaryVisibility();
    const salaryVisibility = salaryVisibilityProp?.ready ? salaryVisibilityProp : loadedSalaryVisibility;
    const [employeeId, setEmployeeId] = useState(initialEmployeeId);
    const [startDate, setStartDate] = useState(initialStartDate);
    const [endDate, setEndDate] = useState(initialEndDate);
    const [leaveMode, setLeaveMode] = useState('annual');
    const [error, setError] = useState('');
    const [mounted, setMounted] = useState(false);
    const [isDesignatedHr, setIsDesignatedHr] = useState(false);
    const [hrIdentityReady, setHrIdentityReady] = useState(false);
    const [hrOverride, setHrOverride] = useState(false);
    const [eligibility, setEligibility] = useState(null);
    const [eligibilityLoading, setEligibilityLoading] = useState(false);
    const [datesBlink, setDatesBlink] = useState(false);
    const [dateEditMode, setDateEditMode] = useState(false);
    const [rejecting, setRejecting] = useState(false);
    const [rejectReason, setRejectReason] = useState('');
    const isApplyMode = applyLabel === 'Apply' && !showReject;
    const showHrOverride = isApplyMode && isDesignatedHr;
    // Flowchart HR editing an approved leave is not blocked by the employee calendar.
    const knownFlowchartHr = Boolean(serverFlowchartHr || isDesignatedHr);
    const hrRevision = Boolean(revisingApproved && knownFlowchartHr);
    const hideEmployeeRules = Boolean(
        revisingApproved && (knownFlowchartHr || !hrIdentityReady),
    );
    const showAnnualEligibility = Boolean(
        leaveMode === 'annual' && employeeId && (enableAnnualEligibilityGate || isApplyMode),
    );
    const notEligible = Boolean(
        showAnnualEligibility && eligibility?.groupCap?.over && !hrOverride && !hideEmployeeRules,
    );
    const showNotEligibleGate = Boolean(notEligible && !dateEditMode);

    const selectedEmployee = useMemo(
        () => employees.find((emp) => String(emp._id) === String(employeeId)) || null,
        [employeeId, employees],
    );

    const processingStartDate = useMemo(
        () =>
            processingStartForEmployee(
                salaryVisibility,
                employeeId,
                selectedEmployee?.employeeId,
            ),
        [employeeId, salaryVisibility, selectedEmployee?.employeeId],
    );
    const hrCanPickEarly = Boolean((showHrOverride && hrOverride) || hrRevision);
    const shade = useMemo(() => {
        if (hideEmployeeRules || !showAnnualEligibility || !eligibility?.calendar) return null;
        return buildAnnualLeaveShade(eligibility.calendar, {
            processingStart: processingStartDate,
            allowEarly: hrCanPickEarly,
        });
    }, [eligibility, hideEmployeeRules, hrCanPickEarly, processingStartDate, showAnnualEligibility]);
    const rangeIssue =
        shade && !hrCanPickEarly
            ? describeAnnualLeaveRange({
                  calendar: eligibility?.calendar,
                  from: startDate,
                  to: endDate,
                  processingStart: processingStartDate,
              })
            : '';
    const fetchedIssue =
        !hrCanPickEarly && startDate && endDate && !rangeIssue
            ? String(eligibility?.selectionMessage || '')
            : '';
    const noOpenDays = Boolean(shade && !(eligibility?.calendar?.openSpans || []).length);
    const validationLines = showAnnualEligibility && !hideEmployeeRules
        ? buildAnnualLeaveValidationLines({
              calendar: eligibility?.calendar,
              allowance: eligibility?.allowance,
              otherLeaves: eligibility?.groupCap?.otherLeaves,
              from: startDate,
              to: endDate,
          })
        : [];
    const coworkerBlocking = Boolean(
        !hrCanPickEarly && validationLines.some((line) => line.code === 'coworker'),
    );
    const calendarBlocking = Boolean(
        isApplyMode &&
            !hrCanPickEarly &&
            ((shade && (rangeIssue || fetchedIssue || noOpenDays)) || coworkerBlocking),
    );
    const activeWindow = eligibility?.allowance?.active || null;
    const allowanceEnd = activeWindow?.endDate || '';
    const earliestStartDate = hrCanPickEarly
        ? ''
        : laterDateKey(processingStartDate, activeWindow?.startDate || '');

    const selectedLeaveTypeOption =
        LEAVE_TYPE_OPTIONS.find((opt) => opt.value === leaveMode) || LEAVE_TYPE_OPTIONS[0];

    const employeeOptions = useMemo(
        () =>
            employees.map((emp) => ({
                value: emp._id,
                label: `${emp.employeeName || 'Employee'}${emp.employeeId ? ` (${emp.employeeId})` : ''}`,
            })),
        [employees],
    );

    const selectedEmployeeOption =
        employeeOptions.find((opt) => opt.value === employeeId) || null;

    useEffect(() => {
        setMounted(true);
    }, []);

    useEffect(() => {
        if (!open) return;
        setEmployeeId(initialEmployeeId || '');
        setStartDate(initialStartDate || '');
        setEndDate(initialEndDate || '');
        setLeaveMode(LEAVE_TYPE_VALUES.has(initialLeaveMode) ? initialLeaveMode : 'annual');
        setError('');
        setHrOverride(false);
        setEligibility(null);
        setDatesBlink(false);
        setDateEditMode(false);
    }, [open, initialEmployeeId, initialStartDate, initialEndDate, initialLeaveMode]);

    useEffect(() => {
        const trackHr = open && (isApplyMode || revisingApproved);
        if (!trackHr) {
            setIsDesignatedHr(false);
            setHrIdentityReady(true);
            return undefined;
        }
        let cancelled = false;
        setHrIdentityReady(false);
        (async () => {
            try {
                const { data } = await axiosInstance.get('/Flowchart/active-holder/hr', { skipToast: true });
                if (!cancelled) setIsDesignatedHr(viewerIsDesignatedFlowchartHr(storedViewerUser(), data));
            } catch {
                if (!cancelled) setIsDesignatedHr(false);
            } finally {
                if (!cancelled) setHrIdentityReady(true);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [isApplyMode, open, revisingApproved]);

    useEffect(() => {
        if (!open || !showAnnualEligibility) {
            setEligibility(null);
            return undefined;
        }
        let cancelled = false;
        setEligibilityLoading(true);
        (async () => {
            try {
                const { data } = await axiosInstance.get(
                    `/Leave/employees/${employeeId}/annual-eligibility`,
                    {
                        skipToast: true,
                        params:
                            startDate && endDate
                                ? { from: startDate, to: endDate }
                                : {},
                    },
                );
                if (!cancelled) {
                    setEligibility({
                        lastAnnualLeaveEnd: String(data?.lastAnnualLeaveEnd || ''),
                        lastAnnualLeaveDays: Number(data?.lastAnnualLeaveDays) || 0,
                        eligibleDays: Number(data?.eligibleDays) || 0,
                        requiredDays: Number(data?.requiredDays) || 0,
                        eligibleOn: String(data?.eligibleOn || ''),
                        cycleNotEligible: false,
                        notEligible: Boolean(data?.notEligible),
                        allowanceBlocked: Boolean(data?.allowanceBlocked),
                        allowanceBlock: data?.allowanceBlock || null,
                        allowance: data?.allowance && typeof data.allowance === 'object' ? data.allowance : null,
                        groupCap: data?.groupCap && typeof data.groupCap === 'object' ? data.groupCap : null,
                        calendar: data?.calendar && typeof data.calendar === 'object' ? data.calendar : null,
                        selectionMessage: String(data?.selectionMessage || ''),
                    });
                }
            } catch {
                if (!cancelled) setEligibility(null);
            } finally {
                if (!cancelled) setEligibilityLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [employeeId, endDate, open, showAnnualEligibility, startDate]);

    useEffect(() => {
        setEligibility(null);
    }, [employeeId, leaveMode]);

    useEffect(() => {
        if (!open) return undefined;

        const handleKeyDown = (event) => {
            if (event.key === 'Escape') onClose?.();
        };

        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [open, onClose]);

    useEffect(() => {
        if (!open || !earliestStartDate || hrCanPickEarly || shade) return;
        setStartDate((current) => (current && current < earliestStartDate ? '' : current));
        setEndDate((current) => (current && current < earliestStartDate ? '' : current));
    }, [open, employeeId, hrCanPickEarly, earliestStartDate, shade]);

    useEffect(() => {
        if (!open || !isApplyMode || hrCanPickEarly || !shade?.disableDate) return;
        const blocked = (value) => {
            const date = dateKeyToLocalDate(value);
            return Boolean(date && shade.disableDate(date));
        };
        setStartDate((current) => (blocked(current) ? '' : current));
        setEndDate((current) => (blocked(current) ? '' : current));
    }, [open, isApplyMode, employeeId, hrCanPickEarly, shade]);

    const submitLeave = (sendToHr = false) => {
        if (submitting) return;
        if (!employeeId) {
            setError('Please select an employee.');
            return;
        }
        if (calendarBlocking && noOpenDays) return;
        if (!startDate || !endDate) {
            setError('Please select start and end dates.');
            return;
        }
        if (calendarBlocking) return;
        if (earliestStartDate && startDate < earliestStartDate && !hrCanPickEarly && !shade) {
            setError(
                `Start date cannot be before this employee's salary processing date (${formatDateLabel(processingStartDate)}).`,
            );
            return;
        }
        if (endDate < startDate) {
            setError('End date must be on or after start date.');
            return;
        }
        if (showAnnualEligibility && eligibility?.allowanceBlocked && !isDesignatedHr && !hideEmployeeRules) {
            setError(eligibility?.allowanceBlock?.message || 'This annual leave is outside the open 30-day period.');
            return;
        }

        if (notEligible && !sendToHr && !eligibility?.allowanceBlocked) {
            setDateEditMode(false);
            return;
        }

        setError('');
        onApply?.({
            employeeId,
            startDate,
            endDate,
            employee: selectedEmployee,
            leaveMode,
            hrOverride: Boolean((showHrOverride && hrOverride) || hrRevision),
            sendToHr: Boolean(sendToHr && notEligible),
        });
    };

    const handleSubmit = () => submitLeave(false);

    const handleChangeDate = () => {
        setDateEditMode(true);
        setDatesBlink(true);
        window.setTimeout(() => setDatesBlink(false), 2200);
    };

    const handleReject = () => {
        if (submitting) return;
        if (!rejecting) {
            setRejecting(true);
            setError('');
            return;
        }
        if (!String(rejectReason).trim()) {
            setError('Reject reason is required.');
            return;
        }
        onReject?.({
            employeeId,
            startDate,
            endDate,
            employee: selectedEmployee,
            leaveMode,
            rejectReason: String(rejectReason).trim(),
        });
    };

    if (!open || (!embedded && !mounted)) return null;

    const durationLabel = leaveDurationLabel({ startDateKey: startDate, endDateKey: endDate });

    const form = (
        <>
            <div
                ref={rootRef}
                className={
                    embedded
                        ? 'w-full'
                        : 'relative z-[101] w-full max-w-md rounded-xl border border-gray-200 bg-white p-5 shadow-2xl'
                }
                onMouseDown={(event) => event.stopPropagation()}
            >
                {embedded ? null : (
                    <h3 className="mb-4 text-center text-base font-bold text-gray-900">{modalTitle}</h3>
                )}
                {note ? (
                    <p className="mb-3 text-center text-[calc(11px*var(--erp-ui))] leading-snug text-[#6B7280]">{note}</p>
                ) : null}
                {requestedLeaveLabel ? (
                    <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-[#DDE3EA] bg-[#F8FAFC] px-3 py-2">
                        <div className="min-w-0 text-left text-xs text-[#475467]">
                            <p>
                                Requested:{' '}
                                <span className="font-semibold text-[#111827]">{requestedLeaveLabel}</span>
                            </p>
                            {requestedDateLabel ? (
                                <p className="mt-0.5 text-[calc(11px*var(--erp-ui))] text-[#667085]">{requestedDateLabel}</p>
                            ) : null}
                            {requestReason ? (
                                <p className="mt-1 text-[calc(11px*var(--erp-ui))] text-[#344054]">
                                    Reason: <span className="font-semibold">{requestReason}</span>
                                </p>
                            ) : null}
                            {requestAttachmentName ? (
                                <p className="mt-0.5 text-[calc(11px*var(--erp-ui))] text-[#344054]">
                                    Attachment: <span className="font-semibold">{requestAttachmentName}</span>
                                </p>
                            ) : null}
                        </div>
                        {requestedOnLabel ? (
                            <div className="shrink-0 border-l border-[#E5E7EB] pl-3 text-right">
                                <p className="text-[calc(10px*var(--erp-ui))] font-semibold uppercase tracking-wide text-[#667085]">
                                    Requested date
                                </p>
                                <p className="text-sm font-semibold text-[#111827]">{requestedOnLabel}</p>
                            </div>
                        ) : null}
                    </div>
                ) : null}

                <div className="space-y-3">
                    <div>
                        <label className="mb-1 block text-xs font-semibold text-gray-600">
                            Employee
                        </label>
                        <Select
                            instanceId="annual-leave-employee-select"
                            options={employeeOptions}
                            value={selectedEmployeeOption}
                            onChange={(option) => {
                                const nextId = option?.value || '';
                                const emp =
                                    employees.find((row) => String(row._id) === String(nextId)) ||
                                    null;
                                const minDate = processingStartForEmployee(
                                    salaryVisibility,
                                    nextId,
                                    emp?.employeeId,
                                );
                                setEmployeeId(nextId);
                                setDateEditMode(false);
                                setStartDate((current) =>
                                    hrOverride || !(minDate && current && current < minDate) ? current : '',
                                );
                                setEndDate((current) =>
                                    hrOverride || !(minDate && current && current < minDate) ? current : '',
                                );
                                setError('');
                            }}
                            placeholder="Select employee"
                            isClearable
                            isSearchable
                            styles={selectStyles}
                            menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                            menuPosition="fixed"
                            menuPlacement="auto"
                            noOptionsMessage={() => 'No employees found'}
                        />
                    </div>

                    <div>
                        <label className="mb-1 block text-xs font-semibold text-gray-600">
                            Leave type
                        </label>
                        <Select
                            instanceId="annual-leave-type-select"
                            options={LEAVE_TYPE_OPTIONS}
                            value={selectedLeaveTypeOption}
                            onChange={(option) => {
                                setLeaveMode(
                                    LEAVE_TYPE_VALUES.has(option?.value) ? option.value : 'annual',
                                );
                                setDateEditMode(false);
                                setError('');
                            }}
                            isSearchable={false}
                            styles={selectStyles}
                            menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                            menuPosition="fixed"
                            menuPlacement="auto"
                        />
                    </div>

                    <div
                        className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${
                            datesBlink ? 'leave-date-blink rounded-lg p-1' : ''
                        }`}
                    >
                        <div>
                            <label className="mb-1 block text-xs font-semibold text-gray-600">
                                From
                            </label>
                            <DatePicker
                                value={startDate}
                                onChange={(value) => {
                                    setStartDate(value);
                                    setError('');
                                }}
                                placeholder="Start date"
                                className="h-10 rounded-lg border-gray-200 bg-gray-50 text-sm"
                                disabled={!employeeId}
                                disabledDays={
                                    shade?.disableDate ||
                                    (hrCanPickEarly ? undefined : disabledDaysBefore(earliestStartDate))
                                }
                                modifiers={shade?.modifiers}
                                modifiersStyles={shade?.modifiersStyles}
                                calendarClassNames={shade?.calendarClassNames}
                                footer={shade ? <LeaveShadeLegend className="px-1" /> : null}
                            />
                            {employeeId && earliestStartDate && !shade ? (
                                <p className="mt-1 text-[calc(11px*var(--erp-ui))] text-slate-400">
                                    Available from {formatDateLabel(earliestStartDate)}
                                </p>
                            ) : null}
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-semibold text-gray-600">
                                To
                            </label>
                            <DatePicker
                                value={endDate}
                                onChange={(value) => {
                                    setEndDate(value);
                                    setError('');
                                }}
                                placeholder="End date"
                                className="h-10 rounded-lg border-gray-200 bg-gray-50 text-sm"
                                disabled={!employeeId}
                                disabledDays={mergeDisabled([
                                    shade?.disableDate,
                                    dateKeyToLocalDate(startDate)
                                        ? { before: dateKeyToLocalDate(startDate) }
                                        : null,
                                    !shade && !hrCanPickEarly
                                        ? disabledDaysBefore(laterDateKey(earliestStartDate, startDate))
                                        : null,
                                    !shade && !hrCanPickEarly && dateKeyToLocalDate(allowanceEnd)
                                        ? { after: dateKeyToLocalDate(allowanceEnd) }
                                        : null,
                                ])}
                                modifiers={shade?.modifiers}
                                modifiersStyles={shade?.modifiersStyles}
                                calendarClassNames={shade?.calendarClassNames}
                                footer={shade ? <LeaveShadeLegend className="px-1" /> : null}
                            />
                        </div>
                    </div>
                    {shade || durationLabel ? (
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                            {shade ? <LeaveShadeLegend /> : <span />}
                            {durationLabel ? (
                                <p className="shrink-0 text-[calc(12px*var(--erp-ui))] font-semibold text-[#111827]">
                                    Duration taken: <span className="tabular-nums">{durationLabel}</span>
                                </p>
                            ) : null}
                        </div>
                    ) : null}
                    {hrRevision ? (
                        <p className="mt-2 text-left text-[calc(11px*var(--erp-ui))] font-medium leading-snug text-[#1D4ED8]">
                            Flowchart HR can change this approved leave. Closed days and coworkers already on leave do not block it.
                        </p>
                    ) : null}
                    {validationLines.length ? (
                        <div className="mt-2 space-y-1 text-left text-[calc(11px*var(--erp-ui))] font-medium leading-snug">
                            {validationLines.map((line) => (
                                <p
                                    key={line.code}
                                    className={line.tone === 'red' ? 'text-red-600' : 'text-amber-600'}
                                >
                                    {line.text}
                                </p>
                            ))}
                        </div>
                    ) : null}
                </div>

                {showAnnualEligibility && eligibilityLoading && !eligibility ? (
                    <p className="mt-3 text-center text-[calc(11px*var(--erp-ui))] text-slate-400">
                        Checking annual leave eligibility...
                    </p>
                ) : null}

                {error ? (
                    <p className="mt-3 text-center text-xs font-medium text-red-600">{error}</p>
                ) : null}

                {showHrOverride ? (
                    <label className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-left">
                        <input
                            type="checkbox"
                            checked={hrOverride}
                            onChange={(event) => {
                                setHrOverride(event.target.checked);
                                setError('');
                            }}
                            className="mt-0.5 h-4 w-4 rounded border-amber-300 text-amber-600 focus:ring-amber-500"
                        />
                        <span>
                            <span className="block text-[calc(12px*var(--erp-ui))] font-semibold leading-snug text-amber-800">
                                HR can override the calendar and these checks. Other users cannot.
                            </span>
                        </span>
                    </label>
                ) : null}

                <div className="mt-4 flex flex-wrap gap-2">
                    <button
                        type="button"
                        onClick={() => onClose?.()}
                        disabled={submitting}
                        className="min-w-[110px] flex-1 rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                        Cancel
                    </button>
                    {showReject ? (
                        <>
                            {rejecting ? (
                                <label className="min-w-full text-xs font-semibold text-slate-500">
                                    Reject reason
                                    <textarea
                                        value={rejectReason}
                                        onChange={(event) => setRejectReason(event.target.value)}
                                        rows={3}
                                        className="mt-1 w-full rounded-lg border border-rose-200 px-3 py-2 text-sm text-slate-800"
                                    />
                                </label>
                            ) : null}
                            <button
                                type="button"
                                onClick={handleReject}
                                disabled={submitting || (rejecting && !String(rejectReason).trim())}
                                className="min-w-[110px] flex-1 rounded-lg border border-red-200 bg-white px-4 py-2.5 text-sm font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {submitting ? 'Saving...' : rejecting ? 'Confirm reject' : rejectLabel}
                            </button>
                        </>
                    ) : null}
                    {showNotEligibleGate ? (
                        <>
                            <button
                                type="button"
                                onClick={handleChangeDate}
                                disabled={submitting}
                                className="min-w-[110px] flex-1 rounded-lg border border-sky-200 bg-sky-50 px-4 py-2.5 text-sm font-semibold text-sky-800 transition-colors hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                Change date
                            </button>
                            <button
                                type="button"
                                onClick={() => submitLeave(true)}
                                disabled={
                                    submitting ||
                                    !employeeId ||
                                    eligibilityLoading ||
                                    !startDate ||
                                    !endDate ||
                                    Boolean(rangeIssue) ||
                                    noOpenDays
                                }
                                className="min-w-[110px] flex-1 rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-amber-600 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {submitting ? 'Saving...' : 'Send to HR'}
                            </button>
                        </>
                    ) : (
                        <button
                            type="button"
                            onClick={handleSubmit}
                            disabled={
                                submitting ||
                                !employeeId ||
                                (revisingApproved && !serverFlowchartHr && !hrIdentityReady) ||
                                (showAnnualEligibility && eligibilityLoading && !hrRevision) ||
                                calendarBlocking
                            }
                            className="min-w-[110px] flex-1 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            {submitting ? 'Saving...' : applyLabel}
                        </button>
                    )}
                </div>
            </div>
            <style>{`
                @keyframes leave-date-blink {
                    0%, 100% { box-shadow: 0 0 0 0 rgba(245, 158, 11, 0); background-color: transparent; }
                    50% { box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.85); background-color: #fef3c7; }
                }
                .leave-date-blink {
                    animation: leave-date-blink 0.55s ease-in-out 4;
                }
            `}</style>
        </>
    );

    if (embedded) return form;

    return createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <button
                type="button"
                aria-label="Close"
                className="absolute inset-0 bg-black/30"
                onClick={() => onClose?.()}
            />
            {form}
        </div>,
        document.body,
    );
}
