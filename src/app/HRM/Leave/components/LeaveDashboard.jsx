'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { format, parseISO } from 'date-fns';
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Pencil, Trash2, X } from 'lucide-react';
import {
    Bar,
    BarChart,
    CartesianGrid,
    Legend,
    Tooltip,
    XAxis,
    YAxis,
} from 'recharts';
import RechartsBox from '@/components/charts/RechartsBox';
import axiosInstance from '@/utils/axios';
import ErpErrorBanner from '@/components/ErpErrorBanner';
import { navigateFromList } from '@/utils/listReturnNavigation';
import { attendanceRequestMarkHref } from '@/app/HRM/Attendance/utils/markAttendanceHref';
import { notifyLeavePendingInboxChanged } from '../utils/leavePendingInboxCount';
import { leaveDurationLabel } from '../utils/leaveSpanDuration';
import {
    ALL_LEAVE_YEAR,
    filterLeaveEntriesBySalary,
    formatLeaveMonthLabel,
    isAllLeaveMonth,
    isAllLeaveYear,
    isLeaveRangeSalaryVisible,
    leaveMonthBounds,
    leaveRangeOverlapsMonth,
    processingStartForEmployee,
    useLeaveSalaryVisibility,
} from '../utils/leaveSalaryVisibility';

export const ALL_LEAVE_STATUS = 'all';

const AVAILABILITY_CARDS = [
    { key: 'sickLeave', statusKey: 'sick_leave', label: 'Sick Leave', color: '#F5C842', track: '#FFF3CC' },
    { key: 'authorizedLeave', statusKey: 'authorized_leave', label: 'Authorize Leave', color: '#16B8A5', track: '#D7FAF4' },
    { key: 'unauthorizedLeave', statusKey: 'unauthorized_leave', label: 'Unauthorized Leave', color: '#EC4899', track: '#FCE7F3' },
    { key: 'compoffLeave', statusKey: 'compoff_leave', label: 'Comp Off Leave', color: '#8B5CF6', track: '#EDE9FE' },
    { key: 'annualLeaveTaken', statusKey: 'on_leave', label: 'Annual Leave', color: '#38BDF8', track: '#E0F2FE' },
];

const GROUP_BAR_COLORS = ['#2563EB', '#14B8A6', '#8B5CF6', '#F59E0B', '#EC4899', '#0EA5E9'];

const RING_SCALE = 8;
const APPROVAL_PAGE_SIZE = 5;

const ARC_RATIO = 0.75;
const GAUGE_SIZE = 76;
const GAUGE_STROKE = 6;

function LeaveAvailabilityRing({ taken, color, track, label, selected = false, scale = RING_SCALE, onClick }) {
    const safeTaken = Math.max(0, Number(taken) || 0);
    const pct = Math.min(1, safeTaken / Math.max(scale, safeTaken, 1));
    const radius = (GAUGE_SIZE - GAUGE_STROKE) / 2;
    const center = GAUGE_SIZE / 2;
    const circumference = 2 * Math.PI * radius;
    const arcLength = circumference * ARC_RATIO;
    const gapLength = circumference - arcLength;
    const progressLength = arcLength * pct;

    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={selected}
            className={`flex min-w-0 flex-1 basis-0 flex-col rounded-xl border bg-white px-4 py-3 text-left shadow-sm transition-shadow hover:shadow-md ${
                selected ? 'border-2 shadow-md' : 'border-[#E5E7EB]'
            }`}
            style={selected ? { borderColor: color } : undefined}
        >
            <div className="mb-1 text-[calc(11px*var(--erp-ui))] font-medium text-[#9CA3AF]">Days taken</div>
            <div className="flex flex-1 items-center justify-between gap-2">
                <div className="min-w-0 text-[calc(13px*var(--erp-ui))] font-bold leading-tight text-[#111827] sm:text-[calc(14px*var(--erp-ui))]">
                    {label}
                </div>
                <div className="relative h-[76px] w-[76px] shrink-0">
                    <svg width={GAUGE_SIZE} height={GAUGE_SIZE} viewBox={`0 0 ${GAUGE_SIZE} ${GAUGE_SIZE}`}>
                        <circle
                            cx={center}
                            cy={center}
                            r={radius}
                            fill="none"
                            stroke={track}
                            strokeWidth={GAUGE_STROKE}
                            strokeLinecap="round"
                            strokeDasharray={`${arcLength} ${gapLength}`}
                            transform={`rotate(135 ${center} ${center})`}
                        />
                        <circle
                            cx={center}
                            cy={center}
                            r={radius}
                            fill="none"
                            stroke={color}
                            strokeWidth={GAUGE_STROKE}
                            strokeLinecap="round"
                            strokeDasharray={`${progressLength} ${circumference - progressLength}`}
                            transform={`rotate(135 ${center} ${center})`}
                        />
                    </svg>
                    <span className="absolute inset-0 flex items-center justify-center text-base font-bold text-[#111827]">
                        {safeTaken}
                    </span>
                </div>
            </div>
        </button>
    );
}

const EMPTY_AVAILABILITY = {
    sickLeave: 0,
    authorizedLeave: 0,
    unauthorizedLeave: 0,
    compoffLeave: 0,
    annualLeaveTaken: 0,
};

function formatLeaveDateLabel(dateKey) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) return '';
    try {
        return format(parseISO(dateKey), 'd MMMM yyyy');
    } catch {
        return dateKey;
    }
}

const APPROVAL_CATEGORY_PENDING = 'pending';
const APPROVAL_CATEGORY_APPROVED = 'approved';

function approvalStatusBadgeClass(statusKey) {
    const key = String(statusKey || '').toLowerCase();
    if (key === 'approved') return 'bg-[#DCFCE7] text-[#15803D]';
    if (key === 'rejected') return 'bg-[#FEE2E2] text-[#B91C1C]';
    return 'bg-[#FEF3C7] text-[#B45309]';
}

function rowMatchesLeaveSpan(row, span) {
    if (!row || !span) return false;
    if (String(row.employeeMongoId || '') !== String(span.employeeMongoId || '')) return false;
    const rowStart = String(row.startDateKey || '');
    const rowEnd = String(row.endDateKey || rowStart);
    const spanStart = String(span.start || span.date || '');
    const spanEnd = String(span.end || span.start || span.date || '');
    if (!rowStart || !spanStart) return false;
    if (rowEnd < spanStart || rowStart > spanEnd) return false;
    if (span.statusKey && row.requestedStatusKey && row.requestedStatusKey !== span.statusKey) {
        return false;
    }
    return true;
}

function findApprovalRowForSpan(rows, span) {
    const matches = (rows || []).filter((row) => rowMatchesLeaveSpan(row, span));
    if (!matches.length) return null;
    const exact = matches.find(
        (row) => row.startDateKey === span.start && (row.endDateKey || row.startDateKey) === (span.end || span.start),
    );
    return exact || matches[0];
}

function rowMatchesApprovalId(row, approvalId) {
    if (!approvalId || !row) return false;
    if (String(row.id) === String(approvalId)) return true;
    return Array.isArray(row.attendanceIds) && row.attendanceIds.some((id) => String(id) === String(approvalId));
}

function findApprovalRowById(rows, approvalId) {
    if (!approvalId) return null;
    return (rows || []).find((row) => rowMatchesApprovalId(row, approvalId)) || null;
}

function rowStatusKey(row) {
    const key = String(row?.statusKey || '').toLowerCase();
    if (key === 'approved' || key === 'rejected' || key === 'pending') return key;
    const label = String(row?.status || '').toLowerCase();
    if (label === 'approved') return 'approved';
    if (label === 'rejected') return 'rejected';
    return 'pending';
}

function rowCanReviseLeave(row) {
    return row?.canEdit === true || row?.canMaintain === true;
}

/** Requests the logged-in person can approve sit above ones waiting on someone else. */
function compareApprovalRows(a, b, employeeId) {
    const aDecide = a?.canDecide === true ? 0 : 1;
    const bDecide = b?.canDecide === true ? 0 : 1;
    if (aDecide !== bDecide) return aDecide - bDecide;
    if (employeeId) {
        const aSel = String(a.employeeMongoId) === String(employeeId) ? 0 : 1;
        const bSel = String(b.employeeMongoId) === String(employeeId) ? 0 : 1;
        if (aSel !== bSel) return aSel - bSel;
    }
    return String(b.startDateKey || '').localeCompare(String(a.startDateKey || ''));
}

function LeaveApprovalTable({
    rows,
    decidingId,
    isRowSelected,
    isEmployeeHighlighted,
    blinkRowId = '',
    onRowSelect,
    onRowDoubleClick,
    onDecide,
    onAccept,
    onEdit,
    onDelete,
    onReturn,
    emptyLabel,
}) {
    if (!rows.length) {
        return (
            <tr>
                <td colSpan={10} className="px-2 py-8 text-center text-[#6B7280]">
                    {emptyLabel}
                </td>
            </tr>
        );
    }

    return rows.map((row) => {
        const selected = isRowSelected(row);
        const employeeMatch = isEmployeeHighlighted(row);
        const statusKey = rowStatusKey(row);
        const canDecide = statusKey === 'pending' && row.canDecide === true;
        const canRevise = row.canEdit === true || row.canMaintain === true;
        const canDelete = row.canDelete === true && statusKey === 'approved';
        const showReturn = canRevise && statusKey === 'approved';
        const showActions = canDecide || canRevise || canDelete;
        const pendingWith = statusKey === 'pending' ? String(row.pendingWithName || '').trim() : '';
        const blinking = String(blinkRowId || '') === String(row.id);

        return (
            <tr
                key={row.id}
                data-approval-id={row.id}
                role="button"
                tabIndex={0}
                onClick={() => onRowSelect(row)}
                onDoubleClick={(event) => {
                    event.preventDefault();
                    onRowDoubleClick?.(row);
                }}
                title="Open this request in Mark Attendance"
                onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onRowSelect(row);
                    }
                }}
                className={`border-b border-[#F3F4F6] text-[#374151] cursor-pointer transition-colors hover:bg-[#F3F4F6] ${
                    blinking
                        ? 'leave-approval-row-blink'
                        : selected
                          ? 'bg-[#ECEFF3] ring-1 ring-inset ring-[#9CA3AF]'
                          : employeeMatch
                            ? 'bg-[#F9FAFB]'
                            : ''
                }`}
            >
                <td className="px-2 py-3 font-medium text-[#111827]">
                    <span className="block">{row.name}</span>
                    {row.annualLeaveNotEligible && statusKey === 'pending' ? (
                        <span className="mt-1 block text-[calc(11px*var(--erp-ui))] font-semibold text-red-600">
                            Not eligible for leave
                        </span>
                    ) : null}
                </td>
                <td className="px-2 py-3">{row.leaveType}</td>
                <td className="px-2 py-3 whitespace-nowrap">{row.requestedDate || '—'}</td>
                <td className="px-2 py-3">{row.startDate}</td>
                <td className="px-2 py-3">{row.endDate}</td>
                <td className="px-2 py-3 whitespace-nowrap font-medium text-[#111827]">
                    {leaveDurationLabel(row) || '—'}
                </td>
                <td className="px-2 py-3 max-w-[180px]">
                    <span className="block truncate" title={row.reason || ''}>
                        {row.reason || '—'}
                    </span>
                </td>
                <td className="px-2 py-3 max-w-[160px]">
                    <span className="block truncate" title={row.attachmentName || ''}>
                        {row.attachmentName || '—'}
                    </span>
                </td>
                <td className="px-2 py-3">
                    <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${approvalStatusBadgeClass(statusKey)}`}
                    >
                        {row.status || 'Pending'}
                    </span>
                    {pendingWith ? (
                        <span className="mt-1 block text-[calc(11px*var(--erp-ui))] font-medium text-[#6B7280]">
                            Pending with {pendingWith}
                        </span>
                    ) : null}
                </td>
                <td className="px-2 py-3">
                    {showActions ? (
                        <div className="flex items-center justify-center gap-2">
                            {canDecide ? (
                                <>
                                    <button
                                        type="button"
                                        disabled={decidingId === row.id}
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            if (onAccept) onAccept(row);
                                            else onDecide(row, 'approved');
                                        }}
                                        onDoubleClick={(event) => event.stopPropagation()}
                                        className="flex h-7 w-7 items-center justify-center rounded-md bg-[#22C55E] text-white disabled:opacity-50"
                                        aria-label="Accept"
                                    >
                                        <Check size={14} />
                                    </button>
                                    <button
                                        type="button"
                                        disabled={decidingId === row.id}
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            const reason = window.prompt('Reject reason');
                                            if (!String(reason || '').trim()) return;
                                            onDecide(row, 'rejected', { rejectReason: String(reason).trim() });
                                        }}
                                        onDoubleClick={(event) => event.stopPropagation()}
                                        className="flex h-7 w-7 items-center justify-center rounded-md bg-[#EF4444] text-white disabled:opacity-50"
                                        aria-label="Reject"
                                    >
                                        <X size={14} />
                                    </button>
                                </>
                            ) : null}
                            {canRevise ? (
                                <button
                                    type="button"
                                    disabled={decidingId === row.id}
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        onEdit?.(row);
                                    }}
                                    onDoubleClick={(event) => event.stopPropagation()}
                                    className="flex h-7 w-7 items-center justify-center rounded-md border border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB] disabled:opacity-50"
                                    aria-label="Edit leave"
                                    title="Edit leave"
                                >
                                    <Pencil size={13} />
                                </button>
                            ) : null}
                            {canDelete ? (
                                <button
                                    type="button"
                                    disabled={decidingId === row.id}
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        onDelete?.(row);
                                    }}
                                    onDoubleClick={(event) => event.stopPropagation()}
                                    className="flex h-7 w-7 items-center justify-center rounded-md border border-[#FECACA] bg-white text-[#EF4444] hover:bg-[#FEF2F2] disabled:opacity-50"
                                    aria-label="Remove leave"
                                    title="Remove leave from this day"
                                >
                                    <Trash2 size={13} />
                                </button>
                            ) : null}
                            {showReturn ? (
                                <button
                                    type="button"
                                    disabled={decidingId === row.id}
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        onReturn?.(row);
                                    }}
                                    onDoubleClick={(event) => event.stopPropagation()}
                                    className="h-7 whitespace-nowrap rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2 text-[calc(11px*var(--erp-ui))] font-semibold text-[#1D4ED8] hover:bg-[#DBEAFE] disabled:opacity-50"
                                    title="Put this leave back as a request"
                                >
                                    Return to request
                                </button>
                            ) : null}
                        </div>
                    ) : (
                        <div className="text-center text-[calc(11px*var(--erp-ui))] font-semibold text-[#6B7280]">
                            {pendingWith ? `Pending with ${pendingWith}` : '—'}
                        </div>
                    )}
                </td>
            </tr>
        );
    });
}

function ApprovalCategoryFilters({ value, pendingCount, approvedCount, onChange }) {
    const tabs = [
        { key: APPROVAL_CATEGORY_PENDING, label: 'Pending', count: pendingCount },
        { key: APPROVAL_CATEGORY_APPROVED, label: 'Approved', count: approvedCount },
    ];

    return (
        <div className="inline-flex rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-0.5">
            {tabs.map((tab) => {
                const active = value === tab.key;
                return (
                    <button
                        key={tab.key}
                        type="button"
                        onClick={() => onChange?.(tab.key)}
                        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                            active
                                ? 'bg-white text-[#111827] shadow-sm'
                                : 'text-[#6B7280] hover:text-[#111827]'
                        }`}
                    >
                        {tab.label}
                        <span className={`tabular-nums ${active ? 'text-[#2563EB]' : 'text-[#9CA3AF]'}`}>
                            {tab.count}
                        </span>
                    </button>
                );
            })}
        </div>
    );
}

function buildAvailability(selectedEmployee) {
    return {
        sickLeave: Number(selectedEmployee?.sickLeave) || 0,
        authorizedLeave: Number(selectedEmployee?.authorizedLeave) || 0,
        unauthorizedLeave: Number(selectedEmployee?.unauthorizedLeave) || 0,
        compoffLeave: Number(selectedEmployee?.compoffLeave) || 0,
        annualLeaveTaken: Number(selectedEmployee?.annualLeaveTaken) || 0,
    };
}

function dubaiYesterdayKey() {
    const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dubai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());
    const [year, month, day] = today.split('-').map(Number);
    const previous = new Date(Date.UTC(year, month - 1, day - 1));
    const pad = (value) => String(value).padStart(2, '0');
    return `${previous.getUTCFullYear()}-${pad(previous.getUTCMonth() + 1)}-${pad(previous.getUTCDate())}`;
}

function countAvailabilityFromEntries(entries, employeeMongoId) {
    const counts = { ...EMPTY_AVAILABILITY };
    for (const entry of entries || []) {
        if (String(entry.employeeMongoId || '') !== String(employeeMongoId)) continue;
        const part = String(entry.leaveRequestDayPart || '');
        const weight = part === 'half' ? 0.5 : part === 'quarter' ? 0.25 : 1;
        switch (String(entry.statusKey || '')) {
            case 'sick_leave':
                counts.sickLeave += weight;
                break;
            case 'authorized_leave':
                counts.authorizedLeave += weight;
                break;
            case 'unauthorized_leave':
                counts.unauthorizedLeave += weight;
                break;
            case 'compoff_leave':
                counts.compoffLeave += weight;
                break;
            case 'on_leave':
                if (String(entry.date || '') <= dubaiYesterdayKey()) counts.annualLeaveTaken += weight;
                break;
            default:
                break;
        }
    }
    return counts;
}

export default function LeaveDashboard({
    employees = [],
    employeeId = '',
    employeeName = '',
    selectedFrom = '',
    selectedTo = '',
    selectedApprovalId = '',
    sourceEmployeeId = '',
    sourceEmployeeName = '',
    sourceFrom = '',
    sourceTo = '',
    year,
    month = 'all',
    yearMin,
    yearMax,
    onYearChange,
    groupKey = '',
    groupEmployeeIds = null,
    statusFilter = ALL_LEAVE_STATUS,
    onStatusFilterChange,
    onApplyLeave,
    onLeaveInformation,
    refreshKey = 0,
    onDataChanged,
    onApprovalRowSelect,
    onAcceptRequest,
    onEditRequest,
    onSelectRequest,
    approvalPanel = null,
    fillViewport = false,
    calendarLeaveFocus = null,
}) {
    const router = useRouter();
    const selectedEmployee = useMemo(
        () => employees.find((emp) => String(emp._id) === String(employeeId)) || null,
        [employeeId, employees],
    );

    const salaryVisibility = useLeaveSalaryVisibility();
    const isAllYear = isAllLeaveYear(year);
    const isAllMonth = isAllLeaveMonth(month);
    const monthBounds = isAllMonth ? null : leaveMonthBounds(month);
    const monthLabel = monthBounds ? formatLeaveMonthLabel(month) : '';
    const currentYear = new Date().getFullYear();
    const selectedYear = isAllYear
        ? currentYear
        : Number.isInteger(Number(year))
          ? Number(year)
          : currentYear;
    const trackMinYear = Number.isInteger(Number(yearMin)) ? Number(yearMin) : selectedYear;
    const trackMaxYear = Number.isInteger(Number(yearMax)) ? Number(yearMax) : currentYear;
    const yearLabel = monthLabel || (isAllYear ? 'ALL' : String(selectedYear));

    const displayEmployeeName =
        employeeName || selectedEmployee?.employeeName || '';
    const sourceDisplayName = sourceEmployeeName || '';

    const selectedFromLabel = formatLeaveDateLabel(selectedFrom);
    const selectedToLabel = formatLeaveDateLabel(selectedTo);
    const sourceFromLabel = formatLeaveDateLabel(sourceFrom);
    const sourceToLabel = formatLeaveDateLabel(sourceTo);
    const canReturnToSource =
        Boolean(sourceEmployeeId && sourceDisplayName) &&
        (
            String(sourceEmployeeId) !== String(employeeId) ||
            String(sourceFrom || '') !== String(selectedFrom || '') ||
            String(sourceTo || '') !== String(selectedTo || '')
        );

    const availabilityRange = useMemo(() => {
        if (monthBounds) return monthBounds;
        if (isAllYear) {
            const empStart = processingStartForEmployee(
                salaryVisibility,
                employeeId,
                selectedEmployee?.employeeId,
            );
            const from =
                empStart ||
                salaryVisibility.earliestProcessingStartDate ||
                `${currentYear}-01-01`;
            return { from, to: `${currentYear}-12-31` };
        }
        return {
            from: `${selectedYear}-01-01`,
            to: `${selectedYear}-12-31`,
        };
    }, [
        currentYear,
        employeeId,
        isAllYear,
        month,
        salaryVisibility,
        selectedEmployee?.employeeId,
        selectedYear,
    ]);

    const [availability, setAvailability] = useState(EMPTY_AVAILABILITY);
    const [availabilityLoading, setAvailabilityLoading] = useState(false);

    const scopedEmployees = useMemo(() => {
        if (!groupEmployeeIds) return employees;
        return employees.filter((emp) => groupEmployeeIds.has(String(emp._id)));
    }, [employees, groupEmployeeIds]);

    const teamAvailability = useMemo(() => {
        const counts = { ...EMPTY_AVAILABILITY };
        for (const emp of scopedEmployees) {
            counts.sickLeave += Number(emp.sickLeave) || 0;
            counts.authorizedLeave += Number(emp.authorizedLeave) || 0;
            counts.unauthorizedLeave += Number(emp.unauthorizedLeave) || 0;
            counts.compoffLeave += Number(emp.compoffLeave) || 0;
            counts.annualLeaveTaken += Number(emp.annualLeaveTaken) || 0;
        }
        return counts;
    }, [scopedEmployees]);

    const displayAvailability = employeeId
        ? availabilityLoading
            ? buildAvailability(selectedEmployee)
            : availability
        : teamAvailability;

    const ringScale = Math.max(
        RING_SCALE,
        displayAvailability.sickLeave,
        displayAvailability.authorizedLeave,
        displayAvailability.unauthorizedLeave,
        displayAvailability.compoffLeave,
        displayAvailability.annualLeaveTaken,
        1,
    );

    const fetchAvailability = useCallback(async () => {
        if (!employeeId) {
            setAvailability(EMPTY_AVAILABILITY);
            setAvailabilityLoading(false);
            return;
        }

        setAvailabilityLoading(true);
        try {
            const response = await axiosInstance.get('/Leave/calendar', {
                params: {
                    from: availabilityRange.from,
                    to: availabilityRange.to,
                    leaveType: 'all',
                    employeeId,
                },
                skipToast: true,
            });
            const entries = filterLeaveEntriesBySalary(
                Array.isArray(response.data?.entries) ? response.data.entries : [],
                salaryVisibility,
            );
            setAvailability(countAvailabilityFromEntries(entries, employeeId));
        } catch {
            setAvailability(EMPTY_AVAILABILITY);
        } finally {
            setAvailabilityLoading(false);
        }
    }, [availabilityRange.from, availabilityRange.to, employeeId, salaryVisibility]);

    useEffect(() => {
        fetchAvailability();
    }, [fetchAvailability, refreshKey]);

    const [pendingItems, setPendingItems] = useState([]);
    const [pendingLoading, setPendingLoading] = useState(true);
    const [pendingError, setPendingError] = useState('');
    const [decidingId, setDecidingId] = useState('');
    const [approvalCategory, setApprovalCategory] = useState(APPROVAL_CATEGORY_PENDING);
    const [approvalPage, setApprovalPage] = useState(0);
    const [blinkRowId, setBlinkRowId] = useState('');

    const [trackYear, setTrackYear] = useState(isAllYear ? ALL_LEAVE_YEAR : selectedYear);
    const [trackBucket, setTrackBucket] = useState('week');
    const [rightFocus, setRightFocus] = useState('track');
    const [focusedRow, setFocusedRow] = useState(null);
    const [trackDetail, setTrackDetail] = useState(null);
    const [trackMonths, setTrackMonths] = useState([]);
    const [trackRangeLabel, setTrackRangeLabel] = useState('');
    const [trackLoading, setTrackLoading] = useState(true);
    const [trackError, setTrackError] = useState('');

    const fetchPendingRequests = useCallback(async () => {
        setPendingLoading(true);
        setPendingError('');
        try {
            const requestYear = monthBounds
                ? Number(String(month).slice(0, 4))
                : isAllYear
                  ? ALL_LEAVE_YEAR
                  : selectedYear;
            const response = await axiosInstance.get('/Leave/pending-requests', {
                params: { year: requestYear },
                skipToast: true,
            });
            setPendingItems(Array.isArray(response.data?.items) ? response.data.items : []);
            notifyLeavePendingInboxChanged();
        } catch (err) {
            setPendingItems([]);
            setPendingError(err?.response?.data?.message || err.message || 'Failed to load leave requests.');
        } finally {
            setPendingLoading(false);
        }
    }, [isAllYear, month, selectedYear]);

    const fetchTeamTrack = useCallback(async (yearArg) => {
        const yearParam = isAllLeaveYear(yearArg) ? ALL_LEAVE_YEAR : yearArg;
        setTrackLoading(true);
        setTrackError('');
        try {
            const response = await axiosInstance.get('/Leave/team-track', {
                params: {
                    year: yearParam,
                    leaveType: statusFilter && statusFilter !== ALL_LEAVE_STATUS ? statusFilter : 'all',
                    bucket: trackBucket,
                    month: !isAllMonth ? month : '',
                    group: groupKey && groupKey !== 'all' ? groupKey : '',
                    employeeId: employeeId || '',
                },
                skipToast: true,
            });
            const responseYear = response.data?.year;
            setTrackYear(isAllLeaveYear(responseYear) ? ALL_LEAVE_YEAR : Number(responseYear) || yearArg);
            setTrackMonths(Array.isArray(response.data?.months) ? response.data.months : []);
            setTrackRangeLabel(String(response.data?.rangeLabel || ''));
        } catch (err) {
            setTrackMonths([]);
            setTrackRangeLabel('');
            setTrackError(err?.response?.data?.message || err.message || 'Failed to load team leave track.');
        } finally {
            setTrackLoading(false);
        }
    }, [employeeId, groupKey, isAllMonth, month, statusFilter, trackBucket]);

    useEffect(() => {
        fetchPendingRequests();
    }, [fetchPendingRequests, refreshKey]);

    useEffect(() => {
        const trackYearArg = monthBounds
            ? Number(String(month).slice(0, 4))
            : isAllYear
              ? ALL_LEAVE_YEAR
              : selectedYear;
        fetchTeamTrack(trackYearArg);
    }, [fetchTeamTrack, isAllYear, month, refreshKey, selectedYear]);

    useEffect(() => {
        setTrackYear(isAllYear ? ALL_LEAVE_YEAR : selectedYear);
    }, [isAllYear, selectedYear]);

    const openRequestPanel = useCallback(
        (row, mode) => {
            if (!row?.id) return;
            if (onSelectRequest) {
                onSelectRequest(row, mode);
                return;
            }
            if (mode === 'edit') onEditRequest?.(row);
            else onAcceptRequest?.(row);
        },
        [onAcceptRequest, onEditRequest, onSelectRequest],
    );

    const handleAccept = useCallback(
        (row) => {
            setFocusedRow(row);
            setRightFocus('approve');
            openRequestPanel(row, 'approve');
        },
        [openRequestPanel],
    );

    const handleEdit = useCallback(
        (row) => {
            setFocusedRow(row);
            setRightFocus('approve');
            openRequestPanel(row, 'edit');
        },
        [openRequestPanel],
    );

    const handleDelete = useCallback(
        async (row) => {
            if (!row?.id || decidingId) return;
            const leaveLabel = row.leaveType || 'leave';
            const when = row.startDate && row.endDate && row.startDate !== row.endDate
                ? `${row.startDate} to ${row.endDate}`
                : row.startDate || 'this day';
            const confirmed = window.confirm(
                `Remove ${row.name || 'this employee'}'s ${leaveLabel} (${when})? It will be cleared from attendance for those days.`,
            );
            if (!confirmed) return;
            setDecidingId(row.id);
            try {
                await axiosInstance.post(
                    '/Leave/pending-requests/remove',
                    { attendanceId: row.id },
                    { skipToast: true },
                );
                await fetchPendingRequests();
                await fetchTeamTrack(trackYear);
                notifyLeavePendingInboxChanged();
                onDataChanged?.();
            } catch (err) {
                setPendingError(err?.response?.data?.message || err.message || 'Failed to remove leave request.');
            } finally {
                setDecidingId('');
            }
        },
        [decidingId, fetchPendingRequests, fetchTeamTrack, onDataChanged, trackYear],
    );

    const handleReturn = useCallback(
        async (row) => {
            if (!row?.id || decidingId) return;
            const leaveLabel = row.leaveType || 'leave';
            const when = row.startDate && row.endDate && row.startDate !== row.endDate
                ? `${row.startDate} to ${row.endDate}`
                : row.startDate || 'this day';
            const confirmed = window.confirm(
                `Return ${row.name || 'this employee'}'s ${leaveLabel} (${when}) to a request? Attendance for those days goes back and the existing task opens again. No email is sent.`,
            );
            if (!confirmed) return;
            setDecidingId(row.id);
            try {
                await axiosInstance.post(
                    '/Leave/pending-requests/return',
                    { attendanceId: row.id },
                    { skipToast: true },
                );
                setApprovalCategory(APPROVAL_CATEGORY_PENDING);
                setBlinkRowId(row.id);
                window.setTimeout(() => setBlinkRowId(''), 1800);
                await fetchPendingRequests();
                await fetchTeamTrack(trackYear);
                notifyLeavePendingInboxChanged();
                onDataChanged?.();
            } catch (err) {
                setPendingError(err?.response?.data?.message || err.message || 'Failed to return this leave to a request.');
            } finally {
                setDecidingId('');
            }
        },
        [decidingId, fetchPendingRequests, fetchTeamTrack, onDataChanged, trackYear],
    );

    const handleDecide = useCallback(
        async (row, decision, edits) => {
            if (!row?.id || decidingId) return;
            if (decision === 'rejected' && !String(edits?.rejectReason || '').trim()) return;
            setDecidingId(row.id);
            try {
                if (row.changeRequestId) {
                    await axiosInstance.post(
                        '/Attendance/change-request/decide',
                        {
                            id: row.changeRequestId,
                            decision,
                            approvedStatusKey: row.requestedStatusKey || '',
                            ...(decision === 'rejected' ? { rejectReason: edits.rejectReason } : {}),
                        },
                        { skipToast: true },
                    );
                } else {
                await axiosInstance.post(
                    '/Leave/pending-requests/decide',
                    {
                        attendanceId: row.id,
                        decision,
                        approvedStatusKey: row.requestedStatusKey || '',
                        ...(decision === 'rejected' ? { rejectReason: edits.rejectReason } : {}),
                    },
                    { skipToast: true },
                );
                }
                await fetchPendingRequests();
                await fetchTeamTrack(trackYear);
                notifyLeavePendingInboxChanged();
                onDataChanged?.();
            } catch (err) {
                setPendingError(err?.response?.data?.message || err.message || 'Failed to update leave request.');
            } finally {
                setDecidingId('');
            }
        },
        [decidingId, fetchPendingRequests, fetchTeamTrack, onDataChanged, trackYear],
    );

    const yearPendingItems = useMemo(
        () =>
            pendingItems.filter((row) => {
                if (
                    monthBounds &&
                    !leaveRangeOverlapsMonth(row.startDateKey, row.endDateKey, month)
                ) {
                    return false;
                }
                if (!monthBounds && !isAllYear && !String(row.startDateKey || '').startsWith(`${selectedYear}-`)) {
                    return false;
                }
                if (groupEmployeeIds && !groupEmployeeIds.has(String(row.employeeMongoId || ''))) {
                    return false;
                }
                return isLeaveRangeSalaryVisible(row, salaryVisibility);
            }),
        [groupEmployeeIds, isAllYear, month, pendingItems, salaryVisibility, selectedYear],
    );

    const pendingCount = useMemo(
        () => yearPendingItems.filter((row) => rowStatusKey(row) === APPROVAL_CATEGORY_PENDING).length,
        [yearPendingItems],
    );
    const approvedCount = useMemo(
        () => yearPendingItems.filter((row) => rowStatusKey(row) === APPROVAL_CATEGORY_APPROVED).length,
        [yearPendingItems],
    );

    const sortedPendingItems = useMemo(() => {
        const list = [...yearPendingItems];
        list.sort((a, b) => {
            const aPend = rowStatusKey(a) === 'pending' ? 0 : 1;
            const bPend = rowStatusKey(b) === 'pending' ? 0 : 1;
            if (aPend !== bPend) return aPend - bPend;
            return compareApprovalRows(a, b, employeeId);
        });
        return list;
    }, [employeeId, yearPendingItems]);

    const categoryApprovalItems = useMemo(() => {
        const list = yearPendingItems.filter((row) => rowStatusKey(row) === approvalCategory);
        list.sort((a, b) => compareApprovalRows(a, b, employeeId));
        return list;
    }, [approvalCategory, employeeId, yearPendingItems]);

    const approvalPageCount = Math.max(1, Math.ceil(categoryApprovalItems.length / APPROVAL_PAGE_SIZE));
    const approvalSafePage = Math.min(approvalPage, Math.max(0, approvalPageCount - 1));
    const approvalPageRows = categoryApprovalItems.slice(
        approvalSafePage * APPROVAL_PAGE_SIZE,
        approvalSafePage * APPROVAL_PAGE_SIZE + APPROVAL_PAGE_SIZE,
    );

    const periodLabel = monthLabel || (isAllYear ? '' : String(selectedYear));
    const approvalEmptyLabel =
        approvalCategory === APPROVAL_CATEGORY_PENDING
            ? `No pending leave requests${periodLabel ? ` for ${periodLabel}` : ''}.`
            : `No approved leave requests${periodLabel ? ` for ${periodLabel}` : ''}.`;

    const isRowSelected = useCallback(
        (row) => {
            if (selectedApprovalId && rowMatchesApprovalId(row, selectedApprovalId)) return true;
            if (!employeeId || String(row.employeeMongoId) !== String(employeeId)) return false;
            if (selectedFrom && selectedTo) {
                return row.startDateKey === selectedFrom && row.endDateKey === selectedTo;
            }
            return false;
        },
        [employeeId, selectedApprovalId, selectedFrom, selectedTo],
    );

    const isEmployeeHighlighted = useCallback(
        (row) => Boolean(employeeId && String(row.employeeMongoId) === String(employeeId)),
        [employeeId],
    );

    const approvalRowsRef = useRef([]);
    approvalRowsRef.current = (() => {
        const pool = [];
        const seen = new Set();
        for (const row of [...sortedPendingItems, ...pendingItems]) {
            if (!row?.id || seen.has(row.id)) continue;
            seen.add(row.id);
            pool.push(row);
        }
        return pool;
    })();

    const approvalRowClickTimerRef = useRef(null);
    const openedPanelForIdRef = useRef('');

    const openRequestInMarkAttendance = useCallback(
        (row) => {
            const fromRow = String(row?.employeeMongoId || '').trim();
            const code = String(row?.employeeId || '').trim();
            const listed = employees.find(
                (emp) =>
                    (fromRow && String(emp._id) === fromRow) ||
                    (code && String(emp.employeeId || '').trim() === code),
            );
            const mongoId = fromRow || String(listed?._id || '').trim();
            const dateKey = String(row?.startDateKey || '').trim();
            if (!mongoId || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;
            const staffType = String(listed?.staffType || row?.staffType || '').trim();
            const changeId = String(row?.changeRequestId || '').trim();
            navigateFromList(router, attendanceRequestMarkHref({
                date: dateKey,
                staffType,
                employeeId: mongoId,
                attendanceId: changeId || row?.attendanceIds?.[0] || row?.id,
                kind: changeId ? 'attendance_change' : 'leave',
            }));
        },
        [employees, router],
    );

    const handleRowSelect = useCallback(
        (row) => {
            if (approvalRowClickTimerRef.current) {
                window.clearTimeout(approvalRowClickTimerRef.current);
            }
            approvalRowClickTimerRef.current = window.setTimeout(() => {
                approvalRowClickTimerRef.current = null;
                openRequestInMarkAttendance(row);
            }, 250);
        },
        [openRequestInMarkAttendance],
    );

    const handleRowDoubleClick = useCallback(
        (row) => {
            if (approvalRowClickTimerRef.current) {
                window.clearTimeout(approvalRowClickTimerRef.current);
                approvalRowClickTimerRef.current = null;
            }
            openRequestInMarkAttendance(row);
        },
        [openRequestInMarkAttendance],
    );

    useEffect(
        () => () => {
            if (approvalRowClickTimerRef.current) {
                window.clearTimeout(approvalRowClickTimerRef.current);
            }
        },
        [],
    );

    useEffect(() => {
        if (!calendarLeaveFocus?.nonce || calendarLeaveFocus.isDraft) return undefined;

        const row = findApprovalRowForSpan(approvalRowsRef.current, calendarLeaveFocus);
        if (!row) return undefined;

        const nextCategory = rowStatusKey(row);
        if (nextCategory === APPROVAL_CATEGORY_PENDING || nextCategory === APPROVAL_CATEGORY_APPROVED) {
            setApprovalCategory(nextCategory);
        }
        setBlinkRowId(row.id);
        const pending = rowStatusKey(row) === 'pending';
        const mode = pending ? 'approve' : rowCanReviseLeave(row) ? 'edit' : '';
        setFocusedRow(row);
        setRightFocus('approve');
        if (onSelectRequest && mode) onSelectRequest(row, mode);
        else onApprovalRowSelect?.(row);

        const timer = window.setTimeout(() => setBlinkRowId(''), 1800);
        return () => window.clearTimeout(timer);
    }, [calendarLeaveFocus, onApprovalRowSelect, onSelectRequest]);

    useEffect(() => {
        if (!selectedApprovalId) {
            openedPanelForIdRef.current = '';
            return undefined;
        }
        const row = findApprovalRowById(approvalRowsRef.current, selectedApprovalId);
        if (row) {
            const nextCategory = rowStatusKey(row);
            if (nextCategory === APPROVAL_CATEGORY_PENDING || nextCategory === APPROVAL_CATEGORY_APPROVED) {
                setApprovalCategory(nextCategory);
            }
            if (onSelectRequest && openedPanelForIdRef.current !== String(row.id)) {
                const pending = nextCategory === 'pending';
                const mode = pending ? 'approve' : rowCanReviseLeave(row) ? 'edit' : '';
                openedPanelForIdRef.current = String(row.id);
                setFocusedRow(row);
                setRightFocus('approve');
                if (mode) onSelectRequest(row, mode);
            }
        }
        setBlinkRowId(row?.id || selectedApprovalId);
        const timer = window.setTimeout(() => setBlinkRowId(''), 1800);
        return () => window.clearTimeout(timer);
    }, [onSelectRequest, pendingItems, selectedApprovalId]);

    useEffect(() => {
        setApprovalPage(0);
    }, [approvalCategory, employeeId]);

    useEffect(() => {
        if (!blinkRowId) return undefined;
        const index = categoryApprovalItems.findIndex((row) => String(row.id) === String(blinkRowId));
        if (index >= 0) setApprovalPage(Math.floor(index / APPROVAL_PAGE_SIZE));
        const timer = window.setTimeout(() => {
            const node = document.querySelector(`[data-approval-id="${blinkRowId}"]`);
            node?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 0);
        return () => window.clearTimeout(timer);
    }, [blinkRowId, categoryApprovalItems]);

    const handleReturnToSource = useCallback(() => {
        if (!sourceEmployeeId || !sourceFrom || !sourceTo) return;
        onApprovalRowSelect?.({
            id: '',
            employeeMongoId: sourceEmployeeId,
            name: sourceDisplayName,
            startDateKey: sourceFrom,
            endDateKey: sourceTo,
            requestedStatusKey: 'on_leave',
        });
    }, [onApprovalRowSelect, sourceDisplayName, sourceEmployeeId, sourceFrom, sourceTo]);

    const chartGroups = useMemo(() => {
        const labels = new Map();
        for (const month of trackMonths) {
            for (const group of month.groups || []) {
                const key = String(group.key || group.label || '').trim();
                if (!key || labels.has(key)) continue;
                labels.set(key, group.label || key);
            }
        }
        const list = [...labels.entries()].map(([key, label]) => ({ key, label }));
        if (groupKey && groupKey !== 'all') {
            const found = list.find((row) => row.key === groupKey);
            return found ? [found] : [{ key: groupKey, label: groupKey }];
        }
        return list;
    }, [groupKey, trackMonths]);

    const visibleTrackMonths = useMemo(() => {
        if (trackBucket === 'week' || isAllMonth) return trackMonths;
        const selected = String(month);
        return trackMonths.filter((item) => {
            const key = String(item.monthKey || '');
            return key === selected || key.startsWith(`${selected}-`);
        });
    }, [isAllMonth, month, trackBucket, trackMonths]);

    const chartData = useMemo(
        () =>
            visibleTrackMonths.map((item) => {
                const items = Array.isArray(item.items) ? item.items : [];
                const row = { month: item.month, items };
                if (chartGroups.length) {
                    for (const group of chartGroups) {
                        row[group.key] = items.filter(
                            (entry) => String(entry.groupKey || '') === group.key,
                        ).length;
                    }
                } else {
                    row.total = items.length;
                }
                return row;
            }),
        [chartGroups, visibleTrackMonths],
    );

    const shiftTrackYear = useCallback(
        (direction) => {
            if (!isAllMonth || isAllYear) return;
            const nextYear = Number(trackYear) + direction;
            if (nextYear < trackMinYear || nextYear > trackMaxYear) return;
            setTrackYear(nextYear);
            onYearChange?.(nextYear);
            fetchTeamTrack(nextYear);
        },
        [fetchTeamTrack, isAllMonth, isAllYear, onYearChange, trackMaxYear, trackMinYear, trackYear],
    );

    const approveExpanded = Boolean(approvalPanel) && rightFocus === 'approve';
    const focusedPendingWith = String(focusedRow?.pendingWithName || '').trim();

    return (
        <div className={fillViewport ? 'flex h-full min-h-0 flex-1 flex-col gap-3' : 'space-y-5'}>
            <style>{`
                @keyframes leave-approval-blink {
                    0%, 100% { background-color: #DBEAFE; }
                    50% { background-color: #93C5FD; }
                }
                .leave-approval-row-blink {
                    animation: leave-approval-blink 0.7s ease-in-out 2;
                }
            `}</style>
            <section className="shrink-0 rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-sm sm:p-5">
                <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <h3 className="text-[calc(15px*var(--erp-ui))] font-semibold text-[#111827]">Leave Availability</h3>
                        {displayEmployeeName ? (
                            <p className="mt-1 text-xs text-[#6B7280]">
                                {yearLabel} days taken for{' '}
                                <span className="font-semibold text-[#111827]">{displayEmployeeName}</span>
                                {availabilityLoading ? ' · updating…' : ''}
                            </p>
                        ) : (
                            <p className="mt-1 text-xs text-[#6B7280]">
                                {yearLabel} days taken for the team. Calendar shows everyone on leave
                                {statusFilter !== ALL_LEAVE_STATUS ? ' · filtered' : ''}
                            </p>
                        )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={onApplyLeave}
                            className="rounded-md bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8]"
                        >
                            Apply Leave
                        </button>
                        <button
                            type="button"
                            onClick={onLeaveInformation}
                            className="rounded-md border border-[#D1D5DB] bg-white px-4 py-2 text-sm font-semibold text-[#374151] hover:bg-[#F9FAFB]"
                        >
                            Leave Information
                        </button>
                    </div>
                </div>

                <div className="flex min-w-0 gap-3">
                    {AVAILABILITY_CARDS.map((card) => (
                        <LeaveAvailabilityRing
                            key={card.key}
                            label={card.label}
                            taken={displayAvailability[card.key]}
                            color={card.color}
                            track={card.track}
                            selected={statusFilter === card.statusKey}
                            scale={ringScale}
                            onClick={() =>
                                onStatusFilterChange?.(
                                    statusFilter === card.statusKey ? ALL_LEAVE_STATUS : card.statusKey,
                                )
                            }
                        />
                    ))}
                </div>
            </section>

            <div className={`grid min-h-0 grid-cols-1 gap-3 ${fillViewport ? 'min-h-0 flex-1' : ''} xl:grid-cols-2`}>
                <section className="flex min-h-[280px] flex-col rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-sm sm:p-5">
                    <div className="mb-4 flex shrink-0 items-start justify-between gap-3">
                        <div className="min-w-0">
                            <h3 className="text-[calc(15px*var(--erp-ui))] font-semibold text-[#111827]">Leave Approval</h3>
                            {displayEmployeeName ? (
                                <p className="mt-1 text-xs text-[#6B7280]">
                                    Selected employee:{' '}
                                    <span className="font-semibold text-[#111827]">{displayEmployeeName}</span>
                                </p>
                            ) : selectedFromLabel || selectedToLabel ? (
                                <p className="mt-1 text-xs text-[#6B7280]">
                                    Showing all employees on the selected dates
                                </p>
                            ) : null}
                            {selectedFromLabel || selectedToLabel ? (
                                <p className="mt-1 text-xs text-[#6B7280]">
                                    Start date:{' '}
                                    <span className="font-semibold text-[#111827]">
                                        {selectedFromLabel || '—'}
                                    </span>
                                    <span className="mx-2 text-[#D1D5DB]">|</span>
                                    End date:{' '}
                                    <span className="font-semibold text-[#111827]">
                                        {selectedToLabel || '—'}
                                    </span>
                                </p>
                            ) : null}
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                            <ApprovalCategoryFilters
                                value={approvalCategory}
                                pendingCount={pendingCount}
                                approvedCount={approvedCount}
                                onChange={(next) => {
                                    setApprovalPage(0);
                                    setApprovalCategory(next);
                                }}
                            />
                            {canReturnToSource ? (
                                <button
                                    type="button"
                                    onClick={handleReturnToSource}
                                    className="rounded-md border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-semibold text-[#374151] hover:bg-[#F9FAFB]"
                                >
                                    Back to {sourceDisplayName}
                                    {sourceFromLabel && sourceToLabel ? ` (${sourceFromLabel} - ${sourceToLabel})` : ''}
                                </button>
                            ) : null}
                        </div>
                    </div>
                    {pendingError ? (
                        <div className="mb-3">
                            <ErpErrorBanner message={pendingError} onRetry={fetchPendingRequests} />
                        </div>
                    ) : null}
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[860px] text-left text-sm">
                            <thead className="sticky top-0 z-[1] bg-white">
                                <tr className="border-b border-[#E5E7EB] text-[calc(11px*var(--erp-ui))] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                                    <th className="px-2 py-2">Name</th>
                                    <th className="px-2 py-2">Leave Type</th>
                                    <th className="px-2 py-2">Requested Date</th>
                                    <th className="px-2 py-2">Start Date</th>
                                    <th className="px-2 py-2">End Date</th>
                                    <th className="px-2 py-2">Duration</th>
                                    <th className="px-2 py-2">Reason</th>
                                    <th className="px-2 py-2">Attachment</th>
                                    <th className="px-2 py-2">Status</th>
                                    <th className="px-2 py-2 text-center">Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                {pendingLoading ? (
                                    <tr>
                                        <td colSpan={10} className="px-2 py-8 text-center text-[#6B7280]">
                                            Loading leave requests...
                                        </td>
                                    </tr>
                                ) : (
                                    <LeaveApprovalTable
                                        rows={approvalPageRows}
                                        decidingId={decidingId}
                                        isRowSelected={isRowSelected}
                                        isEmployeeHighlighted={isEmployeeHighlighted}
                                        onRowSelect={handleRowSelect}
                                        onRowDoubleClick={handleRowDoubleClick}
                                        onDecide={handleDecide}
                                        onAccept={handleAccept}
                                        onEdit={handleEdit}
                                        onDelete={handleDelete}
                                        onReturn={handleReturn}
                                        blinkRowId={blinkRowId}
                                        emptyLabel={approvalEmptyLabel}
                                    />
                                )}
                            </tbody>
                        </table>
                    </div>
                    {categoryApprovalItems.length > APPROVAL_PAGE_SIZE ? (
                        <div className="mt-3 flex shrink-0 items-center justify-between gap-2">
                            <p className="text-[calc(11px*var(--erp-ui))] text-[#6B7280]">
                                {approvalSafePage * APPROVAL_PAGE_SIZE + 1}
                                –
                                {Math.min(categoryApprovalItems.length, (approvalSafePage + 1) * APPROVAL_PAGE_SIZE)}
                                {' '}of {categoryApprovalItems.length}
                            </p>
                            <div className="flex items-center gap-1">
                                <button
                                    type="button"
                                    onClick={() => setApprovalPage((value) => Math.max(0, value - 1))}
                                    disabled={approvalSafePage === 0}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#E5E7EB] text-[#6B7280] disabled:opacity-40"
                                    aria-label="Previous page"
                                >
                                    <ChevronLeft size={14} />
                                </button>
                                {Array.from({ length: approvalPageCount }, (_, index) => (
                                    <button
                                        key={index}
                                        type="button"
                                        onClick={() => setApprovalPage(index)}
                                        className={`h-7 min-w-7 rounded-lg px-1.5 text-[calc(11px*var(--erp-ui))] font-semibold ${
                                            index === approvalSafePage
                                                ? 'bg-slate-900 text-white'
                                                : 'border border-[#E5E7EB] text-[#6B7280]'
                                        }`}
                                    >
                                        {index + 1}
                                    </button>
                                ))}
                                <button
                                    type="button"
                                    onClick={() => setApprovalPage((value) => Math.min(approvalPageCount - 1, value + 1))}
                                    disabled={approvalSafePage >= approvalPageCount - 1}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#E5E7EB] text-[#6B7280] disabled:opacity-40"
                                    aria-label="Next page"
                                >
                                    <ChevronRight size={14} />
                                </button>
                            </div>
                        </div>
                    ) : null}
                </section>

                <div
                    className={`grid min-h-0 gap-3 xl:h-full ${
                        approveExpanded
                            ? 'xl:grid-rows-[auto_minmax(0,1fr)]'
                            : 'xl:grid-rows-[minmax(0,1fr)_auto]'
                    }`}
                >
                <section
                    className={`flex flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-sm ${
                        approveExpanded ? 'shrink-0 px-4 py-3' : 'h-full min-h-0 p-4 sm:p-5'
                    }`}
                >
                    <div className={`flex shrink-0 items-center justify-between gap-2 ${approveExpanded ? '' : 'mb-3'}`}>
                        <div className="min-w-0">
                            <h3 className="text-[calc(15px*var(--erp-ui))] font-semibold text-[#111827]">Team Leave Track</h3>
                            {approveExpanded ? null : (
                            <p className="mt-0.5 text-[calc(11px*var(--erp-ui))] text-[#9CA3AF]">
                                {trackBucket === 'week'
                                    ? 'Sunday through today. Future leave is not included.'
                                    : !isAllMonth
                                      ? 'Weeks 1–4 through today. Future leave is not included.'
                                      : 'Through today. Future leave is not included.'}
                            </p>
                            )}
                        </div>
                        {approvalPanel ? (
                            <button
                                type="button"
                                onClick={() => setRightFocus(approveExpanded ? 'track' : 'approve')}
                                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#E5E7EB] px-2 py-1 text-[calc(11px*var(--erp-ui))] font-semibold text-[#374151] hover:bg-[#F9FAFB]"
                            >
                                {approveExpanded ? (
                                    <>
                                        <ChevronDown size={14} />
                                        Expand
                                    </>
                                ) : (
                                    <>
                                        <ChevronUp size={14} />
                                        Reduce
                                    </>
                                )}
                            </button>
                        ) : null}
                        <div className={`items-center gap-2 text-xs text-[#6B7280] ${approveExpanded ? 'hidden' : 'flex'}`}>
                            <div className="inline-flex rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-0.5">
                                {[
                                    { key: 'week', label: 'Week' },
                                    { key: 'month', label: 'Month' },
                                ].map((option) => (
                                    <button
                                        key={option.key}
                                        type="button"
                                        onClick={() => setTrackBucket(option.key)}
                                        className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                                            trackBucket === option.key
                                                ? 'bg-white text-[#111827] shadow-sm'
                                                : 'text-[#6B7280]'
                                        }`}
                                    >
                                        {option.label}
                                    </button>
                                ))}
                            </div>
                            <button
                                type="button"
                                onClick={() => shiftTrackYear(-1)}
                                disabled={Boolean(monthBounds) || isAllYear || Number(trackYear) <= trackMinYear}
                                className="rounded p-0.5 hover:bg-[#F3F4F6] disabled:cursor-default disabled:opacity-40"
                                aria-label="Previous year"
                            >
                                <ChevronLeft size={16} />
                            </button>
                            <span className="whitespace-nowrap">
                                {trackBucket === 'week'
                                    ? trackRangeLabel || 'This week'
                                    : monthLabel ||
                                      (isAllLeaveYear(trackYear)
                                          ? trackRangeLabel || 'Last 12 months'
                                          : trackYear)}
                            </span>
                            <button
                                type="button"
                                onClick={() => shiftTrackYear(1)}
                                disabled={Boolean(monthBounds) || isAllYear || Number(trackYear) >= trackMaxYear}
                                className="rounded p-0.5 hover:bg-[#F3F4F6] disabled:cursor-default disabled:opacity-40"
                                aria-label="Next year"
                            >
                                <ChevronRight size={16} />
                            </button>
                        </div>
                    </div>
                    {trackError && !approveExpanded ? (
                        <div className="mb-3">
                            <ErpErrorBanner message={trackError} onRetry={() => fetchTeamTrack(isAllYear ? ALL_LEAVE_YEAR : trackYear)} />
                        </div>
                    ) : null}
                    <div className={approveExpanded ? 'hidden' : 'min-h-[140px] w-full min-w-0 flex-1'}>
                        {trackLoading ? (
                            <div className="flex h-full items-center justify-center text-sm text-[#6B7280]">
                                Loading team leave track...
                            </div>
                        ) : (
                            <RechartsBox fillParent minHeight={120} minWidth={0} className="h-full">
                                <BarChart
                                    data={chartData}
                                    margin={{ top: 8, right: 8, left: -18, bottom: trackBucket === 'week' ? 4 : 0 }}
                                    barCategoryGap="42%"
                                    barGap={1}
                                >
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
                                    <XAxis
                                        dataKey="month"
                                        tick={{ fontSize: trackBucket === 'week' ? 10 : 11, fill: '#9CA3AF' }}
                                        axisLine={false}
                                        tickLine={false}
                                        interval={0}
                                    />
                                    <YAxis
                                        tick={{ fontSize: 11, fill: '#9CA3AF' }}
                                        axisLine={false}
                                        tickLine={false}
                                        allowDecimals={false}
                                        label={{
                                            value: 'Total Leaves',
                                            angle: -90,
                                            position: 'insideLeft',
                                            style: { fontSize: 11, fill: '#9CA3AF' },
                                        }}
                                    />
                                    <Tooltip
                                        formatter={(value, name) => [Number(value) || 0, name]}
                                        contentStyle={{ borderRadius: 10, borderColor: '#E5E7EB' }}
                                    />
                                    {chartGroups.length ? (
                                        <Legend
                                            wrapperStyle={{ fontSize: 11, paddingTop: 4 }}
                                            iconType="circle"
                                            iconSize={8}
                                        />
                                    ) : null}
                                    {chartGroups.length
                                        ? chartGroups.map((group, index) => (
                                              <Bar
                                                  key={group.key}
                                                  dataKey={group.key}
                                                  name={group.label}
                                                  fill={GROUP_BAR_COLORS[index % GROUP_BAR_COLORS.length]}
                                                  radius={[2, 2, 0, 0]}
                                                  barSize={trackBucket === 'week' ? 12 : 16}
                                                  maxBarSize={22}
                                                  cursor="pointer"
                                                  onClick={(bar) => {
                                                      const payload = bar?.payload || bar || {};
                                                      const items = (payload.items || []).filter(
                                                          (row) => String(row.groupKey || '') === group.key,
                                                      );
                                                      setTrackDetail({
                                                          title: `${group.label} · ${payload.month || 'Leave'}`,
                                                          items,
                                                      });
                                                  }}
                                              />
                                          ))
                                        : (
                                              <Bar
                                                  dataKey="total"
                                                  name="Total leave taken"
                                                  fill="#2563EB"
                                                  radius={[2, 2, 0, 0]}
                                                  barSize={trackBucket === 'week' ? 12 : 16}
                                                  maxBarSize={22}
                                                  cursor="pointer"
                                                  onClick={(bar) => {
                                                      const payload = bar?.payload || bar || {};
                                                      setTrackDetail({
                                                          title: payload.month || 'Leave',
                                                          items: payload.items || [],
                                                      });
                                                  }}
                                              />
                                          )}
                                </BarChart>
                            </RechartsBox>
                        )}
                    </div>
                </section>
                <section
                    className={`flex flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-sm ${
                        approveExpanded ? 'h-full min-h-0 p-4 sm:p-5' : 'shrink-0 p-3'
                    }`}
                >
                    {approveExpanded && approvalPanel ? (
                        <div className="min-h-0 flex-1 overflow-auto">{approvalPanel}</div>
                    ) : approvalPanel ? (
                        <button
                            type="button"
                            onClick={() => setRightFocus('approve')}
                            className="flex w-full items-center justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-4 py-3 text-left hover:bg-[#F3F4F6]"
                        >
                            <span className="min-w-0">
                                <span className="block truncate text-sm font-semibold text-[#111827]">
                                    {focusedRow?.name || 'Request'}
                                    {focusedRow?.leaveType ? ` · ${focusedRow.leaveType}` : ''}
                                </span>
                                <span className="mt-0.5 block text-[calc(11px*var(--erp-ui))] font-medium text-[#6B7280]">
                                    {[
                                        focusedRow?.requestedDate ? `Requested ${focusedRow.requestedDate}` : '',
                                        focusedPendingWith ? `Pending with ${focusedPendingWith}` : 'Open this request',
                                    ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                </span>
                            </span>
                            <ChevronDown size={16} className="shrink-0 text-[#6B7280]" />
                        </button>
                    ) : (
                        <div className="flex flex-col gap-2">
                            <div className="flex items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-4 py-2.5">
                                <span className="text-sm font-semibold text-[#374151]">Pending tasks</span>
                                <span className="text-lg font-semibold tabular-nums text-[#111827]">{pendingCount}</span>
                            </div>
                            <div className="flex items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-4 py-2.5">
                                <span className="text-sm font-semibold text-[#374151]">Approved tasks</span>
                                <span className="text-lg font-semibold tabular-nums text-[#111827]">{approvedCount}</span>
                            </div>
                        </div>
                    )}
                </section>
                </div>
            </div>
            {trackDetail && typeof document !== 'undefined'
                ? createPortal(
                    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
                        <button
                            type="button"
                            aria-label="Close leave track"
                            className="absolute inset-0 bg-black/30"
                            onClick={() => setTrackDetail(null)}
                        />
                        <div className="relative z-[101] flex max-h-[80dvh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-2xl">
                            <div className="flex items-center justify-between gap-3 border-b border-[#E5E7EB] px-5 py-4">
                                <h3 className="text-[calc(15px*var(--erp-ui))] font-semibold text-[#111827]">{trackDetail.title}</h3>
                                <button
                                    type="button"
                                    onClick={() => setTrackDetail(null)}
                                    className="rounded-md px-2 py-1 text-sm font-semibold text-[#6B7280] hover:bg-[#F3F4F6]"
                                >
                                    Close
                                </button>
                            </div>
                            <div className="min-h-0 flex-1 overflow-auto p-4">
                                {trackDetail.items?.length ? (
                                    <table className="w-full text-left text-sm">
                                        <thead>
                                            <tr className="border-b border-[#E5E7EB] text-[calc(11px*var(--erp-ui))] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                                                <th className="px-2 py-2">Employee</th>
                                                <th className="px-2 py-2">Leave type</th>
                                                <th className="px-2 py-2">Date</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {trackDetail.items.map((item, index) => (
                                                <tr key={`${item.employeeMongoId}-${item.date}-${index}`} className="border-b border-[#F3F4F6]">
                                                    <td className="px-2 py-2 font-medium text-[#111827]">{item.employeeName}</td>
                                                    <td className="px-2 py-2 text-[#374151]">{item.leaveType}</td>
                                                    <td className="px-2 py-2 text-[#374151]">
                                                        {/^\d{4}-\d{2}-\d{2}$/.test(String(item.date || ''))
                                                            ? format(parseISO(item.date), 'd MMMM yyyy')
                                                            : item.date}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                ) : (
                                    <p className="py-8 text-center text-sm text-[#6B7280]">No leave in this bar.</p>
                                )}
                            </div>
                        </div>
                    </div>,
                    document.body,
                )
                : null}
        </div>
    );
}
