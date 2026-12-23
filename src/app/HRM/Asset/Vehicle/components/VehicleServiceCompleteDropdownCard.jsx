'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown } from 'lucide-react';

export default function VehicleServiceCompleteDropdownCard({
    isComplete = false,
    locked = false,
    children,
    className = '',
}) {
    const pending = !locked && !isComplete;
    const [open, setOpen] = useState(pending);
    const [keptMounted, setKeptMounted] = useState(pending);
    const pendingRef = useRef(pending);
    const status = isComplete ? 'Completed' : locked ? 'Locked' : 'Pending';

    useEffect(() => {
        if (pendingRef.current === pending) return;
        pendingRef.current = pending;
        setOpen(pending);
    }, [pending]);

    useEffect(() => {
        if (open) setKeptMounted(true);
    }, [open]);

    return (
        <section className={`w-full overflow-hidden rounded-xl border border-slate-200 bg-white ${className}`.trim()}>
            <button
                type="button"
                className="flex h-14 w-full items-center gap-3 px-4 text-left"
                onClick={() => setOpen((prev) => !prev)}
                aria-expanded={open}
            >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                    <CheckCircle2 size={18} />
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold leading-5 text-slate-900">Complete Service</span>
                <span
                    className={`shrink-0 text-xs font-medium ${
                        isComplete
                            ? 'rounded-full bg-emerald-50 px-2.5 py-0.5 text-emerald-700'
                            : locked
                              ? 'text-slate-400'
                              : 'rounded-full bg-orange-50 px-2.5 py-0.5 text-orange-600'
                    }`}
                >
                    {status}
                </span>
                <ChevronDown
                    size={16}
                    className={`shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`}
                />
            </button>
            {open || keptMounted ? (
                <div className={open ? 'border-t border-gray-100 px-6 py-5' : 'hidden'} hidden={!open}>
                    {children}
                </div>
            ) : null}
        </section>
    );
}
