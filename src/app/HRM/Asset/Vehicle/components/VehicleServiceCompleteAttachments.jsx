'use client';

import { useState } from 'react';
import { Download, Eye, Plus, Upload } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { openAttachmentInNewTab, loadStorageFileBlob } from '@/utils/attachmentPreview';
import { ERP_PDF_ACCEPT } from '@/utils/uploadFileTypes';

function CompleteDocField({ label, fileName, existingUrl, disabled, onFile }) {
    const { toast } = useToast();
    const [viewing, setViewing] = useState(false);
    const filled = !!(fileName || existingUrl);

    const handleView = async () => {
        if (!existingUrl || viewing) return;
        setViewing(true);
        try {
            const result = await openAttachmentInNewTab(existingUrl, {
                name: fileName || label || 'Document.pdf',
                mimeType: 'application/pdf',
            });
            if (!result?.ok) {
                toast({
                    variant: 'destructive',
                    title: 'Cannot open document',
                    description: result?.error || 'Attachment is unavailable. Try re-uploading the file.',
                });
            }
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Cannot open document',
                description: error?.message || 'Attachment is unavailable.',
            });
        } finally {
            setViewing(false);
        }
    };

    const downloadFile = async () => {
        if (!existingUrl) return;
        try {
            const blob = await loadStorageFileBlob(existingUrl);
            const href = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = href;
            link.download = fileName || label || 'document.pdf';
            document.body.appendChild(link);
            link.click();
            link.remove();
            URL.revokeObjectURL(href);
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Cannot download document',
                description: error?.message || 'Attachment is unavailable.',
            });
        }
    };

    if (!filled) {
        return (
            <label
                className={`flex h-10 w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-400 ${
                    disabled ? 'cursor-default bg-slate-50' : 'cursor-pointer hover:bg-slate-50'
                }`}
            >
                <Upload size={16} className="shrink-0 text-slate-400" />
                <span>Upload Document</span>
                {!disabled ? (
                    <input
                        type="file"
                        className="sr-only"
                        accept={ERP_PDF_ACCEPT}
                        disabled={disabled}
                        onChange={(e) => {
                            onFile(e.target.files?.[0]);
                            e.target.value = '';
                        }}
                    />
                ) : null}
            </label>
        );
    }

    return (
        <div className="flex h-10 w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-3">
            <Upload size={16} className="shrink-0 text-slate-400" />
            <span className="min-w-0 flex-1 truncate text-sm font-normal text-slate-800">{fileName || label}</span>
            {existingUrl ? (
                <>
                    <button
                        type="button"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-50 hover:text-slate-800 disabled:opacity-50"
                        aria-label={`View ${label}`}
                        disabled={viewing}
                        onClick={() => void handleView()}
                    >
                        <Eye size={15} />
                    </button>
                    <button
                        type="button"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-50 hover:text-slate-800"
                        aria-label={`Download ${label}`}
                        onClick={() => void downloadFile()}
                    >
                        <Download size={15} />
                    </button>
                </>
            ) : null}
            {!disabled ? (
                <label className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-xs font-normal text-blue-600 hover:text-blue-700">
                    Change
                    <input
                        type="file"
                        className="sr-only"
                        accept={ERP_PDF_ACCEPT}
                        disabled={disabled}
                        onChange={(e) => {
                            onFile(e.target.files?.[0]);
                            e.target.value = '';
                        }}
                    />
                </label>
            ) : null}
        </div>
    );
}

export default function VehicleServiceCompleteAttachments({
    garageReportName,
    existingGarageReportUrl,
    garageInvoiceName,
    existingGarageInvoiceUrl,
    otherDocs = [],
    disabled = false,
    onGarageReport,
    onGarageInvoice,
    onAddOtherDoc,
    onRemoveOtherDoc,
    onUpdateOtherDoc,
    onOtherDocFile,
}) {
    const rows = Array.isArray(otherDocs) ? otherDocs : [];

    return (
        <div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                    <p className="mb-1.5 text-sm font-normal text-slate-600">Garage Report</p>
                    <CompleteDocField
                        label="Garage Report"
                        fileName={garageReportName}
                        existingUrl={existingGarageReportUrl}
                        disabled={disabled}
                        onFile={onGarageReport}
                    />
                </div>
                <div>
                    <p className="mb-1.5 text-sm font-normal text-slate-600">Garage Invoice *</p>
                    <CompleteDocField
                        label="Garage Invoice"
                        fileName={garageInvoiceName}
                        existingUrl={existingGarageInvoiceUrl}
                        disabled={disabled}
                        onFile={onGarageInvoice}
                    />
                </div>
            </div>

            {rows.length ? (
                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {rows.map((row, index) => (
                        <div key={row.id} className="relative">
                            {!disabled ? (
                                <button
                                    type="button"
                                    onClick={() => onRemoveOtherDoc?.(row.id)}
                                    className="absolute right-0 top-0 rounded px-1 text-sm leading-none text-red-500 hover:bg-red-50"
                                    title="Remove"
                                >
                                    {'\u00d7'}
                                </button>
                            ) : null}
                            {disabled ? (
                                <p className="mb-1.5 pr-4 text-sm font-normal text-slate-600">
                                    {row.docType || `Attachment ${index + 1}`}
                                </p>
                            ) : (
                                <input
                                    type="text"
                                    className="mb-1.5 w-full border-0 bg-transparent p-0 pr-4 text-sm font-normal text-slate-600 placeholder:text-slate-400 focus:outline-none focus:ring-0"
                                    value={row.docType || ''}
                                    onChange={(e) => onUpdateOtherDoc?.(row.id, { docType: e.target.value })}
                                    placeholder="Attachment name"
                                />
                            )}
                            <CompleteDocField
                                label={row.docType || `Attachment ${index + 1}`}
                                fileName={row.name}
                                existingUrl={row.existingUrl}
                                disabled={disabled}
                                onFile={(file) => onOtherDocFile?.(row.id, file)}
                            />
                        </div>
                    ))}
                </div>
            ) : null}

            {!disabled ? (
                <div className="mt-3">
                    <button
                        type="button"
                        onClick={onAddOtherDoc}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-700 hover:bg-slate-50"
                        title="Add more attachment"
                    >
                        <Plus size={16} />
                        Add attachment
                    </button>
                </div>
            ) : null}
        </div>
    );
}
