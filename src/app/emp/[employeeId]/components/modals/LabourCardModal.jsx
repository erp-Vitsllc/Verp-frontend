'use client';

import { DatePicker } from "@/components/ui/date-picker";
import { useToast } from '@/hooks/use-toast';
import { NOTICE_PERIOD_DAY_OPTIONS } from '@/utils/employeeLabourCardValidation';
import { ERP_PDF_ACCEPT } from '@/utils/uploadFileTypes';

export default function LabourCardModal({
    isOpen,
    onClose,
    labourCardForm,
    setLabourCardForm,
    labourCardErrors,
    setLabourCardErrors,
    savingLabourCard,
    labourCardFileRef,
    labourContractFileRef,
    employee,
    onLabourCardFileChange,
    onLabourContractFileChange,
    onSaveLabourCard,
    validateLabourCardDateField,
    setViewingDocument,
    setShowDocumentViewer,
    isRenew = false
}) {
    const { toast } = useToast();
    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40"></div>
            <div className="relative bg-white rounded-[22px] shadow-[0_5px_20px_rgba(0,0,0,0.1)] w-full max-w-[750px] max-h-[75dvh] p-6 md:p-8 flex flex-col">
                <div className="flex items-center justify-center relative pb-3 border-b border-gray-200">
                    <h3 className="text-[calc(22px*var(--erp-ui))] font-semibold text-gray-800">
                        {isRenew ? 'Renew Labour Card' : 'Labour Card'}
                    </h3>
                    <button
                        onClick={onClose}
                        className="absolute right-0 text-gray-400 hover:text-gray-600"
                        disabled={savingLabourCard}
                    >
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <line x1="18" y1="6" x2="6" y2="18"></line>
                            <line x1="6" y1="6" x2="18" y2="18"></line>
                        </svg>
                    </button>
                </div>
                <div className="space-y-3 px-1 md:px-2 pt-4 pb-2 flex-1 overflow-y-auto modal-scroll">
                    <div className="flex flex-col gap-3">
                        <div className="flex flex-row md:flex-row items-start gap-3 border border-gray-100 rounded-xl px-4 py-2.5 bg-white">
                            <label className="text-[calc(14px*var(--erp-ui))] font-medium text-[#555555] w-full md:w-1/3 pt-2">
                                Number <span className="text-red-500">*</span>
                            </label>
                            <div className="w-full md:flex-1 flex flex-col gap-1">
                                <input
                                    type="text"
                                    value={labourCardForm.number}
                                    onChange={(e) => {
                                        setLabourCardForm(prev => ({ ...prev, number: e.target.value }));
                                        if (labourCardErrors.number) {
                                            setLabourCardErrors(prev => ({ ...prev, number: '' }));
                                        }
                                    }}
                                    className={`w-full h-10 px-3 rounded-xl border ${labourCardErrors.number ? 'border-red-400 ring-2 ring-red-400' : 'border-[#E5E7EB]'} bg-[#F7F9FC] text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-opacity-40`}
                                    disabled={savingLabourCard}
                                />
                                {labourCardErrors.number && (
                                    <p className="text-xs text-red-500">{labourCardErrors.number}</p>
                                )}
                            </div>
                        </div>
                        <div className="flex flex-row md:flex-row items-start gap-3 border border-gray-100 rounded-xl px-4 py-2.5 bg-white">
                            <label className="text-[calc(14px*var(--erp-ui))] font-medium text-[#555555] w-full md:w-1/3 pt-2">
                                Issue Date <span className="text-red-500">*</span>
                            </label>
                            <div className="w-full md:flex-1 flex flex-col gap-1">
                                <DatePicker
                                    value={labourCardForm.issueDate}
                                    onChange={(date) => {
                                        setLabourCardForm(prev => ({ ...prev, issueDate: date }));
                                        validateLabourCardDateField('issueDate', date);
                                    }}
                                    className={`${labourCardErrors.issueDate ? 'border-red-400 ring-2 ring-red-400' : 'border-[#E5E7EB]'} bg-[#F7F9FC]`}
                                    disabled={savingLabourCard}
                                />
                                {labourCardErrors.issueDate && (
                                    <p className="text-xs text-red-500">{labourCardErrors.issueDate}</p>
                                )}
                            </div>
                        </div>
                        <div className="flex flex-row md:flex-row items-start gap-3 border border-gray-100 rounded-xl px-4 py-2.5 bg-white">
                            <label className="text-[calc(14px*var(--erp-ui))] font-medium text-[#555555] w-full md:w-1/3 pt-2">
                                Expiry Date <span className="text-red-500">*</span>
                            </label>
                            <div className="w-full md:flex-1 flex flex-col gap-1">
                                <DatePicker
                                    value={labourCardForm.expiryDate}
                                    onChange={(date) => {
                                        setLabourCardForm(prev => ({ ...prev, expiryDate: date }));
                                        validateLabourCardDateField('expiryDate', date);
                                    }}
                                    className={`${labourCardErrors.expiryDate ? 'border-red-400 ring-2 ring-red-400' : 'border-[#E5E7EB]'} bg-[#F7F9FC]`}
                                    disabled={savingLabourCard}
                                />
                                {labourCardErrors.expiryDate && (
                                    <p className="text-xs text-red-500">{labourCardErrors.expiryDate}</p>
                                )}
                            </div>
                        </div>
                        {!isRenew && (
                            <div className="flex flex-row md:flex-row items-start gap-3 border border-gray-100 rounded-xl px-4 py-2.5 bg-white">
                                <label className="text-[calc(14px*var(--erp-ui))] font-medium text-[#555555] w-full md:w-1/3 pt-2">
                                    Notice Period <span className="text-red-500">*</span>
                                </label>
                                <div className="w-full md:flex-1 flex flex-col gap-1">
                                    <select
                                        value={labourCardForm.noticePeriodMonths ?? ''}
                                        onChange={(e) => {
                                            setLabourCardForm(prev => ({
                                                ...prev,
                                                noticePeriodMonths: e.target.value,
                                            }));
                                            if (labourCardErrors.noticePeriodMonths) {
                                                setLabourCardErrors(prev => {
                                                    const updated = { ...prev };
                                                    delete updated.noticePeriodMonths;
                                                    return updated;
                                                });
                                            }
                                        }}
                                        className={`w-full h-10 px-3 rounded-xl border ${labourCardErrors.noticePeriodMonths ? 'border-red-400 ring-2 ring-red-400' : 'border-[#E5E7EB]'} bg-[#F7F9FC] text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-opacity-40`}
                                        disabled={savingLabourCard}
                                    >
                                        <option value="">Select notice period</option>
                                        {NOTICE_PERIOD_DAY_OPTIONS.map((days) => (
                                            <option key={days} value={String(days)}>
                                                {days} days
                                            </option>
                                        ))}
                                    </select>
                                    {labourCardErrors.noticePeriodMonths && (
                                        <p className="text-xs text-red-500">{labourCardErrors.noticePeriodMonths}</p>
                                    )}
                                    <p className="text-xs text-gray-500">
                                        Exit date is calculated from the resignation approval date plus the selected notice period days.
                                    </p>
                                </div>
                            </div>
                        )}
                        <div className="flex flex-row md:flex-row items-start gap-3 border border-gray-100 rounded-xl px-4 py-2.5 bg-white">
                            <label className="text-[calc(14px*var(--erp-ui))] font-medium text-[#555555] w-full md:w-1/3 pt-2">
                                Document <span className="text-red-500">*</span>
                            </label>
                            <div className="w-full md:flex-1 flex flex-col gap-2">
                                <input
                                    ref={labourCardFileRef}
                                    type="file"
                                    accept={ERP_PDF_ACCEPT}
                                    onChange={onLabourCardFileChange}
                                    className={`w-full h-10 px-3 rounded-xl border ${labourCardErrors.file ? 'border-red-400 ring-2 ring-red-400' : 'border-[#E5E7EB]'} bg-[#F7F9FC] text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-opacity-40 file:mr-3 file:rounded-lg file:border-0 file:bg-white file:text-[#3B82F6] file:font-medium file:px-4 file:py-2`}
                                    disabled={savingLabourCard}
                                />
                                {labourCardErrors.file && (
                                    <p className="text-xs text-red-500">{labourCardErrors.file}</p>
                                )}
                                <p className="text-xs text-gray-500 mt-1">Upload file in PDF format only (Max 5MB)</p>
                                {labourCardForm.file && (
                                    <div className="flex items-center justify-between gap-2 text-blue-600 text-sm font-medium bg-blue-50 px-4 py-2 rounded-lg border border-blue-200">
                                        <span>{labourCardForm.file.name}</span>
                                    </div>
                                )}
                                {employee?.labourCardDetails?.document && !labourCardForm.file && !isRenew && (
                                    <div className="flex items-center justify-between gap-2 text-blue-600 text-sm font-medium bg-blue-50 px-4 py-2 rounded-lg border border-blue-200">
                                        <span>Current file: {employee.labourCardDetails.document.name || 'labour-card.pdf'}</span>
                                        <button
                                            onClick={() => {
                                                const doc = employee.labourCardDetails.document;
                                                if (doc.data) {
                                                    setViewingDocument({
                                                        data: doc.data,
                                                        name: doc.name || 'Labour Card.pdf',
                                                        mimeType: doc.mimeType || 'application/pdf'
                                                    });
                                                    setShowDocumentViewer(true);
                                                } else {
                                                    // Fetch document from server
                                                    const fetchDocument = async () => {
                                                        try {
                                                            const axiosInstance = (await import('@/utils/axios')).default;
                                                            const response = await axiosInstance.get(`/Employee/${employee.id || employee._id || employee.employeeId}/document`, {
                                                                params: { type: 'labourCard' }
                                                            });

                                                            if (response.data && response.data.data) {
                                                                setViewingDocument({
                                                                    data: response.data.data,
                                                                    name: response.data.name || 'Labour Card.pdf',
                                                                    mimeType: response.data.mimeType || 'application/pdf'
                                                                });
                                                                setShowDocumentViewer(true);
                                                            } else {
                                                                toast({ variant: 'destructive', title: 'Failed to load document', description: 'Document data was not returned from the server.' });
                                                            }
                                                        } catch (err) {
                                                            console.error('Error fetching document:', err);
                                                            toast({ variant: 'destructive', title: 'Error fetching document', description: 'Please try again.' });
                                                        }
                                                    };
                                                    fetchDocument();
                                                }
                                            }}
                                            className="text-blue-600 hover:text-blue-700 text-xs font-medium"
                                        >
                                            View
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                        <div className="flex flex-row md:flex-row items-start gap-3 border border-gray-100 rounded-xl px-4 py-2.5 bg-white">
                            <label className="text-[calc(14px*var(--erp-ui))] font-medium text-[#555555] w-full md:w-1/3 pt-2">
                                Labour Contract Attachment {isRenew ? <span className="text-red-500">*</span> : null}
                            </label>
                            <div className="w-full md:flex-1 flex flex-col gap-2">
                                <input
                                    ref={labourContractFileRef}
                                    type="file"
                                    accept={ERP_PDF_ACCEPT}
                                    onChange={onLabourContractFileChange}
                                    className={`w-full h-10 px-3 rounded-xl border ${labourCardErrors.contractFile ? 'border-red-400 ring-2 ring-red-400' : 'border-[#E5E7EB]'} bg-[#F7F9FC] text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-opacity-40 file:mr-3 file:rounded-lg file:border-0 file:bg-white file:text-[#3B82F6] file:font-medium file:px-4 file:py-2`}
                                    disabled={savingLabourCard}
                                />
                                {labourCardErrors.contractFile && (
                                    <p className="text-xs text-red-500">{labourCardErrors.contractFile}</p>
                                )}
                                <p className="text-xs text-gray-500 mt-1">
                                    {isRenew
                                        ? 'Upload a new labour contract PDF (Max 5MB). Required for renewal.'
                                        : 'Upload PDF only (Max 5MB). Optional to save — required for profile activation (100%).'}
                                </p>
                                {labourCardForm.contractFile && (
                                    <div className="flex items-center justify-between gap-2 text-blue-600 text-sm font-medium bg-blue-50 px-4 py-2 rounded-lg border border-blue-200">
                                        <span>{labourCardForm.contractFile.name}</span>
                                    </div>
                                )}
                                {employee?.labourCardDetails?.labourContractAttachment && !labourCardForm.contractFile && !isRenew && (
                                    <div className="flex items-center justify-between gap-2 text-blue-600 text-sm font-medium bg-blue-50 px-4 py-2 rounded-lg border border-blue-200">
                                        <span>Current file: {employee.labourCardDetails.labourContractAttachment.name || 'labour-contract.pdf'}</span>
                                        <button
                                            onClick={() => {
                                                const doc = employee.labourCardDetails.labourContractAttachment;
                                                if (doc?.url || doc?.data) {
                                                    setViewingDocument({
                                                        data: doc.url || doc.data,
                                                        name: doc.name || 'Labour Contract.pdf',
                                                        mimeType: doc.mimeType || 'application/pdf'
                                                    });
                                                    setShowDocumentViewer(true);
                                                }
                                            }}
                                            className="text-blue-600 hover:text-blue-700 text-xs font-medium"
                                        >
                                            View
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
                <div className="flex items-center justify-end gap-4 px-6 py-4 border-t border-gray-100">
                    <button
                        onClick={onClose}
                        className="text-red-500 hover:text-red-600 font-semibold text-sm transition-colors"
                        disabled={savingLabourCard}
                    >
                        Cancel
                    </button>
                    <button
                        onClick={onSaveLabourCard}
                        className="px-6 py-2 rounded-lg bg-[#4C6FFF] text-white font-semibold text-sm hover:bg-[#3A54D4] transition-colors disabled:opacity-50"
                        disabled={savingLabourCard}
                    >
                        {savingLabourCard ? 'Saving...' : (isRenew ? 'Renew' : 'Save')}
                    </button>
                </div>
            </div>
        </div>
    );
}


