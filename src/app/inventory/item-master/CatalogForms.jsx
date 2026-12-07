'use client';

import { useEffect, useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import CatalogModal, { fieldClass, labelClass } from './CatalogModal';
import { PENDING_APPROVAL_TOAST, announcePurchaseApprovalsChanged, approvePurchaseApproval, getPurchaseApproval, isHeldApproval, rejectPurchaseApproval, updatePurchaseApproval } from '../purchaseApprovalApi';
import {
    apiMessage,
    createBrand,
    createCategory,
    createSubcategory,
    decideBrand,
    decideCategory,
    decideSubcategory,
    listBrandImages,
    listCategoryImages,
    listSubcategoryImages,
    readImageFile,
    updateBrand,
    updateCategory,
    updateSubcategory,
} from './itemMasterApi';

const MAX_PHOTO_BYTES = 1_500_000;

function FormError({ message }) {
    if (!message) return null;
    return <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{message}</p>;
}

function realRecordId(record) {
    const id = String(record?._id || '');
    return id && !id.startsWith('hold:') ? id : '';
}

function CatalogReject({ onReject }) {
    const [open, setOpen] = useState(false);
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');

    const send = async () => {
        const trimmed = reason.trim();
        if (!trimmed) {
            setMessage('A reject reason is required.');
            return;
        }
        setBusy(true);
        setMessage('');
        try {
            await onReject(trimmed);
        } catch (err) {
            setMessage(apiMessage(err, 'Could not reject this.'));
        } finally {
            setBusy(false);
        }
    };

    if (!open) {
        return (
            <button type="button" onClick={() => setOpen(true)} className="h-9 rounded-lg border border-rose-200 bg-white px-4 text-sm font-semibold text-rose-700">
                Reject
            </button>
        );
    }
    return (
        <>
            <input
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Reason"
                className="h-9 min-w-[10rem] flex-1 rounded-lg border border-[#E2E8F0] px-3 text-sm"
            />
            <button type="button" onClick={send} disabled={busy} className="h-9 rounded-lg border border-rose-200 bg-white px-4 text-sm font-semibold text-rose-700 disabled:opacity-60">
                {busy ? 'Rejecting...' : 'Reject'}
            </button>
            {message ? <p className="w-full text-right text-xs text-red-600">{message}</p> : null}
        </>
    );
}

function ModalForm({ onSubmit, onClose, saving, disabled, submitLabel = 'Create', onReject = null, viewOnly = false, children }) {
    const deciding = !viewOnly && submitLabel === 'Approve' && Boolean(onReject);
    return (
        <form onSubmit={viewOnly ? (event) => event.preventDefault() : onSubmit} className="flex min-h-0 flex-col">
            <div className="max-h-[min(32rem,calc(100dvh-11rem))] overflow-y-auto px-5 py-4">
                <fieldset disabled={viewOnly} className="min-w-0 border-0 p-0 disabled:opacity-100">
                    {children}
                </fieldset>
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[#E6EDF5] px-5 py-4">
                {viewOnly ? (
                    <button type="button" onClick={onClose} className="h-9 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white">
                        OK
                    </button>
                ) : deciding ? (
                    <>
                        <button type="submit" disabled={saving || disabled} className="h-9 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white disabled:opacity-60">
                            {saving ? 'Saving...' : 'Approve'}
                        </button>
                        <CatalogReject onReject={onReject} />
                        <button type="button" onClick={onClose} className="h-9 rounded-lg border border-[#E2E8F0] bg-white px-4 text-sm font-medium text-slate-700">
                            Cancel
                        </button>
                    </>
                ) : (
                    <>
                        <button type="button" onClick={onClose} className="h-9 rounded-lg border border-[#E2E8F0] bg-white px-4 text-sm font-medium text-slate-700">
                            Cancel
                        </button>
                        {onReject ? <CatalogReject onReject={onReject} /> : null}
                        <button type="submit" disabled={saving || disabled} className="h-9 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white disabled:opacity-60">
                            {saving ? 'Saving...' : submitLabel}
                        </button>
                    </>
                )}
            </div>
        </form>
    );
}

function imageSrc(value) {
    const text = String(value || '');
    return text.startsWith('data:image/') ? text : '';
}

function PhotoUpload({ id, file, onFile, note = '', currentName = '', currentSrc = '' }) {
    const inputRef = useRef(null);
    const [preview, setPreview] = useState('');
    const [message, setMessage] = useState('');
    const [dragOver, setDragOver] = useState(false);

    useEffect(() => {
        if (!file) {
            setPreview('');
            return undefined;
        }
        const url = URL.createObjectURL(file);
        setPreview(url);
        return () => URL.revokeObjectURL(url);
    }, [file]);

    const acceptFile = (next) => {
        if (!next) return;
        if (!next.type.startsWith('image/')) {
            if (inputRef.current) inputRef.current.value = '';
            onFile(null);
            setMessage('Choose an image file.');
            return;
        }
        if (next.size > MAX_PHOTO_BYTES) {
            if (inputRef.current) inputRef.current.value = '';
            onFile(null);
            setMessage('Image must be under 1.5 MB.');
            return;
        }
        setMessage('');
        onFile(next);
    };

    const clear = () => {
        if (inputRef.current) inputRef.current.value = '';
        setMessage('');
        onFile(null);
    };

    return (
        <div className="mt-3">
            <span className={labelClass}>
                Photo <span className="font-normal text-slate-400">(optional)</span>
            </span>
            <label
                htmlFor={id}
                onDragOver={(event) => {
                    event.preventDefault();
                    setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(event) => {
                    event.preventDefault();
                    setDragOver(false);
                    acceptFile(event.dataTransfer.files?.[0]);
                }}
                className={`flex cursor-pointer items-center gap-3 rounded-xl border border-dashed px-3 py-3 ${dragOver ? 'border-blue-500 bg-blue-50' : 'border-[#CBD5E1] bg-[#F8FAFC] hover:border-blue-400'}`}
            >
                <span className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
                    {preview || currentSrc ? (
                        <img src={preview || currentSrc} alt="" className="h-full w-full object-contain" />
                    ) : (
                        <ImagePlus size={20} className="text-slate-400" />
                    )}
                </span>
                <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-slate-700">
                        {file ? file.name : 'Drop a photo here, or browse'}
                    </span>
                    <span className="mt-0.5 block text-xs text-slate-400">PNG, JPG, or WEBP. Up to 1.5 MB.</span>
                </span>
            </label>
            <div className="mt-2 flex gap-2">
                <button
                    type="button"
                    onClick={() => inputRef.current?.click()}
                    className="h-8 rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-slate-700"
                >
                    Browse
                </button>
                {file ? (
                    <button type="button" onClick={clear} className="h-8 rounded-lg px-3 text-xs font-medium text-slate-500 hover:text-slate-800">
                        Remove
                    </button>
                ) : null}
            </div>
            {currentName && !file ? <p className="mt-1 text-xs text-slate-500">Current photo: {currentName}</p> : null}
            {note ? <p className="mt-1 text-xs text-slate-500">{note}</p> : null}
            {message ? <p className="mt-1 text-xs text-red-600">{message}</p> : null}
            <input
                ref={inputRef}
                id={id}
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(event) => acceptFile(event.target.files?.[0])}
            />
        </div>
    );
}

function finishCatalogCreate(saved, onSaved, toast) {
    if (saved?.approvalStatus === 'pending' || saved?.kind) {
        toast({
            title: 'Sent for approval',
            description: 'It stays pending until the purchase officer approves it. You can still edit or delete it.',
        });
        announcePurchaseApprovalsChanged();
    } else if (isHeldApproval(saved)) {
        toast(PENDING_APPROVAL_TOAST);
        announcePurchaseApprovalsChanged();
    }
    onSaved(saved);
}

function catalogTitle(record, editing, addLabel, editLabel) {
    if (record?.approvalId) return record.canDecide ? addLabel : editLabel;
    return editing ? editLabel : addLabel;
}

function catalogSubmitLabel(record, editing) {
    if (record?.canDecide && (record?.approvalId || (record?.approvalStatus === 'pending' && realRecordId(record)))) return 'Approve';
    return editing ? 'Save' : 'Create';
}

function canRejectCatalog(record) {
    return Boolean(record?.canDecide && (record?.approvalId || (record?.approvalStatus === 'pending' && realRecordId(record))));
}

function catalogViewOnly(record) {
    return Boolean(record?.review && !record?.canDecide);
}

const IMAGE_LOADERS = {
    category: listCategoryImages,
    subcategory: listSubcategoryImages,
    brand: listBrandImages,
};

function useCatalogPhoto(kind, record) {
    const [photo, setPhoto] = useState(() => ({
        src: imageSrc(record?.imageData),
        name: record?.imageName || '',
        data: imageSrc(record?.imageData),
    }));

    useEffect(() => {
        const direct = imageSrc(record?.imageData);
        if (direct) {
            setPhoto({ src: direct, name: record?.imageName || '', data: direct });
            return undefined;
        }
        let cancelled = false;
        const apply = (data, name) => {
            if (cancelled) return;
            const src = imageSrc(data);
            setPhoto({ src, name: name || record?.imageName || '', data: src });
        };
        if (record?.approvalId) {
            getPurchaseApproval(record.approvalId)
                .then((row) => {
                    const image = row?.payload?.image;
                    apply(image?.data, image?.name);
                })
                .catch(() => {});
        } else {
            const id = realRecordId(record);
            const load = IMAGE_LOADERS[kind];
            if (!id || !load) return undefined;
            load([id])
                .then((rows) => {
                    const match = (Array.isArray(rows) ? rows : []).find((row) => String(row._id) === id);
                    apply(match?.image, record?.imageName);
                })
                .catch(() => {});
        }
        return () => {
            cancelled = true;
        };
    }, [kind, record?.approvalId, record?._id, record?.imageData, record?.imageName]);

    return photo;
}

async function saveCatalogRecord(record, payload, updateRecord) {
    const next = { ...payload };
    if (!next.image && record?.imageData) {
        next.image = { data: record.imageData, name: record.imageName || '' };
    }
    if (record?.approvalId && record?.canDecide) {
        await updatePurchaseApproval(record.approvalId, next);
        await approvePurchaseApproval(record.approvalId);
        return { decided: true };
    }
    if (record?.approvalId) return updatePurchaseApproval(record.approvalId, next);
    return updateRecord();
}

export function AddCategoryModal({ onClose, onSaved, record = null }) {
    const { toast } = useToast();
    const editing = Boolean(realRecordId(record));
    const photo = useCatalogPhoto('category', record);
    const [name, setName] = useState(record?.name || '');
    const [file, setFile] = useState(null);
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);

    const submit = async (event) => {
        event.preventDefault();
        const trimmed = name.trim();
        if (!trimmed) {
            setError('Category name is required.');
            return;
        }
        setSaving(true);
        setError('');
        try {
            const image = await readImageFile(file, { required: false });
            const payload = image ? { name: trimmed, image } : { name: trimmed };
            const saved = await saveCatalogRecord({ ...record, imageData: photo.data, imageName: photo.name }, payload, () => (
                editing ? updateCategory(record._id, payload) : createCategory(payload)
            ));
            finishCatalogCreate(saved, onSaved, toast);
        } catch (err) {
            setError(apiMessage(err, 'Could not save the category.'));
        } finally {
            setSaving(false);
        }
    };

    const reject = async (reason) => {
        if (record?.approvalId) await rejectPurchaseApproval(record.approvalId, reason);
        else await decideCategory(record._id, { decision: 'reject', reason });
        onSaved?.({ decided: true });
    };

    return (
        <CatalogModal title={catalogTitle(record, editing, 'Add Category', 'Edit Category')} onClose={onClose}>
            <ModalForm
                onSubmit={submit}
                onClose={onClose}
                saving={saving}
                submitLabel={catalogSubmitLabel(record, editing)}
                onReject={canRejectCatalog(record) ? reject : null}
                viewOnly={catalogViewOnly(record)}
            >
                <FormError message={error} />
                <label className={labelClass} htmlFor="category-name">
                    Category name <span className="text-red-500">*</span>
                </label>
                <input
                    id="category-name"
                    className={fieldClass}
                    value={name}
                    maxLength={120}
                    autoFocus
                    autoComplete="off"
                    onChange={(event) => setName(event.target.value)}
                />
                <PhotoUpload
                    id="category-photo"
                    file={file}
                    onFile={setFile}
                    currentName={photo.name || record?.imageName || ''}
                    currentSrc={photo.src}
                    note={editing || record?.approvalId ? 'Choose a new photo only if you want to replace the current one.' : ''}
                />
            </ModalForm>
        </CatalogModal>
    );
}

export function AddSubcategoryModal({ categories = [], loadError = '', canCreateCategory = false, onClose, onSaved, onCreateCategory, record = null }) {
    const { toast } = useToast();
    const editing = Boolean(realRecordId(record));
    const photo = useCatalogPhoto('subcategory', record);
    const [categoryId, setCategoryId] = useState(record?.categoryId || '');
    const [name, setName] = useState(record?.name || '');
    const [reservationMode, setReservationMode] = useState(record?.reservationQuantity == null ? 'not_applicable' : 'count');
    const [reservationCount, setReservationCount] = useState(record?.reservationQuantity == null ? '' : String(record.reservationQuantity));
    const [file, setFile] = useState(null);
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const hasCategories = categories.length > 0;

    const submit = async (event) => {
        event.preventDefault();
        if (!hasCategories) {
            setError(loadError ? 'Categories could not be loaded.' : 'Create a category first.');
            return;
        }
        if (!categoryId) {
            setError('Category is required.');
            return;
        }
        const trimmed = name.trim();
        if (!trimmed) {
            setError('Subcategory name is required.');
            return;
        }
        let reservationQuantity = null;
        if (reservationMode === 'count') {
            const count = Number(reservationCount);
            if (reservationCount === '' || !Number.isInteger(count) || count < 0) {
                setError('Enter a whole reservation count of zero or more.');
                return;
            }
            reservationQuantity = count;
        }
        setSaving(true);
        setError('');
        try {
            const image = await readImageFile(file, { required: false });
            const payload = { name: trimmed, categoryId, reservationQuantity };
            if (image) payload.image = image;
            const saved = await saveCatalogRecord({ ...record, imageData: photo.data, imageName: photo.name }, payload, () => (
                editing ? updateSubcategory(record._id, payload) : createSubcategory(payload)
            ));
            finishCatalogCreate(saved, onSaved, toast);
        } catch (err) {
            setError(apiMessage(err, 'Could not save the subcategory.'));
        } finally {
            setSaving(false);
        }
    };

    const reject = async (reason) => {
        if (record?.approvalId) await rejectPurchaseApproval(record.approvalId, reason);
        else await decideSubcategory(record._id, { decision: 'reject', reason });
        onSaved?.({ decided: true });
    };

    return (
        <CatalogModal title={catalogTitle(record, editing, 'Add Sub Category', 'Edit Sub Category')} onClose={onClose}>
            <ModalForm
                onSubmit={submit}
                onClose={onClose}
                saving={saving}
                disabled={!hasCategories}
                submitLabel={catalogSubmitLabel(record, editing)}
                onReject={canRejectCatalog(record) ? reject : null}
                viewOnly={catalogViewOnly(record)}
            >
                <FormError message={error} />
                <span className={labelClass}>
                    Category <span className="text-red-500">*</span>
                </span>
                {hasCategories ? (
                    <select
                        id="subcategory-category"
                        className={fieldClass}
                        value={categoryId}
                        autoFocus
                        onChange={(event) => setCategoryId(event.target.value)}
                    >
                        <option value="">Select</option>
                        {categories.map((row) => (
                            <option key={row._id} value={row._id}>{row.name}</option>
                        ))}
                    </select>
                ) : loadError ? (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-800">
                        Categories could not be loaded. Try again when the list is available.
                    </div>
                ) : (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-800">
                        <p>No category. Create a category first.</p>
                        {canCreateCategory ? (
                            <button
                                type="button"
                                onClick={onCreateCategory}
                                className="mt-2 h-8 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white"
                            >
                                Create category
                            </button>
                        ) : null}
                    </div>
                )}
                <label className={`${labelClass} mt-3`} htmlFor="subcategory-name">
                    Subcategory name <span className="text-red-500">*</span>
                </label>
                <input
                    id="subcategory-name"
                    className={fieldClass}
                    value={name}
                    maxLength={120}
                    autoComplete="off"
                    disabled={!hasCategories}
                    onChange={(event) => setName(event.target.value)}
                />
                <label className={`${labelClass} mt-3`} htmlFor="subcategory-reservation">
                    Reservation quantity
                </label>
                <select
                    id="subcategory-reservation"
                    className={fieldClass}
                    value={reservationMode}
                    disabled={!hasCategories}
                    onChange={(event) => {
                        const next = event.target.value;
                        setReservationMode(next);
                        if (next !== 'count') setReservationCount('');
                    }}
                >
                    <option value="not_applicable">Not Applicable</option>
                    <option value="count">Count</option>
                </select>
                {reservationMode === 'count' ? (
                    <>
                        <label className={`${labelClass} mt-3`} htmlFor="subcategory-reservation-count">
                            Count <span className="text-red-500">*</span>
                        </label>
                        <input
                            id="subcategory-reservation-count"
                            className={fieldClass}
                            type="number"
                            min="0"
                            step="1"
                            inputMode="numeric"
                            value={reservationCount}
                            disabled={!hasCategories}
                            autoComplete="off"
                            onChange={(event) => setReservationCount(event.target.value)}
                        />
                    </>
                ) : null}
                <PhotoUpload
                    id="subcategory-photo"
                    file={file}
                    onFile={setFile}
                    currentName={photo.name || record?.imageName || ''}
                    currentSrc={photo.src}
                    note={editing || record?.approvalId ? 'Choose a new photo only if you want to replace the current one.' : ''}
                />
            </ModalForm>
        </CatalogModal>
    );
}

export function AddBrandModal({ onClose, onSaved, record = null }) {
    const { toast } = useToast();
    const editing = Boolean(realRecordId(record));
    const photo = useCatalogPhoto('brand', record);
    const [name, setName] = useState(record?.name || '');
    const [file, setFile] = useState(null);
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);

    const submit = async (event) => {
        event.preventDefault();
        const trimmed = name.trim();
        if (!trimmed) {
            setError('Brand name is required.');
            return;
        }
        setSaving(true);
        setError('');
        try {
            const image = await readImageFile(file, { required: false });
            const payload = image ? { name: trimmed, image } : { name: trimmed };
            const saved = await saveCatalogRecord({ ...record, imageData: photo.data, imageName: photo.name }, payload, () => (
                editing ? updateBrand(record._id, payload) : createBrand(payload)
            ));
            finishCatalogCreate(saved, onSaved, toast);
        } catch (err) {
            setError(apiMessage(err, 'Could not save the brand.'));
        } finally {
            setSaving(false);
        }
    };

    const reject = async (reason) => {
        if (record?.approvalId) await rejectPurchaseApproval(record.approvalId, reason);
        else await decideBrand(record._id, { decision: 'reject', reason });
        onSaved?.({ decided: true });
    };

    return (
        <CatalogModal title={catalogTitle(record, editing, 'Add Brand', 'Edit Brand')} onClose={onClose}>
            <ModalForm
                onSubmit={submit}
                onClose={onClose}
                saving={saving}
                submitLabel={catalogSubmitLabel(record, editing)}
                onReject={canRejectCatalog(record) ? reject : null}
                viewOnly={catalogViewOnly(record)}
            >
                <FormError message={error} />
                <label className={labelClass} htmlFor="brand-name">
                    Brand name <span className="text-red-500">*</span>
                </label>
                <input
                    id="brand-name"
                    className={fieldClass}
                    value={name}
                    maxLength={120}
                    autoFocus
                    autoComplete="off"
                    onChange={(event) => setName(event.target.value)}
                />
                <PhotoUpload
                    id="brand-photo"
                    file={file}
                    onFile={setFile}
                    currentName={photo.name || record?.imageName || ''}
                    currentSrc={photo.src}
                    note={editing || record?.approvalId ? 'Choose a new photo only if you want to replace the current one.' : ''}
                />
            </ModalForm>
        </CatalogModal>
    );
}
