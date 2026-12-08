'use client';

import { useEffect, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PDF_FILE_ACCEPT } from '../utils/vehicleDocumentCardRows';
import { validateErpPdfFile } from '@/utils/uploadFileTypes';
import { attachmentUrlFromDoc } from '@/utils/storedAttachmentFileName';
import VehicleEditAttachmentField from './VehicleEditAttachmentField';
import { DatePicker } from '@/components/ui/date-picker';
import { saveVehicleProfileCardOrQueue } from '../lib/vehicleProfileCardQueueSave';

export default function VehiclePetrolModal({
    isOpen,
    onClose,
    onSuccess,
    assetId,
    asset = null,
    existingDoc,
    existingAttachmentRows,
    hrMayApplyDirectly = false,
}) {
    const { toast } = useToast();
    const [loading, setLoading] = useState(false);
    const [deletedDocIds, setDeletedDocIds] = useState([]);
    
    const [formData, setFormData] = useState({
        vendor: '',
        tagNo: '',
        installationDate: '',
        limit: '',
        rows: [],
        primaryFile: { file: null, fileBase64: '', fileName: '', fileMime: '', existingUrl: '' },
    });

    const [errors, setErrors] = useState({});

    const vendorOptions = [
        'ADNOC',
        'Emirates General Petroleum (Emarat)',
        'ENOC / EPPCO',
        'Shell',
        'Other',
    ];

    useEffect(() => {
        if (!isOpen) return;

        const safeAttachmentRows = existingAttachmentRows || [];

        if (existingDoc) {
            let parsed = {};
            if (existingDoc.description) {
                try {
                    parsed = JSON.parse(existingDoc.description);
                } catch {
                    parsed = {};
                }
            }

            setFormData({
                vendor: parsed.vendor || '',
                tagNo: parsed.tagNo || '',
                installationDate: existingDoc.issueDate ? String(existingDoc.issueDate).substring(0, 10) : '',
                limit: parsed.limit || '',
                rows: safeAttachmentRows.map(r => ({
                    rowDocId: r._id,
                    description: r.description || '',
                    file: null,
                    fileBase64: '',
                    fileName: '',
                    fileMime: '',
                    existingUrl: attachmentUrlFromDoc(r),
                    hasExisting: !!r.attachment
                })),
                primaryFile: {
                    file: null,
                    fileBase64: '',
                    fileName: '',
                    fileMime: '',
                    existingUrl: attachmentUrlFromDoc(existingDoc),
                },
            });
        } else {
            setFormData({
                vendor: '',
                tagNo: '',
                installationDate: '',
                limit: '',
                rows: [],
                primaryFile: { file: null, fileBase64: '', fileName: '', fileMime: '', existingUrl: '' },
            });
        }
        setDeletedDocIds([]);
        setErrors({});
    }, [isOpen, existingDoc]); // Removed existingAttachmentRows from here to avoid loops if it's a new array instance

    if (!isOpen) return null;

    const handleRowChange = (index, patch) => {
        setFormData((prev) => {
            const next = [...prev.rows];
            next[index] = { ...next[index], ...patch };
            return { ...prev, rows: next };
        });
    };

    const handleRowFileChange = (index, e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const check = validateErpPdfFile(file);
        if (!check.ok) {
            toast({
                variant: 'destructive',
                title: 'Invalid file',
                description: check.message,
            });
            e.target.value = '';
            return;
        }
        const reader = new FileReader();
        reader.onloadend = () => {
            const base64 = String(reader.result || '').split(',')[1] || '';
            handleRowChange(index, {
                file,
                fileBase64: base64,
                fileName: file.name,
                fileMime: file.type || 'application/pdf',
            });
        };
        reader.readAsDataURL(file);
    };

    const addRow = () => {
        setFormData((prev) => ({
            ...prev,
            rows: [...prev.rows, { rowDocId: null, description: '', file: null, fileBase64: '', fileName: '', fileMime: '', hasExisting: false }],
        }));
    };

    const removeRow = (index) => {
        const row = formData.rows[index];
        if (row.rowDocId) {
            setDeletedDocIds((prev) => [...prev, row.rowDocId]);
        }
        setFormData((prev) => ({
            ...prev,
            rows: prev.rows.filter((_, i) => i !== index),
        }));
    };

    const validate = () => {
        const next = {};
        if (!formData.vendor) next.vendor = 'Petrol company is required';
        if (!formData.tagNo) next.tagNo = 'Tag name is required';
        if (!formData.installationDate) next.installationDate = 'Installation date is required';

        setErrors(next);
        return Object.keys(next).length === 0;
    };

    const handleSave = async (e) => {
        e.preventDefault();
        if (!validate()) return;

        try {
            setLoading(true);

            const steps = [];
            for (const id of deletedDocIds) {
                steps.push({ op: 'delete_document', docId: id });
            }

            const mainPayload = {
                type: 'Petrol',
                issueAuthority: formData.vendor,
                issueDate: formData.installationDate,
                description: JSON.stringify({
                    vendor: formData.vendor,
                    tagNo: formData.tagNo,
                    limit: formData.limit,
                }),
            };
            if (formData.primaryFile?.fileBase64) {
                mainPayload.document = {
                    name: formData.primaryFile.fileName || 'petrol-card.pdf',
                    data: formData.primaryFile.fileBase64,
                    mimeType: formData.primaryFile.fileMime || 'application/pdf',
                };
            }

            if (existingDoc?._id) {
                steps.push({ op: 'put_document', docId: existingDoc._id, body: mainPayload });
            } else {
                steps.push({ op: 'post_document', body: mainPayload });
            }

            for (let i = 0; i < formData.rows.length; i++) {
                const r = formData.rows[i];
                const desc = (r.description || '').trim();
                const hasFile = !!r.fileBase64;
                if (!desc && !hasFile) continue;

                const rowPayload = {
                    type: 'Petrol Attachment',
                    issueAuthority: formData.vendor,
                    issueDate: formData.installationDate,
                    description: desc || 'Petrol Document',
                };

                if (hasFile) {
                    rowPayload.document = {
                        name: r.fileName || 'petrol-attachment',
                        data: r.fileBase64,
                        mimeType: r.fileMime || 'application/pdf',
                    };
                }

                if (r.rowDocId) {
                    steps.push({ op: 'put_document', docId: r.rowDocId, body: rowPayload });
                } else if (hasFile) {
                    steps.push({ op: 'post_document', body: rowPayload });
                }
            }

            await saveVehicleProfileCardOrQueue({
                asset,
                assetId,
                sectionId: 'petrol',
                action: 'edit',
                steps,
                hrMayApplyDirectly,
                proposedRows: [
                    { label: 'Vendor', value: formData.vendor || '—' },
                    { label: 'Tag', value: formData.tagNo || '—' },
                ],
                toast,
                queuedMessage: 'Petrol change saved. Submit for HR approval when ready.',
                appliedMessage: 'Petrol details saved successfully.',
                onSuccess,
                onClose,
            });
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Error',
                description: error.response?.data?.message || 'Failed to save petrol details.',
            });
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40"></div>
            <div className="relative bg-white rounded-[22px] shadow-[0_5px_20px_rgba(0,0,0,0.1)] w-full max-w-[700px] max-h-[85dvh] p-6 md:p-8 flex flex-col">
                {/* Header */}
                <div className="flex items-center justify-center relative pb-3 border-b border-gray-200">
                    <h3 className="text-[calc(22px*var(--erp-ui))] font-semibold text-gray-800">
                        Petrol tag
                    </h3>
                    <button
                        type="button"
                        onClick={onClose}
                        className="absolute right-0 text-gray-400 hover:text-gray-600"
                        disabled={loading}
                    >
                        <X size={20} />
                    </button>
                </div>

                <form onSubmit={handleSave} className="space-y-5 px-1 md:px-2 pt-5 pb-2 flex-1 overflow-y-auto modal-scroll">

                    <div className="rounded-2xl border border-slate-100 bg-slate-50/60 p-4 space-y-4">
                        <h4 className="text-[calc(12px*var(--erp-ui))] font-black text-slate-700 uppercase tracking-widest">
                            Add petrol tag
                        </h4>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                            <label className="text-[calc(13px*var(--erp-ui))] font-bold text-slate-600 uppercase tracking-wide">
                                Petrol company <span className="text-red-500">*</span>
                            </label>
                            <select
                                value={formData.vendor}
                                onChange={(e) => setFormData(p => ({ ...p, vendor: e.target.value }))}
                                className={`w-full h-11 px-4 rounded-xl border border-slate-200 bg-slate-50 text-slate-800 focus:ring-2 focus:ring-blue-500/20 outline-none transition-all ${errors.vendor ? 'border-red-400 ring-2 ring-red-400/10' : ''}`}
                                disabled={loading}
                            >
                                <option value="">Select company…</option>
                                {vendorOptions.map(v => <option key={v} value={v}>{v}</option>)}
                            </select>
                            {errors.vendor && <p className="text-[calc(11px*var(--erp-ui))] font-medium text-red-500 mt-1">{errors.vendor}</p>}
                        </div>

                        <div className="space-y-1.5">
                            <label className="text-[calc(13px*var(--erp-ui))] font-bold text-slate-600 uppercase tracking-wide">
                                Tag name <span className="text-red-500">*</span>
                            </label>
                            <input
                                type="text"
                                value={formData.tagNo}
                                onChange={(e) => setFormData(p => ({ ...p, tagNo: e.target.value }))}
                                className={`w-full h-11 px-4 rounded-xl border border-slate-200 bg-slate-50 text-slate-800 focus:ring-2 focus:ring-blue-500/20 outline-none transition-all ${errors.tagNo ? 'border-red-400 ring-2 ring-red-400/10' : ''}`}
                                disabled={loading}
                                placeholder="e.g. Fleet tag ID or card name"
                            />
                            {errors.tagNo && <p className="text-[calc(11px*var(--erp-ui))] font-medium text-red-500 mt-1">{errors.tagNo}</p>}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                            <label className="text-[calc(13px*var(--erp-ui))] font-bold text-slate-600 uppercase tracking-wide">
                                Installation Date <span className="text-red-500">*</span>
                            </label>
                            <DatePicker
                                value={formData.installationDate}
                                onChange={(date) => setFormData(p => ({ ...p, installationDate: date }))}
                                placeholder="Pick date"
                                className={`w-full h-11 border-slate-200 bg-slate-50 text-slate-800 ${errors.installationDate ? 'border-red-400 ring-2 ring-red-400/10' : ''}`}
                            />
                            {errors.installationDate && <p className="text-[calc(11px*var(--erp-ui))] font-medium text-red-500 mt-1">{errors.installationDate}</p>}
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-[calc(13px*var(--erp-ui))] font-bold text-slate-600 uppercase tracking-wide">
                                Monthly limit
                            </label>
                            <input
                                type="text"
                                value={formData.limit}
                                onChange={(e) => setFormData(p => ({ ...p, limit: e.target.value }))}
                                className="w-full h-11 px-4 rounded-xl border border-slate-200 bg-slate-50 text-slate-800 focus:ring-2 focus:ring-blue-500/20 outline-none transition-all font-semibold"
                                disabled={loading}
                                placeholder="e.g. 500 AED / month"
                            />
                        </div>
                    </div>
                    </div>

                    {(formData.primaryFile?.existingUrl || formData.primaryFile?.fileBase64) ? (
                        <div className="space-y-1.5 pt-2">
                            <label className="text-[calc(13px*var(--erp-ui))] font-bold text-slate-600 uppercase tracking-wide">
                                Petrol card file
                            </label>
                            <VehicleEditAttachmentField
                                fileName={formData.primaryFile?.fileName}
                                existingUrl={formData.primaryFile?.existingUrl}
                                localFile={formData.primaryFile?.file}
                                hasNewFile={!!formData.primaryFile?.fileBase64}
                                accept={PDF_FILE_ACCEPT}
                                disabled={loading}
                                onFileChange={(e) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = '';
                                    if (!file) return;
                                    const check = validateErpPdfFile(file);
                                    if (!check.ok) {
                                        toast({ variant: 'destructive', title: 'Invalid file', description: check.message });
                                        return;
                                    }
                                    const reader = new FileReader();
                                    reader.onloadend = () => {
                                        const base64 = String(reader.result || '').split(',')[1] || '';
                                        setFormData((prev) => ({
                                            ...prev,
                                            primaryFile: {
                                                ...prev.primaryFile,
                                                file,
                                                fileBase64: base64,
                                                fileName: file.name,
                                                fileMime: file.type || 'application/pdf',
                                            },
                                        }));
                                    };
                                    reader.readAsDataURL(file);
                                }}
                            />
                        </div>
                    ) : null}

                    {/* Documents Section */}
                    <div className="mt-6 pt-6 border-t border-slate-100 space-y-4">
                        <div className="flex items-center justify-between">
                            <h4 className="text-[calc(15px*var(--erp-ui))] font-black text-slate-900 uppercase tracking-widest">Additional attachments</h4>
                            <button
                                type="button"
                                onClick={addRow}
                                disabled={loading}
                                className="px-3 py-1.5 bg-blue-600 text-white rounded-lg text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest hover:bg-blue-700 transition-all shadow-sm flex items-center gap-1.5"
                            >
                                <Plus size={14} /> Add More
                            </button>
                        </div>
                        
                        <div className="space-y-3">
                            {formData.rows.map((row, idx) => (
                                <div key={idx} className="flex flex-col md:flex-row gap-2 p-3 rounded-xl bg-white border border-slate-100 shadow-sm relative group">
                                    <div className="flex-1 space-y-1.5">
                                        <label className="text-[calc(10px*var(--erp-ui))] font-black text-slate-400 uppercase tracking-widest px-1">Document Name</label>
                                        <input
                                            type="text"
                                            value={row.description}
                                            onChange={(e) => handleRowChange(idx, { description: e.target.value })}
                                            placeholder="e.g. Petrol Card Copy, Installation Receipt..."
                                            disabled={loading}
                                            className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-[calc(13px*var(--erp-ui))] font-bold focus:ring-2 focus:ring-blue-500/20 outline-none"
                                        />
                                    </div>
                                    <div className="flex-1 space-y-1.5">
                                        <label className="text-[calc(10px*var(--erp-ui))] font-black text-slate-400 uppercase tracking-widest px-1">Attachment</label>
                                        <VehicleEditAttachmentField
                                            fileName={row.fileName}
                                            existingUrl={row.existingUrl}
                                            localFile={row.file}
                                            hasNewFile={!!row.fileBase64}
                                            accept={PDF_FILE_ACCEPT}
                                            disabled={loading}
                                            onFileChange={(e) => handleRowFileChange(idx, e)}
                                        />
                                    </div>
                                    <div className="flex items-end pb-0.5">
                                        <button
                                            type="button"
                                            onClick={() => removeRow(idx)}
                                            disabled={loading}
                                            className="w-9 h-9 rounded-lg bg-rose-50 text-rose-500 hover:bg-rose-500 hover:text-white transition-all flex items-center justify-center border border-rose-100"
                                        >
                                            <Trash2 size={16} />
                                        </button>
                                    </div>
                                </div>
                            ))}
                            {formData.rows.length === 0 && (
                                <div className="text-center py-6 border-2 border-dashed border-slate-100 rounded-2xl bg-slate-50/30">
                                    <p className="text-xs font-bold text-slate-400 uppercase tracking-widest">No documents added yet</p>
                                    <p className="text-[calc(10px*var(--erp-ui))] text-slate-400 mt-1">Click "+ Add More" to upload files</p>
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="flex justify-end gap-3 pt-6 border-t border-slate-100 mt-4">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={loading}
                            className="px-6 h-11 rounded-xl border border-slate-200 text-[calc(13px*var(--erp-ui))] font-black uppercase tracking-widest text-slate-500 hover:bg-slate-50 transition-all"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={loading}
                            className="px-8 h-11 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[calc(13px*var(--erp-ui))] font-black uppercase tracking-widest shadow-lg shadow-blue-500/30 transition-all disabled:opacity-60 flex items-center justify-center min-w-[120px]"
                        >
                            {loading ? 'Saving...' : 'OK'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
