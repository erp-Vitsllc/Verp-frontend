'use client';

import { useMemo, useRef, useState } from 'react';
import { ChevronDown, ImageIcon, Loader2, Upload, X } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { ERP_JPEG_ACCEPT, validateErpJpegFile } from '@/utils/uploadFileTypes';
import useAssessmentMediaUrl from '../hooks/useAssessmentMediaUrl';
import {
    SERVICE_BODY_PART_OPTIONS,
    SERVICE_NEW_CONDITION_PHOTO_SLOTS,
    findNewConditionImageForBodyPart,
    labelForServiceBodyPartKey,
    usedServiceBodyPartKeys,
} from '../utils/vehicleServiceNewConditionPhotos';
import { tireFieldSelect, tireUploadBtn } from '../utils/vehicleAccidentRepairDetailUi';
import {
    HANDOVER_BODY_CONDITION_GRID_CLASS,
    HANDOVER_BODY_CONDITION_PHOTO_BOX_CLASS,
} from '../utils/vehicleHandoverReceiverAssessment';
import VehicleHandoverPhotoCompareViewer from './VehicleHandoverPhotoCompareViewer';

const COMPLETE_CONDITION_GRID_CLASS = 'grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7';
const COMPLETE_CONDITION_PHOTO_BOX_CLASS =
    'h-[88px] min-h-[88px] max-h-[88px] w-full shrink-0 overflow-hidden rounded-lg';

function directDataUrl(img) {
    if (!img?.data) return '';
    const mime = img.mimeType || 'image/jpeg';
    return `data:${mime};base64,${img.data}`;
}

function isInlinePhotoSrc(value) {
    return typeof value === 'string' && (value.startsWith('data:') || value.startsWith('blob:'));
}

function AddedPhotoThumb({ id, label, src, photo, onPreview, onRemove, disabled }) {
    const isInlineUrl = isInlinePhotoSrc(src);
    // Bare storage keys / objects go through the proxy; never use raw Wasabi http in <img>.
    const proxyTarget = isInlineUrl ? null : photo || src || null;
    const resolved = useAssessmentMediaUrl(proxyTarget);
    const displaySrc = isInlineUrl ? src : resolved.url || '';

    return (
        <div className="relative w-[112px] shrink-0">
            <button
                type="button"
                onClick={() => onPreview?.(id)}
                disabled={!displaySrc && !resolved.loading}
                className="h-[96px] w-full overflow-hidden rounded-md border border-gray-200 bg-gray-50"
            >
                {displaySrc ? (
                    <img src={displaySrc} alt={label} className="h-full w-full object-cover" />
                ) : (
                    <span className="flex h-full items-center justify-center text-gray-300">
                        <ImageIcon size={18} />
                    </span>
                )}
            </button>
            <p className="mt-1 truncate text-center text-[calc(11px*var(--erp-ui))] font-semibold text-gray-800" title={label}>
                {label}
            </p>
            {!disabled && onRemove ? (
                <button
                    type="button"
                    onClick={onRemove}
                    className="absolute -right-1 -top-1 rounded-full bg-white p-0.5 text-gray-400 shadow-sm ring-1 ring-gray-200 hover:bg-red-50 hover:text-red-600"
                    title="Remove"
                >
                    <X size={11} />
                </button>
            ) : null}
        </div>
    );
}

function HandoverViewPhoto({ label, src, photo, greyed = false }) {
    const isInlineUrl = isInlinePhotoSrc(src);
    const proxyTarget = isInlineUrl ? null : photo || src || null;
    const resolved = useAssessmentMediaUrl(proxyTarget);
    const displaySrc = isInlineUrl ? src : resolved.url || '';

    if (resolved.loading && !displaySrc) {
        return (
            <span className="flex h-full items-center justify-center text-slate-400">
                <Loader2 size={18} className="animate-spin" />
            </span>
        );
    }

    if (displaySrc) {
        return (
            <img
                src={displaySrc}
                alt={label}
                className={`h-full w-full object-cover object-center ${greyed ? 'grayscale' : ''}`}
            />
        );
    }

    return (
        <span className="flex h-full flex-col items-center justify-center gap-1 text-slate-300">
            <ImageIcon size={18} strokeWidth={1.5} />
        </span>
    );
}

function HandoverViewCell({
    part,
    photo,
    src,
    previewId,
    disabled,
    replaced,
    fresh,
    canCompare,
    photoBoxClass,
    onPreview,
    onCompare,
    onUpload,
    onClear,
}) {
    const hasPhoto = Boolean(src || photo);
    const borderClass = fresh ? 'border-emerald-300' : 'border-slate-200';

    return (
        <div className="min-w-0">
            <div className={`relative ${photoBoxClass} border ${borderClass} bg-slate-50`}>
                <button
                    type="button"
                    onClick={() => {
                        if (!hasPhoto) {
                            if (!disabled) onUpload?.(part.key);
                            return;
                        }
                        if (canCompare) {
                            onCompare?.(part.key);
                            return;
                        }
                        onPreview?.(previewId);
                    }}
                    className="absolute inset-0 overflow-hidden text-left"
                    aria-label={hasPhoto ? (canCompare ? `Compare ${part.label}` : `View ${part.label}`) : `Upload ${part.label}`}
                    title={part.label}
                >
                    <HandoverViewPhoto label={part.label} src={src} photo={photo} greyed={hasPhoto && !fresh} />
                </button>
                <button
                    type="button"
                    onClick={() => onUpload?.(part.key)}
                    disabled={disabled}
                    className="absolute bottom-1.5 right-1.5 z-10 inline-flex items-center gap-1 rounded-md bg-white/95 px-1.5 py-1 text-[calc(9px*var(--erp-ui))] font-bold uppercase tracking-wide text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
                    aria-label={`Upload ${part.label}`}
                    title={`Upload ${part.label}`}
                >
                    <Upload size={11} />
                    {hasPhoto ? 'Change' : 'Upload'}
                </button>
                {!disabled && replaced && onClear ? (
                    <button
                        type="button"
                        onClick={onClear}
                        className="absolute right-1.5 top-1.5 z-10 rounded-full bg-white p-0.5 text-slate-400 shadow-sm ring-1 ring-slate-200 hover:bg-red-50 hover:text-red-600"
                        title="Remove uploaded photo"
                    >
                        <X size={11} />
                    </button>
                ) : null}
            </div>
            <p
                className="mt-1.5 truncate text-center text-[calc(11px*var(--erp-ui))] font-normal text-slate-600"
                title={part.label}
            >
                {part.label}
            </p>
        </div>
    );
}

function resolvePreviousViewMedia({
    bodyPartKey,
    existingImages,
    resolvedExistingSrc,
    handoverPhotosByKey,
}) {
    const existingIndex = (existingImages || []).findIndex(
        (img) => String(img?.bodyPartKey || '').trim() === bodyPartKey,
    );
    if (existingIndex >= 0) {
        const img = existingImages[existingIndex];
        const resolved = resolvedExistingSrc[`existing-${existingIndex}`] || '';
        return {
            photo: img,
            src: isInlinePhotoSrc(resolved) ? resolved : '',
        };
    }

    const handover = handoverPhotosByKey?.[bodyPartKey];
    if (handover?.photo) {
        return {
            photo: handover.photo,
            src: '',
        };
    }

    return {
        photo: null,
        src: '',
    };
}

function resolveCompleteViewMedia({
    bodyPartKey,
    newImages,
    existingImages,
    resolvedExistingSrc,
    handoverPhotosByKey,
}) {
    const uploaded = findNewConditionImageForBodyPart(newImages, bodyPartKey);
    if (uploaded) {
        return {
            photo: uploaded,
            src: directDataUrl(uploaded),
            previewId: `view-${bodyPartKey}`,
            replaced: true,
            fresh: true,
        };
    }

    const savedOnThisService = (existingImages || []).some(
        (img) => String(img?.bodyPartKey || '').trim() === bodyPartKey,
    );
    const previous = resolvePreviousViewMedia({
        bodyPartKey,
        existingImages,
        resolvedExistingSrc,
        handoverPhotosByKey,
    });
    return {
        photo: previous.photo,
        src: previous.src,
        previewId: `view-${bodyPartKey}`,
        replaced: false,
        // Saved complete-service photos are already the new condition for this visit.
        fresh: savedOnThisService,
    };
}

function hasPreviousViewMedia(previous) {
    return Boolean(previous?.photo || previous?.src);
}

/**
 * New Condition Photos — select body part, then upload.
 * On Complete, mapped photos replace that body part on the handover report.
 */
export default function VehicleServiceNewConditionPhotoStrip({
    newImages = [],
    existingImages = [],
    resolvedExistingSrc = {},
    handoverPhotosByKey = {},
    disabled = false,
    onPreview,
    onSetBodyPartImage,
    onClearBodyPartImage,
    appearance = 'default',
    collapsible = false,
    photoCount = 0,
    photoSlots = SERVICE_NEW_CONDITION_PHOTO_SLOTS,
}) {
    const { toast } = useToast();
    const fileInputRef = useRef(null);
    const squareUploadKeyRef = useRef('');
    const [pendingBodyPartKey, setPendingBodyPartKey] = useState('');
    const [photosOpen, setPhotosOpen] = useState(true);
    const [compareView, setCompareView] = useState(null);

    const usedKeys = useMemo(() => {
        const used = usedServiceBodyPartKeys(newImages);
        (existingImages || []).forEach((img) => {
            const key = String(img?.bodyPartKey || '').trim();
            if (key) used.add(key);
        });
        return used;
    }, [newImages, existingImages]);

    const availableParts = useMemo(
        () => SERVICE_BODY_PART_OPTIONS.filter((opt) => !usedKeys.has(opt.key)),
        [usedKeys],
    );

    const addedRows = useMemo(() => {
        const rows = [];
        (existingImages || []).forEach((img, idx) => {
            const key = String(img?.bodyPartKey || '').trim();
            const resolved = resolvedExistingSrc[`existing-${idx}`] || '';
            const inline = isInlinePhotoSrc(resolved) ? resolved : '';
            rows.push({
                id: `existing-${idx}`,
                bodyPartKey: key,
                label: key ? labelForServiceBodyPartKey(key) || key : img?.name || `Saved ${idx + 1}`,
                src: inline,
                photo: img,
                removable: false,
            });
        });
        (newImages || []).forEach((img, idx) => {
            const key = String(img?.bodyPartKey || '').trim();
            rows.push({
                id: `new-${idx}`,
                bodyPartKey: key,
                label: key ? labelForServiceBodyPartKey(key) || key : img?.name || `New ${idx + 1}`,
                src: directDataUrl(img),
                photo: img,
                removable: true,
            });
        });
        return rows;
    }, [existingImages, newImages, resolvedExistingSrc]);

    const handleUpload = (file, bodyPartKey = '') => {
        if (!file) return;
        const key = String(bodyPartKey || pendingBodyPartKey || '').trim();
        if (!key) {
            toast({
                variant: 'destructive',
                title: 'Select body part',
                description: 'Choose a body part first, then upload the image.',
            });
            return;
        }

        const check = validateErpJpegFile(file);
        if (!check.ok) {
            toast({
                variant: 'destructive',
                title: 'Invalid file',
                description: check.message || 'JPEG under 2 MB required.',
            });
            return;
        }

        const reader = new FileReader();
        reader.onload = () => {
            const dataUrl = String(reader.result || '');
            const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
            onSetBodyPartImage?.(key, {
                name: file.name,
                data: base64,
                mimeType: file.type || 'image/jpeg',
                bodyPartKey: key,
                photoSource: 'new',
            });
            setPendingBodyPartKey('');
            const previous = resolvePreviousViewMedia({
                bodyPartKey: key,
                existingImages,
                resolvedExistingSrc,
                handoverPhotosByKey,
            });
            if (hasPreviousViewMedia(previous)) {
                setCompareView({
                    viewLabel: labelForServiceBodyPartKey(key) || key,
                    previousPhoto: previous.src ? null : previous.photo,
                    previousPhotoUrl: previous.src || null,
                    currentPhotoUrl: dataUrl,
                });
            }
        };
        reader.onerror = () => {
            toast({
                variant: 'destructive',
                title: 'Upload failed',
                description: 'Could not read the selected image.',
            });
        };
        reader.readAsDataURL(file);
    };

    const canUpload = !disabled && Boolean(pendingBodyPartKey) && availableParts.length > 0;

    if (appearance === 'squares' || appearance === 'handover') {
        const openViewUpload = (bodyPartKey) => {
            squareUploadKeyRef.current = bodyPartKey;
            setPendingBodyPartKey(bodyPartKey);
            fileInputRef.current?.click();
        };

        const mappedKeys = new Set(SERVICE_BODY_PART_OPTIONS.map((part) => part.key));
        const extraRows = addedRows.filter((row) => !row.bodyPartKey || !mappedKeys.has(row.bodyPartKey));
        const showPhotos = !collapsible || photosOpen;
        const completeLook = appearance === 'handover';
        const gridClass = completeLook ? COMPLETE_CONDITION_GRID_CLASS : HANDOVER_BODY_CONDITION_GRID_CLASS;
        const photoBoxClass = completeLook ? COMPLETE_CONDITION_PHOTO_BOX_CLASS : HANDOVER_BODY_CONDITION_PHOTO_BOX_CLASS;

        const openCompareForPart = (bodyPartKey) => {
            const uploaded = findNewConditionImageForBodyPart(newImages, bodyPartKey);
            const previous = resolvePreviousViewMedia({
                bodyPartKey,
                existingImages,
                resolvedExistingSrc,
                handoverPhotosByKey,
            });
            if (!uploaded || !hasPreviousViewMedia(previous)) return;
            setCompareView({
                viewLabel: labelForServiceBodyPartKey(bodyPartKey) || bodyPartKey,
                previousPhoto: previous.src ? null : previous.photo,
                previousPhotoUrl: previous.src || null,
                currentPhotoUrl: directDataUrl(uploaded),
            });
        };

        return (
            <div>
                {collapsible ? (
                    <button
                        type="button"
                        className="flex w-full items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-left"
                        onClick={() => setPhotosOpen((prev) => !prev)}
                        aria-expanded={photosOpen}
                    >
                        <span className="min-w-0 flex-1 text-sm font-semibold text-slate-800">New Condition Photos</span>
                        <span className="shrink-0 text-xs font-normal text-slate-400">
                            {photoCount}/{photoSlots} Photos
                        </span>
                        <ChevronDown
                            size={16}
                            className={`shrink-0 text-slate-400 transition ${photosOpen ? 'rotate-180' : ''}`}
                        />
                    </button>
                ) : null}
                {showPhotos ? (
                    <>
                        <div className={`${gridClass}${collapsible ? ' mt-3' : ''}`}>
                            {SERVICE_BODY_PART_OPTIONS.map((part) => {
                                const media = resolveCompleteViewMedia({
                                    bodyPartKey: part.key,
                                    newImages,
                                    existingImages,
                                    resolvedExistingSrc,
                                    handoverPhotosByKey,
                                });
                                const previous = resolvePreviousViewMedia({
                                    bodyPartKey: part.key,
                                    existingImages,
                                    resolvedExistingSrc,
                                    handoverPhotosByKey,
                                });
                                return (
                                    <HandoverViewCell
                                        key={part.key}
                                        part={part}
                                        photo={media.photo}
                                        src={media.src}
                                        previewId={media.previewId}
                                        disabled={disabled}
                                        replaced={media.replaced}
                                        fresh={media.fresh}
                                        canCompare={media.replaced && hasPreviousViewMedia(previous)}
                                        photoBoxClass={photoBoxClass}
                                        onPreview={onPreview}
                                        onCompare={openCompareForPart}
                                        onUpload={openViewUpload}
                                        onClear={() => onClearBodyPartImage?.(part.key)}
                                    />
                                );
                            })}
                        </div>
                        {extraRows.length ? (
                            <div className="mt-3 flex flex-wrap gap-3">
                                {extraRows.map((row) => (
                                    <AddedPhotoThumb
                                        key={row.id}
                                        id={row.id}
                                        label={row.label}
                                        src={row.src}
                                        photo={row.photo}
                                        onPreview={onPreview}
                                        disabled={disabled}
                                        onRemove={
                                            row.removable && row.bodyPartKey
                                                ? () => onClearBodyPartImage?.(row.bodyPartKey)
                                                : undefined
                                        }
                                    />
                                ))}
                            </div>
                        ) : null}
                    </>
                ) : null}
                <input
                    ref={fileInputRef}
                    type="file"
                    className="sr-only"
                    accept={ERP_JPEG_ACCEPT}
                    disabled={disabled}
                    onChange={(e) => {
                        handleUpload(e.target.files?.[0], squareUploadKeyRef.current);
                        e.target.value = '';
                    }}
                />
                <VehicleHandoverPhotoCompareViewer
                    open={Boolean(compareView)}
                    viewLabel={compareView?.viewLabel}
                    previousPhoto={compareView?.previousPhoto}
                    currentPhoto={compareView?.currentPhoto}
                    previousPhotoUrl={compareView?.previousPhotoUrl}
                    currentPhotoUrl={compareView?.currentPhotoUrl}
                    onClose={() => setCompareView(null)}
                />
            </div>
        );
    }

    return (
        <div className="space-y-2.5">
            {!disabled ? (
                <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-[180px] flex-1">
                        <select
                            className={tireFieldSelect}
                            value={pendingBodyPartKey}
                            onChange={(e) => setPendingBodyPartKey(e.target.value)}
                            disabled={disabled || !availableParts.length}
                            aria-label="Body part"
                        >
                            <option value="">Select body part</option>
                            {availableParts.map((opt) => (
                                <option key={opt.key} value={opt.key}>
                                    {opt.label}
                                </option>
                            ))}
                        </select>
                    </div>
                    <label
                        className={`${tireUploadBtn} ${!canUpload ? 'pointer-events-none opacity-50' : ''}`}
                    >
                        <Upload size={14} />
                        Upload
                        <input
                            ref={fileInputRef}
                            type="file"
                            className="sr-only"
                            accept={ERP_JPEG_ACCEPT}
                            disabled={!canUpload}
                            onChange={(e) => {
                                handleUpload(e.target.files?.[0]);
                                e.target.value = '';
                            }}
                        />
                    </label>
                </div>
            ) : null}

            {addedRows.length ? (
                <div className="flex flex-wrap gap-3">
                    {addedRows.map((row) => (
                        <AddedPhotoThumb
                            key={row.id}
                            id={row.id}
                            label={row.label}
                            src={row.src}
                            photo={row.photo}
                            onPreview={onPreview}
                            disabled={disabled}
                            onRemove={
                                row.removable && row.bodyPartKey
                                    ? () => onClearBodyPartImage?.(row.bodyPartKey)
                                    : undefined
                            }
                        />
                    ))}
                </div>
            ) : null}
        </div>
    );
}
