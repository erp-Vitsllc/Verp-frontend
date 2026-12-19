'use client';

import { useMemo, useRef, useState } from 'react';
import { Camera, ImageIcon, Upload, X } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { ERP_JPEG_ACCEPT, validateErpJpegFile } from '@/utils/uploadFileTypes';
import useAssessmentMediaUrl from '../hooks/useAssessmentMediaUrl';
import {
    SERVICE_BODY_PART_OPTIONS,
    SERVICE_COMPLETE_PHOTO_SLOTS,
    labelForServiceBodyPartKey,
    usedServiceBodyPartKeys,
} from '../utils/vehicleServiceNewConditionPhotos';
import { tireFieldSelect, tireUploadBtn } from '../utils/vehicleAccidentRepairDetailUi';

function directDataUrl(img) {
    if (!img?.data) return '';
    const mime = img.mimeType || 'image/jpeg';
    return `data:${mime};base64,${img.data}`;
}

function AddedPhotoThumb({ id, label, src, photo, onPreview, onRemove, disabled }) {
    const isInlineUrl =
        typeof src === 'string' &&
        (src.startsWith('data:') || src.startsWith('blob:'));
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

function SquarePhotoThumb({ id, label, src, photo, onPreview, onRemove, disabled }) {
    const isInlineUrl =
        typeof src === 'string' &&
        (src.startsWith('data:') || src.startsWith('blob:'));
    const proxyTarget = isInlineUrl ? null : photo || src || null;
    const resolved = useAssessmentMediaUrl(proxyTarget);
    const displaySrc = isInlineUrl ? src : resolved.url || '';

    return (
        <div className="relative">
            <button
                type="button"
                onClick={() => onPreview?.(id)}
                disabled={!displaySrc && !resolved.loading}
                title={label}
                className="aspect-square w-full overflow-hidden rounded-lg border border-slate-200 bg-white"
            >
                {displaySrc ? (
                    <img src={displaySrc} alt={label} className="h-full w-full object-cover" />
                ) : (
                    <span className="flex h-full items-center justify-center text-slate-300">
                        <ImageIcon size={16} />
                    </span>
                )}
            </button>
            {!disabled && onRemove ? (
                <button
                    type="button"
                    onClick={onRemove}
                    className="absolute -right-1 -top-1 rounded-full bg-white p-0.5 text-slate-400 shadow-sm ring-1 ring-slate-200 hover:bg-red-50 hover:text-red-600"
                    title="Remove"
                >
                    <X size={11} />
                </button>
            ) : null}
        </div>
    );
}

/**
 * New Condition Photos — select body part, then upload.
 * On Complete, mapped photos replace that body part on the handover report.
 */
export default function VehicleServiceNewConditionPhotoStrip({
    newImages = [],
    existingImages = [],
    resolvedExistingSrc = {},
    disabled = false,
    onPreview,
    onSetBodyPartImage,
    onClearBodyPartImage,
    appearance = 'default',
}) {
    const { toast } = useToast();
    const fileInputRef = useRef(null);
    const squareUploadKeyRef = useRef('');
    const [pendingBodyPartKey, setPendingBodyPartKey] = useState('');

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
            const inline =
                typeof resolved === 'string' &&
                (resolved.startsWith('data:') || resolved.startsWith('blob:'))
                    ? resolved
                    : '';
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
    const nextBodyPartKey = availableParts[0]?.key || '';

    if (appearance === 'squares') {
        const squareParts = SERVICE_BODY_PART_OPTIONS.slice(0, SERVICE_COMPLETE_PHOTO_SLOTS);
        const squarePartKeys = new Set(squareParts.map((part) => part.key));
        const extraRows = addedRows.filter((row) => !row.bodyPartKey || !squarePartKeys.has(row.bodyPartKey));
        const nextSquarePartKey = squareParts.find((part) => !usedKeys.has(part.key))?.key || '';
        const openSquareUpload = (bodyPartKey) => {
            squareUploadKeyRef.current = bodyPartKey;
            setPendingBodyPartKey(bodyPartKey);
            fileInputRef.current?.click();
        };

        return (
            <div>
                <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
                    {squareParts.map((part) => {
                        const row = addedRows.find((item) => item.bodyPartKey === part.key);
                        if (row) {
                            return (
                                <SquarePhotoThumb
                                    key={part.key}
                                    id={row.id}
                                    label={part.label}
                                    src={row.src}
                                    photo={row.photo}
                                    onPreview={onPreview}
                                    disabled={disabled}
                                    onRemove={
                                        row.removable
                                            ? () => onClearBodyPartImage?.(part.key)
                                            : undefined
                                    }
                                />
                            );
                        }
                        if (!disabled && part.key === nextSquarePartKey) {
                            return (
                                <button
                                    key={part.key}
                                    type="button"
                                    className="flex aspect-square items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-500 hover:bg-blue-100"
                                    aria-label={`Upload ${part.label}`}
                                    title={part.label}
                                    onClick={() => openSquareUpload(part.key)}
                                >
                                    <Camera size={18} />
                                </button>
                            );
                        }
                        if (!disabled) {
                            return (
                                <button
                                    key={part.key}
                                    type="button"
                                    className="aspect-square rounded-lg bg-slate-100 hover:bg-slate-200"
                                    aria-label={`Upload ${part.label}`}
                                    title={part.label}
                                    onClick={() => openSquareUpload(part.key)}
                                />
                            );
                        }
                        return (
                            <span
                                key={part.key}
                                title={part.label}
                                className="aspect-square rounded-lg bg-slate-100"
                            />
                        );
                    })}
                    {extraRows.map((row) => (
                        <SquarePhotoThumb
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
                <input
                    ref={fileInputRef}
                    type="file"
                    className="sr-only"
                    accept={ERP_JPEG_ACCEPT}
                    disabled={disabled}
                    onChange={(e) => {
                        handleUpload(e.target.files?.[0], squareUploadKeyRef.current || nextSquarePartKey);
                        e.target.value = '';
                    }}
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
