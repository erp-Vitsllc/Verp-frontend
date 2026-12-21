'use client';

import { Camera } from 'lucide-react';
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
    const photoSlotCount = Math.max(10, photoItems.length);

    return (
        <div className={className}>
            <div className="mb-3 flex items-center justify-between gap-3">
                <h5 className="text-sm font-bold text-slate-900">
                    Rectification Area Photos
                    {optional ? <span className="font-normal text-slate-400"> (Optional)</span> : null}
                </h5>
                <span className="text-xs font-normal text-slate-400">{photoItems.length}/10 Photos</span>
            </div>
            <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
                {Array.from({ length: photoSlotCount }, (_, index) => {
                    const photo = photoItems[index];
                    const camera = !photo && index === photoItems.length && !disabled && photoItems.length < 10;
                    if (photo) {
                        return (
                            <button
                                key={photo.key}
                                type="button"
                                onClick={() => onPreview?.(photo.key)}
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
                                onClick={() => inputRef?.current?.click()}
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
