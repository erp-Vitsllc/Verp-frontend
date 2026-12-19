'use client';

import { useState } from 'react';
import { CheckCircle2, ChevronDown } from 'lucide-react';

export default function VehicleServiceCompleteDropdownCard({
    isComplete = false,
    children,
    className = '',
}) {
    const [open, setOpen] = useState(true);

    return (
        <section className={`w-full overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm ${className}`.trim()}>
            <button
                type="button"
                className="flex w-full items-center gap-3 px-6 py-4 text-left"
                onClick={() => setOpen((prev) => !prev)}
                aria-expanded={open}
            >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                    <CheckCircle2 size={24} />
                </span>
                <span className="min-w-0 flex-1 text-lg font-bold text-gray-800">Complete Service</span>
                <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        isComplete ? 'bg-emerald-50 text-emerald-700' : 'bg-orange-50 text-orange-600'
                    }`}
                >
                    {isComplete ? 'Completed' : 'Pending'}
                </span>
                <ChevronDown
                    size={16}
                    className={`shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`}
                />
            </button>
            {open ? <div className="border-t border-gray-100 px-6 py-5">{children}</div> : null}
        </section>
    );
}
