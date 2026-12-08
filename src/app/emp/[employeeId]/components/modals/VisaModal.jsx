'use client';

import { useState, useEffect, useMemo } from 'react';
import { DatePicker } from "@/components/ui/date-picker";
import axiosInstance from '@/utils/axios';
import {
    EMPLOYEE_VISA_TYPES,
    validateEmployeeVisaFile,
    validateEmployeeVisaForm,
    visaTypeLabel,
} from '@/utils/employeeVisaValidation';
import { ERP_PDF_ACCEPT } from '@/utils/uploadFileTypes';


export default function VisaModal({
    isOpen,
    onClose,
    initialData,
    onVisaSubmit,
    selectedVisaType,
    selectedVisaLabel,
    employee,
    setViewingDocument,
    setShowDocumentViewer,
    isRenewing,
    isProfileActive = false,
    viewerIsDesignatedFlowchartHr = false,
    existingEmploymentNumbers = [],
    numberLocked = false,
    visaTypes = EMPLOYEE_VISA_TYPES,
    onVisaTypeChange = null,
    replacingVisaType = null,
}) {
    const [localForm, setLocalForm] = useState({
        number: '',
        issueDate: '',
        expiryDate: '',
        sponsor: '',
        file: null,
        fileBase64: '',
        fileName: '',
        fileMime: ''
    });
    const [localErrors, setLocalErrors] = useState({});
    const [saving, setSaving] = useState(false);
    const [isOtherSponsor, setIsOtherSponsor] = useState(false);
    const [companies, setCompanies] = useState([]);

    useEffect(() => {
        const fetchCompanies = async () => {
            try {
                const response = await axiosInstance.get('/Company');
                const fetchedCompanies = response.data.companies || response.data;
                setCompanies(Array.isArray(fetchedCompanies) ? fetchedCompanies : []);
            } catch (error) {
                console.error("Failed to fetch companies", error);
            }
        };
        fetchCompanies();
    }, []);

    const activeCompanyNames = useMemo(
        () => companies
            .filter((c) => String(c.status || 'Active').toLowerCase() === 'active')
            .map((c) => c.name)
            .filter(Boolean),
        [companies],
    );

    useEffect(() => {
        if (isOpen && selectedVisaType) {
            const initialSponsor = initialData?.sponsor || '';
            const isKnownCompany = activeCompanyNames.includes(initialSponsor);
            const isEmploymentVisa = selectedVisaType === 'employment';
            const isSpouseVisa = selectedVisaType === 'spouse';

            if (initialData) {
                setLocalForm({
                    number: initialData.number || '',
                    issueDate: initialData.issueDate || '',
                    expiryDate: initialData.expiryDate || '',
                    sponsor: isEmploymentVisa
                        ? (isKnownCompany ? initialSponsor : '')
                        : initialSponsor,
                    file: null,
                    fileBase64: initialData.fileBase64 || '',
                    fileName: initialData.fileName || '',
                    fileMime: initialData.fileMime || ''
                });
                setIsOtherSponsor(
                    isSpouseVisa && initialSponsor !== '' && !isKnownCompany,
                );
            } else {
                setLocalForm({
                    number: '',
                    issueDate: '',
                    expiryDate: '',
                    sponsor: '',
                    file: null,
                    fileBase64: '',
                    fileName: '',
                    fileMime: ''
                });
                setIsOtherSponsor(false);
            }
            setLocalErrors({});
        }
    }, [isOpen, selectedVisaType, initialData, activeCompanyNames]);


    const handleLocalChange = (field, value) => {
        if (field === 'number' && numberLocked) return;

        let processedValue = value;
        // Apply input restrictions
        if (field === 'number') {
            processedValue = value.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
        }

        setLocalForm(prev => ({ ...prev, [field]: processedValue }));

        if (localErrors[field]) {
            setLocalErrors(prev => {
                const updated = { ...prev };
                delete updated[field];
                return updated;
            });
        }
    };

    const calculateDuration = (start, end) => {
        if (!start || !end) return '';
        const startDate = new Date(start);
        const endDate = new Date(end);
        let months = (endDate.getFullYear() - startDate.getFullYear()) * 12 + (endDate.getMonth() - startDate.getMonth());
        if (endDate.getDate() < startDate.getDate()) months--;

        const years = Math.floor(months / 12);
        const remainingMonths = months % 12;

        let text = `${months} Month${months !== 1 ? 's' : ''}`;
        if (years > 0) {
            text += ` (${years} Year${years > 1 ? 's' : ''}`;
            if (remainingMonths > 0) text += ` ${remainingMonths} Month${remainingMonths > 1 ? 's' : ''}`;
            text += ')';
        }
        return text;
    };

    const handleSponsorSelection = (e) => {
        const val = e.target.value;
        if (val === 'Other') {
            setIsOtherSponsor(true);
            setLocalForm(prev => ({ ...prev, sponsor: '' }));
        } else {
            setIsOtherSponsor(false);
            setLocalForm(prev => ({ ...prev, sponsor: val }));
        }
    };

    const handleFileChange = (e) => {
        const file = e.target.files?.[0];
        if (!file) {
            setLocalForm(prev => ({ ...prev, file: null }));
            return;
        }

        const fileCheck = validateEmployeeVisaFile({ file });
        if (!fileCheck.isValid) {
            setLocalErrors(prev => ({ ...prev, file: fileCheck.error }));
            e.target.value = '';
            return;
        }

        setLocalForm(prev => ({ ...prev, file }));
        if (localErrors.file) {
            setLocalErrors(prev => {
                const updated = { ...prev };
                delete updated.file;
                return updated;
            });
        }
    };


    const validateForm = () => {
        const errors = validateEmployeeVisaForm(localForm, selectedVisaType, {
            requireUniqueEmploymentNumber: selectedVisaType === 'employment',
            existingEmploymentNumbers,
            existingEmploymentNumber: employee?.visaDetails?.employment?.number || '',
            requireFile: true,
        });

        if (isRenewing && localForm.issueDate) {
            const renewSourceType = replacingVisaType || selectedVisaType;
            // Skip the issue date comparison if:
            // - The source visa is a visit visa
            // - The target visa is a visit visa
            // - Renewing to an employment visa and a visit visa is present on file.
            const isVisitToEmployment = 
                renewSourceType === 'visit' || 
                selectedVisaType === 'visit' ||
                (selectedVisaType === 'employment' && (renewSourceType === 'visit' || !!employee?.visaDetails?.visit?.number));
            if (!isVisitToEmployment) {
                const existingExpiryRaw = employee?.visaDetails?.[renewSourceType]?.expiryDate;
                if (existingExpiryRaw) {
                    const issueDate = new Date(localForm.issueDate);
                    const existingExpiry = new Date(existingExpiryRaw);
                    issueDate.setHours(0, 0, 0, 0);
                    existingExpiry.setHours(0, 0, 0, 0);
                    if (issueDate <= existingExpiry) {
                        errors.issueDate = 'Renewed visa issue date must be greater than existing visa expiry date';
                    }
                }
            }
        }

        if (selectedVisaType === 'employment' && !errors.sponsor) {
            if (!activeCompanyNames.includes(localForm.sponsor)) {
                errors.sponsor = 'Please select a company from the list';
            }
        }

        setLocalErrors(errors);
        return Object.keys(errors).length === 0;
    };

    const modalTitle = useMemo(
        () => selectedVisaLabel || visaTypeLabel(selectedVisaType),
        [selectedVisaLabel, selectedVisaType],
    );

    const needsHrApproval = isProfileActive && !viewerIsDesignatedFlowchartHr;
    const submitLabel = useMemo(() => {
        if (needsHrApproval) return 'Send for Approval';
        if (isRenewing) return 'Renew';
        return 'Save';
    }, [needsHrApproval, isRenewing]);

    const handleSubmit = async () => {
        if (saving) return;
        if (!validateForm()) return;
        setSaving(true);
        try {
            await onVisaSubmit(localForm);
        } finally {
            setSaving(false);
        }
    };

    if (!isOpen || !selectedVisaType) return null;

    const inputs = [
        { label: 'Visa Number', field: 'number', type: 'text', required: true },
        { label: 'Issue Date', field: 'issueDate', type: 'date', required: true },
        { label: 'Expiry Date', field: 'expiryDate', type: 'date', required: true },
        ...(selectedVisaType === 'employment'
            ? [{ label: 'Visa Sponsor', field: 'sponsor', type: 'sponsor_company_select', required: true }]
            : []),
        ...(selectedVisaType === 'spouse'
            ? [{ label: 'Visa Sponsor', field: 'sponsor', type: 'sponsor_select', required: true }]
            : []),
        { label: 'Visa Copy Upload', field: 'file', type: 'file', required: true }
    ];

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40"></div>
            <div className="relative w-full max-w-4xl bg-white rounded-[22px] shadow-[0_5px_20px_rgba(0,0,0,0.1)] max-h-[80dvh] flex flex-col">
                <div className="flex flex-col gap-2 border-b border-gray-200 p-6 md:flex-row md:items-center md:justify-between">
                    <div>
                        <h3 className="text-2xl font-semibold text-gray-800">{modalTitle}</h3>
                        <p className="text-sm text-gray-500">{modalTitle} details</p>
                    </div>
                    <button
                        onClick={onClose}
                        disabled={saving}
                        className={`text-gray-400 hover:text-gray-600 self-start md:self-auto ${saving ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <line x1="18" y1="6" x2="6" y2="18"></line>
                            <line x1="6" y1="6" x2="18" y2="18"></line>
                        </svg>
                    </button>
                </div>

                {/* Alerts Section */}
                <div className="px-6 pt-0 pb-2 space-y-3">
                    {/* Alert: Visa Expired */}
                    {(() => {
                        const expiryDate = localForm.expiryDate ? new Date(localForm.expiryDate) : (initialData?.expiryDate ? new Date(initialData.expiryDate) : null);
                        const today = new Date();
                        today.setHours(0, 0, 0, 0);

                        if (expiryDate && expiryDate < today) {
                            return (
                                <div className="flex items-start gap-3 p-4 rounded-xl bg-red-50 border border-red-100 text-red-700">
                                    <svg className="w-5 h-5 mt-0.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                    </svg>
                                    <div>
                                        <h4 className="font-semibold text-sm">Visa Expired</h4>
                                        <p className="text-sm mt-1 opacity-90">
                                            This visa expired on {expiryDate.toISOString().split('T')[0]}. Please upload renewed visa details.
                                        </p>
                                    </div>
                                </div>
                            );
                        }
                        return null;
                    })()}
                </div>

                <div className="flex-1 overflow-y-auto p-6 space-y-6 pt-2">
                    <div className="space-y-3">
                        {isRenewing && typeof onVisaTypeChange === 'function' ? (
                            <div className="flex flex-row items-start gap-3 border border-gray-100 rounded-xl px-4 py-2.5 bg-white">
                                <label className="text-[calc(14px*var(--erp-ui))] font-medium text-[#555555] w-full md:w-1/3 pt-2">
                                    Visa Type <span className="text-red-500">*</span>
                                </label>
                                <div className="w-full md:flex-1">
                                    <select
                                        value={selectedVisaType}
                                        onChange={(e) => onVisaTypeChange(e.target.value)}
                                        className="w-full h-10 px-3 rounded-xl border border-[#E5E7EB] bg-[#F7F9FC] text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-opacity-40"
                                        disabled={saving}
                                    >
                                        {visaTypes.map((type) => (
                                            <option key={type.key} value={type.key}>
                                                {type.label}
                                            </option>
                                        ))}
                                    </select>
                                    {replacingVisaType && replacingVisaType !== selectedVisaType ? (
                                        <p className="text-xs text-blue-600 mt-1">
                                            Replacing {visaTypeLabel(replacingVisaType)} with {visaTypeLabel(selectedVisaType)}.
                                        </p>
                                    ) : null}
                                </div>
                            </div>
                        ) : null}
                        {inputs.map((input) => (
                            <div key={`${selectedVisaType}-${input.field}`} className="flex flex-row items-start gap-3 border border-gray-100 rounded-xl px-4 py-2.5 bg-white">
                                <label className="text-[calc(14px*var(--erp-ui))] font-medium text-[#555555] w-full md:w-1/3 pt-2">
                                    {input.label} {input.required && <span className="text-red-500">*</span>}
                                </label>
                                <div className="w-full md:flex-1 flex flex-col gap-1">
                                    {input.type === 'file' ? (
                                        <input
                                            type="file"
                                            accept={ERP_PDF_ACCEPT}
                                            onChange={handleFileChange}
                                            className={`w-full h-10 px-3 rounded-xl border ${localErrors.file ? 'border-red-400 ring-2 ring-red-400' : 'border-[#E5E7EB]'} bg-[#F7F9FC] text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-opacity-40 file:mr-3 file:rounded-lg file:border-0 file:bg-white file:text-[#3B82F6] file:font-medium file:px-4 file:py-2`}
                                            disabled={saving}
                                        />
                                    ) : input.type === 'date' ? (
                                        <DatePicker
                                            value={localForm[input.field]}
                                            onChange={(val) => handleLocalChange(input.field, val)}
                                            className={`w-full ${localErrors[input.field] ? 'border-red-400 ring-2 ring-red-400' : 'border-[#E5E7EB]'}`}
                                            disabled={saving}
                                        />
                                    ) : input.type === 'sponsor_company_select' ? (
                                        <div className="flex flex-col gap-2">
                                            <select
                                                value={localForm.sponsor || ''}
                                                onChange={(e) => handleLocalChange('sponsor', e.target.value)}
                                                className={`w-full h-10 px-3 rounded-xl border ${localErrors.sponsor ? 'border-red-400 ring-2 ring-red-400' : 'border-[#E5E7EB]'} bg-[#F7F9FC] text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-opacity-40`}
                                                disabled={saving}
                                            >
                                                <option value="">Select Sponsor</option>
                                                {companies
                                                    .filter((c) => String(c.status || 'Active').toLowerCase() === 'active')
                                                    .map((company) => (
                                                        <option key={company._id} value={company.name}>
                                                            {company.name}
                                                        </option>
                                                    ))}
                                            </select>
                                            <p className="text-xs text-gray-500">Select the sponsoring company from the list.</p>
                                        </div>
                                    ) : input.type === 'sponsor_select' ? (
                                        <div className="flex flex-col gap-2">
                                            <div className="flex items-center gap-2">
                                                <select
                                                    value={isOtherSponsor ? 'Other' : (localForm.sponsor || '')}
                                                    onChange={handleSponsorSelection}
                                                    className={`flex-1 h-10 px-3 rounded-xl border ${localErrors.sponsor ? 'border-red-400 ring-2 ring-red-400' : 'border-[#E5E7EB]'} bg-[#F7F9FC] text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-opacity-40`}
                                                    disabled={saving}
                                                >
                                                    <option value="">Select Sponsor</option>
                                                    {companies
                                                        .filter((c) => String(c.status || 'Active').toLowerCase() === 'active')
                                                        .map((company) => (
                                                            <option key={company._id} value={company.name}>
                                                                {company.name}
                                                            </option>
                                                        ))}
                                                    <option value="Other">Other +</option>
                                                </select>
                                                {isOtherSponsor && (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setIsOtherSponsor(false);
                                                            setLocalForm((prev) => ({ ...prev, sponsor: '' }));
                                                        }}
                                                        className="text-xs text-blue-600 hover:underline font-medium"
                                                    >
                                                        Back to list
                                                    </button>
                                                )}
                                            </div>
                                            {isOtherSponsor && (
                                                <input
                                                    type="text"
                                                    placeholder="Enter sponsor name"
                                                    value={localForm.sponsor || ''}
                                                    onChange={(e) => handleLocalChange('sponsor', e.target.value)}
                                                    className={`w-full h-10 px-3 rounded-xl border ${localErrors.sponsor ? 'border-red-400 ring-2 ring-red-400' : 'border-[#E5E7EB]'} bg-[#F7F9FC] text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-opacity-40`}
                                                    disabled={saving}
                                                    autoFocus
                                                />
                                            )}
                                            <p className="text-xs text-gray-500">
                                                Select a company or choose Other + to enter a custom sponsor name.
                                            </p>
                                        </div>
                                    ) : (
                                        <>
                                            <input
                                                type={input.type}
                                                value={localForm[input.field] || ''}
                                                onChange={(e) => handleLocalChange(input.field, e.target.value)}
                                                readOnly={input.field === 'number' && numberLocked}
                                                className={`w-full h-10 px-3 rounded-xl border ${localErrors[input.field] ? 'border-red-400 ring-2 ring-red-400' : 'border-[#E5E7EB]'} ${input.field === 'number' && numberLocked ? 'bg-gray-100 text-gray-700 cursor-not-allowed opacity-90' : 'bg-[#F7F9FC] text-gray-800'} focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-opacity-40`}
                                                disabled={saving}
                                            />
                                            {input.field === 'number' && numberLocked && (
                                                <p className="text-xs text-gray-500">
                                                    Visa number cannot be changed after it is saved.
                                                </p>
                                            )}
                                        </>
                                    )}
                                    {input.field === 'expiryDate' && localForm.issueDate && localForm.expiryDate && (
                                        <p className="text-xs text-blue-600 font-medium mt-1">
                                            Duration: {calculateDuration(localForm.issueDate, localForm.expiryDate)}
                                        </p>
                                    )}
                                    {localErrors[input.field] && (
                                        <p className="text-xs text-red-500">{localErrors[input.field]}</p>
                                    )}
                                    {input.type === 'file' && (
                                        <p className="text-xs text-gray-500 mt-1">Upload file in PDF format only (Max 5MB)</p>
                                    )}
                                    {input.field === 'file' && (localForm.file || localForm.fileName) && (
                                        <div className="flex items-center justify-between gap-2 text-blue-600 text-sm font-medium bg-blue-50 px-4 py-2 rounded-lg border border-blue-200">
                                            <div className="flex items-center gap-2">
                                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                    <path d="M20 6L9 17l-5-5"></path>
                                                </svg>
                                                <span>
                                                    {localForm.file ? localForm.file.name : (localForm.fileName || `${selectedVisaType}_visa.pdf`)}
                                                    {localForm.file ? ' (New)' : ' (Current)'}
                                                </span>
                                            </div>
                                            {((localForm.fileBase64 || localForm.file) && setViewingDocument) && (
                                                <button
                                                    onClick={() => {
                                                        if (localForm.file) {
                                                            const reader = new FileReader();
                                                            reader.onload = (e) => {
                                                                const base64 = e.target.result.split(',')[1];
                                                                setViewingDocument({
                                                                    data: base64,
                                                                    name: localForm.file.name,
                                                                    mimeType: localForm.file.type || 'application/pdf'
                                                                });
                                                                setShowDocumentViewer(true);
                                                            };
                                                            reader.readAsDataURL(localForm.file);
                                                        } else {
                                                            setViewingDocument({
                                                                data: localForm.fileBase64,
                                                                name: localForm.fileName || `${selectedVisaType} Visa Document`,
                                                                mimeType: localForm.fileMime || 'application/pdf'
                                                            });
                                                            setShowDocumentViewer(true);
                                                        }
                                                    }}
                                                    className="text-blue-600 hover:text-blue-700 text-xs font-medium underline"
                                                >
                                                    View
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>

                    <div className="rounded-2xl border border-amber-100 bg-amber-50 p-4 text-sm text-amber-700">
                        <p className="font-semibold mb-1">Note:</p>
                        <p>Visa requirements apply only if the employee&apos;s nationality is not UAE. Ensure the uploaded copy is clear and legible.</p>
                    </div>
                </div>
                <div className="flex items-center justify-end gap-4 border-t border-gray-200 px-6 py-4">
                    <button
                        onClick={onClose}
                        className="text-red-500 hover:text-red-600 font-semibold text-sm"
                        disabled={saving}
                    >
                        Cancel
                    </button>
                    <button
                        onClick={handleSubmit}
                        className="rounded-lg bg-blue-600 px-6 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                        disabled={saving}
                    >
                        {saving ? `${submitLabel}...` : submitLabel}
                    </button>
                </div>
            </div>
        </div>
    );
}
