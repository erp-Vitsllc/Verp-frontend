'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import { X, AlertCircle } from 'lucide-react';
import Select from 'react-select';
import { MonthYearPicker } from "@/components/ui/month-year-picker";
import { useToast } from '@/hooks/use-toast';
import axiosInstance from '@/utils/axios';
import ConfirmAlertDialog from '@/components/ConfirmAlertDialog';
import {
    canCreateLoan,
    canCreateAdvance,
    getDefaultLoanAdvanceType,
} from '../utils/loanPermissionAccess';
import { getStoredUser, isActiveFlowchartHrUser } from '../utils/isFlowchartHrUser';
import {
    collectLoanEligibilityIssues,
    formatOverrideConfirmDescription,
    VISA_REPAYMENT_LIMIT_MSG,
} from '../utils/loanEligibilityWarnings';
import { isEmployeeSuspendedStage, suspendedApplicationMessage } from '@/utils/employeeSuspendedStage';

function withHodContact(message) {
    const text = String(message || '').trim();
    if (!text || text.includes('contact your HOD')) return text;
    return `${text} For more information, please contact your HOD.`;
}

export default function AddLoanModal({
    isOpen,
    onClose,
    onSuccess,
    employees = [],
    existingLoans = [],
    initialData = null,
    isResubmitting = false,
    scheduleOnlyEdit = false,
    employeeDetails = null,
    forcedType = '',
    lockApplicant = false,
    selfService = false,
}) {
    const { toast } = useToast();
    const allowLoanType = selfService
        ? forcedType !== 'Advance'
        : canCreateLoan() || (Boolean(initialData) && initialData?.type === 'Loan');
    const allowAdvanceType = selfService
        ? forcedType !== 'Loan'
        : canCreateAdvance() || (Boolean(initialData) && initialData?.type === 'Advance');
    const defaultType = forcedType || getDefaultLoanAdvanceType();
    const [formData, setFormData] = useState({
        employeeId: '',
        type: defaultType,
        amount: '',
        duration: '', // months
        reason: '',
        monthStart: new Date().toISOString().split('T')[0].slice(0, 7) // Default to current month
    });

    const [selectedEmployee, setSelectedEmployee] = useState(null);
    const [errors, setErrors] = useState({});
    const [eligibilityWarning, setEligibilityWarning] = useState('');
    /** Soft warnings — hard-block others; flowchart HR confirms via dialog. */
    const [overrideWarnings, setOverrideWarnings] = useState([]);
    const [submitting, setSubmitting] = useState(false);
    const [dateWarning, setDateWarning] = useState('');
    const [maxDuration, setMaxDuration] = useState(6);
    const [isFlowchartHr, setIsFlowchartHr] = useState(false);
    const [flowchartHrResolved, setFlowchartHrResolved] = useState(false);
    const isFlowchartHrRef = useRef(false);
    const flowchartHrResolvedRef = useRef(false);
    const [eligibilityConfirmOpen, setEligibilityConfirmOpen] = useState(false);
    const [eligibilityConfirmMessages, setEligibilityConfirmMessages] = useState([]);
    const [pendingForcedStatus, setPendingForcedStatus] = useState(null);
    const [hrEligibilityOverride, setHrEligibilityOverride] = useState(false);

    // Reset or Populate when modal opens/closes
    useEffect(() => {
        if (isOpen) {
            if (initialData) {
                setFormData({
                    employeeId: initialData.employeeId || '',
                    type: initialData.type || 'Loan',
                    amount: initialData.amount || '',
                    duration: initialData.duration || '',
                    reason: initialData.reason || '',
                    monthStart: initialData.monthStart || new Date().toISOString().split('T')[0].slice(0, 7),
                });

                if (scheduleOnlyEdit && employeeDetails) {
                    const salary =
                        employeeDetails.monthlySalary ||
                        employeeDetails.totalSalary ||
                        employeeDetails.salary ||
                        0;
                    let visaExpiry = null;
                    let visaType = null;
                    if (employeeDetails.visaDetails) {
                        if (employeeDetails.visaDetails.employment?.expiryDate) {
                            visaType = 'Employment';
                            visaExpiry = employeeDetails.visaDetails.employment.expiryDate;
                        } else if (employeeDetails.visaDetails.spouse?.expiryDate) {
                            visaType = 'Spouse';
                            visaExpiry = employeeDetails.visaDetails.spouse.expiryDate;
                        } else if (employeeDetails.visaDetails.visit?.expiryDate) {
                            visaType = 'Visit';
                            visaExpiry = employeeDetails.visaDetails.visit.expiryDate;
                        }
                    }
                    setSelectedEmployee({
                        employeeId: employeeDetails.employeeId || initialData.employeeId,
                        employeeObjectId: employeeDetails._id,
                        name: `${employeeDetails.firstName || ''} ${employeeDetails.lastName || ''}`.trim() || initialData.applicantName,
                        status: employeeDetails.status,
                        salary,
                        visaExpiry,
                        visaType,
                        attendanceAccountStatus: employeeDetails.attendanceAccountStatus,
                    });
                    if (initialData.type === 'Loan' && visaExpiry) {
                        const expiryDate = new Date(visaExpiry);
                        const today = new Date();
                        const monthsUntilExpiry =
                            (expiryDate.getFullYear() - today.getFullYear()) * 12 +
                            (expiryDate.getMonth() - today.getMonth());
                        const adjustedMax = monthsUntilExpiry - 2;
                        setMaxDuration(Math.min(6, Math.max(1, adjustedMax)));
                    } else if (initialData.type === 'Advance') {
                        setMaxDuration(1);
                    }
                } else if (employees.length > 0 && initialData.employeeId) {
                    const employee = employees.find((e) => e.employeeId === initialData.employeeId);
                    if (employee) {
                        setSelectedEmployee(employee);
                        checkEligibility(employee, initialData.type || 'Loan');
                    }
                }
            } else {
                const lockedEmp = lockApplicant && employees.length === 1 ? employees[0] : null;
                const nextType = forcedType || getDefaultLoanAdvanceType();
                setFormData({
                    employeeId: lockedEmp?.employeeId || '',
                    type: nextType,
                    amount: '',
                    duration: nextType === 'Advance' ? 1 : '',
                    reason: '',
                    monthStart: new Date().toISOString().split('T')[0].slice(0, 7)
                });
                setSelectedEmployee(lockedEmp);
                setErrors({});
                setEligibilityWarning('');
                setOverrideWarnings([]);
                setDateWarning('');
                setEligibilityConfirmOpen(false);
                setEligibilityConfirmMessages([]);
                setPendingForcedStatus(null);
                setHrEligibilityOverride(false);
                if (lockedEmp) {
                    checkEligibility(lockedEmp, nextType);
                }
            }
        }
    }, [isOpen, initialData, employees, scheduleOnlyEdit, employeeDetails, lockApplicant, forcedType]);

    // Resolve whether the current user is Flowchart HR (visa override privilege).
    useEffect(() => {
        if (!isOpen) {
            setIsFlowchartHr(false);
            isFlowchartHrRef.current = false;
            setFlowchartHrResolved(false);
            flowchartHrResolvedRef.current = false;
            return;
        }
        let cancelled = false;
        setFlowchartHrResolved(false);
        flowchartHrResolvedRef.current = false;
        (async () => {
            try {
                const user = getStoredUser();
                const { data } = await axiosInstance.get('/Flowchart');
                const rows = Array.isArray(data) ? data : data?.responsibilities || [];
                const isHr = isActiveFlowchartHrUser(user, rows);
                if (!cancelled) {
                    isFlowchartHrRef.current = isHr;
                    setIsFlowchartHr(isHr);
                    flowchartHrResolvedRef.current = true;
                    setFlowchartHrResolved(true);
                }
            } catch {
                if (!cancelled) {
                    isFlowchartHrRef.current = false;
                    setIsFlowchartHr(false);
                    flowchartHrResolvedRef.current = true;
                    setFlowchartHrResolved(true);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [isOpen]);

    // Re-run eligibility once flowchart HR status is known (async).
    useEffect(() => {
        if (!isOpen || !flowchartHrResolved || !selectedEmployee || scheduleOnlyEdit) return;
        checkEligibility(selectedEmployee, formData.type);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- only when HR flag resolves
    }, [isFlowchartHr, flowchartHrResolved]);

    // If Create Loan / Create Advance permission changes, drop unavailable type from the toggle.
    useEffect(() => {
        if (!isOpen || initialData || forcedType || selfService) return;
        if (formData.type === 'Loan' && !allowLoanType && allowAdvanceType) {
            setFormData((prev) => ({ ...prev, type: 'Advance' }));
        } else if (formData.type === 'Advance' && !allowAdvanceType && allowLoanType) {
            setFormData((prev) => ({ ...prev, type: 'Loan' }));
        }
    }, [isOpen, initialData, formData.type, allowLoanType, allowAdvanceType, forcedType, selfService]);

    // Handle Employee Selection & Eligibility Logic
    const employeeSelectOptions = useMemo(
        () =>
            (employees || []).map((emp) => ({
                value: emp.employeeId,
                label: `${emp.employeeId} - ${emp.name || ''}`.trim(),
                employee: emp,
            })),
        [employees],
    );

    const selectedEmployeeOption =
        employeeSelectOptions.find((opt) => opt.value === formData.employeeId) || null;

    const employeeSelectStyles = useMemo(
        () => ({
            control: (base, state) => ({
                ...base,
                minHeight: 40,
                height: 40,
                borderRadius: 12,
                borderColor: errors.employeeId
                    ? '#ef4444'
                    : state.isFocused
                      ? '#3b82f6'
                      : '#e5e7eb',
                backgroundColor: '#f9fafb',
                boxShadow: state.isFocused ? '0 0 0 2px rgba(59, 130, 246, 0.45)' : 'none',
                '&:hover': {
                    borderColor: errors.employeeId ? '#ef4444' : '#d1d5db',
                },
            }),
            valueContainer: (base) => ({
                ...base,
                padding: '0 12px',
            }),
            input: (base) => ({
                ...base,
                margin: 0,
                padding: 0,
            }),
            indicatorsContainer: (base) => ({
                ...base,
                height: 38,
            }),
            menu: (base) => ({
                ...base,
                borderRadius: 12,
                overflow: 'hidden',
                zIndex: 60,
            }),
            menuPortal: (base) => ({
                ...base,
                zIndex: 70,
            }),
            option: (base, state) => ({
                ...base,
                fontSize: 14,
                backgroundColor: state.isSelected
                    ? '#3b82f6'
                    : state.isFocused
                      ? '#eff6ff'
                      : 'white',
                color: state.isSelected ? 'white' : '#111827',
            }),
            singleValue: (base) => ({
                ...base,
                fontSize: 14,
                color: '#374151',
            }),
            placeholder: (base) => ({
                ...base,
                fontSize: 14,
                color: '#9ca3af',
            }),
        }),
        [errors.employeeId],
    );

    const handleEmployeeChange = (empId) => {
        if (scheduleOnlyEdit || lockApplicant) return;
        const employee = employees.find(e => e.employeeId === empId);

        // Reset employee-specific fields but keep type
        // Set default duration to 1 if Advance
        const defaultDuration = formData.type === 'Advance' ? 1 : '';
        setFormData(prev => ({ ...prev, employeeId: empId, amount: '', duration: defaultDuration, reason: '' }));
        setSelectedEmployee(employee);
        setErrors({});
        setEligibilityWarning('');
        setOverrideWarnings([]);
        setHrEligibilityOverride(false);
        setMaxDuration(6);

        if (!employee) return;

        // Check eligibility based on current type (Loan vs Advance)
        checkEligibility(employee, formData.type);
    };

    // Re-check when type changes
    useEffect(() => {
        if (scheduleOnlyEdit || forcedType) return;
        const defaultDuration = formData.type === 'Advance' ? 1 : '';
        if (selectedEmployee) {
            setFormData(prev => ({ ...prev, amount: '', duration: defaultDuration }));
            checkEligibility(selectedEmployee, formData.type);
        } else {
            setFormData(prev => ({ ...prev, duration: defaultDuration }));
        }
    }, [formData.type]);

    // Live check for Date + Duration vs Visa Expiry
    useEffect(() => {
        if (!selectedEmployee?.visaExpiry || !formData.monthStart || !formData.duration) {
            setDateWarning('');
            return;
        }

        const start = new Date(formData.monthStart + '-01'); // YYYY-MM-01
        const duration = parseInt(formData.duration);

        // Calculate Repayment End Date (Start + Duration)
        const endOfRepayment = new Date(start);
        endOfRepayment.setMonth(endOfRepayment.getMonth() + duration);

        const visaExpiry = new Date(selectedEmployee.visaExpiry);
        const safeLimit = new Date(visaExpiry);
        safeLimit.setMonth(safeLimit.getMonth() - 2);
        // Logic: Expiry - 2 months. 

        if (endOfRepayment > safeLimit && formData.type !== 'Advance') {
            setDateWarning(VISA_REPAYMENT_LIMIT_MSG);
        } else {
            setDateWarning('');
        }
    }, [formData.monthStart, formData.duration, selectedEmployee, formData.type]);

    const canOverrideEligibility = () => isFlowchartHrRef.current && !selfService;

    const amountLimitMessage = (() => {
        if (!selectedEmployee || formData.amount === '' || formData.amount == null) return '';
        const amount = parseFloat(formData.amount);
        if (Number.isNaN(amount) || amount <= 0) return '';
        const salary = Number(selectedEmployee.salary) || 0;
        const maxAmount = formData.type === 'Advance' ? salary / 2 : salary * 3;
        if (amount <= maxAmount) return '';
        const label = formData.type === 'Advance' ? '50% of Salary' : '3x Salary';
        return `Maximum allowed amount is ${maxAmount.toLocaleString()} (${label})`;
    })();

    const checkEligibility = (employee, type) => {
        setEligibilityWarning('');
        setOverrideWarnings([]);
        setHrEligibilityOverride(false);
        setErrors(prev => {
            const newErrs = { ...prev };
            if (
                newErrs.employeeId &&
                (newErrs.employeeId.includes('active or pending') ||
                    newErrs.employeeId.includes('fully repaid') ||
                    newErrs.employeeId.includes('application in progress'))
            ) {
                delete newErrs.employeeId;
            }
            return newErrs;
        });

        const applying = !scheduleOnlyEdit && (!initialData || isResubmitting);
        if (applying && isEmployeeSuspendedStage(employee)) {
            const kind = String(type || '').toLowerCase().includes('advance') ? 'an advance' : 'a loan';
            const message = suspendedApplicationMessage(kind);
            setEligibilityWarning(message);
            setErrors((prev) => ({ ...prev, employeeId: message }));
            return;
        }

        const { hardBlocks, overrideable, maxDuration: nextMax } = collectLoanEligibilityIssues(
            employee,
            type,
            { existingLoans, initialData },
        );
        const flowchartHr = canOverrideEligibility();
        const hrResolved = flowchartHrResolvedRef.current;

        if (hardBlocks.length) {
            const message = hardBlocks[0];
            setEligibilityWarning(message);
            setErrors(prev => ({ ...prev, employeeId: message }));
            return;
        }

        if (overrideable.length) {
            if (selfService) {
                setEligibilityWarning(overrideable.join('\n'));
                return;
            }
            // Flowchart HR: amber warning → confirm on submit. Others: hard block.
            // Until HR status resolves, keep soft so we don't flash a false hard-block.
            if (flowchartHr || !hrResolved) {
                setOverrideWarnings(overrideable);
            } else {
                setEligibilityWarning(overrideable.join('\n'));
                return;
            }
        }

        setMaxDuration(nextMax);
    };

    const collectOverrideConfirmMessages = () => {
        const messages = [...overrideWarnings];
        if (dateWarning) messages.push(dateWarning);
        if (
            amountLimitMessage &&
            !selfService &&
            (canOverrideEligibility() || !flowchartHrResolvedRef.current)
        ) {
            messages.push(amountLimitMessage);
        }
        return messages;
    };

    const validateForm = ({ bypassEligibility = false } = {}) => {
        const newErrors = {};
        const canOverride = canOverrideEligibility();

        if (scheduleOnlyEdit) {
            if (formData.type !== 'Advance' && !formData.duration) {
                newErrors.duration = 'Duration is required';
            }
            if (!formData.monthStart) newErrors.monthStart = 'Deduction start is required';
            if (dateWarning && !(bypassEligibility && canOverride)) {
                if (canOverride) {
                    setErrors(newErrors);
                    return Object.keys(newErrors).length === 0 ? 'needs_eligibility_confirm' : false;
                }
                toast({
                    variant: 'destructive',
                    title: 'Invalid Dates',
                    description: withHodContact(dateWarning),
                });
                return false;
            }
            setErrors(newErrors);
            return Object.keys(newErrors).length === 0;
        }

        if (!formData.employeeId) newErrors.employeeId = 'Please select an employee';
        if (!formData.type) newErrors.type = 'Please select a type';
        if (!formData.reason) {
            newErrors.reason = 'Reason is mandatory';
        } else if (String(formData.reason).trim().length > 50) {
            newErrors.reason = 'Reason must be 50 characters or less';
        }

        if (!formData.amount) {
            newErrors.amount = 'Amount is required';
        } else {
            const amount = parseFloat(formData.amount);
            if (isNaN(amount) || amount <= 0) {
                newErrors.amount = 'Invalid amount';
            } else if (amountLimitMessage && !(bypassEligibility && canOverride)) {
                const hrMayOverride = !selfService && (canOverride || !flowchartHrResolvedRef.current);
                if (!hrMayOverride) {
                    newErrors.amount = amountLimitMessage;
                }
            }
        }

        if (!formData.duration) {
            newErrors.duration = 'Duration is required';
        }

        if (eligibilityWarning) {
            toast({
                variant: "destructive",
                title: "Ineligible Request",
                description: withHodContact(eligibilityWarning)
            });
            return false;
        }

        const overrideMessages = collectOverrideConfirmMessages();
        if (overrideMessages.length > 0 && !(bypassEligibility && canOverride)) {
            if (!flowchartHrResolvedRef.current) {
                toast({
                    title: 'Please wait',
                    description: 'Checking flowchart HR permissions…',
                });
                return false;
            }
            if (canOverride) {
                setErrors(newErrors);
                if (Object.keys(newErrors).length > 0) return false;
                return 'needs_eligibility_confirm';
            }
            toast({
                variant: "destructive",
                title: overrideWarnings.length ? "Ineligible Request" : "Invalid Dates",
                description: withHodContact(overrideMessages[0]),
            });
            return false;
        }

        setErrors(newErrors);
        return Object.keys(newErrors).length === 0;
    };

    const submitLoanRequest = async (forcedStatus = null, eligibilityOverride = false) => {
        try {
            setSubmitting(true);

            if (scheduleOnlyEdit && initialData && (initialData.id || initialData._id)) {
                const loanId = initialData.id || initialData._id;
                await axiosInstance.put(`/Employee/loans/${loanId}`, {
                    duration: parseInt(formData.duration, 10) || 1,
                    monthStart: formData.monthStart,
                    scheduleOnlyEdit: true,
                    ...(eligibilityOverride && canOverrideEligibility() ? { hrEligibilityOverride: true } : {}),
                });
                toast({
                    title: 'Success',
                    description: 'Repayment schedule updated successfully.',
                    className: 'bg-green-50 border-green-200 text-green-800',
                });
                onSuccess();
                onClose();
                return;
            }

            const targetStatus = selfService
                ? 'Draft'
                : forcedStatus || (initialData?.status || 'Draft');

            // Prepare Payload
            const payload = {
                employeeObjectId: selectedEmployee.employeeObjectId || selectedEmployee._id, // Support both formats
                employeeId: formData.employeeId,
                type: formData.type,
                amount: parseFloat(formData.amount),
                duration: parseInt(formData.duration),
                reason: formData.reason,
                monthStart: formData.monthStart,
                status: targetStatus,
                resubmit: isResubmitting,
            };
            if (eligibilityOverride && canOverrideEligibility()) {
                payload.hrEligibilityOverride = true;
            }

            if (initialData && (initialData.id || initialData._id)) {
                // Edit Mode - Update Existing
                const loanId = initialData.id || initialData._id;
                await axiosInstance.put(`/Employee/loans/${loanId}`, payload);

                toast({
                    title: "Success",
                    description: isResubmitting ? `${formData.type} request resubmitted successfully.` : `${formData.type} request updated successfully.`
                });
            } else if (selfService) {
                await axiosInstance.post('/Employee/dashboard/self-loan-request', payload);
                toast({
                    title: 'Draft saved',
                    description: `${formData.type} saved as a draft under your name.`,
                });
            } else {
                // New Mode - Create
                await axiosInstance.post('/Employee/request-loan', payload);

                toast({
                    title: "Success",
                    description: `${formData.type} application submitted check email in Outlook.`
                });
            }

            onSuccess();
            onClose();

        } catch (error) {
            console.error("Loan Request Error:", error);
            const apiMessage = String(error.response?.data?.message || '').trim();
            if (error.response?.data?.canContinue && canOverrideEligibility()) {
                const policyMessage = apiMessage.replace(
                    /\s*For more information, please contact your HOD\.?\s*$/i,
                    '',
                ).trim();
                setEligibilityConfirmMessages(policyMessage ? [policyMessage] : []);
                setPendingForcedStatus(forcedStatus);
                setEligibilityConfirmOpen(true);
                return;
            }
            toast({
                variant: "destructive",
                title: "Error",
                description: withHodContact(apiMessage || "Failed to submit application")
            });
        } finally {
            setSubmitting(false);
        }
    };

    const handleSubmit = async (e, forcedStatus = null) => {
        if (e) e.preventDefault();

        const result = validateForm();
        if (result === false) return;

        if (result === 'needs_eligibility_confirm') {
            setEligibilityConfirmMessages(collectOverrideConfirmMessages());
            setPendingForcedStatus(forcedStatus);
            setEligibilityConfirmOpen(true);
            return;
        }

        await submitLoanRequest(forcedStatus, hrEligibilityOverride);
    };

    const handleEligibilityConfirmOk = async () => {
        setEligibilityConfirmOpen(false);
        const forcedStatus = pendingForcedStatus;
        setPendingForcedStatus(null);
        setEligibilityConfirmMessages([]);
        setHrEligibilityOverride(true);
        const result = validateForm({ bypassEligibility: true });
        if (result === false) return;
        await submitLoanRequest(forcedStatus, true);
    };

    if (!isOpen) return null;

    const modalTitle = scheduleOnlyEdit
        ? `Edit ${formData.type === 'Advance' ? 'Advance' : 'Loan'} Schedule`
        : isResubmitting
          ? 'Resubmit Loan / Advance'
          : selfService
            ? `Add ${forcedType === 'Advance' ? 'Advance' : 'Loan'}`
          : initialData
            ? `Edit ${formData.type === 'Advance' ? 'Advance' : 'Loan'}`
            : 'Add Loan / Advance';

    // Schedule-only edit locks identity fields; eligibility warnings must NOT lock the form
    // so users can switch Type / Employee when a check fails.
    const identityLocked = scheduleOnlyEdit;
    const applicantLocked = scheduleOnlyEdit || lockApplicant;

    return (
        <div className={`fixed inset-0 ${selfService ? 'z-[90]' : 'z-50'} flex items-center justify-center p-4`}>
            <div className="absolute inset-0 bg-black/40" />
            <div className="relative bg-white rounded-[22px] shadow-xl w-full max-w-[600px] p-6 flex flex-col max-h-[90dvh]">

                {/* Header */}
                <div className="flex items-center justify-between border-b border-gray-100 pb-4 mb-4">
                    <div>
                        <h3 className="text-xl font-semibold text-gray-800">{modalTitle}</h3>
                        {scheduleOnlyEdit && initialData?.loanId && (
                            <p className="text-xs text-gray-500 mt-1">{initialData.loanId}</p>
                        )}
                    </div>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-600 transition-colors">
                        <X size={20} />
                    </button>
                </div>

                {/* Body */}
                <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto space-y-4 pr-1">

                    {/* Type Select — Loan / Advance options follow Create Loan / Create Advance permissions */}
                    <div className="space-y-1">
                        <label className="text-sm font-medium text-gray-700">Type <span className="text-red-500">*</span></label>
                        <select
                            value={formData.type}
                            onChange={(e) => setFormData({ ...formData, type: e.target.value })}
                            disabled={applicantLocked || Boolean(forcedType) || (!allowLoanType && !allowAdvanceType)}
                            className="w-full h-10 px-3 rounded-xl border border-gray-200 bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all font-medium text-gray-700 disabled:opacity-70 disabled:cursor-not-allowed"
                        >
                            {allowLoanType ? <option value="Loan">Loan</option> : null}
                            {allowAdvanceType ? <option value="Advance">Salary Advance</option> : null}
                        </select>
                        {!allowLoanType && !allowAdvanceType ? (
                            <p className="text-xs text-red-500">You do not have permission to create a loan or advance.</p>
                        ) : null}
                    </div>

                    {/* Employee Select — searchable by ID or name */}
                    <div className="space-y-1">
                        <label className="text-sm font-medium text-gray-700">Select Employee <span className="text-red-500">*</span></label>
                        <Select
                            instanceId="add-loan-employee-select"
                            options={employeeSelectOptions}
                            value={selectedEmployeeOption}
                            onChange={(opt) => handleEmployeeChange(opt?.value || '')}
                            isDisabled={applicantLocked}
                            isClearable={!applicantLocked}
                            isSearchable
                            placeholder="Search employee ID or name…"
                            noOptionsMessage={({ inputValue }) =>
                                inputValue ? `No employee matching “${inputValue}”` : 'No employees'
                            }
                            filterOption={(option, input) => {
                                const q = String(input || '').trim().toLowerCase();
                                if (!q) return true;
                                const emp = option.data?.employee || {};
                                const hay = [
                                    option.label,
                                    emp.employeeId,
                                    emp.name,
                                    emp.firstName,
                                    emp.lastName,
                                ]
                                    .filter(Boolean)
                                    .join(' ')
                                    .toLowerCase();
                                return hay.includes(q);
                            }}
                            styles={employeeSelectStyles}
                            menuPortalTarget={typeof document !== 'undefined' ? document.body : null}
                            menuPosition="fixed"
                            classNamePrefix="loan-emp-select"
                        />
                        {errors.employeeId && <p className="text-xs text-red-600">{withHodContact(errors.employeeId)}</p>}
                    </div>

                    {/* Eligibility Warning (hard blocks) */}
                    {eligibilityWarning && (
                        <div className="flex items-start gap-2 bg-red-50 text-red-600 p-3 rounded-xl text-sm border border-red-100">
                            <AlertCircle size={16} className="mt-0.5 shrink-0" />
                            <p className="whitespace-pre-line">{withHodContact(eligibilityWarning)}</p>
                        </div>
                    )}

                    {/* Soft warnings for flowchart HR (confirmed on submit) */}
                    {!eligibilityWarning && overrideWarnings.length > 0 && (
                        <div className="flex items-start gap-2 bg-amber-50 text-amber-800 p-3 rounded-xl text-sm border border-amber-100">
                            <AlertCircle size={16} className="mt-0.5 shrink-0" />
                            <div className="space-y-1">
                                {overrideWarnings.map((msg) => (
                                    <p key={msg}>{msg}</p>
                                ))}
                                <p className="text-amber-700/80">
                                    {isFlowchartHr && !selfService
                                        ? 'Save to confirm if you want to continue the process.'
                                        : !flowchartHrResolved
                                          ? 'Checking HR permissions…'
                                          : ''}
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Amount */}
                    <div className="space-y-1">
                        <label className="text-sm font-medium text-gray-700">Amount <span className="text-red-500">*</span></label>
                        <input
                            type="number"
                            value={formData.amount}
                            onChange={(e) => {
                                setFormData({ ...formData, amount: e.target.value });
                                if (errors.amount) setErrors({ ...errors, amount: '' });
                            }}
                            className={`w-full h-10 px-3 rounded-xl border ${errors.amount ? 'border-red-500' : 'border-gray-200'} bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all`}
                            placeholder="Enter amount"
                            disabled={identityLocked}
                        />
                        {errors.amount && <p className="text-xs text-red-600">{withHodContact(errors.amount)}</p>}
                        {!errors.amount && amountLimitMessage && !selfService && (isFlowchartHr || !flowchartHrResolved) && (
                            <p className="text-xs text-amber-700">
                                {amountLimitMessage}
                                {isFlowchartHr ? ' Confirm on save to proceed.' : ' Checking HR permissions…'}
                            </p>
                        )}
                        {selectedEmployee && (
                            <p className="text-xs text-gray-500">
                                Max: {(formData.type === 'Advance' ? selectedEmployee.salary / 2 : selectedEmployee.salary * 3).toLocaleString()}
                            </p>
                        )}
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        {/* Duration - Hidden if Advance (Always 1 month) */}
                        {formData.type !== 'Advance' && (
                            <div className="space-y-1">
                                <label className="text-sm font-medium text-gray-700">Duration (Months) <span className="text-red-500">*</span></label>
                                <select
                                    value={formData.duration}
                                    onChange={(e) => {
                                        setFormData({ ...formData, duration: e.target.value });
                                        if (errors.duration) setErrors({ ...errors, duration: '' });
                                    }}
                                    className={`w-full h-10 px-3 rounded-xl border ${errors.duration ? 'border-red-500' : 'border-gray-200'} bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all`}
                                >
                                    <option value="">Select Duration</option>
                                    {Array.from({ length: 6 }, (_, i) => i + 1).map(month => {
                                        const overVisaLimit = month > maxDuration && !(isFlowchartHr && !selfService);
                                        return (
                                        <option
                                            key={month}
                                            value={month}
                                            disabled={overVisaLimit}
                                            title={overVisaLimit ? "Cannot select duration due to visa expiry limits (2 months buffer required)" : ""}
                                        >
                                            {month} Month{month > 1 ? 's' : ''} {month > maxDuration ? '(Visa Limit)' : ''}
                                        </option>
                                        );
                                    })}
                                </select>
                                {errors.duration && <p className="text-xs text-red-600">{withHodContact(errors.duration)}</p>}
                                {maxDuration < 6 && (
                                    <p className="text-[calc(10px*var(--erp-ui))] text-amber-600 mt-1">
                                        * Max duration limited to {maxDuration} months due to visa expiry.
                                        {isFlowchartHr && !selfService ? ' Flowchart HR may override after confirmation.' : ''}
                                    </p>
                                )}
                            </div>
                        )}

                        {/* Month Start */}
                        <div className="space-y-1">
                            <label className="text-sm font-medium text-gray-700">Deduction Start <span className="text-red-500">*</span></label>
                            <MonthYearPicker
                                value={formData.monthStart ? `${formData.monthStart}-01` : undefined}
                                minMonth={`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`}
                                onChange={(dateStr) => {
                                    if (dateStr) {
                                        const yyyyMM = dateStr.slice(0, 7);
                                        setFormData(prev => ({ ...prev, monthStart: yyyyMM }));
                                    }
                                }}
                                className="w-full bg-gray-50 border-gray-200"
                            />
                            {dateWarning && (
                                <div className={`flex items-center gap-1.5 text-[calc(10px*var(--erp-ui))] mt-1.5 font-medium p-1.5 rounded-lg border ${
                                    isFlowchartHr && !selfService
                                        ? 'text-amber-700 bg-amber-50/50 border-amber-100'
                                        : 'text-red-500 bg-red-50/50 border-red-100'
                                }`}>
                                    <AlertCircle size={10} className="shrink-0" />
                                    <p className="leading-tight">
                                        {isFlowchartHr && !selfService ? `${dateWarning} Confirm on save to proceed.` : withHodContact(dateWarning)}
                                    </p>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Reason */}
                    <div className="space-y-1">
                        <label className="text-sm font-medium text-gray-700">Reason <span className="text-red-500">*</span></label>
                        <textarea
                            value={formData.reason}
                            onChange={(e) => {
                                const next = e.target.value.slice(0, 50);
                                setFormData({ ...formData, reason: next });
                                if (errors.reason) setErrors({ ...errors, reason: '' });
                            }}
                            maxLength={50}
                            className={`w-full h-24 px-3 py-2 rounded-xl border ${errors.reason ? 'border-red-500' : 'border-gray-200'} bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none transition-all`}
                            placeholder="Reason for loan (max 50 characters)..."
                            disabled={identityLocked}
                        />
                        <div className="flex items-center justify-between gap-2">
                            {errors.reason ? (
                                <p className="text-xs text-red-600">{withHodContact(errors.reason)}</p>
                            ) : (
                                <p className="text-xs text-gray-400">Max 50 characters</p>
                            )}
                            <p className="text-xs text-gray-400 shrink-0">
                                {String(formData.reason || '').length}/50
                            </p>
                        </div>
                    </div>

                    {/* Footer */}
                    <div className="flex justify-end gap-3 pt-4 border-t border-gray-100 mt-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-5 py-2 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 hover:text-gray-800 transition-colors"
                        >
                            Cancel
                        </button>

                        <button
                            type="button"
                            onClick={(e) => {
                                if (scheduleOnlyEdit) {
                                    handleSubmit(e);
                                    return;
                                }
                                handleSubmit(
                                    e,
                                    selfService
                                        ? 'Draft'
                                        : isResubmitting
                                          ? 'Pending'
                                          : initialData?.status === 'Draft' || !initialData
                                            ? 'Draft'
                                            : initialData.status,
                                );
                            }}
                            disabled={submitting}
                            className="px-8 py-2 rounded-lg bg-teal-500 text-white hover:bg-teal-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors font-medium shadow-sm"
                        >
                            {submitting ? 'Saving...' : scheduleOnlyEdit ? 'Save Schedule' : isResubmitting ? 'Resubmit' : 'Save'}
                        </button>
                    </div>

                </form>
            </div>

            <ConfirmAlertDialog
                open={eligibilityConfirmOpen}
                onOpenChange={(open) => {
                    setEligibilityConfirmOpen(open);
                    if (!open) {
                        setPendingForcedStatus(null);
                        setEligibilityConfirmMessages([]);
                    }
                }}
                title="Eligibility warning"
                description={formatOverrideConfirmDescription(eligibilityConfirmMessages)}
                confirmLabel="Yes, continue"
                cancelLabel="Cancel"
                onConfirm={handleEligibilityConfirmOk}
            />
        </div>
    );
}
