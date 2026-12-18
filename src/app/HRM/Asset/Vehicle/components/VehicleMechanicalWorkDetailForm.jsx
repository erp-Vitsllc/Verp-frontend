'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Building2, Camera, ClipboardList, Download, Eye, Loader2, Lock, Plus, Upload, UserRound, Users } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { serviceForwardLabel, serviceAwaitingResendStep } from '../utils/vehicleServiceResend';
import { VehicleServiceDeleteButton, VehicleServiceReturnNote } from './VehicleServiceRejectButton';
import { useToast } from '@/hooks/use-toast';
import {
    extractStorageReference,
    loadStorageFileBlob,
    openAttachmentInNewTab,
} from '@/utils/attachmentPreview';
import { buildVehicleDetailPath } from '@/utils/assetNotificationRouting';
import { FineFormCard } from '@/app/HRM/Fine/components/FineFormCardShared';
import { parseVehicleServiceRemark } from './vehicleServiceUtils';
import { formatVehicleServiceReqNo } from '../utils/vehicleServiceReqNo';
import VehicleCompanyPayPartySelect from './VehicleCompanyPayPartySelect';
import VehicleHandoverAssessmentPhotoViewer from './VehicleHandoverAssessmentPhotoViewer';
import { numberInputNoScrollProps } from '../utils/vehicleNumberInput';
import { getInitiatePayValidationMessage, companyPayPartyLabel } from '../utils/vehicleInitiatePayValidation';
import { useDrivingLicenseHolders } from '@/hooks/useDrivingLicenseHolders';
import {
    isOilServiceAssignmentPending,
} from '../utils/vehicleOilServiceAccess';
import { lockedServiceFieldAccess } from '../utils/vehicleServiceInitiateEditAccess';
import {
    resolveFlowchartAdminEmployeeRef,
    resolveVehicleServiceAssignedOwnerId,
} from '../utils/vehicleServiceAssignedOwner';
import {
    buildMechanicalWorkDetailFormState,
    buildMechanicalWorkDetailSubmitBody,
    getMechanicalWorkDetailFormMissingFields,
    isMechanicalWorkDetailFormComplete,
    sumEmployeeLiabilityRows,
} from '../utils/vehicleMechanicalWorkDetailForm';
import {
    resolveShopServicePayAmounts,
    syncInitiateServicePayAmounts,
    resolveInitiateAbsolutePayAmounts,
    roundMoney2,
} from '../utils/vehicleShopHrReviewPay';
import { tireBtnPrimary } from '../utils/vehicleMechanicalWorkDetailUi';
import {
    ERP_JPEG_ACCEPT,
    ERP_PDF_ACCEPT,
    filterErpUploadFiles,
    validateErpPdfFile,
} from '@/utils/uploadFileTypes';

function directBodyWorkImageSrc(img) {
    const url = String(img?.url || img?.data || '').trim();
    if (!url) return '';
    if (url.startsWith('data:') || url.startsWith('blob:')) return url;
    return '';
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
                        className={`flex h-16 items-center justify-center gap-2 rounded-xl border text-sm font-normal transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                            selected
                                ? 'border-blue-500 bg-blue-50 text-slate-800'
                                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                        }`}
                    >
                        <Icon size={16} className={selected ? 'text-blue-600' : 'text-slate-400'} />
                        {opt.label}
                    </button>
                );
            })}
        </div>
    );
}

export default function VehicleMechanicalWorkDetailForm({
    asset,
    service,
    vehicleId,
    serviceId,
    onSaved,
    draftSubmitRef,
    onDraftStateChange,
    canEditAssignment = true,
    isFlowchartHr = false,
    isFlowchartAccounts = false,
    workflowStage = '',
    flowchartRows = [],
    liveHrReview = null,
    className = '',
}) {
    const router = useRouter();
    const { toast } = useToast();
    const photoInputRef = useRef(null);
    const [employees, setEmployees] = useState([]);
    const [companies, setCompanies] = useState([]);
    const [saving, setSaving] = useState(false);
    const [viewerOpen, setViewerOpen] = useState(false);
    const [viewerStartIndex, setViewerStartIndex] = useState(0);
    const [resolvedExistingPhotoSrc, setResolvedExistingPhotoSrc] = useState({});
    const [formData, setFormData] = useState(() =>
        buildMechanicalWorkDetailFormState(service, asset, { flowchartRows }),
    );
    const remark = useMemo(() => parseVehicleServiceRemark(service) || {}, [service]);
    const assignmentPending = isOilServiceAssignmentPending(remark);
    // Any signed-in user may edit Initiate until the Zoho bill is accepted.
    const canEditInitiateFields = Boolean(canEditAssignment);
    const fieldsDisabled = !canEditInitiateFields || saving;
    const { amountDisabled, attachmentDisabled, showOverrideSave } = lockedServiceFieldAccess({
        locked: !canEditInitiateFields,
        saving,
        isFlowchartHr,
        isFlowchartAccounts,
    });

    useEffect(() => {
        setFormData(buildMechanicalWorkDetailFormState(service, asset, { flowchartRows }));
    }, [service?._id, service?.updatedAt, service?.remark, asset, flowchartRows]);

    useEffect(() => {
        if (!assignmentPending) return;
        const saved = String(remark.vehicleOwnerEmployeeId || '').trim();
        if (saved) return;
        const nextId = resolveVehicleServiceAssignedOwnerId(asset, flowchartRows, '');
        if (!nextId) return;
        setFormData((prev) => {
            if (String(prev.vehicleOwnerEmployeeId || '').trim()) return prev;
            return { ...prev, vehicleOwnerEmployeeId: nextId };
        });
    }, [assignmentPending, asset, flowchartRows, remark.vehicleOwnerEmployeeId]);

    useEffect(() => {
        const existing = formData.existingBodyWorkImages || [];
        if (!existing.length) {
            setResolvedExistingPhotoSrc({});
            return undefined;
        }

        let cancelled = false;
        const objectUrls = [];

        (async () => {
            const next = {};
            for (let idx = 0; idx < existing.length; idx += 1) {
                const img = existing[idx];
                const direct = directBodyWorkImageSrc(img);
                const key = `existing-${idx}`;
                if (direct) {
                    next[key] = direct;
                    continue;
                }
                const storageKey = extractStorageReference(img)?.key;
                if (!storageKey) continue;
                try {
                    const blob = await loadStorageFileBlob(storageKey);
                    const objectUrl = URL.createObjectURL(blob);
                    objectUrls.push(objectUrl);
                    next[key] = objectUrl;
                } catch {
                    /* storage key could not be loaded */
                }
            }
            if (!cancelled) {
                setResolvedExistingPhotoSrc(next);
            } else {
                objectUrls.forEach((url) => URL.revokeObjectURL(url));
            }
        })();

        return () => {
            cancelled = true;
            objectUrls.forEach((url) => URL.revokeObjectURL(url));
        };
    }, [formData.existingBodyWorkImages]);

    useEffect(() => {
        let active = true;
        Promise.all([
            axiosInstance.get('/employee'),
            axiosInstance.get('/Company'),
        ])
            .then(([empRes, companyRes]) => {
                if (!active) return;
                const list = Array.isArray(empRes.data) ? empRes.data : empRes.data?.employees || [];
                setEmployees(list);
                setCompanies(companyRes.data?.companies || companyRes.data || []);
            })
            .catch(() => {
                if (active) {
                    setEmployees([]);
                    setCompanies([]);
                }
            });
        return () => {
            active = false;
        };
    }, []);

    const licensedEmployees = useDrivingLicenseHolders({
        preserveEmployeeId: formData.carDrivenByEmployeeId,
        sourceEmployees: employees,
    });

    const set = useCallback((key, value) => {
        setFormData((prev) => ({ ...prev, [key]: value }));
    }, []);

    const setPaymentByMode = (mode) => {
        setFormData((prev) => {
            const cost = roundMoney2(prev.estimatedCost || 0);
            const companyPayPercent = mode === 'company' ? '100' : mode === 'person' ? '0' : '50';
            const employeePayPercent = mode === 'person' ? '100' : mode === 'company' ? '0' : '50';
            const companyPayAmount =
                mode === 'company' ? String(cost) : mode === 'person' ? '0' : String(roundMoney2(cost / 2));
            const employeePayAmount =
                mode === 'person'
                    ? String(cost)
                    : mode === 'company'
                      ? '0'
                      : String(Math.max(0, cost - Number(companyPayAmount)));
            return {
                ...prev,
                paymentByMode: mode,
                companyPayPercent,
                employeePayPercent,
                companyPayAmount,
                employeePayAmount,
            };
        });
    };

    const applyPayAmountChange = useCallback((field, value) => {
        setFormData((prev) => {
            const absolutePay = resolveInitiateAbsolutePayAmounts({
                estimatedCost: prev.estimatedCost,
                companyPayPercent: prev.companyPayPercent,
                employeePayPercent: prev.employeePayPercent,
                companyPayAmount: prev.companyPayAmount,
                employeePayAmount: prev.employeePayAmount,
            });
            const synced = syncInitiateServicePayAmounts({
                field,
                value,
                estimatedCost: prev.estimatedCost,
                companyPayAmount: absolutePay.companyPayAmount,
                employeePayAmount: absolutePay.employeePayAmount,
                paymentByMode: prev.paymentByMode || 'company',
                employeeLiabilityRows: prev.employeeLiabilityRows,
            });
            return {
                ...prev,
                estimatedCost: synced.estimatedCost,
                quotation1Amount: synced.quotation1Amount,
                value: synced.value,
                companyPayPercent: synced.companyPayPercent,
                employeePayPercent: synced.employeePayPercent,
                companyPayAmount: synced.companyPayAmount,
                employeePayAmount: synced.employeePayAmount,
            };
        });
    }, []);

    const estimatedCost = Number(formData.estimatedCost || 0);
    const companyPct = Number(formData.companyPayPercent || 0);
    const employeePct = Number(formData.employeePayPercent || 0);
    const resolvedPayAmounts = useMemo(
        () =>
            resolveShopServicePayAmounts({
                estimatedCost,
                companyPayPercent: companyPct,
                employeePayPercent: employeePct,
                paymentByMode: formData.paymentByMode,
                remark,
                liveHrReview,
            }),
        [estimatedCost, companyPct, employeePct, formData.paymentByMode, remark, liveHrReview],
    );
    const absolutePayAmounts = useMemo(
        () =>
            resolveInitiateAbsolutePayAmounts({
                estimatedCost: formData.estimatedCost,
                companyPayPercent: formData.companyPayPercent,
                employeePayPercent: formData.employeePayPercent,
                companyPayAmount: formData.companyPayAmount,
                employeePayAmount: formData.employeePayAmount,
            }),
        [
            formData.estimatedCost,
            formData.companyPayPercent,
            formData.employeePayPercent,
            formData.companyPayAmount,
            formData.employeePayAmount,
        ],
    );
    const companyPayAmount = absolutePayAmounts.companyPayAmount;
    const employeePayAmount = absolutePayAmounts.employeePayAmount;
    // Toggle is source of truth while editing; resolved mode only fills gaps.
    const paymentByMode = formData.paymentByMode || resolvedPayAmounts.paymentByMode || 'company';
    const isEmpOnly = paymentByMode === 'person';
    const isCompanyOnly = paymentByMode === 'company';
    const isSplitPayment = paymentByMode === 'split';
    const showCompanyFields = !isEmpOnly;
    const showEmployeeFields = !isCompanyOnly;
    const employeeLiabilitySum = sumEmployeeLiabilityRows(formData.employeeLiabilityRows);
    const paySplitError =
        isSplitPayment &&
        estimatedCost > 0 &&
        Math.abs(companyPayAmount + employeePayAmount - estimatedCost) > 0.01;
    const employeeRowsError =
        showEmployeeFields &&
        Math.abs(employeeLiabilitySum - employeePayAmount) > 0.01;
    const companyPartyError =
        showCompanyFields &&
        companyPayAmount > 0 &&
        !String(formData.companyPayPartyId || '').trim() &&
        !String(formData.companyPayPartyName || '').trim();

    useEffect(() => {
        const c = asset?.assignedCompany;
        if (!c) return;
        const id = String(c._id || c.id || '').trim();
        if (!id) return;
        setFormData((prev) => {
            if (String(prev.companyPayPartyId || '').trim()) return prev;
            return {
                ...prev,
                companyPayPartyId: id,
                companyPayPartyName: companyPayPartyLabel(c),
            };
        });
    }, [asset?.assignedCompany]);

    const photoGalleryItems = useMemo(() => {
        const items = [];
        (formData.existingBodyWorkImages || []).forEach((img, idx) => {
            const thumb =
                resolvedExistingPhotoSrc[`existing-${idx}`] || directBodyWorkImageSrc(img);
            const dataUrl = thumb?.startsWith('data:') ? thumb : '';
            // Pass storage photo (not blob:) so the shared handover viewer can proxy-load it.
            const photo = dataUrl || img;
            if (!photo && !thumb) return;
            items.push({
                key: `existing-${idx}`,
                label: `Rectification photo ${items.length + 1}`,
                photo,
                ...(dataUrl ? { url: dataUrl } : {}),
            });
        });
        (formData.bodyWorkImages || []).forEach((img, idx) => {
            const url = img?.data
                ? `data:${img.mimeType || 'image/jpeg'};base64,${img.data}`
                : '';
            if (!url) return;
            items.push({
                key: `new-${idx}`,
                label: `Rectification photo ${items.length + 1}`,
                photo: url,
                url,
            });
        });
        return items;
    }, [formData.existingBodyWorkImages, formData.bodyWorkImages, resolvedExistingPhotoSrc]);

    const openPhotoViewer = useCallback(
        (key) => {
            const index = photoGalleryItems.findIndex((item) => item.key === key);
            if (index < 0) return;
            setViewerStartIndex(index);
            setViewerOpen(true);
        },
        [photoGalleryItems],
    );

    const employeeOptions = employees.map((emp) => (
        <option key={emp._id} value={String(emp._id)}>
            {`${emp.firstName || ''} ${emp.lastName || ''}`.trim() || emp.employeeId || 'Employee'}
        </option>
    ));

    const employeeOptionsForRow = (rowIndex) => {
        const selectedElsewhere = new Set(
            (formData.employeeLiabilityRows || [])
                .map((row, idx) =>
                    idx === rowIndex ? '' : String(row?.employeeId || '').trim(),
                )
                .filter(Boolean),
        );
        return employees
            .filter((emp) => {
                const id = String(emp._id || '');
                if (!id) return false;
                if (selectedElsewhere.has(id)) return false;
                return true;
            })
            .map((emp) => (
                <option key={emp._id} value={String(emp._id)}>
                    {`${emp.firstName || ''} ${emp.lastName || ''}`.trim() ||
                        emp.employeeId ||
                        'Employee'}
                </option>
            ));
    };

    const adminOfficerRef = resolveFlowchartAdminEmployeeRef(flowchartRows);
    const adminOfficerInEmployees = Boolean(
        adminOfficerRef.id &&
            employees.some(
                (emp) =>
                    String(emp._id) === String(adminOfficerRef.id) ||
                    String(emp.employeeId || '') === String(adminOfficerRef.code || ''),
            ),
    );

    const drivenByEmployeeOptions = licensedEmployees.map((emp) => (
        <option key={emp._id} value={String(emp._id)}>
            {`${emp.firstName || ''} ${emp.lastName || ''}`.trim() || emp.employeeId || 'Employee'}
        </option>
    ));

    const QUOTE_SLOTS = useMemo(
        () => [
            {
                kind: 'attachment',
                nameKey: 'attachmentName',
                base64Key: 'attachmentBase64',
                mimeKey: 'attachmentMime',
                urlKey: 'existingAttachmentUrl',
            },
            {
                kind: 'quotation2',
                nameKey: 'quotation2Name',
                base64Key: 'quotation2Base64',
                mimeKey: 'quotation2Mime',
                urlKey: 'existingQuotation2Url',
            },
            {
                kind: 'quotation3',
                nameKey: 'quotation3Name',
                base64Key: 'quotation3Base64',
                mimeKey: 'quotation3Mime',
                urlKey: 'existingQuotation3Url',
            },
        ],
        [],
    );

    const isQuoteSlotFilled = useCallback(
        (data, slot) => !!(data?.[slot.nameKey] || data?.[slot.urlKey]),
        [],
    );

    const quoteItems = useMemo(
        () =>
            QUOTE_SLOTS.map((slot) => ({
                ...slot,
                fileName: formData[slot.nameKey] || '',
                existingUrl: formData[slot.urlKey]
                    || (formData[slot.base64Key]
                        ? `data:${formData[slot.mimeKey] || 'application/pdf'};base64,${formData[slot.base64Key]}`
                        : ''),
            })).filter((slot) => slot.fileName || slot.existingUrl),
        [QUOTE_SLOTS, formData],
    );

    const handleQuoteFiles = (fileList) => {
        const files = Array.from(fileList || []);
        if (!files.length) return;

        const validated = [];
        for (const file of files) {
            const check = validateErpPdfFile(file);
            if (!check.ok) {
                toast({
                    variant: 'destructive',
                    title: 'Invalid file',
                    description: check.message,
                });
                continue;
            }
            validated.push(file);
        }
        if (!validated.length) return;

        Promise.all(
            validated.map(
                (file) =>
                    new Promise((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onloadend = () => {
                            const raw = String(reader.result || '');
                            const base64 = raw.includes(',') ? raw.split(',')[1] : raw;
                            resolve({ file, base64 });
                        };
                        reader.onerror = reject;
                        reader.readAsDataURL(file);
                    }),
            ),
        ).then((loaded) => {
            setFormData((prev) => {
                let next = { ...prev };
                const extras = [...(next.extraQuotations || [])];
                for (const { file, base64 } of loaded) {
                    const slot = QUOTE_SLOTS.find((s) => !isQuoteSlotFilled(next, s));
                    if (slot) {
                        next = {
                            ...next,
                            [slot.nameKey]: file.name,
                            [slot.base64Key]: base64,
                            [slot.mimeKey]: file.type || 'application/pdf',
                            [slot.urlKey]: '',
                        };
                        if (slot.kind === 'attachment') {
                            next.estimatedCost =
                                next.estimatedCost || String(next.quotation1Amount || '');
                        }
                    } else {
                        extras.push({
                            name: file.name,
                            data: base64,
                            mimeType: file.type || 'application/pdf',
                        });
                    }
                }
                return { ...next, extraQuotations: extras };
            });
        });
    };

    const clearExtraQuote = (index) => {
        setFormData((prev) => ({
            ...prev,
            extraQuotations: (prev.extraQuotations || []).filter((_, itemIndex) => itemIndex !== index),
        }));
    };

    const clearQuoteSlot = (kind) => {
        const slot = QUOTE_SLOTS.find((s) => s.kind === kind);
        if (!slot) return;
        setFormData((prev) => ({
            ...prev,
            [slot.nameKey]: '',
            [slot.base64Key]: '',
            [slot.mimeKey]: '',
            [slot.urlKey]: '',
        }));
    };

    const appendPhotos = (files) => {
        const { accepted, firstError } = filterErpUploadFiles(files, {
            allowPdf: false,
            allowJpeg: true,
        });
        if (firstError) {
            toast({ variant: 'destructive', title: 'Invalid file', description: firstError });
        }
        accepted.forEach((file) => {
            const reader = new FileReader();
            reader.onloadend = () => {
                const raw = String(reader.result || '');
                const base64 = raw.includes(',') ? raw.split(',')[1] : raw;
                setFormData((prev) => ({
                    ...prev,
                    bodyWorkImages: [
                        ...(prev.bodyWorkImages || []),
                        { name: file.name, data: base64, mimeType: file.type || 'image/jpeg' },
                    ],
                }));
            };
            reader.readAsDataURL(file);
        });
    };

    const setEmployeeRowPaidAmount = (index, value) => {
        setFormData((prev) => {
            const rows = [...(prev.employeeLiabilityRows || [])];
            rows[index] = { ...rows[index], paidAmount: value };
            return { ...prev, employeeLiabilityRows: rows };
        });
    };

    const finalizeEmployeeRowPaidAmount = (index) => {
        setFormData((prev) => {
            const rows = [...(prev.employeeLiabilityRows || [])];
            const raw = rows[index]?.paidAmount ?? '';
            if (String(raw).trim() !== '') return prev;
            rows[index] = { ...rows[index], paidAmount: '0' };
            return { ...prev, employeeLiabilityRows: rows };
        });
    };

    const updateEmployeeRow = (index, key, value) => {
        setFormData((prev) => {
            const rows = [...(prev.employeeLiabilityRows || [])];
            rows[index] = { ...rows[index], [key]: value };
            return { ...prev, employeeLiabilityRows: rows };
        });
    };

    const addEmployeeRow = () => {
        setFormData((prev) => ({
            ...prev,
            employeeLiabilityRows: [
                ...(prev.employeeLiabilityRows || []),
                { employeeId: '', paidAmount: '0' },
            ],
        }));
    };

    const removeEmployeeRow = (index) => {
        setFormData((prev) => {
            const rows = [...(prev.employeeLiabilityRows || [])];
            if (rows.length <= 1) return prev;
            rows.splice(index, 1);
            return { ...prev, employeeLiabilityRows: rows };
        });
    };

    const persistForm = useCallback(
        async ({ submitAfterSave = false } = {}) => {
            if (!vehicleId || !serviceId) return false;
            setSaving(true);
            try {
                const body = buildMechanicalWorkDetailSubmitBody(formData, { keepPending: assignmentPending });
                await axiosInstance.put(`/AssetItem/${vehicleId}/service/${serviceId}`, body);
                if (submitAfterSave) {
                    const submitRes = await axiosInstance.post(
                        `/AssetItem/${vehicleId}/service/${serviceId}/submit-request`,
                    );
                    toast({
                        title: 'Submitted for approval',
                        description:
                            'Mechanical work assignment was sent. HR was emailed and will see this in the vehicle inbox bell.',
                    });
                    if (typeof onSaved === 'function') onSaved();
                } else {
                    toast({
                        title: assignmentPending ? 'Draft saved' : 'Initiate updated',
                        description: assignmentPending
                            ? 'Mechanical work assignment draft saved.'
                            : 'Payment and initiate details were saved.',
                    });
                    if (typeof onSaved === 'function') onSaved();
                }
                return true;
            } catch (error) {
                toast({
                    variant: 'destructive',
                    title: submitAfterSave ? 'Could not submit' : 'Could not save',
                    description: error.response?.data?.message || 'Try again.',
                });
                return false;
            } finally {
                setSaving(false);
            }
        },
        [assignmentPending, formData, onSaved, serviceId, toast, vehicleId],
    );

    const handleSubmit = useCallback(async () => {
        if (!assignmentPending || !isMechanicalWorkDetailFormComplete(formData, asset)) return;
        await persistForm({ submitAfterSave: true });
    }, [asset, assignmentPending, formData, persistForm]);

    const handleSaveDraft = async () => {
        if (!assignmentPending) {
            const blocking = getMechanicalWorkDetailFormMissingFields(formData, asset);
            if (blocking.length > 0) {
                toast({
                    variant: 'destructive',
                    title: 'Cannot save',
                    description: blocking.join(', '),
                });
                return;
            }
        }
        await persistForm({ submitAfterSave: false });
    };

    const handleCancel = () => {
        if (vehicleId) {
            router.push(`/HRM/Asset/Vehicle/details/${vehicleId}?tab=service`);
        } else {
            router.back();
        }
    };

    const canRequest =
        assignmentPending && !saving && canEditAssignment && isMechanicalWorkDetailFormComplete(formData, asset);
    const missingFields = useMemo(
        () =>
            canEditInitiateFields ? getMechanicalWorkDetailFormMissingFields(formData, asset) : [],
        [asset, formData, canEditInitiateFields],
    );

    const submitHandlerRef = useRef(handleSubmit);
    submitHandlerRef.current = handleSubmit;
    if (draftSubmitRef) {
        draftSubmitRef.current = canRequest ? submitHandlerRef.current : null;
    }

    useEffect(() => {
        if (typeof onDraftStateChange !== 'function') return;
        onDraftStateChange({ canRequest, requesting: saving });
    }, [canRequest, onDraftStateChange, saving]);

    const filledQuotes = [
        ...quoteItems.map((item) => ({ ...item, isExtra: false })),
        ...(formData.extraQuotations || []).map((file, index) => ({
            kind: `extra-${index}`,
            extraIndex: index,
            fileName: file.name || 'Quotation',
            existingUrl: file.url || (file.data ? `data:${file.mimeType || 'application/pdf'};base64,${file.data}` : ''),
            isExtra: true,
        })),
    ];
    const quoteCardCount = Math.max(3, filledQuotes.length + (attachmentDisabled ? 0 : 1));

    async function downloadQuote(url, name) {
        try {
            const source = String(url || '');
            let href = source;
            if (source && !source.startsWith('data:')) {
                const blob = await loadStorageFileBlob(source);
                href = URL.createObjectURL(blob);
            }
            const link = document.createElement('a');
            link.href = href;
            link.download = name || 'quotation.pdf';
            document.body.appendChild(link);
            link.click();
            link.remove();
            if (href !== source) URL.revokeObjectURL(href);
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Cannot download file',
                description: error?.message || 'The file is unavailable.',
            });
        }
    }

    const fieldClass = 'h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800 outline-none transition-colors focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500';
    const photoItems = [
        ...(formData.existingBodyWorkImages || []).map((img, index) => {
            const src = resolvedExistingPhotoSrc[`existing-${index}`] || directBodyWorkImageSrc(img);
            return src ? { key: `existing-${index}`, src } : null;
        }),
        ...(formData.bodyWorkImages || []).map((img, index) => {
            const src = img?.data ? `data:${img.mimeType || 'image/jpeg'};base64,${img.data}` : '';
            return src ? { key: `new-${index}`, src } : null;
        }),
    ].filter(Boolean);
    const photoSlotCount = Math.max(10, photoItems.length);

    return (
        <>
            <div className={`flex w-full ${className}`.trim()}>
                <FineFormCard
                    title="Initiate Service"
                    subtitle=""
                    icon={ClipboardList}
                    iconBg="bg-blue-50"
                    iconColor="text-blue-600"
                    className={`w-full ${canEditInitiateFields ? '' : 'opacity-[0.97]'}`}
                    headerAction={(
                        <div className="flex items-center gap-2">
                            {assignmentPending ? (
                                <span className="rounded-md bg-orange-50 px-2 py-1 text-xs font-medium text-orange-600">Draft</span>
                            ) : null}
                            {vehicleId ? (
                                <Link
                                    href={buildVehicleDetailPath(vehicleId, { tab: 'service' })}
                                    className="shrink-0 rounded-lg border border-blue-200 px-3 py-1.5 text-xs font-medium text-blue-600 hover:bg-blue-50"
                                >
                                    Service List
                                </Link>
                            ) : null}
                        </div>
                    )}
                >
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <label className="block text-sm font-normal text-slate-600">
                            Vehicle Assigned
                            <select
                                className={`${fieldClass} mt-1.5`}
                                value={formData.vehicleOwnerEmployeeId || ''}
                                onChange={(e) => set('vehicleOwnerEmployeeId', e.target.value)}
                                disabled={fieldsDisabled}
                            >
                                <option value="">Select employee</option>
                                {adminOfficerRef.id && !adminOfficerInEmployees ? (
                                    <option value={adminOfficerRef.id}>{adminOfficerRef.label}</option>
                                ) : null}
                                {employeeOptions}
                            </select>
                        </label>
                        <label className="block text-sm font-normal text-slate-600">
                            Vehicle Driven By
                            <select
                                className={`${fieldClass} mt-1.5`}
                                value={formData.carDrivenByEmployeeId || ''}
                                onChange={(e) => set('carDrivenByEmployeeId', e.target.value)}
                                disabled={fieldsDisabled}
                            >
                                <option value="">Select employee</option>
                                {drivenByEmployeeOptions}
                            </select>
                        </label>
                        <label className="block text-sm font-normal text-slate-600">
                            VSR No.
                            <span className="relative mt-1.5 block">
                                <input
                                    className={`${fieldClass} pr-9`}
                                    type="text"
                                    readOnly
                                    disabled
                                    value={formatVehicleServiceReqNo(service, asset)}
                                />
                                <Lock size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            </span>
                        </label>
                        <label className="block text-sm font-normal text-slate-600">
                            Type of Service <span className="text-red-500">*</span>
                            <input
                                className={`${fieldClass} mt-1.5`}
                                type="text"
                                value={formData.mechanicalServiceKind || ''}
                                onChange={(e) => set('mechanicalServiceKind', e.target.value)}
                                disabled={fieldsDisabled}
                                placeholder="Enter type of service"
                            />
                        </label>
                    </div>

                    <div className="mt-6">
                        <div className="mb-3 flex items-center justify-between gap-3">
                            <h5 className="text-sm font-bold text-slate-900">Service Quotations</h5>
                            <span className="text-xs font-normal text-slate-400">{filledQuotes.length} Added</span>
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            {Array.from({ length: quoteCardCount }, (_, index) => {
                                const item = filledQuotes[index];
                                const active = !item && index === filledQuotes.length && !attachmentDisabled;
                                if (!item) {
                                    return (
                                        <label
                                            key={`quote-empty-${index}`}
                                            className={`flex min-h-[108px] flex-col items-center justify-center rounded-xl border px-3 py-4 text-center ${
                                                active
                                                    ? 'cursor-pointer border-blue-400 bg-blue-50/40 hover:bg-blue-50'
                                                    : 'cursor-default border-slate-200 bg-slate-50 text-slate-400'
                                            }`}
                                        >
                                            <Upload size={18} className={active ? 'text-blue-500' : 'text-slate-300'} />
                                            <span className={`mt-2 text-sm font-normal ${active ? 'text-slate-700' : 'text-slate-400'}`}>
                                                Quotation {index + 1}
                                            </span>
                                            <span className="text-xs font-normal text-slate-400">Upload</span>
                                            {active ? (
                                                <input
                                                    type="file"
                                                    className="sr-only"
                                                    accept={ERP_PDF_ACCEPT}
                                                    multiple
                                                    disabled={attachmentDisabled}
                                                    onChange={(event) => {
                                                        handleQuoteFiles(event.target.files);
                                                        event.target.value = '';
                                                    }}
                                                />
                                            ) : null}
                                        </label>
                                    );
                                }
                                return (
                                    <div key={item.kind} className="flex min-h-[108px] flex-col justify-center rounded-xl border border-slate-200 bg-white px-3 py-3">
                                        <p className="break-words text-sm font-normal text-slate-800">{item.fileName || `Quotation ${index + 1}`}</p>
                                        <div className="mt-2 flex items-center gap-2">
                                            {item.existingUrl ? (
                                                <>
                                                    <button
                                                        type="button"
                                                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-50 hover:text-slate-800"
                                                        aria-label="View quotation"
                                                        onClick={() => void openAttachmentInNewTab(item.existingUrl, { name: item.fileName || 'Quotation' })}
                                                    >
                                                        <Eye size={16} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-50 hover:text-slate-800"
                                                        aria-label="Download quotation"
                                                        onClick={() => void downloadQuote(item.existingUrl, item.fileName)}
                                                    >
                                                        <Download size={16} />
                                                    </button>
                                                </>
                                            ) : null}
                                            {!attachmentDisabled ? (
                                                <button
                                                    type="button"
                                                    className="ml-auto text-xs font-normal text-red-500 hover:text-red-600"
                                                    onClick={() => (item.isExtra ? clearExtraQuote(item.extraIndex) : clearQuoteSlot(item.kind))}
                                                >
                                                    Remove
                                                </button>
                                            ) : null}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    <div className="mt-6">
                        <div className="mb-3 flex items-center justify-between gap-3">
                            <h5 className="text-sm font-bold text-slate-900">Rectification Area Photos <span className="font-normal text-slate-400">(Optional)</span></h5>
                            <span className="text-xs font-normal text-slate-400">{photoItems.length}/10 Photos</span>
                        </div>
                        <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
                            {Array.from({ length: photoSlotCount }, (_, index) => {
                                const photo = photoItems[index];
                                const camera = !photo && index === photoItems.length && !attachmentDisabled;
                                if (photo) {
                                    return (
                                        <button
                                            key={photo.key}
                                            type="button"
                                            onClick={() => openPhotoViewer(photo.key)}
                                            className="aspect-square overflow-hidden rounded-lg border border-slate-200 bg-white"
                                        >
                                            <img src={photo.src} alt="" className="h-full w-full object-cover" />
                                        </button>
                                    );
                                }
                                if (camera) {
                                    return (
                                        <button
                                            key="photo-camera"
                                            type="button"
                                            onClick={() => photoInputRef.current?.click()}
                                            className="flex aspect-square items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-500 hover:bg-blue-100"
                                            aria-label="Upload rectification photo"
                                        >
                                            <Camera size={18} />
                                        </button>
                                    );
                                }
                                return <span key={`photo-empty-${index}`} className="aspect-square rounded-lg bg-slate-100" />;
                            })}
                        </div>
                        <input
                            ref={photoInputRef}
                            type="file"
                            multiple
                            accept={ERP_JPEG_ACCEPT}
                            className="hidden"
                            onChange={(event) => {
                                appendPhotos(event.target.files);
                                event.target.value = '';
                            }}
                        />
                    </div>

                    <label className="mt-6 block text-sm font-normal text-slate-600">
                        Description (Optional)
                        <textarea
                            className={`${fieldClass} mt-1.5 h-auto min-h-[88px] resize-y py-2`}
                            value={formData.serviceIssue || ''}
                            onChange={(e) => set('serviceIssue', e.target.value)}
                            disabled={fieldsDisabled}
                            placeholder="Optional notes"
                            rows={3}
                        />
                    </label>

                    <div className="mt-6 space-y-4 rounded-xl border border-slate-200 p-4">
                        <h5 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                            <Building2 size={16} className="text-blue-500" />
                            Payment Details
                        </h5>
                        <label className="block max-w-md text-sm font-normal text-slate-600">
                            Estimated Cost (AED) <span className="text-red-500">*</span>
                            <input
                                className={`${fieldClass} mt-1.5`}
                                type="number"
                                min="0"
                                step="0.01"
                                value={formData.estimatedCost || ''}
                                onChange={(e) => applyPayAmountChange('estimatedCost', e.target.value)}
                                disabled={amountDisabled}
                                placeholder="0"
                                {...numberInputNoScrollProps}
                            />
                        </label>
                        <div>
                            <p className="mb-2 text-sm font-normal text-slate-600">Payment By</p>
                            <PaymentByToggle
                                value={paymentByMode || 'company'}
                                onChange={setPaymentByMode}
                                disabled={fieldsDisabled}
                            />
                        </div>
                        {showCompanyFields || showEmployeeFields ? (
                            <div className="w-full rounded-xl border border-gray-200 bg-white p-4 space-y-4">
                                {showCompanyFields ? (
                                    <div className="space-y-2.5">
                                        <div className="flex items-center justify-between gap-3">
                                            <span className="text-sm font-normal text-slate-700">
                                                Company Payment
                                            </span>
                                            <div
                                                className={`flex w-[160px] shrink-0 items-center justify-end gap-1 ${
                                                    paySplitError || companyPartyError
                                                        ? 'text-amber-700'
                                                        : ''
                                                }`}
                                            >
                                                <input
                                                    className="w-full min-w-0 border-0 bg-transparent py-1 text-right text-sm font-normal tabular-nums text-slate-800 outline-none focus:ring-0 disabled:cursor-not-allowed disabled:text-slate-500"
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    value={formData.companyPayAmount ?? ''}
                                                    onChange={(e) =>
                                                        applyPayAmountChange(
                                                            'companyPay',
                                                            e.target.value,
                                                        )
                                                    }
                                                    disabled={amountDisabled}
                                                    {...numberInputNoScrollProps}
                                                />
                                                <span className="text-sm font-normal text-slate-500">
                                                    AED
                                                </span>
                                            </div>
                                        </div>
                                        <div className="flex items-center justify-between gap-3">
                                            <div className="flex min-w-0 flex-1 items-center gap-2">
                                                <VehicleCompanyPayPartySelect
                                                    companies={companies}
                                                    value={formData.companyPayPartyId || ''}
                                                    disabled={fieldsDisabled}
                                                    error={companyPartyError}
                                                    onChange={({
                                                        companyPayPartyId,
                                                        companyPayPartyName,
                                                    }) =>
                                                        setFormData((prev) => ({
                                                            ...prev,
                                                            companyPayPartyId,
                                                            companyPayPartyName,
                                                        }))
                                                    }
                                                />
                                            </div>
                                        </div>
                                    </div>
                                ) : null}
                                {showEmployeeFields ? (
                                    <div className="space-y-2.5">
                                        <div className="flex items-center justify-between gap-3">
                                            <span className="text-sm font-normal text-slate-700">
                                                Employee Payment
                                            </span>
                                            <div
                                                className={`flex w-[160px] shrink-0 items-center justify-end gap-1 ${
                                                    paySplitError || employeeRowsError
                                                        ? 'text-amber-700'
                                                        : ''
                                                }`}
                                            >
                                                <input
                                                    className="w-full min-w-0 border-0 bg-transparent py-1 text-right text-sm font-normal tabular-nums text-slate-800 outline-none focus:ring-0 disabled:cursor-not-allowed disabled:text-slate-500"
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    value={formData.employeePayAmount ?? ''}
                                                    onChange={(e) =>
                                                        applyPayAmountChange(
                                                            'employeePay',
                                                            e.target.value,
                                                        )
                                                    }
                                                    disabled={amountDisabled}
                                                    {...numberInputNoScrollProps}
                                                />
                                                <span className="text-sm font-normal text-slate-500">
                                                    AED
                                                </span>
                                            </div>
                                        </div>
                                        {(formData.employeeLiabilityRows || []).map((row, index) => {
                                            const isLastRow =
                                                index ===
                                                (formData.employeeLiabilityRows || []).length - 1;
                                            return (
                                                <div
                                                    key={`emp-row-${index}`}
                                                    className="flex items-center justify-between gap-3"
                                                >
                                                    <div className="flex min-w-0 flex-1 items-center gap-2">
                                                        <select
                                                            className="min-h-[40px] w-full appearance-none border-0 bg-transparent px-0 py-2 text-sm font-normal text-slate-800 outline-none focus:ring-0 disabled:cursor-not-allowed disabled:text-slate-500"
                                                            value={row.employeeId || ''}
                                                            onChange={(e) =>
                                                                updateEmployeeRow(
                                                                    index,
                                                                    'employeeId',
                                                                    e.target.value,
                                                                )
                                                            }
                                                            disabled={fieldsDisabled}
                                                        >
                                                            <option value="">Select employee</option>
                                                            {employeeOptionsForRow(index)}
                                                        </select>
                                                        {!fieldsDisabled &&
                                                        (formData.employeeLiabilityRows || [])
                                                            .length > 1 ? (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    removeEmployeeRow(index)
                                                                }
                                                                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-lg font-bold text-red-500 hover:bg-red-50"
                                                                title="Remove"
                                                            >
                                                                ×
                                                            </button>
                                                        ) : null}
                                                        {!fieldsDisabled && isLastRow ? (
                                                            <button
                                                                type="button"
                                                                onClick={addEmployeeRow}
                                                                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100"
                                                                title="Add employee"
                                                            >
                                                                <Plus size={18} />
                                                            </button>
                                                        ) : null}
                                                    </div>
                                                    <div className="flex w-[140px] shrink-0 items-center justify-end gap-1">
                                                        <span className="text-xs font-normal text-slate-400">
                                                            AED
                                                        </span>
                                                        <input
                                                            className="w-full min-w-0 border-0 bg-transparent py-2 text-right text-sm font-normal tabular-nums text-slate-800 outline-none focus:ring-0 disabled:cursor-not-allowed disabled:text-slate-500"
                                                            type="number"
                                                            min="0"
                                                            step="0.01"
                                                            value={row.paidAmount ?? ''}
                                                            onChange={(e) =>
                                                                setEmployeeRowPaidAmount(
                                                                    index,
                                                                    e.target.value,
                                                                )
                                                            }
                                                            onBlur={() =>
                                                                finalizeEmployeeRowPaidAmount(index)
                                                            }
                                                            disabled={amountDisabled}
                                                            placeholder="0"
                                                            {...numberInputNoScrollProps}
                                                        />
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : null}
                                <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
                                    <span className="text-sm font-normal text-slate-600">Total Amount</span>
                                    <span className="text-sm font-normal text-slate-800">
                                        AED {Number(estimatedCost || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                </div>
                                {paySplitError || employeeRowsError || companyPartyError ? (
                                    <div className="space-y-1 text-xs font-semibold text-amber-700">
                                        {companyPartyError ? (
                                            <p>
                                                {getInitiatePayValidationMessage(formData, {
                                                    requirePayable: false,
                                                    requireCompanyParty: true,
                                                }) || 'Select company under Company payment'}
                                            </p>
                                        ) : null}
                                        {paySplitError ? (
                                            <p>
                                                Company pay + Employee pay must equal Total (
                                                {estimatedCost.toLocaleString()} AED)
                                            </p>
                                        ) : null}
                                        {employeeRowsError ? (
                                            <p>
                                                Employee amounts must total Employee pay (
                                                {employeePayAmount.toLocaleString()} AED)
                                            </p>
                                        ) : null}
                                    </div>
                                ) : null}
                            </div>
                        ) : null}
                    </div>

                    {canEditInitiateFields && missingFields.length > 0 ? (
                        <p className="mt-4 rounded-lg border border-orange-100 bg-orange-50 px-3 py-2 text-xs font-normal text-orange-700">
                            Still required: {missingFields.join(', ')}
                        </p>
                    ) : null}

                    {assignmentPending && canEditAssignment ? (
                        <div className="mt-4 border-t border-slate-100 pt-4">
                            {serviceAwaitingResendStep(remark) === 'initiate' ? (
                                <VehicleServiceReturnNote remark={remark} />
                            ) : null}
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <VehicleServiceDeleteButton
                                vehicleId={vehicleId}
                                serviceId={serviceId}
                                disabled={saving}
                                className="bg-transparent px-0 text-sm font-medium text-red-500 hover:bg-transparent disabled:opacity-50"
                            />
                            <div className="flex flex-wrap justify-end gap-2">
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={handleCancel}
                                    className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-normal text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => void handleSaveDraft()}
                                    className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-normal text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                >
                                    Save Draft
                                </button>
                                <button
                                    type="button"
                                    disabled={saving || !canRequest}
                                    onClick={() => void handleSubmit()}
                                    className="rounded-lg border border-emerald-500 bg-white px-4 py-2 text-sm font-medium text-emerald-600 hover:bg-emerald-50 disabled:opacity-50"
                                >
                                    {saving ? 'Submitting…' : serviceForwardLabel(remark, 'initiate', 'Submit for Approval')}
                                </button>
                            </div>
                        </div>
                        </div>
                    ) : null}

                    {!assignmentPending && (canEditInitiateFields || showOverrideSave) ? (
                        <div className="mt-4 flex flex-wrap justify-end gap-3 border-t border-gray-100 pt-4">
                            <button
                                type="button"
                                disabled={saving || (canEditInitiateFields && missingFields.length > 0)}
                                onClick={() => {
                                    if (showOverrideSave && !canEditInitiateFields) {
                                        void persistForm({ submitAfterSave: false });
                                        return;
                                    }
                                    void handleSaveDraft();
                                }}
                                className={tireBtnPrimary}
                            >
                                {saving ? 'Saving…' : 'Save'}
                            </button>
                        </div>
                    ) : null}

                    {saving ? (
                        <div className="mt-3 flex items-center gap-2 text-sm text-gray-500">
                            <Loader2 size={16} className="animate-spin" />
                            Saving…
                        </div>
                    ) : null}
                </FineFormCard>
            </div>

            <VehicleHandoverAssessmentPhotoViewer
                open={viewerOpen}
                items={photoGalleryItems}
                startIndex={viewerStartIndex}
                onClose={() => setViewerOpen(false)}
            />
        </>
    );
}
