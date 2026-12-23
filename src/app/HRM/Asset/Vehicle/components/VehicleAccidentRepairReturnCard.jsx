'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { DatePicker } from '@/components/ui/date-picker';
import VehicleServiceCompleteDropdownCard from './VehicleServiceCompleteDropdownCard';
import VehicleServiceCompleteAttachments from './VehicleServiceCompleteAttachments';
import VehicleServiceNewConditionPhotoStrip from './VehicleServiceNewConditionPhotoStrip';
import VehicleHandoverAssessmentPhotoViewer from './VehicleHandoverAssessmentPhotoViewer';
import { extractStorageReference, loadStorageFileBlob } from '@/utils/attachmentPreview';
import { parseVehicleServiceRemark, normalizeMongoId } from './vehicleServiceUtils';
import { serviceAwaitingResendStep } from '../utils/vehicleServiceResend';
import { VehicleServiceReturnNote } from './VehicleServiceRejectButton';
import {
    isOilServiceAssignmentPending,
} from '../utils/vehicleOilServiceAccess';
import {
    canEditAccidentRepairReturn,
    ACCIDENT_REPAIR_WORKFLOW_STAGES,
} from '../utils/vehicleAccidentRepairWorkflow';
import {
    buildAccidentRepairReturnFormState,
    buildAccidentRepairReturnUpdateBody,
    createAccidentRepairOtherDocRow,
    isAccidentRepairReturnFormComplete,
    validateAccidentRepairReturnForm,
} from '../utils/vehicleAccidentRepairReturnForm';
import {
    SERVICE_NEW_CONDITION_PHOTO_SLOTS,
    buildServiceCompletePhotoGallery,
    countServiceCompleteUploadedViews,
} from '../utils/vehicleServiceNewConditionPhotos';
import useLatestBodyConditionPhotos from '../hooks/useLatestBodyConditionPhotos';
import { validateErpPdfFile } from '@/utils/uploadFileTypes';
import {
    serviceKmReadingError,
} from '../utils/vehicleServiceKmReading';
import { hydrateServiceFormKeepingDraft } from '../utils/vehicleServiceFormDraft';

function directConditionImageSrc(img) {
    const url = String(img?.url || img?.data || '').trim();
    if (!url) return '';
    // Only inline/blob URLs in <img>. Wasabi signed URLs fail on many office networks (DNS).
    if (url.startsWith('data:') || url.startsWith('blob:')) return url;
    return '';
}

function readUploadFile(file, onDone) {
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => {
        const raw = String(reader.result || '');
        const base64 = raw.includes(',') ? raw.split(',')[1] : raw;
        onDone(file, base64);
    };
    reader.readAsDataURL(file);
}

export default function VehicleAccidentRepairReturnCard({
    asset,
    service,
    vehicleId,
    serviceId,
    canManage = false,
    workflowStage = '',
    onUpdated,
    className = '',
}) {
    const { toast } = useToast();
    const [saving, setSaving] = useState(false);
    const [viewerOpen, setViewerOpen] = useState(false);
    const [viewerStartIndex, setViewerStartIndex] = useState(0);
    const [viewerExtraItems, setViewerExtraItems] = useState([]);
    const [resolvedExistingPhotoSrc, setResolvedExistingPhotoSrc] = useState({});
    const [formData, setFormData] = useState(() => buildAccidentRepairReturnFormState(service, asset));
    const formHydratedRef = useRef(null);
    const formServiceKeyRef = useRef('');
    if (formHydratedRef.current == null) {
        formHydratedRef.current = formData;
        formServiceKeyRef.current = String(service?._id || '');
    }
    const handoverPhotosByKey = useLatestBodyConditionPhotos(vehicleId);

    const remark = useMemo(() => parseVehicleServiceRemark(service) || {}, [service]);
    const assignmentPending = isOilServiceAssignmentPending(remark);
    const stage = String(workflowStage || '').toLowerCase();
    const isComplete =
        stage === ACCIDENT_REPAIR_WORKFLOW_STAGES.COMPLETE ||
        String(remark.vehicleServiceCompleted || '').toLowerCase() === 'live';

    const canEditReturn = canEditAccidentRepairReturn(stage, canManage, isComplete, asset);
    const completeLocked = !isComplete && (!canEditReturn || assignmentPending);
    const fieldsDisabled = completeLocked || saving;
    const canSubmitComplete = canEditReturn && !assignmentPending && !saving;

    const photoGalleryItems = useMemo(
        () =>
            buildServiceCompletePhotoGallery({
                handoverPhotosByKey,
                existingImages: formData.existingNewConditionImages,
                newImages: formData.newConditionImages,
                resolvedExistingSrc: resolvedExistingPhotoSrc,
            }),
        [
            formData.existingNewConditionImages,
            formData.newConditionImages,
            handoverPhotosByKey,
            resolvedExistingPhotoSrc,
        ],
    );

    const openPhotoViewer = useCallback(
        (key) => {
            if (!key) return;
            const index = photoGalleryItems.findIndex((item) => item.key === key);
            if (index < 0) return;
            setViewerExtraItems([]);
            setViewerStartIndex(index);
            setViewerOpen(true);
        },
        [photoGalleryItems],
    );

    const viewerItems = viewerExtraItems.length ? viewerExtraItems : photoGalleryItems;
    const conditionPhotoCount = countServiceCompleteUploadedViews(
        formData.newConditionImages,
        formData.existingNewConditionImages,
    );
    const completeDatePickerClass =
        'h-10 w-full justify-start rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800';

    useEffect(() => {
        const next = buildAccidentRepairReturnFormState(service, asset);
        setFormData((prev) => hydrateServiceFormKeepingDraft({
            prev,
            next,
            hydratedRef: formHydratedRef,
            serviceKey: service?._id,
            serviceKeyRef: formServiceKeyRef,
        }));
    }, [service?._id, service?.updatedAt, service?.remark, service?.serviceCompletionReport, service?.shopInvoice, service?.invoice, asset]);

    useEffect(() => {
        const existing = formData.existingNewConditionImages || [];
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
                const direct = directConditionImageSrc(img);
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
            }
        })();

        return () => {
            cancelled = true;
            objectUrls.forEach((url) => URL.revokeObjectURL(url));
        };
    }, [formData.existingNewConditionImages]);

    const set = useCallback((key, value) => {
        setFormData((prev) => ({ ...prev, [key]: value }));
    }, []);

    const handleDocFile = (kind, file) => {
        if (!file) return;
        const check = validateErpPdfFile(file);
        if (!check.ok) {
            toast({ variant: 'destructive', title: 'Invalid file', description: check.message });
            return;
        }
        readUploadFile(file, (f, base64) => {
            if (kind === 'garageReport') {
                setFormData((prev) => ({
                    ...prev,
                    garageReportName: f.name,
                    garageReportBase64: base64,
                    garageReportMime: f.type || 'application/pdf',
                    existingGarageReportUrl: '',
                }));
            } else if (kind === 'garageInvoice') {
                setFormData((prev) => ({
                    ...prev,
                    garageInvoiceName: f.name,
                    garageInvoiceBase64: base64,
                    garageInvoiceMime: f.type || 'application/pdf',
                    existingGarageInvoiceUrl: '',
                }));
            }
        });
    };

    const addOtherDocRow = useCallback(() => {
        setFormData((prev) => ({
            ...prev,
            returnOtherDocs: [...(prev.returnOtherDocs || []), createAccidentRepairOtherDocRow()],
        }));
    }, []);

    const removeOtherDocRow = useCallback((rowId) => {
        setFormData((prev) => ({
            ...prev,
            returnOtherDocs: (prev.returnOtherDocs || []).filter((row) => row.id !== rowId),
        }));
    }, []);

    const updateOtherDocRow = useCallback((rowId, patch) => {
        setFormData((prev) => ({
            ...prev,
            returnOtherDocs: (prev.returnOtherDocs || []).map((row) =>
                row.id === rowId ? { ...row, ...patch } : row,
            ),
        }));
    }, []);

    const handleOtherDocFile = useCallback(
        (rowId, file) => {
            if (!file) return;
            const check = validateErpPdfFile(file);
            if (!check.ok) {
                toast({ variant: 'destructive', title: 'Invalid file', description: check.message });
                return;
            }
            readUploadFile(file, (f, base64) => {
                updateOtherDocRow(rowId, {
                    name: f.name,
                    base64,
                    mime: f.type || 'application/pdf',
                    existingUrl: '',
                });
            });
        },
        [toast, updateOtherDocRow],
    );

    const setBodyPartNewImage = useCallback((bodyPartKey, image) => {
        const key = String(bodyPartKey || '').trim();
        if (!key || !image) return;
        setFormData((prev) => {
            const list = [...(prev.newConditionImages || [])].filter(
                (img) => String(img?.bodyPartKey || '').trim() !== key,
            );
            list.push({ ...image, bodyPartKey: key });
            return { ...prev, newConditionImages: list };
        });
    }, []);

    const clearBodyPartNewImage = useCallback((bodyPartKey) => {
        const key = String(bodyPartKey || '').trim();
        if (!key) return;
        setFormData((prev) => ({
            ...prev,
            newConditionImages: (prev.newConditionImages || []).filter(
                (img) => String(img?.bodyPartKey || '').trim() !== key,
            ),
        }));
    }, []);

    const handleSaveDraft = async () => {
        if (!vehicleId || !serviceId || !canEditReturn) return;
        setSaving(true);
        try {
            const body = buildAccidentRepairReturnUpdateBody(formData);
            const patch = body.remark ? JSON.parse(body.remark) : {};
            const { data } = await axiosInstance.post(`/AssetItem/${vehicleId}/service-workflow/respond`, {
                action: 'save',
                serviceRecordId: serviceId,
                serviceUpdates: {
                    remark: JSON.stringify({ ...remark, ...patch }),
                    ...(body.shopInvoice ? { shopInvoice: body.shopInvoice } : {}),
                    ...(body.completionReport ? { completionReport: body.completionReport } : {}),
                    ...(body.returnOtherDocs ? { returnOtherDocs: body.returnOtherDocs } : {}),
                    ...(body.returnOtherDoc ? { returnOtherDoc: body.returnOtherDoc } : {}),
                    ...(body.newConditionImages ? { newConditionImages: body.newConditionImages } : {}),
                },
            });
            toast({
                title: 'Draft saved',
                description: data?.message || 'Return details saved.',
            });
            if (typeof onUpdated === 'function') onUpdated(data?.asset);
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Could not save the draft',
                description: error.response?.data?.message || 'Try again.',
            });
        } finally {
            setSaving(false);
        }
    };

    const handleSubmit = async () => {
        if (!vehicleId || !serviceId || !canSubmitComplete) return;
        if (!isAccidentRepairReturnFormComplete(formData, asset, service)) {
            const errors = validateAccidentRepairReturnForm(formData, asset, service);
            toast({
                variant: 'destructive',
                title: 'Complete return details',
                description: Object.values(errors).join(', '),
            });
            return;
        }

        setSaving(true);
        try {
            const body = buildAccidentRepairReturnUpdateBody(formData);
            const { data } = await axiosInstance.post(
                `/AssetItem/${vehicleId}/service/${serviceId}/accident-repair/complete`,
                body,
            );
            toast({
                title: 'Accident repair completed',
                description: data?.message || 'Service marked complete. Employee fines were created when applicable.',
            });
            if (typeof onUpdated === 'function') onUpdated(data?.asset);
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Could not submit',
                description: error.response?.data?.message || 'Try again.',
            });
        } finally {
            setSaving(false);
        }
    };

    const missingFields = !fieldsDisabled && !isAccidentRepairReturnFormComplete(formData, asset, service)
        ? Object.values(validateAccidentRepairReturnForm(formData, asset, service))
        : [];

    return (
        <>
            <div className={`w-full ${className}`.trim()}>
                <VehicleServiceCompleteDropdownCard isComplete={isComplete} locked={completeLocked}>
                    <VehicleServiceCompleteAttachments
                        garageReportName={formData.garageReportName}
                        existingGarageReportUrl={formData.existingGarageReportUrl}
                        garageInvoiceName={formData.garageInvoiceName}
                        existingGarageInvoiceUrl={formData.existingGarageInvoiceUrl}
                        otherDocs={formData.returnOtherDocs}
                        disabled={fieldsDisabled}
                        onGarageReport={(file) => handleDocFile('garageReport', file)}
                        onGarageInvoice={(file) => handleDocFile('garageInvoice', file)}
                        onAddOtherDoc={addOtherDocRow}
                        onRemoveOtherDoc={removeOtherDocRow}
                        onUpdateOtherDoc={updateOtherDocRow}
                        onOtherDocFile={handleOtherDocFile}
                    />

                    <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <div>
                            <p className="mb-1.5 text-sm font-normal text-slate-600">Return Date</p>
                            <DatePicker
                                value={formData.returnDate || ''}
                                onChange={(value) => set('returnDate', value || '')}
                                placeholder="Select date"
                                className={completeDatePickerClass}
                                disabled={fieldsDisabled}
                                displayFormat="dd/MM/yy"
                                showChevron
                                disabledDays={
                                    formData.serviceEndDate
                                        ? {
                                              before: new Date(
                                                  `${String(formData.serviceEndDate).slice(0, 10)}T00:00:00`,
                                              ),
                                          }
                                        : undefined
                                }
                            />
                        </div>
                        <div>
                            <p className="mb-1.5 text-sm font-normal text-slate-600">Hand Over Date</p>
                            <DatePicker
                                value={formData.handOverDate || ''}
                                onChange={(value) => set('handOverDate', value || '')}
                                placeholder="Select date"
                                className={completeDatePickerClass}
                                disabled={fieldsDisabled}
                                displayFormat="dd/MM/yy"
                                showChevron
                                disabledDays={
                                    formData.serviceEndDate
                                        ? {
                                              before: new Date(
                                                  `${String(formData.serviceEndDate).slice(0, 10)}T00:00:00`,
                                              ),
                                          }
                                        : undefined
                                }
                            />
                        </div>
                        <div>
                            <p className="mb-1.5 text-sm font-normal text-slate-600">KM reading during service *</p>
                            <input
                                type="number"
                                min="0"
                                step="0.1"
                                placeholder="Enter KM"
                                disabled={fieldsDisabled}
                                value={formData.serviceKmReading ?? ''}
                                onChange={(e) => set('serviceKmReading', e.target.value)}
                                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50 disabled:text-slate-500"
                            />
                            {String(formData.serviceKmReading ?? '').trim() && serviceKmReadingError(formData.serviceKmReading, asset, service) ? (
                                <span className="mt-1 block text-xs text-red-600">{serviceKmReadingError(formData.serviceKmReading, asset, service)}</span>
                            ) : null}
                        </div>
                    </div>

                    <div className="mt-5">
                        <VehicleServiceNewConditionPhotoStrip
                            appearance="handover"
                            collapsible
                            photoCount={conditionPhotoCount}
                            photoSlots={SERVICE_NEW_CONDITION_PHOTO_SLOTS}
                            existingImages={formData.existingNewConditionImages}
                            newImages={formData.newConditionImages}
                            resolvedExistingSrc={resolvedExistingPhotoSrc}
                            handoverPhotosByKey={handoverPhotosByKey}
                            disabled={fieldsDisabled}
                            onPreview={openPhotoViewer}
                            onSetBodyPartImage={setBodyPartNewImage}
                            onClearBodyPartImage={clearBodyPartNewImage}
                        />
                        {!fieldsDisabled && validateAccidentRepairReturnForm(formData, asset, service).newConditionImages ? (
                            <p className="mt-2 text-xs text-red-600">
                                {validateAccidentRepairReturnForm(formData, asset, service).newConditionImages}
                            </p>
                        ) : null}
                    </div>

                    <div className="mt-5">
                        <span className="text-sm font-normal text-slate-700">
                            Description (Optional)
                        </span>
                        <textarea
                            className="mt-1.5 h-11 w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50 disabled:text-slate-500"
                            rows={1}
                            value={formData.returnDescription || ''}
                            onChange={(e) => set('returnDescription', e.target.value)}
                            disabled={fieldsDisabled}
                            placeholder="Enter completion notes..."
                        />
                    </div>

                    {missingFields.length > 0 ? (
                        <p className="mt-4 rounded-lg border border-orange-100 bg-orange-50 px-3 py-2 text-xs font-normal text-orange-700">
                            Still required: {missingFields.join(', ')}
                        </p>
                    ) : null}

                    {canManage && !isComplete ? (
                        <div className="mt-5 border-t border-gray-100 pt-4">
                            {serviceAwaitingResendStep(remark) === 'complete' ? (
                                <VehicleServiceReturnNote remark={remark} />
                            ) : null}
                        <div className="flex justify-end gap-3">
                            <button type="button" className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 disabled:opacity-60" disabled={saving || !canEditReturn} onClick={() => void handleSaveDraft()}>
                                Save Draft
                            </button>
                            <button
                                type="button"
                                disabled={!canSubmitComplete || !isAccidentRepairReturnFormComplete(formData, asset, service)}
                                onClick={() => void handleSubmit()}
                                className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60"
                            >
                                {saving ? 'Completing…' : 'Complete Service'}
                            </button>
                        </div>
                        </div>
                    ) : null}

                    {saving ? (
                        <div className="mt-3 flex items-center gap-2 text-sm text-gray-500">
                            <Loader2 size={16} className="animate-spin" />
                            Saving…
                        </div>
                    ) : null}
                </VehicleServiceCompleteDropdownCard>
            </div>

            <VehicleHandoverAssessmentPhotoViewer
                open={viewerOpen}
                items={viewerItems}
                startIndex={viewerStartIndex}
                onClose={() => {
                    setViewerOpen(false);
                    setViewerExtraItems([]);
                }}
            />
        </>
    );
}
