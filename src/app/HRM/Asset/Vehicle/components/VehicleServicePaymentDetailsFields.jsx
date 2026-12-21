'use client';

import { Building2, Plus, UserRound, Users, Wallet } from 'lucide-react';
import VehicleCompanyPayPartySelect from './VehicleCompanyPayPartySelect';
import { numberInputNoScrollProps } from '../utils/vehicleNumberInput';

const fieldClass =
    'h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50 disabled:text-slate-500';

function money(value) {
    return Number(value || 0).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
}

function PaymentByToggle({ value, onChange, disabled }) {
    const options = [
        { id: 'person', label: 'Employee', icon: UserRound },
        { id: 'company', label: 'Company', icon: Building2 },
        { id: 'split', label: 'Employee & Company', icon: Users },
    ];
    return (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {options.map((opt) => {
                const selected = value === opt.id;
                const Icon = opt.icon;
                return (
                    <button
                        key={opt.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => onChange(opt.id)}
                        className={`flex h-12 flex-row items-center justify-center gap-2 rounded-xl border text-sm font-normal transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                            selected
                                ? 'border-blue-500 bg-blue-50 text-blue-600'
                                : 'border-slate-200 bg-slate-50 text-slate-500 hover:border-slate-300'
                        }`}
                    >
                        <Icon size={18} className={selected ? 'text-blue-600' : 'text-slate-400'} />
                        {opt.label}
                    </button>
                );
            })}
        </div>
    );
}

export default function VehicleServicePaymentDetailsFields({
    showEstimatedCost = true,
    estimatedCostRequired = false,
    estimatedCost = '',
    onEstimatedCostChange,
    amountDisabled = false,
    fieldsDisabled = false,
    paymentByMode = 'company',
    onPaymentByChange,
    showCompanyFields = false,
    showEmployeeFields = false,
    companies = [],
    companyPayPartyId = '',
    companyPartyError = false,
    onCompanyChange,
    companyPayAmount = '',
    onCompanyAmountChange,
    employeeRows = [],
    renderEmployeeName,
    onEmployeeAmountChange,
    onEmployeeAmountBlur,
    onAddEmployee,
    onRemoveEmployee,
    employeeShare = 0,
    companyShare = 0,
    totalAmount = 0,
    showPayAmounts = true,
    validationMessages = [],
}) {
    const visibleEmployeeRows =
        (employeeRows || []).length > 0
            ? employeeRows
            : [{ employeeId: '', paidAmount: '' }];

    return (
        <div className="mt-6 space-y-4 rounded-xl border border-slate-200 bg-white p-4">
            <h5 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Wallet size={16} className="text-blue-500" />
                Payment Details
            </h5>

            {showEstimatedCost ? (
                <label className="block text-sm font-normal text-slate-600">
                    Estimated Cost (AED)
                    {estimatedCostRequired ? <span className="text-red-500"> *</span> : null}
                    <input
                        className={`${fieldClass} mt-1.5`}
                        type="number"
                        min="0"
                        step="0.01"
                        value={estimatedCost ?? ''}
                        onChange={(e) => onEstimatedCostChange?.(e.target.value)}
                        disabled={amountDisabled}
                        placeholder="0"
                        {...numberInputNoScrollProps}
                    />
                </label>
            ) : null}

            <div>
                <p className="mb-2 text-sm font-normal text-slate-600">Payment By</p>
                <PaymentByToggle
                    value={paymentByMode || ''}
                    onChange={onPaymentByChange}
                    disabled={fieldsDisabled}
                />
            </div>

            {showCompanyFields ? (
                <div className="rounded-xl border border-slate-200 p-4">
                    <p className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
                        <Building2 size={16} className="text-blue-500" />
                        Company Payment
                    </p>
                    <div className={`grid grid-cols-1 gap-4 ${showPayAmounts ? 'sm:grid-cols-2' : ''}`}>
                        <label className="block text-sm font-normal text-slate-600">
                            Company Name <span className="text-red-500">*</span>
                            <div className="mt-1.5">
                                <VehicleCompanyPayPartySelect
                                    companies={companies}
                                    value={companyPayPartyId || ''}
                                    disabled={fieldsDisabled}
                                    error={companyPartyError}
                                    className={`${fieldClass} ${companyPartyError ? 'border-amber-400 text-amber-700' : ''}`}
                                    onChange={onCompanyChange}
                                />
                            </div>
                        </label>
                        {showPayAmounts ? (
                            <label className="block text-sm font-normal text-slate-600">
                                Company Amount (AED)
                                <div className="relative mt-1.5">
                                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">
                                        AED
                                    </span>
                                    <input
                                        className={`${fieldClass} pl-12 text-right`}
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={companyPayAmount ?? ''}
                                        onChange={(e) => onCompanyAmountChange?.(e.target.value)}
                                        disabled={amountDisabled}
                                        placeholder="0.00"
                                        {...numberInputNoScrollProps}
                                    />
                                </div>
                            </label>
                        ) : null}
                    </div>
                </div>
            ) : null}

            {showEmployeeFields ? (
                <div className="rounded-xl border border-slate-200 p-4">
                    <div className="mb-3 flex items-center justify-between gap-3">
                        <p className="flex items-center gap-2 text-sm font-bold text-slate-900">
                            <UserRound size={16} className="text-orange-500" />
                            Employee Payment
                        </p>
                        {!fieldsDisabled ? (
                            <button
                                type="button"
                                onClick={onAddEmployee}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-normal text-slate-700 hover:bg-slate-50"
                            >
                                <Plus size={14} />
                                Add Employee
                            </button>
                        ) : null}
                    </div>
                    <div className="space-y-3">
                        {visibleEmployeeRows.map((row, index) => (
                            <div key={`emp-pay-${index}`} className={`grid grid-cols-1 gap-4 ${showPayAmounts ? 'sm:grid-cols-2' : ''}`}>
                                <label className="block text-sm font-normal text-slate-600">
                                    Employee Name <span className="text-red-500">*</span>
                                    <div className="mt-1.5 flex items-center gap-2">
                                        <div className="min-w-0 flex-1">
                                            {renderEmployeeName?.(row, index)}
                                        </div>
                                        {!fieldsDisabled && visibleEmployeeRows.length > 1 ? (
                                            <button
                                                type="button"
                                                onClick={() => onRemoveEmployee?.(index)}
                                                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-lg text-red-500 hover:bg-red-50"
                                                title="Remove"
                                            >
                                                ×
                                            </button>
                                        ) : null}
                                    </div>
                                </label>
                                {showPayAmounts ? (
                                    <label className="block text-sm font-normal text-slate-600">
                                        Employee Amount (AED)
                                        <input
                                            className={`${fieldClass} mt-1.5`}
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            value={row.paidAmount ?? ''}
                                            onChange={(e) => onEmployeeAmountChange?.(index, e.target.value)}
                                            onBlur={() => onEmployeeAmountBlur?.(index)}
                                            disabled={amountDisabled}
                                            placeholder="0"
                                            {...numberInputNoScrollProps}
                                        />
                                    </label>
                                ) : null}
                            </div>
                        ))}
                    </div>
                    {showPayAmounts ? (
                        <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                            <span className="text-sm font-normal text-slate-600">Total Employee Share</span>
                            <span className="text-sm font-semibold text-orange-500">AED {money(employeeShare)}</span>
                        </div>
                    ) : null}
                </div>
            ) : null}

            {showPayAmounts && (showCompanyFields || showEmployeeFields) ? (
                <div className="space-y-2 border-t border-slate-100 pt-3">
                    {showCompanyFields ? (
                        <div className="flex items-center justify-between text-sm">
                            <span className="text-slate-600">Company Share</span>
                            <span className="font-medium text-slate-800">AED {money(companyShare)}</span>
                        </div>
                    ) : null}
                    {showEmployeeFields ? (
                        <div className="flex items-center justify-between text-sm">
                            <span className="text-slate-600">Employee Share</span>
                            <span className="font-medium text-slate-800">AED {money(employeeShare)}</span>
                        </div>
                    ) : null}
                    <div className="flex items-center justify-between pt-1">
                        <span className="text-sm font-bold text-slate-900">Total Amount</span>
                        <span className="text-base font-bold text-blue-600">AED {money(totalAmount)}</span>
                    </div>
                </div>
            ) : null}

            {validationMessages.length ? (
                <div className="space-y-1 text-xs font-semibold text-amber-700">
                    {validationMessages.map((message) => (
                        <p key={message}>{message}</p>
                    ))}
                </div>
            ) : null}
        </div>
    );
}

export const vehicleServicePaymentSelectClass =
    'h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50 disabled:text-slate-500';
