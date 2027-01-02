'use client';

import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { DatePicker } from '@/components/ui/date-picker';
import { saveVehicleSectionOrQueue } from '../lib/vehicleProfileEditOps';
import {
    buildVehicleProfileEditSnapshots,
    buildRegistrationProposedRows,
} from '../lib/vehicleProfileEditSnapshots';
import {
    PDF_FILE_ACCEPT,
    isInvoiceDocumentLabel,
    registrationInvoiceAttachmentForDoc,
} from '../utils/vehicleDocumentCardRows';
import { validateErpPdfFile } from '@/utils/uploadFileTypes';
import { attachmentUrlFromDoc } from '@/utils/storedAttachmentFileName';
import VehicleEditAttachmentField from './VehicleEditAttachmentField';
import { vehicleExpiryAfterStartError } from '../utils/vehicleExpiryDateValidation';

const emptyInvoiceRow = () => ({
    rowDocId: null,
    file: null,
    fileBase64: '',
    fileName: '',
    fileMime: '',
    existingUrl: '',
    hasExisting: false,
});

const mapInvoiceAttachmentToRow = (doc) => ({
    rowDocId: doc?._id || null,
    file: null,
    fileBase64: '',
    fileName: '',
    fileMime: '',
    existingUrl: attachmentUrlFromDoc(doc),
    hasExisting: !!doc?.attachment,
});

export default function VehicleRegistrationModal({
    isOpen,
    onClose,
    onSuccess,
    assetId,
    asset = null,
    existingDoc,
    isRenew = false,
    existingAttachmentRows = [],
    hrMayApplyDirectly = false,
}) {
    const { toast } = useToast();
    const [loading, setLoading] = useState(false);
    const [deletedDocIds, setDeletedDocIds] = useState([]);
    const [formData, setFormData] = useState({
        registrationDate: '',
        expiryDate: '',
        fee: '',
        rows: [{ rowDocId: null, description: 'Registration Card', file: null, fileBase64: '', fileName: '', fileMime: '', hasExisting: false }],
        invoice: emptyInvoiceRow(),
    });
    const [errors, setErrors] = useState({});

    useEffect(() => {
        if (!isOpen) return;

        // Renew opens with empty fields (like employee passport renew).
        if (isRenew) {
            setFormData({
                registrationDate: '',
                expiryDate: '',
                fee: '',
                rows: [{ rowDocId: null, description: 'Registration Card', file: null, fileBase64: '', fileName: '', fileMime: '', hasExisting: false }],
                invoice: emptyInvoiceRow(),
            });
            setErrors({});
            return;
        }

        if (existingDoc) {
            let parsed = {};
            if (existingDoc.description) {
                try {
                    parsed = JSON.parse(existingDoc.description);
                } catch {
                    parsed = {};
                }
            }
            const primaryRow = {
                rowDocId: existingDoc._id || null,
                description: 'Registration Card',
                file: null,
                fileBase64: '',
                fileName: '',
                fileMime: '',
                existingUrl: attachmentUrlFromDoc(existingDoc),
                hasExisting: !!existingDoc.attachment
            };

            const attachmentRows = (existingAttachmentRows && existingAttachmentRows.length)
                ? existingAttachmentRows.map((r) => ({
                    rowDocId: r._id || null,
                    description: r.description || '',
                    file: null,
                    fileBase64: '',
                    fileName: '',
                    fileMime: '',
                    existingUrl: attachmentUrlFromDoc(r),
                    hasExisting: !!r.attachment
                }))
                : [];

            const invoiceDoc =
                registrationInvoiceAttachmentForDoc(existingDoc, existingAttachmentRows) ||
                registrationInvoiceAttachmentForDoc(existingDoc, asset?.documents || []);
            const invoiceRow = invoiceDoc
                ? mapInvoiceAttachmentToRow(invoiceDoc)
                : attachmentRows.find((r) => isInvoiceDocumentLabel(r.description))
                    ? attachmentRows.find((r) => isInvoiceDocumentLabel(r.description))
                    : emptyInvoiceRow();
            const otherRows = attachmentRows.filter((r) => !isInvoiceDocumentLabel(r.description));

            setFormData({
                registrationDate: existingDoc.issueDate ? existingDoc.issueDate.substring(0, 10) : '',
                expiryDate: existingDoc.expiryDate ? existingDoc.expiryDate.substring(0, 10) : '',
                fee: parsed.fee != null ? String(parsed.fee) : '',
                rows: [primaryRow, ...otherRows],
                invoice: invoiceRow,
            });
        } else {
            setFormData({
                registrationDate: '',
                expiryDate: '',
                fee: '',
                rows: [{ rowDocId: null, description: 'Registration Card', file: null, fileBase64: '', fileName: '', fileMime: '', hasExisting: false }],
                invoice: emptyInvoiceRow(),
            });
        }
        setDeletedDocIds([]);
        setErrors({});
    }, [isOpen, existingDoc, isRenew, existingAttachmentRows, asset?.documents]);

    if (!isOpen) return null;

    // Removed separate handleCardFileChange as card file is now part of the first row.

    const handleRowChange = (index, patch) => {
        setFormData((prev) => {
            const next = [...prev.rows];
            next[index] = { ...next[index], ...patch };
            return { ...prev, rows: next };
        });
    };

    const handleRowFileChange = (index, e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) {
            handleRowChange(index, { file: null, fileBase64: '', fileName: '', fileMime: '' });
            return;
        }
        const row = formData.rows[index];
        const check = validateErpPdfFile(file);
        if (!check.ok) {
            toast({
                variant: 'destructive',
                title: 'Invalid file',
                description: check.message,
            });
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

    const handleInvoiceFileChange = (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) {
            setFormData((prev) => ({ ...prev, invoice: emptyInvoiceRow() }));
            return;
        }
        const check = validateErpPdfFile(file);
        if (!check.ok) {
            toast({
                variant: 'destructive',
                title: 'Invalid file',
                description: check.message,
            });
            return;
        }
        const reader = new FileReader();
        reader.onloadend = () => {
            const base64 = String(reader.result || '').split(',')[1] || '';
            setFormData((prev) => ({
                ...prev,
                invoice: {
                    ...prev.invoice,
                    file,
                    fileBase64: base64,
                    fileName: file.name,
                    fileMime: file.type || 'application/pdf',
                    hasExisting: false,
                },
            }));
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
        if (index === 0) return; // Cannot remove primary doc
        
        if (row.rowDocId) {
            setDeletedDocIds((prev) => [...prev, row.rowDocId]);
        }

        setFormData((prev) => {
            const next = prev.rows.filter((_, i) => i !== index);
            return { ...prev, rows: next };
        });
    };

    const validate = () => {
        const next = {};
        if (!formData.registrationDate) next.registrationDate = 'Registration date is required';
        if (!formData.expiryDate) next.expiryDate = 'Expiry date is required';
        const expiryOrderError = vehicleExpiryAfterStartError(
            formData.registrationDate,
            formData.expiryDate,
            'registration date',
        );
        if (expiryOrderError) next.expiryDate = expiryOrderError;
        
        const primaryRow = formData.rows[0];
        const shouldRequireAttachment = isRenew || !existingDoc || !existingDoc.attachment;
        const hasAttachment = primaryRow?.fileBase64 || primaryRow?.hasExisting;
        if (shouldRequireAttachment && !hasAttachment) {
            next.cardFile = 'Primary registration document is required';
        }
        setErrors(next);
        return Object.keys(next).length === 0;
    };

    const handleSave = async (e) => {
        e.preventDefault();
        if (!validate()) return;

        const rows = formData.rows || [];
        const primaryRow = rows[0];

        const descriptionMeta = {
            fee: formData.fee ? Number(formData.fee) : null,
        };
        if (isRenew && existingDoc?._id) {
            descriptionMeta.renewedFrom = existingDoc._id;
            descriptionMeta.renewedAt = new Date().toISOString();
        }

        const mainPayload = {
            type: 'Registration',
            issueAuthority: 'RTA',
            issueDate: formData.registrationDate,
            expiryDate: formData.expiryDate,
            description: JSON.stringify(descriptionMeta),
        };

        if (primaryRow?.fileBase64) {
            mainPayload.document = {
                name: primaryRow.fileName || 'registration-card',
                data: primaryRow.fileBase64,
                mimeType: primaryRow.fileMime || 'application/pdf',
            };
        }

        try {
            setLoading(true);

            const steps = [];
            for (const id of deletedDocIds) {
                steps.push({ op: 'delete_document', docId: id });
            }

            const shouldUpdateExisting = existingDoc?._id && !isRenew;
            if (shouldUpdateExisting) {
                steps.push({
                    op: 'put_document',
                    docId: existingDoc._id,
                    body: mainPayload,
                });
            } else {
                // Renew must create a new live row and leave the previous group for Old Documents.
                if (isRenew && existingDoc?._id) {
                    mainPayload.renewFromDocumentId = existingDoc._id;
                }
                steps.push({ op: 'post_document', body: mainPayload });
            }

            const otherRows = rows.slice(1);
            for (const r of otherRows) {
                const descriptionText = (r.description || '').trim();
                const hasFile = !!r.fileBase64;
                if (!descriptionText && !hasFile) continue;
                if (isInvoiceDocumentLabel(descriptionText)) continue;

                const basePayload = {
                    type: 'Registration Attachment',
                    issueAuthority: 'RTA',
                    issueDate: formData.registrationDate,
                    expiryDate: formData.expiryDate,
                    description: descriptionText,
                };

                // On renew, never update old attachment rows — archive them with the previous primary.
                if (r.rowDocId && !isRenew) {
                    const updatePayload = { ...basePayload };
                    if (hasFile) {
                        updatePayload.document = {
                            name: r.fileName || 'registration-attachment',
                            data: r.fileBase64,
                            mimeType: r.fileMime || 'application/pdf',
                        };
                    }
                    steps.push({ op: 'put_document', docId: r.rowDocId, body: updatePayload });
                } else if (hasFile) {
                    const createPayload = { ...basePayload };
                    createPayload.document = {
                        name: r.fileName || 'registration-attachment',
                        data: r.fileBase64,
                        mimeType: r.fileMime || 'application/pdf',
                    };
                    steps.push({ op: 'post_document', body: createPayload });
                }
            }

            const invoiceRow = formData.invoice;
            if (invoiceRow?.fileBase64) {
                const invoicePayload = {
                    type: 'Registration Attachment',
                    issueAuthority: 'RTA',
                    issueDate: formData.registrationDate,
                    expiryDate: formData.expiryDate,
                    description: 'Invoice',
                    document: {
                        name: invoiceRow.fileName || 'registration-invoice.pdf',
                        data: invoiceRow.fileBase64,
                        mimeType: invoiceRow.fileMime || 'application/pdf',
                    },
                };
                if (invoiceRow.rowDocId && !isRenew) {
                    steps.push({ op: 'put_document', docId: invoiceRow.rowDocId, body: invoicePayload });
                } else {
                    steps.push({ op: 'post_document', body: invoicePayload });
                }
            }

            const { previousRows, proposedRows } = buildVehicleProfileEditSnapshots({
                sectionId: 'registration',
                asset,
                proposedRows: buildRegistrationProposedRows(formData, { isRenew }),
            });

            const result = await saveVehicleSectionOrQueue({
                asset,
                assetId,
                sectionId: 'registration',
                action: isRenew ? 'renew' : 'edit',
                steps,
                documentId: existingDoc?._id || null,
                hrMayApplyDirectly,
                previousRows,
                proposedRows,
            });

            if (result.queued) {
                toast({
                    title: 'Saved',
                    description: isRenew
                        ? 'Mulkia renewal queued. Submit for HR approval when ready.'
                        : 'Registration changes saved. Submit for HR approval when ready.',
                });
            } else {
                toast({
                    title: isRenew ? 'Mulkia renewed' : 'Saved',
                    description: isRenew
                        ? 'New Mulkia is live. The previous document was moved to Old Documents.'
                        : 'Registration details saved successfully.',
                });
            }
            if (onSuccess) onSuccess();
            onClose();
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Error',
                description: error.response?.data?.message || 'Failed to save registration details.',
            });
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40"></div>
            <div className="relative bg-white rounded-[22px] shadow-[0_5px_20px_rgba(0,0,0,0.1)] w-full max-w-[750px] max-h-[75dvh] p-6 md:p-8 flex flex-col">
                <div className="flex items-center justify-center relative pb-3 border-b border-gray-200">
                    <h3 className="text-[calc(22px*var(--erp-ui))] font-semibold text-gray-800">
                        {isRenew ? 'Renew Mulkia' : 'Mulkia (Registration) Details'}
                    </h3>
                    <button
                        type="button"
                        onClick={onClose}
                        className="absolute right-0 text-gray-400 hover:text-gray-600"
                        disabled={loading}
                    >
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <line x1="18" y1="6" x2="6" y2="18"></line>
                            <line x1="6" y1="6" x2="18" y2="18"></line>
                        </svg>
                    </button>
                </div>

                <form onSubmit={handleSave} className="space-y-4 px-1 md:px-2 pt-4 pb-2 flex-1 overflow-y-auto modal-scroll">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Registration Date */}
                        <div className="space-y-1.5">
                            <label className="text-[calc(13px*var(--erp-ui))] font-bold text-slate-600 uppercase tracking-wide">
                                Registration Date <span className="text-red-500">*</span>
                            </label>
                            <DatePicker
                                value={formData.registrationDate}
                                onChange={(date) => setFormData((p) => ({ ...p, registrationDate: date }))}
                                placeholder="Pick date"
                                className={`w-full h-11 border-slate-200 bg-slate-50 text-slate-800 ${errors.registrationDate ? 'border-red-400 ring-2 ring-red-400/10' : ''}`}
                            />
                            {errors.registrationDate && <p className="text-[calc(11px*var(--erp-ui))] font-medium text-red-500 mt-1">{errors.registrationDate}</p>}
                        </div>

                        {/* Expiry Date */}
                        <div className="space-y-1.5">
                            <label className="text-[calc(13px*var(--erp-ui))] font-bold text-slate-600 uppercase tracking-wide">
                                Expiry Date <span className="text-red-500">*</span>
                            </label>
                            <DatePicker
                                value={formData.expiryDate}
                                onChange={(date) => setFormData((p) => ({ ...p, expiryDate: date }))}
                                placeholder="Pick date"
                                className={`w-full h-11 border-slate-200 bg-slate-50 text-slate-800 ${errors.expiryDate ? 'border-red-400 ring-2 ring-red-400/10' : ''}`}
                            />
                            {errors.expiryDate && <p className="text-[calc(11px*var(--erp-ui))] font-medium text-red-500 mt-1">{errors.expiryDate}</p>}
                        </div>
                    </div>

                    {/* Registration Documents Section */}
                    <div className="mt-6 pt-6 border-t border-slate-100 space-y-4">
                        <div className="flex items-center justify-between">
                            <h4 className="text-[calc(15px*var(--erp-ui))] font-black text-slate-900 uppercase tracking-widest">Registration Documents</h4>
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
                                        <label className="text-[calc(10px*var(--erp-ui))] font-black text-slate-400 uppercase tracking-widest px-1">
                                            {idx === 0 ? 'Document Name' : 'Document Name'} {idx === 0 && <span className="text-red-500">*</span>}
                                        </label>
                                        <input
                                            type="text"
                                            value={row.description}
                                            onChange={(e) => handleRowChange(idx, { description: e.target.value })}
                                            placeholder={idx === 0 ? "Registration Card" : "e.g. Emission Test, Police Report..."}
                                            disabled={loading}
                                            className={`w-full h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-[calc(13px*var(--erp-ui))] font-bold focus:ring-2 focus:ring-blue-500/20 outline-none ${idx === 0 && errors.cardFile && !row.description ? 'border-red-400' : ''}`}
                                        />
                                    </div>
                                    <div className="flex-1 space-y-1.5">
                                        <label className="text-[calc(10px*var(--erp-ui))] font-black text-slate-400 uppercase tracking-widest px-1">
                                            {idx === 0 ? 'Attachment' : 'Attachment'} {idx === 0 && <span className="text-red-500">*</span>}
                                        </label>
                                        <VehicleEditAttachmentField
                                            fileName={row.fileName}
                                            existingUrl={row.existingUrl}
                                            localFile={row.file}
                                            hasNewFile={!!row.fileBase64}
                                            accept={PDF_FILE_ACCEPT}
                                            disabled={loading}
                                            error={idx === 0 && !!errors.cardFile}
                                            onFileChange={(e) => handleRowFileChange(idx, e)}
                                        />
                                    </div>
                                    <div className="flex items-end pb-0.5">
                                        {idx > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => removeRow(idx)}
                                                disabled={loading}
                                                className="w-9 h-9 rounded-lg bg-rose-50 text-rose-500 hover:bg-rose-500 hover:text-white transition-all flex items-center justify-center border border-rose-100"
                                                title="Remove"
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                            {errors.cardFile && <p className="text-[calc(11px*var(--erp-ui))] font-medium text-red-500 px-1">{errors.cardFile}</p>}
                        </div>
                    </div>

                    {/* Registration Value */}
                    <div className="space-y-1.5 pt-4">
                        <label className="text-[calc(13px*var(--erp-ui))] font-bold text-slate-600 uppercase tracking-wide">
                            Registration Value
                        </label>
                        <div className="relative">
                            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-bold">AED</span>
                            <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={formData.fee}
                                onChange={(e) => setFormData((p) => ({ ...p, fee: e.target.value }))}
                                className="w-full h-11 pl-14 pr-4 rounded-xl border border-slate-200 bg-slate-50 text-slate-800 focus:ring-2 focus:ring-blue-500/20 outline-none transition-all font-semibold"
                                disabled={loading}
                                placeholder="0.00"
                            />
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <label className="text-[calc(13px*var(--erp-ui))] font-bold text-slate-600 uppercase tracking-wide">
                            Invoice Upload
                        </label>
                        <VehicleEditAttachmentField
                            fileName={formData.invoice?.fileName}
                            existingUrl={formData.invoice?.existingUrl}
                            localFile={formData.invoice?.file}
                            hasNewFile={!!formData.invoice?.fileBase64}
                            accept={PDF_FILE_ACCEPT}
                            disabled={loading}
                            emptyLabel="Click to upload PDF invoice"
                            onFileChange={handleInvoiceFileChange}
                        />
                        <p className="text-[calc(10px*var(--erp-ui))] font-medium text-slate-400 px-1">PDF only</p>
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

