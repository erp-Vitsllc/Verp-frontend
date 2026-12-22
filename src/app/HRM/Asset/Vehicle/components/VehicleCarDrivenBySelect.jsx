'use client';

import { useMemo } from 'react';
import SearchableSelect from './SearchableSelect';
import {
    CAR_DRIVEN_BY_COMPANY_PREFIX,
    CAR_DRIVEN_BY_EMPLOYEE_PREFIX,
    companyLabel,
    decodeCarDrivenByValue,
    encodeCarDrivenByValue,
    employeeLabel,
} from '../utils/vehicleCarDrivenBySelect';

export default function VehicleCarDrivenBySelect({
    formData,
    onChange,
    employees = [],
    companies = [],
    disabled = false,
    className = '',
    placeholder = 'Select',
}) {
    const value = encodeCarDrivenByValue(formData);
    const options = useMemo(() => {
        const groups = [];
        const employeeOptions = (employees || [])
            .map((emp) => {
                const id = String(emp?._id || emp?.id || '');
                if (!id) return null;
                return {
                    value: `${CAR_DRIVEN_BY_EMPLOYEE_PREFIX}${id}`,
                    label: employeeLabel(emp),
                };
            })
            .filter(Boolean);
        const companyOptions = (companies || [])
            .map((comp) => {
                const id = String(comp?._id || comp?.id || '');
                if (!id) return null;
                return {
                    value: `${CAR_DRIVEN_BY_COMPANY_PREFIX}${id}`,
                    label: companyLabel(comp),
                };
            })
            .filter(Boolean);
        if (employeeOptions.length) {
            groups.push({ label: 'Employees with driving license', options: employeeOptions });
        }
        if (companyOptions.length) {
            groups.push({ label: 'Companies', options: companyOptions });
        }
        return groups;
    }, [employees, companies]);

    return (
        <SearchableSelect
            value={value}
            disabled={disabled}
            placeholder={placeholder}
            options={options}
            onChange={(nextValue) => onChange(decodeCarDrivenByValue(nextValue))}
        />
    );
}
