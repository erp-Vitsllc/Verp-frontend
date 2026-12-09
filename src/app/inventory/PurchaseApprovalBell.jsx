'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell } from 'lucide-react';
import NotificationInboxModal from '@/components/notifications/NotificationInboxModal';
import { mapDashboardNotificationToRow } from '@/utils/notificationInboxPresentation';
import { announceInventoryBellCountsRefresh } from './inventoryBellCounts';
import {
    PURCHASE_APPROVALS_CHANGED,
    approvePurchaseApproval,
    listPurchaseApprovals,
    purchaseApprovalMessage,
    rejectPurchaseApproval,
} from './purchaseApprovalApi';

export function purchaseRows(approvals, canDecide) {
    return (Array.isArray(approvals) ? approvals : []).map((entry) => ({
        id: String(entry.id),
        kind: entry.catalogRecord ? 'catalog' : 'purchase',
        catalogKind: entry.kind || '',
        record: entry.catalogRecord && typeof entry.catalogRecord === 'object' ? entry.catalogRecord : null,
        canDecide: Boolean(canDecide),
        path: entry.path || '',
        requestType: 'Purchase Approval',
        type: 'Purchase Approval',
        extra1: entry.title || entry.kindLabel || 'Approval',
        extra2: [entry.kindLabel, entry.detail, entry.requestedByName].filter(Boolean).join(' · '),
        subjectName: entry.requestedByName || '',
        status: 'Pending',
        requestedDate: entry.createdAt || null,
    }));
}

export function mapPurchaseRows(rows) {
    return rows.map((item, index) => {
        const row = mapDashboardNotificationToRow(item, index);
        row.title = item.extra1;
        row.category = item.extra2;
        row.status = 'Pending';
        row.kind = 'purchase';
        return row;
    });
}

export function PurchaseApprovalReview({ id, scope = 'inventory', onDone, beforeApprove, disabled = false }) {
    const [rejecting, setRejecting] = useState(false);
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    async function approve() {
        setBusy(true);
        setError('');
        try {
            if (beforeApprove) {
                const ready = await beforeApprove();
                if (ready === false) {
                    setBusy(false);
                    return;
                }
            }
            await approvePurchaseApproval(id, scope);
            onDone?.();
        } catch (actionError) {
            setError(purchaseApprovalMessage(actionError, 'Could not approve this.'));
            setBusy(false);
        }
    }

    async function reject() {
        const text = reason.trim();
        if (!text) {
            setError('A reject reason is required.');
            return;
        }
        setBusy(true);
        setError('');
        try {
            await rejectPurchaseApproval(id, text, scope);
            onDone?.();
        } catch (actionError) {
            setError(purchaseApprovalMessage(actionError, 'Could not reject this.'));
            setBusy(false);
        }
    }

    if (rejecting) {
        return (
            <>
                {error ? <p className="mr-auto text-xs text-red-600">{error}</p> : null}
                <input
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    placeholder="Reject reason"
                    className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 px-2 text-sm text-slate-700"
                />
                <button
                    type="button"
                    disabled={busy || disabled}
                    onClick={reject}
                    className="inline-flex h-9 items-center rounded-lg bg-red-600 px-3 text-sm font-semibold text-white disabled:opacity-50"
                >
                    Reject
                </button>
                <button
                    type="button"
                    disabled={busy || disabled}
                    onClick={() => {
                        setRejecting(false);
                        setError('');
                    }}
                    className="inline-flex h-9 items-center rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-600"
                >
                    Cancel
                </button>
            </>
        );
    }

    return (
        <>
            {error ? <p className="mr-auto text-xs text-red-600">{error}</p> : null}
            <button
                type="button"
                disabled={busy || disabled}
                onClick={approve}
                className="inline-flex h-9 items-center rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white disabled:opacity-50"
            >
                Approve
            </button>
            <button
                type="button"
                disabled={busy || disabled}
                onClick={() => setRejecting(true)}
                className="inline-flex h-9 items-center rounded-lg border border-red-200 px-4 text-sm font-semibold text-red-600 disabled:opacity-50"
            >
                Reject
            </button>
        </>
    );
}

export function PurchaseApprovalActions({ id, scope = 'inventory', onDone }) {
    const [rejecting, setRejecting] = useState(false);
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    async function approve() {
        setBusy(true);
        setError('');
        try {
            await approvePurchaseApproval(id, scope);
            onDone?.();
        } catch (actionError) {
            setError(purchaseApprovalMessage(actionError, 'Could not approve this.'));
            setBusy(false);
        }
    }

    async function reject() {
        const text = reason.trim();
        if (!text) {
            setError('A reject reason is required.');
            return;
        }
        setBusy(true);
        setError('');
        try {
            await rejectPurchaseApproval(id, text, scope);
            onDone?.();
        } catch (actionError) {
            setError(purchaseApprovalMessage(actionError, 'Could not reject this.'));
            setBusy(false);
        }
    }

    return (
        <div className="border-t border-slate-100 px-4 py-3" onClick={(event) => event.stopPropagation()}>
            {error ? <p className="mb-2 text-xs text-red-600">{error}</p> : null}
            {rejecting ? (
                <div className="flex flex-wrap items-center gap-2">
                    <input
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        placeholder="Reject reason"
                        className="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 px-2 text-xs text-slate-700"
                    />
                    <button
                        type="button"
                        disabled={busy}
                        onClick={reject}
                        className="inline-flex h-8 items-center rounded-lg bg-red-600 px-2.5 text-xs font-semibold text-white disabled:opacity-50"
                    >
                        Reject
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                            setRejecting(false);
                            setError('');
                        }}
                        className="inline-flex h-8 items-center rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-600"
                    >
                        Cancel
                    </button>
                </div>
            ) : (
                <div className="flex gap-2">
                    <button
                        type="button"
                        disabled={busy}
                        onClick={approve}
                        className="inline-flex h-8 items-center rounded-lg bg-blue-600 px-2.5 text-xs font-semibold text-white disabled:opacity-50"
                    >
                        Approve
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => setRejecting(true)}
                        className="inline-flex h-8 items-center rounded-lg border border-red-200 px-2.5 text-xs font-semibold text-red-600 disabled:opacity-50"
                    >
                        Reject
                    </button>
                </div>
            )}
        </div>
    );
}

export default function PurchaseApprovalBell({
    kinds,
    title,
    scope = 'inventory',
    parentId = '',
    buttonClassName = 'relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-slate-600 hover:bg-slate-50',
}) {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [rows, setRows] = useState([]);
    const [canDecide, setCanDecide] = useState(false);
    const kindKey = kinds.join(',');

    const load = useCallback(() => {
        if (!localStorage.getItem('token')) return undefined;
        let cancelled = false;
        listPurchaseApprovals(kinds, { scope, parentId })
            .then((result) => {
                if (cancelled) return;
                setCanDecide(Boolean(result?.viewerCanDecide));
                setRows(result?.isPurchaseOfficer && Array.isArray(result?.approvals) ? result.approvals : []);
                announceInventoryBellCountsRefresh();
            })
            .catch(() => {
                if (!cancelled) setRows([]);
            });
        return () => {
            cancelled = true;
        };
    }, [kindKey, parentId, scope]);

    useEffect(() => load(), [load]);

    useEffect(() => {
        const refresh = () => load();
        window.addEventListener(PURCHASE_APPROVALS_CHANGED, refresh);
        return () => window.removeEventListener(PURCHASE_APPROVALS_CHANGED, refresh);
    }, [load]);

    const items = useMemo(() => mapPurchaseRows(purchaseRows(rows, canDecide)), [canDecide, rows]);

    return (
        <>
            <button
                type="button"
                aria-label={title}
                aria-expanded={open}
                title="Approvals"
                onClick={() => setOpen(true)}
                className={buttonClassName}
            >
                <Bell size={18} />
                {items.length ? (
                    <span className="absolute -right-1.5 -top-1.5 z-10 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[calc(10px*var(--erp-ui))] font-bold text-white ring-2 ring-white">
                        {items.length > 99 ? '99+' : items.length}
                    </span>
                ) : null}
            </button>
            <NotificationInboxModal
                isOpen={open}
                onClose={() => setOpen(false)}
                title={title}
                subtitle="Approvals waiting on this page."
                items={items}
                emptyMessage="No approvals."
                getItemHref={(item) => item?.raw?.path || item?.path || ''}
                onItemClick={(raw) => {
                    setOpen(false);
                    const path = raw?.path || '';
                    if (path) router.push(path);
                }}
            />
        </>
    );
}
