'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Building2, ClipboardList, Download, Eye, Loader2, Plus, Upload, UserRound, Users, Wallet, X } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import VehicleServiceAdminReviewActions from './VehicleServiceAdminReviewActions';
import { useToast } from '@/hooks/use-toast';
import {
    extractStorageReference,
    loadStorageFileBlob,
    openAttachmentInNewTab,
} from '@/utils/attachmentPreview';
import { buildVehicleDetailPath } from '@/utils/assetNotificationRouting';
import { FineFormCard } from '@/app/HRM/Fine/components/FineFormCardShared';
import { parseVehicleServiceRemark } from './vehicleServiceUtils';
import VehicleCompanyPayPartySelect from './VehicleCompanyPayPartySelect';
import SearchableSelect from './SearchableSelect';
import VehicleHandoverAssessmentPhotoViewer from './VehicleHandoverAssessmentPhotoViewer';
import { numberInputNoScrollProps } from '../utils/vehicleNumberInput';
import { companyPayPartyLabel } from '../utils/vehicleInitiatePayValidation';
import {
    isOilServiceAssignmentPending,
} from '../utils/vehicleOilServiceAccess';
import { lockedServiceFieldAccess } from '../utils/vehicleServiceInitiateEditAccess';
import { hydrateServiceFormKeepingDraft } from '../utils/vehicleServiceFormDraft';
import {
    resolveFlowchartAdminEmployeeRef,
    resolveVehicleServiceAssignedOwnerId,
} from '../utils/vehicleServiceAssignedOwner';
import {
    buildBodyWorkDetailFormState,
    buildBodyWorkDetailSubmitBody,
    getBodyWorkDetailFormMissingFields,
    isBodyWorkDetailFormComplete,
    sumEmployeeLiabilityRows,
} from '../utils/vehicleBodyWorkDetailForm';
import {
    resolveShopServicePayAmounts,
    syncInitiateServicePayAmounts,
    resolveInitiateAbsolutePayAmounts,
    roundMoney2,
} from '../utils/vehicleShopHrReviewPay';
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

export default function VehicleBodyWorkDetailForm({
    asset,
    service,
    vehicleId,
    serviceId,
    onSaved,
    draftSubmitRef,
    onDraftStateChange,
    canEditAssignment = true,
    canAdmin = false,
    isFlowchartHr = false,
    isFlowchartAccounts = false,
    workflowStage = '',
    flowchartRows = [],
    liveHrReview = null,
    className = '',
    embedded = false,
}) {
    const { toast } = useToast();
    const sendRef = useRef(null);
    const photoInputRef = useRef(null);
    const [employees, setEmployees] = useState([]);
    const [companies, setCompanies] = useState([]);
    const [saving, setSaving] = useState(false);
    const [viewerOpen, setViewerOpen] = useState(false);
    const [viewerStartIndex, setViewerStartIndex] = useState(0);
    const [resolvedExistingPhotoSrc, setResolvedExistingPhotoSrc] = useState({});
    const [formData, setFormData] = useState(() =>
        buildBodyWorkDetailFormState(service, asset, { flowchartRows }),
    );
    const formHydratedRef = useRef(null);
    const formServiceKeyRef = useRef('');
    if (formHydratedRef.current == null) {
        formHydratedRef.current = formData;
        formServiceKeyRef.current = String(service?._id || '');
    }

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
        const next = buildBodyWorkDetailFormState(service, asset, { flowchartRows });
        setFormData((prev) => hydrateServiceFormKeepingDraft({
            prev,
            next,
            hydratedRef: formHydratedRef,
            serviceKey: service?._id,
            serviceKeyRef: formServiceKeyRef,
        }));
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

    const employeeOptions = employees.map((emp) => ({
        value: String(emp._id),
        label: `${emp.firstName || ''} ${emp.lastName || ''}`.trim() || emp.employeeId || 'Employee',
    }));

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
            .map((emp) => ({
                value: String(emp._id),
                label: `${emp.firstName || ''} ${emp.lastName || ''}`.trim() ||
                    emp.employeeId ||
                    'Employee',
            }));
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

    const canAddMoreQuotes = quoteItems.length < QUOTE_SLOTS.length;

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
                let added = 0;
                for (const { file, base64 } of loaded) {
                    const slot = QUOTE_SLOTS.find((s) => !isQuoteSlotFilled(next, s));
                    if (!slot) break;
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
                    added += 1;
                }
                if (added < loaded.length) {
                    queueMicrotask(() =>
                        toast({
                            title: 'Quote limit',
                            description: 'You can add up to 3 quotes.',
                        }),
                    );
                }
                return next;
            });
        });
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
                    bodyWorkImages: (() => {
                        const existingCount = (prev.existingBodyWorkImages || []).length;
                        const nextImages = prev.bodyWorkImages || [];
                        if (existingCount + nextImages.length >= 10) return nextImages;
                        return [
                            ...nextImages,
                            { name: file.name, data: base64, mimeType: file.type || 'image/jpeg' },
                        ];
                    })(),
                }));
            };
            reader.readAsDataURL(file);
        });
    };

    const removePhoto = (key) => {
        if (attachmentDisabled) return;
        if (String(key).startsWith('existing-')) {
            const index = Number(String(key).slice('existing-'.length));
            setFormData((prev) => ({
                ...prev,
                existingBodyWorkImages: (prev.existingBodyWorkImages || []).filter((_, idx) => idx !== index),
            }));
            return;
        }
        if (String(key).startsWith('new-')) {
            const index = Number(String(key).slice('new-'.length));
            setFormData((prev) => ({
                ...prev,
                bodyWorkImages: (prev.bodyWorkImages || []).filter((_, idx) => idx !== index),
            }));
        }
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
                const body = buildBodyWorkDetailSubmitBody(formData, {
                    keepPending: assignmentPending,
                });
                await axiosInstance.put(`/AssetItem/${vehicleId}/service/${serviceId}`, body);
                if (submitAfterSave) {
                    await axiosInstance.post(
                        `/AssetItem/${vehicleId}/service/${serviceId}/submit-request`,
                    );
                    toast({
                        title: 'Submitted for approval',
                        description:
                            'Body work assignment was sent. HR was emailed and will see this in the vehicle inbox bell.',
                    });
                    if (typeof onSaved === 'function') onSaved();
                } else {
                    toast({
                        title: assignmentPending ? 'Draft saved' : 'Initiate updated',
                        description: assignmentPending
                            ? 'Body work assignment draft saved.'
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

    const handleSaveDraft = async () => {
        if (!assignmentPending) {
            const blocking = getBodyWorkDetailFormMissingFields(formData, asset);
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

    const saveBeforeSend = async () => {
        if (!isBodyWorkDetailFormComplete(formData, asset)) {
            toast({
                variant: 'destructive',
                title: 'Admin review is incomplete',
                description: getBodyWorkDetailFormMissingFields(formData, asset).join(', ') || 'Complete the required fields.',
            });
            return false;
        }
        setSaving(true);
        try {
            const body = buildBodyWorkDetailSubmitBody(formData, { keepPending: assignmentPending });
            await axiosInstance.put(`/AssetItem/${vehicleId}/service/${serviceId}`, body);
            return true;
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Could not save',
                description: error.response?.data?.message || 'Try again.',
            });
            return false;
        } finally {
            setSaving(false);
        }
    };

    const canRequest =
        !saving && canEditAssignment && isBodyWorkDetailFormComplete(formData, asset);
    const missingFields = useMemo(
        () =>
            canEditInitiateFields ? getBodyWorkDetailFormMissingFields(formData, asset) : [],
        [asset, formData, canEditInitiateFields],
    );

    if (draftSubmitRef) {
        draftSubmitRef.current = canRequest ? () => sendRef.current?.() : null;
    }

    useEffect(() => {
        if (typeof onDraftStateChange !== 'function') return;
        onDraftStateChange({ canRequest, requesting: saving });
    }, [canRequest, onDraftStateChange, saving]);

    const filledQuotes = quoteItems;
    const quoteCardCount = QUOTE_SLOTS.length;
    const employeeRows =
        (formData.employeeLiabilityRows || []).length > 0
            ? formData.employeeLiabilityRows
            : [{ employeeId: '', paidAmount: '' }];
    const paymentOptions = [
        { id: 'person', label: 'Employee', icon: UserRound },
        { id: 'company', label: 'Company', icon: Building2 },
        { id: 'split', label: 'Employee & Company', icon: Users },
    ];
    const quoteAmountKeyForIndex = (index) =>
        index === 0 ? 'quotation1Amount' : index === 1 ? 'quotation2Amount' : index === 2 ? 'quotation3Amount' : '';

    const renderQuoteAmount = (amountKey) => (
        <div className="flex items-center gap-2 border-t border-slate-100 px-3 py-2">
            <span className="shrink-0 text-xs font-normal text-slate-500">Amount (AED)</span>
            <input
                className="min-w-0 flex-1 bg-transparent text-right text-sm font-semibold text-slate-900 outline-none disabled:cursor-not-allowed disabled:text-slate-500"
                type="number"
                min="0"
                step="0.01"
                value={amountKey ? (formData[amountKey] ?? '') : ''}
                onChange={(event) => amountKey && set(amountKey, event.target.value)}
                disabled={amountDisabled || !amountKey}
                placeholder="0"
                {...numberInputNoScrollProps}
            />
        </div>
    );

    async function downloadQuote(url, name) {
        try {
            const source = String(url || '');
            let href = source;
            if (source && !source.startsWith('data:') && !source.startsWith('blob:')) {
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

    const fieldClass = 'h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800 outline-none transition-colors focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500';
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
    const canAddPhoto = !attachmentDisabled && photoItems.length < 10;
    return (
        <>
            <div className={`flex w-full ${className}`.trim()}>
                <FineFormCard
                    bare={embedded}
                    title="Vehicle Admin Review"
                    subtitle=""
                    icon={ClipboardList}
                    iconBg="bg-blue-50"
                    iconColor="text-blue-600"
                    compact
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
                    {embedded && vehicleId ? (
                        <div className="mb-3 flex justify-end">
                            <Link
                                href={buildVehicleDetailPath(vehicleId, { tab: 'service' })}
                                className="shrink-0 rounded-lg border border-blue-200 px-3 py-1.5 text-xs font-medium text-blue-600 hover:bg-blue-50"
                            >
                                Service List
                            </Link>
                        </div>
                    ) : null}
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <span className="shrink-0 text-sm font-normal text-slate-600">Vehicle Assigned</span>
                        <div className="sm:max-w-md w-full">
                            <SearchableSelect
                                value={formData.vehicleOwnerEmployeeId || ''}
                                onChange={(nextId) => set('vehicleOwnerEmployeeId', nextId)}
                                disabled={fieldsDisabled}
                                placeholder="Select employee"
                                options={[
                                    ...(adminOfficerRef.id && !adminOfficerInEmployees
                                        ? [{ value: adminOfficerRef.id, label: adminOfficerRef.label }]
                                        : []),
                                    ...employeeOptions,
                                ]}
                            />
                        </div>
                    </div>

                    <div className="mt-5">
                        <div className="mb-2 flex items-center justify-between gap-3">
                            <h5 className="text-sm font-bold text-slate-900">Quotes (required)</h5>
                            <span className="text-xs font-normal text-slate-400">{filledQuotes.length} Added</span>
                        </div>
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                            {Array.from({ length: quoteCardCount }, (_, index) => {
                                const item = filledQuotes[index];
                                const active = !item && index === filledQuotes.length && !attachmentDisabled;
                                const amountKey = item
                                    ? (item.kind === 'attachment'
                                        ? 'quotation1Amount'
                                        : item.kind === 'quotation2'
                                          ? 'quotation2Amount'
                                          : item.kind === 'quotation3'
                                            ? 'quotation3Amount'
                                            : '')
                                    : quoteAmountKeyForIndex(index);
                                if (!item) {
                                    return (
                                        <div
                                            key={`quote-empty-${index}`}
                                            className={`overflow-hidden rounded-lg border ${
                                                active
                                                    ? 'border-blue-300 bg-white'
                                                    : 'border-slate-200 bg-slate-50'
                                            }`}
                                        >
                                            <label
                                                className={`flex items-center justify-between gap-2 px-3 py-2.5 ${
                                                    active ? 'cursor-pointer hover:bg-blue-50/50' : 'cursor-default'
                                                }`}
                                            >
                                                <span className={`truncate text-sm font-normal ${active ? 'text-slate-800' : 'text-slate-400'}`}>
                                                    Quotation {index + 1}
                                                </span>
                                                <Upload size={16} className={active ? 'text-blue-500' : 'text-slate-300'} />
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
                                            {renderQuoteAmount(amountKey)}
                                        </div>
                                    );
                                }
                                return (
                                    <div key={item.kind} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                                        <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                                            <p className="min-w-0 truncate text-sm font-normal text-slate-800">
                                                {item.fileName || `Quotation ${index + 1}`}
                                            </p>
                                            <div className="flex shrink-0 items-center gap-0.5">
                                                {item.existingUrl ? (
                                                    <>
                                                        <button
                                                            type="button"
                                                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-50 hover:text-slate-800"
                                                            aria-label="View quotation"
                                                            onClick={() => void openAttachmentInNewTab(item.existingUrl, { name: item.fileName || 'Quotation' })}
                                                        >
                                                            <Eye size={16} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-50 hover:text-slate-800"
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
                                                        className="ml-1 text-xs font-normal text-red-500 hover:text-red-600"
                                                        onClick={() => clearQuoteSlot(item.kind)}
                                                    >
                                                        Remove
                                                    </button>
                                                ) : null}
                                            </div>
                                        </div>
                                        {renderQuoteAmount(amountKey)}
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div>
                            <div className="mb-2 flex items-center gap-2">
                                <h5 className="text-sm font-bold text-slate-900">Rectification Area Photos</h5>
                                <span className="text-xs font-normal text-slate-400">{photoItems.length}/10 Photos</span>
                            </div>
                            <div className="flex flex-nowrap gap-2 overflow-x-auto overflow-y-hidden pb-1 pt-1.5 pr-1 [scrollbar-width:thin]">
                                {photoItems.map((photo) => (
                                    <div key={photo.key} className="relative h-16 w-16 shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => openPhotoViewer(photo.key)}
                                            className="h-16 w-16 overflow-hidden rounded-md border border-slate-200 bg-white"
                                        >
                                            <img src={photo.src} alt="" className="h-full w-full object-cover" />
                                        </button>
                                        {!attachmentDisabled ? (
                                            <button
                                                type="button"
                                                onClick={() => removePhoto(photo.key)}
                                                className="absolute -right-1 -top-1 rounded-full bg-white p-0.5 text-gray-400 shadow-sm ring-1 ring-gray-200 hover:bg-red-50 hover:text-red-600"
                                                title="Remove"
                                                aria-label="Remove photo"
                                            >
                                                <X size={11} />
                                            </button>
                                        ) : null}
                                    </div>
                                ))}
                                {canAddPhoto ? (
                                    <button
                                        type="button"
                                        onClick={() => photoInputRef.current?.click()}
                                        className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md border border-blue-200 bg-blue-50 text-blue-500 hover:bg-blue-100"
                                        aria-label="Upload rectification photo"
                                    >
                                        <Plus size={18} />
                                    </button>
                                ) : null}
                            </div>
                            <input
                                ref={photoInputRef}
                                type="file"
                                multiple
                                accept={ERP_JPEG_ACCEPT}
                                className="hidden"
                                disabled={attachmentDisabled}
                                onChange={(event) => {
                                    appendPhotos(event.target.files);
                                    event.target.value = '';
                                }}
                            />
                        </div>
                        <label className="block text-sm font-normal text-slate-600">
                            Description (optional)
                            <textarea
                                className={`${fieldClass} mt-1.5 h-auto min-h-[72px] resize-y py-2`}
                                value={formData.serviceIssue || ''}
                                onChange={(e) => set('serviceIssue', e.target.value)}
                                disabled={fieldsDisabled}
                                placeholder="Optional notes"
                                rows={3}
                            />
                        </label>
                    </div>

                    <div className="mt-5 space-y-4 rounded-xl border border-slate-200 bg-white p-4">
                        <h5 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                            <Wallet size={16} className="text-blue-500" />
                            Payment Details
                        </h5>

                        <div className="flex flex-col gap-2 md:flex-row md:items-center">
                            <p className="shrink-0 text-sm font-normal text-slate-600">Payment By</p>
                            <div className="grid min-w-0 flex-1 grid-cols-1 overflow-hidden rounded-lg border border-slate-200 sm:grid-cols-3">
                                {paymentOptions.map((opt, index) => {
                                    const selected = (paymentByMode || 'company') === opt.id;
                                    const Icon = opt.icon;
                                    return (
                                        <button
                                            key={opt.id}
                                            type="button"
                                            disabled={fieldsDisabled}
                                            onClick={() => setPaymentByMode(opt.id)}
                                            className={`flex h-10 items-center justify-center gap-2 text-sm font-normal transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                                                index > 0 ? 'border-t border-slate-200 sm:border-l sm:border-t-0' : ''
                                            } ${
                                                selected
                                                    ? 'bg-blue-50 text-blue-600 ring-1 ring-inset ring-blue-500'
                                                    : 'bg-white text-slate-500 hover:bg-slate-50'
                                            }`}
                                        >
                                            <Icon size={16} className={selected ? 'text-blue-600' : 'text-slate-400'} />
                                            {opt.label}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className={`grid grid-cols-1 gap-4 ${showCompanyFields && showEmployeeFields ? 'md:grid-cols-2' : ''}`}>
                            {showCompanyFields ? (
                                <label className="block text-sm font-normal text-slate-600">
                                    Company Name <span className="text-red-500">*</span>
                                    <div className="mt-1.5">
                                        <VehicleCompanyPayPartySelect
                                            companies={companies}
                                            value={formData.companyPayPartyId || ''}
                                            disabled={fieldsDisabled}
                                            error={companyPartyError}
                                            className={`${fieldClass} ${companyPartyError ? 'border-amber-400 text-amber-700' : ''}`}
                                            onChange={({ companyPayPartyId, companyPayPartyName }) =>
                                                setFormData((prev) => ({
                                                    ...prev,
                                                    companyPayPartyId,
                                                    companyPayPartyName,
                                                }))
                                            }
                                        />
                                    </div>
                                </label>
                            ) : null}

                            {showEmployeeFields ? (
                                <div className="space-y-3">
                                    {employeeRows.map((row, index) => {
                                        const isLast = index === employeeRows.length - 1;
                                        return (
                                            <label key={`emp-pay-${index}`} className="block text-sm font-normal text-slate-600">
                                                Employee Name <span className="text-red-500">*</span>
                                                <div className="mt-1.5 flex items-center gap-2">
                                                    <SearchableSelect
                                                        value={row.employeeId || ''}
                                                        onChange={(nextId) => updateEmployeeRow(index, 'employeeId', nextId)}
                                                        disabled={fieldsDisabled}
                                                        placeholder="Select employee"
                                                        options={employeeOptionsForRow(index)}
                                                    />
                                                    {!fieldsDisabled && employeeRows.length > 1 ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => removeEmployeeRow(index)}
                                                            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-lg text-red-500 hover:bg-red-50"
                                                            title="Remove"
                                                        >
                                                            ×
                                                        </button>
                                                    ) : null}
                                                    {!fieldsDisabled && isLast ? (
                                                        <button
                                                            type="button"
                                                            onClick={addEmployeeRow}
                                                            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-white text-blue-500 hover:bg-blue-50"
                                                            aria-label="Add employee"
                                                        >
                                                            <Plus size={16} />
                                                        </button>
                                                    ) : null}
                                                </div>
                                            </label>
                                        );
                                    })}
                                </div>
                            ) : null}
                        </div>

                        {companyPartyError ? (
                            <p className="text-xs font-semibold text-amber-700">Select company under Company payment</p>
                        ) : null}
                    </div>

                    {canEditInitiateFields && missingFields.length > 0 ? (
                        <p className="mt-4 rounded-lg border border-orange-100 bg-orange-50 px-3 py-2 text-xs font-normal text-orange-700">
                            Still required: {missingFields.join(', ')}
                        </p>
                    ) : null}

                    <VehicleServiceAdminReviewActions
                        vehicleId={vehicleId}
                        serviceId={serviceId}
                        asset={asset}
                        service={service}
                        workflowStage={workflowStage}
                        canAdmin={canAdmin}
                        canEdit={canEditAssignment}
                        pending={assignmentPending}
                        formComplete={isBodyWorkDetailFormComplete(formData, asset)}
                        busy={saving}
                        serviceType="Body Work"
                        submitMode="shop"
                        sendRef={sendRef}
                        onSaveDraft={() => void handleSaveDraft()}
                        onBeforeSend={saveBeforeSend}
                        onUpdated={onSaved}
                        showOverrideSave={showOverrideSave && !canEditInitiateFields}
                        onOverrideSave={() => void persistForm({ submitAfterSave: false })}
                    />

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
