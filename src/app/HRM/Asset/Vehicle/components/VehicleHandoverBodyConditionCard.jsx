'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Car, Loader2 } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { ERP_JPEG_ACCEPT, validateErpJpegFile } from '@/utils/uploadFileTypes';
import { FineFormCard } from '@/app/HRM/Fine/components/FineFormCardShared';
import {
    BODY_CONDITION_PHOTO_SOURCE,
    BODY_CONDITION_VIEW_FIELDS,
    buildBodyConditionEditableFormState,
    buildBodyConditionPayload,
    buildBodyConditionPreviousFormState,
    getBodyConditionRowChunks,
    isBodyConditionFormComplete,
    isBodyConditionMarkedDone,
    isFirstInspectionHandover,
    mergeBodyConditionCompletedIntoEntry,
    mergeBodyConditionIntoEntry,
    mergeBodyConditionRowIntoEntry,
    normalizeBodyConditionFormRow,
    validateBodyConditionForm,
} from '../utils/vehicleHandoverBodyCondition';
import {
    buildBodyConditionComparisonRows,
} from '../utils/vehicleHandoverPhotoComparison';
import {
    HANDOVER_ASSIGN_BODY_CONDITION_GRID_CLASS,
    HANDOVER_ASSIGN_BODY_CONDITION_PHOTO_BOX_CLASS,
    hasAssessmentPhoto,
    isReceiverAssessmentMarkedDone,
} from '../utils/vehicleHandoverReceiverAssessment';
import useAssessmentMediaUrl from '../hooks/useAssessmentMediaUrl';
import VehicleHandoverAssessmentPhotoViewer from './VehicleHandoverAssessmentPhotoViewer';
import VehicleHandoverPhotoCompareViewer from './VehicleHandoverPhotoCompareViewer';
import VehicleHandoverBodyConditionPhotoCell, {
    BodyConditionPhotoPickerOverlay,
} from './VehicleHandoverBodyConditionPhotoCell';
import {
    handoverItemVisualClasses,
    isHandoverApprovedWithoutFine,
    isHandoverItemFineWaived,
    isHandoverItemFineIncluded,
    resolveHandoverComparisonChanged,
    resolveHandoverItemFineForCard,
    resolveHandoverItemVisualStatus,
    shouldShowHandoverItemFineActions,
} from '../utils/vehicleHandoverItemFineUtils';
import VehicleHandoverItemFineButton from './VehicleHandoverItemFineButton';
import { resolveHandoverDeleteHistoryId } from '../utils/vehicleHandoverHistory';

const BODY_MUTATION_CONFIG = { skipActionDedupe: true };

function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

function resolveBodyConditionCardVisualStatus({
    photoSource,
    comparison,
    hasFine,
    isWaived = false,
    isIncluded = false,
    acceptedWithoutFine,
    hasPhoto,
    replacedByService = false,
}) {
    if (isWaived) return 'unchanged';
    if (hasFine || isIncluded) return 'fined';
    if (!hasPhoto) return 'neutral';
    if (replacedByService) return 'serviceReplaced';
    if (photoSource === BODY_CONDITION_PHOTO_SOURCE.PREVIOUS) return 'unchanged';
    if (photoSource === BODY_CONDITION_PHOTO_SOURCE.NEW) {
        if (acceptedWithoutFine && comparison?.hasPreviousBaseline) return 'unchanged';
        if (comparison?.hasPreviousBaseline) return 'changed';
        return 'neutral';
    }
    return resolveHandoverItemVisualStatus({
        changed: comparison?.changed,
        hasFine,
        isWaived,
        isIncluded,
        hasBaseline: comparison?.hasPreviousBaseline,
        acceptedWithoutFine,
    });
}

function ViewCellEditor({
    view,
    row,
    previousRow,
    comparison,
    saving,
    uploading,
    readOnly,
    isFirstInspection = false,
    inspectionHandover = false,
    visualStatus = 'neutral',
    hasFine = false,
    showFineAction = false,
    showRemoveFromFine = false,
    isWaived = false,
    isIncluded = false,
    onAddFine,
    onRemoveFromFine,
    onCommentBlur,
    onChoosePreviousPhoto,
    onChooseNewPhoto,
    onPhotoPreview,
    onCompare,
}) {
    const [pickerOpen, setPickerOpen] = useState(false);
    const hasPhoto = hasAssessmentPhoto(row?.photo);
    const hasStoredPreviousPhoto = hasAssessmentPhoto(previousRow?.photo);
    const {
        loading: previousPhotoLoading,
        failed: previousPhotoFailed,
    } = useAssessmentMediaUrl(pickerOpen && hasStoredPreviousPhoto ? previousRow?.photo : null);
    const photoMissing = !hasPhoto;
    const skipFineFlow = inspectionHandover || isFirstInspection;
    const commentRequired =
        !skipFineFlow &&
        row?.photoSource !== BODY_CONDITION_PHOTO_SOURCE.PREVIOUS &&
        row?.photoSource === BODY_CONDITION_PHOTO_SOURCE.NEW &&
        hasPhoto;
    const commentMissing = commentRequired && !String(row?.comment || '').trim();
    const visuals = handoverItemVisualClasses(visualStatus);

    return (
        <div className={`relative flex min-w-0 flex-col rounded-xl p-2.5 ${visuals.card}`}>
            <div className={pickerOpen ? 'pointer-events-none blur-[2px]' : ''}>
                <div className="flex shrink-0 items-start justify-between gap-2">
                    <h5 className="truncate text-xs font-bold leading-tight text-gray-900" title={view.label}>
                        {view.label}
                    </h5>
                    {visuals.badgeLabel ? (
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[calc(8px*var(--erp-ui))] font-bold uppercase ${visuals.badge}`}>
                            {visuals.badgeLabel}
                        </span>
                    ) : null}
                </div>

                <p className="mt-2 text-[calc(9px*var(--erp-ui))] font-bold uppercase tracking-wider text-gray-400">
                    Comment{' '}
                    {commentRequired ? (
                        <span className="text-red-500">*</span>
                    ) : (
                        <span className="font-normal normal-case">(optional)</span>
                    )}
                </p>
                {readOnly ? (
                    <p className="mt-1 min-h-[32px] rounded-lg border border-gray-100 bg-gray-50 px-2 py-1.5 text-[calc(11px*var(--erp-ui))] leading-snug text-gray-600">
                        {row?.comment || '—'}
                    </p>
                ) : (
                    <textarea
                        defaultValue={row?.comment || ''}
                        key={`${view.key}-comment-${row?.comment || ''}`}
                        onBlur={(event) => onCommentBlur(view.key, event.target.value)}
                        disabled={saving || uploading || pickerOpen}
                        rows={1}
                        placeholder={commentRequired ? 'Comment required for new image…' : 'Add comment...'}
                        className={`mt-1 min-h-[32px] w-full resize-none rounded-lg border bg-white px-2 py-1.5 text-[calc(11px*var(--erp-ui))] text-gray-700 outline-none focus:ring-1 ${
                            commentMissing
                                ? 'border-red-300 focus:border-red-400 focus:ring-red-200'
                                : 'border-gray-200 focus:border-violet-400 focus:ring-violet-200'
                        }`}
                    />
                )}
                {commentMissing && !readOnly ? (
                    <p className="mt-0.5 text-[calc(9px*var(--erp-ui))] font-medium text-red-600">Comment required for new image</p>
                ) : null}

                <p className="mt-2 text-[calc(9px*var(--erp-ui))] font-bold uppercase tracking-wider text-gray-400">
                    Photo <span className="text-red-500">*</span>
                </p>
                <div className={`mt-1 shrink-0 rounded-lg ${visuals.frame}`}>
                    <VehicleHandoverBodyConditionPhotoCell
                        label={view.label}
                        photo={row?.photo}
                        fallbackPhoto={previousRow?.photo}
                        missing={photoMissing && !readOnly}
                        uploading={uploading}
                        readOnly={readOnly}
                        onPreview={hasPhoto ? onPhotoPreview : undefined}
                        onOpenPicker={() => !readOnly && !uploading && setPickerOpen(true)}
                        boxClassName={HANDOVER_ASSIGN_BODY_CONDITION_PHOTO_BOX_CLASS}
                    />
                </div>

                {comparison?.canCompare &&
                !skipFineFlow &&
                !isWaived &&
                (visualStatus === 'changed' ||
                    visualStatus === 'fined' ||
                    visualStatus === 'serviceReplaced') ? (
                    <button
                        type="button"
                        onClick={onCompare}
                        className={`mt-2 w-full rounded-lg border bg-white px-2 py-1.5 text-[calc(10px*var(--erp-ui))] font-bold uppercase tracking-wide transition-colors ${
                            visualStatus === 'serviceReplaced'
                                ? 'border-orange-300 text-orange-800 hover:bg-orange-50'
                                : 'border-red-300 text-red-700 hover:bg-red-50'
                        }`}
                    >
                        Compare to Previous
                    </button>
                ) : null}

                {showFineAction ? (
                    <VehicleHandoverItemFineButton
                        hasFine={hasFine}
                        isIncluded={isIncluded}
                        isWaived={isWaived}
                        showRemoveFromFine={showRemoveFromFine}
                        onAddFine={onAddFine}
                        onRemoveFromFine={onRemoveFromFine}
                        disabled={saving || uploading || pickerOpen}
                    />
                ) : null}

                <p className="mt-1 min-h-[24px] text-[calc(9px*var(--erp-ui))] font-medium leading-snug">
                    {photoMissing && !readOnly ? (
                        <span className="text-amber-600">Photo required</span>
                    ) : row?.pendingServicePhotoReview && hasPhoto ? (
                        <span className="text-orange-700">
                            New photo from service — waiting for HR review.
                        </span>
                    ) : visualStatus === 'serviceReplaced' && hasPhoto ? (
                        <span className="text-orange-700">Updated from service completion.</span>
                    ) : row?.photoSource === BODY_CONDITION_PHOTO_SOURCE.PREVIOUS && hasPhoto ? (
                        <span className="text-emerald-700">Matches previous assignment.</span>
                    ) : row?.photoSource === BODY_CONDITION_PHOTO_SOURCE.NEW &&
                      comparison?.hasPreviousBaseline &&
                      hasPhoto &&
                      !hasFine &&
                      !isWaived &&
                      !readOnly &&
                      !skipFineFlow ? (
                        <span className="text-red-600">
                            This change may result in a fine for you.
                        </span>
                    ) : null}
                </p>
            </div>

            {pickerOpen ? (
                <BodyConditionPhotoPickerOverlay
                    hasPreviousPhoto={hasStoredPreviousPhoto && !previousPhotoLoading}
                    showNewImageFineHint={hasStoredPreviousPhoto && !skipFineFlow}
                    previousPhotoLoading={hasStoredPreviousPhoto && previousPhotoLoading}
                    previousPhotoUnavailable={hasStoredPreviousPhoto && previousPhotoFailed && !previousPhotoLoading}
                    onChoosePrevious={() => {
                        setPickerOpen(false);
                        onChoosePreviousPhoto?.();
                    }}
                    onChooseNew={(file) => {
                        setPickerOpen(false);
                        onChooseNewPhoto?.(file);
                    }}
                    onCancel={() => setPickerOpen(false)}
                />
            ) : null}
        </div>
    );
}

export default function VehicleHandoverBodyConditionCard({
    historyEntry,
    vehicle = null,
    assetHistory = [],
    onSaved,
    readOnly = false,
    forceEditable = false,
    onGoToApproval,
    onGoToAssessment,
    inspectionHandover = false,
    accessoriesManagedSeparately = false,
    onVehicleUpdated,
    handoverItemFines = {},
    handoverFines = [],
    handoverItemFineWaivers = {},
    handoverItemFineInclusions = {},
    canManageItemFines = false,
    isHrApprovalStage = false,
    onOpenItemFine,
    onRemoveItemFine,
}) {
    const { toast } = useToast();
    const [localEntry, setLocalEntry] = useState(null);
    const formOptions = useMemo(
        () => ({ assetHistory, currentEntry: historyEntry }),
        [assetHistory, historyEntry],
    );
    const [form, setForm] = useState(() =>
        buildBodyConditionEditableFormState(historyEntry, formOptions),
    );
    const [savingKey, setSavingKey] = useState(null);
    const [uploadingKey, setUploadingKey] = useState(null);
    const [completing, setCompleting] = useState(false);
    const [viewerOpen, setViewerOpen] = useState(false);
    const [viewerStartIndex, setViewerStartIndex] = useState(0);
    const [compareView, setCompareView] = useState(null);
    const photoUploadInFlightRef = useRef(new Set());
    const skipFormResetRef = useRef(false);

    const historyEntryId = historyEntry?._id;
    const displayEntry = localEntry || historyEntry;
    const sectionLocked = isBodyConditionMarkedDone(displayEntry);
    const isFirstInspection = isFirstInspectionHandover(displayEntry);
    const skipFineFlow = inspectionHandover || isFirstInspection;
    const inspectionStatus = String(vehicle?.vehicleInspectionStatus || '').toLowerCase();
    const inspectionSubmitted = inspectionHandover && inspectionStatus === 'pending_hr';
    // Portal Super User can still Add/Change photos after section complete / approved / rejected.
    const isEditingDisabled = forceEditable ? false : readOnly || sectionLocked;
    const previousBaseline = useMemo(
        () => buildBodyConditionPreviousFormState(historyEntry, formOptions),
        [formOptions, historyEntry, historyEntryId],
    );
    const formComplete = useMemo(
        () => isBodyConditionFormComplete(form, { isFirstInspection: skipFineFlow }),
        [form, skipFineFlow],
    );

    const bodyConditionRows = useMemo(() => getBodyConditionRowChunks(7), []);

    const comparisonByKey = useMemo(() => {
        const baseRows = buildBodyConditionComparisonRows(historyEntry, assetHistory);
        const acceptedWithoutFine = isHandoverApprovedWithoutFine(historyEntry);
        const map = {};
        baseRows.forEach((row) => {
            const formRow = form[row.key] || {};
            const hasPreviousBaseline =
                hasAssessmentPhoto(row.previous.photo) || Boolean(row.previous.photoUrl);
            const photoSource = formRow.photoSource ?? null;
            const hasCurrentPhoto = hasAssessmentPhoto(formRow.photo);
            const serviceReplaced = formRow.replacedByService === true;
            const changed =
                hasCurrentPhoto &&
                photoSource === BODY_CONDITION_PHOTO_SOURCE.NEW &&
                hasPreviousBaseline &&
                !serviceReplaced;

            map[row.key] = {
                hasPreviousBaseline,
                status: !hasPreviousBaseline
                    ? 'neutral'
                    : !hasCurrentPhoto
                      ? 'neutral'
                      : serviceReplaced
                        ? 'serviceReplaced'
                      : photoSource === BODY_CONDITION_PHOTO_SOURCE.PREVIOUS
                        ? 'unchanged'
                        : photoSource === BODY_CONDITION_PHOTO_SOURCE.NEW
                          ? 'changed'
                          : 'neutral',
                changed: resolveHandoverComparisonChanged(changed, historyEntry),
                photoChanged: row.photoChanged,
                acceptedWithoutFine,
                canCompare:
                    hasPreviousBaseline &&
                    hasCurrentPhoto &&
                    photoSource === BODY_CONDITION_PHOTO_SOURCE.NEW &&
                    (!acceptedWithoutFine || serviceReplaced),
                showCompare: hasAssessmentPhoto(row.previous.photo),
                previousPhoto: row.previous.photo,
                currentPhoto: formRow.photo,
                previousComment: row.previous.comment,
                currentComment: String(formRow.comment || '').trim(),
            };
        });
        return map;
    }, [assetHistory, form, historyEntry, historyEntry?.details?.handoverLifecycleStatus, historyEntry?.details?.handoverApprovedWithFine]);

    useEffect(() => {
        if (skipFormResetRef.current) {
            skipFormResetRef.current = false;
            return;
        }
        setLocalEntry(null);
        setForm(
            buildBodyConditionEditableFormState(historyEntry, {
                assetHistory,
                currentEntry: historyEntry,
            }),
        );
    }, [
        assetHistory,
        historyEntryId,
        historyEntry?.details?.bodyConditionReport,
        historyEntry?.details?.bodyCondition,
        historyEntry?.details?.bodyConditionCompleted,
        historyEntry?.details?.pendingServicePhotoReview,
    ]);

    const galleryItems = useMemo(
        () =>
            BODY_CONDITION_VIEW_FIELDS.map((field) => {
                const photo = form[field.key]?.photo;
                if (!hasAssessmentPhoto(photo)) return null;
                const comparison = comparisonByKey[field.key];
                return {
                    key: field.key,
                    label: field.label,
                    photo,
                    compare: comparison?.showCompare
                        ? {
                              viewLabel: field.label,
                              previousPhoto: comparison.previousPhoto,
                              currentPhoto: comparison.currentPhoto,
                              previousComment: comparison.previousComment,
                              currentComment: comparison.currentComment,
                              changed: comparison.changed,
                          }
                        : null,
                };
            }).filter(Boolean),
        [form, comparisonByKey],
    );

    const persistRow = useCallback(
        async (key, row) => {
            if (isEditingDisabled) return null;

            let historyId = historyEntry?._id;
            if (String(historyId || '').startsWith('live-')) {
                const resolved = resolveHandoverDeleteHistoryId(historyEntry, vehicle, assetHistory);
                if (resolved) historyId = resolved;
            }
            const isLiveEntry = !historyId || String(historyId).startsWith('live-');
            const payload = {
                [key]: {
                    comment: String(row?.comment || '').trim(),
                    photo: row?.photo || null,
                    photoSource:
                        row?.photoSource === BODY_CONDITION_PHOTO_SOURCE.PREVIOUS ||
                        row?.photoSource === BODY_CONDITION_PHOTO_SOURCE.NEW
                            ? row.photoSource
                            : null,
                    ...(row?.userSelected === true ||
                    String(row?.comment || '').trim() ||
                    row?.photoSource === BODY_CONDITION_PHOTO_SOURCE.PREVIOUS ||
                    row?.photoSource === BODY_CONDITION_PHOTO_SOURCE.NEW
                        ? { userSelected: true }
                        : {}),
                    ...(row?.replacedByService === true
                        ? {
                              replacedByService: true,
                              ...(row?.replacedByServiceType
                                  ? { replacedByServiceType: row.replacedByServiceType }
                                  : {}),
                              ...(row?.replacedByServiceId
                                  ? { replacedByServiceId: row.replacedByServiceId }
                                  : {}),
                              ...(row?.replacedByServiceAt
                                  ? { replacedByServiceAt: row.replacedByServiceAt }
                                  : {}),
                              ...(row?.serviceBaselinePhoto
                                  ? { serviceBaselinePhoto: row.serviceBaselinePhoto }
                                  : {}),
                          }
                        : {}),
                },
            };

            if (isLiveEntry) {
                const merged = mergeBodyConditionRowIntoEntry(displayEntry, key, row);
                setLocalEntry(merged);
                skipFormResetRef.current = true;
                onSaved?.(merged, { partial: true });
                return merged;
            }

            setSavingKey(key);
            try {
                const { data: savedRecord } = await axiosInstance.put(
                    `/AssetItem/history-record/${historyId}/body-condition`,
                    { bodyConditionReport: payload, partial: true },
                    BODY_MUTATION_CONFIG,
                );
                const merged = mergeBodyConditionRowIntoEntry(
                    savedRecord || displayEntry,
                    key,
                    row,
                );
                setLocalEntry(merged);
                skipFormResetRef.current = true;
                onSaved?.(merged, { partial: true });
                return merged;
            } catch (error) {
                toast({
                    variant: 'destructive',
                    title: 'Save failed',
                    description: error.response?.data?.message || 'Could not save this view.',
                });
                throw error;
            } finally {
                setSavingKey((current) => (current === key ? null : current));
            }
        },
        [assetHistory, displayEntry, historyEntry, isEditingDisabled, onSaved, toast, vehicle],
    );

    const handleCommentBlur = async (key, comment) => {
        if (isEditingDisabled) return;
        const previousRow = form[key] || { comment: '', photo: null };
        const trimmed = String(comment || '').trim();
        if (trimmed === String(previousRow.comment || '').trim()) return;

        const nextRow = normalizeBodyConditionFormRow({
            ...previousRow,
            comment: trimmed,
            userSelected: true,
        });
        setForm((prev) => ({ ...prev, [key]: nextRow }));
        try {
            await persistRow(key, nextRow);
        } catch {
            setForm((prev) => ({ ...prev, [key]: previousRow }));
        }
    };

    const handleChoosePreviousPhoto = async (key) => {
        if (isEditingDisabled) return;

        const baseline = previousBaseline[key] || { comment: '', photo: null };
        if (!hasAssessmentPhoto(baseline.photo)) {
            toast({
                variant: 'destructive',
                title: 'No previous image',
                description: 'There is no saved photo from the previous assignment for this view.',
            });
            return;
        }

        const previousRow = form[key] || { comment: '', photo: null, photoSource: null };
        const nextRow = normalizeBodyConditionFormRow({
            // Add from previous: copy image only — never pull previous comments.
            comment: previousRow.comment || '',
            photo: baseline.photo,
            photoSource: BODY_CONDITION_PHOTO_SOURCE.PREVIOUS,
            userSelected: true,
        });

        setForm((prev) => ({ ...prev, [key]: nextRow }));
        try {
            await persistRow(key, nextRow);
        } catch {
            setForm((prev) => ({ ...prev, [key]: previousRow }));
        }
    };

    const handleChooseNewPhoto = async (key, file) => {
        if (isEditingDisabled || photoUploadInFlightRef.current.has(key)) return;

        if (!file) return;

        const check = validateErpJpegFile(file);
        if (!check.ok) {
            toast({
                variant: 'destructive',
                title: 'Invalid file',
                description: check.message,
            });
            return;
        }

        photoUploadInFlightRef.current.add(key);
        setUploadingKey(key);
        const previousRow = form[key] || { comment: '', photo: null, photoSource: null };
        try {
            const dataUrl = await readFileAsDataUrl(file);
            const nextRow = normalizeBodyConditionFormRow({
                ...previousRow,
                photo: dataUrl,
                photoSource: BODY_CONDITION_PHOTO_SOURCE.NEW,
                userSelected: true,
            });
            setForm((prev) => ({ ...prev, [key]: nextRow }));
            await persistRow(key, nextRow);
        } catch {
            setForm((prev) => ({ ...prev, [key]: previousRow }));
        } finally {
            photoUploadInFlightRef.current.delete(key);
            setUploadingKey(null);
        }
    };

    const openPhotoViewer = (viewKey) => {
        const index = galleryItems.findIndex((item) => item.key === viewKey);
        if (index < 0) return;
        setViewerStartIndex(index);
        setViewerOpen(true);
    };

    const openCompareViewer = (viewKey) => {
        const comparison = comparisonByKey[viewKey];
        if (!comparison?.canCompare) return;
        const view = BODY_CONDITION_VIEW_FIELDS.find((field) => field.key === viewKey);
        setCompareView({
            viewLabel: view?.label || viewKey,
            previousPhoto: comparison.previousPhoto,
            currentPhoto: comparison.currentPhoto,
            previousComment: comparison.previousComment,
            currentComment: comparison.currentComment,
        });
    };

    const handleGoToApproval = async () => {
        if (inspectionHandover && sectionLocked) {
            onGoToApproval?.();
            return;
        }

        if (isEditingDisabled && !inspectionHandover) {
            onGoToApproval?.();
            return;
        }

        if (!accessoriesManagedSeparately && !isReceiverAssessmentMarkedDone(displayEntry)) {
            toast({
                variant: 'destructive',
                title: 'Vehicle Accessories required',
                description:
                    'Finish Vehicle Accessories and click Process Next before Go to Approval.',
            });
            onGoToAssessment?.();
            return;
        }

        const serverForm = buildBodyConditionEditableFormState(displayEntry, formOptions);
        const mergedForSubmit = { ...serverForm };
        BODY_CONDITION_VIEW_FIELDS.forEach((field) => {
            const localRow = form[field.key];
            if (!localRow) return;
            mergedForSubmit[field.key] = normalizeBodyConditionFormRow({
                comment: localRow.comment ?? serverForm[field.key]?.comment ?? '',
                photo: hasAssessmentPhoto(localRow.photo)
                    ? localRow.photo
                    : serverForm[field.key]?.photo ?? null,
                photoSource: localRow.photoSource ?? serverForm[field.key]?.photoSource ?? null,
            });
        });
        const submitErrors = validateBodyConditionForm(mergedForSubmit, { isFirstInspection: skipFineFlow });
        if (Object.keys(submitErrors).length > 0) {
            const needsComment = Object.values(submitErrors).some((msg) =>
                String(msg).toLowerCase().includes('comment'),
            );
            toast({
                variant: 'destructive',
                title: needsComment ? 'Comments required' : 'Body condition incomplete',
                description: needsComment
                    ? 'Add a comment for every view where you uploaded a new image.'
                    : 'Upload a photo for every vehicle view before continuing.',
            });
            return;
        }

        const historyIdRaw = historyEntry?._id;
        let historyId = historyIdRaw;
        if (String(historyId || '').startsWith('live-')) {
            const resolved = resolveHandoverDeleteHistoryId(historyEntry, vehicle, assetHistory);
            if (resolved) historyId = resolved;
        }
        const isLiveEntry = !historyId || String(historyId).startsWith('live-');

        setCompleting(true);
        try {
            const payload = buildBodyConditionPayload(mergedForSubmit);

            if (isLiveEntry) {
                toast({
                    variant: 'destructive',
                    title: 'Handover record missing',
                    description:
                        'Open this assignment from the handover history row (not Live) so photos can be saved for HR.',
                });
                return;
            }

            await axiosInstance.put(
                `/AssetItem/history-record/${historyId}/body-condition`,
                { bodyConditionReport: payload, bodyConditionCompleted: true },
                BODY_MUTATION_CONFIG,
            );
            const merged = mergeBodyConditionCompletedIntoEntry(
                mergeBodyConditionIntoEntry(displayEntry, payload),
            );
            setLocalEntry(merged);
            onSaved?.(merged);

            if (inspectionHandover) {
                toast({
                    title: 'Next step',
                    description: 'Scroll up to the summary and use Send to HR when ready.',
                });
            }
            onGoToApproval?.();
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Could not continue',
                description: error.response?.data?.message || 'Please try again.',
            });
        } finally {
            setCompleting(false);
        }
    };

    const showFooterButton = !inspectionSubmitted;
    const footerButtonLabel = (() => {
        if (inspectionHandover) {
            return sectionLocked ? 'Go to Summary' : 'Next Step';
        }
        if (sectionLocked) return 'Go to Approval';
        return 'Go to Approval';
    })();

    return (
        <>
            <FineFormCard
                title="Body Condition Report"
                subtitle={
                    inspectionHandover
                        ? 'Record each vehicle view with a photo — no fines apply during inspection'
                        : 'Each view is compared to the previous assignment handover — Previous image (no change) or New image (may be fined)'
                }
                icon={Car}
                iconBg="bg-slate-50"
                iconColor="text-slate-700"
                className="w-full"
                compact
            >
                <div className="space-y-2">
                    {bodyConditionRows.map((rowKeys) => (
                        <div key={rowKeys.join('-')} className={HANDOVER_ASSIGN_BODY_CONDITION_GRID_CLASS}>
                            {rowKeys.map((viewKey) => {
                                const view = BODY_CONDITION_VIEW_FIELDS.find((field) => field.key === viewKey);
                                if (!view) return null;
                                const comparison = skipFineFlow ? null : comparisonByKey[view.key];
                                const isWaived = skipFineFlow
                                    ? false
                                    : isHandoverItemFineWaived(
                                          handoverItemFineWaivers,
                                          'body',
                                          view.key,
                                      );
                                const isIncluded = skipFineFlow
                                    ? false
                                    : isHandoverItemFineIncluded(
                                          handoverItemFineInclusions,
                                          'body',
                                          view.key,
                                      );
                                const existingFine = skipFineFlow
                                    ? null
                                    : resolveHandoverItemFineForCard({
                                          fineIndex: handoverItemFines,
                                          fines: handoverFines,
                                          historyId: displayEntry?._id,
                                          itemType: 'body',
                                          itemKey: view.key,
                                          changed: comparison?.changed,
                                          isWaived,
                                      });
                                const formRow = form[view.key] || { comment: '', photo: null, photoSource: null };
                                const visualStatus = skipFineFlow
                                    ? 'neutral'
                                    : resolveBodyConditionCardVisualStatus({
                                          photoSource: formRow.photoSource,
                                          comparison,
                                          hasFine: Boolean(existingFine),
                                          isWaived,
                                          isIncluded,
                                          acceptedWithoutFine: comparison?.acceptedWithoutFine,
                                          hasPhoto: hasAssessmentPhoto(formRow.photo),
                                          replacedByService: formRow.replacedByService === true,
                                      });
                                const showFineAction = skipFineFlow
                                    ? false
                                    : formRow.replacedByService === true
                                      ? false
                                      : shouldShowHandoverItemFineActions({
                                          canManageItemFines,
                                          changed: comparison?.changed || visualStatus === 'changed',
                                          hasFine: Boolean(existingFine),
                                          isWaived,
                                          isIncluded,
                                      });
                                const showRemoveFromFine =
                                    showFineAction &&
                                    !isWaived &&
                                    (Boolean(existingFine) ||
                                        isIncluded ||
                                        comparison?.changed ||
                                        visualStatus === 'changed');

                                return (
                                    <ViewCellEditor
                                        key={view.key}
                                        view={view}
                                        row={formRow}
                                        previousRow={previousBaseline[view.key]}
                                        comparison={comparison}
                                        saving={savingKey === view.key}
                                        uploading={uploadingKey === view.key}
                                        readOnly={isEditingDisabled}
                                        isFirstInspection={isFirstInspection}
                                        inspectionHandover={inspectionHandover}
                                        visualStatus={visualStatus}
                                        hasFine={Boolean(existingFine)}
                                        isIncluded={isIncluded}
                                        isWaived={isWaived}
                                        showFineAction={showFineAction}
                                        showRemoveFromFine={showRemoveFromFine}
                                        onAddFine={
                                            showFineAction && !isIncluded && !existingFine
                                                ? () => {
                                                      const prevRow = previousBaseline[view.key] || {};
                                                      onOpenItemFine?.({
                                                          itemType: 'body',
                                                          itemKey: view.key,
                                                          itemLabel: view.label,
                                                          existingFine,
                                                          photo: formRow.photo,
                                                          previousPhoto: prevRow.photo,
                                                          comment: formRow.comment,
                                                          previousComment: prevRow.comment,
                                                          photoUrl: null,
                                                          previousPhotoUrl: null,
                                                          photoChanged: comparison?.photoChanged,
                                                      });
                                                  }
                                                : existingFine
                                                  ? () =>
                                                        onOpenItemFine?.({
                                                            itemType: 'body',
                                                            itemKey: view.key,
                                                            itemLabel: view.label,
                                                            existingFine,
                                                        })
                                                  : undefined
                                        }
                                        onRemoveFromFine={
                                            showRemoveFromFine
                                                ? () =>
                                                      onRemoveItemFine?.({
                                                          itemType: 'body',
                                                          itemKey: view.key,
                                                          itemLabel: view.label,
                                                          existingFine,
                                                      })
                                                : undefined
                                        }
                                        onCommentBlur={handleCommentBlur}
                                        onChoosePreviousPhoto={() => handleChoosePreviousPhoto(view.key)}
                                        onChooseNewPhoto={(file) => handleChooseNewPhoto(view.key, file)}
                                        onPhotoPreview={() => openPhotoViewer(view.key)}
                                        onCompare={() => openCompareViewer(view.key)}
                                    />
                                );
                            })}
                        </div>
                    ))}
                </div>

                {showFooterButton ? (
                    <div className="mt-6 flex justify-center border-t border-gray-100 pt-5">
                        <button
                            type="button"
                            onClick={handleGoToApproval}
                            disabled={
                                completing ||
                                (sectionLocked && inspectionHandover
                                    ? false
                                    : readOnly || !formComplete)
                            }
                            className="inline-flex min-w-[200px] items-center justify-center gap-2 rounded-lg bg-slate-900 px-6 py-2.5 text-sm font-bold uppercase tracking-wide text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            {completing ? (
                                <Loader2 size={16} className="animate-spin" />
                            ) : (
                                <ArrowUp size={16} />
                            )}
                            {footerButtonLabel}
                        </button>
                    </div>
                ) : null}
            </FineFormCard>

            <VehicleHandoverAssessmentPhotoViewer
                open={viewerOpen}
                items={galleryItems}
                startIndex={viewerStartIndex}
                onClose={() => setViewerOpen(false)}
                onCompare={(item) => {
                    if (!item?.compare) return;
                    setViewerOpen(false);
                    setCompareView({
                        viewLabel: item.compare.viewLabel,
                        previousPhoto: item.compare.previousPhoto,
                        currentPhoto: item.compare.currentPhoto,
                        previousComment: item.compare.previousComment,
                        currentComment: item.compare.currentComment,
                    });
                }}
            />

            <VehicleHandoverPhotoCompareViewer
                open={Boolean(compareView)}
                viewLabel={compareView?.viewLabel}
                previousPhoto={compareView?.previousPhoto}
                currentPhoto={compareView?.currentPhoto}
                previousComment={compareView?.previousComment}
                currentComment={compareView?.currentComment}
                onClose={() => setCompareView(null)}
            />
        </>
    );
}
