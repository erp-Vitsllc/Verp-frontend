'use client';

import { Plus, X } from 'lucide-react';
import { ERP_JPEG_ACCEPT } from '@/utils/uploadFileTypes';

export default function VehicleRectificationAreaPhotos({
    photoItems = [],
    disabled = false,
    optional = false,
    onPreview,
    onRemove,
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
            <div className="flex flex-wrap gap-2 pt-1.5 pr-1">
                {photoItems.map((photo) => (
                    <div key={photo.key} className="relative h-16 w-16">
                        <button
                            type="button"
                            onClick={() => onPreview?.(photo.key)}
                            className="h-16 w-16 overflow-hidden rounded-md border border-slate-200 bg-white"
                        >
                            <img src={photo.src} alt="" className="h-full w-full object-cover" />
                        </button>
                        {!disabled && onRemove ? (
                            <button
                                type="button"
                                onClick={() => onRemove(photo.key)}
                                className="absolute -right-1 -top-1 rounded-full bg-white p-0.5 text-gray-400 shadow-sm ring-1 ring-gray-200 hover:bg-red-50 hover:text-red-600"
                                title="Remove"
                                aria-label="Remove photo"
                            >
                                <X size={11} />
                            </button>
                        ) : null}
                    </div>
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
