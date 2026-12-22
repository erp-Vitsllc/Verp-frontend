'use client';

import { useMemo } from 'react';
import Select from 'react-select';

const compactSelectStyles = {
    control: (base, state) => ({
        ...base,
        minHeight: 36,
        height: 36,
        borderRadius: '0.5rem',
        borderColor: state.isFocused ? '#93c5fd' : '#e5e7eb',
        boxShadow: state.isFocused ? '0 0 0 2px rgba(59, 130, 246, 0.15)' : 'none',
        backgroundColor: state.isDisabled ? '#f9fafb' : '#fff',
        cursor: state.isDisabled ? 'not-allowed' : 'pointer',
        fontSize: '0.875rem',
        '&:hover': {
            borderColor: state.isDisabled ? '#e5e7eb' : '#93c5fd',
        },
    }),
    valueContainer: (base) => ({
        ...base,
        padding: '0 8px',
        height: 34,
    }),
    input: (base) => ({
        ...base,
        margin: 0,
        padding: 0,
        fontSize: '0.875rem',
    }),
    indicatorsContainer: (base) => ({
        ...base,
        height: 34,
    }),
    dropdownIndicator: (base) => ({
        ...base,
        padding: 4,
    }),
    clearIndicator: (base) => ({
        ...base,
        padding: 4,
    }),
    placeholder: (base) => ({
        ...base,
        color: '#9ca3af',
        fontSize: '0.875rem',
    }),
    singleValue: (base) => ({
        ...base,
        fontSize: '0.875rem',
        fontWeight: 600,
        color: '#1f2937',
    }),
    menu: (base) => ({
        ...base,
        zIndex: 9999,
        borderRadius: '0.5rem',
        overflow: 'hidden',
    }),
    menuPortal: (base) => ({
        ...base,
        zIndex: 9999,
    }),
    option: (base, state) => ({
        ...base,
        fontSize: '0.875rem',
        backgroundColor: state.isSelected ? '#2563eb' : state.isFocused ? '#eff6ff' : '#fff',
        color: state.isSelected ? '#fff' : '#1f2937',
        cursor: 'pointer',
    }),
    groupHeading: (base) => ({
        ...base,
        fontSize: '0.7rem',
        fontWeight: 700,
        textTransform: 'uppercase',
        letterSpacing: '0.04em',
        color: '#64748b',
    }),
    indicatorSeparator: () => ({
        display: 'none',
    }),
};

function looksLikeStoredId(value) {
    const raw = String(value || '').trim();
    return /^(?:(?:employee|company):)?[a-f0-9]{24}$/i.test(raw);
}

function flattenOptions(options = []) {
    const flat = [];
    for (const item of options || []) {
        if (!item) continue;
        if (Array.isArray(item.options)) {
            flat.push(...flattenOptions(item.options));
            continue;
        }
        const value = String(item.value ?? '').trim();
        if (!value && item.value !== 0) continue;
        flat.push({
            value,
            label: String(item.label ?? value),
        });
    }
    return flat;
}

function normalizeOptions(options = []) {
    return (options || [])
        .map((item) => {
            if (!item) return null;
            if (Array.isArray(item.options)) {
                const nested = normalizeOptions(item.options);
                if (!nested.length) return null;
                return { label: String(item.label || ''), options: nested };
            }
            const value = String(item.value ?? '').trim();
            if (!value && item.value !== 0) return null;
            return {
                value,
                label: String(item.label ?? value),
            };
        })
        .filter(Boolean);
}

/**
 * Searchable dropdown for vehicle service fields.
 * `onChange` receives the selected value string, matching native select usage after unwrap.
 */
export default function SearchableSelect({
    options = [],
    value = '',
    onChange,
    disabled = false,
    placeholder = 'Select',
    className = '',
    isClearable = true,
    controlRadius = '0.5rem',
    controlHeight = 36,
    noOptionsMessage = 'No matches found',
    plain = false,
    fallbackLabel = '',
}) {
    const normalized = useMemo(() => normalizeOptions(options), [options]);
    const flat = useMemo(() => flattenOptions(normalized), [normalized]);
    const selectedValue = String(value ?? '');
    const selected = useMemo(() => {
        if (!selectedValue) return null;
        const match = flat.find((opt) => opt.value === selectedValue);
        if (match) return match;
        const savedLabel = String(fallbackLabel || '').trim();
        if (savedLabel) return { value: selectedValue, label: savedLabel };
        if (looksLikeStoredId(selectedValue)) return null;
        return { value: selectedValue, label: selectedValue };
    }, [fallbackLabel, flat, selectedValue]);

    return (
        <div className={`min-w-0 w-full ${className}`.trim()}>
            <Select
                options={normalized}
                value={selected}
                onChange={(opt) => onChange?.(opt?.value || '')}
                isDisabled={disabled}
                isClearable={isClearable}
                isSearchable
                placeholder={placeholder}
                styles={{
                    ...compactSelectStyles,
                    control: (base, state) => ({
                        ...compactSelectStyles.control(base, state),
                        minHeight: controlHeight,
                        height: controlHeight,
                        borderRadius: controlRadius,
                    }),
                    valueContainer: (base) => ({
                        ...compactSelectStyles.valueContainer(base),
                        height: Math.max(controlHeight - 2, 28),
                    }),
                    indicatorsContainer: (base) => ({
                        ...compactSelectStyles.indicatorsContainer(base),
                        height: Math.max(controlHeight - 2, 28),
                    }),
                    singleValue: (base) => ({
                        ...compactSelectStyles.singleValue(base),
                        fontWeight: plain ? 400 : compactSelectStyles.singleValue(base).fontWeight,
                    }),
                }}
                menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                menuPosition="fixed"
                noOptionsMessage={() => noOptionsMessage}
            />
        </div>
    );
}
