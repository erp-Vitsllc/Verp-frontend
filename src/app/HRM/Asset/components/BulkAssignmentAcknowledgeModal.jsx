'use client';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import Link from 'next/link';
import { X, Loader2, Package, ListChecks, ExternalLink } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';

function apiErrorMessage(err, fallback = 'Something went wrong.') {
    if (!err) return fallback;
    if (typeof err === 'string') return err;
    return (
        err.message ||
        err.response?.data?.message ||
        err.originalError?.response?.data?.message ||
        fallback
    );
}

function isRequestAborted(err) {
    return (
        err?.code === 'ERR_CANCELED' ||
        err?.name === 'CanceledError' ||
        err?.name === 'AbortError'
    );
}

/**
 * Bulk-assign batch: assignee reviews assets in one notification.
 * Checked = Accept or Reject now; unchecked stay pending (bell remains until none left).
 */
export default function BulkAssignmentAcknowledgeModal({ isOpen, groupId, onClose, onSuccess }) {
    const { toast } = useToast();
    const toastRef = useRef(toast);
    toastRef.current = toast;
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    const [loading, setLoading] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [items, setItems] = useState([]);
    const [checked, setChecked] = useState(() => new Set());
    const [comments, setComments] = useState('');

    useEffect(() => {
        if (!isOpen || !groupId) {
            setItems([]);
            setChecked(new Set());
            setComments('');
            return;
        }

        let cancelled = false;
        const abort = new AbortController();
        setLoading(true);

        (async () => {
            try {
                const res = await axiosInstance.get(
                    `/AssetItem/bulk-assignment-pending/${encodeURIComponent(groupId)}`,
                    { signal: abort.signal },
                );
                const list = Array.isArray(res.data?.items) ? res.data.items : [];
                if (cancelled) return;
                setItems(list);
                setChecked(new Set(list.map((row) => String(row._id))));
            } catch (e) {
                if (cancelled || isRequestAborted(e)) return;

                const status = e?.response?.status ?? e?.originalError?.response?.status;
                const msg = apiErrorMessage(e, 'Could not load this batch.');

                if (status === 404) {
                    toastRef.current({
                        title: 'Batch already completed',
                        description: msg || 'There are no pending assets in this assignment link.',
                    });
                } else {
                    toastRef.current({
                        variant: 'destructive',
                        title: 'Batch unavailable',
                        description: msg,
                    });
                }
                setItems([]);
                setChecked(new Set());
                onCloseRef.current?.();
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();

        return () => {
            cancelled = true;
            abort.abort();
        };
    }, [isOpen, groupId]);

    const toggle = useCallback((id) => {
        const k = String(id);
        setChecked((prev) => {
            const next = new Set(prev);
            if (next.has(k)) next.delete(k);
            else next.add(k);
            return next;
        });
    }, []);

    const allIds = useMemo(() => items.map((row) => String(row._id)), [items]);
    const acceptedCount = useMemo(
        () => allIds.filter((id) => checked.has(id)).length,
        [allIds, checked],
    );
    const leavePendingCount = allIds.length - acceptedCount;

    const selectAll = useCallback(() => {
        setChecked(new Set(allIds));
    }, [allIds]);

    const clearSelection = useCallback(() => {
        setChecked(new Set());
    }, []);

    const assetDetailHref = useCallback((row) => {
        const id = String(row._id);
        const catName = String(row.categoryId?.name || '').toLowerCase();
        const isVehicle = catName.includes('vehicle');
        const base = isVehicle ? `/HRM/Asset/Vehicle/details/${id}` : `/HRM/Asset/details/${id}`;
        return `${base}?tab=document`;
    }, []);

    const submitAccept = async () => {
        if (!groupId || allIds.length === 0) return;
        const acceptedAssetIds = allIds.filter((id) => checked.has(id));
        if (acceptedAssetIds.length === 0) {
            toast({
                variant: 'destructive',
                title: 'Nothing selected',
                description: 'Tick the assets you want to accept. Unticked assets stay pending.',
            });
            return;
        }
        setSubmitting(true);
        try {
            const res = await axiosInstance.put('/AssetItem/bulk-assignment-respond', {
                groupId,
                acceptedAssetIds,
                rejectedAssetIds: [],
                comments: comments.trim() || undefined,
            });
            toast({
                title: 'Assignment updated',
                description: res.data?.message || 'Selected assets were accepted.',
            });
            onSuccess?.({ remainingPending: res.data?.remainingPending });
            onClose?.();
        } catch (e) {
            const msg = apiErrorMessage(e, 'Try again.');
            toastRef.current({
                variant: 'destructive',
                title: 'Could not submit',
                description: msg,
            });
        } finally {
            setSubmitting(false);
        }
    };

    const submitReject = async () => {
        if (!groupId || allIds.length === 0) return;
        const rejectedAssetIds = allIds.filter((id) => checked.has(id));
        if (rejectedAssetIds.length === 0) {
            toast({
                variant: 'destructive',
                title: 'Nothing selected',
                description: 'Tick the assets you want to reject. Unticked assets stay pending.',
            });
            return;
        }
        setSubmitting(true);
        try {
            const res = await axiosInstance.put('/AssetItem/bulk-assignment-respond', {
                groupId,
                acceptedAssetIds: [],
                rejectedAssetIds,
                comments: comments.trim() || undefined,
            });
            toast({
                title: 'Assignment updated',
                description: res.data?.message || 'Selected assets were rejected.',
            });
            onSuccess?.({ remainingPending: res.data?.remainingPending });
            onClose?.();
        } catch (e) {
            const msg = apiErrorMessage(e, 'Try again.');
            toastRef.current({
                variant: 'destructive',
                title: 'Could not submit',
                description: msg,
            });
        } finally {
            setSubmitting(false);
        }
    };

    if (!isOpen || !groupId) return null;

    return (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-white rounded-[24px] shadow-2xl w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden border border-slate-200">
                <div className="flex items-center justify-between gap-3 p-5 border-b border-slate-100 bg-gradient-to-r from-sky-50/90 to-white">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-2xl bg-sky-100 flex items-center justify-center text-sky-800 border border-sky-200 shrink-0">
                            <ListChecks size={22} />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-lg font-black text-slate-900 tracking-tight">Bulk assignment</h2>
                            <p className="text-[calc(11px*var(--erp-ui))] font-semibold text-slate-500 uppercase tracking-wider">
                                Tick assets, then Accept or Reject. Unticked assets stay pending.
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={submitting}
                        className="p-2 rounded-xl text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors shrink-0 disabled:opacity-50"
                    >
                        <X size={22} />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto p-5 space-y-3">
                    {loading ? (
                        <div className="flex flex-col items-center justify-center py-16 gap-3 text-slate-500">
                            <Loader2 className="animate-spin" size={32} />
                            <span className="text-sm font-semibold">Loading assets…</span>
                        </div>
                    ) : items.length === 0 ? (
                        <div className="text-center py-12 text-slate-400 text-sm font-semibold">No pending items in this batch.</div>
                    ) : (
                        <>
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <p className="text-xs font-semibold text-slate-500">
                                    {acceptedCount} selected
                                    {leavePendingCount > 0 ? ` · ${leavePendingCount} stay pending if you act now` : ''}
                                </p>
                                <div className="flex gap-2">
                                    <button
                                        type="button"
                                        onClick={selectAll}
                                        disabled={submitting}
                                        className="text-[calc(11px*var(--erp-ui))] font-bold uppercase tracking-wider text-sky-700 hover:text-sky-900 disabled:opacity-50"
                                    >
                                        Select all
                                    </button>
                                    <button
                                        type="button"
                                        onClick={clearSelection}
                                        disabled={submitting}
                                        className="text-[calc(11px*var(--erp-ui))] font-bold uppercase tracking-wider text-slate-500 hover:text-slate-800 disabled:opacity-50"
                                    >
                                        Clear
                                    </button>
                                </div>
                            </div>
                            {items.map((row) => {
                                const id = String(row._id);
                                const isOn = checked.has(id);
                                const cat = row.categoryId?.name || '—';
                                const by = row.assignedBy
                                    ? `${row.assignedBy.firstName || ''} ${row.assignedBy.lastName || ''}`.trim() ||
                                      row.assignedBy.employeeId ||
                                      '—'
                                    : '—';
                                return (
                                    <label
                                        key={id}
                                        className={`flex items-start gap-3 rounded-2xl border p-4 cursor-pointer transition-colors ${
                                            isOn ? 'border-sky-200 bg-sky-50/40' : 'border-slate-200 bg-slate-50/50 opacity-90'
                                        }`}
                                    >
                                        <input
                                            type="checkbox"
                                            className="mt-1 h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                                            checked={isOn}
                                            onChange={() => toggle(id)}
                                        />
                                        <div className="min-w-0 flex-1 space-y-1">
                                            <div className="flex items-start justify-between gap-2 flex-wrap">
                                                <div className="flex items-center gap-2 flex-wrap min-w-0">
                                                    <Package size={16} className="text-slate-400 shrink-0" />
                                                    <span className="font-bold text-slate-900 text-sm">{row.name || 'Asset'}</span>
                                                    <span className="text-xs font-mono text-slate-500">{row.assetId}</span>
                                                </div>
                                                <Link
                                                    href={assetDetailHref(row)}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-flex items-center gap-1 shrink-0 text-[calc(11px*var(--erp-ui))] font-bold text-sky-700 hover:text-sky-900 hover:underline"
                                                    onClick={(e) => e.stopPropagation()}
                                                    onMouseDown={(e) => e.stopPropagation()}
                                                >
                                                    View asset
                                                    <ExternalLink size={12} className="opacity-80" />
                                                </Link>
                                            </div>
                                            <div className="text-[calc(11px*var(--erp-ui))] text-slate-600">
                                                <span className="font-semibold">{cat}</span>
                                                <span className="mx-1 text-slate-300">·</span>
                                                <span>From {by}</span>
                                                {row.assignmentType ? (
                                                    <>
                                                        <span className="mx-1 text-slate-300">·</span>
                                                        <span>{row.assignmentType}</span>
                                                    </>
                                                ) : null}
                                            </div>
                                            {!isOn ? (
                                                <p className="text-[calc(10px*var(--erp-ui))] font-semibold text-amber-800 uppercase tracking-wide pt-1">
                                                    Stays pending (not selected)
                                                </p>
                                            ) : (
                                                <p className="text-[calc(10px*var(--erp-ui))] font-semibold text-sky-800 uppercase tracking-wide pt-1">
                                                    Selected for Accept / Reject
                                                </p>
                                            )}
                                        </div>
                                    </label>
                                );
                            })}
                        </>
                    )}
                </div>

                {!loading && items.length > 0 ? (
                    <div className="p-5 border-t border-slate-100 space-y-3 bg-white">
                        <div>
                            <label className="block text-[calc(10px*var(--erp-ui))] font-bold text-slate-500 uppercase tracking-widest mb-1">
                                Comment (optional)
                            </label>
                            <textarea
                                value={comments}
                                onChange={(e) => setComments(e.target.value)}
                                rows={2}
                                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                                placeholder="Optional note for accepted assets"
                            />
                        </div>
                        <div className="flex justify-end gap-2 flex-wrap">
                            <button
                                type="button"
                                onClick={onClose}
                                disabled={submitting}
                                className="px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-widest text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={submitReject}
                                disabled={submitting || acceptedCount === 0}
                                className="px-5 py-2.5 rounded-xl text-xs font-bold uppercase tracking-widest text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 shadow-lg shadow-rose-100"
                            >
                                {submitting
                                    ? 'Saving…'
                                    : leavePendingCount > 0
                                      ? `Reject ${acceptedCount} selected`
                                      : `Reject all (${acceptedCount})`}
                            </button>
                            <button
                                type="button"
                                onClick={submitAccept}
                                disabled={submitting || acceptedCount === 0}
                                className="px-5 py-2.5 rounded-xl text-xs font-bold uppercase tracking-widest text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 shadow-lg shadow-sky-100"
                            >
                                {submitting
                                    ? 'Saving…'
                                    : leavePendingCount > 0
                                      ? `Accept ${acceptedCount} selected`
                                      : `Accept all (${acceptedCount})`}
                            </button>
                        </div>
                    </div>
                ) : null}
            </div>
        </div>
    );
}
