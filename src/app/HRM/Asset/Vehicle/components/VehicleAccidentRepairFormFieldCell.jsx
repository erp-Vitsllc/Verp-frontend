'use client';

export default function VehicleAccidentRepairFormFieldCell({ label, children, className = '' }) {
    return (
        <div className={`block min-w-0 text-sm font-normal text-slate-600 ${className}`.trim()}>
            {label ? <span className="block">{label}</span> : null}
            <div className="mt-1.5 min-w-0">{children}</div>
        </div>
    );
}
