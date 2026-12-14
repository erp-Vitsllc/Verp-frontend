'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowDown, ArrowUp, ArrowUpDown, Bell, Check, MoreVertical, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { isSystemSuperUser } from '@/utils/permissions';
import AddDeliveryModal, { formatDoDate } from './AddDeliveryModal';
import { PURCHASE_APPROVALS_CHANGED, listPurchaseApprovals } from '../purchaseApprovalApi';
import { announceInventoryBellCountsRefresh } from '../inventoryBellCounts';
import ListPager from '../ListPager';
import { pageWindow, slicePage } from '../listPageSize';
import { approveDelivery, deleteDelivery, deliveryApiMessage, listDeliveries, rejectDelivery } from './deliveryApi';

const DELIVERY_COLUMNS = [
    { key: 'deliveryNo', label: 'DO No' },
    { key: 'doDate', label: 'Date' },
    { key: 'deliveryType', label: 'Type' },
    { key: 'projectName', label: 'Project' },
    { key: 'customerName', label: 'Customer Name' },
    { key: 'amount', label: 'Amount', align: 'right' },
    { key: 'createdByName', label: 'Delivered Person' },
    { key: 'contactPersonName', label: 'Received Person' },
    { key: 'status', label: 'Status' },
    { key: '', label: 'Action' },
];

function money(amount) {
    const value = Number(amount);
    if (!Number.isFinite(value)) return '—';
    return new Intl.NumberFormat('en-AE', { style: 'currency', currency: 'AED', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function deliveryIsDelivered(row) {
    return Boolean(row?.stockApplied) || row?.status === 'Confirmed';
}

function deliveryStatusLabel(row) {
    if (row?.status === 'Draft') return 'Draft';
    if (deliveryIsDelivered(row)) return 'Delivered';
    if (row?.status === 'Rejected') return 'Rejected';
    return 'Pending for delivery';
}

function deliverySortValue(row, key) {
    if (key === 'amount') return Number(row.amount) || 0;
    if (key === 'status') return deliveryStatusLabel(row);
    return row[key] || '';
}

function deliverySearchText(row) {
    const lines = [
        ...(Array.isArray(row?.lines) ? row.lines : []),
        ...(Array.isArray(row?.pendingEdit?.lines) ? row.pendingEdit.lines : []),
    ];
    const parts = [
        row?.deliveryNo,
        formatDoDate(row?.doDate),
        row?.doDate,
        row?.deliveryType,
        row?.projectName,
        row?.workOrderNo,
        row?.customerName,
        row?.deliveryAddress,
        row?.contactPersonName,
        row?.contactNumber,
        row?.createdByName,
        row?.approverName,
        row?.note,
        row?.attachment?.name,
        deliveryStatusLabel(row),
        money(row?.amount),
        row?.amount,
        row?.editSubmittedBy,
        row?.pendingEdit?.projectName,
        row?.pendingEdit?.customerName,
        row?.pendingEdit?.contactPersonName,
        row?.pendingEdit?.contactNumber,
        row?.pendingEdit?.workOrderNo,
        row?.pendingEdit?.deliveryAddress,
        row?.pendingEdit?.note,
        ...lines.flatMap((line) => [
            line?.itemName,
            line?.description,
            line?.detail,
            line?.brandName,
            line?.modelNumber,
            line?.categoryName,
            line?.subcategoryName,
            line?.quantity,
            line?.unit,
        ]),
    ];
    return parts
        .map((part) => String(part ?? '').trim())
        .filter((part) => part && part !== '—')
        .join(' ')
        .toLowerCase();
}

function deliveryMatches(row, query) {
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) return true;
    return deliverySearchText(row).includes(needle);
}

function SortHeading({ label, columnKey, sortKey, sortDir, onSort, align }) {
    const className = `whitespace-nowrap px-4 py-3 font-medium ${align === 'right' ? 'text-right' : ''}`;
    if (!columnKey) return <th className={className}>{label}</th>;
    const active = sortKey === columnKey;
    const Icon = active ? (sortDir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
    return (
        <th className={className}>
            <button
                type="button"
                onClick={() => onSort(columnKey)}
                className={`inline-flex items-center gap-1 hover:text-slate-800 ${align === 'right' ? 'ml-auto' : ''}`}
            >
                {label}
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-slate-700' : 'text-slate-300'}`} />
            </button>
        </th>
    );
}

const STATUS_CLASS = {
    Draft: 'bg-slate-100 text-slate-600',
    'Pending for delivery': 'bg-amber-50 text-amber-700',
    Delivered: 'bg-emerald-50 text-emerald-700',
    Rejected: 'bg-red-50 text-red-600',
};

export default function DeliveryBoard() {
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const router = useRouter();
    const searchParams = useSearchParams();
    const [open, setOpen] = useState(false);
    const [editing, setEditing] = useState(null);
    const [readOnly, setReadOnly] = useState(false);
    const [menuId, setMenuId] = useState('');
    const [menuPos, setMenuPos] = useState(null);
    const [deletingId, setDeletingId] = useState('');
    const menuRef = useRef(null);
    const [decidingId, setDecidingId] = useState('');
    const [purchasingOfficer, setPurchasingOfficer] = useState(false);
    const [viewerId, setViewerId] = useState('');
    const [canDelete, setCanDelete] = useState(false);
    const [bellOpen, setBellOpen] = useState(false);
    const [savedNote, setSavedNote] = useState('');
    const [heldApprovals, setHeldApprovals] = useState([]);
    const [canDecideHeld, setCanDecideHeld] = useState(false);
    const [heldReview, setHeldReview] = useState(null);
    const [decideRow, setDecideRow] = useState(null);
    const openedHeld = useRef('');
    const openedDelivery = useRef('');
    const bellRef = useRef(null);
    const [query, setQuery] = useState('');
    const [sortKey, setSortKey] = useState('');
    const [sortDir, setSortDir] = useState('asc');
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState('10');

    const load = useCallback(() => {
        setLoading(true);
        return listDeliveries()
            .then((data) => {
                setRows(Array.isArray(data?.deliveries) ? data.deliveries : []);
                setPurchasingOfficer(Boolean(data?.purchasingOfficer));
                setViewerId(String(data?.viewerId || ''));
                setError('');
                announceInventoryBellCountsRefresh();
            })
            .catch((loadError) => {
                setRows([]);
                setError(deliveryApiMessage(loadError, 'Could not load delivery orders.'));
            })
            .finally(() => setLoading(false));
    }, []);

    const loadHeld = useCallback(() => {
        if (!localStorage.getItem('token')) return undefined;
        let cancelled = false;
        listPurchaseApprovals(['delivery'])
            .then((result) => {
                if (cancelled) return;
                setCanDecideHeld(Boolean(result?.viewerCanDecide));
                setHeldApprovals(Array.isArray(result?.approvals) ? result.approvals : []);
                announceInventoryBellCountsRefresh();
            })
            .catch(() => {
                if (!cancelled) setHeldApprovals([]);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        load();
    }, [load]);

    useEffect(() => loadHeld(), [loadHeld]);

    useEffect(() => {
        const refresh = () => loadHeld();
        window.addEventListener(PURCHASE_APPROVALS_CHANGED, refresh);
        return () => window.removeEventListener(PURCHASE_APPROVALS_CHANGED, refresh);
    }, [loadHeld]);

    useEffect(() => {
        setCanDelete(isSystemSuperUser());
    }, []);

    useEffect(() => {
        if (!menuId && !bellOpen) return undefined;
        const close = (event) => {
            if (menuId && !menuRef.current?.contains(event.target)) setMenuId('');
            if (bellOpen && !bellRef.current?.contains(event.target)) setBellOpen(false);
        };
        document.addEventListener('mousedown', close);
        return () => document.removeEventListener('mousedown', close);
    }, [menuId, bellOpen]);

    function openHeld(row) {
        setDecideRow(null);
        setHeldReview({ id: row.id, canDecide: canDecideHeld });
        setEditing(row.payload && typeof row.payload === 'object' ? row.payload : { customerName: row.title || '' });
        setReadOnly(true);
        setOpen(true);
        setBellOpen(false);
    }

    function openNotice(row) {
        setHeldReview(null);
        setDecideRow(row.notice === 'approval' ? row : null);
        setEditing(row.notice === 'draft' ? row : deliveryForEdit(row));
        setReadOnly(row.notice !== 'draft');
        setOpen(true);
        setBellOpen(false);
    }

    function deliveryForEdit(row) {
        if (!row?.pendingEdit) return row;
        return {
            ...row,
            ...row.pendingEdit,
            id: row.id,
            deliveryNo: row.deliveryNo,
            status: row.status,
            stockApplied: Boolean(row.stockApplied),
            stockLines: row.lines,
        };
    }

    useEffect(() => {
        const id = searchParams.get('approvalId') || '';
        if (!id || openedHeld.current === id) return;
        const row = heldApprovals.find((item) => item.id === id);
        if (!row) return;
        openedHeld.current = id;
        openHeld(row);
    }, [heldApprovals, searchParams]);

    useEffect(() => {
        const id = searchParams.get('delivery') || '';
        if (!id || openedDelivery.current === id) return;
        const row = rows.find((item) => String(item.id) === id);
        if (!row) return;
        openedDelivery.current = id;
        setHeldReview(null);
        setDecideRow(purchasingOfficer && (row.status === 'Submitted' || row.editPending) ? { ...row, notice: 'approval' } : null);
        setEditing(deliveryForEdit(row));
        setReadOnly(true);
        setOpen(true);
    }, [purchasingOfficer, rows, searchParams]);

    async function removeDelivery(row) {
        if (!canDelete) return;
        const label = row.deliveryNo || 'this delivery order';
        const stockNote = row.stockApplied
            ? ' The quantity taken from each item will be added back to that item.'
            : '';
        const notice = row.status === 'Draft' ? '' : ' Management will be notified and the delivery will be stored in Deleted Records.';
        if (!window.confirm(`Delete ${label}?${stockNote}${notice} It will also be removed from the customer.`)) return;
        setMenuId('');
        setDeletingId(row.id);
        setError('');
        try {
            await deleteDelivery(row.id);
            await load();
        } catch (deleteError) {
            setError(deliveryApiMessage(deleteError, 'Could not delete this delivery order.'));
        } finally {
            setDeletingId('');
        }
    }

    async function decide(row, action) {
        const label = row.deliveryNo || 'this delivery';
        if (action === 'reject' && !window.confirm(row.editPending ? `Reject the edit to ${label}? The delivery stays as it is.` : `Reject ${label}? Stock will not change.`)) return;
        setBellOpen(false);
        setDecidingId(row.id);
        setError('');
        try {
            if (action === 'approve') await approveDelivery(row.id);
            else await rejectDelivery(row.id);
            setOpen(false);
            setEditing(null);
            setDecideRow(null);
            await load();
        } catch (decideError) {
            setError(deliveryApiMessage(decideError, action === 'approve' ? 'Could not approve this delivery.' : 'Could not reject this delivery.'));
        } finally {
            setDecidingId('');
        }
    }

    const waiting = purchasingOfficer
        ? rows.filter((row) => !deliveryIsDelivered(row) && (row.status === 'Submitted' || row.editPending))
        : [];
    const myDrafts = viewerId
        ? rows.filter((row) => row.status === 'Draft' && String(row.createdBy || '') === viewerId)
        : [];
    const notices = [
        ...waiting.map((row) => ({ ...row, notice: 'approval' })),
        ...myDrafts.map((row) => ({ ...row, notice: 'draft' })),
    ];
    const officerHeld = purchasingOfficer ? heldApprovals : [];
    const filteredRows = useMemo(
        () => rows.filter((row) => deliveryMatches(row, query)),
        [rows, query],
    );
    const sortedRows = useMemo(() => {
        if (!sortKey) return filteredRows;
        const factor = sortDir === 'desc' ? -1 : 1;
        return [...filteredRows].sort((left, right) => {
            const a = deliverySortValue(left, sortKey);
            const b = deliverySortValue(right, sortKey);
            if (typeof a === 'number' && typeof b === 'number') return (a - b) * factor;
            return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' }) * factor;
        });
    }, [filteredRows, sortKey, sortDir]);
    const { pageCount, currentPage, from, to } = pageWindow(sortedRows.length, page, pageSize);
    const pageRows = slicePage(sortedRows, currentPage, pageSize);

    useEffect(() => {
        if (page > pageCount) setPage(pageCount);
    }, [page, pageCount]);

    function toggleSort(key) {
        if (sortKey === key) setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'));
        else {
            setSortKey(key);
            setSortDir('asc');
        }
        setPage(1);
    }

    function changePageSize(next) {
        setPageSize(next);
        setPage(1);
        setMenuId('');
    }

    return (
        <section className="rounded-2xl border border-[#E6EDF5] bg-white p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900">Delivery</h1>
                    <p className="mt-1 text-sm text-slate-500">Inventory deliveries.</p>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => {
                            setEditing(null);
                            setReadOnly(false);
                            setOpen(true);
                        }}
                        className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#7C3AED] px-4 text-sm font-semibold text-white hover:bg-[#6D28D9]"
                    >
                        <Plus className="h-4 w-4" />
                        Add DO
                    </button>
                    <div className="relative" ref={bellRef}>
                        <button
                            type="button"
                            aria-label="Delivery notifications"
                            aria-expanded={bellOpen}
                            onClick={() => setBellOpen((current) => !current)}
                            className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-[#E6EDF5] bg-white text-slate-600 hover:bg-slate-50"
                        >
                            <Bell className="h-4 w-4" />
                            {notices.length + officerHeld.length ? (
                                <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[calc(10px*var(--erp-ui))] font-bold text-white">
                                    {notices.length + officerHeld.length}
                                </span>
                            ) : null}
                        </button>
                        {bellOpen ? (
                            <div className="absolute right-0 z-30 mt-2 w-80 overflow-hidden rounded-xl border border-[#E6EDF5] bg-white shadow-xl">
                                <p className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">Delivery notifications</p>
                                {notices.length + officerHeld.length === 0 ? (
                                    <p className="px-4 py-6 text-sm text-slate-500">No delivery notifications.</p>
                                ) : (
                                    <ul className="max-h-80 overflow-y-auto">
                                        {notices.map((row) => (
                                            <li key={`${row.notice}-${row.id}`} className="border-b border-slate-100 px-4 py-3 last:border-b-0">
                                                <button
                                                    type="button"
                                                    onClick={() => openNotice(row)}
                                                    className="block w-full text-left"
                                                >
                                                    <p className="text-sm font-semibold text-slate-800">{row.deliveryNo}</p>
                                                    <p className="mt-0.5 text-sm text-slate-600">
                                                        {row.notice === 'draft'
                                                            ? 'This delivery is still a draft.'
                                                            : row.editPending
                                                                ? `${row.editSubmittedBy || 'Someone'} edited this delivery.`
                                                                : `${row.customerName || 'A customer'} delivery is waiting.`}
                                                    </p>
                                                </button>
                                            </li>
                                        ))}
                                        {officerHeld.map((row) => (
                                            <li key={row.id} className="border-b border-slate-100 last:border-b-0">
                                                <button
                                                    type="button"
                                                    onClick={() => openHeld(row)}
                                                    className="block w-full px-4 py-3 text-left"
                                                >
                                                    <p className="text-sm font-semibold text-slate-800">{row.title || 'Delivery'}</p>
                                                    <p className="mt-0.5 text-sm text-slate-600">
                                                        {[row.detail, row.requestedByName].filter(Boolean).join(' · ') || 'Waiting for the purchase officer.'}
                                                    </p>
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                        ) : null}
                    </div>
                </div>
            </div>

            <label className="relative mt-4 block max-w-md">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                    value={query}
                    onChange={(event) => {
                        setQuery(event.target.value);
                        setPage(1);
                    }}
                    placeholder="Search DO no, customer, project, date, status, item..."
                    aria-label="Search deliveries"
                    className="h-10 w-full rounded-xl border border-[#E6EDF5] bg-white pl-9 pr-3 text-sm text-slate-700 outline-none placeholder:text-slate-400 focus:border-[#7C3AED]"
                />
            </label>
            {error ? <p className="mt-4 text-sm text-red-600">{error}</p> : null}
            {savedNote ? <p className="mt-4 text-sm text-emerald-700">{savedNote}</p> : null}

            {waiting.length ? (
                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                    {waiting.length} delivery {waiting.length === 1 ? 'change is' : 'changes are'} waiting for your approval.
                </div>
            ) : null}

            <div className="mt-5 overflow-x-auto">
                <table className="min-w-full text-left text-[calc(13px*var(--erp-ui))] font-normal text-slate-600">
                    <thead>
                        <tr className="border-b border-slate-100 bg-slate-50 text-slate-500">
                            {DELIVERY_COLUMNS.map((column) => (
                                <SortHeading
                                    key={column.label}
                                    label={column.label}
                                    columnKey={column.key}
                                    sortKey={sortKey}
                                    sortDir={sortDir}
                                    onSort={toggleSort}
                                    align={column.align}
                                />
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {loading ? (
                            <tr>
                                <td colSpan={10} className="px-4 py-10 text-center text-slate-500">Loading delivery orders...</td>
                            </tr>
                        ) : rows.length === 0 ? (
                            <tr>
                                <td colSpan={10} className="px-4 py-10 text-center text-slate-500">No delivery orders yet.</td>
                            </tr>
                        ) : pageRows.length === 0 ? (
                            <tr>
                                <td colSpan={10} className="px-4 py-10 text-center text-slate-500">No deliveries match this search.</td>
                            </tr>
                        ) : pageRows.map((row) => (
                            <tr
                                key={row.id}
                                onClick={() => {
                                    setHeldReview(null);
                                    setDecideRow(purchasingOfficer && !deliveryIsDelivered(row) && (row.status === 'Submitted' || row.editPending) ? row : null);
                                    setEditing(row.editPending ? deliveryForEdit(row) : row);
                                    setReadOnly(true);
                                    setOpen(true);
                                }}
                                className="cursor-pointer border-b border-slate-100 text-slate-700 hover:bg-slate-50"
                            >
                                <td className="whitespace-nowrap px-4 py-3.5">{row.deliveryNo}</td>
                                <td className="whitespace-nowrap px-4 py-3.5">{formatDoDate(row.doDate)}</td>
                                <td className="whitespace-nowrap px-4 py-3.5">{row.deliveryType}</td>
                                <td className="max-w-[220px] truncate px-4 py-3.5">{row.projectName || '—'}</td>
                                <td className="max-w-[220px] truncate px-4 py-3.5">
                                    {row.customerId ? (
                                        <button
                                            type="button"
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                router.push(`/CRM/Customer/${row.customerId}`);
                                            }}
                                            className="max-w-full truncate text-[#7C3AED] hover:underline"
                                        >
                                            {row.customerName || '—'}
                                        </button>
                                    ) : (row.customerName || '—')}
                                </td>
                                <td className="whitespace-nowrap px-4 py-3.5 text-right tabular-nums">{money(row.amount)}</td>
                                <td className="max-w-[180px] truncate px-4 py-3.5">{row.createdByName || '—'}</td>
                                <td className="max-w-[180px] truncate px-4 py-3.5">{row.contactPersonName || '—'}</td>
                                <td className="whitespace-nowrap px-4 py-3.5">
                                    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_CLASS[deliveryStatusLabel(row)] || STATUS_CLASS['Pending for delivery']}`}>
                                        {deliveryStatusLabel(row)}
                                    </span>
                                </td>
                                <td className="whitespace-nowrap px-4 py-3.5" onClick={(event) => event.stopPropagation()}>
                                    <div className="flex items-center gap-2">
                                        {purchasingOfficer && !deliveryIsDelivered(row) && (row.status === 'Submitted' || row.editPending) ? (
                                            <>
                                                <button
                                                    type="button"
                                                    disabled={decidingId === row.id}
                                                    onClick={() => decide(row, 'approve')}
                                                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#7C3AED] px-2.5 text-xs font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-40"
                                                >
                                                    <Check className="h-3.5 w-3.5" />
                                                    Approve
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={decidingId === row.id}
                                                    onClick={() => decide(row, 'reject')}
                                                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 px-2.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-40"
                                                >
                                                    <X className="h-3.5 w-3.5" />
                                                    Reject
                                                </button>
                                            </>
                                        ) : purchasingOfficer && deliveryIsDelivered(row) && row.editPending ? (
                                            <button
                                                type="button"
                                                disabled={decidingId === row.id}
                                                onClick={() => decide(row, 'reject')}
                                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 px-2.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-40"
                                            >
                                                <X className="h-3.5 w-3.5" />
                                                Reject edit
                                            </button>
                                        ) : null}
                                        <div className="relative" ref={menuId === row.id ? menuRef : null}>
                                            <button
                                                type="button"
                                                aria-label={`Actions for ${row.deliveryNo}`}
                                                onClick={(event) => {
                                                    const rect = event.currentTarget.getBoundingClientRect();
                                                    const openUp = rect.bottom + 96 > window.innerHeight;
                                                    setMenuPos({
                                                        top: openUp ? rect.top - 4 : rect.bottom + 4,
                                                        left: rect.right,
                                                        openUp,
                                                    });
                                                    setMenuId((current) => (current === row.id ? '' : row.id));
                                                }}
                                                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                                            >
                                                <MoreVertical className="h-4 w-4" />
                                            </button>
                                            {menuId === row.id && menuPos ? (
                                                <div
                                                    className="fixed z-50 w-52 overflow-hidden rounded-xl border border-[#E6EDF5] bg-white py-1 shadow-xl"
                                                    style={{
                                                        top: menuPos.top,
                                                        left: menuPos.left,
                                                        transform: menuPos.openUp ? 'translate(-100%, -100%)' : 'translateX(-100%)',
                                                    }}
                                                >
                                                    {deliveryIsDelivered(row) && !purchasingOfficer ? (
                                                        <p className="px-3 py-2 text-left text-xs leading-5 text-slate-400">
                                                            Delivered. Editing is locked.
                                                        </p>
                                                    ) : (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setEditing(deliveryForEdit(row));
                                                            setReadOnly(false);
                                                            setOpen(true);
                                                            setMenuId('');
                                                        }}
                                                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50"
                                                    >
                                                        <Pencil className="h-3.5 w-3.5" />
                                                        Edit
                                                    </button>
                                                    )}
                                                    {canDelete ? (
                                                    <button
                                                        type="button"
                                                        disabled={deletingId === row.id}
                                                        onClick={() => removeDelivery(row)}
                                                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-40"
                                                    >
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                        Delete
                                                    </button>
                                                    ) : null}
                                                </div>
                                            ) : null}
                                        </div>
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {sortedRows.length > 0 ? (
                <ListPager
                    from={from}
                    to={to}
                    total={sortedRows.length}
                    noun="deliveries"
                    page={currentPage}
                    pages={pageCount}
                    pageSize={pageSize}
                    onPageChange={(next) => {
                        setMenuId('');
                        setPage(next);
                    }}
                    onPageSizeChange={changePageSize}
                    disabled={loading}
                />
            ) : null}

            {open ? (
                <AddDeliveryModal
                    key={`${heldReview?.id || editing?.id || 'new-delivery'}-${readOnly ? 'view' : 'edit'}`}
                    delivery={editing}
                    readOnly={readOnly}
                    purchasingOfficer={purchasingOfficer}
                    approval={heldReview}
                    onDecide={decideRow ? (action) => decide(decideRow, action) : null}
                    onClose={() => {
                        setOpen(false);
                        setEditing(null);
                        setHeldReview(null);
                        setDecideRow(null);
                    }}
                    onSaved={(result) => {
                        setOpen(false);
                        setEditing(null);
                        setSavedNote(result?.pendingApproval
                            ? (result?.delivery
                                ? 'This edit was sent to the purchase officer for approval.'
                                : 'Sent to the purchase officer. It is saved after they approve.')
                            : '');
                        load();
                    }}
                />
            ) : null}
        </section>
    );
}
