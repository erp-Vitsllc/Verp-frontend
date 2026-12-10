'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useToast } from '@/hooks/use-toast';
import { PENDING_APPROVAL_TOAST, announcePurchaseApprovalsChanged, updatePurchaseApproval } from '../purchaseApprovalApi';
import { PurchaseApprovalReview } from '../PurchaseApprovalBell';
import dynamic from 'next/dynamic';
import { ChevronDown, Layers, LayoutList, Link2, Network, Pencil, Phone, Plus, Search, Trash2, UserRound, X } from 'lucide-react';
import CatalogModal, { fieldClass, labelClass } from '../item-master/CatalogModal';
import { listBrands, listCategories } from '../item-master/itemMasterApi';
import { emailProblem, normalizePhone, phoneProblem } from './vendorFieldValidation';
import { createVendorContact, updateVendorContact, vendorApiMessage } from './vendorManagementApi';

const PhoneInputField = dynamic(() => import('@/components/ui/phone-input'), { ssr: false });

function emptyGroup() {
    return { mode: '', parentId: '', childIds: [] };
}

function groupsFromContact(contact) {
    const lines = (Array.isArray(contact?.lines) ? contact.lines : [])
        .filter((line) => line?.categoryId || line?.brandId);
    if (!lines.length) return [emptyGroup()];

    const brandCount = new Map();
    const categoryCount = new Map();
    lines.forEach((line) => {
        if (line.brandId) brandCount.set(line.brandId, (brandCount.get(line.brandId) || 0) + 1);
        if (line.categoryId) categoryCount.set(line.categoryId, (categoryCount.get(line.categoryId) || 0) + 1);
    });

    const brandGroups = new Map();
    const categoryGroups = new Map();
    lines.forEach((line) => {
        const brandTimes = line.brandId ? (brandCount.get(line.brandId) || 0) : 0;
        const categoryTimes = line.categoryId ? (categoryCount.get(line.categoryId) || 0) : 0;
        const leadWithBrand = Boolean(line.brandId) && (brandTimes > 1 || !line.categoryId || brandTimes >= categoryTimes);
        if (leadWithBrand) {
            const group = brandGroups.get(line.brandId) || { mode: 'brand', parentId: line.brandId, childIds: [] };
            if (line.categoryId && !group.childIds.includes(line.categoryId)) group.childIds.push(line.categoryId);
            brandGroups.set(line.brandId, group);
            return;
        }
        if (!line.categoryId) return;
        const group = categoryGroups.get(line.categoryId) || { mode: 'category', parentId: line.categoryId, childIds: [] };
        if (line.brandId && !group.childIds.includes(line.brandId)) group.childIds.push(line.brandId);
        categoryGroups.set(line.categoryId, group);
    });

    const groups = [...brandGroups.values(), ...categoryGroups.values()];
    return groups.length ? groups : [emptyGroup()];
}

function pairsFromGroups(groups) {
    const pairs = [];
    groups.forEach((group) => {
        if (!group.mode || !group.parentId) return;
        const children = [...new Set(group.childIds.map((id) => String(id || '').trim()).filter(Boolean))];
        if (!children.length) {
            pairs.push(group.mode === 'brand'
                ? { brandId: group.parentId, categoryId: '' }
                : { categoryId: group.parentId, brandId: '' });
            return;
        }
        children.forEach((childId) => {
            pairs.push(group.mode === 'brand'
                ? { brandId: group.parentId, categoryId: childId }
                : { categoryId: group.parentId, brandId: childId });
        });
    });
    return pairs;
}

function optionName(options, id) {
    const key = String(id || '');
    return options.find((option) => String(option._id) === key)?.name || '';
}

function savedNameMap(contact, idKey, nameKey) {
    const map = new Map();
    (Array.isArray(contact?.lines) ? contact.lines : []).forEach((line) => {
        const id = String(line?.[idKey] || '').trim();
        const name = String(line?.[nameKey] || '').trim();
        if (id && name) map.set(id, name);
    });
    return map;
}

function CategoryGlyph({ name, size = 16 }) {
    const text = String(name || '').toLowerCase();
    const className = 'shrink-0';
    if (/(phone|telephone|voip|pbx)/.test(text)) return <Phone size={size} className={className} />;
    if (/(network|switch|wifi|wireless|router)/.test(text)) return <Network size={size} className={className} />;
    if (/(cabl|cable|fiber|fibre|wire)/.test(text)) return <Link2 size={size} className={className} />;
    return <Layers size={size} className={className} />;
}

function availableOptions(options, childIds) {
    const taken = new Set(childIds.filter(Boolean).map((id) => String(id)));
    return options.filter((option) => !taken.has(String(option._id)));
}

function ChildRows({ label, required = false, addLabel, values, options, savedNames, disabled, onPick, onRemove, rowIcon: RowIcon, hideLabel = false }) {
    const [picking, setPicking] = useState(false);
    const filled = values
        .map((id, index) => ({ id: String(id || '').trim(), index }))
        .filter((row) => row.id);
    const remaining = availableOptions(options, values);

    return (
        <div className="min-w-0">
            {hideLabel ? null : (
                <span className={labelClass}>
                    {label}
                    {required ? <span className="text-red-500"> *</span> : null}
                </span>
            )}
            <div className="space-y-2">
                {filled.map((row) => (
                    <div key={`${row.id}-${row.index}`} className="flex h-10 items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3">
                        <RowIcon size={15} className="shrink-0 text-slate-400" />
                        <span className="min-w-0 flex-1 truncate text-sm text-slate-700">
                            {optionName(options, row.id) || savedNames.get(row.id) || 'Selected'}
                        </span>
                        <button
                            type="button"
                            onClick={() => onRemove(row.index)}
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-red-600"
                            aria-label={`Remove ${addLabel.replace(/^Add\s+/i, '').toLowerCase()}`}
                        >
                            <Trash2 size={15} />
                        </button>
                    </div>
                ))}
                {picking ? (
                    <SearchSelect
                        label={addLabel.replace(/^Add\s+/i, '')}
                        showLabel={false}
                        startOpen
                        value=""
                        options={remaining}
                        placeholder={`Select ${addLabel.replace(/^Add\s+/i, '').toLowerCase()}`}
                        disabled={disabled}
                        onChange={(id) => {
                            if (id) onPick(id);
                            setPicking(false);
                        }}
                        onDismiss={() => setPicking(false)}
                    />
                ) : (
                    <button
                        type="button"
                        onClick={() => setPicking(true)}
                        disabled={disabled || remaining.length === 0}
                        className="inline-flex h-9 items-center gap-1 rounded-lg border border-blue-600 bg-white px-3 text-sm font-medium text-blue-600 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        <Plus size={14} />
                        {addLabel}
                    </button>
                )}
            </div>
        </div>
    );
}

function SearchSelect({ label, value, options, placeholder, disabled, onChange, onDismiss, showLabel = true, required = false, fallbackName = '', startOpen = false, leadingIcon: LeadingIcon = null }) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [menu, setMenu] = useState(null);
    const rootRef = useRef(null);
    const buttonRef = useRef(null);
    const startedRef = useRef(false);
    const onDismissRef = useRef(onDismiss);

    useEffect(() => {
        onDismissRef.current = onDismiss;
    }, [onDismiss]);
    const selected = options.find((option) => String(option._id) === String(value || '')) || null;
    const shownName = selected?.name || fallbackName || '';
    const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase();
        if (!needle) return options;
        return options.filter((option) => String(option.name || '').toLowerCase().includes(needle));
    }, [options, query]);

    useEffect(() => {
        if (!startOpen || startedRef.current || !buttonRef.current) return undefined;
        startedRef.current = true;
        const rect = buttonRef.current.getBoundingClientRect();
        const openUp = window.innerHeight - rect.bottom < 280 && rect.top > 280;
        const width = Math.max(rect.width, 220);
        const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
        setMenu({
            top: openUp ? rect.top - 4 : rect.bottom + 4,
            left,
            width,
            openUp,
        });
        setOpen(true);
        return undefined;
    }, [startOpen]);

    useEffect(() => {
        if (!open) return undefined;
        const onPointerDown = (event) => {
            if (!rootRef.current?.contains(event.target)) {
                setOpen(false);
                setQuery('');
                onDismissRef.current?.();
            }
        };
        document.addEventListener('mousedown', onPointerDown);
        return () => document.removeEventListener('mousedown', onPointerDown);
    }, [open]);

    function close() {
        setOpen(false);
        setQuery('');
        onDismissRef.current?.();
    }

    function choose(id) {
        onChange(id);
        close();
    }

    function toggle(event) {
        if (disabled) return;
        if (open) {
            close();
            return;
        }
        const rect = event.currentTarget.getBoundingClientRect();
        const openUp = window.innerHeight - rect.bottom < 280 && rect.top > 280;
        const width = Math.max(rect.width, 220);
        const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
        setMenu({
            top: openUp ? rect.top - 4 : rect.bottom + 4,
            left,
            width,
            openUp,
        });
        setOpen(true);
    }

    return (
        <div ref={rootRef} className="relative">
            {showLabel ? (
                <span className={labelClass}>
                    {label}
                    {required ? <span className="text-red-500"> *</span> : null}
                </span>
            ) : null}
            <button
                ref={buttonRef}
                type="button"
                disabled={disabled}
                aria-label={label}
                aria-haspopup="listbox"
                aria-expanded={open}
                onClick={toggle}
                className={`${fieldClass} flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:bg-slate-50`}
            >
                <span className="flex min-w-0 items-center gap-2">
                    {LeadingIcon ? <LeadingIcon size={16} className="shrink-0 text-slate-400" /> : null}
                    <span className={`min-w-0 truncate ${shownName ? 'text-slate-800' : 'text-slate-400'}`}>
                        {disabled && !shownName ? 'Loading...' : shownName || placeholder}
                    </span>
                </span>
                <ChevronDown size={16} className={`shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
            </button>
            {open && menu ? (
                <div
                    className="fixed z-[100] overflow-hidden rounded-lg border border-[#E2E8F0] bg-white shadow-lg"
                    style={{
                        top: menu.top,
                        left: menu.left,
                        width: menu.width,
                        transform: menu.openUp ? 'translateY(-100%)' : undefined,
                    }}
                >
                    <div className="border-b border-[#E6EDF5] p-2">
                        <label className="relative block">
                            <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                autoFocus
                                value={query}
                                onChange={(event) => setQuery(event.target.value)}
                                placeholder={`Search ${label.toLowerCase()}`}
                                aria-label={`Search ${label}`}
                                className="h-9 w-full rounded-md border border-[#E2E8F0] bg-white pl-8 pr-3 text-sm text-slate-800 outline-none focus:border-blue-500"
                                onKeyDown={(event) => {
                                    if (event.key === 'Escape') {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        close();
                                        return;
                                    }
                                    if (event.key === 'Enter') {
                                        event.preventDefault();
                                        if (filtered.length === 1) choose(filtered[0]._id);
                                    }
                                }}
                            />
                        </label>
                    </div>
                    <ul role="listbox" aria-label={label} className="max-h-52 overflow-y-auto py-1">
                        <li>
                            <button
                                type="button"
                                role="option"
                                aria-selected={!value}
                                onClick={() => choose('')}
                                className={`block w-full truncate px-3 py-2 text-left text-sm ${!value ? 'bg-blue-50 font-medium text-blue-700' : 'text-slate-500 hover:bg-slate-50'}`}
                            >
                                {placeholder}
                            </button>
                        </li>
                        {filtered.length === 0 ? (
                            <li className="px-3 py-2 text-sm text-slate-500">No matches.</li>
                        ) : filtered.map((option) => (
                            <li key={option._id}>
                                <button
                                    type="button"
                                    role="option"
                                    aria-selected={String(option._id) === String(value || '')}
                                    onClick={() => choose(option._id)}
                                    className={`block w-full truncate px-3 py-2 text-left text-sm ${String(option._id) === String(value || '') ? 'bg-blue-50 font-medium text-blue-700' : 'text-slate-800 hover:bg-slate-50'}`}
                                >
                                    {option.name}
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>
            ) : null}
        </div>
    );
}

function GroupCard({
    group,
    brands,
    categories,
    loading,
    savedBrandNames,
    savedCategoryNames,
    canRemove,
    onChooseBrand,
    onChooseCategory,
    onAddChild,
    onRemoveChild,
    onRemove,
}) {
    const brandSelected = group.mode === 'brand' && Boolean(group.parentId);
    const categorySelected = group.mode === 'category' && Boolean(group.parentId);
    const brandName = brandSelected
        ? (optionName(brands, group.parentId) || savedBrandNames.get(String(group.parentId)) || '')
        : '';
    const categoryName = categorySelected
        ? (optionName(categories, group.parentId) || savedCategoryNames.get(String(group.parentId)) || '')
        : '';
    const title = categorySelected
        ? `${categoryName || 'Category'} Brands`
        : (brandName ? `Brand & Category – ${brandName}` : 'Brand & Category');
    const hasChildren = group.childIds.some((id) => String(id || '').trim());

    if (brandSelected && !hasChildren) {
        return (
            <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1 space-y-2">
                    <SearchSelect
                        label="Brand"
                        showLabel={false}
                        leadingIcon={Link2}
                        value={group.parentId}
                        fallbackName={brandName}
                        options={brands}
                        placeholder="Select a brand"
                        disabled={loading}
                        onChange={onChooseBrand}
                    />
                    <ChildRows
                        hideLabel
                        label="Categories"
                        addLabel="Add Category"
                        values={group.childIds}
                        options={categories}
                        savedNames={savedCategoryNames}
                        disabled={loading}
                        onPick={onAddChild}
                        onRemove={onRemoveChild}
                        rowIcon={Layers}
                    />
                </div>
                {canRemove ? (
                    <button
                        type="button"
                        onClick={onRemove}
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        aria-label={`Remove ${brandName || 'brand'}`}
                    >
                        <X size={16} />
                    </button>
                ) : null}
            </div>
        );
    }

    return (
        <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
            <div className="flex items-center justify-between gap-3 bg-[#EAF2FF] px-4 py-2.5">
                <div className="flex min-w-0 items-center gap-2 text-blue-700">
                    {categorySelected ? <CategoryGlyph name={categoryName} /> : <LayoutList size={16} className="shrink-0" />}
                    <h3 className="truncate text-sm font-semibold">{title}</h3>
                </div>
                {canRemove ? (
                    <button
                        type="button"
                        onClick={onRemove}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-white hover:text-slate-800"
                        aria-label={`Remove ${title}`}
                    >
                        <X size={16} />
                    </button>
                ) : null}
            </div>
            <div className="grid items-start gap-4 p-4 sm:grid-cols-2">
                <div className="min-w-0">
                    {categorySelected ? (
                        <SearchSelect
                            label="Category"
                            required
                            value={group.parentId}
                            fallbackName={categoryName}
                            options={categories}
                            placeholder="Select a category"
                            disabled={loading}
                            onChange={onChooseCategory}
                        />
                    ) : (
                        <SearchSelect
                            label="Brand"
                            required={brandSelected}
                            value={brandSelected ? group.parentId : ''}
                            fallbackName={brandName}
                            options={brands}
                            placeholder="Select a brand"
                            disabled={loading}
                            onChange={onChooseBrand}
                        />
                    )}
                </div>
                <div className="min-w-0">
                    {brandSelected ? (
                        <ChildRows
                            label={brandName ? `${brandName} Categories` : 'Categories'}
                            addLabel="Add Category"
                            values={group.childIds}
                            options={categories}
                            savedNames={savedCategoryNames}
                            disabled={loading}
                            onPick={onAddChild}
                            onRemove={onRemoveChild}
                            rowIcon={Layers}
                        />
                    ) : categorySelected ? (
                        <ChildRows
                            label="Brands"
                            required
                            addLabel="Add Brand"
                            values={group.childIds}
                            options={brands}
                            savedNames={savedBrandNames}
                            disabled={loading}
                            onPick={onAddChild}
                            onRemove={onRemoveChild}
                            rowIcon={Pencil}
                        />
                    ) : (
                        <SearchSelect
                            label="Category"
                            value=""
                            options={categories}
                            placeholder="Select a category"
                            disabled={loading}
                            onChange={onChooseCategory}
                        />
                    )}
                </div>
            </div>
        </section>
    );
}

export default function AddContactModal({ vendorId, contact, onClose, onSaved, approval = null }) {
    const { toast } = useToast();
    const [name, setName] = useState(contact?.name || '');
    const [designation, setDesignation] = useState(contact?.designation || '');
    const [email, setEmail] = useState(contact?.emails?.[0] || '');
    const [phone, setPhone] = useState(() => normalizePhone(contact?.phones?.[0] || ''));
    const [groups, setGroups] = useState(() => groupsFromContact(contact));
    const [categories, setCategories] = useState([]);
    const [brands, setBrands] = useState([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [showRequired, setShowRequired] = useState(false);
    const emailError = !email.trim()
        ? (showRequired ? 'Email is required.' : '')
        : emailProblem(email);
    const phoneError = !phone.trim()
        ? (showRequired ? 'Phone number is required.' : '')
        : phoneProblem(phone);
    const savedBrandNames = useMemo(() => savedNameMap(contact, 'brandId', 'brandName'), [contact]);
    const savedCategoryNames = useMemo(() => savedNameMap(contact, 'categoryId', 'categoryName'), [contact]);
    const editingContact = Boolean(contact?.id || contact?.action === 'update');

    useEffect(() => {
        let cancelled = false;
        Promise.all([listCategories(), listBrands()])
            .then(([categoryRows, brandRows]) => {
                if (cancelled) return;
                setCategories(Array.isArray(categoryRows) ? categoryRows : []);
                setBrands(Array.isArray(brandRows) ? brandRows : []);
            })
            .catch((loadError) => {
                if (!cancelled) setError(vendorApiMessage(loadError, 'Could not load categories.'));
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    function updateGroup(index, patch) {
        setGroups((current) => current.map((group, groupIndex) => (
            groupIndex === index ? { ...group, ...patch } : group
        )));
    }

    function chooseFirst(index, mode, id) {
        if (!id) return;
        updateGroup(index, { mode, parentId: id, childIds: [] });
    }

    function setParent(index, id) {
        if (!id) {
            updateGroup(index, { mode: '', parentId: '', childIds: [] });
            return;
        }
        updateGroup(index, { parentId: id });
    }

    function addChildValue(index, id) {
        const nextId = String(id || '').trim();
        if (!nextId) return;
        setGroups((current) => current.map((group, groupIndex) => {
            if (groupIndex !== index) return group;
            const childIds = group.childIds.map((childId) => String(childId || '').trim()).filter(Boolean);
            if (childIds.includes(nextId)) return group;
            return { ...group, childIds: [...childIds, nextId] };
        }));
    }

    function removeChild(index, childIndex) {
        setGroups((current) => current.map((group, groupIndex) => {
            if (groupIndex !== index) return group;
            return { ...group, childIds: group.childIds.filter((_, currentIndex) => currentIndex !== childIndex) };
        }));
    }

    function removeGroup(index) {
        setGroups((current) => {
            const next = current.filter((_, groupIndex) => groupIndex !== index);
            return next.length ? next : [emptyGroup()];
        });
    }

    const reviewing = Boolean(approval?.id);
    const canReviseApproval = reviewing && Boolean(approval?.canDecide);

    function contactPayload() {
        const missingEmail = !email.trim() ? 'Email is required.' : emailProblem(email);
        const missingPhone = !phone.trim() ? 'Phone number is required.' : phoneProblem(phone);
        if (!name.trim() || missingEmail || missingPhone) {
            setShowRequired(true);
            setError(!name.trim() ? 'Name is required.' : (missingEmail || missingPhone));
            return null;
        }
        const pairs = pairsFromGroups(groups);
        const rows = pairs.length ? pairs : [{ categoryId: '', brandId: '' }];
        const entries = rows.map((row, index) => ({
            email: index === 0 ? email.trim() : '',
            phone: index === 0 ? phone.trim() : '',
            categoryId: row.categoryId,
            brandId: row.brandId,
        }));
        const payload = { name: name.trim(), designation: designation.trim(), entries };
        if (contact?.action === 'update') {
            payload.action = 'update';
            if (contact.id) payload.contactId = String(contact.id);
        }
        return payload;
    }

    async function savePendingEdits() {
        const payload = contactPayload();
        if (!payload) return false;
        setError('');
        await updatePurchaseApproval(approval.id, payload);
        announcePurchaseApprovalsChanged();
        return true;
    }

    async function onSubmit(event) {
        event.preventDefault();
        if (reviewing && !canReviseApproval) return;
        setSaving(true);
        try {
            if (canReviseApproval) {
                const updated = await savePendingEdits();
                if (updated) {
                    toast({
                        title: 'Contact updated',
                        description: 'The pending contact was updated. You can approve it now.',
                    });
                }
                return;
            }
            const payload = contactPayload();
            if (!payload) return;
            const saved = contact?.id
                ? await updateVendorContact(vendorId, contact.id, payload)
                : await createVendorContact(vendorId, payload);
            if (saved?.pendingApproval) {
                toast(PENDING_APPROVAL_TOAST);
                announcePurchaseApprovalsChanged();
            }
            onSaved();
        } catch (saveError) {
            setError(vendorApiMessage(saveError, 'Could not save this contact.'));
        } finally {
            setSaving(false);
        }
    }

    return (
        <CatalogModal
            title={editingContact ? 'Edit Contact' : 'Add Contact'}
            subtitle={editingContact ? 'Update brands and categories for this contact.' : 'Add brands and categories for this contact.'}
            icon={<UserRound size={18} />}
            onClose={onClose}
            extraWide
        >
            <form onSubmit={onSubmit} className="flex min-h-0 flex-col overflow-hidden">
                <fieldset disabled={reviewing && !canReviseApproval} className="max-h-[min(42rem,calc(100dvh-16rem))] min-w-0 overflow-y-auto border-0 px-5 py-4 disabled:opacity-100">
                    {canReviseApproval ? (
                        <p className="mb-3 text-sm text-slate-500">Update these details if needed, then approve.</p>
                    ) : null}
                    {error ? <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p> : null}
                    <div className="grid gap-3 sm:grid-cols-2">
                        <label className="block">
                            <span className={labelClass}>Name</span>
                            <input className={fieldClass} value={name} onChange={(event) => setName(event.target.value)} />
                        </label>
                        <label className="block">
                            <span className={labelClass}>Designation</span>
                            <input className={fieldClass} value={designation} onChange={(event) => setDesignation(event.target.value)} />
                        </label>
                    </div>

                    <div className="mt-4 rounded-xl border border-[#E6EDF5] p-3">
                        <p className="mb-3 text-sm font-medium text-slate-700">Contact details</p>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <label className="block">
                                <span className={labelClass}>Email <span className="text-red-500">*</span></span>
                                <input
                                    className={`${fieldClass} ${emailError ? 'border-red-400' : ''}`}
                                    type="email"
                                    inputMode="email"
                                    autoComplete="email"
                                    value={email}
                                    onChange={(event) => setEmail(event.target.value)}
                                />
                                {emailError ? <p className="mt-1 text-xs text-red-600">{emailError}</p> : null}
                            </label>
                            <div className="min-w-0">
                                <span className={labelClass}>Phone <span className="text-red-500">*</span></span>
                                <PhoneInputField
                                    label=""
                                    defaultCountry="AE"
                                    value={phone}
                                    required={false}
                                    disabled={reviewing && !canReviseApproval}
                                    showValidatedBadge={false}
                                    placeholder="Phone number"
                                    onChange={(value) => setPhone(value || '')}
                                />
                                {phoneError ? <p className="mt-1 text-xs text-red-600">{phoneError}</p> : null}
                            </div>
                        </div>
                    </div>

                    <div className="mt-4">
                        <p className="text-sm text-slate-500">Choose a brand first and add categories beside it, or a category first and add brands beside it.</p>
                        <div className="mt-3 space-y-4">
                            {groups.map((group, index) => (
                                <GroupCard
                                    key={`${group.mode}-${group.parentId}-${index}`}
                                    group={group}
                                    brands={brands}
                                    categories={categories}
                                    loading={loading}
                                    savedBrandNames={savedBrandNames}
                                    savedCategoryNames={savedCategoryNames}
                                    canRemove={Boolean(group.mode && group.parentId) || groups.length > 1}
                                    onChooseBrand={(brandId) => (
                                        group.mode === 'brand'
                                            ? setParent(index, brandId)
                                            : chooseFirst(index, 'brand', brandId)
                                    )}
                                    onChooseCategory={(categoryId) => (
                                        group.mode === 'category'
                                            ? setParent(index, categoryId)
                                            : chooseFirst(index, 'category', categoryId)
                                    )}
                                    onAddChild={(id) => addChildValue(index, id)}
                                    onRemoveChild={(childIndex) => removeChild(index, childIndex)}
                                    onRemove={() => removeGroup(index)}
                                />
                            ))}
                        </div>
                        <button
                            type="button"
                            onClick={() => setGroups((current) => [...current, emptyGroup()])}
                            className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg border border-blue-600 bg-white px-3 text-sm font-medium text-blue-600 hover:bg-blue-50"
                        >
                            <Plus size={14} />
                            Add brand or category
                        </button>
                    </div>
                </fieldset>
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[#E6EDF5] px-5 py-4">
                    <button type="button" onClick={onClose} className="h-10 rounded-lg border border-[#E2E8F0] bg-white px-5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                        {reviewing && !canReviseApproval ? 'Close' : 'Cancel'}
                    </button>
                    {canReviseApproval ? (
                        <button type="submit" disabled={saving} className="h-9 rounded-lg border border-[#E2E8F0] bg-white px-4 text-sm font-semibold text-slate-700 disabled:opacity-60">
                            {saving ? 'Saving...' : 'Update'}
                        </button>
                    ) : null}
                    {canReviseApproval ? (
                        <PurchaseApprovalReview
                            id={approval.id}
                            disabled={saving}
                            beforeApprove={savePendingEdits}
                            onDone={() => onSaved?.()}
                        />
                    ) : reviewing ? null : (
                    <button type="submit" disabled={saving} className="h-10 rounded-lg bg-blue-600 px-6 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
                        {saving ? 'Saving...' : 'OK'}
                    </button>
                    )}
                </div>
            </form>
        </CatalogModal>
    );
}
