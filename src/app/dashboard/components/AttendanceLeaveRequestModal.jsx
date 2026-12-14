'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Paperclip, X } from 'lucide-react';
import { ERP_ATTACHMENT_ACCEPT, ERP_ATTACHMENT_HINT, ERP_PDF_ACCEPT, guardAttachmentFileChange, readErpFileAsDataUrl, validateErpPdfFile, validateErpUploadFile } from '@/utils/uploadFileTypes';

const LEAVE_OPTIONS = [
    {
        key: 'authorized_leave',
        label: 'Authorized leave',
        swatch: 'bg-[#2563EB]',
        selected: 'border-[#2563EB] bg-blue-50/80',
    },
    {
        key: 'sick_leave',
        label: 'Sick Leave',
        swatch: 'bg-[#22C55E]',
        selected: 'border-[#22C55E] bg-emerald-50/80',
    },
    {
        key: 'late_arrived',
        label: 'Late arrival',
        swatch: 'bg-[#F1C40F]',
        selected: 'border-[#F1C40F] bg-amber-50/80',
    },
];

export default function AttendanceLeaveRequestModal({
    isOpen,
    dateKey,
    currentLabel = 'Unauthorized Leave',
    submitting = false,
    error = '',
    onClose,
    onSubmit,
}) {
    const fileRef = useRef(null);
    const [selectedKey, setSelectedKey] = useState('');
    const [leaveSpan, setLeaveSpan] = useState('single');
    const [fromDate, setFromDate] = useState('');
    const [toDate, setToDate] = useState('');
    const [reason, setReason] = useState('');
    const [attachment, setAttachment] = useState(null);
    const [timeIn, setTimeIn] = useState('');
    const [timeOut, setTimeOut] = useState('');
    const [localError, setLocalError] = useState('');

    useEffect(() => {
        if (!isOpen) return;
        setSelectedKey('');
        setLeaveSpan('single');
        setFromDate(dateKey || '');
        setToDate(dateKey || '');
        setReason('');
        setAttachment(null);
        setTimeIn('');
        setTimeOut('');
        setLocalError('');
    }, [isOpen, dateKey]);

    if (!isOpen) return null;

    const handleClose = () => {
        if (submitting) return;
        onClose?.();
    };

    const sickLeave = selectedKey === 'sick_leave';

    const handleAttachmentChange = (event) => {
        const result = guardAttachmentFileChange(
            event,
            (_, file) => {
                setAttachment(file);
                if (file) setLocalError('');
            },
            sickLeave ? { allowPdf: true, allowJpeg: false } : {},
        );
        if (result?.blocked) {
            setAttachment(null);
            setLocalError(result.message);
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!selectedKey) {
            setLocalError('Select a leave type.');
            return;
        }
        const trimmed = String(reason || '').trim();
        if (!trimmed) {
            setLocalError('Reason is required.');
            return;
        }
        const dated = selectedKey === 'sick_leave' || selectedKey === 'authorized_leave';
        if (dated) {
            if (!fromDate || !toDate) {
                setLocalError('Choose a start date and an end date.');
                return;
            }
            if (leaveSpan === 'single' && fromDate !== toDate) {
                setLocalError('Single day leave uses the same start and end date.');
                return;
            }
            if (leaveSpan === 'multiple' && fromDate === toDate) {
                setLocalError('Multiple days needs an end date after the start date.');
                return;
            }
            if (toDate < fromDate) {
                setLocalError('End date cannot be before the start date.');
                return;
            }
        }
        if (selectedKey === 'sick_leave' && !attachment?.name) {
            setLocalError('A document is required for sick leave.');
            return;
        }
        if (attachment) {
            const attachmentCheck = sickLeave ? validateErpPdfFile(attachment) : validateErpUploadFile(attachment);
            if (!attachmentCheck.ok) {
                setLocalError(attachmentCheck.message);
                return;
            }
        }
        const arrived = String(timeIn || '').trim();
        const left = String(timeOut || '').trim();
        if (selectedKey === 'late_arrived' && (!arrived || !left)) {
            setLocalError('Check-in time and check-out time are required.');
            return;
        }
        if (selectedKey === 'late_arrived' && left <= arrived) {
            setLocalError('Check-out time must be after check-in time.');
            return;
        }
        setLocalError('');
        const opt = LEAVE_OPTIONS.find((o) => o.key === selectedKey);
        const sickFile = selectedKey === 'sick_leave' ? attachment : null;
        onSubmit?.({
            requestedStatusKey: selectedKey,
            requestedStatusLabel: opt?.label || selectedKey,
            fromDate: dated ? fromDate : dateKey,
            toDate: dated ? toDate : dateKey,
            reason: trimmed,
            attachmentName: sickFile?.name || (selectedKey === 'authorized_leave' ? attachment?.name || '' : ''),
            attachmentData: sickFile
                ? await readErpFileAsDataUrl(sickFile)
                : selectedKey === 'authorized_leave' && attachment
                  ? await readErpFileAsDataUrl(attachment)
                  : '',
            timeIn: selectedKey === 'late_arrived' ? arrived : '',
            timeOut: selectedKey === 'late_arrived' ? left : '',
        });
    };

    return (
        <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
            <button
                type="button"
                className="absolute inset-0 bg-slate-900/35 backdrop-blur-[1px]"
                aria-label="Close"
                onClick={handleClose}
                disabled={submitting}
            />
            <div className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200/80">
                <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-4 border-b border-slate-100">
                    <div className="min-w-0">
                        <h2 className="text-lg font-semibold text-slate-900 tracking-tight">
                            Request leave status
                        </h2>
                        <p className="text-sm text-slate-500 mt-1">
                            {dateKey}
                            <span className="mx-1.5 text-slate-300">·</span>
                            Currently <span className="text-slate-700">{currentLabel}</span>
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={handleClose}
                        disabled={submitting}
                        className="shrink-0 p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-50 transition-colors"
                    >
                        <X size={18} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="px-5 py-4 space-y-5">
                    <div>
                        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2.5">
                            Leave type
                        </p>
                        <div className="space-y-2">
                            {LEAVE_OPTIONS.map((opt) => {
                                const active = selectedKey === opt.key;
                                return (
                                    <button
                                        key={opt.key}
                                        type="button"
                                        disabled={submitting}
                                        onClick={() => setSelectedKey(opt.key)}
                                        className={`w-full flex items-center gap-3 h-12 px-3.5 rounded-xl border text-left transition-all disabled:opacity-50 ${
                                            active
                                                ? `${opt.selected} shadow-sm`
                                                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                                        }`}
                                    >
                                        <span
                                            className={`h-2.5 w-2.5 rounded-full shrink-0 ${opt.swatch}`}
                                        />
                                        <span
                                            className={`flex-1 text-sm font-medium ${
                                                active ? 'text-slate-900' : 'text-slate-700'
                                            }`}
                                        >
                                            {opt.label}
                                        </span>
                                        {active ? (
                                            <span className="h-5 w-5 rounded-full bg-slate-900 text-white inline-flex items-center justify-center shrink-0">
                                                <Check size={12} strokeWidth={3} />
                                            </span>
                                        ) : (
                                            <span className="h-5 w-5 rounded-full border border-slate-200 shrink-0" />
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {selectedKey === 'sick_leave' || selectedKey === 'authorized_leave' ? (
                        <div className="space-y-3">
                            <p className="text-xs text-slate-500">
                                {selectedKey === 'sick_leave'
                                    ? 'Full days. Pick the dates, a reason, and a PDF up to 5 MB. This goes to your primary reportee, then HR.'
                                    : 'Pick the dates and a reason. This goes to your primary reportee, then HR.'}
                            </p>
                            <div className="grid grid-cols-2 gap-2">
                                {[
                                    { key: 'single', label: 'Single day' },
                                    { key: 'multiple', label: 'Multiple days' },
                                ].map((option) => (
                                    <button
                                        key={option.key}
                                        type="button"
                                        disabled={submitting}
                                        onClick={() => {
                                            setLeaveSpan(option.key);
                                            setLocalError('');
                                            if (option.key === 'single') setToDate(fromDate);
                                        }}
                                        className={`h-10 rounded-xl text-sm font-semibold ${
                                            leaveSpan === option.key
                                                ? 'bg-slate-900 text-white'
                                                : 'bg-slate-100 text-slate-600'
                                        }`}
                                    >
                                        {option.label}
                                    </button>
                                ))}
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <label className="block">
                                    <span className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Start date</span>
                                    <input
                                        type="date"
                                        value={fromDate}
                                        onChange={(e) => {
                                            const value = e.target.value;
                                            setFromDate(value);
                                            if (leaveSpan === 'single') setToDate(value);
                                            else if (toDate && value > toDate) setToDate(value);
                                        }}
                                        className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-slate-50/80 text-sm"
                                        required
                                    />
                                </label>
                                <label className="block">
                                    <span className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">End date</span>
                                    <input
                                        type="date"
                                        value={toDate}
                                        min={fromDate || undefined}
                                        disabled={leaveSpan === 'single' || submitting}
                                        onChange={(e) => setToDate(e.target.value)}
                                        className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-slate-50/80 text-sm disabled:opacity-60"
                                        required
                                    />
                                </label>
                            </div>
                        </div>
                    ) : null}

                    {selectedKey === 'late_arrived' ? (
                        <div className="grid grid-cols-2 gap-3">
                            <label className="block">
                                <span className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
                                    Check in
                                </span>
                                <input
                                    type="time"
                                    value={timeIn}
                                    onChange={(e) => setTimeIn(e.target.value)}
                                    required
                                    className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-slate-50/80 text-sm text-slate-900"
                                />
                            </label>
                            <label className="block">
                                <span className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
                                    Check out
                                </span>
                                <input
                                    type="time"
                                    value={timeOut}
                                    onChange={(e) => setTimeOut(e.target.value)}
                                    required
                                    className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-slate-50/80 text-sm text-slate-900"
                                />
                            </label>
                        </div>
                    ) : null}

                    <label className="block">
                        <span className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
                            Reason
                        </span>
                        <textarea
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            rows={3}
                            required
                            placeholder="Briefly explain why you need this leave status…"
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/80 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400 resize-y min-h-[88px]"
                        />
                    </label>

                    {selectedKey === 'sick_leave' || selectedKey === 'authorized_leave' ? (
                    <div>
                        <span className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
                            Document
                        </span>
                        <input
                            ref={fileRef}
                            type="file"
                            accept={sickLeave ? ERP_PDF_ACCEPT : ERP_ATTACHMENT_ACCEPT}
                            className="hidden"
                            onChange={handleAttachmentChange}
                        />
                        <button
                            type="button"
                            onClick={() => fileRef.current?.click()}
                            className="w-full flex items-center gap-3 h-12 px-3.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 hover:bg-slate-50 hover:border-slate-400 transition-colors text-left"
                        >
                            <span className="h-8 w-8 rounded-lg bg-white border border-slate-200 inline-flex items-center justify-center text-slate-500 shrink-0">
                                <Paperclip size={15} />
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block text-sm font-medium text-slate-800 truncate">
                                    {attachment ? attachment.name : 'Choose a file'}
                                </span>
                                <span className="block text-xs text-slate-400 mt-0.5">
                                    {attachment
                                        ? 'Click to change'
                                        : selectedKey === 'sick_leave'
                                          ? 'Required · PDF only, maximum 5 MB'
                                          : `Optional · ${ERP_ATTACHMENT_HINT}`}
                                </span>
                            </span>
                        </button>
                    </div>
                    ) : null}

                    {localError || error ? (
                        <p className="text-sm text-rose-600 bg-rose-50 border border-rose-100 rounded-xl px-3 py-2">
                            {localError || error}
                        </p>
                    ) : null}

                    <div className="flex items-center gap-2.5 pt-1 pb-1">
                        <button
                            type="button"
                            disabled={submitting}
                            onClick={handleClose}
                            className="flex-1 h-11 rounded-xl text-sm font-semibold border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={submitting}
                            className="flex-1 h-11 rounded-xl text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50"
                        >
                            {submitting ? 'Sending…' : 'Send to reportee'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
