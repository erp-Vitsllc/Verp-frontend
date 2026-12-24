'use client';

import { useState, useEffect, useMemo } from 'react';
import { X, ArrowRightLeft, Package, Undo2, Upload, FileText } from 'lucide-react';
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
} from '@/components/ui/alert-dialog';
import AssetBulkListPreview, {
    ASSET_BULK_MORE_THRESHOLD,
} from './AssetBulkListPreview';
import BulkAssetCheckboxList from './BulkAssetCheckboxList';
import { fetchHolderAssignedTools } from '../utils/fetchHolderAssignedTools';
import { ERP_ATTACHMENT_ACCEPT, validateErpUploadFile } from '@/utils/uploadFileTypes';

/**
 * Return Asset modal — same card layout as End of Services (TransferAssetModal),
 * with a mandatory description field.
 */
export default function ReturnAssetModal({
    isOpen,
    onClose,
    asset = null,
    /** Eligible asset objects for this holder (profile bulk). */
    presetAssets = null,
    /** Asset ids checked by default. Falls back to every preset asset when omitted. */
    initialSelectedAssetIds = null,
    onUpdate,
    /** When true and no preset, show Individual/Bulk toggle and load assignee assets. */
    canUseBulkReturnUi = false,
    handoverTarget = null,
    /** Treat submitter as assignee (sends AC request with bulkAssetIds). */
    isAssigneeSelf = true,
    isAssetController = false,
    /** Hide Individual/Bulk toggle (profile already selected the set). */
    hideModeToggle = false,
    /** Header label matching the Return choice the user clicked. */
    headerTitle = '',
}) {
    const { toast } = useToast();
    const hasPreset = Array.isArray(presetAssets) && presetAssets.length > 0;
    const primaryAsset = asset || (hasPreset ? presetAssets[0] : null);
    const carriedSelectedIds = Array.isArray(initialSelectedAssetIds)
        ? initialSelectedAssetIds.map(String).filter(Boolean)
        : [];

    const [returnMode, setReturnMode] = useState('individual');
    const [returnDescription, setReturnDescription] = useState('');
    const [returnAttachment, setReturnAttachment] = useState(null);
    const [isReturning, setIsReturning] = useState(false);
    const [confirmReturn, setConfirmReturn] = useState(false);
    const [otherAssets, setOtherAssets] = useState([]);
    const [selectedAssetIds, setSelectedAssetIds] = useState([]);
    const [loadingAssets, setLoadingAssets] = useState(false);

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

    useEffect(() => {
        if (!isOpen) return;

        setReturnDescription('');
        setReturnAttachment(null);
        setIsReturning(false);
        setConfirmReturn(false);

        if (hasPreset) {
            const ids = presetAssets.map((a) => a._id || a.id).filter(Boolean);
            const primaryId = primaryAsset?._id || primaryAsset?.id;
            setOtherAssets(
                presetAssets.filter((a) => String(a._id || a.id) !== String(primaryId)),
            );
            const initial = resolveInitialSelectedIds(ids);
            setSelectedAssetIds(initial);
            setReturnMode(initial.length > 1 || ids.length > 1 ? 'bulk' : 'individual');
            setLoadingAssets(false);
            return;
        }

        const startBulk = carriedSelectedIds.length > 1;
        setReturnMode(startBulk ? 'bulk' : 'individual');
        setSelectedAssetIds(
            carriedSelectedIds.length > 0
                ? carriedSelectedIds
                : primaryAsset?._id
                    ? [primaryAsset._id]
                    : [],
        );
        setOtherAssets([]);

        if ((canUseBulkReturnUi || carriedSelectedIds.length > 0) && primaryAsset?._id) {
            fetchOtherAssets();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, hasPreset, presetAssets, primaryAsset?._id, canUseBulkReturnUi, initialSelectedAssetIds]);

    useEffect(() => {
        if (hasPreset || !isOpen) return;
        if (returnMode === 'individual') {
            setSelectedAssetIds(primaryAsset?._id ? [primaryAsset._id] : []);
            return;
        }
        if (returnMode !== 'bulk' || !primaryAsset?._id) return;
        const poolIds = [primaryAsset._id, ...otherAssets.map((a) => a._id)];
        if (carriedSelectedIds.length > 0) {
            const pool = new Set(poolIds.map(String));
            const matched = carriedSelectedIds.filter((id) => pool.has(String(id)));
            setSelectedAssetIds(matched.length > 0 ? matched : [primaryAsset._id]);
            return;
        }
        if (otherAssets.length > 0) {
            setSelectedAssetIds(poolIds);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [returnMode, otherAssets.length, hasPreset, isOpen, initialSelectedAssetIds]);

    const fetchOtherAssets = async () => {
        setLoadingAssets(true);
        const primaryId = String(primaryAsset?._id || primaryAsset?.id || '');
        const assigneeId = primaryAsset?.assignedTo?._id || primaryAsset?.assignedTo;
        const isOtherEligible = (asset) => {
            const id = String(asset?._id || asset?.id || '');
            if (!id || id === primaryId || asset?.pendingAction) return false;
            // me-for-return already returns Assigned rows and omits status.
            const status = String(asset?.status || '').trim();
            return !status || status === 'Assigned';
        };
        try {
            const holderAssets = await fetchHolderAssignedTools(assigneeId, {
                preferSelfReturnList: Boolean(isAssigneeSelf),
            });
            setOtherAssets(holderAssets.filter(isOtherEligible));
        } catch {
            setOtherAssets([]);
        } finally {
            setLoadingAssets(false);
        }
    };

    const submitReturn = async () => {
        const reason = String(returnDescription || '').trim();
        if (!reason) {
            toast({
                variant: 'destructive',
                title: 'Description required',
                description: 'Please enter a description before returning.',
            });
            return;
        }

        const ids =
            returnMode === 'bulk' || hasPreset
                ? selectedAssetIds.map(String).filter(Boolean)
                : primaryAsset?._id
                    ? [String(primaryAsset._id)]
                    : [];

        if (!ids.length) {
            toast({
                variant: 'destructive',
                title: 'No assets',
                description: 'Select at least one asset to return.',
            });
            return;
        }

        const attachmentPayload = returnAttachment ? { attachment: returnAttachment } : {};
        setIsReturning(true);
        try {
            const primary = ids[0];
            const statusLower = String(primaryAsset?.status || '')
                .toLowerCase()
                .trim();
            const isOnService =
                statusLower === 'service' || statusLower === 'on service';

            if (isOnService && ids.length === 1) {
                await axiosInstance.put(`/AssetItem/${primary}/on-service-action`, {
                    action: 'Return',
                    reason,
                    ...attachmentPayload,
                });
                toast({
                    title: 'Success',
                    description: 'Return request processed.',
                });
            } else if (isAssetController) {
                const acReturnRes = ids.length > 1
                    ? await axiosInstance.put(`/AssetItem/${primary}/return`, {
                        bulkAssetIds: ids,
                        reason,
                        directUnassign: true,
                        ...attachmentPayload,
                    })
                    : await axiosInstance.put(`/AssetItem/${primary}/return`, {
                        reason,
                        directUnassign: true,
                        ...attachmentPayload,
                    });
                toast({
                    title: 'Unassigned',
                    description:
                        acReturnRes?.data?.message ||
                        'The asset is unassigned. The asset owner was notified by email or WhatsApp.',
                });
            } else if (isAssigneeSelf) {
                if (ids.length > 1) {
                    await axiosInstance.put(`/AssetItem/${primary}/return`, {
                        bulkAssetIds: ids,
                        reason,
                        ...attachmentPayload,
                    });
                } else {
                    await axiosInstance.put(`/AssetItem/${primary}/return`, { reason, ...attachmentPayload });
                }
                toast({
                    title: 'Success',
                    description:
                        ids.length > 1
                            ? 'Return request sent to the Asset Controller for the selected assets.'
                            : 'Return request sent to the Asset Controller.',
                });
            } else {
                const acReturnRes = ids.length > 1
                    ? await axiosInstance.put(`/AssetItem/${primary}/return`, {
                        bulkAssetIds: ids,
                        reason,
                        ...attachmentPayload,
                    })
                    : await axiosInstance.put(`/AssetItem/${primary}/return`, { reason, ...attachmentPayload });
                toast({
                    title: 'Success',
                    description:
                        acReturnRes?.data?.message ||
                        'Return request sent to the assigned employee (or their reportee) for approval.',
                });
            }
            if (onUpdate) onUpdate();
            onClose();
        } catch (err) {
            toast({
                variant: 'destructive',
                title: 'Error',
                description: err.response?.data?.message || 'Return failed.',
            });
        } finally {
            setIsReturning(false);
            setConfirmReturn(false);
        }
    };

    if (!isOpen || !primaryAsset) return null;

    const showBulkToggle =
        !hideModeToggle &&
        !hasPreset &&
        (canUseBulkReturnUi || carriedSelectedIds.length > 0) &&
        (otherAssets.length > 0 || returnMode === 'bulk' || carriedSelectedIds.length > 1);

    const useCollapsedBulkPreview =
        returnMode === 'bulk' &&
        selectedAssetObjects.length >= ASSET_BULK_MORE_THRESHOLD;

    const assigneeName =
        primaryAsset?.assignedTo?.firstName ||
        primaryAsset?.assignedTo?.name ||
        'Unknown';

    const forwardTargetLabel = isAssetController ? 'Asset Owner' : 'Asset Controller';
    const forwardButtonText = isAssetController
        ? 'Unassign'
        : 'Return to asset controller';

    const selectedCount =
        returnMode === 'bulk' || hasPreset
            ? selectedAssetIds.length
            : 1;

    const resolvedHeaderTitle =
        String(headerTitle || '').trim() ||
        (isAssetController ? 'Unassign' : 'Return to asset controller');

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-md animate-in fade-in duration-300">
            <div className="bg-white rounded-[32px] shadow-2xl w-full max-w-xl max-h-[90dvh] flex flex-col overflow-hidden border border-gray-100 animate-in zoom-in-95 duration-300">
                <div className="flex items-center justify-between p-6 border-b border-gray-50 bg-gray-50/50">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-indigo-50 flex items-center justify-center text-indigo-600 shadow-sm border border-indigo-100/50">
                            <ArrowRightLeft size={20} />
                        </div>
                        <div>
                            <h2 className="text-lg font-bold text-gray-900">
                                {resolvedHeaderTitle}
                            </h2>
                            <p className="text-[calc(11px*var(--erp-ui))] font-semibold text-gray-400 uppercase tracking-wider">
                                Current Assignee:{' '}
                                <span className="text-indigo-600 font-bold">
                                    {assigneeName}
                                </span>
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-all"
                    >
                        <X size={20} />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-white">
                    {(showBulkToggle || (hasPreset && !hideModeToggle && allBulkAssetIds.length > 1)) && (
                        <div className="flex p-1 bg-slate-100/80 rounded-2xl">
                            <button
                                type="button"
                                onClick={() => {
                                    setReturnMode('individual');
                                    setSelectedAssetIds(
                                        primaryAsset?._id ? [primaryAsset._id] : [],
                                    );
                                }}
                                className={`flex-1 py-3 text-sm font-bold rounded-xl transition-all ${
                                    returnMode === 'individual'
                                        ? 'bg-white text-indigo-700 shadow-sm'
                                        : 'text-slate-500 hover:text-slate-700'
                                }`}
                            >
                                single asset return
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setReturnMode('bulk');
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
                                    } else if (otherAssets.length > 0) {
                                        setSelectedAssetIds([
                                            primaryAsset._id,
                                            ...otherAssets.map((a) => a._id),
                                        ]);
                                    } else {
                                        setSelectedAssetIds(
                                            primaryAsset?._id ? [primaryAsset._id] : [],
                                        );
                                    }
                                }}
                                className={`flex-1 py-3 text-sm font-bold rounded-xl transition-all ${
                                    returnMode === 'bulk'
                                        ? 'bg-white text-indigo-700 shadow-sm'
                                        : 'text-slate-500 hover:text-slate-700'
                                }`}
                            >
                                bulk asset return
                            </button>
                        </div>
                    )}

                    {returnMode === 'individual' && (
                        <div className="bg-white border rounded-2xl p-4 flex items-center gap-4 shadow-sm relative overflow-hidden">
                            <div className="absolute top-0 left-0 w-1 h-full bg-indigo-500" />
                            <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100">
                                <Package size={24} />
                            </div>
                            <div>
                                <p className="text-sm font-bold text-slate-800">
                                    {primaryAsset?.name}
                                </p>
                                <p className="text-[calc(11px*var(--erp-ui))] font-bold text-slate-400 font-mono mt-0.5">
                                    {primaryAsset?.assetId}
                                </p>
                            </div>
                        </div>
                    )}

                    {returnMode === 'bulk' && (
                        <div className="space-y-3 pt-2">
                            {useCollapsedBulkPreview ? (
                                <AssetBulkListPreview
                                    assets={selectedAssetObjects}
                                    title="Assets in this request"
                                    accent="rose"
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
                        <div className="grid grid-cols-1 gap-3">
                            <div className="flex flex-col items-center justify-center p-4 border-2 rounded-2xl border-rose-400 bg-rose-50 text-rose-700 shadow-sm">
                                <Undo2 size={28} className="mb-2" />
                                <span className="text-[calc(12px*var(--erp-ui))] font-bold uppercase tracking-wide">
                                    {resolvedHeaderTitle}
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="space-y-2 animate-in fade-in slide-in-from-top-2">
                        <label className="text-[calc(11px*var(--erp-ui))] font-black text-rose-600 uppercase tracking-widest pl-1">
                            Description <span className="text-rose-500">*</span>
                        </label>
                        <textarea
                            value={returnDescription}
                            onChange={(e) => setReturnDescription(e.target.value)}
                            rows={4}
                            placeholder="Describe why this asset is being returned…"
                            className="w-full px-4 py-3 bg-white border border-rose-200 rounded-xl text-sm font-bold text-slate-700 outline-none focus:border-rose-400 focus:ring-4 focus:ring-rose-400/10 transition-all placeholder:text-slate-300 placeholder:font-normal resize-y min-h-[96px]"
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
                                    reader.onloadend = () => setReturnAttachment(reader.result);
                                    reader.readAsDataURL(selectedFile);
                                }}
                                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                            />
                            <div className="w-full flex items-center gap-4 px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm group-hover:border-slate-300">
                                <div className="w-10 h-10 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-400">
                                    <Upload size={18} />
                                </div>
                                <div className="flex-1 min-w-0">
                                    {returnAttachment ? (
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

                    {handoverTarget && (
                        <p className="text-[calc(11px*var(--erp-ui))] text-slate-500 font-medium">
                            Handover target:{' '}
                            <span className="font-bold text-slate-700">
                                {handoverTarget.firstName} {handoverTarget.lastName}
                            </span>
                        </p>
                    )}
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
                            if (!String(returnDescription || '').trim()) {
                                return toast({
                                    variant: 'destructive',
                                    title: 'Description required',
                                    description:
                                        'Please enter a description before returning.',
                                });
                            }
                            setConfirmReturn(true);
                        }}
                        disabled={isReturning || !String(returnDescription || '').trim()}
                        className="flex-[2] flex justify-center items-center gap-2 px-4 py-3.5 rounded-xl text-[calc(11px*var(--erp-ui))] font-black uppercase tracking-widest text-white shadow-lg transition-all bg-rose-500 hover:bg-rose-600 shadow-rose-200 disabled:opacity-50"
                    >
                        {forwardButtonText}
                    </button>
                </div>
            </div>

            <AlertDialog open={confirmReturn} onOpenChange={setConfirmReturn}>
                <AlertDialogContent className="bg-white rounded-[24px]">
                    <AlertDialogHeader>
                        <AlertDialogTitle className="text-xl font-bold">
                            Confirm Action
                        </AlertDialogTitle>
                        <AlertDialogDescription className="text-sm text-gray-500 flex flex-col gap-2">
                            <span>
                                Request{' '}
                                <span className="font-bold text-gray-900">{resolvedHeaderTitle}</span> for
                                <span className="font-bold text-gray-900">
                                    {' '}
                                    {returnMode === 'bulk' || selectedCount > 1
                                        ? `${selectedCount} asset(s)`
                                        : `"${primaryAsset?.name}"`}
                                </span>
                                ?{' '}
                                {isAssetController
                                    ? 'This will unassign the asset(s) and return them to store as '
                                    : `This will notify the ${forwardTargetLabel} to return the asset(s) to store as `}
                                <span className="font-bold text-rose-600">
                                    &quot;Unassigned&quot;
                                </span>
                                {isAssetController
                                    ? '. The asset owner will be notified.'
                                    : '.'}
                            </span>
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="gap-2">
                        <AlertDialogCancel className="rounded-xl border-gray-100 font-bold uppercase text-[calc(10px*var(--erp-ui))] tracking-widest cursor-pointer">
                            Cancel
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={(e) => {
                                e.preventDefault();
                                submitReturn();
                            }}
                            disabled={isReturning}
                            className="bg-rose-500 hover:bg-rose-600 text-white font-bold uppercase text-[calc(10px*var(--erp-ui))] tracking-widest rounded-xl shadow-lg shadow-rose-100 cursor-pointer"
                        >
                            {isReturning ? 'Submitting...' : 'Confirm'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
