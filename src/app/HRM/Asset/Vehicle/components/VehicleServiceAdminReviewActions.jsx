'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { serviceRemarkObject, serviceWorkflowStage } from '../utils/vehicleServiceFlowStep';
import { adminForwardButtonLabel, serviceResubmitsToAccounts } from '../utils/vehicleServiceResend';
import { VehicleServiceReturnNote } from './VehicleServiceRejectButton';

function findService(asset, serviceId) {
    const rows = Array.isArray(asset?.services) ? asset.services : [];
    return rows.find((row) => String(row?._id || row?.id || '') === String(serviceId)) || null;
}

function adminReviewOpen(stage, pending) {
    const current = String(stage || '').toLowerCase();
    if (current && !['pending_admin_officer', 'admin', 'pending', 'draft'].includes(current)) return false;
    if (pending) return true;
    return !current || current === 'pending_admin_officer' || current === 'admin' || current === 'pending';
}

function waitingWithHr(stage) {
    return String(stage || '').toLowerCase() === 'pending_hr';
}

function ReasonModal({ title, subtitle, warning, reason, setReason, busy, onClose, onConfirm, confirmLabel, reasonLabel, reasonPlaceholder }) {
    if (typeof document === 'undefined') return null;
    return createPortal(
        <div
            className="fixed inset-0 z-[220] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            onClick={() => { if (!busy) onClose(); }}
        >
            <div
                className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-6 py-4">
                    <div className="flex min-w-0 items-start gap-3">
                        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
                            <AlertTriangle size={18} />
                        </span>
                        <div className="min-w-0">
                            <h3 className="text-base font-semibold text-slate-900">{title}</h3>
                            {subtitle ? <p className="mt-1 text-sm font-normal text-slate-500">{subtitle}</p> : null}
                        </div>
                    </div>
                    <button type="button" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-50 hover:text-slate-700" onClick={onClose} disabled={busy} aria-label="Close">
                        <X size={18} />
                    </button>
                </div>
                <div className="px-6 py-5">
                    {warning ? <p className="text-sm font-normal leading-6 text-slate-600">{warning}</p> : null}
                    <label className="mt-4 block text-sm font-medium text-slate-800">
                        {reasonLabel} <span className="text-red-500">*</span>
                        <textarea
                            className="mt-2 min-h-28 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800 outline-none placeholder:text-slate-400 focus:border-slate-400"
                            value={reason}
                            onChange={(event) => setReason(event.target.value)}
                            placeholder={reasonPlaceholder}
                            autoFocus
                        />
                    </label>
                    <div className="mt-5 flex justify-end gap-2">
                        <button type="button" className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50" onClick={onClose} disabled={busy}>
                            Go Back
                        </button>
                        <button
                            type="button"
                            disabled={busy}
                            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
                            onClick={onConfirm}
                        >
                            {busy ? 'Saving...' : confirmLabel}
                        </button>
                    </div>
                </div>
            </div>
        </div>,
        document.body,
    );
}

/**
 * Same Vehicle Admin Review actions as Oil Service:
 * Cancel Service, Save Draft, Send to HR, then Recall / HR Submitted.
 */
export default function VehicleServiceAdminReviewActions({
    vehicleId,
    serviceId,
    asset,
    service,
    workflowStage = '',
    canAdmin = false,
    canEdit = false,
    pending = false,
    formComplete = false,
    busy = false,
    serviceType = '',
    submitMode = 'shop',
    onSaveDraft,
    onBeforeSend,
    onUpdated,
    showOverrideSave = false,
    onOverrideSave,
    sendRef = null,
}) {
    const { toast } = useToast();
    const remark = serviceRemarkObject(service);
    const stage = String(workflowStage || serviceWorkflowStage(asset, service) || '').toLowerCase();
    const cancelled = String(remark.requestStatus || '').toLowerCase() === 'cancelled' || stage === 'rejected';
    const reviewOpen = !cancelled && adminReviewOpen(stage, pending);
    const withHr = !cancelled && waitingWithHr(stage);
    const submittedLabel = stage === 'pending_accounts' || stage === 'accounts' ? 'Accounts Submitted' : 'HR Submitted';
    const [acting, setActing] = useState(false);
    const [cancelOpen, setCancelOpen] = useState(false);
    const [reason, setReason] = useState('');
    const locked = busy || acting;
    const serviceNo = String(service?.serviceReqNo || service?.serviceNumber || '').trim();
    const vehicleName = String(asset?.name || asset?.assetId || '').trim();
    const typeLabel = serviceType === 'Tire Change' ? 'Tyre Change' : serviceType;
    const subtitle = [serviceNo, vehicleName, typeLabel].filter(Boolean).join(' | ');

    const finish = (data, title) => {
        toast({ title, description: data?.message || 'Saved.' });
        if (typeof onUpdated === 'function') onUpdated(data?.asset || data || null);
    };

    const fail = (error, title) => {
        toast({
            variant: 'destructive',
            title,
            description: error?.response?.data?.message || error?.message || 'Try again.',
        });
    };

    const loadLive = async () => {
        const { data } = await axiosInstance.get(`/AssetItem/detail/${vehicleId}`, {
            params: { serviceId },
        });
        const live = findService(data, serviceId) || service;
        return { asset: data, service: live, stage: serviceWorkflowStage(data, live) };
    };

    const sendToHr = async () => {
        if (locked || !reviewOpen) return;
        if (!formComplete) {
            toast({
                variant: 'destructive',
                title: 'Admin review is incomplete',
                description: 'Complete the required fields before sending this request.',
            });
            return;
        }
        setActing(true);
        try {
            if (typeof onBeforeSend === 'function') {
                const saved = await onBeforeSend();
                if (saved === false) return;
            }
            let live = await loadLive();
            const stillPending = ['draft', 'pending'].includes(String(serviceRemarkObject(live.service).requestStatus || '').toLowerCase());
            if (submitMode === 'shop' && stillPending) {
                const submitted = await axiosInstance.post(`/AssetItem/${vehicleId}/service/${serviceId}/submit-request`);
                live = {
                    asset: submitted.data?.asset || live.asset,
                    service: submitted.data?.service || live.service,
                    stage: serviceWorkflowStage(submitted.data?.asset || live.asset, submitted.data?.service || live.service),
                };
                live = await loadLive();
            }
            const current = String(live.stage || '').toLowerCase();
            const liveResubmitToAccounts = serviceResubmitsToAccounts(serviceRemarkObject(live.service));
            if (canAdmin && (current === 'pending_admin_officer' || current === 'admin' || !current)) {
                const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
                    action: 'approve',
                    serviceRecordId: serviceId,
                    comment: liveResubmitToAccounts
                        ? 'Vehicle Admin Review submitted to Accounts'
                        : 'Vehicle Admin Review submitted to HR',
                });
                finish(data, liveResubmitToAccounts ? 'Sent to Accounts' : 'Sent to HR');
                return;
            }
            if (current === 'pending_accounts' || current === 'accounts') {
                live = await loadLive();
                finish({ asset: live.asset, message: 'Accounts was emailed and will see this in the vehicle inbox.' }, 'Sent to Accounts');
                return;
            }
            if (current === 'pending_hr') {
                live = await loadLive();
                finish({ asset: live.asset, message: 'HR was emailed and will see this in the vehicle inbox.' }, 'Sent to HR');
                return;
            }
            finish(
                { asset: live.asset, message: 'The Vehicle Admin Officer was emailed to review this request before HR.' },
                'Sent for review',
            );
        } catch (error) {
            fail(error, 'Could not send this request');
        } finally {
            setActing(false);
        }
    };

    const confirmCancel = async () => {
        const text = String(reason || '').trim();
        if (!text) {
            toast({ variant: 'destructive', title: 'A reason is required', description: 'Write the reason before continuing.' });
            return;
        }
        setActing(true);
        try {
            const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
                action: 'reject',
                serviceRecordId: serviceId,
                comment: text,
                rejectFrom: 'admin',
            });
            setCancelOpen(false);
            setReason('');
            finish(data, 'Service cancelled');
        } catch (error) {
            fail(error, 'Could not cancel the service');
        } finally {
            setActing(false);
        }
    };

    useEffect(() => {
        if (!sendRef) return undefined;
        sendRef.current = () => void sendToHr();
        return () => {
            sendRef.current = null;
        };
    });

    const recallFromHr = async () => {
        setActing(true);
        try {
            const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
                action: 'recall',
                serviceRecordId: serviceId,
            });
            finish(data, 'Recalled to Admin');
        } catch (error) {
            fail(error, 'Could not recall the request');
        } finally {
            setActing(false);
        }
    };

    if (cancelled) return null;

    const showReviewButtons = reviewOpen && (canAdmin || (pending && canEdit));
    const showCancel = reviewOpen && (canAdmin || (pending && canEdit));

    return (
        <div className="mt-4 border-t border-slate-100 pt-4">
            {remark.awaitingResend && remark.workflowReturnNote ? <VehicleServiceReturnNote remark={remark} /> : null}
            <div className="flex flex-wrap items-center justify-end gap-3">
                {showReviewButtons ? (
                    <>
                        {showCancel ? (
                            <button
                                type="button"
                                className="mr-auto text-sm font-normal text-red-500 disabled:opacity-60"
                                disabled={locked}
                                onClick={() => {
                                    setReason('');
                                    setCancelOpen(true);
                                }}
                            >
                                Cancel Service
                            </button>
                        ) : null}
                        <button
                            type="button"
                            className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-normal text-slate-700 disabled:opacity-60"
                            disabled={locked}
                            onClick={() => onSaveDraft?.()}
                        >
                            Save Draft
                        </button>
                        <button
                            type="button"
                            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-normal text-white disabled:opacity-60"
                            disabled={locked || !formComplete}
                            onClick={() => void sendToHr()}
                        >
                            {adminForwardButtonLabel(remark)}
                        </button>
                    </>
                ) : withHr ? (
                    <>
                        {canEdit ? (
                            <button
                                type="button"
                                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-normal text-slate-700 disabled:opacity-60"
                                disabled={locked}
                                onClick={() => onSaveDraft?.()}
                            >
                                Save Draft
                            </button>
                        ) : null}
                        {canAdmin ? (
                            <button
                                type="button"
                                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-normal text-slate-700 disabled:opacity-60"
                                disabled={locked}
                                onClick={() => void recallFromHr()}
                            >
                                Recall
                            </button>
                        ) : null}
                        <button type="button" className="rounded-lg bg-slate-200 px-4 py-2 text-sm font-normal text-slate-500" disabled>
                            {submittedLabel}
                        </button>
                    </>
                ) : showOverrideSave ? (
                    <button
                        type="button"
                        className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-normal text-white disabled:opacity-60"
                        disabled={locked}
                        onClick={() => onOverrideSave?.()}
                    >
                        Save
                    </button>
                ) : canEdit && !reviewOpen ? (
                    <>
                        <button
                            type="button"
                            className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-normal text-slate-700 disabled:opacity-60"
                            disabled={locked}
                            onClick={() => onSaveDraft?.()}
                        >
                            Save Draft
                        </button>
                        <button type="button" className="rounded-lg bg-slate-200 px-4 py-2 text-sm font-normal text-slate-500" disabled>
                            {submittedLabel}
                        </button>
                    </>
                ) : reviewOpen ? (
                    <p className="text-sm font-normal text-slate-500">Waiting for the Vehicle Admin Officer.</p>
                ) : (
                    <button type="button" className="rounded-lg bg-slate-200 px-4 py-2 text-sm font-normal text-slate-500" disabled>
                        {submittedLabel}
                    </button>
                )}
            </div>
            {cancelOpen ? (
                <ReasonModal
                    title="Cancel Vehicle Service"
                    subtitle={subtitle}
                    warning="Cancelling this request will close the associated Task Manager task and notify the original requester."
                    reason={reason}
                    setReason={setReason}
                    busy={locked}
                    onClose={() => setCancelOpen(false)}
                    onConfirm={() => void confirmCancel()}
                    confirmLabel="Confirm Cancellation"
                    reasonLabel="Cancellation Reason"
                    reasonPlaceholder="Enter the reason for cancellation..."
                />
            ) : null}
        </div>
    );
}
