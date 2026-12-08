'use client';

import { useState, useEffect } from 'react';
import { X, Plus, Package, Upload, Paperclip, ArrowRightLeft, FileText, Loader2, ChevronDown, ChevronUp } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { useRef } from 'react';
import TransferAccessoryModal from './TransferAccessoryModal';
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
import AddLossDamageModal from '../../Fine/components/AddLossDamageModal';
import { isAssetStatusBlockingAccessoryAdd } from '@/utils/accessoryAssetViewFilter';
import { ERP_ATTACHMENT_ACCEPT, validateErpUploadFile } from '@/utils/uploadFileTypes';
import { ASSET_ACTIONS, canPerformAssetAction } from '../utils/canPerformAssetAction';

export default function AccessoriesModal({
    isOpen,
    onClose,
    asset,
    onUpdate,
    assetActionUser = null,
    embedded = false,
}) {
    const { toast } = useToast();
    const [loading, setLoading] = useState(false);
    const [accessories, setAccessories] = useState([]);
    const [newAccessory, setNewAccessory] = useState({ name: '', description: '', amount: '', attachment: null });
    const [showAddForm, setShowAddForm] = useState(false);

    const [transferModal, setTransferModal] = useState({ isOpen: false, accessory: null });
    const [showLossDamageModal, setShowLossDamageModal] = useState(false);
    const [damageInitialData, setDamageInitialData] = useState(null);
    const [actionRequest, setActionRequest] = useState({ isOpen: false, type: '', reason: '', attachment: null, attachmentName: '', accId: null });
    const [expandedAccessories, setExpandedAccessories] = useState({});
    const [historyAccessory, setHistoryAccessory] = useState(null);

    const fileInputRef = useRef(null);
    const actionFileRef = useRef(null);
    const cannotAddAccessories = isAssetStatusBlockingAccessoryAdd(asset?.status);
    const canAddAccessories = assetActionUser
        ? canPerformAssetAction(assetActionUser, asset, ASSET_ACTIONS.ADD_ACCESSORIES)
        : true;
    const canTransferAccessory = assetActionUser
        ? canPerformAssetAction(assetActionUser, asset, ASSET_ACTIONS.TRANSFER)
        : true;

    useEffect(() => {
        if (asset && asset.accessories) {
            setAccessories(asset.accessories);
        } else {
            setAccessories([]);
        }
        setNewAccessory({ name: '', description: '', amount: '', attachment: null });
        setShowAddForm(false);
        setExpandedAccessories({});
    }, [asset, isOpen]);

    if (!asset) return null;
    if (!embedded && !isOpen) return null;



    const handleAdd = async () => {
        if (cannotAddAccessories || !canAddAccessories) {
            toast({
                variant: 'destructive',
                title: 'Not allowed',
                description: cannotAddAccessories
                    ? 'Accessories cannot be added when the asset is Lost or End of Life.'
                    : 'You do not have permission to add accessories to this asset.',
            });
            return;
        }
        if (!newAccessory.name) return toast({ variant: "destructive", title: "Error", description: "Name is required" });

        setLoading(true);
        try {
            let attachmentUrl = null;
            if (newAccessory.attachment) {
                const uploadRes = await axiosInstance.post('/AssetType/upload', {
                    file: newAccessory.attachment.data,
                    fileName: newAccessory.attachment.name
                });
                attachmentUrl = uploadRes.data.publicId;
            }

            const accessoriesPayloadFrom = (list) =>
                (list || []).map((acc) => ({
                    ...(acc._id != null && acc._id !== '' ? { _id: acc._id } : {}),
                    ...(acc.accessoryId != null && acc.accessoryId !== '' ? { accessoryId: acc.accessoryId } : {}),
                    name: acc.name,
                    amount: acc.amount != null && acc.amount !== '' ? Number(acc.amount) : 0,
                    description: acc.description != null ? String(acc.description) : '',
                    ...(acc.status != null && acc.status !== '' ? { status: acc.status } : {}),
                    ...(acc.pendingAction != null && acc.pendingAction !== ''
                        ? { pendingAction: acc.pendingAction }
                        : {}),
                    ...(acc.pendingActionDetails != null ? { pendingActionDetails: acc.pendingActionDetails } : {}),
                    ...(acc.attachment ? { attachment: acc.attachment } : {})
                }));

            const response = await axiosInstance.put(`/AssetType/${asset._id}`, {
                accessories: [
                    ...accessoriesPayloadFrom(accessories),
                    {
                        name: newAccessory.name,
                        description: newAccessory.description || '',
                        amount: Number(newAccessory.amount) || 0,
                        ...(attachmentUrl ? { attachment: attachmentUrl } : {})
                    }
                ]
            });

            setAccessories(response.data.accessories || []);
            toast({ title: "Success", description: "Accessory added successfully" });
            if (onUpdate) onUpdate();
            setNewAccessory({ name: '', description: '', amount: '', attachment: null });
            setShowAddForm(false);
        } catch (error) {
            toast({ variant: "destructive", title: "Error", description: "Failed to add accessory" });
        } finally {
            setLoading(false);
        }
    };

    const handleFileChange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const check = validateErpUploadFile(file);
        if (!check.ok) {
            toast({ variant: 'destructive', title: 'Invalid file', description: check.message });
            if (e.target) e.target.value = '';
            return;
        }
        const reader = new FileReader();
        reader.onloadend = () => {
            setNewAccessory({
                ...newAccessory,
                attachment: {
                    name: file.name,
                    data: reader.result
                }
            });
        };
        reader.readAsDataURL(file);
    };

    const panelClassName = embedded
        ? 'relative flex min-h-[600px] w-full flex-col overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm'
        : 'relative flex h-[600px] w-full max-w-lg flex-col overflow-hidden rounded-xl bg-white shadow-xl animate-in fade-in zoom-in duration-200';

    const panel = (
                <div className={panelClassName}>
                    <div className="flex shrink-0 items-center justify-between border-b border-gray-100 p-6">
                        <h2 className="flex items-center gap-2 text-xl font-semibold text-gray-900">
                            <Package className="text-blue-600" size={20} />
                            {embedded ? 'Accessories List' : 'Accessories'}
                        </h2>
                        {!embedded ? (
                            <button onClick={onClose} className="text-gray-400 transition-colors hover:text-gray-600">
                                <X size={20} />
                            </button>
                        ) : null}
                    </div>

                    {/* --- Action Request Overlay --- */}
                    {actionRequest.isOpen && (
                        <div className="absolute inset-0 z-[70] bg-white/95 backdrop-blur-sm rounded-[24px] p-8 flex flex-col animate-in fade-in duration-200">
                            <div className="flex items-center justify-between mb-6">
                                <h3 className="text-xl font-bold text-slate-800">Request {actionRequest.type}</h3>
                                <button onClick={() => setActionRequest({ ...actionRequest, isOpen: false })} className="p-2 hover:bg-slate-100 rounded-full transition-colors">
                                    <X size={20} className="text-slate-500" />
                                </button>
                            </div>

                            <div className="space-y-6 overflow-y-auto pr-2">
                                <div className="space-y-2">
                                    <label className="text-sm font-semibold text-slate-700">Reason for Request <span className="text-rose-500">*</span></label>
                                    <textarea
                                        value={actionRequest.reason}
                                        onChange={(e) => setActionRequest({ ...actionRequest, reason: e.target.value })}
                                        placeholder={`Please explain why you are requesting ${actionRequest.type}...`}
                                        className="w-full min-h-[120px] p-4 rounded-2xl border border-slate-200 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all resize-none text-slate-700 font-medium"
                                    />
                                </div>

                                <div className="space-y-2">
                                    <label className="text-sm font-semibold text-slate-700">Supporting Attachment (Optional)</label>
                                    <div
                                        onClick={() => actionFileRef.current?.click()}
                                        className="w-full p-6 border-2 border-dashed border-slate-200 rounded-2xl hover:border-blue-400 hover:bg-blue-50/50 transition-all cursor-pointer flex flex-col items-center gap-2 group"
                                    >
                                        <div className="p-3 bg-slate-50 rounded-xl group-hover:bg-blue-100 transition-colors">
                                            <Upload size={24} className="text-slate-400 group-hover:text-blue-500" />
                                        </div>
                                        <span className="text-sm font-medium text-slate-500 group-hover:text-blue-600 truncate max-w-full px-4">
                                            {actionRequest.attachmentName || 'Click to upload document/image'}
                                        </span>
                                        <input
                                            type="file"
                                            ref={actionFileRef}
                                            className="hidden"
                                            accept={ERP_ATTACHMENT_ACCEPT}
                                            onChange={(e) => {
                                                const file = e.target.files?.[0];
                                                if (!file) return;
                                                const check = validateErpUploadFile(file);
                                                if (!check.ok) {
                                                    toast({ variant: 'destructive', title: 'Invalid file', description: check.message });
                                                    if (e.target) e.target.value = '';
                                                    return;
                                                }
                                                const reader = new FileReader();
                                                reader.onload = (re) => {
                                                    setActionRequest({
                                                        ...actionRequest,
                                                        attachment: re.target.result,
                                                        attachmentName: file.name
                                                    });
                                                };
                                                reader.readAsDataURL(file);
                                            }}
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="mt-8 flex gap-3">
                                <button
                                    onClick={() => setActionRequest({ ...actionRequest, isOpen: false })}
                                    className="flex-1 px-6 py-3 rounded-xl border border-slate-200 text-slate-600 font-bold hover:bg-slate-50 transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    disabled={loading || !actionRequest.reason.trim()}
                                    onClick={async () => {
                                        try {
                                            setLoading(true);
                                            const url = actionRequest.accId
                                                ? `/AssetItem/${asset._id}/accessories/${actionRequest.accId}/request-action`
                                                : `/AssetItem/${asset._id}/request-action`;

                                            await axiosInstance.put(url, {
                                                actionType: actionRequest.type,
                                                reason: actionRequest.reason,
                                                attachment: actionRequest.attachment
                                            });
                                            toast({ title: "Request Sent", description: `${actionRequest.type} request sent for approval.` });
                                            setActionRequest({ isOpen: false, type: '', reason: '', attachment: null, attachmentName: '', accId: null });
                                            if (onUpdate) onUpdate();
                                        } catch (err) {
                                            toast({ variant: 'destructive', title: "Error", description: err.response?.data?.message || "Failed to send request" });
                                        } finally {
                                            setLoading(false);
                                        }
                                    }}
                                    className="flex-[2] bg-blue-600 text-white px-6 py-3 rounded-xl font-bold shadow-lg shadow-blue-200 hover:bg-blue-700 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
                                >
                                    {loading && <Loader2 size={18} className="animate-spin" />}
                                    {loading ? 'Sending Request...' : 'Send Request'}
                                </button>
                            </div>
                        </div>
                    )}

                    {historyAccessory && (
                        <div className="absolute inset-0 z-[71] bg-white/95 backdrop-blur-sm rounded-[24px] p-6 flex flex-col animate-in fade-in duration-200">
                            <div className="flex items-center justify-between mb-4">
                                <h3 className="text-lg font-bold text-slate-800">Accessory History</h3>
                                <button onClick={() => setHistoryAccessory(null)} className="p-2 hover:bg-slate-100 rounded-full transition-colors">
                                    <X size={20} className="text-slate-500" />
                                </button>
                            </div>
                            <div className="space-y-3 overflow-y-auto text-sm">
                                <div className="p-3 rounded-xl border border-slate-100 bg-slate-50">
                                    <p><span className="font-semibold text-slate-700">Name:</span> {historyAccessory.name || '-'}</p>
                                    <p><span className="font-semibold text-slate-700">Accessory ID:</span> {historyAccessory.accessoryId || '-'}</p>
                                    <p><span className="font-semibold text-slate-700">Current Status:</span> {historyAccessory.status || 'Attached'}</p>
                                    <p><span className="font-semibold text-slate-700">Amount:</span> AED {new Intl.NumberFormat().format(historyAccessory.amount || 0)}</p>
                                    <p><span className="font-semibold text-slate-700">Description:</span> {historyAccessory.description || 'No description'}</p>
                                </div>
                                {historyAccessory.pendingAction && (
                                    <div className="p-3 rounded-xl border border-amber-200 bg-amber-50">
                                        <p className="font-semibold text-amber-700">Pending Action: {historyAccessory.pendingAction}</p>
                                        <p className="text-amber-700/80 mt-1">{historyAccessory.pendingActionDetails?.reason || 'No reason provided'}</p>
                                    </div>
                                )}
                                <p className="text-xs text-slate-500">
                                    Tip: full audit trail is available in the asset detail history view.
                                </p>
                            </div>
                        </div>
                    )}

                    <div className="flex-1 overflow-y-auto p-6 scrollbar-hide text-black">
                        <div className="mb-4 flex items-center justify-between">
                            <h3 className="text-sm font-bold text-gray-700">Item List</h3>
                            {!showAddForm && !cannotAddAccessories && canAddAccessories && (
                                <button
                                    onClick={() => setShowAddForm(true)}
                                    className="text-xs font-semibold text-blue-600 bg-blue-50 px-3 py-1.5 rounded-lg hover:bg-blue-600 hover:text-white transition-all flex items-center gap-1 shadow-sm uppercase tracking-wider"
                                >
                                    <Plus size={14} /> Add Accessory
                                </button>
                            )}
                        </div>

                        {showAddForm && (
                            <div className="mb-6 p-4 bg-gray-50 rounded-xl border border-gray-100 space-y-3 animate-in fade-in slide-in-from-top-2">
                                <div>
                                    <label className="block text-xs font-medium text-gray-500 mb-1">Item Name</label>
                                    <input
                                        type="text"
                                        value={newAccessory.name || ''}
                                        onChange={(e) => setNewAccessory({ ...newAccessory, name: e.target.value })}
                                        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-blue-500"
                                        placeholder="e.g. Wireless Mouse"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-gray-500 mb-1">Description</label>
                                    <input
                                        type="text"
                                        value={newAccessory.description || ''}
                                        onChange={(e) => setNewAccessory({ ...newAccessory, description: e.target.value })}
                                        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-blue-500"
                                        placeholder="Optional details"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-gray-500 mb-1">Amount</label>
                                    <input
                                        type="number"
                                        value={newAccessory.amount || ''}
                                        onChange={(e) => setNewAccessory({ ...newAccessory, amount: e.target.value })}
                                        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-blue-500"
                                        placeholder="0.00"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-gray-500 mb-1">Attachment (Optional)</label>
                                    {newAccessory.attachment ? (
                                        <div className="flex items-center justify-between p-2 bg-blue-50 border border-blue-100 rounded-lg">
                                            <span className="text-xs font-semibold text-blue-700 truncate max-w-[200px] flex items-center gap-1">
                                                <Paperclip size={12} /> {newAccessory.attachment.name}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => setNewAccessory({ ...newAccessory, attachment: null })}
                                                className="text-blue-500 hover:text-blue-700 p-1"
                                            >
                                                <X size={14} />
                                            </button>
                                        </div>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={() => fileInputRef.current?.click()}
                                            className="w-full flex items-center justify-center gap-2 py-3 border-2 border-dashed border-gray-200 rounded-lg hover:border-blue-400 hover:bg-white transition-all group"
                                        >
                                            <Upload size={14} className="text-gray-400 group-hover:text-blue-500" />
                                            <span className="text-xs font-medium text-gray-500 group-hover:text-blue-600">Upload Attachment</span>
                                            <input ref={fileInputRef} type="file" className="hidden" onChange={handleFileChange} accept={ERP_ATTACHMENT_ACCEPT} />
                                        </button>
                                    )}
                                </div>
                                <div className="flex gap-2 pt-1 font-black uppercase text-[calc(10px*var(--erp-ui))]">
                                    <button
                                        onClick={handleAdd}
                                        disabled={loading}
                                        className="flex-1 bg-blue-600 text-white py-2 rounded-lg hover:bg-blue-700 transition-colors shadow-sm"
                                    >
                                        {loading ? 'Adding...' : 'Add Item'}
                                    </button>
                                    <button
                                        onClick={() => setShowAddForm(false)}
                                        className="px-4 py-2 text-gray-500 hover:bg-gray-200 rounded-lg transition-colors"
                                    >
                                        Cancel
                                    </button>
                                </div>
                            </div>
                        )}

                        <div className="space-y-3 mb-8">
                            {accessories.length === 0 ? (
                                <div className="text-center py-12 text-gray-400 text-sm bg-gray-50 rounded-lg border border-dashed border-gray-200 uppercase tracking-widest font-black opacity-50">
                                    No accessories found
                                </div>
                            ) : (
                                accessories.map((acc, index) => (
                                    <div key={index} className="flex flex-col p-4 bg-white border border-gray-100 rounded-2xl shadow-sm hover:border-blue-100 transition-all group mb-2">
                                        <div
                                            className="flex items-start justify-between mb-3 cursor-pointer"
                                            onClick={() => {
                                                const key = acc._id || acc.accessoryId || index;
                                                setExpandedAccessories((prev) => ({ ...prev, [key]: !prev[key] }));
                                            }}
                                        >
                                            <div className="flex items-center gap-3">
                                                <div className="w-10 h-10 rounded-xl bg-slate-50 border border-slate-100 flex flex-col items-center justify-center shadow-sm group-hover:bg-blue-50 group-hover:border-blue-100 transition-all">
                                                    <Package size={20} className="text-slate-400 group-hover:text-blue-600" />
                                                </div>
                                                <div>
                                                    <p className="text-sm font-black text-slate-800 uppercase tracking-tight">{acc.name}</p>
                                                    <div className="flex items-center gap-2 text-[calc(10px*var(--erp-ui))] font-mono text-slate-400 font-bold uppercase">
                                                        <span>{acc.accessoryId}</span>
                                                        <span className={`px-1.5 py-0.5 rounded-full ${acc.status === 'Attached' ? 'bg-emerald-50 text-emerald-600' :
                                                            acc.status === 'Pending' ? 'bg-amber-50 text-amber-600 border border-amber-100' :
                                                                acc.status === 'Transfered' ? 'bg-blue-50 text-blue-600' :
                                                                    'bg-red-50 text-red-600'
                                                            }`}>
                                                            {acc.status || 'Attached'}
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="text-right flex items-start gap-2">
                                                <p className="text-[calc(12px*var(--erp-ui))] font-black text-slate-900 tracking-wide">
                                                    AED {new Intl.NumberFormat().format(acc.amount || 0)}
                                                </p>
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        const key = acc._id || acc.accessoryId || index;
                                                        setExpandedAccessories((prev) => ({ ...prev, [key]: !prev[key] }));
                                                    }}
                                                    className="p-1 rounded-md border border-slate-200 text-slate-500 hover:text-blue-600 hover:border-blue-200 transition-all"
                                                    title="Show details"
                                                >
                                                    {expandedAccessories[acc._id || acc.accessoryId || index] ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                                </button>
                                                
                                                {/* Approve/Reject for Employee if Pending Add */}
                                                {acc.status === 'Pending' && acc.pendingAction === 'Add' && (
                                                    <div className="flex items-center gap-1 mt-2">
                                                        <button
                                                            disabled={loading}
                                                            onClick={async (e) => {
                                                                e.stopPropagation();
                                                                try {
                                                                    setLoading(true);
                                                                    await axiosInstance.put(`/AssetItem/${asset._id}/accessories/${acc._id || acc.accessoryId}/respond-action`, { approve: true });
                                                                    toast({ title: "Success", description: "Accessory approved" });
                                                                    if (onUpdate) onUpdate();
                                                                } catch (err) {
                                                                    toast({
                                                                        variant: 'destructive',
                                                                        title: "Error",
                                                                        description: err?.response?.data?.message || err?.message || "Authorization failed or server error"
                                                                    });
                                                                } finally {
                                                                    setLoading(false);
                                                                }
                                                            }}
                                                            className="px-2 py-1 bg-emerald-50 text-emerald-600 border border-emerald-100 rounded text-[calc(9px*var(--erp-ui))] font-bold hover:bg-emerald-600 hover:text-white transition-all uppercase"
                                                        >
                                                            Approve
                                                        </button>
                                                        <button
                                                            disabled={loading}
                                                            onClick={async (e) => {
                                                                e.stopPropagation();
                                                                try {
                                                                    setLoading(true);
                                                                    await axiosInstance.put(`/AssetItem/${asset._id}/accessories/${acc._id || acc.accessoryId}/respond-action`, { approve: false, comment: "Rejected by Employee" });
                                                                    toast({ title: "Rejected", description: "Accessory addition rejected" });
                                                                    if (onUpdate) onUpdate();
                                                                } catch (err) {
                                                                    toast({
                                                                        variant: 'destructive',
                                                                        title: "Error",
                                                                        description: err?.response?.data?.message || err?.message || "Operation failed"
                                                                    });
                                                                } finally {
                                                                    setLoading(false);
                                                                }
                                                            }}
                                                            className="px-2 py-1 bg-red-50 text-red-600 border border-red-100 rounded text-[calc(9px*var(--erp-ui))] font-bold hover:bg-red-600 hover:text-white transition-all uppercase"
                                                        >
                                                            Reject
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        <div className={`${expandedAccessories[acc._id || acc.accessoryId || index] ? 'block' : 'hidden'}`}>
                                            <div className="text-[calc(10px*var(--erp-ui))] text-slate-500 font-semibold bg-slate-50 border border-slate-100 rounded-xl px-3 py-2 mb-3">
                                                <span className="text-slate-700">Details: </span>
                                                {acc.description?.trim() ? acc.description : 'No description'}
                                            </div>
                                            <div className="flex items-center justify-end pt-3 border-t border-slate-50">
                                                <div className="flex items-center gap-2 flex-wrap justify-end">
                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            if (!(acc.status === 'Attached' && asset.status !== 'Out of Service' && asset.status !== 'Pending' && canTransferAccessory)) return;
                                                            setTransferModal({ isOpen: true, accessory: acc });
                                                        }}
                                                        disabled={!(acc.status === 'Attached' && asset.status !== 'Out of Service' && asset.status !== 'Pending' && canTransferAccessory)}
                                                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-600 text-[calc(9px*var(--erp-ui))] font-black hover:bg-blue-600 hover:text-white transition-all uppercase tracking-tighter shadow-sm border border-blue-100 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-blue-50 disabled:hover:text-blue-600"
                                                    >
                                                        <ArrowRightLeft size={12} /> Attach to Asset
                                                    </button>
                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            setHistoryAccessory(acc);
                                                        }}
                                                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 text-slate-600 text-[calc(9px*var(--erp-ui))] font-black hover:bg-slate-700 hover:text-white transition-all uppercase tracking-tighter shadow-sm border border-slate-200"
                                                    >
                                                        <FileText size={12} /> History
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
    );

    return (
        <>
            {embedded ? (
                panel
            ) : (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
                    {panel}
                </div>
            )}

            {/* Sub Modals */}
            {
                transferModal.isOpen && (
                    <TransferAccessoryModal
                        isOpen={transferModal.isOpen}
                        onClose={() => setTransferModal({ isOpen: false, accessory: null })}
                        accessory={transferModal.accessory}
                        sourceAsset={asset}
                        onTransfer={() => {
                            toast({ title: "Success", description: "Accessory transfered" });
                            if (onUpdate) onUpdate();
                            if (!embedded) onClose();
                        }}
                    />
                )
            }
            {
                showLossDamageModal && (
                    <AddLossDamageModal
                        isOpen={showLossDamageModal}
                        onClose={() => setShowLossDamageModal(false)}
                        onBack={() => setShowLossDamageModal(false)}
                        onSuccess={() => {
                            setShowLossDamageModal(false);
                            if (onUpdate) onUpdate();
                        }}
                        initialData={damageInitialData}
                        employees={[]}
                    />
                )
            }
        </>
    );
}
