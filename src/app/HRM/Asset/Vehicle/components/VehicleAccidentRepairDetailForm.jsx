'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Building2, ClipboardList, Download, Eye, Loader2, Plus, Upload, UserRound, Users, Wallet } from 'lucide-react';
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
import { DatePicker } from '@/components/ui/date-picker';
import VehicleAccidentRepairFormFieldCell from './VehicleAccidentRepairFormFieldCell';
import VehicleCarDrivenBySelect from './VehicleCarDrivenBySelect';
import SearchableEmployeeSelect from './SearchableEmployeeSelect';
import VehicleCompanyPayPartySelect from './VehicleCompanyPayPartySelect';
import VehicleHandoverAssessmentPhotoViewer from './VehicleHandoverAssessmentPhotoViewer';
import { numberInputNoScrollProps } from '../utils/vehicleNumberInput';
import { companyPayPartyLabel } from '../utils/vehicleInitiatePayValidation';
import { parseVehicleServiceRemark } from './vehicleServiceUtils';
import { useDrivingLicenseHolders } from '@/hooks/useDrivingLicenseHolders';
import {
    isOilServiceAssignmentPending,
} from '../utils/vehicleOilServiceAccess';
import { lockedServiceFieldAccess } from '../utils/vehicleServiceInitiateEditAccess';
import { resolveVehicleServiceAssignedOwnerId } from '../utils/vehicleServiceAssignedOwner';
import {
    buildAccidentRepairDetailFormState,
    buildAccidentRepairDetailSubmitBody,
    getAccidentRepairDetailFormMissingFields,
    isAccidentRepairDetailFormComplete,
    validateAccidentRepairDetailForm,
    applyAccidentOtherPartyAmountReset,
    accidentRepairPayPatchFromFines,
    accidentRepairPayPatchUnchanged,
    sumOtherFineRows,
} from '../utils/vehicleAccidentRepairDetailForm';
import { resolveShopServicePayAmounts } from '../utils/vehicleShopHrReviewPay';
import {
    ACCIDENT_REPAIR_DETAIL_GRID_LAYOUT,
    tireAccent,
} from '../utils/vehicleAccidentRepairDetailUi';

const fieldClass = 'h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800 outline-none transition-colors focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500';
import { applyCarDrivenBySelection } from '../utils/vehicleCarDrivenBySelect';
import {
    ERP_JPEG_ACCEPT,
    ERP_PDF_ACCEPT,
    filterErpUploadFiles,
    validateErpJpegFile,
    validateErpPdfFile,
} from '@/utils/uploadFileTypes';
const GARAGE_QUOTE_SLOTS = [
    {
        key: 'q1',
        label: 'Quote 1',
        kind: 'garageQuote1',
        name: 'garageQuote1Name',
        existing: 'existingGarageQuote1Url',
        amount: 'garageQuote1Amount',
        base64: 'garageQuote1Base64',
        mime: 'garageQuote1Mime',
    },
    {
        key: 'q2',
        label: 'Quote 2',
        kind: 'garageQuote2',
        name: 'garageQuote2Name',
        existing: 'existingGarageQuote2Url',
        amount: 'garageQuote2Amount',
        base64: 'garageQuote2Base64',
        mime: 'garageQuote2Mime',
    },
    {
        key: 'q3',
        label: 'Quote 3',
        kind: 'garageQuote3',
        name: 'garageQuote3Name',
        existing: 'existingGarageQuote3Url',
        amount: 'garageQuote3Amount',
        base64: 'garageQuote3Base64',
        mime: 'garageQuote3Mime',
    },
];

function countAddedGarageQuotes(data = {}) {
    return GARAGE_QUOTE_SLOTS.filter((slot) => (
        String(data[slot.name] || '').trim() || String(data[slot.existing] || '').trim()
    )).length;
}

const ASSET_CONTROLLER_VALUE = '__asset_controller__';
const PDF_ATTACHMENT_KINDS = new Set(['attachment', 'quotation2', 'quotation3']);
const JPEG_ATTACHMENT_KINDS = new Set(['tireCondition']);
const GARAGE_QUOTE_KIND_FIELDS = {
    garageQuote1: {
        name: 'garageQuote1Name',
        base64: 'garageQuote1Base64',
        mime: 'garageQuote1Mime',
        existing: 'existingGarageQuote1Url',
        amount: 'garageQuote1Amount',
    },
    garageQuote2: {
        name: 'garageQuote2Name',
        base64: 'garageQuote2Base64',
        mime: 'garageQuote2Mime',
        existing: 'existingGarageQuote2Url',
        amount: 'garageQuote2Amount',
    },
    garageQuote3: {
        name: 'garageQuote3Name',
        base64: 'garageQuote3Base64',
        mime: 'garageQuote3Mime',
        existing: 'existingGarageQuote3Url',
        amount: 'garageQuote3Amount',
    },
};

function formatShortDate(isoOrDate) {
    if (!isoOrDate) return '—';
    const d = new Date(isoOrDate);
    if (Number.isNaN(d.getTime())) return '—';
    return `${d.getDate()}/${d.getMonth() + 1}/${String(d.getFullYear()).slice(-2)}`;
}

function directAccidentImageSrc(img) {
    const url = String(img?.url || img?.data || '').trim();
    if (!url) return '';
    // Only inline/blob URLs in <img>. Wasabi signed URLs fail on many office networks (DNS).
    if (url.startsWith('data:') || url.startsWith('blob:')) return url;
    return '';
}

function AccidentPartyToggle({ value, onChange, disabled }) {
    const options = [
        { id: 'self', label: 'Self', icon: UserRound },
        { id: 'thirdParty', label: 'Other Party Damage', icon: AlertTriangle },
    ];
    return (
        <div className="grid grid-cols-2 gap-2">
            {options.map((opt) => {
                const selected = value === opt.id;
                const Icon = opt.icon;
                return (
                    <button
                        key={opt.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => onChange(opt.id)}
                        className={`flex h-10 items-center justify-center gap-2 rounded-md border px-2 text-sm font-normal transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                            selected
                                ? 'border-blue-500 bg-blue-50 text-blue-600'
                                : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'
                        }`}
                    >
                        <Icon size={16} />
                        {opt.label}
                    </button>
                );
            })}
        </div>
    );
}

function AutoFillField({ value, placeholder = 'Auto Fill' }) {
    const display = value != null && String(value).trim() !== '' ? String(value) : '';
    return (
        <input
            type="text"
            readOnly
            value={display}
            placeholder={placeholder}
            className={`${fieldClass} placeholder:text-slate-400`}
        />
    );
}

export default function VehicleAccidentRepairDetailForm({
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
        buildAccidentRepairDetailFormState(service, asset, { flowchartRows }),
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
        const next = buildAccidentRepairDetailFormState(service, asset, { flowchartRows });
        setFormData(next);
    }, [service?._id, service?.updatedAt, service?.remark, asset, flowchartRows]);

    useEffect(() => {
        if (!assignmentPending) return;
        const saved = String(remark.vehicleOwnerEmployeeId || '').trim();
        if (saved && saved !== ASSET_CONTROLLER_VALUE) return;
        const nextId = resolveVehicleServiceAssignedOwnerId(asset, flowchartRows, '');
        if (!nextId) return;
        setFormData((prev) => {
            const cur = String(prev.vehicleOwnerEmployeeId || '').trim();
            if (cur && cur !== ASSET_CONTROLLER_VALUE) return prev;
            return { ...prev, vehicleOwnerEmployeeId: nextId };
        });
    }, [assignmentPending, asset, flowchartRows, remark.vehicleOwnerEmployeeId]);

    useEffect(() => {
        const existing = formData.existingAccidentImages || [];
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
                const direct = directAccidentImageSrc(img);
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
    }, [formData.existingAccidentImages]);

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

    useEffect(() => {
        if (!asset?.documents) return;
        const insDocs = asset.documents.filter((d) => d.type === 'Insurance');
        if (!insDocs.length) return;
        insDocs.sort((a, b) => new Date(b.issueDate || b.createdAt) - new Date(a.issueDate || a.createdAt));
        const doc = insDocs[0];
        let parsed = {};
        try {
            parsed = doc.description ? JSON.parse(doc.description) : {};
        } catch {
            parsed = {};
        }
        setFormData((prev) => {
            const next = { ...prev };
            if (!prev.insuranceCompany) next.insuranceCompany = parsed.company || doc.issueAuthority || '';
            if (!prev.policyNumber) next.policyNumber = parsed.policy || '';
            if (!prev.insuranceExpiryDate && doc.expiryDate) {
                next.insuranceExpiryDate = new Date(doc.expiryDate).toISOString().slice(0, 10);
            }
            if (
                prev.accidentOwnerType !== 'thirdParty' &&
                prev.insuranceFineAmount === '' &&
                parsed.excessCharge != null
            ) {
                next.insuranceFineAmount = String(parsed.excessCharge);
            }
            return next;
        });
    }, [asset?._id, asset?.documents, formData.accidentOwnerType]);

    const set = useCallback((key, value) => {
        setFormData((prev) => ({ ...prev, [key]: value }));
    }, []);

    const setAccidentOwnerType = useCallback((nextType) => {
        setFormData((prev) => {
            if (prev.accidentOwnerType === nextType) return prev;
            if (nextType === 'thirdParty') {
                return applyAccidentOtherPartyAmountReset({ ...prev, accidentOwnerType: nextType });
            }
            return { ...prev, accidentOwnerType: nextType };
        });
    }, []);

    const isSelfParty = formData.accidentOwnerType !== 'thirdParty';
    const insuranceExcess = isSelfParty ? Number(formData.insuranceFineAmount || 0) : 0;
    const policeFine = Number(formData.policeFineAmount || 0);
    const otherFine = sumOtherFineRows(formData.otherFineRows);
    const totalFines = insuranceExcess + policeFine + otherFine;

    const setPaymentByMode = useCallback(
        (mode) => {
            setFormData((prev) => {
                const withMode = {
                    ...prev,
                    paymentByMode: mode,
                    companyPayPercent: mode === 'company' ? '100' : mode === 'person' ? '0' : '50',
                    employeePayPercent: mode === 'person' ? '100' : mode === 'company' ? '0' : '50',
                };
                return {
                    ...withMode,
                    ...accidentRepairPayPatchFromFines(withMode, totalFines),
                };
            });
        },
        [totalFines],
    );

    useEffect(() => {
        const liveAmt = Number(liveHrReview?.approvedAmount);
        const otherParty = formData.accidentOwnerType === 'thirdParty';
        if (!otherParty && Number.isFinite(liveAmt) && liveAmt > 0) return;
        setFormData((prev) => {
            const patch = accidentRepairPayPatchFromFines(prev, totalFines);
            if (accidentRepairPayPatchUnchanged(prev, patch)) return prev;
            return { ...prev, ...patch };
        });
    }, [formData.accidentOwnerType, formData.paymentByMode, liveHrReview?.approvedAmount, totalFines]);

    // Mirror live HR Approval edits into Initiate Service (mode, amounts, employees).
    useEffect(() => {
        if (!liveHrReview) return;
        if (formData.accidentOwnerType === 'thirdParty') return;
        const modeRaw = String(liveHrReview.paymentByMode || '').toLowerCase();
        const mode =
            modeRaw === 'person' || modeRaw === 'company' || modeRaw === 'split' ? modeRaw : '';
        const approvedNum = Number(liveHrReview.approvedAmount);
        const companyNum =
            liveHrReview.companyPay != null && liveHrReview.companyPay !== ''
                ? Number(liveHrReview.companyPay) || 0
                : null;
        const employeeNum =
            liveHrReview.employeePay != null && liveHrReview.employeePay !== ''
                ? Number(liveHrReview.employeePay) || 0
                : null;
        const hasAmount =
            (Number.isFinite(approvedNum) && approvedNum > 0) ||
            companyNum != null ||
            employeeNum != null;
        const liveRows = Array.isArray(liveHrReview.employeeRows)
            ? liveHrReview.employeeRows.map((row) => ({
                  employeeId: String(row?.employeeId || ''),
                  paidAmount: row?.paidAmount != null ? String(row.paidAmount) : '',
              }))
            : null;
        if (!mode && !hasAmount && !liveRows) return;

        setFormData((prev) => {
            const companyPay = companyNum != null ? companyNum : 0;
            const employeePay = employeeNum != null ? employeeNum : 0;
            const base =
                Number.isFinite(approvedNum) && approvedNum > 0
                    ? approvedNum
                    : companyPay + employeePay > 0
                      ? companyPay + employeePay
                      : Number(prev.estimatedCost) || 0;
            const nextMode = mode || prev.paymentByMode || '';
            let companyPayPercent = prev.companyPayPercent;
            let employeePayPercent = prev.employeePayPercent;
            if (nextMode === 'company') {
                companyPayPercent = '100';
                employeePayPercent = '0';
            } else if (nextMode === 'person') {
                companyPayPercent = '0';
                employeePayPercent = '100';
            } else if (nextMode === 'split' && base > 0) {
                const pct = Math.round((companyPay / base) * 100);
                companyPayPercent = String(Math.min(100, Math.max(0, pct)));
                employeePayPercent = String(Math.max(0, 100 - Number(companyPayPercent)));
            }

            const nextRows = liveRows
                ? liveRows.length
                    ? liveRows
                    : prev.employeeLiabilityRows
                : prev.employeeLiabilityRows;

            const next = {
                ...prev,
                ...(nextMode ? { paymentByMode: nextMode } : {}),
                ...(base > 0 ? { estimatedCost: String(base) } : {}),
                companyPayPercent,
                employeePayPercent,
                employeeLiabilityRows: nextRows,
            };

            const sameRows =
                JSON.stringify(next.employeeLiabilityRows || []) ===
                JSON.stringify(prev.employeeLiabilityRows || []);
            if (
                next.paymentByMode === prev.paymentByMode &&
                next.estimatedCost === prev.estimatedCost &&
                next.companyPayPercent === prev.companyPayPercent &&
                next.employeePayPercent === prev.employeePayPercent &&
                sameRows
            ) {
                return prev;
            }
            return next;
        });
    }, [
        formData.accidentOwnerType,
        liveHrReview?.approvedAmount,
        liveHrReview?.companyPay,
        liveHrReview?.employeePay,
        liveHrReview?.paymentByMode,
        // Serialize rows so employee edits from HR update Initiate without object-identity traps.
        Array.isArray(liveHrReview?.employeeRows)
            ? liveHrReview.employeeRows
                  .map((row) => `${row?.employeeId || ''}:${row?.paidAmount ?? ''}`)
                  .join('|')
            : '',
    ]);

    const estimatedCost = Number(formData.estimatedCost || 0) || totalFines || 0;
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
    const paymentByMode = formData.paymentByMode || resolvedPayAmounts.paymentByMode || '';
    const showCompanyPay = paymentByMode && paymentByMode !== 'person';
    const companyPartyError =
        showCompanyPay &&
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

    const applyEmployeeRowsToPayTotals = useCallback((prev, rows) => {
        return { ...prev, employeeLiabilityRows: rows };
    }, []);

    const updateEmployeeRow = useCallback((index, key, value) => {
        setFormData((prev) => {
            const rows = [...(prev.employeeLiabilityRows || [])];
            rows[index] = { ...rows[index], [key]: value };
            return { ...prev, employeeLiabilityRows: rows };
        });
    }, []);

    const addEmployeeRow = useCallback(() => {
        setFormData((prev) => {
            const nextRows = [...(prev.employeeLiabilityRows || []), { employeeId: '', paidAmount: '' }];
            return { ...prev, employeeLiabilityRows: nextRows };
        });
    }, []);

    const removeEmployeeRow = useCallback((index) => {
        setFormData((prev) => {
            const rows = [...(prev.employeeLiabilityRows || [])];
            if (rows.length <= 1) {
                return applyEmployeeRowsToPayTotals(prev, [{ employeeId: '', paidAmount: '' }]);
            }
            rows.splice(index, 1);
            return applyEmployeeRowsToPayTotals(prev, rows);
        });
    }, [applyEmployeeRowsToPayTotals]);

    const handleFileChange = useCallback(
        (e, kind = 'attachment') => {
            const file = e.target.files?.[0];
            if (!file) return;

            if (PDF_ATTACHMENT_KINDS.has(kind)) {
                const check = validateErpPdfFile(file);
                if (!check.ok) {
                    toast({
                        variant: 'destructive',
                        title: 'Invalid file',
                        description: check.message,
                    });
                    if (e.target) e.target.value = '';
                    return;
                }
            } else if (JPEG_ATTACHMENT_KINDS.has(kind)) {
                const check = validateErpJpegFile(file);
                if (!check.ok) {
                    toast({
                        variant: 'destructive',
                        title: 'Invalid file',
                        description: check.message,
                    });
                    if (e.target) e.target.value = '';
                    return;
                }
            }

            const reader = new FileReader();
            reader.onloadend = () => {
                const base64 = String(reader.result || '').split(',')[1] || '';
                if (kind === 'quotation2') {
                    setFormData((prev) => ({
                        ...prev,
                        quotation2Name: file.name,
                        quotation2Base64: base64,
                        quotation2Mime: file.type || 'application/pdf',
                        existingQuotation2Url: '',
                    }));
                } else if (kind === 'quotation3') {
                    setFormData((prev) => ({
                        ...prev,
                        quotation3Name: file.name,
                        quotation3Base64: base64,
                        quotation3Mime: file.type || 'application/pdf',
                        existingQuotation3Url: '',
                    }));
                } else if (kind === 'tireCondition') {
                    setFormData((prev) => ({
                        ...prev,
                        tireConditionName: file.name,
                        tireConditionBase64: base64,
                        tireConditionMime: file.type || 'application/pdf',
                        existingTireConditionUrl: '',
                    }));
                } else {
                    setFormData((prev) => ({
                        ...prev,
                        attachmentName: file.name,
                        attachmentBase64: base64,
                        attachmentMime: file.type || 'application/pdf',
                        existingAttachmentUrl: '',
                        remarkAttachmentName: '',
                    }));
                }
            };
            reader.readAsDataURL(file);
        },
        [toast],
    );

    const handleGarageQuoteFile = useCallback(
        (kind, file) => {
            if (!file) return;
            const fields = GARAGE_QUOTE_KIND_FIELDS[kind];
            if (!fields) return;
            const check = validateErpPdfFile(file);
            if (!check.ok) {
                toast({
                    variant: 'destructive',
                    title: 'Invalid file',
                    description: check.message,
                });
                return;
            }
            const reader = new FileReader();
            reader.onloadend = () => {
                const base64 = String(reader.result || '').split(',')[1] || '';
                setFormData((prev) => ({
                    ...prev,
                    [fields.name]: file.name,
                    [fields.base64]: base64,
                    [fields.mime]: file.type || 'application/pdf',
                    [fields.existing]: '',
                }));
            };
            reader.readAsDataURL(file);
        },
        [toast],
    );

    const appendAccidentImagesFromFiles = useCallback(
        (fileList) => {
            const { accepted, firstError } = filterErpUploadFiles(fileList, {
                allowPdf: false,
                allowJpeg: true,
            });
            if (firstError) {
                toast({
                    variant: 'destructive',
                    title: 'Invalid file',
                    description: firstError,
                });
            }
            accepted.forEach((file) => {
                const reader = new FileReader();
                reader.onloadend = () => {
                    const base64 = String(reader.result || '').split(',')[1] || '';
                    if (!base64) return;
                    setFormData((prev) => {
                        const existingCount = (prev.existingAccidentImages || []).length;
                        const nextImages = [...(prev.accidentImages || [])];
                        if (existingCount + nextImages.length >= 10) return prev;
                        nextImages.push({ name: file.name, data: base64, mimeType: file.type || 'image/jpeg' });
                        return { ...prev, accidentImages: nextImages };
                    });
                };
                reader.readAsDataURL(file);
            });
        },
        [toast],
    );

    const photoGalleryItems = useMemo(() => {
        const items = [];
        (formData.existingAccidentImages || []).forEach((img, idx) => {
            const thumb =
                resolvedExistingPhotoSrc[`existing-${idx}`] || directAccidentImageSrc(img);
            const dataUrl = thumb?.startsWith('data:') ? thumb : '';
            // Pass storage photo (not blob:) so the shared handover viewer can proxy-load it.
            const photo = dataUrl || img;
            if (!photo && !thumb) return;
            items.push({
                key: `existing-${idx}`,
                label: `Accident photo ${items.length + 1}`,
                photo,
                ...(dataUrl ? { url: dataUrl } : {}),
            });
        });
        (formData.accidentImages || []).forEach((img, idx) => {
            const url = img?.data
                ? `data:${img.mimeType || 'image/jpeg'};base64,${img.data}`
                : '';
            if (!url) return;
            items.push({
                key: `new-${idx}`,
                label: `Accident photo ${items.length + 1}`,
                photo: url,
                url,
            });
        });
        return items;
    }, [formData.existingAccidentImages, formData.accidentImages, resolvedExistingPhotoSrc]);

    const openPhotoViewer = useCallback(
        (key) => {
            const index = photoGalleryItems.findIndex((item) => item.key === key);
            if (index < 0) return;
            setViewerStartIndex(index);
            setViewerOpen(true);
        },
        [photoGalleryItems],
    );

    const errors = useMemo(() => {
        if (!assignmentPending || !canEditAssignment) return {};
        return validateAccidentRepairDetailForm(formData, asset);
    }, [asset, assignmentPending, canEditAssignment, formData]);

    const persistForm = useCallback(
        async ({ submitAfterSave = false } = {}) => {
            if (!vehicleId || !serviceId) return false;
            setSaving(true);
            try {
                const body = buildAccidentRepairDetailSubmitBody(formData, {
                    keepPending: assignmentPending && !submitAfterSave,
                });
                await axiosInstance.put(`/AssetItem/${vehicleId}/service/${serviceId}`, body);
                if (submitAfterSave) {
                    await axiosInstance.post(
                        `/AssetItem/${vehicleId}/service/${serviceId}/submit-request`,
                    );
                    toast({
                        title: 'Submitted',
                        description:
                            'Vehicle Accident Form was sent. Admin Officer was emailed to complete Garage / Service Details.',
                    });
                } else {
                    toast({
                        title: assignmentPending ? 'Draft saved' : 'Initiate updated',
                        description: assignmentPending
                            ? 'Accident repair assignment draft saved.'
                            : 'Payment and initiate details were saved.',
                    });
                }
                if (typeof onSaved === 'function') onSaved();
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
            const blocking = getAccidentRepairDetailFormMissingFields(formData, asset);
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
        if (!isAccidentRepairDetailFormComplete(formData, asset)) {
            toast({
                variant: 'destructive',
                title: 'Admin review is incomplete',
                description: getAccidentRepairDetailFormMissingFields(formData, asset).join(', ') || 'Complete the required fields.',
            });
            return false;
        }
        setSaving(true);
        try {
            const body = buildAccidentRepairDetailSubmitBody(formData, { keepPending: assignmentPending });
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
        !saving && canEditAssignment && isAccidentRepairDetailFormComplete(formData, asset);
    const missingFields = useMemo(
        () =>
            canEditInitiateFields ? getAccidentRepairDetailFormMissingFields(formData, asset) : [],
        [asset, formData, canEditInitiateFields],
    );

    if (draftSubmitRef) {
        draftSubmitRef.current = canRequest ? () => sendRef.current?.() : null;
    }

    useEffect(() => {
        if (typeof onDraftStateChange !== 'function') return;
        onDraftStateChange({ canRequest, requesting: saving });
    }, [canRequest, onDraftStateChange, saving]);

    const UploadField = ({ label, kind, fileName, existingUrl }) => {
        const filled = !!(fileName || existingUrl);
        return (
            <div className={`flex min-h-[64px] items-center gap-3 rounded-md border px-3 py-3 ${filled ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50'}`}>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-blue-50 text-blue-500">
                    <Upload size={16} />
                </span>
                <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-medium text-slate-700">{fileName || label}</p>
                <div className="mt-1 flex items-center gap-2">
                    {existingUrl ? (
                        <>
                            <button
                                type="button"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-white hover:text-slate-800"
                                aria-label={`View ${label}`}
                                onClick={() => void openAttachmentInNewTab(existingUrl, { name: fileName || label })}
                            >
                                <Eye size={16} />
                            </button>
                            <button
                                type="button"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-white hover:text-slate-800"
                                aria-label={`Download ${label}`}
                                onClick={() => void downloadStoredFile(existingUrl, fileName || label)}
                            >
                                <Download size={16} />
                            </button>
                        </>
                    ) : null}
                    {!attachmentDisabled ? (
                        <label className="inline-flex cursor-pointer items-center gap-1 text-xs font-normal text-blue-600 hover:text-blue-700">
                            <Upload size={14} />
                            {filled ? 'Change' : 'Upload'}
                            <input
                                type="file"
                                className="sr-only"
                                accept={kind === 'tireCondition' ? ERP_JPEG_ACCEPT : ERP_PDF_ACCEPT}
                                disabled={attachmentDisabled}
                                onChange={(e) => {
                                    handleFileChange(e, kind);
                                    e.target.value = '';
                                }}
                            />
                        </label>
                    ) : null}
                </div>
                </div>
            </div>
        );
    };

    const GarageQuoteUpload = ({ label, kind, fileName, existingUrl }) => {
        const hasQuote = !!(fileName || existingUrl);
        return (
            <div>
                <p className="mb-1.5 text-sm font-normal text-slate-600">{label}</p>
            <div className={`flex min-h-[72px] flex-col items-center justify-center rounded-md border px-3 py-3 text-center ${hasQuote ? 'border-slate-200 bg-white' : 'border-blue-200 bg-blue-50/40'}`}>
                {hasQuote ? <p className="mb-1 break-words text-sm font-medium text-slate-700">{fileName || 'Quotation uploaded'}</p> : null}
                <div className="flex items-center justify-center gap-2">
                    {existingUrl ? (
                        <>
                            <button
                                type="button"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-white hover:text-slate-800"
                                aria-label={`View ${label}`}
                                onClick={() => void openAttachmentInNewTab(existingUrl, { name: fileName || label })}
                            >
                                <Eye size={16} />
                            </button>
                            <button
                                type="button"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-white hover:text-slate-800"
                                aria-label={`Download ${label}`}
                                onClick={() => void downloadStoredFile(existingUrl, fileName || label)}
                            >
                                <Download size={16} />
                            </button>
                        </>
                    ) : null}
                    {!attachmentDisabled ? (
                        <label className="inline-flex cursor-pointer items-center gap-1 text-xs font-normal text-blue-600 hover:text-blue-700">
                            <Upload size={14} />
                            {hasQuote ? 'Change' : 'Upload'}
                            <input
                                type="file"
                                className="sr-only"
                                accept={ERP_PDF_ACCEPT}
                                disabled={attachmentDisabled}
                                onChange={(e) => {
                                    handleGarageQuoteFile(kind, e.target.files?.[0]);
                                    e.target.value = '';
                                }}
                            />
                        </label>
                    ) : null}
                </div>
            </div>
            </div>
        );
    };

    async function downloadStoredFile(url, name) {
        try {
            const source = String(url || '');
            let href = source;
            if (source && !source.startsWith('data:') && !source.startsWith('blob:')) {
                const blob = await loadStorageFileBlob(source);
                href = URL.createObjectURL(blob);
            }
            const link = document.createElement('a');
            link.href = href;
            link.download = name || 'document';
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

    const { fieldMinHeightPx, gapClass } = ACCIDENT_REPAIR_DETAIL_GRID_LAYOUT;
    const accent = tireAccent;
    const accidentPhotoItems = [
        ...(formData.existingAccidentImages || []).map((img, index) => {
            const src = resolvedExistingPhotoSrc[`existing-${index}`] || directAccidentImageSrc(img);
            return src ? { key: `existing-${index}`, src } : null;
        }),
        ...(formData.accidentImages || []).map((img, index) => {
            const src = img?.data ? `data:${img.mimeType || 'image/jpeg'};base64,${img.data}` : '';
            return src ? { key: `new-${index}`, src } : null;
        }),
    ].filter(Boolean);
    const canAddAccidentPhoto = !attachmentDisabled && accidentPhotoItems.length < 10;
    const quotesAdded = countAddedGarageQuotes(formData);

    return (
        <>
            <div className={`flex w-full ${className}`.trim()}>
                <FineFormCard
                    title="Vehicle Admin Review"
                    subtitle="Accident Repair"
                    icon={ClipboardList}
                    iconBg="bg-blue-50"
                    iconColor="text-blue-600"
                    className={`w-full ${canEditInitiateFields ? '' : 'opacity-[0.97]'}`}
                    headerAction={
                        vehicleId ? (
                            <Link
                                href={buildVehicleDetailPath(vehicleId, { tab: 'service' })}
                                className="shrink-0 rounded-lg border border-blue-200 px-3 py-1.5 text-xs font-medium text-blue-600 hover:bg-blue-50"
                            >
                                Service List
                            </Link>
                        ) : null
                    }
                >
                    <div className={`flex flex-col ${gapClass}`}>
                    <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 ${gapClass}`}>
                        <VehicleAccidentRepairFormFieldCell
                            label="Accident Date"
                            accentClass={accent(0)}
                            minHeightPx={fieldMinHeightPx}
                        >
                            <DatePicker
                                value={formData.accidentDate}
                                onChange={(v) => set('accidentDate', v || '')}
                                placeholder="Select date"
                                disabled={fieldsDisabled}
                                className={fieldClass}
                            />
                            {errors.accidentDate ? (
                                <p className="text-[calc(10px*var(--erp-ui))] text-red-500 font-bold mt-1">{errors.accidentDate}</p>
                            ) : null}
                        </VehicleAccidentRepairFormFieldCell>

                        <VehicleAccidentRepairFormFieldCell
                            label="Accident Time"
                            accentClass={accent(1)}
                            minHeightPx={fieldMinHeightPx}
                        >
                            <input
                                type="time"
                                value={formData.accidentTime || ''}
                                onChange={(e) => set('accidentTime', e.target.value)}
                                disabled={fieldsDisabled}
                                className={fieldClass}
                            />
                        </VehicleAccidentRepairFormFieldCell>

                        <VehicleAccidentRepairFormFieldCell
                            label="Accident Location"
                            accentClass={accent(2)}
                            minHeightPx={fieldMinHeightPx}
                        >
                            <input
                                type="text"
                                value={formData.accidentLocation || ''}
                                onChange={(e) => set('accidentLocation', e.target.value)}
                                disabled={fieldsDisabled}
                                className={fieldClass}
                            />
                        </VehicleAccidentRepairFormFieldCell>
                    </div>

                    <div className={`grid grid-cols-1 sm:grid-cols-2 ${gapClass}`}>
                        <VehicleAccidentRepairFormFieldCell
                            label="Vehicle Driven By"
                            accentClass={accent(1)}
                            minHeightPx={fieldMinHeightPx}
                        >
                            <VehicleCarDrivenBySelect
                                formData={formData}
                                employees={licensedEmployees}
                                companies={companies}
                                disabled={fieldsDisabled}
                                className={fieldClass}
                                placeholder="Select employee with driving license"
                                onChange={(selection) => {
                                    setFormData((prev) =>
                                        applyCarDrivenBySelection(prev, selection, { companies }),
                                    );
                                }}
                            />
                            {errors.carDrivenByEmployeeId ? (
                                <p className="text-[calc(10px*var(--erp-ui))] text-red-500 font-bold mt-1">{errors.carDrivenByEmployeeId}</p>
                            ) : null}
                        </VehicleAccidentRepairFormFieldCell>

                        <VehicleAccidentRepairFormFieldCell
                            label="Accident Party"
                            accentClass={accent(2)}
                            minHeightPx={fieldMinHeightPx}
                        >
                            <AccidentPartyToggle
                                value={formData.accidentOwnerType || 'self'}
                                onChange={setAccidentOwnerType}
                                disabled={fieldsDisabled}
                            />
                            {errors.accidentOwnerType ? (
                                <p className="text-[calc(10px*var(--erp-ui))] text-red-500 font-bold mt-1">{errors.accidentOwnerType}</p>
                            ) : null}
                        </VehicleAccidentRepairFormFieldCell>
                    </div>

                    <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 ${gapClass}`}>
                        <VehicleAccidentRepairFormFieldCell
                            label="Insurance Company"
                            accentClass={accent(0)}
                            minHeightPx={fieldMinHeightPx}
                        >
                            <AutoFillField value={formData.insuranceCompany} />
                        </VehicleAccidentRepairFormFieldCell>

                        <VehicleAccidentRepairFormFieldCell
                            label="Policy Number"
                            accentClass={accent(1)}
                            minHeightPx={fieldMinHeightPx}
                        >
                            <AutoFillField value={formData.policyNumber} />
                        </VehicleAccidentRepairFormFieldCell>

                        <VehicleAccidentRepairFormFieldCell
                            label="Insurance Expiry Date"
                            accentClass={accent(2)}
                            minHeightPx={fieldMinHeightPx}
                        >
                            <AutoFillField
                                value={
                                    formData.insuranceExpiryDate
                                        ? formatShortDate(formData.insuranceExpiryDate)
                                        : ''
                                }
                            />
                        </VehicleAccidentRepairFormFieldCell>
                    </div>
                    </div>

                    <div className="mt-6">
                        <div className="mb-3 flex items-center justify-between gap-3">
                            <h5 className="text-sm font-semibold text-slate-900">Service Quotations</h5>
                            <span className="text-xs font-normal text-slate-400">{quotesAdded} Added</span>
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            {GARAGE_QUOTE_SLOTS.map((slot, index) => (
                                <div key={slot.key}>
                                    <GarageQuoteUpload
                                        label={`Quotation ${index + 1}`}
                                        kind={slot.kind}
                                        fileName={formData[slot.name]}
                                        existingUrl={formData[slot.existing]}
                                    />
                                    <label className="mt-2 block text-sm font-normal text-slate-600">
                                        Amount (AED)
                                        <input
                                            type="number"
                                            min={0}
                                            step="0.01"
                                            value={formData[slot.amount] ?? ''}
                                            onChange={(e) => set(slot.amount, e.target.value)}
                                            disabled={amountDisabled}
                                            placeholder="0.00"
                                            className={`${fieldClass} mt-1.5`}
                                            {...numberInputNoScrollProps}
                                        />
                                    </label>
                                </div>
                            ))}
                        </div>
                    </div>

                    <h5 className="mb-3 mt-6 text-sm font-semibold text-slate-900">Accident Documents</h5>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                            <UploadField
                                label="Police Report"
                                kind="attachment"
                                fileName={formData.attachmentName || formData.remarkAttachmentName}
                                existingUrl={formData.existingAttachmentUrl}
                            />
                            {errors.attachment ? (
                                <p className="text-[calc(10px*var(--erp-ui))] text-red-500 font-bold mt-1">{errors.attachment}</p>
                            ) : null}
                        </div>
                        <UploadField
                            label="Police Fine Document"
                            kind="quotation3"
                            fileName={formData.quotation3Name}
                            existingUrl={formData.existingQuotation3Url}
                        />
                        <UploadField
                            label="Other Document"
                            kind="tireCondition"
                            fileName={formData.tireConditionName}
                            existingUrl={formData.existingTireConditionUrl}
                        />
                    </div>

                    <div className="mt-6">
                        <div className="mb-3 flex items-center justify-between gap-3">
                            <h5 className="text-sm font-semibold text-slate-900">Accident Photos</h5>
                            <span className="text-xs font-normal text-slate-400">{accidentPhotoItems.length}/10 Photos</span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {accidentPhotoItems.map((photo) => (
                                <button
                                    key={photo.key}
                                    type="button"
                                    onClick={() => openPhotoViewer(photo.key)}
                                    className="h-16 w-16 overflow-hidden rounded-md border border-slate-200 bg-white"
                                >
                                    <img src={photo.src} alt="" className="h-full w-full object-cover" />
                                </button>
                            ))}
                            {canAddAccidentPhoto ? (
                                <button
                                    type="button"
                                    onClick={() => photoInputRef.current?.click()}
                                    className="flex h-16 w-16 items-center justify-center rounded-md border border-blue-200 bg-blue-50 text-blue-500 hover:bg-blue-100"
                                    aria-label="Upload accident photo"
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
                            onChange={(e) => {
                                appendAccidentImagesFromFiles(e.target.files);
                                e.target.value = '';
                            }}
                        />
                        {errors.accidentImages ? (
                            <p className="text-[calc(10px*var(--erp-ui))] text-red-500 font-bold mt-1">{errors.accidentImages}</p>
                        ) : null}
                    </div>

                    <div className="mt-4">
                        <VehicleAccidentRepairFormFieldCell
                            label="Description (Optional)"
                            accentClass={accent(0)}
                            minHeightPx={fieldMinHeightPx}
                        >
                            <textarea
                                className={`${fieldClass} min-h-[88px] w-full resize-y`}
                                value={formData.serviceIssue || ''}
                                onChange={(e) => set('serviceIssue', e.target.value)}
                                disabled={fieldsDisabled}
                                placeholder="Enter accident description..."
                                rows={3}
                            />
                        </VehicleAccidentRepairFormFieldCell>
                    </div>

                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <label className="block text-sm font-normal text-slate-600">
                            Insurance Excess (AED)
                            <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={formData.insuranceFineAmount ?? ''}
                                onChange={(e) => set('insuranceFineAmount', e.target.value)}
                                disabled={amountDisabled || !isSelfParty}
                                placeholder="0.00"
                                className={`${fieldClass} mt-1.5`}
                                {...numberInputNoScrollProps}
                            />
                        </label>
                        <label className="block text-sm font-normal text-slate-600">
                            Police Fine (AED)
                            <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={formData.policeFineAmount ?? ''}
                                onChange={(e) => set('policeFineAmount', e.target.value)}
                                disabled={amountDisabled || formData.accidentOwnerType !== 'self'}
                                placeholder="0.00"
                                className={`${fieldClass} mt-1.5`}
                                {...numberInputNoScrollProps}
                            />
                            {errors.policeFineAmount ? (
                                <p className="mt-1 text-xs font-semibold text-red-500">{errors.policeFineAmount}</p>
                            ) : null}
                        </label>
                        <label className="block text-sm font-normal text-slate-600">
                            Total (AED)
                            <input
                                type="text"
                                readOnly
                                value={Number(totalFines || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                className={`${fieldClass} mt-1.5 bg-slate-50`}
                            />
                        </label>
                    </div>

                    <div className="mt-4 space-y-4 rounded-md border border-slate-200 bg-white p-4">
                        <h5 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                            <Wallet size={16} className="text-blue-500" />
                            Payment Details
                        </h5>
                        <div>
                            <p className="mb-2 text-sm font-normal text-slate-600">Payment By</p>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                {[
                                    { id: 'person', label: 'Employee', icon: UserRound },
                                    { id: 'company', label: 'Company', icon: Building2 },
                                    { id: 'split', label: 'Employee & Company', icon: Users },
                                ].map((opt) => {
                                    const selected = paymentByMode === opt.id;
                                    const Icon = opt.icon;
                                    return (
                                        <button
                                            key={opt.id}
                                            type="button"
                                            disabled={fieldsDisabled}
                                            onClick={() => setPaymentByMode(opt.id)}
                                            className={`flex h-10 items-center justify-center gap-2 rounded-md border text-sm font-normal transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                                                selected
                                                    ? 'border-blue-500 bg-blue-50 text-blue-600'
                                                    : 'border-slate-200 bg-slate-50 text-slate-500 hover:border-slate-300'
                                            }`}
                                        >
                                            <Icon size={16} className={selected ? 'text-blue-600' : 'text-slate-400'} />
                                            {opt.label}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                        {(() => {
                            const employeeEnabled = paymentByMode === 'person' || paymentByMode === 'split';
                            const companyEnabled = paymentByMode === 'company' || paymentByMode === 'split';
                            const employeeRows = (formData.employeeLiabilityRows || []).length
                                ? formData.employeeLiabilityRows
                                : [{ employeeId: '', paidAmount: '' }];
                            return (
                                <div className="space-y-3">
                                    {employeeRows.map((row, index) => (
                                        <div key={`accident-pay-${index}`} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                            {index === 0 ? (
                                                <label className="block text-sm font-normal text-slate-600">
                                                    Company Name {companyEnabled ? <span className="text-red-500">*</span> : null}
                                                    <div className="mt-1.5">
                                                        <VehicleCompanyPayPartySelect
                                                            companies={companies}
                                                            value={formData.companyPayPartyId || ''}
                                                            disabled={fieldsDisabled || !companyEnabled}
                                                            error={companyEnabled && companyPartyError}
                                                            className={`${fieldClass} ${companyEnabled && companyPartyError ? 'border-amber-400 text-amber-700' : ''}`}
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
                                            ) : (
                                                <div className="hidden sm:block" />
                                            )}
                                            <label className="block text-sm font-normal text-slate-600">
                                                Employee Name {employeeEnabled ? <span className="text-red-500">*</span> : null}
                                                <div className="mt-1.5 flex items-center gap-2">
                                                    <SearchableEmployeeSelect
                                                        employees={employees}
                                                        value={row.employeeId || ''}
                                                        onChange={(nextId) => updateEmployeeRow(index, 'employeeId', nextId)}
                                                        disabled={fieldsDisabled || !employeeEnabled}
                                                        placeholder="Select employee"
                                                        controlRadius="0.375rem"
                                                        controlHeight={40}
                                                    />
                                                    {employeeEnabled && !fieldsDisabled && employeeRows.length > 1 ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => removeEmployeeRow(index)}
                                                            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-lg text-red-500 hover:bg-red-50"
                                                            title="Remove"
                                                        >
                                                            ×
                                                        </button>
                                                    ) : null}
                                                </div>
                                            </label>
                                        </div>
                                    ))}
                                    {employeeEnabled && !fieldsDisabled ? (
                                        <button
                                            type="button"
                                            onClick={addEmployeeRow}
                                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm font-normal text-slate-700 hover:bg-slate-50"
                                        >
                                            <Plus size={14} />
                                            Add Employee
                                        </button>
                                    ) : null}
                                </div>
                            );
                        })()}
                        <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                            <span className="text-sm font-bold text-slate-900">Total Amount</span>
                            <span className="text-base font-bold text-blue-600">
                                AED {Number(totalFines || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                        </div>
                        {companyPartyError && (paymentByMode === 'company' || paymentByMode === 'split') ? (
                            <p className="text-xs font-semibold text-amber-700">Select the company</p>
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
                        formComplete={isAccidentRepairDetailFormComplete(formData, asset)}
                        busy={saving}
                        serviceType="Accident Repair"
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
