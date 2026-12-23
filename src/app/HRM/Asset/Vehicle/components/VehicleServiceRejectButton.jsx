'use client';

import { useState } from 'react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { buildVehicleDetailPath } from '@/utils/assetNotificationRouting';
import { serviceRejectionSummary } from '../utils/vehicleServiceResend';

const dangerClass =
    'inline-flex min-w-[120px] items-center justify-center rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-bold text-red-700 hover:bg-red-100 disabled:opacity-50';

export function VehicleServiceReturnNote({ remark }) {
    const rejected = serviceRejectionSummary(remark);
    if (!rejected) return null;
    return (
        <div className="mb-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
            <p>Status: {rejected.status}</p>
            {rejected.by ? <p>{rejected.cancelled ? 'Cancelled by' : 'Rejected by'}: {rejected.by}</p> : null}
            {rejected.at ? <p>{rejected.cancelled ? 'Cancelled date' : 'Rejection date'}: {rejected.at}</p> : null}
            {rejected.reason ? <p>Reason: {rejected.reason}</p> : null}
        </div>
    );
}

export function VehicleServiceRejectButton({
    vehicleId,
    serviceId,
    rejectFrom,
    onUpdated,
    disabled = false,
    className = '',
    label = 'Reject',
    icon = null,
}) {
    const { toast } = useToast();
    const [open, setOpen] = useState(false);
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);

    const close = () => {
        if (busy) return;
        setOpen(false);
        setReason('');
    };

    const submit = async () => {
        const text = reason.trim();
        if (!text) {
            toast({
                variant: 'destructive',
                title: 'Reason required',
                description: 'Write why this step is being sent back.',
            });
            return;
        }
        if (!vehicleId || !serviceId) return;
        setBusy(true);
        try {
            const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
                action: 'reject',
                comment: text,
                serviceRecordId: serviceId,
                rejectFrom,
            });
            toast({
                title: label === 'Cancel' ? 'Cancelled' : 'Sent back',
                description: data?.message || 'Returned to the previous step.',
            });
            setOpen(false);
            setReason('');
            onUpdated?.(data?.asset);
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Could not reject',
                description: error?.response?.data?.message || 'Try again.',
            });
        } finally {
            setBusy(false);
        }
    };

    return (
        <>
            <button
                type="button"
                disabled={disabled || busy}
                onClick={() => setOpen(true)}
                className={className || dangerClass}
            >
                {busy ? 'Sending…' : (
                    <>
                        {icon}
                        {label}
                    </>
                )}
            </button>
            {open ? (
                <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 p-4">
                    <div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-xl">
                        <p className="text-base font-semibold text-slate-900">
                            {label === 'Cancel' ? 'Cancel Vehicle Service' : 'Reject Request'}
                        </p>
                        <p className="mt-2 text-sm font-normal text-slate-500">
                            {label === 'Cancel'
                                ? 'Cancelling this request will close the associated Task Manager task and notify the original requester.'
                                : 'The same task goes back to the officer who must correct it.'}
                        </p>
                        <label className="mt-4 block text-sm font-normal text-slate-800">
                            {label === 'Cancel' ? 'Cancellation Reason' : 'Rejection Reason'} <span className="text-red-500">*</span>
                            <textarea
                                className="mt-2 min-h-24 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800 outline-none placeholder:text-slate-400"
                                value={reason}
                                onChange={(event) => setReason(event.target.value)}
                                placeholder={label === 'Cancel' ? 'Enter the reason for cancellation...' : 'Enter the reason for rejection...'}
                                autoFocus
                            />
                        </label>
                        <div className="mt-4 flex justify-end gap-2">
                            <button
                                type="button"
                                disabled={busy}
                                onClick={close}
                                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-normal text-slate-700"
                            >
                                Go Back
                            </button>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => void submit()}
                                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
                            >
                                {busy ? 'Saving...' : label === 'Cancel' ? 'Confirm Cancellation' : 'Confirm Rejection'}
                            </button>
                        </div>
                    </div>
                </div>
            ) : null}
        </>
    );
}

export function VehicleServiceDeleteButton({ vehicleId, serviceId, disabled = false, className = '' }) {
    const { toast } = useToast();
    const [busy, setBusy] = useState(false);

    const remove = async () => {
        if (!vehicleId || !serviceId || busy) return;
        if (!window.confirm('Delete this service from the vehicle?')) return;
        setBusy(true);
        try {
            await axiosInstance.delete(`/AssetItem/${vehicleId}/service/${serviceId}`);
            toast({ title: 'Service deleted', description: 'The service row was removed.' });
            window.location.assign(buildVehicleDetailPath(vehicleId, { tab: 'service' }));
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Could not delete',
                description: error?.response?.data?.message || 'Try again.',
            });
            setBusy(false);
        }
    };

    return (
        <button
            type="button"
            disabled={disabled || busy}
            onClick={() => void remove()}
            className={
                className ||
                'min-w-[120px] rounded-lg border border-red-200 bg-white px-4 py-2.5 text-sm font-bold text-red-700 hover:bg-red-50 disabled:opacity-50'
            }
        >
            {busy ? 'Deleting…' : 'Delete'}
        </button>
    );
}
