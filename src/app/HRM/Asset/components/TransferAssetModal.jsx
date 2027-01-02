'use client';

import { useState, useEffect, useMemo } from 'react';
import { X, ArrowRightLeft, Package, CalendarClock, PackageX, Upload, FileText } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { MAX_ASSET_LEAVE_DAYS } from '@/utils/assetStatusHelpers';
import { ERP_ATTACHMENT_ACCEPT, validateErpUploadFile } from '@/utils/uploadFileTypes';
import AssetBulkListPreview, {
    ASSET_BULK_MORE_THRESHOLD,
} from './AssetBulkListPreview';
import BulkAssetCheckboxList from './BulkAssetCheckboxList';
import { fetchHolderAssignedTools } from '../utils/fetchHolderAssignedTools';

export default function TransferAssetModal({
    isOpen,
    onClose,
    asset,
    onUpdate,
    isAssetController = false,
    isAssignedUser = false,
    /** Prefill Leave | End of Services when opened from Return menu. */
    initialActionOption = 'Leave',
    /**
     * When opened from profile bulk selection: eligible asset objects for this holder.
     * Skips "fetch other assignee assets". Checkboxes start from initialSelectedAssetIds.
     */
    presetAssets = null,
    /** Asset ids checked by default. Falls back to every preset asset when omitted. */
    initialSelectedAssetIds = null,
    /** Force starting mode when opening (profile bulk → 'bulk'). */
    initialTransferMode = 'individual',
    /** Hide Individual/Bulk toggle (profile already selected the set). */
    hideModeToggle = false,
    /** Lock action tiles to initialActionOption only. */
    lockActionOption = false,
}) {
    const [transferMode, setTransferMode] = useState('individual');
    const [actionOption, setActionOption] = useState('Leave');
    const [leaveDuration, setLeaveDuration] = useState('');
    const [requestDescription, setRequestDescription] = useState('');
    const [requestAttachment, setRequestAttachment] = useState(null);

    const [otherAssets, setOtherAssets] = useState([]);
    const [selectedAssetIds, setSelectedAssetIds] = useState([]);
    const [loadingAssets, setLoadingAssets] = useState(false);

    const [submitting, setSubmitting] = useState(false);
    const [confirmTransfer, setConfirmTransfer] = useState(false);
    const { toast } = useToast();

    const hasPreset = Array.isArray(presetAssets) && presetAssets.length > 0;
    const primaryAsset = asset || (hasPreset ? presetAssets[0] : null);
    const carriedSelectedIds = Array.isArray(initialSelectedAssetIds)
        ? initialSelectedAssetIds.map(String).filter(Boolean)
        : [];

    const bulkChecklistAssets = useMemo(() => {
        if (hasPreset) return presetAssets.filter(Boolean);
        if (!primaryAsset?._id) return [];
        return [primaryAsset, ...otherAssets];
    }, [hasPreset, presetAssets, primaryAsset, otherAssets]);

    const allBulkAssetIds = useMemo(
        () => bulkChecklistAssets.map((a) => a._id || a.id).filter(Boolean),
        [bulkChecklistAssets],
    );

    const selectedAssetObjects = useMemo(() => {
        const map = new Map();
        bulkChecklistAssets.forEach((a) => {
            const id = a?._id || a?.id;
            if (id) map.set(String(id), a);
        });
        return selectedAssetIds.map((id) => map.get(String(id))).filter(Boolean);
    }, [bulkChecklistAssets, selectedAssetIds]);

    const resolveInitialSelectedIds = (poolIds) => {
        const pool = new Set((poolIds || []).map(String));
        if (carriedSelectedIds.length > 0) {
            const matched = carriedSelectedIds.filter((id) => pool.has(String(id)));
            if (matched.length > 0) return matched;
        }
        if (hasPreset) return poolIds;
        return primaryAsset?._id ? [primaryAsset._id] : [];
    };

    const calculateBusinessExpiryMidnight = (days) => {
        const start = new Date();
        const target = new Date(start);
        let remaining = Number(days);

        while (remaining > 0) {
            target.setDate(target.getDate() + 1);
            if (target.getDay() !== 0) remaining -= 1;
        }

        const expiry = new Date(target);
        const hasTimePortion =
            expiry.getHours() !== 0 ||
            expiry.getMinutes() !== 0 ||
            expiry.getSeconds() !== 0 ||
            expiry.getMilliseconds() !== 0;
        if (hasTimePortion) {
            expiry.setDate(expiry.getDate() + 1);
        }
        expiry.setHours(0, 0, 0, 0);
        return expiry;
    };

    useEffect(() => {
        if (!isOpen) return;

        const initial =
            initialActionOption === 'End of Services' || !isAssetController ? 'End of Services' : 'Leave';
        setActionOption(initial);
        setLeaveDuration('');
        setRequestDescription('');
        setRequestAttachment(null);
        setConfirmTransfer(false);

        if (hasPreset) {
            const ids = presetAssets.map((a) => a._id || a.id).filter(Boolean);
            const primaryId = primaryAsset?._id || primaryAsset?.id;
            setOtherAssets(
                presetAssets.filter((a) => String(a._id || a.id) !== String(primaryId)),
            );
            const initial = resolveInitialSelectedIds(ids);
            setSelectedAssetIds(initial);
            setTransferMode(
                initial.length > 1 || ids.length > 1 || initialTransferMode === 'bulk'
                    ? 'bulk'
                    : 'individual',
            );
            setLoadingAssets(false);
            return;
        }

        const startBulk =
            initialTransferMode === 'bulk' || carriedSelectedIds.length > 1;
        setTransferMode(startBulk ? 'bulk' : 'individual');
        setSelectedAssetIds(
            carriedSelectedIds.length > 0
                ? carriedSelectedIds
                : asset
                    ? [asset._id]
                    : [],
        );
        setOtherAssets([]);

        if (asset?.assignedTo) {
            fetchOtherAssets(asset.assignedTo._id || asset.assignedTo);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, asset, initialActionOption, presetAssets, initialTransferMode, initialSelectedAssetIds]);

    useEffect(() => {
        if (hasPreset || !isOpen) return;
        if (transferMode === 'individual') {
            setSelectedAssetIds(asset ? [asset._id] : []);
            return;
        }
        if (transferMode !== 'bulk' || !asset) return;
        const poolIds = [asset._id, ...otherAssets.map((a) => a._id)].filter(Boolean);
        if (carriedSelectedIds.length > 0) {
            const pool = new Set(poolIds.map(String));
            const matched = carriedSelectedIds.filter((id) => pool.has(String(id)));
            setSelectedAssetIds(matched.length > 0 ? matched : [asset._id]);
            return;
        }
        if (otherAssets.length > 0) {
            setSelectedAssetIds(poolIds);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [transferMode, otherAssets.length, hasPreset, isOpen, initialSelectedAssetIds]);

    const fetchOtherAssets = async (employeeId) => {
        setLoadingAssets(true);
        try {
            const holderAssets = await fetchHolderAssignedTools(employeeId);
            setOtherAssets(
                holderAssets.filter((a) => String(a._id || a.id) !== String(asset._id)),
            );
        } catch (error) {
            // keep empty list
        } finally {
            setLoadingAssets(false);
        }
    };

    const handleTransfer = async () => {
        const assetsToTransfer =
            transferMode === 'individual'
                ? [primaryAsset._id]
                : selectedAssetIds;

        if (!assetsToTransfer.length) {
            return toast({
                variant: 'destructive',
                title: 'Error',
                description: 'Please select at least one asset',
            });
        }

        setSubmitting(true);
        try {
            const reasonText = requestDescription.trim()
                || (actionOption === 'Leave'
                    ? `Leave duration: ${leaveDuration} days`
                    : 'End of Services return requested');

            let res;
            if (assetsToTransfer.length > 1) {
                const payload = {
                    assetIds: assetsToTransfer,
                    actionType: actionOption,
                    reason: reasonText,
                    ...(requestAttachment ? { attachment: requestAttachment } : {}),
                };
                if (actionOption === 'Leave') {
                    payload.duration = parseInt(leaveDuration, 10);
                    payload.leaveDuration = parseInt(leaveDuration, 10);
                }
                res = await axiosInstance.put(`/AssetItem/bulk/request-action`, payload);
            } else {
                const id = assetsToTransfer[0];
                const payload = {
                    actionType: actionOption,
                    reason: reasonText,
                    ...(requestAttachment ? { attachment: requestAttachment } : {}),
                };
                if (actionOption === 'Leave') {
                    payload.duration = parseInt(leaveDuration, 10);
                    payload.leaveDuration = parseInt(leaveDuration, 10);
                }
                res = await axiosInstance.put(`/AssetItem/${id}/request-action`, payload);
            }

            const appliedDirectly = res?.data?.appliedDirectly === true;
            const msg =
                res?.data?.message ||
                (appliedDirectly
                    ? `${assetsToTransfer.length} asset${assetsToTransfer.length > 1 ? 's' : ''} placed On Leave.`
                    : `${actionOption === 'Leave' ? 'Annual Leave' : actionOption === 'End of Services' ? 'Employee End of Services' : actionOption} request sent to Asset Controller for ${assetsToTransfer.length} asset${assetsToTransfer.length > 1 ? 's' : ''}.`);
            toast({ title: 'Success', description: msg });

            if (onUpdate) onUpdate();
            onClose();
        } catch (error) {
            const errorMsg = error.response?.data?.message || 'Failed to submit request.';
            toast({ variant: 'destructive', title: 'Error', description: errorMsg });
        } finally {
            setSubmitting(false);
            setConfirmTransfer(false);
        }
    };

    if (!isOpen || !primaryAsset) return null;

    const acDirectLeave = actionOption === 'Leave' && isAssetController;
    const forwardTargetLabel = acDirectLeave
        ? null
        : isAssetController && !isAssignedUser && actionOption !== 'Leave'
            ? 'Asset Owner'
            : 'Asset Controller';
    const forwardButtonText = acDirectLeave
        ? 'Set On Leave'
        : `Forward to ${forwardTargetLabel}`;
    const assigneeName =
        primaryAsset?.assignedTo?.firstName ||
        primaryAsset?.assignedTo?.name ||
        'Unknown';

    const useCollapsedBulkPreview =
        transferMode === 'bulk' &&
        selectedAssetObjects.length >= ASSET_BULK_MORE_THRESHOLD;

    const bulkAccent = actionOption === 'Leave' ? 'amber' : 'rose';
    const modalTitle =
        actionOption === 'End of Services' ? 'Employee End of Services' : 'Annual Leave';

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-md animate-in fade-in duration-300">
            <div className="bg-white rounded-[32px] shadow-2xl w-full max-w-xl max-h-[90dvh] flex flex-col overflow-hidden border border-gray-100 animate-in zoom-in-95 duration-300">

                <div className="flex items-center justify-between p-6 border-b border-gray-50 bg-gray-50/50">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-indigo-50 flex items-center justify-center text-indigo-600 shadow-sm border border-indigo-100/50">
                            <ArrowRightLeft size={20} />
                        </div>
                        <div>
                            <h2 className="text-lg font-bold text-gray-900">{modalTitle}</h2>
                            <p className="text-[calc(11px*var(--erp-ui))] font-semibold text-gray-400 uppercase tracking-wider">
                                Current Assignee:{' '}
                                <span className="text-indigo-600 font-bold">{assigneeName}</span>
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={onClose}
                        className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-all"
                    >
                        <X size={20} />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-white">

                    {!hideModeToggle && (
                        <div className="flex p-1 bg-slate-100/80 rounded-2xl">
                            <button
                                type="button"
                                onClick={() => {
                                    setTransferMode('individual');
                                    setSelectedAssetIds([primaryAsset._id]);
                                }}
                                className={`flex-1 py-3 text-sm font-bold rounded-xl transition-all ${transferMode === 'individual' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                            >
                                single asset return
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setTransferMode('bulk');
                                    if (carriedSelectedIds.length > 0) {
                                        const pool = new Set(allBulkAssetIds.map(String));
                                        const matched = carriedSelectedIds.filter((id) =>
                                            pool.has(String(id)),
                                        );
                                        setSelectedAssetIds(
                                            matched.length > 0
                                                ? matched
                                                : primaryAsset?._id
                                                    ? [primaryAsset._id]
                                                    : [],
                                        );
                                    } else if (hasPreset) {
                                        setSelectedAssetIds(allBulkAssetIds);
                                    } else if (asset?.assignedTo && otherAssets.length > 0) {
                                        setSelectedAssetIds([
                                            asset._id,
                                            ...otherAssets.map((a) => a._id),
                                        ]);
                                    } else {
                                        setSelectedAssetIds([primaryAsset._id]);
                                    }
                                }}
                                className={`flex-1 py-3 text-sm font-bold rounded-xl transition-all ${transferMode === 'bulk' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                            >
                                bulk asset return
                            </button>
                        </div>
                    )}

                    {transferMode === 'individual' && (
                        <div className="bg-white border rounded-2xl p-4 flex items-center gap-4 shadow-sm relative overflow-hidden">
                            <div className="absolute top-0 left-0 w-1 h-full bg-indigo-500" />
                            <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100">
                                <Package size={24} />
                            </div>
                            <div>
                                <p className="text-sm font-bold text-slate-800">{primaryAsset?.name}</p>
                                <p className="text-[calc(11px*var(--erp-ui))] font-bold text-slate-400 font-mono mt-0.5">
                                    {primaryAsset?.assetId}
                                </p>
                            </div>
                        </div>
                    )}

                    {transferMode === 'bulk' && (
                        <div className="space-y-3 pt-2">
                            {useCollapsedBulkPreview ? (
                                <AssetBulkListPreview
                                    assets={selectedAssetObjects}
                                    title="Assets in this request"
                                    accent={bulkAccent}
                                />
                            ) : null}
                            <BulkAssetCheckboxList
                                assets={bulkChecklistAssets}
                                selectedIds={selectedAssetIds}
                                onChange={setSelectedAssetIds}
                                loading={loadingAssets}
                                title="Assigned assets"
                                emptyLabel="No assigned assets found"
                            />
                        </div>
                    )}

                    <div className="h-px bg-slate-100 w-full" />

                    <div className="space-y-3">
                        <label className="text-[calc(11px*var(--erp-ui))] font-black text-slate-500 uppercase tracking-widest pl-1">
                            Action Option
                        </label>
                        <div
                            className={`grid gap-3 ${
                                lockActionOption ? 'grid-cols-1' : 'grid-cols-2'
                            }`}
                        >
                            {isAssetController && (!lockActionOption || actionOption === 'Leave') && (
                                <button
                                    type="button"
                                    onClick={() => setActionOption('Leave')}
                                    className={`flex flex-col items-center justify-center p-4 border-2 rounded-2xl transition-all ${
                                        actionOption === 'Leave'
                                            ? 'border-amber-400 bg-amber-50 text-amber-700 shadow-sm'
                                            : 'border-slate-100 bg-white text-slate-400 hover:bg-slate-50 hover:text-slate-600'
                                    }`}
                                >
                                    <CalendarClock size={28} className="mb-2" />
                                    <span className="text-[calc(12px*var(--erp-ui))] font-bold uppercase tracking-wide">
                                        Annual Leave
                                    </span>
                                </button>
                            )}
                            {(!lockActionOption ||
                                actionOption === 'End of Services') && (
                                <button
                                    type="button"
                                    onClick={() => setActionOption('End of Services')}
                                    className={`flex flex-col items-center justify-center p-4 border-2 rounded-2xl transition-all ${
                                        actionOption === 'End of Services'
                                            ? 'border-rose-400 bg-rose-50 text-rose-700 shadow-sm'
                                            : 'border-slate-100 bg-white text-slate-400 hover:bg-slate-50 hover:text-slate-600'
                                    }`}
                                >
                                    <PackageX size={28} className="mb-2" />
                                    <span className="text-[calc(12px*var(--erp-ui))] font-bold uppercase tracking-wide">
                                        Employee End of Services
                                    </span>
                                </button>
                            )}
                        </div>
                    </div>

                    {actionOption === 'Leave' && (
                        <div className="space-y-2 animate-in fade-in slide-in-from-top-2">
                            <label className="text-[calc(11px*var(--erp-ui))] font-black text-amber-600 uppercase tracking-widest pl-1">
                                Duration (Days)
                            </label>
                            <input
                                type="number"
                                min="1"
                                max={MAX_ASSET_LEAVE_DAYS}
                                placeholder={`e.g. 30 (Max ${MAX_ASSET_LEAVE_DAYS})`}
                                value={leaveDuration}
                                onChange={(e) => setLeaveDuration(e.target.value)}
                                className="w-full px-4 py-3 bg-white border border-amber-200 rounded-xl text-sm font-bold text-slate-700 outline-none focus:border-amber-400 focus:ring-4 focus:ring-amber-400/10 transition-all placeholder:text-slate-300 placeholder:font-normal"
                            />
                        </div>
                    )}

                    <div className="space-y-2">
                        <label className="text-[calc(11px*var(--erp-ui))] font-black text-slate-500 uppercase tracking-widest pl-1">
                            Description <span className="text-rose-500">*</span>
                        </label>
                        <textarea
                            value={requestDescription}
                            onChange={(e) => setRequestDescription(e.target.value)}
                            rows={4}
                            placeholder={
                                actionOption === 'Leave'
                                    ? 'Describe why this asset is going on leave…'
                                    : 'Describe why this asset is being returned for End of Services…'
                            }
                            className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-700 outline-none focus:border-slate-400 focus:ring-4 focus:ring-slate-400/10 transition-all placeholder:text-slate-300 placeholder:font-normal resize-y min-h-[96px]"
                        />
                    </div>

                    <div className="space-y-2">
                        <label className="text-[calc(11px*var(--erp-ui))] font-black text-slate-500 uppercase tracking-widest pl-1">
                            Attachment (Optional)
                        </label>
                        <div className="relative group">
                            <input
                                type="file"
                                accept={ERP_ATTACHMENT_ACCEPT}
                                onChange={(e) => {
                                    const selectedFile = e.target.files?.[0];
                                    if (!selectedFile) return;
                                    const check = validateErpUploadFile(selectedFile);
                                    if (!check.ok) {
                                        toast({ variant: 'destructive', title: 'Invalid file', description: check.message });
                                        if (e.target) e.target.value = '';
                                        return;
                                    }
                                    const reader = new FileReader();
                                    reader.onloadend = () => setRequestAttachment(reader.result);
                                    reader.readAsDataURL(selectedFile);
                                }}
                                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                            />
                            <div className="w-full flex items-center gap-4 px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm group-hover:border-slate-300">
                                <div className="w-10 h-10 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-400">
                                    <Upload size={18} />
                                </div>
                                <div className="flex-1 min-w-0">
                                    {requestAttachment ? (
                                        <p className="font-bold text-slate-700 truncate flex items-center gap-2">
                                            <FileText size={14} className="text-emerald-600 shrink-0" />
                                            File selected
                                        </p>
                                    ) : (
                                        <div>
                                            <p className="font-bold text-slate-600">Click or drag file to upload</p>
                                            <p className="text-[calc(10px*var(--erp-ui))] font-bold text-slate-400 uppercase tracking-wider mt-0.5">
                                                PDF (max 5 MB) or JPEG (max 2 MB)
                                            </p>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="p-6 bg-slate-50/50 border-t border-slate-100 flex gap-4">
                    <button
                        type="button"
                        onClick={onClose}
                        className="flex-1 px-4 py-3.5 bg-white border border-slate-200 rounded-xl text-[calc(11px*var(--erp-ui))] font-black uppercase tracking-widest text-slate-500 hover:bg-slate-50 transition-all"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            if (!requestDescription.trim()) {
                                return toast({
                                    variant: 'destructive',
                                    title: 'Description required',
                                    description: 'Please enter a description for this request.',
                                });
                            }
                            if (actionOption === 'Leave') {
                                const duration = parseInt(leaveDuration, 10);
                                if (
                                    !duration ||
                                    duration < 1 ||
                                    duration > MAX_ASSET_LEAVE_DAYS
                                ) {
                                    return toast({
                                        variant: 'destructive',
                                        title: 'Error',
                                        description: `Please specify a valid leave duration (between 1 and ${MAX_ASSET_LEAVE_DAYS} days)`,
                                    });
                                }
                            }
                            setConfirmTransfer(true);
                        }}
                        className={`flex-[2] flex justify-center items-center gap-2 px-4 py-3.5 rounded-xl text-[calc(11px*var(--erp-ui))] font-black uppercase tracking-widest text-white shadow-lg transition-all ${actionOption === 'Leave'
                                ? 'bg-amber-500 hover:bg-amber-600 shadow-amber-200'
                                : 'bg-rose-500 hover:bg-rose-600 shadow-rose-200'
                            }`}
                    >
                        {forwardButtonText}
                    </button>
                </div>
            </div>

            <AlertDialog open={confirmTransfer} onOpenChange={setConfirmTransfer}>
                <AlertDialogContent className="bg-white rounded-[24px]">
                    <AlertDialogHeader>
                        <AlertDialogTitle className="text-xl font-bold">
                            Confirm Action
                        </AlertDialogTitle>
                        <AlertDialogDescription className="text-sm text-gray-500 flex flex-col gap-2">
                            <span>
                                Request{' '}
                                <span className="font-bold text-gray-900">{modalTitle}</span> for
                                <span className="font-bold text-gray-900">
                                    {' '}
                                    {transferMode === 'bulk'
                                        ? `${selectedAssetIds.length} asset(s)`
                                        : `"${primaryAsset?.name}"`}
                                </span>
                                ?{' '}
                                {acDirectLeave
                                    ? 'This will set the status to "On Leave" now. No further approval is required.'
                                    : `This will notify the ${forwardTargetLabel} to update the status to ${
                                        actionOption === 'Leave' ? '"On Leave"' : '"Unassigned"'
                                    }.`}
                            </span>
                            {actionOption === 'Leave' &&
                                leaveDuration &&
                                parseInt(leaveDuration, 10) > 0 &&
                                parseInt(leaveDuration, 10) <= MAX_ASSET_LEAVE_DAYS && (
                                    <span className="text-amber-600 font-medium">
                                        Your expiration will be{' '}
                                        {calculateBusinessExpiryMidnight(
                                            parseInt(leaveDuration, 10),
                                        ).toLocaleString()}
                                        .
                                    </span>
                                )}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="gap-2">
                        <AlertDialogCancel className="rounded-xl border-gray-100 font-bold uppercase text-[calc(10px*var(--erp-ui))] tracking-widest">
                            Cancel
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={(e) => {
                                e.preventDefault();
                                handleTransfer();
                            }}
                            className={`${actionOption === 'Leave'
                                    ? 'bg-amber-500 hover:bg-amber-600 shadow-amber-200'
                                    : 'bg-rose-500 hover:bg-rose-600 shadow-rose-200'
                                } text-white font-bold uppercase text-[calc(10px*var(--erp-ui))] tracking-widest rounded-xl shadow-lg`}
                        >
                            {submitting ? 'Processing...' : 'Confirm'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
