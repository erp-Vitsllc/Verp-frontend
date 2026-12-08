'use client';

import { useState, useRef } from 'react';
import { X, Upload, Wrench, FileText, Clock } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { ERP_ATTACHMENT_ACCEPT, validateErpUploadFile } from '@/utils/uploadFileTypes';
import { MAX_ASSET_SERVICE_DAYS } from '@/utils/assetStatusHelpers';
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

const DURATION_OPTIONS = [
    '1 Day', '2 Days', '3 Days', '4 Days', '5 Days',
    '1 Week', '2 Weeks', '3 Weeks', '4 Weeks',
    'Custom'
];

export default function SendToServiceModal({ isOpen, onClose, onConfirm, assetName }) {
    const [serviceDuration, setServiceDuration] = useState('');
    const [customDuration, setCustomDuration] = useState('');
    const [serviceIssue, setServiceIssue] = useState('');
    const [invoice, setInvoice] = useState(null);
    const [expiryConfirmDialogOpen, setExpiryConfirmDialogOpen] = useState(false);
    const [pendingSubmitPayload, setPendingSubmitPayload] = useState(null);
    const [pendingExpiryText, setPendingExpiryText] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [errors, setErrors] = useState({});
    const { toast } = useToast();

    const invoiceRef = useRef(null);

    if (!isOpen) return null;

    const readFile = (file) =>
        new Promise((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => {
                const base64 = reader.result.split(',')[1];
                resolve({ data: base64, name: file.name, mimeType: file.type });
            };
            reader.readAsDataURL(file);
        });

    const handleInvoiceChange = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const check = validateErpUploadFile(file);
        if (!check.ok) {
            toast({ variant: 'destructive', title: 'Invalid file', description: check.message });
            if (e.target) e.target.value = '';
            return;
        }
        const parsed = await readFile(file);
        setInvoice(parsed);
    };

    const validate = () => {
        const errs = {};
        if (!serviceDuration) errs.serviceDuration = 'Service duration is required';
        if (serviceDuration === 'Custom' && !customDuration.trim()) errs.customDuration = 'Please specify the duration';
        setErrors(errs);
        return Object.keys(errs).length === 0;
    };

    const durationToDays = (value) => {
        const raw = String(value || '').trim().toLowerCase();
        if (!raw) return null;
        if (raw.includes('day')) {
            const n = parseInt(raw, 10);
            return Number.isInteger(n) && n > 0 ? n : null;
        }
        if (raw.includes('week')) {
            const n = parseInt(raw, 10);
            return Number.isInteger(n) && n > 0 ? n * 7 : null;
        }
        if (raw.includes('month')) {
            const n = parseInt(raw, 10);
            return Number.isInteger(n) && n > 0 ? n * 30 : null;
        }
        const n = parseInt(raw, 10);
        return Number.isInteger(n) && n > 0 ? n : null;
    };

    const calculateBusinessExpiryMidnight = (days) => {
        const start = new Date();
        const target = new Date(start);
        let remaining = Number(days);

        while (remaining > 0) {
            target.setDate(target.getDate() + 1);
            // Sunday (0) is excluded from the count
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

    const handleSubmit = async () => {
        if (!validate()) return;
        const selectedDuration = serviceDuration === 'Custom' ? customDuration.trim() : serviceDuration;
        const days = durationToDays(selectedDuration);
        if (!days) {
            setErrors((prev) => ({
                ...prev,
                serviceDuration: 'Provide a valid duration in days or weeks.'
            }));
            return;
        }
        if (days > MAX_ASSET_SERVICE_DAYS) {
            setErrors((prev) => ({
                ...prev,
                serviceDuration: `Maximum service duration is ${MAX_ASSET_SERVICE_DAYS} days.`
            }));
            return;
        }

        const expiry = calculateBusinessExpiryMidnight(days);
        const expiryText = expiry.toLocaleString();
        toast({
            title: 'Expiration Notice',
            description: `Your expiration will be ${expiryText}.`
        });
        setPendingSubmitPayload({
            serviceDuration: selectedDuration,
            description: serviceIssue,
            invoice: invoice || undefined,
        });
        setPendingExpiryText(expiryText);
        setExpiryConfirmDialogOpen(true);
    };

    const confirmSubmit = async () => {
        if (!pendingSubmitPayload) return;
        setSubmitting(true);
        try {
            await onConfirm(pendingSubmitPayload);
            // Reset
            setServiceDuration('');
            setCustomDuration('');
            setServiceIssue('');
            setInvoice(null);
            setPendingSubmitPayload(null);
            setPendingExpiryText('');
            setExpiryConfirmDialogOpen(false);
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40" onClick={onClose} />
            <div className="relative bg-white rounded-[22px] shadow-[0_5px_30px_rgba(0,0,0,0.12)] w-full max-w-lg flex flex-col overflow-hidden">

                {/* Header */}
                <div className="flex items-center justify-between px-6 py-5 border-b border-gray-100">
                    <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-slate-700 flex items-center justify-center text-white">
                            <Wrench size={16} />
                        </div>
                        <div>
                            <h3 className="text-[calc(15px*var(--erp-ui))] font-bold text-gray-900">Send to Service</h3>
                            {assetName && (
                                <p className="text-[calc(11px*var(--erp-ui))] text-slate-400 font-normal">{assetName}</p>
                            )}
                        </div>
                    </div>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-600 transition-colors">
                        <X size={18} />
                    </button>
                </div>

                {/* Body */}
                <div className="p-6 space-y-5 overflow-y-auto max-h-[70dvh]">

                    {/* Service Duration */}
                    <div className="space-y-1.5">
                        <label className="text-sm font-semibold text-gray-700 flex items-center gap-1.5">
                            <Clock size={13} className="text-slate-500" />
                            Service Duration <span className="text-red-500">*</span>
                            <span className="text-xs font-normal text-slate-400">(max {MAX_ASSET_SERVICE_DAYS} days)</span>
                        </label>
                        <select
                            value={serviceDuration}
                            onChange={(e) => {
                                setServiceDuration(e.target.value);
                                if (errors.serviceDuration) setErrors(p => ({ ...p, serviceDuration: '' }));
                            }}
                            className={`w-full h-11 px-4 rounded-xl border ${errors.serviceDuration ? 'border-red-400' : 'border-gray-200'} bg-gray-50 text-sm outline-none focus:ring-2 focus:ring-slate-500/20 focus:border-slate-400 transition-all`}
                        >
                            <option value="">Select duration</option>
                            {DURATION_OPTIONS.map(d => (
                                <option key={d} value={d}>{d}</option>
                            ))}
                        </select>
                        {errors.serviceDuration && <p className="text-xs text-red-500">{errors.serviceDuration}</p>}

                        {serviceDuration === 'Custom' && (
                            <input
                                type="text"
                                placeholder={`e.g. 10 days, 2 weeks (max ${MAX_ASSET_SERVICE_DAYS} days)`}
                                value={customDuration}
                                onChange={(e) => {
                                    setCustomDuration(e.target.value);
                                    if (errors.customDuration) setErrors(p => ({ ...p, customDuration: '' }));
                                }}
                                className={`mt-2 w-full h-11 px-4 rounded-xl border ${errors.customDuration ? 'border-red-400' : 'border-gray-200'} bg-gray-50 text-sm outline-none focus:ring-2 focus:ring-slate-500/20`}
                            />
                        )}
                        {errors.customDuration && <p className="text-xs text-red-500">{errors.customDuration}</p>}
                    </div>

                    {/* Description */}
                    <div className="space-y-1.5">
                        <label className="text-sm font-semibold text-gray-700">Description</label>
                        <textarea
                            value={serviceIssue}
                            onChange={(e) => setServiceIssue(e.target.value)}
                            placeholder="Describe the reason for service..."
                            rows={3}
                            className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 text-sm outline-none focus:ring-2 focus:ring-slate-500/20 resize-none transition-all"
                        />
                    </div>

                    {/* Images */}
                    <div className="space-y-1.5">
                        <label className="text-sm font-semibold text-gray-700 flex items-center gap-1.5">
                            <Upload size={13} className="text-slate-500" />
                            Images (Not Mandatory)
                        </label>
                        <div
                            onClick={() => invoiceRef.current?.click()}
                            className="w-full p-4 rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 flex items-center gap-3 cursor-pointer hover:bg-gray-100 hover:border-slate-300 transition-all"
                        >
                            <div className="w-8 h-8 rounded-lg bg-amber-50 flex items-center justify-center flex-shrink-0">
                                <FileText size={14} className="text-amber-500" />
                            </div>
                            <span className="text-sm text-gray-500 truncate">
                                {invoice ? invoice.name : 'Click to upload images'}
                            </span>
                        </div>
                        <input ref={invoiceRef} multiple={true} type="file" className="hidden" accept={ERP_ATTACHMENT_ACCEPT} onChange={handleInvoiceChange} />
                    </div>
                </div>

                {/* Footer */}
                <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-gray-100 bg-gray-50/50">
                    <button
                        onClick={onClose}
                        disabled={submitting}
                        className="px-5 py-2.5 rounded-xl border border-gray-200 text-gray-600 text-sm font-medium hover:bg-gray-100 transition-colors disabled:opacity-50"
                    >
                        Cancel
                    </button>
                    <button
                        onClick={handleSubmit}
                        disabled={submitting}
                        className="px-6 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-sm font-bold transition-all disabled:opacity-50 flex items-center gap-2"
                    >
                        <Wrench size={14} />
                        {submitting ? 'Sending...' : 'Send to Service'}
                    </button>
                </div>
            </div>

            <AlertDialog
                open={expiryConfirmDialogOpen}
                onOpenChange={(open) => {
                    setExpiryConfirmDialogOpen(open);
                    if (!open && !submitting) {
                        setPendingSubmitPayload(null);
                        setPendingExpiryText('');
                    }
                }}
            >
                <AlertDialogContent className="bg-white rounded-2xl">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Confirm Service Duration</AlertDialogTitle>
                        <AlertDialogDescription>
                            Your expiration will be {pendingExpiryText || '—'}.
                            <br />
                            Click Confirm to continue.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={submitting}>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            disabled={submitting}
                            onClick={(e) => {
                                e.preventDefault();
                                confirmSubmit();
                            }}
                        >
                            {submitting ? 'Sending...' : 'Confirm'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
