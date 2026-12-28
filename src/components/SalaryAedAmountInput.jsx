'use client';

import { aedEquivalent } from '@/utils/workPayLocation';

function sanitizeAed(value) {
    const numeric = String(value || '').replace(/[^0-9.]/g, '');
    const parts = numeric.split('.');
    return parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : numeric;
}

export default function SalaryAedAmountInput({
    localAmount,
    aedValue,
    currency,
    rates,
    disabled,
    className = '',
    onAedChange,
}) {
    if (!currency || currency === 'AED') return null;

    const converted = aedEquivalent(localAmount, currency, rates);
    const display = aedValue != null && aedValue !== ''
        ? aedValue
        : (converted == null ? '' : converted.toFixed(2));

    return (
        <div className={`relative ${className}`}>
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 text-sm pointer-events-none">AED</span>
            <input
                type="text"
                inputMode="decimal"
                value={display}
                disabled={disabled || !rates?.[currency]}
                onChange={(e) => onAedChange?.(sanitizeAed(e.target.value))}
                onBlur={(e) => {
                    const raw = sanitizeAed(e.target.value);
                    if (!raw) {
                        onAedChange?.('');
                        return;
                    }
                    const number = parseFloat(raw);
                    if (Number.isFinite(number)) onAedChange?.(number.toFixed(2));
                }}
                className="w-full h-10 pl-12 pr-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-50"
                placeholder="0.00"
            />
        </div>
    );
}
