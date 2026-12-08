'use client';

import dynamic from 'next/dynamic';

const PhoneInputField = dynamic(() => import('@/components/ui/phone-input'), {
    ssr: false,
    loading: () => <div className="h-10 w-full bg-[#F7F9FC] border border-[#E5E7EB] rounded-xl animate-pulse" />
});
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
import { DatePicker } from "@/components/ui/date-picker";

export default function BasicDetailsModal({
    isOpen,
    onClose,
    editForm,
    setEditForm,
    editFormErrors,
    setEditFormErrors,
    updating,
    checkingWhatsApp = false,
    editCountryCode,
    setEditCountryCode,
    allCountriesOptions,
    DEFAULT_PHONE_COUNTRY,
    onEditChange,
    onUpdate,
    onRequestUpdate,
    onValidateWhatsApp,
    confirmUpdateOpen,
    setConfirmUpdateOpen,
    whatsappRegistered = false,
    whatsappInvalid = false,
}) {
    if (!isOpen) return null;

    const busy = updating || checkingWhatsApp;

    return (
        <>
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                <div className="absolute inset-0 bg-black/40"></div>
                <div className="relative bg-white rounded-[22px] shadow-[0_5px_20px_rgba(0,0,0,0.1)] w-full max-w-[750px] max-h-[75dvh] p-6 md:p-8 flex flex-col">
                    <div className="flex items-center justify-center relative pb-3 border-b border-gray-200">
                        <h3 className="text-[calc(22px*var(--erp-ui))] font-semibold text-gray-800">Basic Details</h3>
                        <button
                            onClick={() => {
                                if (!busy) {
                                    onClose();
                                    setEditFormErrors({});
                                }
                            }}
                            disabled={busy}
                            className="absolute right-0 text-gray-400 hover:text-gray-600 disabled:opacity-50"
                        >
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <line x1="18" y1="6" x2="6" y2="18"></line>
                                <line x1="6" y1="6" x2="18" y2="18"></line>
                            </svg>
                        </button>
                    </div>
                    <div className="space-y-3 pr-2 max-h-[70dvh] overflow-y-auto modal-scroll">
                        <div className="space-y-3">
                            {[
                                { label: 'Employee ID', field: 'employeeId', type: 'text', readOnly: true },
                                { label: 'First Name', field: 'firstName', type: 'text', required: true },
                                { label: 'Last Name', field: 'lastName', type: 'text', required: true },
                                { label: 'Email', field: 'email', type: 'email', required: true },
                                { label: 'Contact Number', field: 'contactNumber', type: 'phone', required: true },
                                { label: 'WhatsApp Number', field: 'whatsappNumber', type: 'phone', required: false, placeholder: 'Enter WhatsApp number' },

                                { label: 'Date of Birth', field: 'dateOfBirth', type: 'date', required: true, placeholder: 'dd/mm/yyyy' },
                                {
                                    label: 'Marital Status',
                                    field: 'maritalStatus',
                                    type: 'select',
                                    required: true,
                                    options: [
                                        { value: '', label: 'Select Marital Status' },
                                        { value: 'single', label: 'Single' },
                                        { value: 'married', label: 'Married' },
                                    ]
                                },
                                ...(editForm.maritalStatus === 'married' ? [
                                    { label: 'Number of Dependents', field: 'numberOfDependents', type: 'number', required: true, placeholder: 'Enter number of dependents' }
                                ] : []),
                                { label: 'Father\'s Name', field: 'fathersName', type: 'text', required: true },
                                {
                                    label: 'Nationality',
                                    field: 'nationality',
                                    type: 'select',
                                    required: true,
                                    options: [
                                        { value: '', label: 'Select Nationality' },
                                        ...allCountriesOptions
                                    ]
                                }
                            ].map((input) => (
                                <div key={input.field} className="flex flex-col md:flex-row md:items-start gap-3 border border-gray-100 rounded-2xl px-4 py-3 bg-white transition-all">
                                    <label className="text-[calc(14px*var(--erp-ui))] font-medium text-[#555555] w-full md:w-1/3 md:pt-2">
                                        {input.label} {input.required && <span className="text-red-500">*</span>}
                                    </label>
                                    <div className="w-full md:flex-1 flex flex-col gap-1">
                                        {input.type === 'phone' ? (
                                            <>
                                                <div className={input.field === 'whatsappNumber' ? 'flex flex-wrap items-start gap-2' : ''}>
                                                    <div className={input.field === 'whatsappNumber' ? 'flex-1 min-w-0' : 'w-full'}>
                                                        <PhoneInputField
                                                            key={input.field}
                                                            defaultCountry={DEFAULT_PHONE_COUNTRY}
                                                            name={input.field}
                                                            autoComplete={input.field === 'whatsappNumber' ? 'section-whatsapp tel' : 'section-contact tel'}
                                                            value={editForm[input.field]}
                                                            onChange={(value, country) => onEditChange(input.field, value, country)}
                                                            placeholder={input.field === 'whatsappNumber' ? 'Enter WhatsApp number' : (input.placeholder || 'Enter contact number')}
                                                            disabled={busy}
                                                            error={input.field === 'whatsappNumber' ? '' : editFormErrors[input.field]}
                                                            showValidatedBadge={input.field !== 'whatsappNumber'}
                                                        />
                                                    </div>
                                                    {input.field === 'whatsappNumber' && (
                                                        <div className="flex items-center gap-2 shrink-0 pt-0.5">
                                                            <button
                                                                type="button"
                                                                onClick={onValidateWhatsApp}
                                                                disabled={busy || !String(editForm.whatsappNumber || '').trim()}
                                                                className="h-11 px-4 rounded-xl bg-[#4C6FFF] text-white text-sm font-semibold hover:bg-[#3A54D4] transition-colors disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2"
                                                            >
                                                                {checkingWhatsApp ? (
                                                                    <>
                                                                        <span className="h-4 w-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                                                                        Sending...
                                                                    </>
                                                                ) : 'Validate'}
                                                            </button>
                                                            {whatsappRegistered && !checkingWhatsApp && (
                                                                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-green-100 text-green-600" title="Valid WhatsApp number">
                                                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                                                                        <polyline points="20 6 9 17 4 12"></polyline>
                                                                    </svg>
                                                                </span>
                                                            )}
                                                            {whatsappInvalid && !checkingWhatsApp && (
                                                                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-red-100 text-red-600" title="Not a valid WhatsApp number">
                                                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                                                                        <line x1="18" y1="6" x2="6" y2="18"></line>
                                                                        <line x1="6" y1="6" x2="18" y2="18"></line>
                                                                    </svg>
                                                                </span>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                                {input.field === 'whatsappNumber' && checkingWhatsApp && (
                                                    <p className="text-xs text-blue-600 mt-1">Sending welcome message to this number…</p>
                                                )}
                                                {input.field === 'whatsappNumber' && whatsappRegistered && !checkingWhatsApp && (
                                                    <p className="text-xs text-green-600 mt-1">Valid WhatsApp number</p>
                                                )}
                                                {input.field === 'whatsappNumber' && editFormErrors[input.field] && (
                                                    <p className="text-xs text-red-500 mt-1">{editFormErrors[input.field]}</p>
                                                )}
                                            </>
                                        ) : input.type === 'select' ? (
                                            <div className="flex flex-col gap-1 w-full">
                                                <select
                                                    value={editForm[input.field]}
                                                    onChange={(e) => {
                                                        onEditChange(input.field, e.target.value);
                                                        if (editFormErrors[input.field]) {
                                                            setEditFormErrors(prev => {
                                                                const updated = { ...prev };
                                                                delete updated[input.field];
                                                                return updated;
                                                            });
                                                        }
                                                    }}
                                                    className={`w-full h-10 px-3 rounded-xl border ${editFormErrors[input.field] ? 'border-red-500' : 'border-[#E5E7EB]'} bg-[#F7F9FC] text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-opacity-40`}
                                                    disabled={busy}
                                                >
                                                    {input.options.map((option) => (
                                                        <option key={option.value} value={option.value}>
                                                            {option.label}
                                                        </option>
                                                    ))}
                                                </select>
                                                {editFormErrors[input.field] && (
                                                    <p className="text-xs text-red-500 mt-1">{editFormErrors[input.field]}</p>
                                                )}
                                            </div>
                                        ) : input.type === 'date' ? (
                                            <div className="flex flex-col gap-1 w-full">
                                                <DatePicker
                                                    value={editForm[input.field]}
                                                    onChange={(val) => {
                                                        onEditChange(input.field, val);
                                                        if (editFormErrors[input.field]) {
                                                            setEditFormErrors(prev => {
                                                                const updated = { ...prev };
                                                                delete updated[input.field];
                                                                return updated;
                                                            });
                                                        }
                                                    }}
                                                    className={`w-full ${editFormErrors[input.field] ? 'border-red-500' : 'border-[#E5E7EB]'}`}
                                                    disabled={busy || input.readOnly}
                                                    disabledDays={input.field === 'dateOfBirth' ? { after: new Date() } : undefined}
                                                />
                                                {editFormErrors[input.field] && (
                                                    <p className="text-xs text-red-500 mt-1">{editFormErrors[input.field]}</p>
                                                )}
                                            </div>
                                        ) : (
                                            <div className="flex flex-col gap-1 w-full">
                                                <input
                                                    type={input.type}
                                                    value={editForm[input.field]}
                                                    onChange={(e) => {
                                                        let value = e.target.value;
                                                        if (['fathersName', 'firstName', 'lastName'].includes(input.field)) {
                                                            value = value.replace(/[^A-Za-z\s'-]/g, '');
                                                        }
                                                        onEditChange(input.field, value);
                                                    }}
                                                    onInput={(e) => {
                                                        if (['fathersName', 'firstName', 'lastName'].includes(input.field)) {
                                                            e.target.value = e.target.value.replace(/[^A-Za-z\s'-]/g, '');
                                                        }
                                                    }}
                                                    className={`w-full h-10 px-3 rounded-xl border ${editFormErrors[input.field] ? 'border-red-500' : 'border-[#E5E7EB]'} bg-[#F7F9FC] text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-opacity-40`}
                                                    disabled={busy || input.readOnly}
                                                    readOnly={input.readOnly}
                                                />
                                                {editFormErrors[input.field] && (
                                                    <p className="text-xs text-red-500 mt-1">{editFormErrors[input.field]}</p>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                    <div className="flex items-center justify-end gap-4 px-4 pt-4 border-t border-gray-100">
                        <button
                            onClick={() => {
                                if (!busy) {
                                    onClose();
                                    setEditFormErrors({});
                                }
                            }}
                            className="text-red-500 hover:text-red-600 font-semibold text-sm transition-colors disabled:opacity-50"
                            disabled={busy}
                        >
                            Cancel
                        </button>
                        <button
                            onClick={() => {
                                if (typeof onRequestUpdate === 'function') {
                                    onRequestUpdate();
                                    return;
                                }
                                setConfirmUpdateOpen(true);
                            }}
                            className="px-6 py-2 rounded-lg bg-[#4C6FFF] text-white font-semibold text-sm hover:bg-[#3A54D4] transition-colors disabled:opacity-50"
                            disabled={busy}
                        >
                            {updating ? 'Updating...' : checkingWhatsApp ? 'Validating...' : 'Update'}
                        </button>
                    </div>
                </div>
            </div>

            {/* Confirm Update Dialog */}
            <AlertDialog open={confirmUpdateOpen} onOpenChange={(open) => !updating && setConfirmUpdateOpen(open)}>
                <AlertDialogContent className="sm:max-w-[425px] rounded-[22px] border-gray-300 bg-white">
                    <AlertDialogHeader>
                        <AlertDialogTitle className="text-[calc(22px*var(--erp-ui))] font-semibold text-gray-900">Update basic details?</AlertDialogTitle>
                        <AlertDialogDescription className="text-sm text-gray-600 mt-2">
                            Are you sure you want to save these changes to the employee&apos;s basic details?
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="mt-4 flex-row gap-3">
                        <AlertDialogCancel
                            disabled={updating}
                            className="px-6 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 font-semibold text-sm hover:bg-gray-50 transition-colors"
                        >
                            Cancel
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                setConfirmUpdateOpen(false);
                                onUpdate();
                            }}
                            disabled={updating}
                            className="px-6 py-2 rounded-lg bg-gray-800 text-white font-semibold text-sm hover:bg-gray-900 transition-colors disabled:opacity-50"
                        >
                            {updating ? 'Updating...' : 'Confirm'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
