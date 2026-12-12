'use client';

import { useState } from 'react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { normalizeMongoId, parseVehicleServiceRemark } from './vehicleServiceUtils';

function workflowStageFor(asset, service) {
    const remark = parseVehicleServiceRemark(service) || {};
    const serviceId = normalizeMongoId(service?._id);
    const wf = asset?.activeServiceWorkflow || {};
    if (serviceId && normalizeMongoId(wf.serviceRecordId) === serviceId && wf.stage) {
        return String(wf.stage).toLowerCase();
    }
    return String(remark.workflowStage || '').toLowerCase();
}

/** Shown only while a non-admin initiate is waiting for the Admin Officer. */
export default function VehicleServiceAdminOfficerGateCard({
    asset,
    service,
    canAct = true,
    onUpdated,
    className = '',
}) {
    const { toast } = useToast();
    const [loading, setLoading] = useState('');
    const remark = parseVehicleServiceRemark(service) || {};
    const stage = workflowStageFor(asset, service);
    const otherParty =
        remark.hrApprovalNotRequired === true ||
        remark.accountsApprovalNotRequired === true ||
        String(remark.accidentOwnerType || '').trim().toLowerCase() === 'thirdparty';

    if (remark.serviceFlow !== 'sequential' || stage !== 'pending_admin_officer' || otherParty) {
        return null;
    }

    const vehicleId = normalizeMongoId(asset?._id);
    const serviceId = normalizeMongoId(service?._id);

    const respond = async (action) => {
        if (!vehicleId || !serviceId) return;
        setLoading(action);
        try {
            const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
                action,
                serviceRecordId: serviceId,
                comment: action === 'reject' ? 'Returned to the person who initiated this service' : undefined,
            });
            toast({
                title: action === 'approve' ? 'Sent on' : 'Returned',
                description: data?.message || 'Workflow updated.',
            });
            onUpdated?.(data?.asset);
        } catch (err) {
            toast({
                variant: 'destructive',
                title: 'Could not update',
                description: err?.response?.data?.message || 'Try again.',
            });
        } finally {
            setLoading('');
        }
    };

    return (
        <div className={`mb-4 rounded-xl border border-blue-200 bg-white p-4 shadow-sm ${className}`}>
            <p className="text-sm font-semibold text-slate-800">Admin Officer review</p>
            <p className="mt-1 text-xs text-slate-500">
                This request was started by someone else. The Admin Officer reviews it, then it goes to the next step.
            </p>
            {canAct ? (
                <div className="mt-3 flex flex-wrap gap-2">
                    <button
                        type="button"
                        disabled={Boolean(loading)}
                        onClick={() => respond('approve')}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                        {loading === 'approve' ? 'Sending…' : 'Accept and send on'}
                    </button>
                    <button
                        type="button"
                        disabled={Boolean(loading)}
                        onClick={() => respond('reject')}
                        className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
                    >
                        {loading === 'reject' ? 'Returning…' : 'Reject'}
                    </button>
                </div>
            ) : (
                <p className="mt-3 text-xs font-medium text-blue-700">Waiting for the Admin Officer.</p>
            )}
        </div>
    );
}
