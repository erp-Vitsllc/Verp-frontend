'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowDown, ArrowUp, ArrowUpDown, Bell, Check, Download, MoreVertical, Receipt, Search, X } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import NotificationInboxModal from '@/components/notifications/NotificationInboxModal';
import { mapDashboardNotificationToRow } from '@/utils/notificationInboxPresentation';
import AddStockModal from '../item-master/AddStockModal';
import { useInventoryAccess } from '../item-master/itemMasterAccess';
import { approveStockEntry, rejectStockEntry } from '../item-master/itemMasterApi';
import { announceInventoryBellCountsRefresh } from '../inventoryBellCounts';
import ListPager from '../ListPager';
import { pageWindow, slicePage } from '../listPageSize';
import { billsApiMessage, deleteInventoryBill, listInventoryBills } from './billsApi';

function formatPurchaseDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!match) return '';
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function shown(value) {
    const text = String(value || '').trim();
    return text || 'N/A';
}

function statusClass(status) {
    const value = String(status || '').toLowerCase();
    if (value === 'draft' || value === 'pending' || value.startsWith('pending with')) return 'bg-amber-50 text-amber-700';
    if (value === 'approved' || value === 'completed') return 'bg-emerald-50 text-emerald-700';
    return 'bg-slate-100 text-slate-600';
}

const COLUMNS = [
    { key: 'createdAt', label: 'Created Date' },
    { key: 'billNo', label: 'Bill No' },
    { key: 'vendorName', label: 'Vendor Name' },
    { key: 'paymentTerms', label: 'Payment Terms' },
    { key: 'purchaseDate', label: 'Purchase Date' },
    { key: 'lpoNo', label: 'LPO No' },
    { key: 'attachment', label: 'View' },
    { key: 'status', label: 'Status' },
    { key: '', label: 'Action' },
];

function addedStamp(bill) {
    const created = Date.parse(bill?.createdAt || '');
    if (Number.isFinite(created) && created > 0) return created;
    const id = String(bill?.id || '');
    if (/^[a-f\d]{24}$/i.test(id)) return parseInt(id.slice(0, 8), 16) * 1000;
    return 0;
}

function formatCreatedDate(bill) {
    const stamp = addedStamp(bill);
    if (!stamp) return '';
    return new Date(stamp).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function billSortValue(bill, key) {
    if (key === 'createdAt') return addedStamp(bill);
    if (key === 'attachment') return bill.attachment?.name || '';
    return bill[key] || '';
}

function billSearchText(bill) {
    const lines = Array.isArray(bill?.lines) ? bill.lines : [];
    const parts = [
        formatCreatedDate(bill),
        bill?.billNo,
        bill?.vendorName,
        bill?.paymentTerms,
        formatPurchaseDate(bill?.purchaseDate),
        bill?.purchaseDate,
        bill?.lpoNo,
        bill?.attachment?.name,
        bill?.status,
        bill?.purchaseType,
        bill?.value,
        bill?.submittedByName,
        ...lines.flatMap((line) => [
            line?.itemName,
            line?.description,
            line?.quantity,
            line?.unitPrice,
            line?.total,
        ]),
    ];
    return parts
        .map((part) => String(part ?? '').trim())
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
}

function billMatches(bill, query) {
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) return true;
    return billSearchText(bill).includes(needle);
}

function SortHeading({ label, columnKey, sortKey, sortDir, onSort }) {
    if (!columnKey) {
        return <th className="whitespace-nowrap px-4 py-3 font-medium">{label}</th>;
    }
    const active = sortKey === columnKey;
    const Icon = active ? (sortDir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
    return (
        <th className="whitespace-nowrap px-4 py-3 font-medium">
            <button
                type="button"
                onClick={() => onSort(columnKey)}
                className="inline-flex items-center gap-1 hover:text-slate-800"
            >
                {label}
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-slate-700' : 'text-slate-300'}`} />
            </button>
        </th>
    );
}

export default function BillsBoard() {
    const { toast } = useToast();
    const router = useRouter();
    const searchParams = useSearchParams();
    const openedBill = useRef('');
    const access = useInventoryAccess();
    const canAddBill = access.canCreateItem || access.canEditItem;
    const [canManage, setCanManage] = useState(false);
    const [isPurchaseOfficer, setIsPurchaseOfficer] = useState(false);
    const [decidingId, setDecidingId] = useState('');
    const [rows, setRows] = useState([]);
    const [notices, setNotices] = useState([]);
    const [showNotifications, setShowNotifications] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [editEntryId, setEditEntryId] = useState('');
    const [viewEntryId, setViewEntryId] = useState('');
    const [addOpen, setAddOpen] = useState(false);
    const [menuId, setMenuId] = useState('');
    const [menuPos, setMenuPos] = useState(null);
    const [deletingId, setDeletingId] = useState('');
    const [query, setQuery] = useState('');
    const [sortKey, setSortKey] = useState('createdAt');
    const [sortDir, setSortDir] = useState('desc');
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState('10');
    const menuRef = useRef(null);

    const load = useCallback(() => {
        setLoading(true);
        return listInventoryBills()
            .then((data) => {
                setRows(Array.isArray(data?.bills) ? data.bills : []);
                setNotices(Array.isArray(data?.myDrafts) ? data.myDrafts : []);
                setCanManage(Boolean(data?.isManagement));
                setIsPurchaseOfficer(Boolean(data?.isPurchaseOfficer));
                setError('');
                announceInventoryBellCountsRefresh();
            })
            .catch((loadError) => {
                setRows([]);
                setNotices([]);
                setIsPurchaseOfficer(false);
                setError(billsApiMessage(loadError, 'Could not load bills.'));
            })
            .finally(() => setLoading(false));
    }, []);

    useEffect(() => {
        load();
    }, [load]);

    useEffect(() => {
        if (!menuId) return undefined;
        const close = (event) => {
            if (!menuRef.current?.contains(event.target)) setMenuId('');
        };
        document.addEventListener('mousedown', close);
        return () => document.removeEventListener('mousedown', close);
    }, [menuId]);

    useEffect(() => {
        const billId = searchParams.get('bill') || '';
        if (!billId || openedBill.current === billId) return;
        openedBill.current = billId;
        setViewEntryId('');
        setAddOpen(false);
        setEditEntryId(billId);
    }, [searchParams]);

    const removeBill = async (bill) => {
        if (bill.deleteDisabled || deletingId) return;
        const label = bill.billNo || 'this bill';
        const warning = bill.isDraft || bill.status === 'Draft'
            ? `Delete draft bill ${label}?`
            : bill.awaitingApproval && !bill.stockApplied
                ? `Delete ${label}? This bill is still waiting for approval.`
                : bill.stockApplied
                    ? `Delete approved bill ${label}? Stock added by this bill will be removed, and management will be notified.`
                    : `Delete bill ${label}? Management will be notified.`;
        if (!window.confirm(warning)) return;
        setDeletingId(bill.id);
        setMenuId('');
        try {
            await deleteInventoryBill(bill.id);
            toast({
                title: 'Bill deleted',
                description: bill.isDraft || bill.status === 'Draft'
                    ? 'The draft was removed.'
                    : bill.stockApplied
                        ? 'The bill was removed and its stock was taken off the items.'
                        : 'The bill was removed.',
            });
            await load();
        } catch (deleteError) {
            toast({
                title: 'Could not delete',
                description: billsApiMessage(deleteError, 'Could not delete this bill.'),
                variant: 'destructive',
            });
        } finally {
            setDeletingId('');
        }
    };

    const canEditBill = canAddBill || canManage || isPurchaseOfficer;
    const waitingBills = isPurchaseOfficer ? rows.filter((bill) => bill.awaitingApproval) : [];

    const decideEdit = async (bill, action) => {
        const label = bill.billNo || 'this bill';
        const editing = Boolean(bill.editPending);
        if (action === 'reject' && !window.confirm(editing
            ? `Reject the edit to ${label}? The bill stays as it is.`
            : `Reject ${label}? This bill will not be added.`)) return;
        setDecidingId(bill.id);
        setMenuId('');
        try {
            if (action === 'approve') await approveStockEntry(bill.id);
            else await rejectStockEntry(bill.id);
            toast({
                title: action === 'approve' ? 'Bill approved' : 'Bill rejected',
                description: action === 'approve'
                    ? (editing ? 'The bill was updated.' : 'The bill was added.')
                    : (editing ? 'The current bill was kept.' : 'The bill was not added.'),
            });
            await load();
        } catch (decideError) {
            toast({
                title: action === 'approve' ? 'Could not approve' : 'Could not reject',
                description: billsApiMessage(decideError, 'Could not update this bill.'),
                variant: 'destructive',
            });
        } finally {
            setDecidingId('');
        }
    };

    const bellItems = useMemo(() => {
        const drafts = notices.map((notice) => ({
            id: notice.id,
            billNo: notice.billNo,
            message: notice.message,
            updatedAt: notice.updatedAt,
        }));
        const approvals = waitingBills.map((bill) => ({
            id: bill.id,
            billNo: bill.billNo,
            message: bill.editPending
                ? `${bill.editSubmittedBy || 'Someone'} edited this bill and it is waiting for your approval.`
                : `${bill.submittedByName || 'Someone'} submitted this bill and it is waiting for your approval.`,
            updatedAt: bill.updatedAt,
        }));
        const seen = new Set();
        return [...approvals, ...drafts].filter((item) => {
            if (!item.id || seen.has(item.id)) return false;
            seen.add(item.id);
            return true;
        });
    }, [notices, waitingBills]);

    const notificationRows = useMemo(
        () => bellItems.map((notice, index) => mapDashboardNotificationToRow({
            id: notice.id,
            requestType: 'Inventory Bill Draft',
            type: 'Inventory Bill Draft',
            extra1: notice.billNo || 'Stock bill',
            extra2: notice.message,
            subjectName: 'Bills',
            status: 'Pending',
            requestedDate: notice.createdAt || notice.updatedAt || null,
            createdAt: notice.createdAt || null,
        }, index)),
        [bellItems],
    );

    const viewedBill = viewEntryId ? rows.find((bill) => bill.id === viewEntryId) : null;
    const filteredRows = useMemo(
        () => rows.filter((bill) => billMatches(bill, query)),
        [rows, query],
    );
    const sortedRows = useMemo(() => {
        const indexed = filteredRows.map((bill, index) => ({ bill, index }));
        if (!sortKey) {
            return [...indexed].sort((left, right) => addedStamp(right.bill) - addedStamp(left.bill));
        }
        const factor = sortDir === 'desc' ? -1 : 1;
        return [...indexed].sort((left, right) => {
            const a = billSortValue(left.bill, sortKey);
            const b = billSortValue(right.bill, sortKey);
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
            <div className="flex items-start justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900">Bills</h1>
                    <p className="mt-1 text-sm text-slate-500">Each bill is listed once.</p>
                </div>
                <div className="flex items-center gap-2">
                    {canAddBill ? (
                        <button
                            type="button"
                            onClick={() => {
                                setEditEntryId('');
                                setAddOpen(true);
                            }}
                            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-blue-600 px-3 text-sm font-semibold text-white hover:bg-blue-700"
                        >
                            <Receipt size={15} />
                            Add Bill
                        </button>
                    ) : null}
                    <button
                        type="button"
                        aria-label="Bill notifications"
                        aria-expanded={showNotifications}
                        onClick={() => setShowNotifications(true)}
                        className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-[#E6EDF5] bg-white text-slate-600 hover:bg-slate-50"
                    >
                        <Bell size={18} />
                        {bellItems.length ? (
                            <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[calc(10px*var(--erp-ui))] font-bold text-white">
                                {bellItems.length > 99 ? '99+' : bellItems.length}
                            </span>
                        ) : null}
                    </button>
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
                    placeholder="Search bill no, vendor, date, LPO, status, item..."
                    aria-label="Search bills"
                    className="h-10 w-full rounded-xl border border-[#E6EDF5] bg-white pl-9 pr-3 text-sm text-slate-700 outline-none placeholder:text-slate-400 focus:border-blue-500"
                />
            </label>
            {error ? <p className="mt-4 text-sm text-red-600">{error}</p> : null}
            {waitingBills.length ? (
                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                    {waitingBills.length} {waitingBills.length === 1 ? 'bill is' : 'bills are'} waiting for your approval.
                </div>
            ) : null}
            <div className="mt-5 overflow-x-auto">
                <table className="min-w-full text-left text-[calc(13px*var(--erp-ui))] font-normal text-slate-600">
                    <thead>
                        <tr className="border-b border-slate-100 bg-slate-50 text-slate-500">
                            {COLUMNS.map((column) => (
                                <SortHeading
                                    key={column.label}
                                    label={column.label}
                                    columnKey={column.key}
                                    sortKey={sortKey}
                                    sortDir={sortDir}
                                    onSort={toggleSort}
                                />
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {loading ? (
                            <tr>
                                <td colSpan={COLUMNS.length} className="px-4 py-10 text-center text-slate-500">Loading bills...</td>
                            </tr>
                        ) : rows.length === 0 ? (
                            <tr>
                                <td colSpan={COLUMNS.length} className="px-4 py-10 text-center text-slate-500">No bills yet.</td>
                            </tr>
                        ) : pageRows.length === 0 ? (
                            <tr>
                                <td colSpan={COLUMNS.length} className="px-4 py-10 text-center text-slate-500">No bills match this search.</td>
                            </tr>
                        ) : pageRows.map(({ bill }) => (
                            <tr
                                key={bill.id}
                                onClick={() => {
                                    setMenuId('');
                                    setEditEntryId('');
                                    setAddOpen(false);
                                    setViewEntryId(bill.id);
                                }}
                                className="cursor-pointer border-b border-slate-100 text-slate-700 hover:bg-slate-50"
                            >
                                <td className="whitespace-nowrap px-4 py-3.5">{shown(formatCreatedDate(bill))}</td>
                                <td className="whitespace-nowrap px-4 py-3.5">{shown(bill.billNo)}</td>
                                <td className="max-w-[220px] px-4 py-3.5 align-top">
                                    {bill.vendorId ? (
                                        <button
                                            type="button"
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                router.push(`/inventory/vendor-management/${bill.vendorId}`);
                                            }}
                                            className="whitespace-normal break-words text-left text-indigo-600 hover:underline"
                                        >
                                            {shown(bill.vendorName)}
                                        </button>
                                    ) : <span className="whitespace-normal break-words">{shown(bill.vendorName)}</span>}
                                </td>
                                <td className="max-w-[180px] truncate px-4 py-3.5">{shown(bill.paymentTerms)}</td>
                                <td className="whitespace-nowrap px-4 py-3.5">{shown(formatPurchaseDate(bill.purchaseDate))}</td>
                                <td className="whitespace-nowrap px-4 py-3.5">{shown(bill.lpoNo)}</td>
                                <td className="whitespace-nowrap px-4 py-3.5">
                                    {bill.attachment?.url ? (
                                        <a
                                            href={bill.attachment.url}
                                            target="_blank"
                                            rel="noreferrer"
                                            onClick={(event) => event.stopPropagation()}
                                            title="View attachment"
                                            aria-label="View attachment"
                                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-indigo-600 hover:bg-indigo-50"
                                        >
                                            <Download className="h-4 w-4" />
                                        </a>
                                    ) : 'N/A'}
                                </td>
                                <td className="max-w-[240px] px-4 py-3.5">
                                    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${statusClass(bill.status)}`}>
                                        {shown(bill.status)}
                                    </span>
                                </td>
                                <td className="whitespace-nowrap px-4 py-3.5" onClick={(event) => event.stopPropagation()}>
                                    <div className="flex items-center gap-2">
                                    {isPurchaseOfficer && bill.awaitingApproval ? (
                                        <>
                                            <button
                                                type="button"
                                                disabled={decidingId === bill.id}
                                                onClick={() => decideEdit(bill, 'approve')}
                                                className="inline-flex h-8 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                                            >
                                                <Check size={14} />
                                                Approve
                                            </button>
                                            <button
                                                type="button"
                                                disabled={decidingId === bill.id}
                                                onClick={() => decideEdit(bill, 'reject')}
                                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 px-2.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-40"
                                            >
                                                <X size={14} />
                                                Reject
                                            </button>
                                        </>
                                    ) : null}
                                    <div className="relative" ref={menuId === bill.id ? menuRef : null}>
                                        <button
                                            type="button"
                                            aria-label={`Actions for ${bill.billNo || 'bill'}`}
                                            aria-expanded={menuId === bill.id}
                                            onClick={(event) => {
                                                const rect = event.currentTarget.getBoundingClientRect();
                                                const openUp = rect.bottom + 96 > window.innerHeight;
                                                setMenuPos({
                                                    top: openUp ? rect.top - 4 : rect.bottom + 4,
                                                    left: rect.right,
                                                    openUp,
                                                });
                                                setMenuId((current) => (current === bill.id ? '' : bill.id));
                                            }}
                                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                                         >
                                            <MoreVertical size={16} />
                                        </button>
                                        {menuId === bill.id && menuPos ? (
                                            <div
                                                className="fixed z-50 w-36 overflow-hidden rounded-xl border border-[#E6EDF5] bg-white py-1 shadow-xl"
                                                style={{
                                                    top: menuPos.top,
                                                    left: menuPos.left,
                                                    transform: menuPos.openUp ? 'translate(-100%, -100%)' : 'translateX(-100%)',
                                                }}
                                            >
                                                {canEditBill ? (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setViewEntryId('');
                                                        setEditEntryId(bill.id);
                                                        setMenuId('');
                                                    }}
                                                    className="block w-full px-3 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50"
                                                >
                                                    Edit
                                                </button>
                                                ) : null}
                                                <button
                                                    type="button"
                                                    disabled={bill.deleteDisabled || deletingId === bill.id}
                                                    title={bill.deleteDisabled ? bill.deleteReason : undefined}
                                                    onClick={() => removeBill(bill)}
                                                    className="block w-full px-3 py-2 text-left text-sm font-medium text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
                                                >
                                                    Delete
                                                </button>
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
                    noun="bills"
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
            {addOpen ? (
                <AddStockModal
                    onClose={() => {
                        setAddOpen(false);
                        load();
                    }}
                    onSaved={() => {
                        setAddOpen(false);
                        load();
                    }}
                />
            ) : null}
            {viewEntryId ? (
                <AddStockModal
                    key={`view-${viewEntryId}`}
                    editEntryId={viewEntryId}
                    viewOnly
                    vendorName={viewedBill?.vendorName || ''}
                    paymentTermsLabel={viewedBill?.paymentTerms || ''}
                    billStatus={viewedBill?.status || ''}
                    onClose={() => setViewEntryId('')}
                />
            ) : null}
            <NotificationInboxModal
                isOpen={showNotifications}
                onClose={() => setShowNotifications(false)}
                title="Bill notifications"
                subtitle={isPurchaseOfficer
                    ? 'Bills waiting for your approval, and drafts you saved.'
                    : 'Bills you saved as a draft.'}
                items={notificationRows}
                loading={loading && bellItems.length === 0}
                emptyMessage="No bill notifications."
                getItemHref={(item) => (item?.id ? `/inventory/bills?bill=${item.id}` : '')}
                onItemClick={(item) => {
                    if (!item?.id) return;
                    setViewEntryId('');
                    setAddOpen(false);
                    setEditEntryId(item.id);
                    setShowNotifications(false);
                }}
            />
            {editEntryId ? (
                <AddStockModal
                    key={editEntryId}
                    editEntryId={editEntryId}
                    allowEdit={canEditBill}
                    onClose={() => {
                        setEditEntryId('');
                        load();
                    }}
                    onSaved={load}
                />
            ) : null}
        </section>
    );
}
