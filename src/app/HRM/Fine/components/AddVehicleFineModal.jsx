'use client';

import { useState, useRef, useEffect, useMemo } from 'react';
import { X, Upload, Trash2, Plus } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { DatePicker } from "@/components/ui/date-picker";
import { MonthYearPicker } from "@/components/ui/month-year-picker";
import Select from 'react-select';
import {
    validateVehicleFine,
    VEHICLE_FINE_LIMITS,
    getVehicleFinePayableTotal,
    toVehicleFinePartyPayableAmount,
} from '@/app/HRM/Fine/utils/validateVehicleFine';
import {
    ERP_ATTACHMENT_ACCEPT,
    ERP_JPEG_ACCEPT,
    filterErpUploadFiles,
    validateErpUploadFile,
} from '@/utils/uploadFileTypes';
import ApprovedFineScheduleEditShell from './ApprovedFineScheduleEditShell';
import { submitApprovedFineScheduleEdit } from '../utils/fineApprovedEdit';
import { validateApprovedFineScheduleEdit } from '../utils/validateFineDeductionVsVisa';
import ZohoVendorSelect from '@/components/ZohoVendorSelect';
import ZohoUpdateConfirmModal from './ZohoUpdateConfirmModal';
import { toFineDateInputValue, toFineMonthInputValue } from '../utils/fineScheduleUtils';
import { fetchSignedAssessmentMediaUrl } from '@/app/HRM/Asset/Vehicle/utils/vehicleHandoverImageUtils';

function storedDamageImageRows(initialData) {
    const source = Array.isArray(initialData?.attachments) && initialData.attachments.length > 0
        ? initialData.attachments
        : initialData?.attachment?.url || initialData?.attachment?.publicId
            ? [initialData.attachment]
            : [];

    return source.flatMap((att, index) => {
        const publicId = String(att?.publicId || '').trim();
        const rawUrl = String(att?.url || '').trim();
        const displayUrl = rawUrl.startsWith('http') || rawUrl.startsWith('data:') ? rawUrl : '';
        if (!publicId && !displayUrl) return [];
        return [{
            id: `existing-${index}-${publicId || index}`,
            name: att?.name || `Image ${index + 1}`,
            url: displayUrl,
            publicId,
            existing: true,
        }];
    });
}

function durableFineImagePayload(item) {
    const publicId = String(item?.publicId || '').trim();
    const rawUrl = String(item?.url || '').trim();
    const url = rawUrl.startsWith('https://') || rawUrl.startsWith('http://') ? rawUrl : '';
    if (!publicId && !url) return null;
    return {
        name: item.name,
        ...(url ? { url } : {}),
        ...(publicId ? { publicId } : {}),
    };
}

function personDisplayName(person) {
    if (!person || typeof person !== 'object') return '';
    const name = `${person.firstName || ''} ${person.lastName || ''}`.trim();
    if (name) return name;
    return String(person.employeeName || person.name || '').trim();
}

function companyDisplayName(company) {
    if (!company) return '';
    if (typeof company === 'string') {
        const value = company.trim();
        if (!value || /^[a-f0-9]{24}$/i.test(value)) return '';
        return value;
    }
    return String(
        company.nickName ||
        company.companyShortName ||
        company.companyName ||
        company.name ||
        '',
    ).trim();
}

/** Current vehicle holder. Informational only — the fine is charged to the Employee dropdown. */
function resolveVehicleAssigneeLabel(vehicle, employees = []) {
    if (!vehicle) return '';

    const assignee = vehicle.assignedTo;
    if (assignee && typeof assignee === 'object') {
        const name = personDisplayName(assignee);
        if (name) return name;
        const employeeId = String(assignee.employeeId || '').trim();
        if (employeeId) {
            const match = employees.find((emp) => String(emp.employeeId || '') === employeeId);
            return personDisplayName(match) || employeeId;
        }
    }

    if (typeof assignee === 'string' && assignee.trim()) {
        const id = assignee.trim();
        const match = employees.find(
            (emp) =>
                String(emp.employeeId || '') === id ||
                String(emp._id || emp.id || '') === id,
        );
        const name = personDisplayName(match);
        if (name) return name;
    }

    const companyName = companyDisplayName(vehicle.assignedCompany);
    if (companyName) return companyName;

    return 'Unassigned';
}

export default function AddVehicleFineModal({
    isOpen,
    onClose,
    onSuccess,
    employees = [],
    vehicles = [],
    onBack,
    initialData,
    isResubmitting = false,
    scheduleOnlyEdit = false,
    fineCategory = 'Violation',
    fineTypeName = 'Vehicle Fine',
    allowMultipleImages = false,
}) {
    const { toast } = useToast();
    const [showZohoConfirm, setShowZohoConfirm] = useState(false);
    const [pendingPayload, setPendingPayload] = useState(null);
    // Vehicles are now passed via props
    const [selectedVehicleId, setSelectedVehicleId] = useState('');
    const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
    const [searchQuery, setSearchQuery] = useState('');

    const [formData, setFormData] = useState({
        fineAmount: '',
        responsibleFor: 'Employee',
        employeeAmount: '',
        companyAmount: '',
        payableDuration: '1',
        monthStart: toFineMonthInputValue(), // YYYY-MM
        awardedDate: toFineDateInputValue(),
        description: '',
        attachment: null,
        attachmentBase64: '',
        attachmentName: '',
        attachmentMime: '',
        companyDescription: '',
        serviceCharge: '',
        discount: '',
        fineSource: '',
        zohoVendorId: '',
        zohoVendorName: '',
    });

    const [errors, setErrors] = useState({});
    const [submitting, setSubmitting] = useState(false);
    const [companies, setCompanies] = useState([]);
    const [selectedCompanyId, setSelectedCompanyId] = useState('');
    const [fleetVehicles, setFleetVehicles] = useState([]);
    const [imageAttachments, setImageAttachments] = useState([]);
    const [existingImages, setExistingImages] = useState([]);
    const fileInputRef = useRef(null);
    const imageInputRef = useRef(null);

    const vehicleOptions = (vehicles.length > 0 ? vehicles : fleetVehicles).filter(
        (v) => String(v?.vehicleDispositionStatus || '').trim().toLowerCase() !== 'sold',
    );


    // Populate data when modal opens
    useEffect(() => {
        if (isOpen && initialData) {
            setSelectedVehicleId(initialData.vehicleId || '');

            // Handle array of assigned employees (even if size 1) or flat field
            const empId = initialData.assignedEmployees?.[0]?.employeeId || initialData.employeeId || '';
            setSelectedEmployeeId(empId);

            const isBoth = (initialData.responsibleFor || 'Employee') === 'Employee & Company';
            const sc = parseFloat(initialData.serviceCharge || 0) || 0;
            const discountAmt = parseFloat(initialData.discount || 0) || 0;
            const grandTotal = parseFloat(initialData.totalFineAmount || initialData.fineAmount || 0) || 0;
            const empStored = parseFloat(initialData.employeeAmount || 0) || 0;
            const compStored = parseFloat(initialData.companyAmount || 0) || 0;
            const partsBase = empStored + compStored;
            const baseFineAmount =
                partsBase > 0.001 ? partsBase : Math.max(0, grandTotal - sc + discountAmt);

            // Prefer top-level companyAmount; else recover from company party row
            const companyParty = (initialData.assignedEmployees || []).find(
                (e) => e?.employeeId === 'VEGA-HR-0000',
            );
            let storedEmpBase =
                initialData.employeeAmount !== undefined &&
                initialData.employeeAmount !== null &&
                initialData.employeeAmount !== ''
                    ? parseFloat(initialData.employeeAmount)
                    : NaN;
            let storedCompBase =
                initialData.companyAmount !== undefined &&
                initialData.companyAmount !== null &&
                initialData.companyAmount !== ''
                    ? parseFloat(initialData.companyAmount)
                    : NaN;
            if ((!Number.isFinite(storedCompBase) || storedCompBase < 0.01) && companyParty) {
                const partyBase = parseFloat(companyParty.employeeAmount);
                const partyPayable = parseFloat(companyParty.individualAmount ?? companyParty.fineAmount);
                if (Number.isFinite(partyBase) && partyBase > 0) storedCompBase = partyBase;
                else if (Number.isFinite(partyPayable) && partyPayable > 0) {
                    storedCompBase = Math.max(0, partyPayable - sc / 2);
                }
            }
            if (!Number.isFinite(storedEmpBase) || storedEmpBase < 0) {
                storedEmpBase = Math.max(0, baseFineAmount - (Number.isFinite(storedCompBase) ? storedCompBase : 0));
            }
            if (!Number.isFinite(storedCompBase) || storedCompBase < 0) {
                storedCompBase = Math.max(0, baseFineAmount - storedEmpBase);
            }
            
            let uiEmployeeAmount = String(initialData.employeeAmount ?? '');
            let uiCompanyAmount = String(initialData.companyAmount ?? '');
            
            if (isBoth) {
                // UI portions = payable (base + service-charge share − discount share)
                let empBase = Number.isFinite(storedEmpBase) ? storedEmpBase : 0;
                let compBase = Number.isFinite(storedCompBase) ? storedCompBase : 0;
                const grossGrand = baseFineAmount + sc;
                const netGrand = Math.max(0, Number((grossGrand - discountAmt).toFixed(2)));
                // Legacy: portions already saved as payables (sum ≈ grand) — scale to net
                if (
                    sc > 0 &&
                    Math.abs(empBase + compBase - grandTotal) <= 0.05 &&
                    Math.abs(empBase + compBase - baseFineAmount) > 0.05
                ) {
                    const legacySum = empBase + compBase;
                    if (legacySum > 0 && netGrand !== legacySum) {
                        uiEmployeeAmount = String(Number(((empBase / legacySum) * netGrand).toFixed(2)));
                        uiCompanyAmount = String(Number((netGrand - parseFloat(uiEmployeeAmount)).toFixed(2)));
                    } else {
                        uiEmployeeAmount = String(empBase);
                        uiCompanyAmount = String(compBase);
                    }
                } else {
                    const empGross = Number(toVehicleFinePartyPayableAmount(empBase, sc, 2).toFixed(2));
                    const compGross = Number(toVehicleFinePartyPayableAmount(compBase, sc, 2).toFixed(2));
                    if (grossGrand > 0 && discountAmt > 0) {
                        uiEmployeeAmount = String(Number(((empGross / grossGrand) * netGrand).toFixed(2)));
                        uiCompanyAmount = String(Number((netGrand - parseFloat(uiEmployeeAmount)).toFixed(2)));
                    } else {
                        uiEmployeeAmount = String(empGross);
                        uiCompanyAmount = String(compGross);
                    }
                }
            }

            setFormData({
                fineAmount: String(baseFineAmount || ''),
                responsibleFor: initialData.responsibleFor || 'Employee',
                employeeAmount: uiEmployeeAmount,
                companyAmount: uiCompanyAmount,
                payableDuration: String(initialData.payableDuration || '1'),
                monthStart: initialData.monthStart || toFineMonthInputValue(),
                awardedDate: initialData.awardedDate
                    ? toFineDateInputValue(initialData.awardedDate)
                    : toFineDateInputValue(),
                description: initialData.description || '',
                attachment: null,
                attachmentBase64: '',
                attachmentName: initialData.attachment?.name || '',
                attachmentMime: '',
                companyDescription: initialData.companyDescription || '',
                serviceCharge: String(initialData.serviceCharge || ''),
                discount: String(initialData.discount || ''),
                fineSource: initialData.fineSource || '',
                zohoVendorId: initialData.zohoVendorId || '',
                zohoVendorName: initialData.zohoVendorName || initialData.fineSource || '',
            });

            setExistingImages(storedDamageImageRows(initialData));
            setImageAttachments([]);

        } else if (isOpen) {
            // Reset if opening in create mode
            setSelectedVehicleId('');
            setSelectedEmployeeId('');
            setFormData({
                fineAmount: '',
                responsibleFor: 'Employee',
                employeeAmount: '',
                companyAmount: '',
                payableDuration: '1',
                monthStart: toFineMonthInputValue(),
                awardedDate: toFineDateInputValue(),
                description: '',
                attachment: null,
                attachmentBase64: '',
                attachmentName: '',
                attachmentMime: '',
                companyDescription: '',
                serviceCharge: '',
                discount: '',
                fineSource: '',
                zohoVendorId: '',
                zohoVendorName: '',
            });
            setExistingImages([]);
            setImageAttachments([]);

        }
    }, [isOpen, initialData, employees]);

    useEffect(() => {
        if (!isOpen || !allowMultipleImages) return undefined;
        const pending = existingImages.filter((item) => item.publicId && !item.url);
        if (!pending.length) return undefined;

        let cancelled = false;
        Promise.all(
            pending.map(async (item) => {
                try {
                    const signed = await fetchSignedAssessmentMediaUrl(item.publicId);
                    return { id: item.id, url: typeof signed === 'string' ? signed : '' };
                } catch {
                    return { id: item.id, url: '' };
                }
            }),
        ).then((results) => {
            if (cancelled) return;
            const signedById = new Map(
                results.filter((row) => row.url).map((row) => [row.id, row.url]),
            );
            if (!signedById.size) return;
            setExistingImages((prev) => prev.map((item) => (
                signedById.has(item.id) ? { ...item, url: signedById.get(item.id) } : item
            )));
        });

        return () => {
            cancelled = true;
        };
    }, [allowMultipleImages, existingImages, isOpen]);

    useEffect(() => {
        const fetchFleetVehicles = async () => {
            try {
                const response = await axiosInstance.get('/AssetItem/vehicle-fleet-dashboard', {
                    skipToast: true,
                });
                const list = response?.data?.vehicles || response?.data?.data?.vehicles || [];
                setFleetVehicles(Array.isArray(list) ? list : []);
            } catch (error) {
                console.error('Error fetching fleet vehicles:', error);
                setFleetVehicles([]);
            }
        };
        if (isOpen && vehicles.length === 0) {
            void fetchFleetVehicles();
        }
    }, [isOpen, vehicles.length]);

    // Fetch companies
    useEffect(() => {
        const fetchCompanies = async () => {
            try {
                const response = await axiosInstance.get('/Company');
                const data = response.data.companies || (Array.isArray(response.data) ? response.data : []);
                setCompanies(data);
                if (initialData?.company) {
                    setSelectedCompanyId(initialData.company._id || initialData.company);
                }
            } catch (error) {
                console.error("Error fetching companies:", error);
            }
        };
        if (isOpen) fetchCompanies();
    }, [isOpen, initialData]);

    const updateFineAmountAndPortions = (newFineAmount, nextState = {}) => {
        setFormData(prev => {
            const currentResponsible = nextState.responsibleFor || prev.responsibleFor;
            const fineAmount = newFineAmount !== undefined ? newFineAmount : prev.fineAmount;
            const serviceCharge =
                nextState.serviceCharge !== undefined ? nextState.serviceCharge : prev.serviceCharge;
            const discount = nextState.discount !== undefined ? nextState.discount : prev.discount;
            const grand = getVehicleFinePayableTotal(fineAmount, serviceCharge, discount);

            if (currentResponsible === 'Employee & Company') {
                const half = Number((grand / 2).toFixed(2));
                return {
                    ...prev,
                    ...nextState,
                    fineAmount,
                    serviceCharge,
                    discount,
                    employeeAmount: String(half),
                    companyAmount: String(Number((grand - half).toFixed(2))),
                };
            }
            return {
                ...prev,
                ...nextState,
                fineAmount,
                serviceCharge,
                discount,
            };
        });
    };

    const handleEmployeeAmountChange = (val) => {
        const grand = getVehicleFinePayableTotal(
            formData.fineAmount,
            formData.serviceCharge,
            formData.discount,
        );

        const numVal = parseFloat(val) || 0;
        let finalEmp = numVal;
        if (finalEmp > grand) finalEmp = grand;
        if (finalEmp < 0) finalEmp = 0;

        const finalComp = Math.max(0, grand - finalEmp);

        setFormData(prev => ({
            ...prev,
            employeeAmount: val === '' ? '' : String(finalEmp),
            companyAmount: String(Number(finalComp.toFixed(2)))
        }));
    };

    const handleCompanyAmountChange = (val) => {
        const grand = getVehicleFinePayableTotal(
            formData.fineAmount,
            formData.serviceCharge,
            formData.discount,
        );

        const numVal = parseFloat(val) || 0;
        let finalComp = numVal;
        if (finalComp > grand) finalComp = grand;
        if (finalComp < 0) finalComp = 0;

        const finalEmp = Math.max(0, grand - finalComp);

        setFormData(prev => ({
            ...prev,
            companyAmount: val === '' ? '' : String(finalComp),
            employeeAmount: String(Number(finalEmp.toFixed(2)))
        }));
    };

    // Show all employees
    const filteredEmployees = useMemo(() => {
        if (!searchQuery) return employees;
        return employees.filter(e => 
            (e.firstName || '').toLowerCase().includes(searchQuery.toLowerCase()) || 
            (e.lastName || '').toLowerCase().includes(searchQuery.toLowerCase()) || 
            (e.employeeId || '').toLowerCase().includes(searchQuery.toLowerCase())
        );
    }, [employees, searchQuery]);

    const chargedEmployee = employees.find(
        (emp) => String(emp.employeeId || '') === String(selectedEmployeeId || ''),
    );
    const chargedEmployeeName = chargedEmployee
        ? `${chargedEmployee.firstName || ''} ${chargedEmployee.lastName || ''}`.trim()
        : '';
    const selectedVehicle = vehicleOptions.find(
        (vehicle) => String(vehicle?._id || vehicle?.id || '') === String(selectedVehicleId || ''),
    );
    const assignedEmployeeLabel = selectedVehicle
        ? resolveVehicleAssigneeLabel(selectedVehicle, employees)
        : '';

    if (!isOpen) return null;

    const hasExistingAttachment = Boolean(
        formData.attachmentBase64 ||
        initialData?.attachment?.url ||
        (initialData?.attachment?.name && initialData?._id) ||
        existingImages.length > 0
    );

    const modalTitle = isResubmitting
        ? `Resubmit ${fineTypeName}`
        : initialData?._id
          ? scheduleOnlyEdit
            ? 'Edit Deduction Schedule'
            : `Edit ${fineTypeName}`
          : `Add ${fineTypeName}`;

    const validationMode =
        isResubmitting || (initialData?.fineStatus && initialData.fineStatus !== 'Draft')
            ? 'strict'
            : 'draft';

    const handleFileChange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const check = validateErpUploadFile(file);
        if (!check.ok) {
            toast({
                variant: 'destructive',
                title: 'Invalid attachment',
                description: check.message,
            });
            if (e.target) e.target.value = '';
            return;
        }

        const reader = new FileReader();
        reader.onloadend = () => {
            const base64 = reader.result.split(',')[1];
            setFormData(prev => ({
                ...prev,
                attachment: file,
                attachmentBase64: base64,
                attachmentName: file.name,
                attachmentMime: file.type || 'application/pdf',
            }));
            setErrors((prev) => ({ ...prev, attachment: '' }));
        };
        reader.readAsDataURL(file);
    };

    const handleMultipleImageChange = (e) => {
        const files = Array.from(e.target.files || []);
        if (!files.length) return;

        const maxCount = VEHICLE_FINE_LIMITS.maxImageAttachments;
        const currentCount = imageAttachments.length + existingImages.length;

        if (currentCount >= maxCount) {
            toast({
                variant: 'destructive',
                title: 'Image limit reached',
                description: `You can upload up to ${maxCount} images.`,
            });
            if (e.target) e.target.value = '';
            return;
        }

        const remainingSlots = maxCount - currentCount;
        const selectedFiles = files.slice(0, remainingSlots);
        const { accepted, firstError } = filterErpUploadFiles(selectedFiles, {
            allowPdf: false,
            allowJpeg: true,
        });

        accepted.forEach((file) => {
            const reader = new FileReader();
            reader.onloadend = () => {
                const base64 = reader.result.split(',')[1];
                const previewUrl = reader.result;
                setImageAttachments((prev) => [
                    ...prev,
                    {
                        id: `${Date.now()}-${file.name}`,
                        file,
                        name: file.name,
                        mime: file.type || 'image/jpeg',
                        base64,
                        previewUrl,
                    },
                ]);
            };
            reader.readAsDataURL(file);
        });

        if (firstError) {
            toast({
                variant: 'destructive',
                title: 'Invalid image',
                description: firstError,
            });
        }

        setErrors((prev) => ({ ...prev, attachment: '' }));
        if (e.target) e.target.value = '';
    };

    const removeImageAttachment = (id) => {
        setImageAttachments((prev) => prev.filter((item) => item.id !== id));
    };

    const removeExistingImage = (id) => {
        setExistingImages((prev) => prev.filter((item) => item.id !== id));
    };

    const scrollToFieldError = (errs) => {
        const firstKey = Object.keys(errs || {})[0];
        if (!firstKey) return;
        requestAnimationFrame(() => {
            document
                .querySelector(`[data-field-error="${firstKey}"]`)
                ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
    };

    const applyFieldErrorsFromApi = (apiErrors) => {
        if (!apiErrors || typeof apiErrors !== 'object') return false;
        const next = Object.fromEntries(
            Object.entries(apiErrors).filter(([, msg]) => typeof msg === 'string' && msg.trim()),
        );
        if (Object.keys(next).length === 0) return false;
        setErrors((prev) => ({ ...prev, ...next }));
        scrollToFieldError(next);
        return true;
    };

    const validateForm = () => {
        const selectedEmp = employees.find((e) => e.employeeId === selectedEmployeeId);
        const { valid, errors: nextErrors } = validateVehicleFine(
            {
                vehicleId: selectedVehicleId,
                employeeId: selectedEmployeeId,
                fineAmount: formData.fineAmount,
                serviceCharge: formData.serviceCharge,
                discount: formData.discount,
                responsibleFor: formData.responsibleFor,
                employeeAmount: formData.employeeAmount,
                companyAmount: formData.companyAmount,
                description: formData.description,
                companyDescription: formData.companyDescription,
                companyId: selectedCompanyId,
                payableDuration: formData.payableDuration,
                monthStart: formData.monthStart,
                attachmentBase64: formData.attachmentBase64,
                attachmentImages: imageAttachments,
            },
            {
                mode: validationMode,
                employeeIds: employees.map((e) => String(e.employeeId || '')).filter(Boolean),
                hasExistingAttachment,
                allowMultipleImages,
                existingImageCount: existingImages.length,
                employee: selectedEmp,
                employeeLabel: chargedEmployeeName || selectedEmployeeId,
            }
        );
        setErrors(nextErrors);
        if (!valid) scrollToFieldError(nextErrors);
        return valid;
    };

    const handleSubmit = async (e) => {
        e.preventDefault();

        if (scheduleOnlyEdit && initialData?._id) {
            const visaErrors = validateApprovedFineScheduleEdit({
                monthStart: formData.monthStart,
                payableDuration: formData.payableDuration,
                initialData,
                employees,
            });
            if (visaErrors) {
                setErrors(visaErrors);
                toast({
                    variant: 'destructive',
                    title: 'Invalid deduction schedule',
                    description: visaErrors.deductionSchedule || visaErrors.monthStart,
                });
                return;
            }
            await submitApprovedFineScheduleEdit({
                axiosInstance,
                fineId: initialData._id,
                monthStart: formData.monthStart,
                payableDuration: formData.payableDuration,
                toast,
                onSuccess,
                onClose,
                setSubmitting,
            });
            return;
        }

        if (!validateForm()) return;

        try {
            setSubmitting(true);
            let commonCompanyId = selectedCompanyId;
            if (!commonCompanyId) {
                const selectedEmp = employees.find(e => e.employeeId === selectedEmployeeId);
                commonCompanyId = selectedEmp?.company?._id || selectedEmp?.company;
            }

            const serviceChargeAmount = parseFloat(formData.serviceCharge || 0) || 0;
            const discountAmount = parseFloat(formData.discount || 0) || 0;
            const baseFineAmount = parseFloat(formData.fineAmount || 0) || 0;
            const grandTotalFine = getVehicleFinePayableTotal(
                baseFineAmount,
                serviceChargeAmount,
                discountAmount,
            );
            const netGrand = grandTotalFine;

            const originalBaseFromNetPayable = (payable) =>
                netGrand > 0 ? (payable / netGrand) * baseFineAmount : 0;

            const employeesList = [];
            if (formData.responsibleFor !== 'Company') {
                const empPayable =
                    formData.responsibleFor === 'Employee'
                        ? grandTotalFine
                        : parseFloat(formData.employeeAmount || 0) || 0;
                const empBase =
                    formData.responsibleFor === 'Employee'
                        ? baseFineAmount
                        : originalBaseFromNetPayable(empPayable);
                employeesList.push({
                    employeeId: selectedEmployeeId,
                    employeeName: chargedEmployeeName || selectedEmployeeId,
                    employeeAmount: empBase.toFixed(2),
                    individualAmount: empPayable.toFixed(2),
                    fineAmount: empPayable.toFixed(2),
                    daysWorked: 0
                });
            }
            if (formData.responsibleFor === 'Employee & Company' || formData.responsibleFor === 'Company') {
                const compPayable =
                    formData.responsibleFor === 'Company'
                        ? grandTotalFine
                        : parseFloat(formData.companyAmount || 0) || 0;
                const compBase =
                    formData.responsibleFor === 'Company'
                        ? baseFineAmount
                        : originalBaseFromNetPayable(compPayable);
                employeesList.push({
                    employeeId: 'VEGA-HR-0000',
                    employeeName: 'Vega Digital IT Solutions',
                    employeeAmount: compBase.toFixed(2),
                    individualAmount: compPayable.toFixed(2),
                    fineAmount: compPayable.toFixed(2),
                    daysWorked: 0
                });
            }

            const selectedVehicle = (vehicleOptions || []).find(
                (v) => String(v?._id || v?.id || '') === String(selectedVehicleId || '')
            );
            const empStoredBase =
                formData.responsibleFor === 'Company'
                    ? 0
                    : formData.responsibleFor === 'Employee'
                      ? baseFineAmount
                      : originalBaseFromNetPayable(parseFloat(formData.employeeAmount || 0) || 0);
            const compStoredBase =
                formData.responsibleFor === 'Employee'
                    ? 0
                    : formData.responsibleFor === 'Company'
                      ? baseFineAmount
                      : originalBaseFromNetPayable(parseFloat(formData.companyAmount || 0) || 0);
            const payload = {
                isBulk: true,
                company: commonCompanyId,
                employees: employeesList,
                category: fineCategory,
                subCategory: fineTypeName,
                fineType: fineTypeName,
                // Payload fineAmount should be the TOTAL (Fine Amount + Service Charge − Discount)
                fineAmount: grandTotalFine,
                totalFineAmount: grandTotalFine,
                responsibleFor: formData.responsibleFor,
                employeeAmount: empStoredBase,
                companyAmount: compStoredBase,
                payableDuration: parseInt(formData.payableDuration),
                monthStart: formData.monthStart,
                awardedDate: formData.awardedDate || toFineDateInputValue(),
                serviceCharge: serviceChargeAmount,
                discount: discountAmount,
                vehicleId: selectedVehicleId,
                assetId:
                    selectedVehicle?.assetId ||
                    initialData?.assetId ||
                    '',
                description: formData.description,
                companyDescription: formData.companyDescription,
                fineSource: formData.fineSource || '',
                zohoVendorId: formData.zohoVendorId || '',
                zohoVendorName: formData.zohoVendorName || formData.fineSource || '',
                handoverHrApproval: initialData?.handoverApprovalFine === true,
                handoverApprovalContext: initialData?.handoverApprovalContext || null,
                fineStatus: isResubmitting
                    ? 'Pending'
                    : initialData?.handoverApprovalFine
                      ? 'Approved'
                      : initialData?._id
                        ? initialData.fineStatus
                        : 'Draft'
            };

            // Ensure top-level companyAmount is never zero when company party row has a base
            if (formData.responsibleFor === 'Employee & Company') {
                const companyRow = employeesList.find((e) => e.employeeId === 'VEGA-HR-0000');
                const rowBase = parseFloat(companyRow?.employeeAmount || 0) || 0;
                if ((parseFloat(payload.companyAmount) || 0) < 0.01 && rowBase >= 0.01) {
                    payload.companyAmount = rowBase;
                }
                const empSum = employeesList
                    .filter((e) => e.employeeId !== 'VEGA-HR-0000')
                    .reduce((s, e) => s + (parseFloat(e.employeeAmount) || 0), 0);
                if ((parseFloat(payload.employeeAmount) || 0) < 0.01 && empSum >= 0.01) {
                    payload.employeeAmount = empSum;
                }
            }

            if (allowMultipleImages) {
                const newUploads = imageAttachments.map((item) => ({
                    data: item.base64,
                    name: item.name,
                    mimeType: item.mime,
                }));
                const keptExisting = existingImages
                    .map((item) => durableFineImagePayload(item))
                    .filter(Boolean);
                if (newUploads.length || keptExisting.length) {
                    payload.attachments = [...keptExisting, ...newUploads];
                    payload.attachment = payload.attachments[0];
                }
            } else if (formData.attachmentBase64) {
                payload.attachment = {
                    data: formData.attachmentBase64,
                    name: formData.attachmentName,
                    mimeType: formData.attachmentMime
                };
            }

            const isAlreadyBilled = Boolean(
                initialData?._id &&
                (initialData?.zohoBillId || initialData?.zohoBillNumber || initialData?.zohoSyncStatus === 'synced' || initialData?.vendorBillStatus === 'Paid')
            );

            if (initialData?._id) {
                if (isAlreadyBilled) {
                    setPendingPayload(payload);
                    setShowZohoConfirm(true);
                    setSubmitting(false);
                    return;
                }
                await executeSaveFine(payload, false);
                return;
            } else {
                const response = await axiosInstance.post('/Fine', payload);
                toast({
                    title: 'Success',
                    description: initialData?.handoverApprovalFine
                        ? `${fineTypeName} recorded for handover approval.`
                        : `${fineTypeName} submitted for approval`,
                });
                if (onSuccess) onSuccess(response.data);
                onClose();
                return;
            }
        } catch (error) {
            const apiErrors = error.response?.data?.errors;
            if (applyFieldErrorsFromApi(apiErrors)) {
                // Keep error on the modal fields — do not toast on the page behind
                return;
            }
            toast({
                variant: 'destructive',
                title: 'Error',
                description: error.response?.data?.message || 'Submission failed',
            });
        } finally {
            setSubmitting(false);
        }
    };

    const executeSaveFine = async (payloadToSubmit, updateZohoBool) => {
        try {
            setSubmitting(true);
            payloadToSubmit.updateZoho = updateZohoBool;

            if (isResubmitting) {
                payloadToSubmit.fineStatus = 'Pending';
                payloadToSubmit.resubmit = true;
            }

            const response = await axiosInstance.put(`/Fine/${initialData._id}`, payloadToSubmit);
            toast({
                title: "Success",
                description: response.data?.message || (isResubmitting ? "Fine resubmitted successfully" : "Fine updated successfully")
            });
            setShowZohoConfirm(false);
            setPendingPayload(null);
            if (onSuccess) onSuccess(response.data);
            onClose();
        } catch (error) {
            const apiErrors = error.response?.data?.errors;
            if (applyFieldErrorsFromApi(apiErrors)) {
                return;
            }
            toast({
                variant: 'destructive',
                title: 'Error',
                description: error.response?.data?.message || 'Submission failed',
            });
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40"></div>
            <div className="relative bg-white rounded-[22px] shadow-[0_5px_20px_rgba(0,0,0,0.1)] w-full max-w-[700px] max-h-[90dvh] p-6 md:p-8 flex flex-col">
                <div className="flex items-center justify-between relative pb-4 border-b border-gray-100 mb-6">
                    <div className="flex items-center gap-2">
                        <button onClick={onBack} className="text-gray-400 hover:text-gray-600 transition-colors mr-2">
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg>
                        </button>
                        <h3 className="text-[calc(20px*var(--erp-ui))] font-semibold text-gray-800">
                            {modalTitle}
                        </h3>
                    </div>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={20} /></button>
                </div>

                <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto pr-2 space-y-5">
                    <ApprovedFineScheduleEditShell scheduleOnlyEdit={scheduleOnlyEdit}>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                        {/* Vehicle Selection */}
                        <div className="space-y-1.5">
                            <label className="text-sm font-medium text-gray-700">Vehicle <span className="text-red-500">*</span></label>
                            <select
                                value={selectedVehicleId}
                                onChange={(e) => {
                                    setSelectedVehicleId(e.target.value);
                                    if (errors.vehicleId) setErrors(prev => ({ ...prev, vehicleId: '' }));
                                }}
                                className={`w-full h-11 px-4 rounded-xl border ${errors.vehicleId ? 'border-red-400' : 'border-gray-200'} bg-gray-50 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all outline-none`}
                            >
                                <option value="">Select Vehicle</option>
                                {vehicleOptions.map(v => <option key={v._id || v.id} value={v._id || v.id}>{v.name} {v.plateNumber ? `(${v.plateNumber})` : ''}</option>)}
                            </select>
                            {errors.vehicleId && <p className="text-xs text-red-500 ml-1">{errors.vehicleId}</p>}
                        </div>

                        {/* Employee Selection */}
                        <div className="space-y-1.5 flex flex-col justify-end">
                            <label className="text-sm font-medium text-gray-700">Employee <span className="text-red-500">*</span></label>
                            <Select
                                options={employees.map(emp => ({
                                    value: emp.employeeId,
                                    label: `${emp.employeeId} - ${emp.firstName} ${emp.lastName}`
                                }))}
                                value={
                                    selectedEmployeeId
                                        ? { 
                                            value: selectedEmployeeId, 
                                            label: employees.find(e => e.employeeId === selectedEmployeeId) 
                                                ? `${selectedEmployeeId} - ${employees.find(e => e.employeeId === selectedEmployeeId).firstName} ${employees.find(e => e.employeeId === selectedEmployeeId).lastName}` 
                                                : selectedEmployeeId 
                                        }
                                        : null
                                }
                                onChange={(selectedOption) => {
                                    setSelectedEmployeeId(selectedOption ? selectedOption.value : '');
                                    if (errors.employeeId) setErrors(prev => ({ ...prev, employeeId: '' }));
                                }}
                                placeholder="🔍 Select Employee..."
                                isClearable
                                isSearchable
                                styles={{
                                    control: (base) => ({
                                        ...base,
                                        minHeight: '44px',
                                        borderRadius: '0.75rem',
                                        borderColor: errors.employeeId ? '#f87171' : '#e5e7eb',
                                        backgroundColor: '#f9fafb',
                                        boxShadow: 'none',
                                        '&:hover': { borderColor: '#cbd5e1' }
                                    }),
                                    menu: (base) => ({ ...base, zIndex: 50 })
                                }}
                            />
                            {errors.employeeId && <p className="text-xs text-red-500 ml-1">{errors.employeeId}</p>}
                        </div>

                        {/* Vehicle assignee — not the employee the fine is charged to */}
                        <div className="space-y-1.5">
                            <label className="text-sm font-medium text-gray-700">Assigned Employee</label>
                            <input
                                type="text"
                                value={assignedEmployeeLabel}
                                readOnly
                                placeholder="Select a vehicle"
                                className="w-full h-11 px-4 rounded-xl border border-gray-200 bg-gray-100 text-gray-600 outline-none cursor-not-allowed"
                            />
                        </div>

                        {/* Deduction Amount */}
                        <div className="space-y-1.5">
                            <label className="text-sm font-medium text-gray-700">Fine Amount <span className="text-red-500">*</span></label>
                            <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={formData.fineAmount}
                                onChange={(e) => {
                                    const val = e.target.value;
                                    updateFineAmountAndPortions(val);
                                    if (errors.fineAmount) setErrors(prev => ({ ...prev, fineAmount: '' }));
                                }}
                                placeholder="0.00"
                                className={`w-full h-11 px-4 rounded-xl border ${errors.fineAmount ? 'border-red-400' : 'border-gray-200'} bg-gray-50 outline-none focus:ring-2 focus:ring-blue-500/20`}
                            />
                            {errors.fineAmount && <p className="text-xs text-red-500 ml-1">{errors.fineAmount}</p>}
                        </div>

                        {/* Service Charge */}
                        <div className="space-y-1.5">
                            <label className="text-sm font-medium text-gray-700">Service Charge</label>
                            <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={formData.serviceCharge}
                                onChange={(e) => {
                                    const val = e.target.value;
                                    updateFineAmountAndPortions(formData.fineAmount, { serviceCharge: val });
                                    if (errors.serviceCharge) setErrors(prev => ({ ...prev, serviceCharge: '' }));
                                }}
                                placeholder="0.00"
                                className={`w-full h-11 px-4 rounded-xl border ${errors.serviceCharge ? 'border-red-400' : 'border-gray-200'} bg-gray-50 outline-none focus:ring-2 focus:ring-blue-500/20`}
                            />
                            {errors.serviceCharge ? <p className="text-xs text-red-500 ml-1">{errors.serviceCharge}</p> : null}
                        </div>

                        {/* Discount */}
                        <div className="space-y-1.5">
                            <label className="text-sm font-medium text-gray-700">Discount</label>
                            <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={formData.discount}
                                onChange={(e) => {
                                    const val = e.target.value;
                                    updateFineAmountAndPortions(formData.fineAmount, { discount: val });
                                    if (errors.discount) setErrors(prev => ({ ...prev, discount: '' }));
                                }}
                                placeholder="0.00"
                                className={`w-full h-11 px-4 rounded-xl border ${errors.discount ? 'border-red-400' : 'border-gray-200'} bg-gray-50 outline-none focus:ring-2 focus:ring-blue-500/20`}
                            />
                            {errors.discount ? <p className="text-xs text-red-500 ml-1">{errors.discount}</p> : null}
                        </div>

                        {/* Responsible For */}
                        <div className="space-y-1.5">
                            <label className="text-sm font-medium text-gray-700">Responsible For</label>
                            <select
                                value={formData.responsibleFor}
                                onChange={(e) => {
                                    const val = e.target.value;
                                    setFormData(prev => {
                                        const grand = getVehicleFinePayableTotal(
                                            prev.fineAmount,
                                            prev.serviceCharge,
                                            prev.discount,
                                        );

                                        let empAmt = prev.employeeAmount;
                                        let compAmt = prev.companyAmount;

                                        if (val === 'Employee & Company') {
                                            const half = Number((grand / 2).toFixed(2));
                                            empAmt = String(half);
                                            compAmt = String(Number((grand - half).toFixed(2)));
                                        }

                                        return {
                                            ...prev,
                                            responsibleFor: val,
                                            employeeAmount: val === 'Employee' ? '' : empAmt,
                                            companyAmount: val === 'Employee' ? '' : compAmt,
                                        };
                                    });
                                    setErrors((prev) => ({
                                        ...prev,
                                        employeeAmount: '',
                                        companyAmount: '',
                                        amountMismatch: '',
                                        company: '',
                                        companyDescription: '',
                                    }));
                                }}
                                className="w-full h-11 px-4 rounded-xl border border-gray-200 bg-gray-50 outline-none focus:ring-2 focus:ring-blue-500/20"
                            >
                                <option value="Employee">Employee</option>
                                <option value="Company">Company</option>
                                <option value="Employee & Company">Employee & Company</option>
                            </select>
                        </div>

                        {/* Responsible For - Extra Fields */}
                        {formData.responsibleFor === 'Employee & Company' && (
                            <>
                                <div className="space-y-1.5">
                                    <label className="text-sm font-medium text-gray-700">Employee Amount (incl. service charge) <span className="text-red-500">*</span></label>
                                    <input
                                        type="number"
                                        min={0}
                                        step="0.01"
                                        value={formData.employeeAmount}
                                        onChange={(e) => {
                                            handleEmployeeAmountChange(e.target.value);
                                            if (errors.employeeAmount) setErrors(prev => ({ ...prev, employeeAmount: '' }));
                                            if (errors.amountMismatch) setErrors(prev => ({ ...prev, amountMismatch: '' }));
                                        }}
                                        className={`w-full h-11 px-4 rounded-xl border ${errors.employeeAmount || errors.amountMismatch ? 'border-red-400' : 'border-gray-200'} bg-gray-50 outline-none`}
                                    />
                                    {errors.employeeAmount && <p className="text-xs text-red-500 ml-1">{errors.employeeAmount}</p>}
                                </div>
                                <div className="space-y-1.5">
                                    <label className="text-sm font-medium text-gray-700">Company Amount (incl. service charge) <span className="text-red-500">*</span></label>
                                    <input
                                        type="number"
                                        min={0}
                                        step="0.01"
                                        value={formData.companyAmount}
                                        onChange={(e) => {
                                            handleCompanyAmountChange(e.target.value);
                                            if (errors.companyAmount) setErrors(prev => ({ ...prev, companyAmount: '' }));
                                            if (errors.amountMismatch) setErrors(prev => ({ ...prev, amountMismatch: '' }));
                                        }}
                                        className={`w-full h-11 px-4 rounded-xl border ${errors.companyAmount || errors.amountMismatch ? 'border-red-400' : 'border-gray-200'} bg-gray-50 outline-none`}
                                    />
                                    {errors.companyAmount && <p className="text-xs text-red-500 ml-1">{errors.companyAmount}</p>}
                                </div>
                                {errors.amountMismatch ? (
                                    <p className="text-xs text-red-500 col-span-full ml-1 font-medium bg-red-50 p-2 rounded-lg border border-red-100">{errors.amountMismatch}</p>
                                ) : parseFloat(formData.serviceCharge || 0) > 0 ? (
                                    <p className="text-[calc(11px*var(--erp-ui))] text-gray-400 col-span-full">
                                        Employee + Company amounts already include service charge and must equal Fine Amount + Service Charge.
                                    </p>
                                ) : null}
                            </>
                        )}

                        {/* Fine Source */}
                        <div className="space-y-1.5">
                            <label className="text-sm font-medium text-gray-700">Fine Source</label>
                            <ZohoVendorSelect
                                value={formData.fineSource}
                                onChange={(nextValue, vendor) =>
                                    setFormData((prev) => ({
                                        ...prev,
                                        fineSource: nextValue,
                                        zohoVendorId: vendor?.id || '',
                                        zohoVendorName: nextValue || '',
                                    }))
                                }
                                placeholder="Select vendor..."
                            />
                        </div>

                        {/* Description */}
                        <div className="space-y-1.5 col-span-1 md:col-span-2">
                            <label className="text-sm font-medium text-gray-700">Description <span className="text-red-500">*</span></label>
                            <textarea
                                value={formData.description}
                                onChange={(e) => {
                                    setFormData(prev => ({ ...prev, description: e.target.value }));
                                    if (errors.description) setErrors(prev => ({ ...prev, description: '' }));
                                }}
                                placeholder="Provide more details about the fine..."
                                rows={3}
                                maxLength={VEHICLE_FINE_LIMITS.maxDescriptionLength}
                                className={`w-full px-4 py-3 rounded-xl border ${errors.description ? 'border-red-400' : 'border-gray-200'} bg-gray-50 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all resize-none`}
                            />
                            {errors.description && <p className="text-xs text-red-500 ml-1">{errors.description}</p>}
                        </div>

                        {/* Company Description - Conditional */}
                        {(formData.responsibleFor === 'Company' || formData.responsibleFor === 'Employee & Company') && (
                            <div
                                className="space-y-1.5 col-span-1 md:col-span-2"
                                data-field-error="companyDescription"
                            >
                                <label className="text-sm font-medium text-gray-700">
                                    Company Description <span className="text-red-500"> *</span>
                                </label>
                                <textarea
                                    value={formData.companyDescription}
                                    onChange={(e) => {
                                        setFormData(prev => ({ ...prev, companyDescription: e.target.value }));
                                        if (errors.companyDescription) setErrors(prev => ({ ...prev, companyDescription: '' }));
                                    }}
                                    placeholder="Explain why the company is bearing this cost..."
                                    rows={2}
                                    maxLength={VEHICLE_FINE_LIMITS.maxCompanyDescriptionLength}
                                    className={`w-full px-4 py-3 rounded-xl border ${errors.companyDescription ? 'border-red-400' : 'border-gray-200'} bg-gray-50 outline-none focus:ring-2 focus:ring-blue-500/20 resize-none`}
                                />
                                {errors.companyDescription ? (
                                    <p className="text-xs text-red-500 ml-1">{errors.companyDescription}</p>
                                ) : (
                                    <p className="text-[calc(11px*var(--erp-ui))] text-gray-400 ml-1">
                                        Required when company pays — at least {VEHICLE_FINE_LIMITS.minCompanyDescriptionLength} characters
                                        (separate from Description above).
                                    </p>
                                )}
                            </div>
                        )}

                        {/* Company Selection */}
                        {(formData.responsibleFor === 'Company' || formData.responsibleFor === 'Employee & Company') && (
                            <div className="space-y-1.5 col-span-1 md:col-span-2">
                                <label className="text-sm font-medium text-gray-700">Select Company <span className="text-red-500">*</span></label>
                                <select
                                    value={selectedCompanyId}
                                    onChange={(e) => {
                                        setSelectedCompanyId(e.target.value);
                                        if (errors.company) setErrors(prev => ({ ...prev, company: '' }));
                                    }}
                                    className={`w-full h-11 px-4 rounded-xl border ${errors.company ? 'border-red-400' : 'border-gray-200'} bg-gray-50 outline-none focus:ring-2 focus:ring-blue-500/20 transition-all`}
                                >
                                    <option value="">Select Company</option>
                                    {companies.map(comp => (
                                        <option key={comp._id} value={comp._id}>{comp.name}</option>
                                    ))}
                                </select>
                                {errors.company && <p className="text-xs text-red-500 ml-1">{errors.company}</p>}
                            </div>
                        )}

                        {/* Payable Duration */}
                        {errors.deductionSchedule ? (
                            <p className="text-xs text-red-500 md:col-span-2">{errors.deductionSchedule}</p>
                        ) : null}
                        {formData.responsibleFor !== 'Company' && (
                            <div className="space-y-1.5" data-schedule-field>
                                <label className="text-sm font-medium text-gray-700">Fine Payable Duration</label>
                                <select
                                    value={formData.payableDuration}
                                    onChange={(e) => {
                                        setFormData(prev => ({ ...prev, payableDuration: e.target.value }));
                                        if (errors.payableDuration) setErrors(prev => ({ ...prev, payableDuration: '' }));
                                    }}
                                    className={`w-full h-11 px-4 rounded-xl border ${errors.payableDuration ? 'border-red-400' : 'border-gray-200'} bg-gray-50 outline-none focus:ring-2 focus:ring-blue-500/20`}
                                >
                                    {[1, 2, 3, 4, 5, 6].map(m => <option key={m} value={m}>{m} {m === 1 ? 'month' : 'months'}</option>)}
                                </select>
                                {errors.payableDuration ? (
                                    <p className="text-xs text-red-500 ml-1">{errors.payableDuration}</p>
                                ) : null}
                            </div>
                        )}

                        {/* Fine Issued Date */}
                        <div className="space-y-1.5">
                            <label className="text-sm font-medium text-gray-700">Fine Issued Date</label>
                            <DatePicker
                                value={formData.awardedDate}
                                onChange={(date) => setFormData((prev) => ({ ...prev, awardedDate: date }))}
                                className="w-full bg-gray-50 border-gray-200"
                                disabled={submitting}
                            />
                        </div>

                        {/* Month Start */}
                        <div className="space-y-1.5" data-schedule-field>
                            <label className="text-sm font-medium text-gray-700">Payable From</label>
                            <MonthYearPicker
                                value={formData.monthStart ? `${formData.monthStart}-01` : undefined}
                                onChange={(dateStr) => {
                                    if (dateStr) {
                                        const yyyyMM = dateStr.slice(0, 7);
                                        setFormData(prev => ({ ...prev, monthStart: yyyyMM }));
                                        if (errors.monthStart) setErrors(prev => ({ ...prev, monthStart: '' }));
                                    }
                                }}
                                className={`w-full bg-gray-50 ${errors.monthStart ? 'border-red-400' : 'border-gray-200'}`}
                            />
                            {errors.monthStart ? <p className="text-xs text-red-500 ml-1">{errors.monthStart}</p> : null}
                        </div>
                    </div>

                    {/* Attachment */}
                    <div className="space-y-1.5">
                        <label className="text-sm font-medium text-gray-700">
                            {allowMultipleImages ? 'Damage Images' : 'Attachment'}
                            <span className="text-red-500"> *</span>
                        </label>

                        {allowMultipleImages ? (
                            <>
                                <div
                                    className={`rounded-xl border bg-gray-50 p-3 ${errors.attachment ? 'border-red-400' : 'border-gray-200'}`}
                                >
                                    <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin scrollbar-thumb-gray-300 scrollbar-track-transparent">
                                        {existingImages.map((item) => (
                                            <div
                                                key={item.id}
                                                className="relative h-24 w-16 shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-white"
                                            >
                                                {item.url ? (
                                                    <img
                                                        src={item.url}
                                                        alt={item.name}
                                                        className="h-full w-full object-cover"
                                                        onError={(event) => {
                                                            event.currentTarget.style.display = 'none';
                                                            const fallback = event.currentTarget.nextElementSibling;
                                                            if (fallback) fallback.style.display = 'flex';
                                                        }}
                                                    />
                                                ) : null}
                                                <div
                                                    className={`h-full w-full items-center justify-center px-1 text-[calc(9px*var(--erp-ui))] text-gray-500 text-center leading-tight ${item.url ? 'hidden' : 'flex'}`}
                                                >
                                                    {item.name}
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => removeExistingImage(item.id)}
                                                    className="absolute right-0.5 top-0.5 rounded-full bg-white/95 p-0.5 text-red-600 shadow"
                                                >
                                                    <Trash2 size={11} />
                                                </button>
                                            </div>
                                        ))}
                                        {imageAttachments.map((item) => (
                                            <div
                                                key={item.id}
                                                className="relative h-24 w-16 shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-white"
                                            >
                                                <img
                                                    src={item.previewUrl}
                                                    alt={item.name}
                                                    className="h-full w-full object-cover"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => removeImageAttachment(item.id)}
                                                    className="absolute right-0.5 top-0.5 rounded-full bg-white/95 p-0.5 text-red-600 shadow"
                                                >
                                                    <Trash2 size={11} />
                                                </button>
                                            </div>
                                        ))}
                                        {existingImages.length + imageAttachments.length <
                                        VEHICLE_FINE_LIMITS.maxImageAttachments ? (
                                            <button
                                                type="button"
                                                onClick={() => imageInputRef.current?.click()}
                                                className="flex h-24 w-16 shrink-0 flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-300 bg-white text-gray-400 transition-colors hover:border-teal-400 hover:bg-teal-50/40 hover:text-teal-600"
                                            >
                                                <Plus size={20} strokeWidth={2.5} />
                                            </button>
                                        ) : null}
                                    </div>
                                    <input
                                        ref={imageInputRef}
                                        type="file"
                                        className="hidden"
                                        multiple
                                        onChange={handleMultipleImageChange}
                                        accept={ERP_JPEG_ACCEPT}
                                    />
                                </div>
                                <p className="text-[calc(11px*var(--erp-ui))] text-gray-500">
                                    JPEG max 2 MB each — up to {VEHICLE_FINE_LIMITS.maxImageAttachments} images. Scroll horizontally to see more.
                                </p>
                            </>
                        ) : (
                            <>
                                <div
                                    onClick={() => fileInputRef.current?.click()}
                                    className={`w-full p-4 rounded-xl border-2 border-dashed bg-gray-50 flex flex-col items-center justify-center cursor-pointer hover:bg-gray-100 transition-colors ${errors.attachment ? 'border-red-400' : 'border-gray-200'}`}
                                >
                                    <Upload className="text-gray-400 mb-2" size={24} />
                                    <span className="text-sm text-gray-500">
                                        {formData.attachment ? formData.attachmentName : 'Click to upload supporting document'}
                                    </span>
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        className="hidden"
                                        onChange={handleFileChange}
                                        accept={ERP_ATTACHMENT_ACCEPT}
                                    />
                                </div>
                                <p className="text-[calc(11px*var(--erp-ui))] text-gray-500">PDF max 5 MB or JPEG max 2 MB</p>
                            </>
                        )}
                        {errors.attachment ? <p className="text-xs text-red-500 ml-1">{errors.attachment}</p> : null}
                    </div>

                    {/* Total Summary */}
                    <div className="flex items-center justify-between p-4 bg-gray-50/80 rounded-2xl border border-gray-100 shadow-sm mt-2">
                        <div className="flex flex-col">
                            <span className="text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest text-gray-500 mb-0.5">Summary</span>
                            <span className="text-xs text-gray-600 font-medium italic">
                                Total payable = Fine Amount + Service Charge − Discount
                            </span>
                        </div>
                        <div className="flex items-baseline gap-1.5">
                            <span className="text-2xl font-black text-gray-900">
                                {getVehicleFinePayableTotal(
                                    formData.fineAmount,
                                    formData.serviceCharge,
                                    formData.discount,
                                ).toLocaleString(undefined, {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                })}
                            </span>
                            <span className="text-[calc(11px*var(--erp-ui))] font-bold text-gray-700 uppercase">AED</span>
                        </div>
                    </div>
                    </ApprovedFineScheduleEditShell>

                    {/* Submit Section */}
                    <div className="flex justify-end gap-3 pt-6 border-t border-gray-100">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-6 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-medium hover:bg-gray-50 transition-colors"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={submitting}
                            className="px-6 py-2.5 rounded-xl bg-gray-900 text-white font-medium hover:bg-gray-800 transition-colors shadow-sm disabled:opacity-50"
                        >
                            {submitting ? 'Saving...' : (initialData?._id ? (scheduleOnlyEdit ? 'Save Schedule' : 'Save Changes') : (isResubmitting ? 'Resubmit' : 'Save as Draft'))}
                        </button>
                    </div>
                </form>
            </div >

            <ZohoUpdateConfirmModal
                isOpen={showZohoConfirm}
                billNumber={initialData?.zohoBillNumber || initialData?.zohoBillId || ''}
                record={initialData}
                submitting={submitting}
                onConfirmUpdate={() => {
                    if (pendingPayload) executeSaveFine(pendingPayload, true);
                }}
                onConfirmNoUpdate={() => {
                    if (pendingPayload) executeSaveFine(pendingPayload, false);
                }}
                onCancel={() => {
                    setShowZohoConfirm(false);
                    setPendingPayload(null);
                }}
            />
        </div >
    );
}
