'use client';

import { useMemo } from 'react';
import SearchableSelect from './SearchableSelect';
import { companyPayPartyLabel } from '../utils/vehicleInitiatePayValidation';

/** Same borderless select look as employee liability rows. */
export const companyPayPartySelectClassName =
    'min-h-[40px] w-full max-w-[280px] appearance-none border-0 bg-transparent px-0 py-2 text-sm font-semibold text-gray-900 outline-none focus:ring-0 disabled:cursor-not-allowed disabled:text-gray-500';

/**
 * Single-company selector for Company payment (one company only).
 * Styled like the employee name select under Employee payment.
 */
export default function VehicleCompanyPayPartySelect({
    companies = [],
    value = '',
    onChange,
    disabled = false,
    className = '',
    placeholder = 'Select company',
    error = false,
}) {
    const options = useMemo(
        () =>
            (Array.isArray(companies) ? companies : [])
                .map((comp) => {
                    const id = String(comp?._id || comp?.id || '').trim();
                    if (!id) return null;
                    const label = companyPayPartyLabel(comp);
                    if (!label) return null;
                    return { value: id, label };
                })
                .filter(Boolean),
        [companies],
    );

    return (
        <SearchableSelect
            className={error ? 'rounded-md ring-1 ring-amber-400' : ''}
            options={options}
            value={value || ''}
            disabled={disabled}
            placeholder={placeholder}
            onChange={(id) => {
                const nextId = String(id || '').trim();
                const match = (Array.isArray(companies) ? companies : []).find(
                    (row) => String(row?._id || row?.id || '').trim() === nextId,
                );
                onChange?.({
                    companyPayPartyId: nextId,
                    companyPayPartyName: companyPayPartyLabel(match),
                });
            }}
        />
    );
}
