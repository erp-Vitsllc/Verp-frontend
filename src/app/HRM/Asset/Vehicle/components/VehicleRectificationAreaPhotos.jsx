'use client';

import { Plus } from 'lucide-react';
import { ERP_JPEG_ACCEPT } from '@/utils/uploadFileTypes';

export default function VehicleRectificationAreaPhotos({
    photoItems = [],
    disabled = false,
    optional = false,
    onPreview,
    inputRef,
    onFiles,
    className = 'mt-6',
}) {
    const canAdd = !disabled && photoItems.length < 10;

    return (
        <div className={className}>
            <div className="mb-3 flex items-center justify-between gap-3">
                <h5 className="text-sm font-bold text-slate-900">
                    Rectification Area Photos
                    {optional ? <span className="font-normal text-slate-400"> (Optional)</span> : null}
                </h5>
                <span className="text-xs font-normal text-slate-400">{photoItems.length}/10 Photos</span>
            </div>
            <div className="flex flex-wrap gap-2">
                {photoItems.map((photo) => (
                    <button
                        key={photo.key}
                        type="button"
                        onClick={() => onPreview?.(photo.key)}
                        className="h-16 w-16 overflow-hidden rounded-md border border-slate-200 bg-white"
                    >
                        <img src={photo.src} alt="" className="h-full w-full object-cover" />
                    </button>
                ))}
                {canAdd ? (
                    <button
                        type="button"
                        onClick={() => inputRef?.current?.click()}
                        className="flex h-16 w-16 items-center justify-center rounded-md border border-blue-200 bg-blue-50 text-blue-500 hover:bg-blue-100"
                        aria-label="Upload rectification photo"
                    >
                        <Plus size={18} />
                    </button>
                ) : null}
            </div>
            <input
                ref={inputRef}
                type="file"
                multiple
                accept={ERP_JPEG_ACCEPT}
                className="hidden"
                disabled={disabled}
                onChange={(event) => {
                    onFiles?.(event.target.files);
                    event.target.value = '';
                }}
            />
        </div>
    );
}
