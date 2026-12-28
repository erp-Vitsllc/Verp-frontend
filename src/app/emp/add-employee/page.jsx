'use client';

import { useState, useEffect, useMemo } from 'react';
import { DatePicker } from "@/components/ui/date-picker";
import { Country, State, City } from 'country-state-city';
import Select from 'react-select';
import BasicDetailsStep from './components/BasicDetailsStep';
import {
    UAE_PAY,
    aedEquivalent,
    countryPay,
    localAmountFromAed,
    resolvedMonthlySalaryAed,
    useAedRates,
    workingFromOptions,
    formatPayMoney,
} from '@/utils/workPayLocation';
import SalaryAedAmountInput from '@/components/SalaryAedAmountInput';

const normalizeForSort = (value = '') => (value || '').toLowerCase().replace(/[^a-z0-9]/gi, '');
// const generateEmployeeId = () => Math.floor(10000 + Math.random() * 90000).toString();
const DEFAULT_PHONE_COUNTRY = 'AE';
const calculateAgeFromDate = (value) => {
    if (!value) return '';
    const birthDate = new Date(value);
    if (Number.isNaN(birthDate.getTime())) return '';
    const today = new Date();
    let age = today.getFullYear() - birthDate.getFullYear();
    const monthDiff = today.getMonth() - birthDate.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
        age--;
    }
    return age >= 0 ? age.toString() : '';
};

// Transform countries for react-select
const countryOptions = Country.getAllCountries().map(country => ({
    label: country.name,
    value: country.isoCode
}));

const getSelectedCountry = (countryVal) => {
    if (!countryVal) return null;
    const val = String(countryVal).trim().toLowerCase();
    return countryOptions.find(option => 
        option.value.toLowerCase() === val || 
        option.label.toLowerCase() === val
    ) || null;
};

const workingCountryOptions = workingFromOptions();

const getCountryCode = (countryVal) => {
    const found = getSelectedCountry(countryVal);
    return found ? found.value : '';
};

const getSelectedState = (stateVal, stateOptions) => {
    if (!stateVal) return null;
    const val = String(stateVal).trim().toLowerCase();
    return stateOptions.find(option => 
        option.value.toLowerCase() === val || 
        option.label.toLowerCase() === val
    ) || null;
};

const selectStyles = {
    control: (provided, state) => ({
        ...provided,
        borderRadius: '0.5rem',
        borderColor: state.isFocused ? '#2563eb' : '#d1d5db',
        boxShadow: state.isFocused ? '0 0 0 1px #2563eb' : 'none',
        paddingLeft: '0.25rem',
        minHeight: '44px'
    }),
    valueContainer: (provided) => ({
        ...provided,
        paddingLeft: '0.25rem'
    })
};
import { useRouter } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import Navbar from '@/components/Navbar';
import ListReturnBackButton from '@/components/ListReturnBackButton';
import axios from '@/utils/axios';
import { canAccessAddEmployee, canCreateEmployee, isAdmin, hasPermission } from '@/utils/permissions';
import { useToast } from '@/hooks/use-toast';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
    validateEmployeeAddForm,
    validateBasicStep,
    validateSalaryBreakup,
    validatePersonName,
    validateEmployeeEmail,
    validateInternationalPhone,
    validateDateOfJoining,
    validateContractJoiningDate,
    validateCompany,
    validateEmployeeId,
    validateFatherName,
    validateAddress,
    validateApartment,
    validateCity,
    validatePostalCode,
    validateNationality,
    validateGender,
    validateDateOfBirth,
    sanitizePersonNameInput,
    sanitizeFatherNameInput,
    sanitizeAddressInput,
    sanitizeApartmentInput,
    sanitizeCityInput,
    sanitizePostalInput,
    isActiveCompany,
} from '@/utils/employeeAddValidation';
import { checkWhatsAppNumberRegistered, WHATSAPP_NOT_REGISTERED_ERROR } from '@/utils/checkWhatsAppNumber';

export default function AddEmployee({ id }) {
    const router = useRouter();
    const { toast } = useToast();
    const [accessChecked, setAccessChecked] = useState(false);
    const allowCreate = canCreateEmployee();
    const allowSave = id ? (isAdmin() || hasPermission('hrm_employees_list', 'isEdit')) : allowCreate;
    const [currentStep, setCurrentStep] = useState(1);
    const [showAddMoreModal, setShowAddMoreModal] = useState(false);
    const [loading, setLoading] = useState(false);
    const [existingStatus, setExistingStatus] = useState('');

    useEffect(() => {
        if (!canAccessAddEmployee()) {
            router.replace('/emp');
            return;
        }
        setAccessChecked(true);
    }, [router]);

    // Track visibility of salary components - Basic and Other visible by default, others in Add More
    const [visibleAllowances, setVisibleAllowances] = useState({
        houseRent: false,
        vehicle: false,
        fuel: false,
        other: true // Other allowance visible by default
    });
    const [error, setError] = useState('');
    const [checkingWhatsApp, setCheckingWhatsApp] = useState(false);
    const [whatsappRegistered, setWhatsappRegistered] = useState(false);
    const [whatsappInvalid, setWhatsappInvalid] = useState(false);
    const [fieldErrors, setFieldErrors] = useState({
        basic: {},
        salary: {},
        personal: {}
    });
    const [selectedCountryCode, setSelectedCountryCode] = useState('ae'); // Default to UAE (ISO code)
    const [companies, setCompanies] = useState([]);

    // Step 1: Basic Details
    const [basicDetails, setBasicDetails] = useState({
        firstName: '',
        lastName: '',
        employeeId: '',
        dateOfJoining: '',
        contractJoiningDate: '',
        email: '',
        contactNumber: '',
        whatsappNumber: '',
        enablePortalAccess: false,
        company: '',
        ...UAE_PAY,
    });
    const aedRates = useAedRates();
    const payCode = basicDetails.workLocation === 'outside_uae'
        ? (basicDetails.salaryCurrency || 'AED')
        : 'AED';

    useEffect(() => {
        if (payCode === 'AED' || !aedRates) return;
        setSalaryDetails((prev) => {
            if (prev.monthlySalaryAed || !prev.monthlySalary) return prev;
            const converted = aedEquivalent(prev.monthlySalary, payCode, aedRates);
            if (converted == null) return prev;
            return { ...prev, monthlySalaryAed: converted.toFixed(2) };
        });
    }, [aedRates, payCode]);

    const fetchNextId = async () => {
        // if (!basicDetails.company) {
        //     setBasicDetails(prev => ({ ...prev, employeeId: '' }));
        //     return;
        // }

        try {
            const response = await axios.get('/Employee/next-id', {
                params: { companyId: basicDetails.company }
            });
            if (response.data && response.data.nextEmployeeId) {
                const nextId = String(response.data.nextEmployeeId).replace(/\s+/g, '').toUpperCase();
                setBasicDetails(prev => ({ ...prev, employeeId: nextId }));
            }
        } catch (error) {
            console.error('Failed to fetch next employee ID:', error);
        }
    };

    useEffect(() => {
        if (!id) {
            fetchNextId();
        }
    }, [basicDetails.company, id]);

    useEffect(() => {
        const fetchCompanies = async () => {
            try {
                const response = await axios.get('/Company');
                setCompanies(response.data.companies || response.data || []);
            } catch (error) {
                console.error('Failed to fetch companies:', error);
            }
        };

        fetchCompanies();
    }, []);

    useEffect(() => {
        if (!id) return;

        const fetchEmployeeData = async () => {
            try {
                setLoading(true);
                const response = await axios.get(`/Employee/${id}`);
                const emp = response.data?.employee || response.data;
                if (emp) {
                    // Set Basic Details
                    setExistingStatus(String(emp.status || '').trim());
                    const extraAllowances = Array.isArray(emp.additionalAllowances) ? emp.additionalAllowances : [];
                    const allowanceAmount = (matcher) => {
                        const row = extraAllowances.find((item) => matcher(String(item?.type || '').toLowerCase()));
                        return row?.amount != null ? String(row.amount) : '';
                    };
                    const vehicleAmount = emp.vehicleAllowance != null && emp.vehicleAllowance !== ''
                        ? String(emp.vehicleAllowance)
                        : allowanceAmount((type) => type.includes('vehicle'));
                    const fuelAmount = emp.fuelAllowance != null && emp.fuelAllowance !== ''
                        ? String(emp.fuelAllowance)
                        : allowanceAmount((type) => type.includes('fuel'));
                    setBasicDetails({
                        firstName: emp.firstName || '',
                        lastName: emp.lastName || '',
                        employeeId: emp.employeeId || '',
                        dateOfJoining: emp.dateOfJoining ? new Date(emp.dateOfJoining).toISOString().split('T')[0] : '',
                        contractJoiningDate: emp.contractJoiningDate ? new Date(emp.contractJoiningDate).toISOString().split('T')[0] : '',
                        email: emp.email || '',
                        contactNumber: emp.contactNumber || '',
                        whatsappNumber: emp.whatsappNumber || '',
                        enablePortalAccess: emp.enablePortalAccess || false,
                        company: emp.company?._id || emp.company || '',
                        workLocation: emp.workLocation === 'outside_uae' ? 'outside_uae' : 'uae',
                        workingFromCountry: emp.workLocation === 'outside_uae' ? (emp.workingFromCountry || '') : UAE_PAY.workingFromCountry,
                        workingFromCountryCode: emp.workLocation === 'outside_uae' ? (emp.workingFromCountryCode || '') : 'AE',
                        salaryCurrency: emp.workLocation === 'outside_uae' ? (emp.salaryCurrency || '') : 'AED',
                        salaryCurrencyName: emp.workLocation === 'outside_uae'
                            ? (countryPay(emp.workingFromCountryCode)?.currencyName || emp.salaryCurrency || '')
                            : 'Dirham',
                        workTimeZone: emp.workLocation === 'outside_uae' ? (emp.workTimeZone || '') : UAE_PAY.workTimeZone,
                    });
                    setWhatsappRegistered(Boolean(String(emp.whatsappNumber || '').trim()));
                    setWhatsappInvalid(false);

                    // Set Salary Details
                    const houseRent = parseFloat(emp.houseRentAllowance) > 0;
                    const vehicle = parseFloat(vehicleAmount) > 0;
                    const fuel = parseFloat(fuelAmount) > 0;
                    setVisibleAllowances({
                        houseRent,
                        vehicle,
                        fuel,
                        other: true
                    });

                    const additional = (emp.additionalAllowances || []).filter(
                        a => !a.type?.toLowerCase().includes('vehicle') && !a.type?.toLowerCase().includes('fuel')
                    );

                    setSalaryDetails({
                        monthlySalary: emp.monthlySalary?.toString() || emp.totalSalary?.toString() || '',
                        monthlySalaryAed: emp.monthlySalaryAed ? Number(emp.monthlySalaryAed).toFixed(2) : '',
                        basic: emp.basic?.toString() || '',
                        basicPercentage: emp.basicPercentage || 50,
                        houseRentAllowance: emp.houseRentAllowance?.toString() || '',
                        houseRentPercentage: emp.houseRentPercentage?.toString() || '',
                        vehicleAllowance: vehicleAmount,
                        vehiclePercentage: emp.vehiclePercentage?.toString() || '',
                        fuelAllowance: fuelAmount,
                        fuelPercentage: emp.fuelPercentage?.toString() || '',
                        otherAllowance: emp.otherAllowance?.toString() || '',
                        otherPercentage: emp.otherPercentage || emp.otherAllowancePercentage || 50,
                        additionalAllowances: additional,
                    });

                    // Resolve ISO codes
                    const resolvedCountry = getCountryCode(emp.country);
                    let resolvedState = '';
                    if (resolvedCountry && emp.state) {
                        const states = State.getStatesOfCountry(resolvedCountry);
                        const matchedState = states.find(s => 
                            s.isoCode.toLowerCase() === emp.state.toLowerCase() || 
                            s.name.toLowerCase() === emp.state.toLowerCase()
                        );
                        if (matchedState) {
                            resolvedState = matchedState.isoCode;
                        }
                    }
                    const resolvedNationality = getCountryCode(emp.nationality);

                    // Set Personal Details
                    setPersonalDetails({
                        dateOfBirth: emp.dateOfBirth ? new Date(emp.dateOfBirth).toISOString().split('T')[0] : '',
                        age: emp.age?.toString() || '',
                        gender: emp.gender || '',
                        nationality: resolvedNationality || emp.nationality || '',
                        fathersName: emp.fathersName || '',
                        addressLine1: emp.addressLine1 || '',
                        addressLine2: emp.addressLine2 || '',
                        country: resolvedCountry || emp.country || '',
                        state: resolvedState || emp.state || '',
                        city: emp.city || '',
                        postalCode: emp.postalCode || ''
                    });

                    if (resolvedCountry) {
                        const states = State.getStatesOfCountry(resolvedCountry).map(state => ({
                            label: state.name,
                            value: state.isoCode
                        }));
                        setStateOptions(states);
                    }
                }
            } catch (err) {
                console.error('Failed to fetch employee details for edit:', err);
                toast({
                    variant: 'destructive',
                    title: 'Failed to load employee details',
                    description: err.response?.data?.message || err.message || 'Error fetching employee details'
                });
            } finally {
                setLoading(false);
            }
        };

        fetchEmployeeData();
    }, [id]);

    const activeCompanies = useMemo(
        () => (companies || []).filter(isActiveCompany),
        [companies],
    );

    // Step 2: Salary Details
    const [salaryDetails, setSalaryDetails] = useState({
        monthlySalary: '', // This equals total salary
        monthlySalaryAed: '',
        basic: '',
        basicPercentage: 50, // Default 50%
        houseRentAllowance: '',
        houseRentPercentage: '',
        vehicleAllowance: '',
        vehiclePercentage: '',
        fuelAllowance: '',
        fuelPercentage: '',
        otherAllowance: '',
        otherPercentage: 50, // By default: Basic 50% + Other 50% = 100%
        additionalAllowances: [] // Array of { type, amount, percentage }
    });

    // Dynamic State Options
    const [stateOptions, setStateOptions] = useState([]);

    const [personalDetails, setPersonalDetails] = useState({
        dateOfBirth: '',
        age: '', // For display only, not sent to backend
        gender: '', // Moved from basicDetails
        nationality: '', // Added nationality
        fathersName: '',
        addressLine1: '',
        addressLine2: '',
        country: '',
        state: '',
        city: '',
        postalCode: ''
    });

    const steps = [
        { number: 1, title: 'Basic Details', description: 'Employee Details & Role Assignment' },
        { number: 2, title: 'Salary Details', description: 'Compensation & Benefits Setup' },
        { number: 3, title: 'Personal Details', description: 'Compensation & Benefits Setup' }
    ];

    const handleBasicDetailsChange = (field, value) => {
        setBasicDetails(prev => ({ ...prev, [field]: value }));

        // Clear error when user starts typing
        if (fieldErrors.basic[field]) {
            setFieldErrors(prev => ({
                ...prev,
                basic: {
                    ...prev.basic,
                    [field]: ''
                }
            }));
        }
    };

    const handleWorkLocationChange = (value) => {
        if (value === 'outside_uae') {
            setBasicDetails((prev) => ({
                ...prev,
                workLocation: 'outside_uae',
                workingFromCountry: '',
                workingFromCountryCode: '',
                salaryCurrency: '',
                salaryCurrencyName: '',
                workTimeZone: '',
            }));
        } else {
            setBasicDetails((prev) => ({ ...prev, ...UAE_PAY }));
        }
        setFieldErrors((prev) => ({
            ...prev,
            basic: { ...prev.basic, workingFromCountry: '', salaryCurrency: '' },
        }));
    };

    const handleWorkingFromChange = (isoCode) => {
        const country = countryPay(isoCode);
        if (!country || country.value === 'AE') {
            setBasicDetails((prev) => ({
                ...prev,
                workingFromCountry: '',
                workingFromCountryCode: '',
                salaryCurrency: '',
                salaryCurrencyName: '',
                workTimeZone: '',
            }));
            return;
        }
        setBasicDetails((prev) => ({
            ...prev,
            workLocation: 'outside_uae',
            workingFromCountry: country.label,
            workingFromCountryCode: country.value,
            salaryCurrency: country.currency,
            salaryCurrencyName: country.currencyName,
            workTimeZone: country.timeZone,
        }));
        setFieldErrors((prev) => ({
            ...prev,
            basic: { ...prev.basic, workingFromCountry: '', salaryCurrency: '' },
        }));
    };

    const setBasicFieldError = (field, error) => {
        setFieldErrors(prev => ({
            ...prev,
            basic: { ...prev.basic, [field]: error || '' },
        }));
    };

    const validateBasicDetailField = (field, value) => {
        const ctx = {
            dateOfBirth: personalDetails.dateOfBirth,
            dateOfJoining: basicDetails.dateOfJoining,
        };
        let result = { isValid: true, error: '' };

        switch (field) {
            case 'firstName':
                result = validatePersonName(value, 'First name');
                break;
            case 'lastName':
                result = validatePersonName(value, 'Last name');
                break;
            case 'contactNumber':
                result = validateInternationalPhone(value, selectedCountryCode);
                break;
            case 'email':
                result = validateEmployeeEmail(value);
                break;
            case 'dateOfJoining':
                result = validateDateOfJoining(value, { dateOfBirth: ctx.dateOfBirth });
                break;
            case 'employeeId':
                result = validateEmployeeId(value);
                break;
            case 'company':
                result = validateCompany(value, activeCompanies);
                break;
            default:
                break;
        }

        if (!result.isValid) setBasicFieldError(field, result.error);
        return result.isValid;
    };

    const handleNameInput = (field, value) => {
        const sanitized = sanitizePersonNameInput(value);
        handleBasicDetailsChange(field, sanitized);
        const validation = validatePersonName(sanitized, field === 'firstName' ? 'First name' : 'Last name');
        setBasicFieldError(field, validation.isValid ? '' : validation.error);
    };

    const handlePhoneChange = (value, country) => {
        // Remove all spaces from phone number
        const cleanedValue = value.replace(/\s/g, '');

        handleBasicDetailsChange('contactNumber', cleanedValue);

        // Extract country code - use ISO country code for libphonenumber-js
        // PhoneInputField provides country.countryCode (ISO code like 'ae') and country.dialCode (numeric like '971')
        let countryCode = selectedCountryCode; // default
        if (country) {
            // Prefer ISO country code (e.g., 'ae', 'in') for libphonenumber-js
            if (country.countryCode) {
                countryCode = country.countryCode; // ISO code (e.g., 'ae')
                setSelectedCountryCode(country.countryCode);
            } else if (country.dialCode) {
                // Fallback to dial code if countryCode not available
                countryCode = country.dialCode;
                setSelectedCountryCode(country.dialCode);
            }
        } else {
            // Try to extract from value if country object not provided
            const extracted = extractCountryCode(cleanedValue);
            if (extracted) {
                countryCode = extracted;
                setSelectedCountryCode(extracted);
            }
        }

        const validation = validateInternationalPhone(cleanedValue, countryCode);
        setBasicFieldError('contactNumber', validation.isValid ? '' : validation.error);
    };

    const handleWhatsappPhoneChange = (value, country) => {
        const cleanedValue = value.replace(/\s/g, '');
        handleBasicDetailsChange('whatsappNumber', cleanedValue);
        setWhatsappRegistered(false);
        setWhatsappInvalid(false);
        if (!cleanedValue) {
            setCheckingWhatsApp(false);
            setBasicFieldError('whatsappNumber', '');
            return;
        }
        let countryCode = selectedCountryCode;
        if (country?.countryCode) countryCode = country.countryCode;
        else if (country?.dialCode) countryCode = country.dialCode;
        const validation = validateInternationalPhone(cleanedValue, countryCode);
        setBasicFieldError('whatsappNumber', validation.isValid ? '' : validation.error);
    };

    const handleValidateWhatsApp = async () => {
        if (checkingWhatsApp || loading) return;
        const cleanedValue = String(basicDetails.whatsappNumber || '').replace(/\s/g, '');
        const digits = cleanedValue.replace(/\D/g, '');
        if (!digits) {
            setWhatsappRegistered(false);
            setWhatsappInvalid(true);
            setBasicFieldError('whatsappNumber', 'Please enter a WhatsApp number');
            return;
        }
        const validation = validateInternationalPhone(cleanedValue, selectedCountryCode);
        if (!validation.isValid) {
            setWhatsappRegistered(false);
            setWhatsappInvalid(true);
            setBasicFieldError('whatsappNumber', validation.error);
            return;
        }
        setCheckingWhatsApp(true);
        setWhatsappRegistered(false);
        setWhatsappInvalid(false);
        try {
            const waCheck = await checkWhatsAppNumberRegistered(cleanedValue, axios, {
                firstName: basicDetails.firstName,
                employeeId: basicDetails.employeeId,
            });
            if (waCheck.onWhatsApp === true) {
                setWhatsappRegistered(true);
                setWhatsappInvalid(false);
                setBasicFieldError('whatsappNumber', '');
                return;
            }
            setWhatsappRegistered(false);
            setWhatsappInvalid(true);
            setBasicFieldError('whatsappNumber', waCheck.error || WHATSAPP_NOT_REGISTERED_ERROR);
        } finally {
            setCheckingWhatsApp(false);
        }
    };

    const handleDateChange = (target, field, date) => {
        const formatted = date || '';
        if (target === 'basic') {
            handleBasicDetailsChange(field, formatted);
            validateBasicDetailField(field, formatted);
        } else {
            handlePersonalDetailsChange(field, formatted);
            if (field === 'dateOfBirth') {
                const dobResult = validateDateOfBirth(formatted);
                setFieldErrors(prev => ({
                    ...prev,
                    personal: {
                        ...prev.personal,
                        dateOfBirth: dobResult.isValid ? '' : dobResult.error,
                    },
                }));
                if (basicDetails.dateOfJoining) {
                    validateBasicDetailField('dateOfJoining', basicDetails.dateOfJoining);
                }
            }
        }
    };

    // Helper function to round to nearest whole number (natural number)
    const roundToNatural = (num) => {
        return Math.round(parseFloat(num) || 0);
    };

    // Helper function to round percentage to 2 decimal places
    const roundPercentage = (num) => {
        return Math.round((parseFloat(num) || 0) * 100) / 100;
    };

    // Helper function to check if only Basic + Other Allowance exist
    const hasOnlyBasicAndOther = (prev) => {
        return !visibleAllowances.houseRent && !visibleAllowances.vehicle && !visibleAllowances.fuel;
    };

    // Helper function to ensure total consistency
    const ensureTotalConsistency = (updated, monthly) => {
        // Calculate current total
        let currentTotal = roundToNatural(updated.basic || 0);
        if (visibleAllowances.houseRent) currentTotal += roundToNatural(updated.houseRentAllowance || 0);
        if (visibleAllowances.vehicle) currentTotal += roundToNatural(updated.vehicleAllowance || 0);
        if (visibleAllowances.fuel) currentTotal += roundToNatural(updated.fuelAllowance || 0);
        if (visibleAllowances.other) currentTotal += roundToNatural(updated.otherAllowance || 0);

        // Calculate difference and adjust Other Allowance
        const monthlyRounded = roundToNatural(monthly);
        const difference = monthlyRounded - currentTotal;

        if (Math.abs(difference) > 0 && visibleAllowances.other) {
            const currentOther = roundToNatural(updated.otherAllowance || 0);
            updated.otherAllowance = Math.max(0, currentOther + difference).toString();
            // Recalculate percentage
            if (monthlyRounded > 0) {
                updated.otherPercentage = roundPercentage((parseFloat(updated.otherAllowance) / monthlyRounded) * 100).toFixed(2);
            }
        }
    };

    const applyMonthlyAed = (rawAed) => {
        setSalaryDetails((prev) => ({ ...prev, monthlySalaryAed: rawAed }));
        if (rawAed === '') {
            handleSalaryChange('monthlySalary', '', { keepAed: true });
            return;
        }
        const local = localAmountFromAed(rawAed, payCode, aedRates);
        if (local == null) return;
        handleSalaryChange('monthlySalary', String(Math.round(local)), { keepAed: true });
    };

    const applyComponentAed = (field, rawAed) => {
        if (rawAed === '') {
            handleSalaryChange(field, '');
            return;
        }
        const local = localAmountFromAed(rawAed, payCode, aedRates);
        if (local == null) return;
        handleSalaryChange(field, String(Math.round(local)));
    };

    const handleSalaryChange = (field, value, options = {}) => {
        // Allow empty string to clear the field
        if (value === '') {
            setSalaryDetails(prev => ({
                ...prev,
                [field]: '',
                ...(field === 'monthlySalary' && !options.keepAed ? { monthlySalaryAed: '' } : {}),
            }));
            setFieldErrors(prev => ({
                ...prev,
                salary: { ...prev.salary, [field]: '' }
            }));
            return;
        }

        // Validate number input
        if (value !== null && value !== undefined) {
            const numValue = typeof value === 'string' ? parseFloat(value) : value;

            if (isNaN(numValue)) {
                setFieldErrors(prev => ({
                    ...prev,
                    salary: {
                        ...prev.salary,
                        [field]: 'Please enter a valid number'
                    }
                }));
                return;
            }

            // Validate positive numbers
            if (numValue < 0) {
                setFieldErrors(prev => ({
                    ...prev,
                    salary: {
                        ...prev.salary,
                        [field]: 'Value cannot be negative'
                    }
                }));
                return;
            }
        }

        // Clear error if validation passes
        setFieldErrors(prev => ({
            ...prev,
            salary: {
                ...prev.salary,
                [field]: ''
            }
        }));

        setSalaryDetails(prev => {
            const updated = { ...prev };
            const monthly = parseFloat(prev.monthlySalary) || 0;
            const monthlyRounded = roundToNatural(monthly);

            // Handle Monthly Salary change
            if (field === 'monthlySalary') {
                const numValue = parseFloat(value) || 0;
                const rounded = roundToNatural(numValue);
                updated.monthlySalary = rounded.toString();
                if (!options.keepAed) {
                    const converted = aedEquivalent(rounded, payCode, aedRates);
                    updated.monthlySalaryAed = converted == null ? '' : converted.toFixed(2);
                }

                if (rounded > 0) {
                    // Recalculate all amounts based on current percentages
                    const basicPercent = parseFloat(prev.basicPercentage) || 50;
                    updated.basic = roundToNatural((rounded * basicPercent / 100)).toString();
                    updated.basicPercentage = roundPercentage(basicPercent).toFixed(2);

                    if (visibleAllowances.houseRent && prev.houseRentPercentage) {
                        const percent = parseFloat(prev.houseRentPercentage);
                        updated.houseRentAllowance = roundToNatural((rounded * percent / 100)).toString();
                        updated.houseRentPercentage = roundPercentage(percent).toFixed(2);
                    }
                    if (visibleAllowances.vehicle && prev.vehiclePercentage) {
                        const percent = parseFloat(prev.vehiclePercentage);
                        updated.vehicleAllowance = roundToNatural((rounded * percent / 100)).toString();
                        updated.vehiclePercentage = roundPercentage(percent).toFixed(2);
                    }
                    if (visibleAllowances.fuel && prev.fuelPercentage) {
                        const percent = parseFloat(prev.fuelPercentage);
                        updated.fuelAllowance = roundToNatural((rounded * percent / 100)).toString();
                        updated.fuelPercentage = roundPercentage(percent).toFixed(2);
                    }
                    if (visibleAllowances.other) {
                        // Calculate Other as remaining
                        let used = roundToNatural(updated.basic || 0);
                        if (visibleAllowances.houseRent) used += roundToNatural(updated.houseRentAllowance || 0);
                        if (visibleAllowances.vehicle) used += roundToNatural(updated.vehicleAllowance || 0);
                        if (visibleAllowances.fuel) used += roundToNatural(updated.fuelAllowance || 0);
                        const otherAmount = Math.max(0, rounded - used);
                        updated.otherAllowance = otherAmount.toString();
                        updated.otherPercentage = rounded > 0 ? roundPercentage((otherAmount / rounded) * 100).toFixed(2) : '0.00';
                    }
                }
                ensureTotalConsistency(updated, rounded);
                return updated;
            }

            // Handle Basic Percentage change
            if (field === 'basicPercentage' && monthlyRounded > 0) {
                const percent = roundPercentage(parseFloat(value) || 0);
                updated.basicPercentage = percent.toFixed(2);
                updated.basic = roundToNatural((monthlyRounded * percent / 100)).toString();

                if (hasOnlyBasicAndOther(prev)) {
                    // Only Basic + Other: adjust Other opposite to Basic
                    const otherAmount = Math.max(0, monthlyRounded - roundToNatural(updated.basic));
                    updated.otherAllowance = otherAmount.toString();
                    updated.otherPercentage = monthlyRounded > 0 ? roundPercentage((otherAmount / monthlyRounded) * 100).toFixed(2) : '0.00';
                } else {
                    // Multiple allowances: adjust Other only
                    let used = roundToNatural(updated.basic);
                    if (visibleAllowances.houseRent) used += roundToNatural(prev.houseRentAllowance || 0);
                    if (visibleAllowances.vehicle) used += roundToNatural(prev.vehicleAllowance || 0);
                    if (visibleAllowances.fuel) used += roundToNatural(prev.fuelAllowance || 0);
                    const otherAmount = Math.max(0, monthlyRounded - used);
                    updated.otherAllowance = otherAmount.toString();
                    updated.otherPercentage = monthlyRounded > 0 ? roundPercentage((otherAmount / monthlyRounded) * 100).toFixed(2) : '0.00';
                }
                ensureTotalConsistency(updated, monthlyRounded);
                return updated;
            }

            // Handle Basic Amount change
            if (field === 'basic' && monthlyRounded > 0) {
                const basicAmount = roundToNatural(parseFloat(value) || 0);
                updated.basic = basicAmount.toString();
                updated.basicPercentage = roundPercentage((basicAmount / monthlyRounded) * 100).toFixed(2);

                if (hasOnlyBasicAndOther(prev)) {
                    // Only Basic + Other: adjust Other opposite to Basic
                    const otherAmount = Math.max(0, monthlyRounded - basicAmount);
                    updated.otherAllowance = otherAmount.toString();
                    updated.otherPercentage = monthlyRounded > 0 ? roundPercentage((otherAmount / monthlyRounded) * 100).toFixed(2) : '0.00';
                } else {
                    // Multiple allowances: adjust Other only
                    let used = basicAmount;
                    if (visibleAllowances.houseRent) used += roundToNatural(prev.houseRentAllowance || 0);
                    if (visibleAllowances.vehicle) used += roundToNatural(prev.vehicleAllowance || 0);
                    if (visibleAllowances.fuel) used += roundToNatural(prev.fuelAllowance || 0);
                    const otherAmount = Math.max(0, monthlyRounded - used);
                    updated.otherAllowance = otherAmount.toString();
                    updated.otherPercentage = monthlyRounded > 0 ? roundPercentage((otherAmount / monthlyRounded) * 100).toFixed(2) : '0.00';
                }
                ensureTotalConsistency(updated, monthlyRounded);
                return updated;
            }

            // Handle Other Allowance Percentage change
            if (field === 'otherPercentage' && monthlyRounded > 0) {
                const percent = roundPercentage(parseFloat(value) || 0);
                updated.otherPercentage = percent.toFixed(2);
                updated.otherAllowance = roundToNatural((monthlyRounded * percent / 100)).toString();

                if (hasOnlyBasicAndOther(prev)) {
                    // Only Basic + Other: adjust Basic opposite to Other
                    const otherAmount = roundToNatural(updated.otherAllowance);
                    const basicAmount = Math.max(0, monthlyRounded - otherAmount);
                    updated.basic = basicAmount.toString();
                    updated.basicPercentage = monthlyRounded > 0 ? roundPercentage((basicAmount / monthlyRounded) * 100).toFixed(2) : '0.00';
                } else {
                    // Multiple allowances: redistribute across existing allowances (except Basic)
                    const otherAmount = roundToNatural(updated.otherAllowance);
                    let used = roundToNatural(prev.basic || 0);
                    if (visibleAllowances.houseRent) used += roundToNatural(prev.houseRentAllowance || 0);
                    if (visibleAllowances.vehicle) used += roundToNatural(prev.vehicleAllowance || 0);
                    if (visibleAllowances.fuel) used += roundToNatural(prev.fuelAllowance || 0);
                    const remaining = monthlyRounded - used - otherAmount;

                    // Redistribute difference proportionally across house/vehicle/fuel
                    if (remaining !== 0 && (visibleAllowances.houseRent || visibleAllowances.vehicle || visibleAllowances.fuel)) {
                        let totalOtherAllowances = 0;
                        if (visibleAllowances.houseRent) totalOtherAllowances += roundToNatural(prev.houseRentAllowance || 0);
                        if (visibleAllowances.vehicle) totalOtherAllowances += roundToNatural(prev.vehicleAllowance || 0);
                        if (visibleAllowances.fuel) totalOtherAllowances += roundToNatural(prev.fuelAllowance || 0);

                        if (totalOtherAllowances > 0) {
                            if (visibleAllowances.houseRent) {
                                const current = roundToNatural(prev.houseRentAllowance || 0);
                                const adjustment = roundToNatural((remaining * current / totalOtherAllowances));
                                updated.houseRentAllowance = Math.max(0, current + adjustment).toString();
                                updated.houseRentPercentage = monthlyRounded > 0 ? roundPercentage((parseFloat(updated.houseRentAllowance) / monthlyRounded) * 100).toFixed(2) : '0.00';
                            }
                            if (visibleAllowances.vehicle) {
                                const current = roundToNatural(prev.vehicleAllowance || 0);
                                const adjustment = roundToNatural((remaining * current / totalOtherAllowances));
                                updated.vehicleAllowance = Math.max(0, current + adjustment).toString();
                                updated.vehiclePercentage = monthlyRounded > 0 ? roundPercentage((parseFloat(updated.vehicleAllowance) / monthlyRounded) * 100).toFixed(2) : '0.00';
                            }
                            if (visibleAllowances.fuel) {
                                const current = roundToNatural(prev.fuelAllowance || 0);
                                const adjustment = roundToNatural((remaining * current / totalOtherAllowances));
                                updated.fuelAllowance = Math.max(0, current + adjustment).toString();
                                updated.fuelPercentage = monthlyRounded > 0 ? roundPercentage((parseFloat(updated.fuelAllowance) / monthlyRounded) * 100).toFixed(2) : '0.00';
                            }
                        }
                    }
                }
                ensureTotalConsistency(updated, monthlyRounded);
                return updated;
            }

            // Handle Other Allowance Amount change
            if (field === 'otherAllowance' && monthlyRounded > 0) {
                const otherAmount = roundToNatural(parseFloat(value) || 0);
                updated.otherAllowance = otherAmount.toString();
                updated.otherPercentage = roundPercentage((otherAmount / monthlyRounded) * 100).toFixed(2);

                if (hasOnlyBasicAndOther(prev)) {
                    // Only Basic + Other: adjust Basic opposite to Other
                    const basicAmount = Math.max(0, monthlyRounded - otherAmount);
                    updated.basic = basicAmount.toString();
                    updated.basicPercentage = monthlyRounded > 0 ? roundPercentage((basicAmount / monthlyRounded) * 100).toFixed(2) : '0.00';
                } else {
                    // Multiple allowances: redistribute across existing allowances (except Basic)
                    let used = roundToNatural(prev.basic || 0);
                    if (visibleAllowances.houseRent) used += roundToNatural(prev.houseRentAllowance || 0);
                    if (visibleAllowances.vehicle) used += roundToNatural(prev.vehicleAllowance || 0);
                    if (visibleAllowances.fuel) used += roundToNatural(prev.fuelAllowance || 0);
                    const remaining = monthlyRounded - used - otherAmount;

                    // Redistribute difference proportionally
                    if (remaining !== 0 && (visibleAllowances.houseRent || visibleAllowances.vehicle || visibleAllowances.fuel)) {
                        let totalOtherAllowances = 0;
                        if (visibleAllowances.houseRent) totalOtherAllowances += roundToNatural(prev.houseRentAllowance || 0);
                        if (visibleAllowances.vehicle) totalOtherAllowances += roundToNatural(prev.vehicleAllowance || 0);
                        if (visibleAllowances.fuel) totalOtherAllowances += roundToNatural(prev.fuelAllowance || 0);

                        if (totalOtherAllowances > 0) {
                            if (visibleAllowances.houseRent) {
                                const current = roundToNatural(prev.houseRentAllowance || 0);
                                const adjustment = roundToNatural((remaining * current / totalOtherAllowances));
                                updated.houseRentAllowance = Math.max(0, current + adjustment).toString();
                                updated.houseRentPercentage = monthlyRounded > 0 ? roundPercentage((parseFloat(updated.houseRentAllowance) / monthlyRounded) * 100).toFixed(2) : '0.00';
                            }
                            if (visibleAllowances.vehicle) {
                                const current = roundToNatural(prev.vehicleAllowance || 0);
                                const adjustment = roundToNatural((remaining * current / totalOtherAllowances));
                                updated.vehicleAllowance = Math.max(0, current + adjustment).toString();
                                updated.vehiclePercentage = monthlyRounded > 0 ? roundPercentage((parseFloat(updated.vehicleAllowance) / monthlyRounded) * 100).toFixed(2) : '0.00';
                            }
                            if (visibleAllowances.fuel) {
                                const current = roundToNatural(prev.fuelAllowance || 0);
                                const adjustment = roundToNatural((remaining * current / totalOtherAllowances));
                                updated.fuelAllowance = Math.max(0, current + adjustment).toString();
                                updated.fuelPercentage = monthlyRounded > 0 ? roundPercentage((parseFloat(updated.fuelAllowance) / monthlyRounded) * 100).toFixed(2) : '0.00';
                            }
                        }
                    }
                }
                ensureTotalConsistency(updated, monthlyRounded);
                return updated;
            }

            // Handle House/Vehicle/Fuel Percentage changes
            if ((field === 'houseRentPercentage' || field === 'vehiclePercentage' || field === 'fuelPercentage') && monthlyRounded > 0) {
                const percent = roundPercentage(parseFloat(value) || 0);
                const allowanceField = field.replace('Percentage', 'Allowance');
                updated[field] = percent.toFixed(2);
                updated[allowanceField] = roundToNatural((monthlyRounded * percent / 100)).toString();

                // Adjust Other Allowance (Basic never auto-reduces)
                let used = roundToNatural(prev.basic || 0);
                if (visibleAllowances.houseRent) used += roundToNatural(updated.houseRentAllowance || 0);
                if (visibleAllowances.vehicle) used += roundToNatural(updated.vehicleAllowance || 0);
                if (visibleAllowances.fuel) used += roundToNatural(updated.fuelAllowance || 0);
                const otherAmount = Math.max(0, monthlyRounded - used);
                updated.otherAllowance = otherAmount.toString();
                updated.otherPercentage = monthlyRounded > 0 ? roundPercentage((otherAmount / monthlyRounded) * 100).toFixed(2) : '0.00';

                ensureTotalConsistency(updated, monthlyRounded);
                return updated;
            }

            // Handle House/Vehicle/Fuel Amount changes
            if ((field === 'houseRentAllowance' || field === 'vehicleAllowance' || field === 'fuelAllowance') && monthlyRounded > 0) {
                const amount = roundToNatural(parseFloat(value) || 0);
                const percentageField = field.replace('Allowance', 'Percentage');
                updated[field] = amount.toString();
                updated[percentageField] = roundPercentage((amount / monthlyRounded) * 100).toFixed(2);

                // Adjust Other Allowance (Basic never auto-reduces)
                let used = roundToNatural(prev.basic || 0);
                if (visibleAllowances.houseRent) used += roundToNatural(updated.houseRentAllowance || 0);
                if (visibleAllowances.vehicle) used += roundToNatural(updated.vehicleAllowance || 0);
                if (visibleAllowances.fuel) used += roundToNatural(updated.fuelAllowance || 0);
                const otherAmount = Math.max(0, monthlyRounded - used);
                updated.otherAllowance = otherAmount.toString();
                updated.otherPercentage = monthlyRounded > 0 ? roundPercentage((otherAmount / monthlyRounded) * 100).toFixed(2) : '0.00';

                ensureTotalConsistency(updated, monthlyRounded);
                return updated;
            }

            // Default: just update the field
            updated[field] = value;
            return updated;
        });
    };

    const handlePersonalDetailsChange = (field, value) => {
        if (field === 'country') {
            // Reset state and city when country changes
            setPersonalDetails(prev => ({
                ...prev,
                country: value,
                state: '',
                city: ''
            }));

            // Load states for selected country
            const countryCode = getCountryCode(value);
            if (countryCode) {
                const states = State.getStatesOfCountry(countryCode).map(state => ({
                    label: state.name,
                    value: state.isoCode
                }));
                setStateOptions(states);
            } else {
                setStateOptions([]);
            }
            return;
        }

        if (fieldErrors.personal[field]) {
            setFieldErrors(prev => ({
                ...prev,
                personal: {
                    ...prev.personal,
                    [field]: ''
                }
            }));
        }

        let nextValue = value;
        if (field === 'addressLine1') nextValue = sanitizeAddressInput(value);
        else if (field === 'addressLine2') nextValue = sanitizeApartmentInput(value);
        else if (field === 'city') nextValue = sanitizeCityInput(value);
        else if (field === 'postalCode') nextValue = sanitizePostalInput(value);

        setPersonalDetails(prev => {
            const updated = { ...prev, [field]: nextValue };

            if (field === 'dateOfBirth') {
                updated.age = nextValue ? calculateAgeFromDate(nextValue) : '';
            }

            return updated;
        });
    };

    const handleFatherNameChange = (value) => {
        const sanitized = sanitizeFatherNameInput(value);
        handlePersonalDetailsChange('fathersName', sanitized);
        const validation = validateFatherName(sanitized);
        setFieldErrors(prev => ({
            ...prev,
            personal: {
                ...prev.personal,
                fathersName: validation.isValid ? '' : validation.error,
            },
        }));
    };


    const calculateTotal = () => {
        // Total = Basic + All Allowances (all as whole numbers)
        let total = Math.round(parseFloat(salaryDetails.basic) || 0);

        // Add visible allowances
        if (visibleAllowances.houseRent) {
            total += Math.round(parseFloat(salaryDetails.houseRentAllowance) || 0);
        }
        if (visibleAllowances.vehicle) {
            total += Math.round(parseFloat(salaryDetails.vehicleAllowance) || 0);
        }
        if (visibleAllowances.fuel) {
            total += Math.round(parseFloat(salaryDetails.fuelAllowance) || 0);
        }
        if (visibleAllowances.other) {
            total += Math.round(parseFloat(salaryDetails.otherAllowance) || 0);
        }

        // Add additional allowances from "Add More"
        const additionalTotal = salaryDetails.additionalAllowances.reduce((sum, item) => sum + Math.round(parseFloat(item.amount) || 0), 0);
        total += additionalTotal;

        return total;
    };

    // Monthly salary is manually editable only - no auto-updates
    // Total will be calculated and validated on "Save and Continue"

    // Helper function to calculate balance amount and percentage for new allowances
    const calculateBalanceForAllowance = (allowanceType) => {
        const monthly = parseFloat(salaryDetails.monthlySalary) || 0;
        if (monthly <= 0) {
            return { amount: '0.00', percentage: '0' };
        }

        // Calculate used amount (basic + other visible allowances)
        let usedAmount = parseFloat(salaryDetails.basic) || 0;
        if (visibleAllowances.houseRent && allowanceType !== 'houseRent') {
            usedAmount += parseFloat(salaryDetails.houseRentAllowance) || 0;
        }
        if (visibleAllowances.vehicle && allowanceType !== 'vehicle') {
            usedAmount += parseFloat(salaryDetails.vehicleAllowance) || 0;
        }
        if (visibleAllowances.fuel && allowanceType !== 'fuel') {
            usedAmount += parseFloat(salaryDetails.fuelAllowance) || 0;
        }
        if (visibleAllowances.other && allowanceType !== 'other') {
            usedAmount += parseFloat(salaryDetails.otherAllowance) || 0;
        }

        const balance = Math.max(0, monthly - usedAmount);
        const percentage = balance > 0 ? ((balance / monthly) * 100).toFixed(2) : '0';

        return { amount: balance.toFixed(2), percentage };
    };

    const handleNext = () => {
        if (currentStep >= 3 || checkingWhatsApp) return;
        setError('');

        if (currentStep === 1) {
            const step1 = validateBasicStep({
                basicDetails,
                personalDetails,
                companies: activeCompanies,
                selectedCountryCode,
            });
            if (!step1.isValid) {
                setFieldErrors(prev => ({ ...prev, basic: step1.errors }));
                const msgs = Object.values(step1.errors).filter(Boolean);
                setError(msgs.join('\n'));
                return;
            }
            const waDigits = String(basicDetails.whatsappNumber || '').replace(/\D/g, '');
            if (waDigits && !whatsappRegistered) {
                const message = 'Click Validate to confirm this WhatsApp number';
                setBasicFieldError('whatsappNumber', message);
                setError(message);
                return;
            }
        }

        if (currentStep === 2) {
            const salaryResult = validateSalaryBreakup(salaryDetails, visibleAllowances);
            if (!salaryResult.isValid) {
                setFieldErrors(prev => ({ ...prev, salary: salaryResult.errors }));
                const msgs = Object.values(salaryResult.errors).filter(Boolean);
                setError(msgs.join('\n'));
                return;
            }
            setFieldErrors(prev => ({ ...prev, salary: {} }));
        }

        setError('');
        setCurrentStep(currentStep + 1);
    };

    const handleBack = () => {
        if (currentStep > 1) {
            setError('');
            setCurrentStep(currentStep - 1);
        }
    };

    const fieldLabels = {
        basic: {
            company: 'Company',
            firstName: 'First Name',
            lastName: 'Last Name',
            email: 'Email',
            dateOfJoining: 'Date of Joining',
            contractJoiningDate: 'Contract Joining Date',
            employeeId: 'Employee ID',
            contactNumber: 'Contact Number',
        },
        salary: {
            basic: 'Basic Salary',
            monthlySalary: 'Monthly Salary',
            otherAllowance: 'Other Allowance',
            basicPercentage: 'Basic Percentage',
        },
        personal: {
            dateOfBirth: 'Date of Birth',
            nationality: 'Nationality',
            gender: 'Gender',
            fathersName: "Father's Name",
            addressLine1: 'Address',
            addressLine2: 'Apartment / Villa / Flat',
            country: 'Country',
            state: 'State',
            city: 'City',
            postalCode: 'Postal Code',
        },
    };

    const validateAllFields = () => {
        const result = validateEmployeeAddForm({
            basicDetails,
            personalDetails,
            salaryDetails,
            visibleAllowances,
            companies: activeCompanies,
            selectedCountryCode,
        });

        setFieldErrors(result.errors);

        if (!result.isValid) {
            setCurrentStep(result.firstErrorStep);
            const errorMessages = [];
            ['basic', 'salary', 'personal'].forEach((section) => {
                const keys = Object.keys(result.errors[section] || {}).filter(
                    (k) => result.errors[section][k],
                );
                if (keys.length === 0) return;
                const stepTitle =
                    section === 'basic'
                        ? 'Step 1 - Basic Details'
                        : section === 'salary'
                          ? 'Step 2 - Salary Details'
                          : 'Step 3 - Personal Details';
                errorMessages.push(`${stepTitle}:`);
                keys.forEach((field) => {
                    const label = fieldLabels[section][field] || field;
                    errorMessages.push(`  • ${label}: ${result.errors[section][field]}`);
                });
            });
            setError(errorMessages.join('\n'));
        }

        return result.isValid;
    };

    const handleSaveAndContinue = async () => {
        if (!allowSave || checkingWhatsApp) {
            return;
        }
        if (currentStep < 3) {
            handleNext();
        } else {
            // Final save - submit all data to backend
            try {
                setLoading(true);
                setError('');

                // Comprehensive validation
                const waLiveError = String(fieldErrors.basic?.whatsappNumber || '');

                if (!validateAllFields()) {
                    setLoading(false);
                    return;
                }

                if (/not a valid WhatsApp number|not registered on WhatsApp/i.test(waLiveError)) {
                    setBasicFieldError('whatsappNumber', waLiveError);
                    setCurrentStep(1);
                    setError(waLiveError);
                    setLoading(false);
                    return;
                }
                const waDigits = String(basicDetails.whatsappNumber || '').replace(/\D/g, '');
                if (waDigits && !whatsappRegistered) {
                    const message = 'Click Validate to confirm this WhatsApp number';
                    setBasicFieldError('whatsappNumber', message);
                    setCurrentStep(1);
                    setError(message);
                    setLoading(false);
                    return;
                }

                // Remove age from personalDetails - backend will calculate it from dateOfBirth
                const { age, ...personalDetailsWithoutAge } = personalDetails;

                // Clean up data: ensure no null values, set defaults for optional fields
                const cleanData = (obj) => {
                    const cleaned = {};
                    for (const [key, value] of Object.entries(obj)) {
                        // Skip age - backend calculates it
                        if (key === 'age') {
                            continue;
                        }

                        if (value === '' || value === null || value === undefined) {
                            // For date fields, set to null if empty (optional dates)
                            if (key.includes('date') || key.includes('Date') || key.includes('Exp')) {
                                cleaned[key] = null;
                            }
                            // For string fields, set to empty string (not null)
                            else if (typeof value === 'string') {
                                cleaned[key] = '';
                            }
                            // For number fields, set to 0
                            else if (typeof value === 'number') {
                                cleaned[key] = 0;
                            }
                            // For boolean fields, set to false
                            else if (typeof value === 'boolean') {
                                cleaned[key] = false;
                            }
                            // For arrays, set to empty array
                            else if (Array.isArray(value)) {
                                cleaned[key] = [];
                            }
                            else {
                                cleaned[key] = value;
                            }
                        } else {
                            cleaned[key] = value;
                        }
                    }
                    return cleaned;
                };

                const formattedContactNumber = basicDetails.contactNumber
                    ? (basicDetails.contactNumber.startsWith('+')
                        ? basicDetails.contactNumber
                        : `+${basicDetails.contactNumber}`)
                    : '';
                const formattedWhatsappNumber = basicDetails.whatsappNumber
                    ? (basicDetails.whatsappNumber.startsWith('+')
                        ? basicDetails.whatsappNumber
                        : `+${basicDetails.whatsappNumber}`)
                    : '';

                // Build additionalAllowances array - always include vehicle and fuel (even if 0)
                const finalAdditionalAllowances = [...(salaryDetails.additionalAllowances || [])];

                // Add vehicle allowance if it exists (even if 0)
                const vehicleAmount = parseFloat(salaryDetails.vehicleAllowance) || 0;
                const existingVehicleIndex = finalAdditionalAllowances.findIndex(a => a.type?.toLowerCase().includes('vehicle'));
                if (existingVehicleIndex >= 0) {
                    finalAdditionalAllowances[existingVehicleIndex].amount = vehicleAmount;
                } else if (vehicleAmount > 0 || visibleAllowances.vehicle) {
                    finalAdditionalAllowances.push({
                        type: 'Vehicle',
                        amount: vehicleAmount,
                        percentage: parseFloat(salaryDetails.vehiclePercentage) || 0
                    });
                }

                // Add fuel allowance if it exists (even if 0)
                const fuelAmount = parseFloat(salaryDetails.fuelAllowance) || 0;
                const existingFuelIndex = finalAdditionalAllowances.findIndex(a => a.type?.toLowerCase().includes('fuel'));
                if (existingFuelIndex >= 0) {
                    finalAdditionalAllowances[existingFuelIndex].amount = fuelAmount;
                } else if (fuelAmount > 0 || visibleAllowances.fuel) {
                    finalAdditionalAllowances.push({
                        type: 'Fuel',
                        amount: fuelAmount,
                        percentage: parseFloat(salaryDetails.fuelPercentage) || 0
                    });
                }

                // Calculate initial status based on date of joining (contract joining date is set from first visa)
                const referenceDate = basicDetails.dateOfJoining;
                let initialStatus = 'Probation';

                if (referenceDate) {
                    const joiningDateObj = new Date(referenceDate);
                    const sixMonthsAgo = new Date();
                    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
                    if (joiningDateObj <= sixMonthsAgo) {
                        initialStatus = 'Permanent';
                    }
                }

                // Reset hidden allowances to empty/0 to ensure backend validation passes
                const finalSalaryDetails = { ...salaryDetails };
                if (!visibleAllowances.houseRent) {
                    finalSalaryDetails.houseRentAllowance = '';
                    finalSalaryDetails.houseRentPercentage = '';
                }
                if (!visibleAllowances.vehicle) {
                    finalSalaryDetails.vehicleAllowance = '';
                    finalSalaryDetails.vehiclePercentage = '';
                }
                if (!visibleAllowances.fuel) {
                    finalSalaryDetails.fuelAllowance = '';
                    finalSalaryDetails.fuelPercentage = '';
                }
                if (!visibleAllowances.other) {
                    finalSalaryDetails.otherAllowance = '';
                    finalSalaryDetails.otherPercentage = '';
                }

                const employeeData = cleanData({
                    ...basicDetails,
                    contractJoiningDate: undefined,
                    employeeId: String(basicDetails.employeeId || '').replace(/\s+/g, '').toUpperCase(),
                    email: String(basicDetails.email || '').trim().toLowerCase(),
                    status: id && existingStatus ? existingStatus : initialStatus,
                    contactNumber: formattedContactNumber,
                    whatsappNumber: formattedWhatsappNumber,
                    ...finalSalaryDetails,
                    monthlySalaryAed: resolvedMonthlySalaryAed(
                        calculateTotal(),
                        payCode,
                        aedRates,
                        finalSalaryDetails.monthlySalaryAed,
                    ),
                    additionalAllowances: finalAdditionalAllowances, // Use the built array with vehicle and fuel
                    ...personalDetailsWithoutAge, // Don't send age, backend calculates it
                });

                console.log('Sending employee data:', employeeData);

                let response;
                if (id) {
                    response = await axios.put(`/Employee/${id}`, employeeData);
                } else {
                    response = await axios.post('/Employee', employeeData);
                }

                console.log('Employee added successfully:', response.data);

                // Success - redirect to employee list
                router.push('/emp');
            } catch (err) {
                if (err?.redirectedToNotFound) return;

                if (err.response?.data?.field === 'whatsappNumber') {
                    const waMessage = err.response.data.message || WHATSAPP_NOT_REGISTERED_ERROR;
                    setBasicFieldError('whatsappNumber', waMessage);
                    setCurrentStep(1);
                    setError(waMessage);
                    toast({
                        variant: 'destructive',
                        title: 'WhatsApp number',
                        description: waMessage,
                    });
                    return;
                }

                let errorMessage = 'Error connecting to server.';

                if (err.code === 'ERR_NETWORK' || err.message?.includes('Network Error') || err.message?.includes('CONNECTION_REFUSED')) {
                    errorMessage = 'Backend server is not running. Please start the server:\n1. Open terminal\n2. cd server\n3. npm start';
                } else if (err.message) {
                    errorMessage = err.message;
                } else if (err.response?.data?.message) {
                    errorMessage = err.response.data.message;
                    if (err.response.data.missingFields) {
                        const missing = Object.entries(err.response.data.missingFields)
                            .filter(([_, isMissing]) => isMissing)
                            .map(([field]) => field);
                        if (missing.length > 0) {
                            errorMessage += `\nMissing fields: ${missing.join(', ')}`;
                        }
                    }
                } else if (err.response?.data) {
                    errorMessage = JSON.stringify(err.response.data);
                }

                setError(errorMessage);
                toast({
                    variant: 'destructive',
                    title: 'Could not save employee',
                    description: errorMessage,
                });
            } finally {
                setLoading(false);
            }
        }
    };

    if (!accessChecked) {
        return null;
    }

    return (
        <div className="flex min-h-screen w-full max-w-full overflow-x-hidden" style={{ backgroundColor: '#F2F6F9' }}>
            <Sidebar />
            <div className="flex-1 flex flex-col min-w-0 w-full max-w-full">
                <Navbar />
                <div className="p-8 w-full max-w-full overflow-x-hidden" style={{ backgroundColor: '#F2F6F9' }}>
                    <div className="flex items-center justify-between mb-6">
                        <ListReturnBackButton onFallback={() => router.push('/emp')} />
                    </div>
                    <h1 className="text-3xl font-bold text-gray-800 mb-8">{id ? 'Edit Employee' : 'Add Employee'}</h1>
                    {!allowSave ? (
                        <p className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
                            {id ? (
                                <>
                                    View only — you can open this form, but your group needs{' '}
                                    <strong>Edit</strong> on <strong>Employee List</strong> to save updates.
                                </>
                            ) : (
                                <>
                                    View only — you can open this form, but your group needs{' '}
                                    <strong>Create</strong> on <strong>Add Employee</strong> to save a new employee.
                                </>
                            )}
                        </p>
                    ) : null}

                    <div className="flex gap-8">
                        {/* Progress Steps */}
                        <div className="w-64 flex-shrink-0">
                            <div className="bg-white rounded-lg shadow-sm p-6">
                                {steps.map((step, index) => (
                                    <div key={step.number} className="relative">
                                        {index < steps.length - 1 && (
                                            <div className={`absolute left-4 top-12 w-0.5 h-16 ${currentStep > step.number ? 'bg-green-500' : 'bg-gray-200'
                                                }`}></div>
                                        )}
                                        <div className="flex items-start gap-4 pb-8">
                                            <div className={`w-8 h-8 rounded-full flex items-center justify-center font-semibold text-sm ${currentStep === step.number
                                                ? 'bg-blue-500 text-white'
                                                : currentStep > step.number
                                                    ? 'bg-green-500 text-white'
                                                    : 'bg-gray-200 text-gray-500'
                                                }`}>
                                                {step.number}
                                            </div>
                                            <div className="flex-1">
                                                <div className={`font-semibold ${currentStep === step.number ? 'text-blue-600' : 'text-gray-700'
                                                    }`}>
                                                    {step.number} {step.title}
                                                </div>
                                                <div className="text-xs text-gray-500 mt-1">{step.description}</div>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Form Content */}
                        <div className="flex-1 bg-white rounded-lg shadow-sm p-8">
                            {/* Step 1: Basic Details */}
                            {currentStep === 1 && (
                                <BasicDetailsStep
                                    basicDetails={basicDetails}
                                    fieldErrors={fieldErrors.basic}
                                    handleNameInput={handleNameInput}
                                    validateBasicDetailField={validateBasicDetailField}
                                    handleDateChange={handleDateChange}
                                    handleBasicDetailsChange={handleBasicDetailsChange}
                                    handlePhoneChange={handlePhoneChange}
                                    handleWhatsappPhoneChange={handleWhatsappPhoneChange}
                                    defaultPhoneCountry={DEFAULT_PHONE_COUNTRY}
                                    companies={activeCompanies}
                                    checkingWhatsApp={checkingWhatsApp}
                                    whatsappRegistered={whatsappRegistered}
                                    whatsappInvalid={whatsappInvalid}
                                    onValidateWhatsApp={handleValidateWhatsApp}
                                    countryOptions={workingCountryOptions.filter((country) => country.value !== 'AE')}
                                    onWorkLocationChange={handleWorkLocationChange}
                                    onWorkingFromChange={handleWorkingFromChange}
                                />
                            )}

                            {/* Step 2: Salary Details */}
                            {currentStep === 2 && (
                                <div>
                                    <div className="mb-6">
                                        <label className="block text-sm font-medium text-gray-700 mb-2">
                                            Salary (Monthly)
                                        </label>
                                        <div className={`grid gap-3 ${payCode !== 'AED' ? 'sm:grid-cols-2' : ''}`}>
                                            <div className="relative">
                                                <span className="absolute left-4 text-gray-500 text-sm pointer-events-none" style={{ lineHeight: '2.5rem' }}>{payCode}</span>
                                                <input
                                                    type="number"
                                                    step="1"
                                                    min="0"
                                                    value={salaryDetails.monthlySalary}
                                                    onChange={(e) => {
                                                        const value = e.target.value;
                                                        // Only allow whole numbers
                                                        if (value === '' || /^\d+$/.test(value)) {
                                                            handleSalaryChange('monthlySalary', value);
                                                        }
                                                        // Clear error when user starts typing
                                                        if (fieldErrors.salary.monthlySalary) {
                                                            setFieldErrors(prev => ({
                                                                ...prev,
                                                                salary: {
                                                                    ...prev.salary,
                                                                    monthlySalary: ''
                                                                }
                                                            }));
                                                        }
                                                    }}
                                                    onBlur={(e) => {
                                                        // Round to nearest whole number on blur
                                                        const value = e.target.value;
                                                        if (value) {
                                                            const rounded = Math.round(parseFloat(value) || 0);
                                                            if (rounded.toString() !== value) {
                                                                handleSalaryChange('monthlySalary', rounded.toString());
                                                            }
                                                        }
                                                    }}
                                                    className={`w-full pl-16 pr-4 py-2 border rounded-lg focus:outline-none focus:ring-2 ${fieldErrors.salary.monthlySalary
                                                        ? 'border-red-500 focus:ring-red-500'
                                                        : 'border-gray-300 focus:ring-blue-500'
                                                        }`}
                                                    placeholder="0"
                                                />
                                            </div>
                                            {payCode !== 'AED' && (
                                                <SalaryAedAmountInput
                                                    localAmount={salaryDetails.monthlySalary}
                                                    aedValue={salaryDetails.monthlySalaryAed}
                                                    currency={payCode}
                                                    rates={aedRates}
                                                    onAedChange={applyMonthlyAed}
                                                />
                                            )}
                                        </div>
                                        <div className="min-h-[20px] mt-1">
                                            {fieldErrors.salary.monthlySalary && (
                                                <p className="text-xs text-red-500">{fieldErrors.salary.monthlySalary}</p>
                                            )}
                                        </div>
                                    </div>

                                    <div className="border-t pt-6">
                                        <h3 className="text-lg font-semibold text-gray-800 mb-4">Earnings</h3>

                                        <div className="space-y-4">
                                            <div>
                                                <label className="block text-sm font-medium text-gray-700 mb-2">
                                                    Basic (50%)
                                                </label>
                                                <div className="flex items-center gap-4">
                                                    <div className="flex-1 relative">
                                                        <input
                                                            type="number"
                                                            step="0.01"
                                                            min="0"
                                                            max="100"
                                                            value={salaryDetails.basicPercentage || 50}
                                                            onChange={(e) => {
                                                                const value = e.target.value;
                                                                if (value === '' || (parseFloat(value) >= 0 && parseFloat(value) <= 100)) {
                                                                    handleSalaryChange('basicPercentage', value);
                                                                }
                                                            }}
                                                            onBlur={(e) => {
                                                                // Format to 2 decimal places on blur
                                                                const value = e.target.value;
                                                                if (value) {
                                                                    const numValue = parseFloat(value) || 0;
                                                                    const formatted = roundPercentage(numValue).toFixed(2);
                                                                    if (formatted !== value) {
                                                                        handleSalaryChange('basicPercentage', formatted);
                                                                    }
                                                                }
                                                            }}
                                                            className="w-full px-4 pr-12 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                            placeholder="50"
                                                        />
                                                        <div className="absolute right-1 top-0 bottom-0 flex flex-col">
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    const current = parseFloat(salaryDetails.basicPercentage) || 50;
                                                                    // Round to nearest integer, then add 1 (no fractional changes)
                                                                    const roundedCurrent = Math.round(current);
                                                                    const newValue = Math.min(100, roundedCurrent + 1);
                                                                    handleSalaryChange('basicPercentage', newValue.toString());
                                                                }}
                                                                className="flex-1 px-1 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-t text-xs"
                                                                title="Increase"
                                                            >
                                                                ▲
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    const current = parseFloat(salaryDetails.basicPercentage) || 50;
                                                                    // Round to nearest integer, then subtract 1 (no fractional changes)
                                                                    const roundedCurrent = Math.round(current);
                                                                    const newValue = Math.max(0, roundedCurrent - 1);
                                                                    handleSalaryChange('basicPercentage', newValue.toString());
                                                                }}
                                                                className="flex-1 px-1 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-b text-xs"
                                                                title="Decrease"
                                                            >
                                                                ▼
                                                            </button>
                                                        </div>
                                                        <span className="absolute right-12 top-1/2 -translate-y-1/2 text-gray-500">%</span>
                                                    </div>
                                                    <div className="flex-1 relative">
                                                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500">{payCode}</span>
                                                        <input
                                                            type="number"
                                                            step="1"
                                                            min="0"
                                                            value={salaryDetails.basic}
                                                            onChange={(e) => {
                                                                const value = e.target.value;
                                                                // Only allow whole numbers
                                                                if (value === '' || /^\d+$/.test(value)) {
                                                                    handleSalaryChange('basic', value);
                                                                }
                                                            }}
                                                            onBlur={(e) => {
                                                                // Round to nearest whole number on blur
                                                                const value = e.target.value;
                                                                if (value) {
                                                                    const rounded = Math.round(parseFloat(value) || 0);
                                                                    if (rounded.toString() !== value) {
                                                                        handleSalaryChange('basic', rounded.toString());
                                                                    }
                                                                }
                                                            }}
                                                            className="w-full pl-16 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                                                            placeholder="0"
                                                        />
                                                        {payCode !== 'AED' && (
                                                            <div className="mt-2">
                                                                <SalaryAedAmountInput
                                                                    localAmount={salaryDetails.basic}
                                                                    currency={payCode}
                                                                    rates={aedRates}
                                                                    onAedChange={(value) => applyComponentAed('basic', value)}
                                                                />
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                                {fieldErrors.salary.basic && (
                                                    <p className="text-xs text-red-500 mt-1">{fieldErrors.salary.basic}</p>
                                                )}
                                            </div>

                                            {/* Other Allowance - Always visible by default */}
                                            {visibleAllowances.other && (
                                                <div className="relative group">
                                                    <label className="block text-sm font-medium text-gray-700 mb-2">
                                                        Other Allowance
                                                    </label>
                                                    <div className="flex items-center gap-4">
                                                        <div className="flex-1 relative">
                                                            <input
                                                                type="number"
                                                                step="0.01"
                                                                min="0"
                                                                max="100"
                                                                value={salaryDetails.otherPercentage || ''}
                                                                onChange={(e) => {
                                                                    const value = e.target.value;
                                                                    if (value === '' || (parseFloat(value) >= 0 && parseFloat(value) <= 100)) {
                                                                        handleSalaryChange('otherPercentage', value);
                                                                    }
                                                                }}
                                                                onBlur={(e) => {
                                                                    // Format to 2 decimal places on blur
                                                                    const value = e.target.value;
                                                                    if (value) {
                                                                        const numValue = parseFloat(value) || 0;
                                                                        const formatted = roundPercentage(numValue).toFixed(2);
                                                                        if (formatted !== value) {
                                                                            handleSalaryChange('otherPercentage', formatted);
                                                                        }
                                                                    }
                                                                }}
                                                                className="w-full px-4 pr-12 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                                placeholder="0"
                                                            />
                                                            <div className="absolute right-1 top-0 bottom-0 flex flex-col">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        const current = parseFloat(salaryDetails.otherPercentage) || 0;
                                                                        // Round to nearest integer, then add 1 (no fractional changes)
                                                                        const roundedCurrent = Math.round(current);
                                                                        const newValue = Math.min(100, roundedCurrent + 1);
                                                                        handleSalaryChange('otherPercentage', newValue.toString());
                                                                    }}
                                                                    className="flex-1 px-1 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-t text-xs"
                                                                    title="Increase"
                                                                >
                                                                    ▲
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        const current = parseFloat(salaryDetails.otherPercentage) || 0;
                                                                        // Round to nearest integer, then subtract 1 (no fractional changes)
                                                                        const roundedCurrent = Math.round(current);
                                                                        const newValue = Math.max(0, roundedCurrent - 1);
                                                                        handleSalaryChange('otherPercentage', newValue.toString());
                                                                    }}
                                                                    className="flex-1 px-1 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-b text-xs"
                                                                    title="Decrease"
                                                                >
                                                                    ▼
                                                                </button>
                                                            </div>
                                                            <span className="absolute right-12 top-1/2 -translate-y-1/2 text-gray-500">%</span>
                                                        </div>
                                                        <div className="flex-1 relative">
                                                            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500">{payCode}</span>
                                                            <input
                                                                type="number"
                                                                step="1"
                                                                min="0"
                                                                value={salaryDetails.otherAllowance}
                                                                onChange={(e) => {
                                                                    const value = e.target.value;
                                                                    // Only allow whole numbers
                                                                    if (value === '' || /^\d+$/.test(value)) {
                                                                        handleSalaryChange('otherAllowance', value);
                                                                    }
                                                                }}
                                                                onBlur={(e) => {
                                                                    // Round to nearest whole number on blur
                                                                    const value = e.target.value;
                                                                    if (value) {
                                                                        const rounded = Math.round(parseFloat(value) || 0);
                                                                        if (rounded.toString() !== value) {
                                                                            handleSalaryChange('otherAllowance', rounded.toString());
                                                                        }
                                                                    }
                                                                }}
                                                                className="w-full pl-16 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                                                                placeholder="0"
                                                            />
                                                            {payCode !== 'AED' && (
                                                                <div className="mt-2">
                                                                    <SalaryAedAmountInput
                                                                        localAmount={salaryDetails.otherAllowance}
                                                                        currency={payCode}
                                                                        rates={aedRates}
                                                                        onAedChange={(value) => applyComponentAed('otherAllowance', value)}
                                                                    />
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            )}

                                            {/* Dynamic Fields - Shown when added via Add More */}
                                            {visibleAllowances.houseRent && (
                                                <div className="relative group">
                                                    <label className="block text-sm font-medium text-gray-700 mb-2">
                                                        House Rent Allowance
                                                    </label>
                                                    <div className="flex items-center gap-4">
                                                        <div className="flex-1 relative">
                                                            <input
                                                                type="number"
                                                                step="0.01"
                                                                min="0"
                                                                max="100"
                                                                value={salaryDetails.houseRentPercentage || ''}
                                                                onChange={(e) => {
                                                                    const value = e.target.value;
                                                                    if (value === '' || (parseFloat(value) >= 0 && parseFloat(value) <= 100)) {
                                                                        handleSalaryChange('houseRentPercentage', value);
                                                                    }
                                                                }}
                                                                onBlur={(e) => {
                                                                    // Format to 2 decimal places on blur
                                                                    const value = e.target.value;
                                                                    if (value) {
                                                                        const numValue = parseFloat(value) || 0;
                                                                        const formatted = roundPercentage(numValue).toFixed(2);
                                                                        if (formatted !== value) {
                                                                            handleSalaryChange('houseRentPercentage', formatted);
                                                                        }
                                                                    }
                                                                }}
                                                                className="w-full px-4 pr-12 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                                placeholder="0"
                                                            />
                                                            <div className="absolute right-1 top-0 bottom-0 flex flex-col">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        const current = parseFloat(salaryDetails.houseRentPercentage) || 0;
                                                                        // Round to nearest integer, then add 1 (no fractional changes)
                                                                        const roundedCurrent = Math.round(current);
                                                                        const newValue = Math.min(100, roundedCurrent + 1);
                                                                        handleSalaryChange('houseRentPercentage', newValue.toString());
                                                                    }}
                                                                    className="flex-1 px-1 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-t text-xs"
                                                                    title="Increase"
                                                                >
                                                                    ▲
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        const current = parseFloat(salaryDetails.houseRentPercentage) || 0;
                                                                        // Round to nearest integer, then subtract 1 (no fractional changes)
                                                                        const roundedCurrent = Math.round(current);
                                                                        const newValue = Math.max(0, roundedCurrent - 1);
                                                                        handleSalaryChange('houseRentPercentage', newValue.toString());
                                                                    }}
                                                                    className="flex-1 px-1 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-b text-xs"
                                                                    title="Decrease"
                                                                >
                                                                    ▼
                                                                </button>
                                                            </div>
                                                            <span className="absolute right-12 top-1/2 -translate-y-1/2 text-gray-500">%</span>
                                                        </div>
                                                        <div className="flex-1 relative">
                                                            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500">{payCode}</span>
                                                            <input
                                                                type="number"
                                                                step="1"
                                                                min="0"
                                                                value={salaryDetails.houseRentAllowance}
                                                                onChange={(e) => {
                                                                    const value = e.target.value;
                                                                    // Only allow whole numbers
                                                                    if (value === '' || /^\d+$/.test(value)) {
                                                                        handleSalaryChange('houseRentAllowance', value);
                                                                    }
                                                                }}
                                                                onBlur={(e) => {
                                                                    // Round to nearest whole number on blur
                                                                    const value = e.target.value;
                                                                    if (value) {
                                                                        const rounded = Math.round(parseFloat(value) || 0);
                                                                        if (rounded.toString() !== value) {
                                                                            handleSalaryChange('houseRentAllowance', rounded.toString());
                                                                        }
                                                                    }
                                                                }}
                                                                className="w-full pl-16 pr-12 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                                                                placeholder="0"
                                                            />
                                                            {payCode !== 'AED' && (
                                                                <div className="mt-2">
                                                                    <SalaryAedAmountInput
                                                                        localAmount={salaryDetails.houseRentAllowance}
                                                                        currency={payCode}
                                                                        rates={aedRates}
                                                                        onAedChange={(value) => applyComponentAed('houseRentAllowance', value)}
                                                                    />
                                                                </div>
                                                            )}
                                                            <button
                                                                onClick={() => {
                                                                    setVisibleAllowances(prev => ({ ...prev, houseRent: false }));
                                                                    setSalaryDetails(prev => ({ ...prev, houseRentAllowance: '', houseRentPercentage: '' }));
                                                                }}
                                                                className="absolute right-2 top-1/2 -translate-y-1/2 text-red-500 hover:text-red-700 p-1"
                                                                title="Remove"
                                                            >
                                                                ✕
                                                            </button>
                                                        </div>
                                                    </div>
                                                </div>
                                            )}

                                            {visibleAllowances.vehicle && (
                                                <div className="relative group">
                                                    <label className="block text-sm font-medium text-gray-700 mb-2">
                                                        Vehicle Allowance
                                                    </label>
                                                    <div className="flex items-center gap-4">
                                                        <div className="flex-1 relative">
                                                            <input
                                                                type="number"
                                                                step="0.01"
                                                                min="0"
                                                                max="100"
                                                                value={salaryDetails.vehiclePercentage || ''}
                                                                onChange={(e) => {
                                                                    const value = e.target.value;
                                                                    if (value === '' || (parseFloat(value) >= 0 && parseFloat(value) <= 100)) {
                                                                        handleSalaryChange('vehiclePercentage', value);
                                                                    }
                                                                }}
                                                                onBlur={(e) => {
                                                                    // Format to 2 decimal places on blur
                                                                    const value = e.target.value;
                                                                    if (value) {
                                                                        const numValue = parseFloat(value) || 0;
                                                                        const formatted = roundPercentage(numValue).toFixed(2);
                                                                        if (formatted !== value) {
                                                                            handleSalaryChange('vehiclePercentage', formatted);
                                                                        }
                                                                    }
                                                                }}
                                                                className="w-full px-4 pr-12 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                                placeholder="0"
                                                            />
                                                            <div className="absolute right-1 top-0 bottom-0 flex flex-col">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        const current = parseFloat(salaryDetails.vehiclePercentage) || 0;
                                                                        // Round to nearest integer, then add 1 (no fractional changes)
                                                                        const roundedCurrent = Math.round(current);
                                                                        const newValue = Math.min(100, roundedCurrent + 1);
                                                                        handleSalaryChange('vehiclePercentage', newValue.toString());
                                                                    }}
                                                                    className="flex-1 px-1 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-t text-xs"
                                                                    title="Increase"
                                                                >
                                                                    ▲
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        const current = parseFloat(salaryDetails.vehiclePercentage) || 0;
                                                                        // Round to nearest integer, then subtract 1 (no fractional changes)
                                                                        const roundedCurrent = Math.round(current);
                                                                        const newValue = Math.max(0, roundedCurrent - 1);
                                                                        handleSalaryChange('vehiclePercentage', newValue.toString());
                                                                    }}
                                                                    className="flex-1 px-1 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-b text-xs"
                                                                    title="Decrease"
                                                                >
                                                                    ▼
                                                                </button>
                                                            </div>
                                                            <span className="absolute right-12 top-1/2 -translate-y-1/2 text-gray-500">%</span>
                                                        </div>
                                                        <div className="flex-1 relative">
                                                            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500">{payCode}</span>
                                                            <input
                                                                type="number"
                                                                step="1"
                                                                min="0"
                                                                value={salaryDetails.vehicleAllowance}
                                                                onChange={(e) => {
                                                                    const value = e.target.value;
                                                                    // Only allow whole numbers
                                                                    if (value === '' || /^\d+$/.test(value)) {
                                                                        handleSalaryChange('vehicleAllowance', value);
                                                                    }
                                                                }}
                                                                onBlur={(e) => {
                                                                    // Round to nearest whole number on blur
                                                                    const value = e.target.value;
                                                                    if (value) {
                                                                        const rounded = Math.round(parseFloat(value) || 0);
                                                                        if (rounded.toString() !== value) {
                                                                            handleSalaryChange('vehicleAllowance', rounded.toString());
                                                                        }
                                                                    }
                                                                }}
                                                                className="w-full pl-16 pr-12 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                                                                placeholder="0"
                                                            />
                                                            {payCode !== 'AED' && (
                                                                <div className="mt-2">
                                                                    <SalaryAedAmountInput
                                                                        localAmount={salaryDetails.vehicleAllowance}
                                                                        currency={payCode}
                                                                        rates={aedRates}
                                                                        onAedChange={(value) => applyComponentAed('vehicleAllowance', value)}
                                                                    />
                                                                </div>
                                                            )}
                                                            <button
                                                                onClick={() => {
                                                                    setVisibleAllowances(prev => ({ ...prev, vehicle: false }));
                                                                    setSalaryDetails(prev => ({ ...prev, vehicleAllowance: '', vehiclePercentage: '' }));
                                                                }}
                                                                className="absolute right-2 top-1/2 -translate-y-1/2 text-red-500 hover:text-red-700 p-1"
                                                                title="Remove"
                                                            >
                                                                ✕
                                                            </button>
                                                        </div>
                                                    </div>
                                                </div>
                                            )}

                                            {visibleAllowances.fuel && (
                                                <div className="relative group">
                                                    <label className="block text-sm font-medium text-gray-700 mb-2">
                                                        Fuel Allowance
                                                    </label>
                                                    <div className="flex items-center gap-4">
                                                        <div className="flex-1 relative">
                                                            <input
                                                                type="number"
                                                                step="0.01"
                                                                min="0"
                                                                max="100"
                                                                value={salaryDetails.fuelPercentage || ''}
                                                                onChange={(e) => {
                                                                    const value = e.target.value;
                                                                    if (value === '' || (parseFloat(value) >= 0 && parseFloat(value) <= 100)) {
                                                                        handleSalaryChange('fuelPercentage', value);
                                                                    }
                                                                }}
                                                                onBlur={(e) => {
                                                                    // Format to 2 decimal places on blur
                                                                    const value = e.target.value;
                                                                    if (value) {
                                                                        const numValue = parseFloat(value) || 0;
                                                                        const formatted = roundPercentage(numValue).toFixed(2);
                                                                        if (formatted !== value) {
                                                                            handleSalaryChange('fuelPercentage', formatted);
                                                                        }
                                                                    }
                                                                }}
                                                                className="w-full px-4 pr-12 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                                placeholder="0"
                                                            />
                                                            <div className="absolute right-1 top-0 bottom-0 flex flex-col">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        const current = parseFloat(salaryDetails.fuelPercentage) || 0;
                                                                        // Round to nearest integer, then add 1 (no fractional changes)
                                                                        const roundedCurrent = Math.round(current);
                                                                        const newValue = Math.min(100, roundedCurrent + 1);
                                                                        handleSalaryChange('fuelPercentage', newValue.toString());
                                                                    }}
                                                                    className="flex-1 px-1 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-t text-xs"
                                                                    title="Increase"
                                                                >
                                                                    ▲
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        const current = parseFloat(salaryDetails.fuelPercentage) || 0;
                                                                        // Round to nearest integer, then subtract 1 (no fractional changes)
                                                                        const roundedCurrent = Math.round(current);
                                                                        const newValue = Math.max(0, roundedCurrent - 1);
                                                                        handleSalaryChange('fuelPercentage', newValue.toString());
                                                                    }}
                                                                    className="flex-1 px-1 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-b text-xs"
                                                                    title="Decrease"
                                                                >
                                                                    ▼
                                                                </button>
                                                            </div>
                                                            <span className="absolute right-12 top-1/2 -translate-y-1/2 text-gray-500">%</span>
                                                        </div>
                                                        <div className="flex-1 relative">
                                                            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500">{payCode}</span>
                                                            <input
                                                                type="number"
                                                                step="1"
                                                                min="0"
                                                                value={salaryDetails.fuelAllowance}
                                                                onChange={(e) => {
                                                                    const value = e.target.value;
                                                                    // Only allow whole numbers
                                                                    if (value === '' || /^\d+$/.test(value)) {
                                                                        handleSalaryChange('fuelAllowance', value);
                                                                    }
                                                                }}
                                                                onBlur={(e) => {
                                                                    // Round to nearest whole number on blur
                                                                    const value = e.target.value;
                                                                    if (value) {
                                                                        const rounded = Math.round(parseFloat(value) || 0);
                                                                        if (rounded.toString() !== value) {
                                                                            handleSalaryChange('fuelAllowance', rounded.toString());
                                                                        }
                                                                    }
                                                                }}
                                                                className="w-full pl-16 pr-12 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                                                                placeholder="0"
                                                            />
                                                            {payCode !== 'AED' && (
                                                                <div className="mt-2">
                                                                    <SalaryAedAmountInput
                                                                        localAmount={salaryDetails.fuelAllowance}
                                                                        currency={payCode}
                                                                        rates={aedRates}
                                                                        onAedChange={(value) => applyComponentAed('fuelAllowance', value)}
                                                                    />
                                                                </div>
                                                            )}
                                                            <button
                                                                onClick={() => {
                                                                    setVisibleAllowances(prev => ({ ...prev, fuel: false }));
                                                                    setSalaryDetails(prev => ({ ...prev, fuelAllowance: '', fuelPercentage: '' }));
                                                                }}
                                                                className="absolute right-2 top-1/2 -translate-y-1/2 text-red-500 hover:text-red-700 p-1"
                                                                title="Remove"
                                                            >
                                                                ✕
                                                            </button>
                                                        </div>
                                                    </div>
                                                </div>
                                            )}

                                            {/* Render Additional/Custom Allowances */}
                                            {salaryDetails.additionalAllowances.map((allowance, index) => (
                                                <div key={index} className="relative group">
                                                    <label className="block text-sm font-medium text-gray-700 mb-2">
                                                        {allowance.type || 'Custom Allowance'}
                                                    </label>
                                                    <div className="flex items-center gap-4">
                                                        <div className="flex-1 relative">
                                                            <input
                                                                type="number"
                                                                step="0.01"
                                                                value={allowance.percentage || ''}
                                                                onChange={(e) => {
                                                                    const newAllowances = [...salaryDetails.additionalAllowances];
                                                                    const percentage = parseFloat(e.target.value) || 0;
                                                                    // Use current monthly salary for percentage calculation
                                                                    const monthly = parseFloat(salaryDetails.monthlySalary) || 0;
                                                                    newAllowances[index].percentage = percentage;
                                                                    newAllowances[index].amount = (monthly * percentage / 100).toFixed(2);
                                                                    setSalaryDetails(prev => ({ ...prev, additionalAllowances: newAllowances }));
                                                                }}
                                                                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                                                                placeholder="0"
                                                            />
                                                            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-500">%</span>
                                                        </div>
                                                        <div className="flex-1 relative">
                                                            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500">{payCode}</span>
                                                            <input
                                                                type="number"
                                                                step="0.01"
                                                                value={allowance.amount || ''}
                                                                onChange={(e) => {
                                                                    const newAllowances = [...salaryDetails.additionalAllowances];
                                                                    const amount = parseFloat(e.target.value) || 0;
                                                                    // Use current monthly salary for percentage calculation
                                                                    const monthly = parseFloat(salaryDetails.monthlySalary) || 0;
                                                                    newAllowances[index].amount = amount;
                                                                    if (monthly > 0) {
                                                                        newAllowances[index].percentage = ((amount / monthly) * 100).toFixed(2);
                                                                    }
                                                                    setSalaryDetails(prev => ({ ...prev, additionalAllowances: newAllowances }));
                                                                }}
                                                                className="w-full pl-16 pr-12 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                                                                placeholder="0.00"
                                                            />
                                                            {payCode !== 'AED' && (
                                                                <div className="mt-2">
                                                                    <SalaryAedAmountInput
                                                                        localAmount={allowance.amount}
                                                                        currency={payCode}
                                                                        rates={aedRates}
                                                                        onAedChange={(rawAed) => {
                                                                            const local = rawAed === '' ? 0 : localAmountFromAed(rawAed, payCode, aedRates);
                                                                            if (rawAed !== '' && local == null) return;
                                                                            const newAllowances = [...salaryDetails.additionalAllowances];
                                                                            const amount = rawAed === '' ? 0 : Math.round(local);
                                                                            const monthly = parseFloat(salaryDetails.monthlySalary) || 0;
                                                                            newAllowances[index].amount = amount;
                                                                            if (monthly > 0) {
                                                                                newAllowances[index].percentage = ((amount / monthly) * 100).toFixed(2);
                                                                            }
                                                                            setSalaryDetails(prev => ({ ...prev, additionalAllowances: newAllowances }));
                                                                        }}
                                                                    />
                                                                </div>
                                                            )}
                                                            <button
                                                                onClick={() => {
                                                                    const newAllowances = salaryDetails.additionalAllowances.filter((_, i) => i !== index);
                                                                    setSalaryDetails(prev => ({ ...prev, additionalAllowances: newAllowances }));
                                                                }}
                                                                className="absolute right-2 top-1/2 -translate-y-1/2 text-red-500 hover:text-red-700 p-1"
                                                                title="Remove"
                                                            >
                                                                ✕
                                                            </button>
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>

                                        <div className="mt-6">
                                            <button
                                                onClick={() => setShowAddMoreModal(true)}
                                                className="text-blue-600 hover:text-blue-700 font-medium flex items-center gap-2"
                                                type="button"
                                            >
                                                <span className="text-lg font-bold">+</span> Add More
                                            </button>
                                        </div>

                                        {/* Add More Modal */}
                                        <AlertDialog open={showAddMoreModal} onOpenChange={setShowAddMoreModal}>
                                            <AlertDialogContent className="max-w-md">
                                                <AlertDialogHeader>
                                                    <AlertDialogTitle>Add Allowance</AlertDialogTitle>
                                                    <AlertDialogDescription>
                                                        Select an allowance type to add to the salary structure.
                                                    </AlertDialogDescription>
                                                </AlertDialogHeader>
                                                <div className="py-4 space-y-2">
                                                    {!visibleAllowances.houseRent && (
                                                        <button
                                                            onClick={() => {
                                                                setVisibleAllowances(prev => ({ ...prev, houseRent: true }));
                                                                const balance = calculateBalanceForAllowance('houseRent');
                                                                setSalaryDetails(prev => ({
                                                                    ...prev,
                                                                    houseRentAllowance: balance.amount,
                                                                    houseRentPercentage: balance.percentage
                                                                }));
                                                                setShowAddMoreModal(false);
                                                            }}
                                                            className="w-full text-left px-4 py-3 hover:bg-gray-100 text-sm text-gray-700 rounded-lg border border-gray-200 transition-colors"
                                                        >
                                                            House Rent Allowance
                                                        </button>
                                                    )}
                                                    {!visibleAllowances.vehicle && (
                                                        <button
                                                            onClick={() => {
                                                                setVisibleAllowances(prev => ({ ...prev, vehicle: true }));
                                                                const balance = calculateBalanceForAllowance('vehicle');
                                                                setSalaryDetails(prev => ({
                                                                    ...prev,
                                                                    vehicleAllowance: balance.amount,
                                                                    vehiclePercentage: balance.percentage
                                                                }));
                                                                setShowAddMoreModal(false);
                                                            }}
                                                            className="w-full text-left px-4 py-3 hover:bg-gray-100 text-sm text-gray-700 rounded-lg border border-gray-200 transition-colors"
                                                        >
                                                            Vehicle Allowance
                                                        </button>
                                                    )}
                                                    {!visibleAllowances.fuel && (
                                                        <button
                                                            onClick={() => {
                                                                setVisibleAllowances(prev => ({ ...prev, fuel: true }));
                                                                const balance = calculateBalanceForAllowance('fuel');
                                                                setSalaryDetails(prev => ({
                                                                    ...prev,
                                                                    fuelAllowance: balance.amount,
                                                                    fuelPercentage: balance.percentage
                                                                }));
                                                                setShowAddMoreModal(false);
                                                            }}
                                                            className="w-full text-left px-4 py-3 hover:bg-gray-100 text-sm text-gray-700 rounded-lg border border-gray-200 transition-colors"
                                                        >
                                                            Fuel Allowance
                                                        </button>
                                                    )}
                                                    {!visibleAllowances.other && (
                                                        <button
                                                            onClick={() => {
                                                                setVisibleAllowances(prev => ({ ...prev, other: true }));
                                                                const balance = calculateBalanceForAllowance('other');
                                                                setSalaryDetails(prev => ({
                                                                    ...prev,
                                                                    otherAllowance: balance.amount,
                                                                    otherPercentage: balance.percentage
                                                                }));
                                                                setShowAddMoreModal(false);
                                                            }}
                                                            className="w-full text-left px-4 py-3 hover:bg-gray-100 text-sm text-gray-700 rounded-lg border border-gray-200 transition-colors"
                                                        >
                                                            Other Allowance
                                                        </button>
                                                    )}
                                                    {visibleAllowances.houseRent && visibleAllowances.vehicle && visibleAllowances.fuel && visibleAllowances.other && (
                                                        <p className="text-sm text-gray-500 text-center py-2">All allowances have been added</p>
                                                    )}
                                                </div>
                                                <AlertDialogFooter>
                                                    <AlertDialogCancel>Close</AlertDialogCancel>
                                                </AlertDialogFooter>
                                            </AlertDialogContent>
                                        </AlertDialog>

                                        <div className="mt-8 pt-6 border-t">
                                            <div className="flex justify-between items-center">
                                                <span className="text-lg font-semibold text-gray-700">Total:</span>
                                                <span className="text-2xl font-bold text-gray-800">
                                                    {formatPayMoney(
                                                        calculateTotal(),
                                                        payCode,
                                                        aedRates,
                                                        2,
                                                        resolvedMonthlySalaryAed(calculateTotal(), payCode, aedRates, salaryDetails.monthlySalaryAed),
                                                    )}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Step 3: Personal Details */}
                            {currentStep === 3 && (
                                <div>
                                    <div className="grid grid-cols-2 gap-6">
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-2">
                                                Date of Birth
                                            </label>
                                            <DatePicker
                                                value={personalDetails.dateOfBirth || ''}
                                                onChange={(date) => handleDateChange('personal', 'dateOfBirth', date)}
                                                className={`w-full ${(fieldErrors?.personal && fieldErrors.personal.dateOfBirth) ? 'border-red-500 bg-red-50' : 'border-blue-200 bg-blue-50 text-blue-900'}`}
                                                disabledDays={{ after: new Date() }}
                                            />
                                            {fieldErrors.personal.dateOfBirth && (
                                                <p className="text-xs text-red-500 mt-1">{fieldErrors.personal.dateOfBirth}</p>
                                            )}
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-2">
                                                Age (Autofill)
                                            </label>
                                            <input
                                                type="text"
                                                value={personalDetails.age}
                                                readOnly
                                                className="w-full px-4 py-2 border border-gray-300 rounded-lg bg-gray-50"
                                                placeholder="Age"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-2">
                                                Nationality
                                            </label>
                                            <Select
                                                instanceId="nationality-select"
                                                inputId="nationality-select-input"
                                                value={getSelectedCountry(personalDetails.nationality)}
                                                onChange={(option) => handlePersonalDetailsChange('nationality', option?.value || '')}
                                                options={countryOptions}
                                                placeholder="Select Nationality"
                                                styles={selectStyles}
                                                className="text-sm"
                                                classNamePrefix="rs"
                                            />
                                        </div>

                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-2">
                                                Gender <span className="text-red-500">*</span>
                                            </label>
                                            <select
                                                value={personalDetails.gender}
                                                onChange={(e) => handlePersonalDetailsChange('gender', e.target.value)}
                                                className={`w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${fieldErrors.personal.gender ? 'border-red-500 focus:ring-red-500' : 'border-gray-300'}`}
                                            >
                                                <option value="">Select Gender</option>
                                                <option value="male">Male</option>
                                                <option value="female">Female</option>
                                                <option value="other">Other</option>
                                            </select>
                                            {fieldErrors.personal.gender && (
                                                <p className="text-xs text-red-500 mt-1">{fieldErrors.personal.gender}</p>
                                            )}
                                        </div>

                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-2">
                                                Fathers Name
                                            </label>
                                            <input
                                                type="text"
                                                value={personalDetails.fathersName}
                                                onChange={(e) => handleFatherNameChange(e.target.value)}
                                                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                                                placeholder="Fathers Name"
                                            />
                                            {fieldErrors.personal.fathersName && (
                                                <p className="text-xs text-red-500 mt-1">{fieldErrors.personal.fathersName}</p>
                                            )}
                                        </div>
                                        <div className="col-span-2">
                                            <label className="block text-sm font-medium text-gray-700 mb-2">
                                                Address
                                            </label>
                                            <input
                                                type="text"
                                                value={personalDetails.addressLine1}
                                                onChange={(e) => handlePersonalDetailsChange('addressLine1', e.target.value)}
                                                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                                                placeholder="Address"
                                            />
                                            {fieldErrors.personal.addressLine1 && (
                                                <p className="text-xs text-red-500 mt-1">{fieldErrors.personal.addressLine1}</p>
                                            )}
                                        </div>
                                        <div className="col-span-2">
                                            <label className="block text-sm font-medium text-gray-700 mb-2">
                                                Apartment / Villa / Flat
                                            </label>
                                            <input
                                                type="text"
                                                value={personalDetails.addressLine2}
                                                onChange={(e) => handlePersonalDetailsChange('addressLine2', e.target.value)}
                                                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                                                placeholder="Apartment / Villa / Flat"
                                            />
                                            {fieldErrors.personal.addressLine2 && (
                                                <p className="text-xs text-red-500 mt-1">{fieldErrors.personal.addressLine2}</p>
                                            )}
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-2">
                                                Country
                                            </label>
                                            <Select
                                                instanceId="country-select"
                                                inputId="country-select-input"
                                                value={getSelectedCountry(personalDetails.country)}
                                                onChange={(option) => handlePersonalDetailsChange('country', option?.value || '')}
                                                options={countryOptions}
                                                placeholder="Select Country"
                                                styles={selectStyles}
                                                className="text-sm"
                                                classNamePrefix="rs"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-2">
                                                State
                                            </label>
                                            <Select
                                                instanceId="state-select"
                                                inputId="state-select-input"
                                                value={getSelectedState(personalDetails.state, stateOptions)}
                                                onChange={(option) => handlePersonalDetailsChange('state', option?.value || '')}
                                                options={stateOptions}
                                                placeholder="Select State"
                                                styles={selectStyles}
                                                className="text-sm"
                                                classNamePrefix="rs"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-2">
                                                City
                                            </label>
                                            <input
                                                type="text"
                                                value={personalDetails.city}
                                                onChange={(e) => handlePersonalDetailsChange('city', e.target.value)}
                                                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                                                placeholder="City"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-medium text-gray-700 mb-2">
                                                Postal Code
                                            </label>
                                            <input
                                                type="text"
                                                value={personalDetails.postalCode}
                                                onChange={(e) => handlePersonalDetailsChange('postalCode', e.target.value)}
                                                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                                                placeholder="Postal Code"
                                            />
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Error Message */}
                            {error && (
                                <div className="mt-4 p-4 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm whitespace-pre-line">
                                    <div className="font-semibold mb-2">Please fix the following errors:</div>
                                    {error}
                                </div>
                            )}

                            {/* Action Buttons */}
                            <div className="mt-8 flex items-center justify-between pt-6 border-t">
                                <div>
                                    {currentStep === 1 ? (
                                        <button
                                            onClick={() => router.push('/emp')}
                                            disabled={loading || checkingWhatsApp}
                                            className="px-6 py-2 text-gray-700 hover:bg-gray-100 rounded-lg font-medium disabled:opacity-50"
                                        >
                                            Cancel
                                        </button>
                                    ) : (
                                        <button
                                            onClick={handleBack}
                                            disabled={loading || checkingWhatsApp}
                                            className="px-6 py-2 text-gray-700 hover:bg-gray-100 rounded-lg font-medium disabled:opacity-50"
                                        >
                                            Back
                                        </button>
                                    )}
                                </div>
                                <button
                                    onClick={handleSaveAndContinue}
                                    disabled={loading || checkingWhatsApp || !allowSave}
                                    title={
                                        !allowSave
                                            ? (id ? 'Enable Edit on Employee List in your group permissions' : 'Enable Create on Add Employee in your group permissions')
                                            : undefined
                                    }
                                    className="px-6 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    {loading ? 'Saving...' : currentStep === 3 ? 'Save' : 'Save and Continue'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

