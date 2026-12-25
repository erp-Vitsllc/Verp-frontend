'use client';

import { Eye, EyeOff } from 'lucide-react';

export const SALARY_MASK = '*******';

export function maskSalaryValue(visible, value) {
    if (visible) return value;
    return SALARY_MASK;
}

export default function SalaryPrivacyEye({ visible, onToggle }) {
    const Icon = visible ? EyeOff : Eye;
    return (
        <button
            type="button"
            onClick={onToggle}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-800"
            title={visible ? 'Hide salary' : 'Show salary'}
            aria-label={visible ? 'Hide salary' : 'Show salary'}
            aria-pressed={!visible}
        >
            <Icon size={18} />
        </button>
    );
}
