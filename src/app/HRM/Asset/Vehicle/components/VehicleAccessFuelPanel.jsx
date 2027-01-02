'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
    AlertTriangle,
    Car,
    Eye,
    Fuel,
    PlusCircle,
    Printer,
    RotateCcw,
    X,
} from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import ListTableRowLink from '@/components/ListTableRowLink';
import DocumentViewerModal from '@/app/emp/[employeeId]/components/modals/DocumentViewerModal';
import VehicleFuelModal from '@/app/HRM/Asset/Vehicle/components/VehicleFuelModal';
import VehicleAccessFuelMonthlyLimitModal from '@/app/HRM/Asset/Vehicle/components/VehicleAccessFuelMonthlyLimitModal';
import VehicleAccessFuelCloseMonthlyModal from '@/app/HRM/Asset/Vehicle/components/VehicleAccessFuelCloseMonthlyModal';
import VehicleFuelEditButton from '@/app/HRM/Asset/Vehicle/components/VehicleFuelEditButton';
import VehicleFuelPreviousToggle from '@/app/HRM/Asset/Vehicle/components/VehicleFuelPreviousToggle';
import { MonthPicker } from '@/components/ui/date-picker';
import VehicleServiceRequestSortHeader from '@/app/HRM/Asset/Vehicle/components/VehicleServiceRequestSortHeader';
import {
    codeSortValue,
    numberSortValue,
    sortServiceTableRows,
    textSortValue,
} from '@/app/HRM/Asset/Vehicle/components/vehicleServiceRequestTableSort';
import { canAccessAddFuel } from '@/app/HRM/Asset/Vehicle/utils/vehiclePermissionAccess';
import { downloadAccessFuelListedVehiclesPdf } from '@/app/HRM/Asset/Vehicle/utils/accessFuelListPdf.js';
import {
    formatFuelEntryWhen,
    latestFuelEntry,
    previousFuelEntries,
} from '@/app/HRM/Asset/Vehicle/utils/vehicleFuelPreviousEntries';
import { isAdmin } from '@/utils/permissions';

const VEHICLE_LIST_RETURN = '/HRM/Asset/Vehicle';
const accessFuelListCache = new Map();

function currentMonthKey() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function fuelMonthKeyOrCurrent(value) {
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || '').trim())
        ? String(value).trim()
        : currentMonthKey();
}

const TYPE_CARD =
    'group flex items-center gap-2 rounded-xl border p-2 text-left transition-colors min-h-[3.25rem]';
const TYPE_CARD_ACTIVE = 'border-teal-500 bg-teal-50 ring-1 ring-teal-200';
const TYPE_CARD_IDLE = 'border-slate-200 bg-slate-50/70 hover:border-teal-300 hover:bg-teal-50/60';
const TYPE_ICON_WRAP =
    'inline-flex h-8 w-8 items-center justify-center rounded-lg border shadow-sm shrink-0';

const FILTERS = [
    { key: 'added', label: 'Monthly limit added', Icon: Fuel, tone: 'pending' },
    { key: 'not-added', label: 'Monthly limit not added', Icon: Car, tone: 'pending' },
    { key: 'exceeded', label: 'Vehicle exceed limit of fuel', Icon: AlertTriangle, tone: 'pending' },
];

const FUEL_COLUMNS = [
    { key: 'slNo', label: 'Sl', type: 'number' },
    { key: 'vehicleName', label: 'Vehicle name', type: 'text' },
    { key: 'plateNo', label: 'Plate no', type: 'text' },
    { key: 'vehicleOwner', label: 'Vehicle owner', type: 'text' },
    { key: 'monthLabel', label: 'Month', type: 'text' },
    { key: 'monthlyLimit', label: 'Monthly limit', type: 'number' },
    { key: 'amountUsed', label: 'Amount used', type: 'number' },
    { key: 'excessAmount', label: 'Excess amount', type: 'number' },
    { key: 'kmRun', label: 'Monthly KM', type: 'number' },
    { key: 'idleTimeLabel', label: 'Idle time', type: 'text' },
];

function formatAmount(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    return `AED ${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatKm(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    return `${n.toLocaleString(undefined, { maximumFractionDigits: 1 })} km`;
}

/** Amount used minus the monthly limit. Blank when fuel has not been added. */
function rowExcessAmount(row) {
    if (!row || row.noFuel || row.amountUsed == null || row.amountUsed === '') return null;
    const used = Number(row.amountUsed);
    if (!Number.isFinite(used)) return null;
    const limit = Number(row.monthlyLimit);
    return used - (Number.isFinite(limit) ? limit : 0);
}

function formatExcessAmount(value) {
    if (value == null || !Number.isFinite(Number(value))) return '—';
    return formatAmount(value);
}

function sumListedFuelMoney(rows) {
    return (rows || []).reduce(
        (totals, row) => {
            const limit = Number(row?.monthlyLimit);
            if (Number.isFinite(limit)) totals.monthlyLimit += limit;
            const excess = rowExcessAmount(row);
            if (excess == null) return totals;
            totals.amountUsed += Number(row.amountUsed) || 0;
            totals.excessAmount += excess;
            return totals;
        },
        { monthlyLimit: 0, amountUsed: 0, excessAmount: 0 },
    );
}

function fuelSortValue(row, key) {
    switch (key) {
        case 'slNo':
        case 'monthlyLimit':
        case 'amountUsed':
        case 'kmRun':
            return numberSortValue(row?.[key]);
        case 'excessAmount':
            return rowExcessAmount(row);
        case 'plateNo':
            return codeSortValue(row?.plateNo || row?.vehicleNumber);
        default:
            return textSortValue(row?.[key]);
    }
}

export default function VehicleAccessFuelPanel({
    onClose,
    listReturnHref = VEHICLE_LIST_RETURN,
    initialMonthKey = '',
}) {
    const router = useRouter();
    const { toast } = useToast();

    const [loading, setLoading] = useState(true);
    const [canManage, setCanManage] = useState(false);
    const [canDelete, setCanDelete] = useState(() => isAdmin());
    const [vehicles, setVehicles] = useState([]);
    const [pendingLimit, setPendingLimit] = useState([]);
    const [limitVehicles, setLimitVehicles] = useState([]);
    const [added, setAdded] = useState([]);
    const [notAdded, setNotAdded] = useState([]);
    const [summary, setSummary] = useState({
        addedCount: 0,
        notAddedCount: 0,
        exceedCount: 0,
    });
    const [monthKey, setMonthKey] = useState(() => fuelMonthKeyOrCurrent(initialMonthKey));
    const [monthLabel, setMonthLabel] = useState('');
    const [selectedFilter, setSelectedFilter] = useState('added');
    const [formOpen, setFormOpen] = useState(false);
    const [limitModalOpen, setLimitModalOpen] = useState(false);
    const [closeMonthlyOpen, setCloseMonthlyOpen] = useState(false);
    const [canCreateMonthlyLimit, setCanCreateMonthlyLimit] = useState(false);
    const [monthlyLimitDisabledReason, setMonthlyLimitDisabledReason] = useState('');
    const [canCloseMonthlyFuel, setCanCloseMonthlyFuel] = useState(false);
    const [closeMonthlyDisabledReason, setCloseMonthlyDisabledReason] = useState('');
    const [canEditFuel, setCanEditFuel] = useState(false);
    const [canEditMonthlyLimit, setCanEditMonthlyLimit] = useState(false);
    const [editingBill, setEditingBill] = useState(null);
    const [editingEntry, setEditingEntry] = useState(null);
    const [sortKey, setSortKey] = useState('vehicleName');
    const [sortDirection, setSortDirection] = useState('asc');
    const [viewingDocument, setViewingDocument] = useState(null);
    const [deletingBill, setDeletingBill] = useState(null);
    const [deleting, setDeleting] = useState(false);
    const [openPreviousId, setOpenPreviousId] = useState('');

    const allowManage = canManage || canAccessAddFuel();
    const allowDelete = canDelete || isAdmin();
    const allowEditFuel = Boolean(canEditFuel);
    const loadSeq = useRef(0);

    useEffect(() => {
        const next = fuelMonthKeyOrCurrent(initialMonthKey);
        if (/^\d{4}-(0[1-9]|1[0-2])$/.test(String(initialMonthKey || '').trim())) {
            setMonthKey(next);
        }
    }, [initialMonthKey]);

    const applyFuelPayload = useCallback((data) => {
        setVehicles(Array.isArray(data?.vehicles) ? data.vehicles : []);
        setPendingLimit(Array.isArray(data?.pendingLimit) ? data.pendingLimit : []);
        setLimitVehicles(Array.isArray(data?.limitVehicles) ? data.limitVehicles : []);
        setAdded(Array.isArray(data?.added) ? data.added : []);
        setNotAdded(Array.isArray(data?.notAdded) ? data.notAdded : []);
        setSummary({
            addedCount: Number(data?.summary?.addedCount || 0),
            notAddedCount: Number(data?.summary?.notAddedCount || 0),
            exceedCount: Number(data?.summary?.exceedCount || 0),
        });
        setMonthLabel(data?.monthLabel || '');
        setCanManage(Boolean(data?.canManage));
        setCanDelete(Boolean(data?.canDelete) || isAdmin());
        setCanCreateMonthlyLimit(Boolean(data?.canCreateMonthlyLimit));
        setMonthlyLimitDisabledReason(data?.monthlyLimitDisabledReason || '');
        setCanCloseMonthlyFuel(Boolean(data?.canCloseMonthlyFuel));
        setCloseMonthlyDisabledReason(data?.closeMonthlyDisabledReason || '');
        setCanEditFuel(Boolean(data?.canEditFuel));
        setCanEditMonthlyLimit(Boolean(data?.canEditMonthlyLimit));
    }, []);

    const loadList = useCallback(async () => {
        const requestedMonth = monthKey;
        const seq = ++loadSeq.current;
        const cached = accessFuelListCache.get(requestedMonth);
        if (cached) {
            applyFuelPayload(cached);
            setLoading(false);
        } else {
            setLoading(true);
        }
        let showedList = Boolean(cached);
        try {
            const res = await axiosInstance.get('/VehicleFuel/access-list', {
                params: { monthKey: requestedMonth },
                skipToast: true,
            });
            accessFuelListCache.set(requestedMonth, res.data);
            if (seq !== loadSeq.current) return;
            applyFuelPayload(res.data);
            setLoading(false);
            showedList = true;
            if (res.data?.gpsPending) {
                const gpsRes = await axiosInstance.get('/VehicleFuel/access-list', {
                    params: { monthKey: requestedMonth, waitGps: '1' },
                    skipToast: true,
                });
                accessFuelListCache.set(requestedMonth, gpsRes.data);
                if (seq !== loadSeq.current) return;
                applyFuelPayload(gpsRes.data);
            }
        } catch (error) {
            if (seq !== loadSeq.current) return;
            if (!showedList) {
                toast({
                    variant: 'destructive',
                    title: 'Could not load fuel',
                    description: error?.response?.data?.message || 'Try again in a moment.',
                });
                setVehicles([]);
                setPendingLimit([]);
                setLimitVehicles([]);
                setAdded([]);
                setNotAdded([]);
                setCanCreateMonthlyLimit(false);
                setMonthlyLimitDisabledReason('');
                setCanCloseMonthlyFuel(false);
                setCloseMonthlyDisabledReason('');
                setCanEditFuel(false);
                setCanEditMonthlyLimit(false);
            }
        } finally {
            if (seq === loadSeq.current) setLoading(false);
        }
    }, [applyFuelPayload, toast, monthKey]);

    useEffect(() => {
        loadList();
    }, [loadList]);

    useEffect(() => {
        if (!canCreateMonthlyLimit) setLimitModalOpen(false);
    }, [canCreateMonthlyLimit]);

    const monthlyFuelBills = useMemo(
        () => (added || []).filter((row) => row?._id && !row.noFuel),
        [added],
    );

    const visibleRows = useMemo(() => {
        if (selectedFilter === 'not-added') return notAdded;
        if (selectedFilter === 'exceeded') return added.filter((row) => row.limitExceeded);
        return added;
    }, [selectedFilter, added, notAdded]);

    const fuelAddVehicles = useMemo(() => {
        const byId = new Map((vehicles || []).map((vehicle) => [String(vehicle._id), vehicle]));
        const limited = (added || [])
            .map((row) => {
                const match = byId.get(String(row.vehicleId));
                if (match) return match;
                return {
                    _id: row.vehicleId,
                    name: row.vehicleName,
                    plate: row.plateNo || row.vehicleNumber,
                    fuelMonthlyLimit: Number(row.monthlyLimit) || 0,
                };
            })
            .filter((vehicle) => vehicle?._id && Number(vehicle.fuelMonthlyLimit) > 0);
        return limited;
    }, [added, vehicles]);

    const monthlyLimitVehicles = useMemo(
        () =>
            (limitVehicles.length ? limitVehicles : pendingLimit || []).map((row) => ({
                _id: row._id || row.vehicleId,
                name: row.name || row.vehicleName,
                plate: row.plate || row.plateNo || row.vehicleNumber,
                fuelMonthlyLimit: Number(row.monthLimit ?? row.fuelMonthlyLimit ?? row.monthlyLimit) || 0,
                monthLimit: Number(row.monthLimit ?? row.fuelMonthlyLimit ?? row.monthlyLimit) || 0,
                limited: Boolean(row.limited) || Number(row.monthLimit ?? row.fuelMonthlyLimit) > 0,
            })),
        [limitVehicles, pendingLimit],
    );

    const openMonthlyFuelBills = useMemo(
        () => (added || []).filter((row) => row?._id && !row.noFuel && row.status !== 'closed'),
        [added],
    );

    const handleSort = useCallback(
        (key) => {
            const column = FUEL_COLUMNS.find((c) => c.key === key);
            if (!column) return;
            if (sortKey === key) {
                setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
                return;
            }
            setSortKey(key);
            setSortDirection(column.type === 'date' || column.type === 'number' ? 'desc' : 'asc');
        },
        [sortKey],
    );

    const sortedRows = useMemo(() => {
        const column = FUEL_COLUMNS.find((c) => c.key === sortKey) || FUEL_COLUMNS[0];
        const withSl = (visibleRows || []).map((row, index) => ({ ...row, slNo: index + 1 }));
        return sortServiceTableRows(withSl, fuelSortValue, sortKey, sortDirection, column.type);
    }, [visibleRows, sortKey, sortDirection]);

    const listedMoney = useMemo(() => sumListedFuelMoney(sortedRows), [sortedRows]);

    const cardHint = (key) => {
        if (loading) return 'Loading…';
        if (key === 'added') {
            return summary.addedCount > 0 ? `${summary.addedCount} vehicle${summary.addedCount === 1 ? '' : 's'}` : 'None set';
        }
        if (key === 'not-added') {
            return summary.notAddedCount > 0
                ? `${summary.notAddedCount} vehicle${summary.notAddedCount === 1 ? '' : 's'}`
                : 'All set';
        }
        return summary.exceedCount > 0
            ? `${summary.exceedCount} vehicle${summary.exceedCount === 1 ? '' : 's'}`
            : 'None exceeded';
    };

    const cardCount = (key) => {
        if (key === 'added') return summary.addedCount;
        if (key === 'not-added') return summary.notAddedCount;
        return summary.exceedCount;
    };

    const openAdd = () => {
        const defaultVehicleId =
            added.find((row) => row?.noFuel)?.vehicleId ||
            added[0]?.vehicleId ||
            vehicles.find((vehicle) => Number(vehicle?.fuelMonthlyLimit) > 0)?._id ||
            vehicles[0]?._id ||
            '';
        setEditingEntry(null);
        setEditingBill({
            monthKey,
            ...(defaultVehicleId ? { vehicleId: defaultVehicleId } : {}),
        });
        setFormOpen(true);
    };

    const openEdit = (row) => {
        if (row?.status === 'closed') return;
        setEditingEntry(null);
        if (row?.noFuel) {
            setEditingBill({
                vehicleId: row.vehicleId,
                monthKey: row.monthKey,
                monthlyLimit: Number(row.monthlyLimit) > 0 ? row.monthlyLimit : undefined,
            });
            setFormOpen(true);
            return;
        }
        setEditingBill(row);
        setFormOpen(true);
    };

    const openEditEntry = (row, entry) => {
        if (!allowEditFuel || row?.noFuel || row?.status === 'closed' || !entry) return;
        setEditingBill(row);
        setEditingEntry(entry);
        setFormOpen(true);
    };

    const closeForm = () => {
        setFormOpen(false);
        setEditingBill(null);
        setEditingEntry(null);
    };

    const handleSaved = (saved) => {
        closeForm();
        loadList();
        if (saved?._id && previousFuelEntries(saved.entries).length) {
            setOpenPreviousId(String(saved._id));
        }
    };

    const deleteBill = async () => {
        if (!deletingBill?._id || deletingBill?.noFuel) return;
        setDeleting(true);
        try {
            const res = await axiosInstance.delete(`/VehicleFuel/${deletingBill._id}`);
            toast({
                title: 'Fuel deleted',
                description: res.data?.message || 'Fuel bill deleted. Management has been notified.',
            });
            setDeletingBill(null);
            loadList();
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Could not delete',
                description: error.response?.data?.message || 'Failed to delete the fuel bill.',
            });
        } finally {
            setDeleting(false);
        }
    };

    const rowHref = (row) => {
        const id = row?.vehicleId;
        if (!id) return '';
        return `/HRM/Asset/Vehicle/details/${id}?tab=fuel`;
    };

    const openAttachment = async (bill, entryId = '') => {
        const entries = bill.entries || [];
        const entry = entryId
            ? entries.find((e) => String(e._id) === String(entryId))
            : [...entries].reverse().find((e) => e.hasAttachment);
        if (!entry) return;
        setViewingDocument({
            data: '',
            name: entry.attachmentName || 'Fuel attachment',
            mimeType: 'application/pdf',
            loading: true,
        });
        try {
            const res = await axiosInstance.get(`/VehicleFuel/${bill._id}/attachment`, {
                params: { entryId: entry._id },
            });
            const file = res.data?.data;
            setViewingDocument({
                name: file?.name || 'Fuel attachment',
                mimeType: file?.mimeType || 'application/pdf',
                data: file?.data || '',
                loading: false,
            });
        } catch (error) {
            setViewingDocument(null);
            toast({
                variant: 'destructive',
                title: 'Cannot open attachment',
                description: error.response?.data?.message || 'Failed to open attachment.',
            });
        }
    };

    const listTitle =
        selectedFilter === 'not-added'
            ? 'Monthly limit not added'
            : selectedFilter === 'exceeded'
              ? 'Vehicles exceeding fuel limit'
              : 'Monthly limit added vehicles';

    const printVehicleList = (sourceRows, subtitle, fileSuffix) => {
        if (!sourceRows.length) return;
        const totals = sumListedFuelMoney(sourceRows);
        try {
            downloadAccessFuelListedVehiclesPdf({
                title: 'Access Fuel',
                subtitle,
                headers: FUEL_COLUMNS.map((column) => column.label),
                rows: sourceRows.map((row, index) => [
                    String(row.slNo ?? index + 1),
                    row.vehicleName || '—',
                    row.plateNo || row.vehicleNumber || '—',
                    row.vehicleOwner || '—',
                    `${row.monthLabel || monthLabel || '—'}${row.status === 'closed' ? ' (Closed)' : ''}${row.noFuel ? (selectedFilter === 'not-added' ? ' (Not added)' : ' (No fuel)') : ''}`,
                    formatAmount(row.monthlyLimit),
                    row.noFuel ? '—' : formatAmount(row.amountUsed),
                    formatExcessAmount(rowExcessAmount(row)),
                    formatKm(row.kmRun),
                    row.idleTimeLabel || '—',
                ]),
                footerRow: [
                    '',
                    'Total',
                    '',
                    '',
                    '',
                    formatAmount(totals.monthlyLimit),
                    formatAmount(totals.amountUsed),
                    formatExcessAmount(totals.excessAmount),
                    '',
                    '',
                ],
                columnWeights: [7, 16, 11, 14, 12, 12, 12, 12, 10, 11],
                columnAlign: ['left', 'left', 'left', 'left', 'left', 'right', 'right', 'right', 'right', 'left'],
                fileName: `access-fuel-${fileSuffix}-${monthKey}.pdf`,
            });
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Could not create PDF',
                description: error?.message || 'Try again in a moment.',
            });
        }
    };

    const printListedVehicles = () =>
        printVehicleList(sortedRows, `${listTitle}${monthLabel ? ` — ${monthLabel}` : ''}`, selectedFilter);

    const headerPrintRows = sortedRows.length ? sortedRows : added.length ? added : notAdded;
    const printHeaderVehicles = () =>
        printVehicleList(
            headerPrintRows,
            `${
                monthlyFuelBills.length
                    ? 'Monthly limit added vehicles'
                    : sortedRows.length
                      ? listTitle
                      : 'Monthly limit not added'
            }${monthLabel ? ` — ${monthLabel}` : ''}`,
            monthlyFuelBills.length ? 'added' : sortedRows.length ? selectedFilter : 'not-added',
        );

    return (
        <div className="bg-white rounded-2xl border border-teal-200 shadow-sm mb-4 sm:mb-6 overflow-hidden">
            <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-100 bg-teal-50/40">
                <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-sm sm:text-base font-black uppercase tracking-widest text-teal-800">
                            Access Fuel
                        </h2>
                        {monthLabel ? (
                            <span className="text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest text-teal-700">
                                {monthLabel}
                            </span>
                        ) : null}
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                        Fuel bills, GPS running KM, and idle time for the selected month
                    </p>
                </div>
                <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                    <button
                        type="button"
                        onClick={printHeaderVehicles}
                        disabled={loading || !headerPrintRows.length}
                        title={
                            headerPrintRows.length
                                ? 'Print the listed vehicles'
                                : 'No vehicles listed to print'
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                        <Printer size={14} />
                        Print
                    </button>
                    {allowManage ? (
                        <button
                            type="button"
                            onClick={() => setCloseMonthlyOpen(true)}
                            disabled={!canCloseMonthlyFuel}
                            title={
                                canCloseMonthlyFuel
                                    ? 'Close monthly fuel'
                                    : closeMonthlyDisabledReason || 'Close Monthly Fuel is not available'
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 text-white text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest hover:bg-rose-700 disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-rose-600"
                        >
                            Close Monthly Fuel
                        </button>
                    ) : null}
                    {allowManage ? (
                        <button
                            type="button"
                            onClick={() => setLimitModalOpen(true)}
                            disabled={!canCreateMonthlyLimit}
                            title={
                                canCreateMonthlyLimit
                                    ? 'Set or update monthly limits'
                                    : monthlyLimitDisabledReason || 'Monthly Limit is not available'
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 text-white text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-teal-700"
                        >
                            Monthly Limit
                        </button>
                    ) : null}
                    <div className="min-w-[150px]">
                        <MonthPicker value={monthKey} onChange={setMonthKey} />
                    </div>
                    {allowManage ? (
                        <button
                            type="button"
                            onClick={() => (formOpen && !editingBill ? closeForm() : openAdd())}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest hover:bg-emerald-700"
                        >
                            <PlusCircle size={14} />
                            Add Fuel
                        </button>
                    ) : null}
                    <button
                        type="button"
                        onClick={loadList}
                        disabled={loading}
                        className="p-2 text-slate-500 hover:text-teal-700 hover:bg-teal-50 rounded-lg transition-colors disabled:opacity-50"
                        title="Refresh"
                    >
                        <RotateCcw size={16} className={loading ? 'animate-spin' : ''} />
                    </button>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                        title="Close"
                    >
                        <X size={16} />
                    </button>
                </div>
            </div>

            <div className="p-3 sm:p-4">
                <h3 className="text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest text-slate-500 mb-2">
                    Fuel summary
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {FILTERS.map((box) => {
                        const Icon = box.Icon;
                        const isActive = selectedFilter === box.key;
                        const count = cardCount(box.key);
                        return (
                            <button
                                key={box.key}
                                type="button"
                                onClick={() => setSelectedFilter(box.key)}
                                className={`${TYPE_CARD} ${isActive ? TYPE_CARD_ACTIVE : TYPE_CARD_IDLE}`}
                            >
                                <span
                                    className={`${TYPE_ICON_WRAP} ${
                                        isActive
                                            ? 'bg-teal-600 border-teal-600 text-white'
                                            : 'bg-white border-slate-200 text-teal-700'
                                    }`}
                                >
                                    <Icon size={16} />
                                </span>
                                <span className="min-w-0">
                                    <span className="flex items-center gap-1">
                                        <span
                                            className={`block text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-wide leading-tight ${
                                                isActive ? 'text-teal-900' : 'text-slate-800 group-hover:text-teal-800'
                                            }`}
                                        >
                                            {box.label}
                                        </span>
                                        {!loading && Number(count || 0) > 0 ? (
                                            <span
                                                className={`inline-flex min-w-[1.25rem] items-center justify-center rounded-full px-1.5 py-0.5 text-[calc(9px*var(--erp-ui))] font-black tabular-nums ${
                                                    box.key === 'exceeded'
                                                        ? 'bg-red-100 text-red-600'
                                                        : 'bg-teal-100 text-teal-700'
                                                }`}
                                            >
                                                {count}
                                            </span>
                                        ) : null}
                                    </span>
                                    <span className="block text-[calc(10px*var(--erp-ui))] text-slate-500 mt-0.5 tabular-nums leading-tight">
                                        {cardHint(box.key)}
                                    </span>
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {formOpen ? (
                <VehicleFuelModal
                    variant="inline"
                    isOpen={formOpen}
                    onClose={closeForm}
                    onSaved={handleSaved}
                    vehicles={fuelAddVehicles}
                    existingBill={editingBill}
                    editingEntry={editingEntry}
                    knownBills={[...added, ...notAdded]}
                    canManage={allowManage}
                />
            ) : null}

            <VehicleAccessFuelMonthlyLimitModal
                isOpen={limitModalOpen && canCreateMonthlyLimit}
                onClose={() => setLimitModalOpen(false)}
                onCreated={() => {
                    setLimitModalOpen(false);
                    loadList();
                }}
                vehicles={monthlyLimitVehicles}
                monthKey={monthKey}
                monthLabel={monthLabel}
                canCreate={canCreateMonthlyLimit}
                canEditExisting={canEditMonthlyLimit}
            />

            <VehicleAccessFuelCloseMonthlyModal
                isOpen={closeMonthlyOpen}
                onClose={() => setCloseMonthlyOpen(false)}
                onClosed={() => {
                    loadList();
                }}
                bills={openMonthlyFuelBills}
                monthKey={monthKey}
                monthLabel={monthLabel}
            />

            <div className="border-t border-slate-100">
                <div className="px-4 sm:px-6 py-3 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between gap-2">
                    <h3 className="text-xs font-black uppercase tracking-widest text-slate-600">
                        {listTitle}
                        {!loading ? (
                            <span className="ml-2 text-teal-700 tabular-nums">
                                ({visibleRows.length})
                            </span>
                        ) : null}
                    </h3>
                    <div className="flex items-center gap-2 shrink-0">
                        {!loading && selectedFilter !== 'not-added' ? (
                            <span className="text-[calc(11px*var(--erp-ui))] font-black uppercase tracking-widest tabular-nums whitespace-nowrap text-teal-700">
                                {formatAmount(
                                    visibleRows.reduce((sum, row) => sum + (Number(row.amountUsed) || 0), 0),
                                )}
                            </span>
                        ) : null}
                        <button
                            type="button"
                            onClick={printListedVehicles}
                            disabled={loading || !sortedRows.length}
                            title={
                                sortedRows.length
                                    ? 'Download the vehicles listed now as PDF'
                                    : 'No vehicles listed to print'
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                            <Printer size={14} />
                            Print
                        </button>
                    </div>
                </div>
                <div className="overflow-hidden">
                    {loading ? (
                        <div className="py-16 text-center text-sm text-slate-500">
                            Loading fuel lists…
                        </div>
                    ) : !sortedRows.length ? (
                        <div className="py-16 text-center text-sm text-slate-500">
                            {selectedFilter === 'not-added'
                                ? 'Every assigned vehicle has a monthly limit this month.'
                                : selectedFilter === 'exceeded'
                                  ? 'No vehicles exceeded the fuel limit this month.'
                                  : 'No vehicles have a monthly limit this month.'}
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full border-collapse text-[calc(13px*var(--erp-ui))] min-w-[1200px]">
                                <thead className="bg-slate-50/90 border-b border-slate-200">
                                    <tr className="text-left text-[calc(10px*var(--erp-ui))] font-semibold uppercase tracking-[0.08em] text-slate-500">
                                        {FUEL_COLUMNS.map((column) => (
                                            <VehicleServiceRequestSortHeader
                                                key={column.key}
                                                label={column.label}
                                                columnKey={column.key}
                                                sortKey={sortKey}
                                                sortDirection={sortDirection}
                                                onSort={handleSort}
                                                className="px-3 py-2"
                                                detail={
                                                    column.key === 'monthlyLimit'
                                                        ? formatAmount(listedMoney.monthlyLimit)
                                                        : column.key === 'amountUsed'
                                                          ? formatAmount(listedMoney.amountUsed)
                                                          : column.key === 'excessAmount'
                                                            ? formatExcessAmount(listedMoney.excessAmount)
                                                            : ''
                                                }
                                            />
                                        ))}
                                        <th className="px-3 py-2 whitespace-nowrap text-right w-52">Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {sortedRows.map((row) => {
                                        const href = rowHref(row);
                                        const isNavigable = Boolean(href && router);
                                        const limitTone = row.limitExceeded
                                            ? 'red'
                                            : row.limitWarning80
                                              ? 'amber'
                                              : null;
                                        const previous = previousFuelEntries(row.entries);
                                        const currentEntry = latestFuelEntry(row.entries);
                                        const previousOpen = String(openPreviousId) === String(row._id);
                                        const rowElement = (
                                            <tr
                                                key={row._id}
                                                className={
                                                    limitTone === 'red'
                                                        ? 'bg-red-50/80 hover:bg-red-100/60 cursor-pointer'
                                                        : limitTone === 'amber'
                                                          ? 'bg-amber-50/80 hover:bg-amber-100/60 cursor-pointer'
                                                          : 'hover:bg-slate-50/80 cursor-pointer border-b border-slate-100'
                                                }
                                                title="Open vehicle fuel tab"
                                            >
                                                <td className="px-3 py-1.5 text-slate-500 font-medium tabular-nums">
                                                    {row.slNo}
                                                </td>
                                                <td className="px-3 py-1.5 text-slate-800 font-semibold">
                                                    {row.vehicleName || '—'}
                                                </td>
                                                <td className="px-3 py-1.5 text-slate-700 whitespace-nowrap">
                                                    {row.plateNo || row.vehicleNumber || '—'}
                                                </td>
                                                <td className="px-3 py-1.5 text-slate-600">{row.vehicleOwner || '—'}</td>
                                                <td className="px-3 py-1.5 text-slate-700 whitespace-nowrap">
                                                    <span className="inline-flex items-center gap-1.5">
                                                        {row.monthLabel || '—'}
                                                        {row.status === 'closed' ? (
                                                            <span className="inline-flex rounded-full bg-slate-100 px-1.5 py-px text-[calc(9px*var(--erp-ui))] font-semibold uppercase tracking-wide text-slate-500">
                                                                Closed
                                                            </span>
                                                        ) : null}
                                                        {row.noFuel ? (
                                                            <span className="inline-flex rounded-full bg-amber-100 px-1.5 py-px text-[calc(9px*var(--erp-ui))] font-semibold uppercase tracking-wide text-amber-800">
                                                                {selectedFilter === 'not-added' ? 'Not added' : 'No fuel'}
                                                            </span>
                                                        ) : null}
                                                    </span>
                                                </td>
                                                <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap text-slate-600">
                                                    {formatAmount(row.monthlyLimit)}
                                                </td>
                                                <td className="px-3 py-1.5 text-right font-semibold tabular-nums whitespace-nowrap text-teal-800">
                                                    {row.noFuel ? '—' : formatAmount(row.amountUsed)}
                                                </td>
                                                <td
                                                    className={`px-3 py-1.5 text-right font-semibold tabular-nums whitespace-nowrap ${
                                                        rowExcessAmount(row) > 0 ? 'text-rose-700' : 'text-slate-700'
                                                    }`}
                                                >
                                                    {formatExcessAmount(rowExcessAmount(row))}
                                                </td>
                                                <td className="px-3 py-1.5 tabular-nums whitespace-nowrap text-slate-600">
                                                    {formatKm(row.kmRun)}
                                                </td>
                                                <td className="px-3 py-1.5 whitespace-nowrap text-slate-600">
                                                    {row.idleTimeLabel || '—'}
                                                </td>
                                                <td className="px-3 py-1.5 text-right whitespace-nowrap">
                                                    <div className="inline-flex items-center justify-end gap-1">
                                                        <VehicleFuelPreviousToggle
                                                            open={previousOpen}
                                                            count={previous.length}
                                                            onToggle={() =>
                                                                setOpenPreviousId((current) =>
                                                                    String(current) === String(row._id)
                                                                        ? ''
                                                                        : String(row._id),
                                                                )
                                                            }
                                                        />
                                                        {allowManage && !row.noFuel && row.status !== 'closed' ? (
                                                            <button
                                                                type="button"
                                                                onClick={(event) => {
                                                                    event.stopPropagation();
                                                                    openEdit(row);
                                                                }}
                                                                className="inline-flex h-7 min-w-[3.85rem] items-center justify-center rounded-md px-2 text-[calc(10px*var(--erp-ui))] font-semibold uppercase tracking-wide text-sky-700 hover:bg-sky-50"
                                                            >
                                                                Update
                                                            </button>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                disabled
                                                                className="inline-flex h-7 min-w-[3.85rem] cursor-not-allowed items-center justify-center rounded-md px-2 text-[calc(10px*var(--erp-ui))] font-semibold uppercase tracking-wide text-slate-300"
                                                            >
                                                                Update
                                                            </button>
                                                        )}
                                                        {allowManage && row.status !== 'closed' ? (
                                                            row.noFuel ? (
                                                                Number(row.monthlyLimit) > 0 ? (
                                                                    <button
                                                                        type="button"
                                                                        onClick={(event) => {
                                                                            event.stopPropagation();
                                                                            openEdit(row);
                                                                        }}
                                                                        className="inline-flex h-7 min-w-[3.85rem] items-center justify-center rounded-md px-2 text-[calc(10px*var(--erp-ui))] font-semibold uppercase tracking-wide text-sky-700 hover:bg-sky-50"
                                                                    >
                                                                        Add
                                                                    </button>
                                                                ) : (
                                                                    <button
                                                                        type="button"
                                                                        disabled
                                                                        title="Create a monthly limit first"
                                                                        className="inline-flex h-7 min-w-[3.85rem] cursor-not-allowed items-center justify-center rounded-md px-2 text-[calc(10px*var(--erp-ui))] font-semibold uppercase tracking-wide text-slate-300"
                                                                    >
                                                                        Add
                                                                    </button>
                                                                )
                                                            ) : (
                                                                <VehicleFuelEditButton
                                                                    title="Edit current fuel"
                                                                    disabled={!allowEditFuel}
                                                                    onClick={() => openEditEntry(row, currentEntry)}
                                                                />
                                                            )
                                                        ) : (
                                                            <VehicleFuelEditButton title="Edit current fuel" disabled />
                                                        )}
                                                        {!row.noFuel && row.entries?.some((e) => e.hasAttachment) ? (
                                                            <button
                                                                type="button"
                                                                onClick={(event) => {
                                                                    event.stopPropagation();
                                                                    openAttachment(row);
                                                                }}
                                                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:text-sky-600 hover:bg-sky-50"
                                                                title="View attachment"
                                                            >
                                                                <Eye size={14} />
                                                            </button>
                                                        ) : (
                                                            <span className="inline-flex h-7 w-7" aria-hidden />
                                                        )}
                                                        {allowDelete && !row.noFuel ? (
                                                            <button
                                                                type="button"
                                                                onClick={(event) => {
                                                                    event.stopPropagation();
                                                                    setDeletingBill(row);
                                                                }}
                                                                className="inline-flex h-7 items-center rounded-md px-2 text-[calc(10px*var(--erp-ui))] font-semibold uppercase tracking-wide text-rose-600 hover:bg-rose-50"
                                                            >
                                                                Delete
                                                            </button>
                                                        ) : null}
                                                    </div>
                                                </td>
                                            </tr>
                                        );

                                        const previousRows = previousOpen
                                            ? previous.map((entry, entryIdx) => {
                                                  const isFirstFuel = entryIdx === previous.length - 1;
                                                  return (
                                                      <tr
                                                          key={`${row._id}-prev-${entry._id || entryIdx}`}
                                                          className={
                                                              isFirstFuel
                                                                  ? 'bg-slate-100/70 border-b border-slate-200/80'
                                                                  : 'bg-slate-50/60 border-b border-slate-100'
                                                          }
                                                      >
                                                          <td className="px-3 py-1 text-slate-300">—</td>
                                                          <td className="px-3 py-1 text-slate-500">{row.vehicleName || '—'}</td>
                                                          <td className="px-3 py-1 text-slate-500 whitespace-nowrap">
                                                              {row.plateNo || row.vehicleNumber || '—'}
                                                          </td>
                                                          <td className="px-3 py-1 text-slate-400">{row.vehicleOwner || '—'}</td>
                                                          <td className="px-3 py-1 text-slate-600 whitespace-nowrap">
                                                              <div className="flex items-center gap-1.5">
                                                                  <span className="text-[calc(12px*var(--erp-ui))]">
                                                                      {formatFuelEntryWhen(entry.createdAt) || row.monthLabel}
                                                                  </span>
                                                                  <span className="inline-flex rounded-full bg-white/90 px-1.5 py-px text-[calc(9px*var(--erp-ui))] font-semibold uppercase tracking-wide text-slate-500 ring-1 ring-slate-200/80">
                                                                      {isFirstFuel ? 'First' : 'Prev'}
                                                                  </span>
                                                                  {allowManage && row.status !== 'closed' ? (
                                                                      <VehicleFuelEditButton
                                                                          disabled={!allowEditFuel}
                                                                          onClick={() => openEditEntry(row, entry)}
                                                                      />
                                                                  ) : null}
                                                              </div>
                                                          </td>
                                                          <td className="px-3 py-1 text-right text-slate-300">—</td>
                                                          <td className="px-3 py-1 text-right font-semibold tabular-nums whitespace-nowrap text-slate-700">
                                                              {formatAmount(entry.amount)}
                                                          </td>
                                                          <td className="px-3 py-1 text-right text-slate-300">—</td>
                                                          <td className="px-3 py-1 text-slate-300">—</td>
                                                          <td className="px-3 py-1 text-slate-300">—</td>
                                                          <td className="px-3 py-1 text-right">
                                                              {entry.hasAttachment ? (
                                                                  <button
                                                                      type="button"
                                                                      onClick={(event) => {
                                                                          event.stopPropagation();
                                                                          openAttachment(row, entry._id);
                                                                      }}
                                                                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:text-sky-600 hover:bg-sky-50"
                                                                      title="View attachment"
                                                                  >
                                                                      <Eye size={14} />
                                                                  </button>
                                                              ) : null}
                                                          </td>
                                                      </tr>
                                                  );
                                              })
                                            : null;

                                        return (
                                            <Fragment key={row._id}>
                                                {isNavigable ? (
                                                    <ListTableRowLink
                                                        href={href}
                                                        router={router}
                                                        listReturnHref={listReturnHref}
                                                    >
                                                        {rowElement}
                                                    </ListTableRowLink>
                                                ) : (
                                                    rowElement
                                                )}
                                                {previousRows}
                                            </Fragment>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>

            {deletingBill ? (
                <div className="fixed inset-0 z-[190] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
                    <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
                        <div className="flex items-center justify-between mb-3">
                            <h3 className="text-base font-black text-slate-800 uppercase tracking-widest">Delete fuel?</h3>
                            <button type="button" onClick={() => setDeletingBill(null)} className="p-1 text-slate-400 hover:text-slate-700">
                                <X size={18} />
                            </button>
                        </div>
                        <p className="text-sm text-slate-500">
                            Delete the fuel bill for {deletingBill.monthLabel}? Management will be emailed, and the record stays in recovery.
                        </p>
                        <div className="mt-5 flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setDeletingBill(null)}
                                className="px-4 py-2 rounded-xl text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest text-slate-500 hover:bg-slate-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={deleting}
                                onClick={deleteBill}
                                className="px-4 py-2 rounded-xl bg-red-600 text-white text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest disabled:opacity-60"
                            >
                                {deleting ? 'Deleting…' : 'Delete'}
                            </button>
                        </div>
                    </div>
                </div>
            ) : null}

            <DocumentViewerModal
                isOpen={Boolean(viewingDocument)}
                onClose={() => setViewingDocument(null)}
                viewingDocument={viewingDocument}
            />
        </div>
    );
}
