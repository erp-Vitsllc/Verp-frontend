'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Boxes, Check, Eye, FileText, Pencil, Plus, Printer, RotateCcw, Store, Trash2, Upload, X } from 'lucide-react';
import { downloadPurchaseBillPdf } from './purchaseBillPdf';
import { useToast } from '@/hooks/use-toast';
import { useInventoryAccess } from './itemMasterAccess';
import { listVendors } from '../vendor-management/vendorManagementApi';
import { ERP_PDF_ACCEPT, validateErpPdfFile } from '@/utils/uploadFileTypes';
import {
    apiMessage,
    getStockApprovalContext,
    getStockEntry,
    listBrands,
    listCategories,
    listStockOptions,
    listSubcategories,
    rejectStockEntry,
    saveStockEntry,
} from './itemMasterApi';

const fieldClass = 'h-10 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-slate-800 outline-none focus:border-indigo-500 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-700';

function formatViewDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!match) return '';
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}
const PURCHASER_REQUIRED = 'Add purchaser on workflow. Then only can create or submit. Else Draft or Cancel.';

function sameId(left, right) {
    return String(left || '') === String(right || '');
}

function cleanText(value) {
    return String(value || '').trim().replace(/\s+/g, ' ');
}

function sameText(left, right) {
    return cleanText(left) === cleanText(right);
}

function namesEqual(left, right) {
    return cleanText(left).toLowerCase() === cleanText(right).toLowerCase();
}

function rowById(rows, id) {
    return rows.find((row) => sameId(row._id, id));
}

function itemLabel(item) {
    return item.itemName || item.description || 'Item';
}

function modelOwners(model, rows) {
    const text = cleanText(model);
    if (!text) return [];
    return rows.filter((row) => namesEqual(row.modelNumber, text));
}

function ownedModel(model, rows) {
    return modelOwners(model, rows).find((row) => !row.pendingStock) || null;
}

function itemStillVisible(item, nextCategory, nextSub) {
    if (!item) return false;
    if (nextCategory && !sameId(item.categoryId, nextCategory)) return false;
    if (nextSub && !sameId(item.subcategoryId, nextSub)) return false;
    return true;
}

function preferredStockItem(rows) {
    return rows.find((row) => !row.pendingStock) || rows[0] || null;
}

function uniqueItemsByName(rows) {
    const groups = new Map();
    rows.forEach((item) => {
        const key = cleanText(itemLabel(item)).toLowerCase();
        if (!key) return;
        const group = groups.get(key);
        if (group) group.push(item);
        else groups.set(key, [item]);
    });
    return [...groups.values()].map((group) => preferredStockItem(group)).filter(Boolean);
}

function stockItemForName(rows, name, { categoryId = '', subcategoryId = '', brandId = '', modelNumber = '' } = {}) {
    let matches = rows.filter((item) => namesEqual(itemLabel(item), name));
    if (!matches.length) return null;
    if (categoryId) {
        matches = matches.filter((item) => sameId(item.categoryId, categoryId));
        if (!matches.length) return null;
    }
    if (subcategoryId) {
        matches = matches.filter((item) => sameId(item.subcategoryId, subcategoryId));
        if (!matches.length) return null;
    }
    if (brandId) {
        const next = matches.filter((item) => sameId(item.brandId, brandId));
        if (!next.length) return null;
        matches = next;
    }
    const model = cleanText(modelNumber);
    if (model) {
        const exact = matches.filter((item) => namesEqual(item.modelNumber, model));
        if (exact.length) matches = exact;
        else {
            const open = matches.filter((item) => !cleanText(item.modelNumber));
            if (!open.length) return null;
            matches = open;
        }
    }
    return preferredStockItem(matches);
}

function formItemStillFits(item, { categoryId = '', subcategoryId = '', brandId = '', itemName = '' } = {}) {
    if (!item) return false;
    if (categoryId && !sameId(item.categoryId, categoryId)) return false;
    if (subcategoryId && !sameId(item.subcategoryId, subcategoryId)) return false;
    if (brandId && !sameId(item.brandId, brandId)) return false;
    if (itemName && !namesEqual(itemLabel(item), itemName)) return false;
    return true;
}

function modelIsPrefix(stored, typed) {
    const model = cleanText(stored).toLowerCase();
    const needle = cleanText(typed).toLowerCase();
    return Boolean(model && needle && model.startsWith(needle));
}

function existingItemForForm(rows, { itemId = '', itemText = '', categoryId = '', subcategoryId = '', brandId = '', modelNumber = '' } = {}) {
    const model = cleanText(modelNumber);
    const itemName = cleanText(itemText);
    const filters = { categoryId, subcategoryId, brandId, itemName };
    if (model) {
        const owners = modelOwners(model, rows);
        const owner = owners.find((row) => !row.pendingStock) || (owners.length === 1 ? owners[0] : null);
        if (owner && namesEqual(owner.modelNumber, model)) {
            return formItemStillFits(owner, filters) ? owner : null;
        }
    }
    const held = rows.find((row) => sameId(row._id, itemId));
    if (held && formItemStillFits(held, filters)) {
        const heldModel = cleanText(held.modelNumber);
        if (!model || !heldModel || namesEqual(heldModel, model) || modelIsPrefix(heldModel, model)) return held;
    }
    if (!itemName) return null;
    const picked = stockItemForName(rows, itemName, { categoryId, subcategoryId, brandId, modelNumber: model });
    if (!picked || !formItemStillFits(picked, filters)) return null;
    const pickedModel = cleanText(picked.modelNumber);
    if (model && pickedModel && !namesEqual(pickedModel, model) && !modelIsPrefix(pickedModel, model)) return null;
    return picked;
}

function stockAmountLabel(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '0';
    return (Math.round(number * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function lineMarkedByError(message, line, index) {
    const text = String(message || '');
    if (!text) return false;
    const model = cleanText(line?.modelNumber);
    const modelError = /model no/i.test(text);
    if (modelError && !model) return false;
    const row = text.match(/\brow\s+(\d+)\b/i);
    if (row && Number(row[1]) === index + 1) return true;
    if (!model) return false;
    return [...text.matchAll(/"([^"]+)"/g)].some((match) => namesEqual(match[1], model));
}

function lineAlreadyAdded(lines, candidate) {
    const model = cleanText(candidate?.modelNumber);
    const itemId = cleanText(candidate?.itemId);
    return (lines || []).some((line) => {
        if (itemId && sameId(line.itemId, itemId)) return true;
        if (model && namesEqual(line.modelNumber, model)) return true;
        return false;
    });
}

function requestId() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return `stock-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function money(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '0.00';
    return number.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function lineTotal(quantity, unitPrice) {
    const qty = Number(quantity);
    const price = Number(unitPrice);
    if (!Number.isFinite(qty) || !Number.isFinite(price)) return 0;
    return Math.round(qty * price * 100) / 100;
}

function readBillFile(file) {
    if (!file) return Promise.resolve(null);
    const check = validateErpPdfFile(file);
    if (!check.ok) return Promise.reject(new Error(check.message));
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve({
            name: file.name,
            mimeType: 'application/pdf',
            data: String(reader.result || ''),
        });
        reader.onerror = () => reject(new Error('Could not read the file.'));
        reader.readAsDataURL(file);
    });
}

function TypeSuggest({ label, text, options, placeholder, onText, onPick, onCommit, required = false }) {
    const rootRef = useRef(null);
    const menuRef = useRef(null);
    const [open, setOpen] = useState(false);
    const [menuStyle, setMenuStyle] = useState(null);
    const [active, setActive] = useState(0);
    const needle = cleanText(text).toLowerCase();
    const shown = needle
        ? options.filter((option) => {
            const labelText = cleanText(option.label).toLowerCase();
            const extra = cleanText(option.searchText).toLowerCase();
            return labelText.includes(needle) || (extra && extra.includes(needle));
        })
        : options;

    useEffect(() => {
        setActive(0);
    }, [needle, shown.length]);

    useLayoutEffect(() => {
        if (!open) return undefined;
        const place = () => {
            const rect = rootRef.current?.getBoundingClientRect();
            if (!rect) return;
            setMenuStyle({
                position: 'fixed',
                top: rect.bottom + 4,
                left: rect.left,
                width: rect.width,
                zIndex: 80,
            });
        };
        place();
        window.addEventListener('resize', place);
        window.addEventListener('scroll', place, true);
        return () => {
            window.removeEventListener('resize', place);
            window.removeEventListener('scroll', place, true);
        };
    }, [open, text]);

    useEffect(() => {
        if (!open) return undefined;
        const close = (event) => {
            if (rootRef.current?.contains(event.target)) return;
            if (menuRef.current?.contains(event.target)) return;
            setOpen(false);
        };
        document.addEventListener('mousedown', close);
        return () => document.removeEventListener('mousedown', close);
    }, [open]);

    const pick = (option) => {
        onPick(option.value);
        setOpen(false);
    };

    const menu = open && menuStyle && shown.length ? createPortal(
        <ul
            ref={menuRef}
            style={menuStyle}
            className="max-h-56 overflow-y-auto rounded-lg border border-[#E6EDF5] bg-white py-1 shadow-lg"
            onMouseDown={(event) => event.preventDefault()}
        >
            {shown.map((option, index) => (
                <li key={`${option.label}:${option.value}`}>
                    <button
                        type="button"
                        onMouseEnter={() => setActive(index)}
                        onClick={() => pick(option)}
                        className={`w-full px-3 py-2 text-left text-sm ${index === active ? 'bg-blue-600 text-white' : 'text-slate-700'}`}
                    >
                        {option.label}
                    </button>
                </li>
            ))}
        </ul>,
        document.body,
    ) : null;

    return (
        <label ref={rootRef} className="relative block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">
                {label}
                {required ? <span className="text-red-500"> *</span> : null}
            </span>
            <input
                value={text}
                placeholder={placeholder}
                autoComplete="off"
                aria-expanded={open}
                aria-autocomplete="list"
                onChange={(event) => {
                    onText(event.target.value);
                    setOpen(true);
                }}
                onFocus={() => setOpen(true)}
                onBlur={() => {
                    setOpen(false);
                    onCommit?.(text);
                }}
                onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                        event.stopPropagation();
                        setOpen(false);
                        return;
                    }
                    if (!open || shown.length === 0) return;
                    if (event.key === 'ArrowDown') {
                        event.preventDefault();
                        setActive((current) => (current + 1) % shown.length);
                    } else if (event.key === 'ArrowUp') {
                        event.preventDefault();
                        setActive((current) => (current - 1 + shown.length) % shown.length);
                    } else if (event.key === 'Enter') {
                        event.preventDefault();
                        pick(shown[Math.min(active, shown.length - 1)]);
                    }
                }}
                className={fieldClass}
            />
            {menu}
        </label>
    );
}

export default function AddStockModal({
    onClose,
    onSaved,
    reviewEntryId = '',
    editEntryId = '',
    viewOnly = false,
    allowEdit = false,
    vendorName = '',
    paymentTermsLabel = '',
    billStatus = '',
}) {
    const { toast } = useToast();
    const access = useInventoryAccess();
    const [categories, setCategories] = useState([]);
    const [subcategories, setSubcategories] = useState([]);
    const [brands, setBrands] = useState([]);
    const [items, setItems] = useState([]);
    const [categoryId, setCategoryId] = useState('');
    const [categoryText, setCategoryText] = useState('');
    const [subcategoryId, setSubcategoryId] = useState('');
    const [subcategoryText, setSubcategoryText] = useState('');
    const [brandId, setBrandId] = useState('');
    const [brandText, setBrandText] = useState('');
    const [itemId, setItemId] = useState('');
    const [itemText, setItemText] = useState('');
    const [modelNumber, setModelNumber] = useState('');
    const [purchaseSource, setPurchaseSource] = useState('vendor');
    const [vendors, setVendors] = useState([]);
    const [vendorId, setVendorId] = useState('');
    const [vendorText, setVendorText] = useState(vendorName);
    const [paymentTerms, setPaymentTerms] = useState(paymentTermsLabel);
    const [purchaseDate, setPurchaseDate] = useState('');
    const [billNo, setBillNo] = useState('');
    const [lpoNo, setLpoNo] = useState('');
    const [note, setNote] = useState('');
    const [lines, setLines] = useState([]);
    const [editingKey, setEditingKey] = useState('');
    const [attachment, setAttachment] = useState(null);
    const [dragOver, setDragOver] = useState(false);
    const [entryId, setEntryId] = useState('');
    const [clientRequestId, setClientRequestId] = useState(requestId);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [directPost, setDirectPost] = useState(false);
    const [purchaserAssigned, setPurchaserAssigned] = useState(true);
    const [approverName, setApproverName] = useState('');
    const [submittedByName, setSubmittedByName] = useState('');
    const [loadedStatus, setLoadedStatus] = useState('');
    const [editPending, setEditPending] = useState(false);
    const sourceEntryId = reviewEntryId || editEntryId;
    const officerCanDecide = directPost && !viewOnly && (loadedStatus === 'pending' || editPending);
    const locked = Boolean(viewOnly)
        || (!officerCanDecide && Boolean(reviewEntryId))
        || (!officerCanDecide && Boolean(editEntryId) && loadedStatus !== '' && loadedStatus !== 'draft' && !allowEdit);
    const resubmitOnly = !officerCanDecide && !directPost && !viewOnly && Boolean(sourceEntryId) && loadedStatus !== '' && loadedStatus !== 'draft';
    const showLineActions = !locked;
    const fileRef = useRef(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    useEffect(() => {
        let cancelled = false;
        Promise.all([
            listCategories(),
            listSubcategories(),
            listBrands(),
            listStockOptions(),
            listVendors({ limit: 0 }).catch(() => ({ vendors: [] })),
        ])
            .then(async ([categoryResult, subcategoryResult, brandResult, stockResult, vendorResult]) => {
                if (cancelled) return;
                const vendorRows = Array.isArray(vendorResult?.vendors) ? vendorResult.vendors : [];
                setCategories(Array.isArray(categoryResult) ? categoryResult : []);
                setSubcategories(Array.isArray(subcategoryResult) ? subcategoryResult : []);
                setBrands(Array.isArray(brandResult) ? brandResult : []);
                setItems(Array.isArray(stockResult?.items) ? stockResult.items : []);
                setVendors(vendorRows);
                const context = await getStockApprovalContext().catch(() => null);
                if (cancelled) return;
                setDirectPost(Boolean(context?.isPurchaseOfficer));
                setPurchaserAssigned(context?.hasPurchaseOfficer !== false);
                setApproverName(context?.officerName || '');
                if (!sourceEntryId) return;
                const entry = await getStockEntry(sourceEntryId);
                if (cancelled) return;
                const proposed = !viewOnly && entry.editPending && entry.pendingEdit ? entry.pendingEdit : null;
                const shown = proposed || entry;
                const vendor = vendorRows.find((row) => sameId(row.id, shown.vendorId));
                setLoadedStatus(entry.status || '');
                setEditPending(Boolean(entry.editPending));
                setEntryId(String(entry._id || ''));
                setClientRequestId(entry.clientRequestId || requestId());
                setPurchaseSource(shown.purchaseSource === 'manual' ? 'manual' : 'vendor');
                setVendorId(shown.vendorId || '');
                setVendorText(vendor?.name || vendorName || '');
                setPaymentTerms(vendor?.paymentTerms || paymentTermsLabel || '');
                setPurchaseDate(shown.purchaseDate || '');
                setBillNo(shown.billNo || '');
                setLpoNo(shown.lpoNo || '');
                setNote(shown.note || '');
                setLines((shown.lines || []).map((line, index) => ({ ...line, key: `${entry._id}-${index}` })));
                setAttachment(shown.attachment?.name ? shown.attachment : null);
                setApproverName(entry.approverName || context?.officerName || '');
                setSubmittedByName(proposed?.submittedByName || entry.submittedByName || '');
            })
            .catch((err) => {
                if (!cancelled) setError(apiMessage(err, 'Could not load stock options.'));
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [paymentTermsLabel, sourceEntryId, vendorName, viewOnly]);

    useEffect(() => {
        const onKey = (event) => {
            if (event.key === 'Escape') onCloseRef.current();
        };
        window.addEventListener('keydown', onKey);
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            window.removeEventListener('keydown', onKey);
            document.body.style.overflow = previousOverflow;
        };
    }, []);

    const categoryOptions = useMemo(() => (
        categories.map((row) => ({ value: String(row._id), label: row.name || 'Category' }))
    ), [categories]);

    const subcategoryOptions = useMemo(() => {
        const rows = categoryId
            ? subcategories.filter((row) => sameId(row.categoryId, categoryId))
            : subcategories;
        return rows.map((row) => ({ value: String(row._id), label: row.name || 'Sub category' }));
    }, [subcategories, categoryId]);

    const brandOptions = useMemo(() => (
        brands.map((row) => ({ value: String(row._id), label: row.name || 'Brand' }))
    ), [brands]);

    const openItems = useMemo(
        () => items.filter((item) => !lineAlreadyAdded(lines, {
            itemId: item._id,
            modelNumber: item.modelNumber,
            itemName: itemLabel(item),
            categoryId: item.categoryId,
            subcategoryId: item.subcategoryId,
            brandId: item.brandId,
        })),
        [items, lines],
    );

    const scopedItems = useMemo(
        () => openItems.filter((item) => itemStillVisible(item, categoryId, subcategoryId)),
        [openItems, categoryId, subcategoryId],
    );

    const itemOptions = useMemo(
        () => uniqueItemsByName(scopedItems).map((item) => ({
            value: String(item._id),
            label: itemLabel(item),
            searchText: item.itemName || item.description || itemLabel(item),
        })),
        [scopedItems],
    );

    const modelOptions = useMemo(() => {
        const name = cleanText(itemText);
        const held = items.find((row) => sameId(row._id, itemId));
        const itemName = held && (!name || namesEqual(itemLabel(held), name))
            ? itemLabel(held)
            : (name && scopedItems.some((item) => namesEqual(itemLabel(item), name)) ? name : '');
        const typedBrand = cleanText(brandText);
        const brandName = !brandId && brands.some((row) => namesEqual(row.name, typedBrand)) ? typedBrand : '';
        const values = new Set();
        scopedItems.forEach((item) => {
            if (brandId && !sameId(item.brandId, brandId)) return;
            if (brandName && !namesEqual(item.brandName, brandName)) return;
            if (itemName && !namesEqual(itemLabel(item), itemName)) return;
            const model = cleanText(item.modelNumber);
            if (model) values.add(model);
        });
        return [...values].sort((left, right) => left.localeCompare(right)).map((model) => ({ value: model, label: model }));
    }, [brandId, brandText, brands, itemId, itemText, items, scopedItems]);

    const existingStockItem = useMemo(
        () => existingItemForForm(items, {
            itemId,
            itemText,
            categoryId,
            subcategoryId,
            brandId,
            modelNumber,
        }),
        [items, itemId, itemText, categoryId, subcategoryId, brandId, modelNumber],
    );
    const existingStockLabel = existingStockItem ? stockAmountLabel(existingStockItem.availableQuantity) : '';

    const keepOrClearItem = (nextCategory, nextSub, nextBrand) => {
        const selected = items.find((row) => sameId(row._id, itemId));
        if (!itemStillVisible(selected, nextCategory, nextSub)) {
            setItemId('');
            if (selected) setItemText('');
        }
        const owner = ownedModel(modelNumber, items);
        if (!owner) return;
        const categoryChanged = String(nextCategory || '') !== String(categoryId || '');
        const subChanged = String(nextSub || '') !== String(subcategoryId || '');
        const brandChanged = String(nextBrand || '') !== String(brandId || '');
        if (categoryChanged || subChanged || brandChanged) setModelNumber('');
    };

    const chooseCategory = (nextId) => {
        const category = rowById(categories, nextId);
        const sub = rowById(subcategories, subcategoryId);
        const nextSub = sub && sameId(sub.categoryId, nextId) ? subcategoryId : '';
        setCategoryId(nextId);
        setCategoryText(category?.name || '');
        setSubcategoryId(nextSub);
        if (!nextSub) setSubcategoryText('');
        keepOrClearItem(nextId, nextSub, brandId);
    };

    const typeCategory = (text) => {
        setCategoryText(text);
        const selected = rowById(categories, categoryId);
        if (selected && namesEqual(selected.name, text)) return;
        setCategoryId('');
        setSubcategoryId('');
        setSubcategoryText('');
        keepOrClearItem('', '', brandId);
    };

    const commitCategory = (text) => {
        const name = cleanText(text);
        setCategoryText(name);
        const selected = rowById(categories, categoryId);
        if (selected && namesEqual(selected.name, name)) return;
        const matches = categories.filter((row) => namesEqual(row.name, name));
        if (matches.length === 1) chooseCategory(String(matches[0]._id));
        else {
            setCategoryId('');
            if (ownedModel(modelNumber, items)) setModelNumber('');
        }
    };

    const chooseSubcategory = (nextId) => {
        const sub = rowById(subcategories, nextId);
        const nextCategory = sub?.categoryId ? String(sub.categoryId) : categoryId;
        const category = rowById(categories, nextCategory);
        setCategoryId(nextCategory);
        if (category?.name) setCategoryText(category.name);
        setSubcategoryId(nextId);
        setSubcategoryText(sub?.name || '');
        keepOrClearItem(nextCategory, nextId, brandId);
    };

    const typeSubcategory = (text) => {
        setSubcategoryText(text);
        const selected = rowById(subcategories, subcategoryId);
        if (selected && namesEqual(selected.name, text)) return;
        setSubcategoryId('');
        keepOrClearItem(categoryId, '', brandId);
    };

    const commitSubcategory = (text) => {
        const name = cleanText(text);
        setSubcategoryText(name);
        const selected = rowById(subcategories, subcategoryId);
        if (selected && namesEqual(selected.name, name)) return;
        const pool = categoryId
            ? subcategories.filter((row) => sameId(row.categoryId, categoryId))
            : subcategories;
        const matches = pool.filter((row) => namesEqual(row.name, name));
        if (matches.length === 1) chooseSubcategory(String(matches[0]._id));
        else {
            setSubcategoryId('');
            if (ownedModel(modelNumber, items)) setModelNumber('');
        }
    };

    const chooseBrand = (nextId) => {
        const brand = rowById(brands, nextId);
        setBrandId(nextId);
        setBrandText(brand?.name || '');
        keepOrClearItem(categoryId, subcategoryId, nextId);
    };

    const typeBrand = (text) => {
        setBrandText(text);
        const selected = rowById(brands, brandId);
        if (selected && namesEqual(selected.name, text)) return;
        if (ownedModel(modelNumber, items)) setModelNumber('');
        if (selected) setBrandId('');
    };

    const commitBrand = (text) => {
        const name = cleanText(text);
        setBrandText(name);
        const selected = rowById(brands, brandId);
        if (selected && namesEqual(selected.name, name)) return;
        const matches = brands.filter((row) => namesEqual(row.name, name));
        if (matches.length === 1) chooseBrand(String(matches[0]._id));
        else {
            setBrandId('');
            if (ownedModel(modelNumber, items)) setModelNumber('');
        }
    };

    const chooseItem = (nextId) => {
        const item = items.find((row) => sameId(row._id, nextId));
        if (!item) {
            setItemId('');
            return;
        }
        const nextCategory = String(item.categoryId || '');
        const nextSub = String(item.subcategoryId || '');
        setCategoryId(nextCategory);
        setSubcategoryId(nextSub);
        setCategoryText(item.categoryName || rowById(categories, nextCategory)?.name || '');
        setSubcategoryText(item.subcategoryName || rowById(subcategories, nextSub)?.name || '');
        setItemId(nextId);
        setItemText(itemLabel(item));
        const itemModel = cleanText(item.modelNumber);
        const owner = ownedModel(modelNumber, items);
        if (!cleanText(modelNumber) || (owner && !sameId(owner._id, nextId))) setModelNumber(itemModel);
    };

    const typeItem = (text) => {
        setItemText(text);
        const selected = items.find((row) => sameId(row._id, itemId));
        if (selected && namesEqual(itemLabel(selected), text)) return;
        if (selected) setItemId('');
        const owner = ownedModel(modelNumber, items);
        if (owner && !namesEqual(itemLabel(owner), text)) setModelNumber('');
    };

    const commitItem = (text) => {
        const name = cleanText(text);
        setItemText(name);
        const selected = items.find((row) => sameId(row._id, itemId));
        if (selected && namesEqual(itemLabel(selected), name)) return;
        const picked = stockItemForName(scopedItems, name, {
            categoryId,
            subcategoryId,
            brandId,
            modelNumber,
        });
        if (picked) chooseItem(String(picked._id));
        else setItemId('');
    };

    const fillFromModel = (owner, model) => {
        const nextCategory = String(owner.categoryId || '');
        const nextSub = String(owner.subcategoryId || '');
        const nextBrand = String(owner.brandId || '');
        setCategoryId(nextCategory);
        setSubcategoryId(nextSub);
        setBrandId(nextBrand);
        setCategoryText(owner.categoryName || rowById(categories, nextCategory)?.name || '');
        setSubcategoryText(owner.subcategoryName || rowById(subcategories, nextSub)?.name || '');
        setBrandText(owner.brandName || rowById(brands, nextBrand)?.name || '');
        setItemId(String(owner._id));
        setItemText(itemLabel(owner));
        setModelNumber(cleanText(model));
    };

    const chooseModel = (nextModel) => {
        const model = cleanText(nextModel);
        const owners = modelOwners(model, items);
        const owner = owners.find((row) => !row.pendingStock) || owners[0];
        if (!owner) {
            setModelNumber(model);
            return;
        }
        fillFromModel(owner, model);
    };

    const typeModel = (text) => {
        setModelNumber(text);
        const model = cleanText(text);
        const owners = modelOwners(model, items);
        if (owners.length !== 1 || !namesEqual(owners[0].modelNumber, model)) return;
        fillFromModel(owners[0], model);
    };

    const commitModel = (text) => {
        const model = cleanText(text);
        const owners = modelOwners(model, items);
        const owner = owners.find((row) => !row.pendingStock) || (owners.length === 1 ? owners[0] : null);
        if (owner && namesEqual(owner.modelNumber, model)) fillFromModel(owner, model);
        else setModelNumber(model);
    };

    const vendorOptions = useMemo(
        () => vendors.map((row) => ({ value: String(row.id), label: row.name || row.code || 'Vendor' })),
        [vendors],
    );

    const resolveSelection = () => {
        const typedName = cleanText(itemText);
        const held = items.find((row) => sameId(row._id, itemId));
        let selected = held && namesEqual(itemLabel(held), typedName) ? held : null;
        const categoryMatch = (() => {
            const typed = cleanText(categoryText);
            const heldCategory = rowById(categories, categoryId);
            if (heldCategory && namesEqual(heldCategory.name, typed)) return heldCategory;
            const matches = categories.filter((row) => namesEqual(row.name, typed));
            return matches.length === 1 ? matches[0] : null;
        })();
        const brandMatch = (() => {
            const typed = cleanText(brandText);
            const heldBrand = rowById(brands, brandId);
            if (heldBrand && namesEqual(heldBrand.name, typed)) return heldBrand;
            const matches = brands.filter((row) => namesEqual(row.name, typed));
            return matches.length === 1 ? matches[0] : null;
        })();
        let useCategory = categoryMatch ? String(categoryMatch._id) : '';
        let useBrand = brandMatch ? String(brandMatch._id) : '';
        const subTyped = cleanText(subcategoryText);
        const subPool = useCategory
            ? subcategories.filter((row) => sameId(row.categoryId, useCategory))
            : subcategories;
        let subMatch = rowById(subPool, subcategoryId);
        if (!subMatch || !namesEqual(subMatch.name, subTyped)) {
            const matches = subPool.filter((row) => namesEqual(row.name, subTyped));
            subMatch = matches.length === 1 ? matches[0] : null;
        }
        let useSubcategory = subMatch ? String(subMatch._id) : '';
        if (!useCategory && subMatch?.categoryId) useCategory = String(subMatch.categoryId);
        let typedModel = cleanText(modelNumber);
        if (typedName) {
            const picked = stockItemForName(scopedItems, typedName, {
                categoryId: useCategory,
                subcategoryId: useSubcategory,
                brandId: useBrand,
                modelNumber: typedModel,
            });
            if (picked) {
                selected = picked;
                if (!useCategory) useCategory = String(picked.categoryId || '');
                if (!useSubcategory) useSubcategory = String(picked.subcategoryId || '');
            } else if (
                !selected
                || (useCategory && !sameId(selected.categoryId, useCategory))
                || (useSubcategory && !sameId(selected.subcategoryId, useSubcategory))
                || (useBrand && !sameId(selected.brandId, useBrand))
                || (typedModel && cleanText(selected.modelNumber) && !namesEqual(selected.modelNumber, typedModel))
            ) {
                selected = null;
            }
        }
        let itemName = cleanText(selected ? (selected.itemName || selected.description) : typedName);
        const owner = typedModel ? ownedModel(typedModel, items) : null;
        if (owner) {
            const ownerMatches = (!useCategory || sameId(owner.categoryId, useCategory))
                && (!useSubcategory || sameId(owner.subcategoryId, useSubcategory))
                && (!useBrand || sameId(owner.brandId, useBrand))
                && (!itemName || namesEqual(itemLabel(owner), itemName));
            if (ownerMatches) {
                selected = owner;
                if (!useCategory) useCategory = String(owner.categoryId || '');
                if (!useSubcategory) useSubcategory = String(owner.subcategoryId || '');
                if (!useBrand) useBrand = String(owner.brandId || '');
                itemName = cleanText(owner.itemName || owner.description || itemName);
            } else {
                typedModel = '';
            }
        }
        const categoryName = cleanText(categoryText);
        const subcategoryName = cleanText(subcategoryText);
        const brandName = cleanText(brandText);
        if (!categoryName || !subcategoryName || !brandName) {
            setError('Category, sub category, and brand are required.');
            return;
        }
        if (!useCategory) {
            const category = categories.find((row) => namesEqual(row.name, categoryName));
            if (category) useCategory = String(category._id);
        }
        if (!useBrand) {
            const brand = brands.find((row) => namesEqual(row.name, brandName));
            if (brand) useBrand = String(brand._id);
        }
        const knownSub = subcategories.find((row) => namesEqual(row.name, subcategoryName));
        if (knownSub) {
            const ownerId = String(knownSub.categoryId || '');
            const owner = categories.find((row) => sameId(row._id, ownerId));
            if (useCategory && !sameId(ownerId, useCategory)) {
                setError('Sub category does not belong to the selected category.');
                return;
            }
            if (!useCategory && owner && !namesEqual(owner.name, categoryName)) {
                setError('Sub category does not belong to the selected category.');
                return;
            }
            if (!useCategory && owner && namesEqual(owner.name, categoryName)) useCategory = ownerId;
            if (!useSubcategory) useSubcategory = String(knownSub._id);
        } else if (useCategory && useSubcategory) {
            const sub = subcategories.find((row) => sameId(row._id, useSubcategory));
            if (sub && !sameId(sub.categoryId, useCategory)) {
                setError('Sub category does not belong to the selected category.');
                return;
            }
        }
        if (!itemName) {
            setError('Enter an item.');
            return;
        }
        const sameTarget = Boolean(selected)
            && sameId(selected.categoryId, useCategory)
            && sameId(selected.subcategoryId, useSubcategory)
            && sameId(selected.brandId, useBrand)
            && namesEqual(itemLabel(selected), itemName)
            && (!typedModel || !cleanText(selected.modelNumber) || namesEqual(selected.modelNumber, typedModel));
        const model = typedModel || (sameTarget ? cleanText(selected.modelNumber) : '');
        if (!cleanText(modelNumber)) {
            setError('Model no is required.');
            return;
        }
        if (!model) {
            setError('This model no is already used on another item.');
            return;
        }
        if (!sameTarget && !access.canCreateItem) {
            setError('Item create permission is required to add an item.');
            return null;
        }
        const description = sameTarget && selected?.description
            ? selected.description
            : [brandName, itemName, model, subcategoryName].map((part) => cleanText(part)).filter(Boolean).join(' ');
        setError('');
        return {
            itemId: sameTarget && selected ? String(selected._id) : '',
            categoryId: useCategory,
            categoryName,
            subcategoryId: useSubcategory,
            subcategoryName,
            brandId: useBrand,
            brandName,
            modelNumber: model,
            itemName,
            description,
            quantity: '',
            unitPrice: '',
        };
    };

    const resetItemFields = () => {
        setEditingKey('');
        setCategoryId('');
        setCategoryText('');
        setSubcategoryId('');
        setSubcategoryText('');
        setBrandId('');
        setBrandText('');
        setItemId('');
        setItemText('');
        setModelNumber('');
    };

    const startEdit = (line) => {
        setEditingKey(line.key);
        setCategoryId(line.categoryId || '');
        setCategoryText(line.categoryName || '');
        setSubcategoryId(line.subcategoryId || '');
        setSubcategoryText(line.subcategoryName || '');
        setBrandId(line.brandId || '');
        setBrandText(line.brandName || '');
        setItemId(line.itemId || '');
        setItemText(line.itemName || '');
        setModelNumber(line.modelNumber || '');
        setError('');
    };

    const updateMaterial = () => {
        const original = lines.find((row) => row.key === editingKey);
        if (!original) {
            setEditingKey('');
            return;
        }
        const categoryName = cleanText(categoryText);
        const subcategoryName = cleanText(subcategoryText);
        const brandName = cleanText(brandText);
        const itemName = cleanText(itemText);
        const model = cleanText(modelNumber);
        if (!categoryName || !subcategoryName || !brandName) {
            setError('Category, sub category, and brand are required.');
            return;
        }
        if (!itemName) {
            setError('Enter an item.');
            return;
        }
        if (!model) {
            setError('Model no is required.');
            return;
        }
        const next = {
            itemId: original.itemId || '',
            categoryId: categoryId || original.categoryId || '',
            categoryName,
            subcategoryId: subcategoryId || original.subcategoryId || '',
            subcategoryName,
            brandId: brandId || original.brandId || '',
            brandName,
            modelNumber: model,
            itemName,
            description: [brandName, itemName, model, subcategoryName].map((part) => cleanText(part)).filter(Boolean).join(' '),
            keepItem: Boolean(original.itemId),
        };
        if (lineAlreadyAdded(lines.filter((row) => row.key !== original.key), next)) {
            setError('This item is already in the table.');
            return;
        }
        setError('');
        setLines((current) => current.map((row) => (
            row.key === original.key
                ? { ...row, ...next, quantity: row.quantity, unitPrice: row.unitPrice }
                : row
        )));
        resetItemFields();
    };

    const addMaterial = () => {
        const line = resolveSelection();
        if (!line) return;
        if (lineAlreadyAdded(lines, line)) {
            setError('This item is already in the table.');
            return;
        }
        setLines((current) => [...current, { ...line, key: requestId() }]);
        resetItemFields();
    };

    const chooseVendor = (nextId) => {
        const vendor = vendors.find((row) => sameId(row.id, nextId));
        setVendorId(nextId);
        setVendorText(vendor?.name || '');
    };

    const typeVendor = (text) => {
        setVendorText(text);
        const selected = vendors.find((row) => sameId(row.id, vendorId));
        if (selected && namesEqual(selected.name, text)) return;
        if (selected) setVendorId('');
    };

    const commitVendor = (text) => {
        const name = cleanText(text);
        setVendorText(name);
        const selected = vendors.find((row) => sameId(row.id, vendorId));
        if (selected && namesEqual(selected.name, name)) return;
        const matches = vendors.filter((row) => namesEqual(row.name, name));
        if (matches.length === 1) chooseVendor(String(matches[0].id));
        else setVendorId('');
    };

    const updateLine = (key, patch) => {
        setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
    };

    const removeLine = (key) => {
        setLines((current) => current.filter((line) => line.key !== key));
        if (editingKey === key) resetItemFields();
    };

    const useBill = async (file) => {
        try {
            const next = await readBillFile(file);
            if (next) setAttachment(next);
        } catch (err) {
            setError(err.message || 'Could not read the file.');
        }
    };

    const submit = async (status) => {
        if (status === 'posted' && !purchaserAssigned) {
            setError(PURCHASER_REQUIRED);
            return;
        }
        if (status === 'posted' && purchaseSource === 'vendor') {
            if (!vendorId) {
                setError('Vendor name is required.');
                return;
            }
            if (!purchaseDate) {
                setError('Purchase date is required.');
                return;
            }
            if (!cleanText(billNo)) {
                setError('Bill no is required.');
                return;
            }
        }
        if (status === 'posted') {
            if (lines.length === 0) {
                setError('Add at least one item.');
                return;
            }
            for (let index = 0; index < lines.length; index += 1) {
                const line = lines[index];
                const amount = Number(line.quantity);
                const cost = line.unitPrice === '' ? NaN : Number(line.unitPrice);
                if (!Number.isFinite(amount) || amount <= 0) {
                    setError(`Enter a quantity greater than zero on row ${index + 1}.`);
                    return;
                }
                if (line.unitPrice === '' || !Number.isFinite(cost) || cost < 0) {
                    setError(`Enter a price on row ${index + 1}.`);
                    return;
                }
            }
        }
        setSaving(true);
        setError('');
        try {
            const saved = await saveStockEntry({
                id: entryId,
                clientRequestId,
                status,
                purchaseSource,
                vendorId: purchaseSource === 'vendor' ? vendorId : '',
                purchaseDate: purchaseSource === 'vendor' ? purchaseDate : '',
                billNo: purchaseSource === 'vendor' ? billNo : '',
                lpoNo: purchaseSource === 'vendor' ? lpoNo : '',
                note,
                lines: lines.map((line) => ({
                    itemId: line.itemId,
                    categoryId: line.categoryId,
                    categoryName: line.categoryName,
                    subcategoryId: line.subcategoryId,
                    subcategoryName: line.subcategoryName,
                    brandId: line.brandId,
                    brandName: line.brandName,
                    modelNumber: line.modelNumber,
                    keepItem: Boolean(line.keepItem),
                    itemName: line.itemName,
                    description: line.description,
                    quantity: line.quantity,
                    unitPrice: line.unitPrice,
                })),
                attachment: attachment ? {
                    name: attachment.name,
                    mimeType: attachment.mimeType,
                    publicId: attachment.publicId || '',
                    url: attachment.url || '',
                    data: attachment.data || '',
                } : null,
            });
            if (status === 'posted') {
                const approvingPending = loadedStatus === 'pending';
                const approvingEdit = editPending;
                if (saved.pendingApproval) {
                    toast({
                        title: 'Sent for approval',
                        description: `Waiting for ${saved.approverName || approverName || 'the purchase officer'}. The current bill stays until they approve this edit.`,
                    });
                } else if (saved.status === 'pending') {
                    toast({
                        title: 'Submitted',
                        description: `Waiting for ${saved.approverName || approverName || 'the purchase officer'}. They get an email, a task, and a bill notification. Stock is added when they approve.`,
                    });
                } else if (approvingPending || approvingEdit) {
                    toast({
                        title: 'Bill approved',
                        description: approvingPending
                            ? 'The bill was added and inventory was updated.'
                            : 'The bill was updated.',
                    });
                } else if (editEntryId && loadedStatus === 'posted') {
                    toast({ title: 'Bill updated', description: 'The bill was saved and inventory was updated.' });
                } else {
                    toast({ title: 'Stock added', description: 'The bill was created and inventory was updated.' });
                }
                onSaved?.();
                onClose();
                return;
            }
            toast({ title: 'Draft saved', description: 'This bill is listed on Bills as Drafted. Stock was not added.' });
            onSaved?.();
            onClose();
        } catch (err) {
            const message = apiMessage(err, 'Could not save the stock entry.');
            setError(message);
            toast({ title: 'Could not save', description: message, variant: 'destructive' });
        } finally {
            setSaving(false);
        }
    };

    const decide = async (action) => {
        const id = entryId || sourceEntryId;
        if (!id || action !== 'reject') return;
        setSaving(true);
        setError('');
        try {
            await rejectStockEntry(id);
            toast({
                title: 'Bill rejected',
                description: editPending ? 'The current bill was kept.' : 'The bill was not added.',
            });
            onSaved?.();
            onClose();
        } catch (err) {
            const message = apiMessage(err, 'Could not update this stock entry.');
            setError(message);
            toast({ title: 'Could not update', description: message, variant: 'destructive' });
        } finally {
            setSaving(false);
        }
    };

    const grandTotal = lines.reduce((sum, line) => sum + lineTotal(line.quantity, line.unitPrice), 0);
    const actionLabel = directPost && (!editEntryId || (loadedStatus && loadedStatus !== 'draft')) ? 'OK' : 'Submit';
    const catalogName = (rows, id) => rows.find((row) => sameId(row._id, id))?.name || '';

    const billPdfSource = () => ({
        purchaseSource,
        vendorName: vendorText,
        purchaseDate,
        billNo,
        lpoNo,
        note,
        attachmentName: attachment?.name || '',
        lines: lines.map((line) => ({
            category: catalogName(categories, line.categoryId),
            subcategory: catalogName(subcategories, line.subcategoryId),
            itemName: line.itemName,
            description: line.description,
            brand: catalogName(brands, line.brandId),
            model: line.modelNumber,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
        })),
    });

    const printBill = async () => {
        try {
            await downloadPurchaseBillPdf(billPdfSource());
            if (error && error.startsWith('Could not download')) setError('');
        } catch (printError) {
            setError(printError?.message || 'Could not download the purchase bill.');
        }
    };

    const viewBill = async () => {
        const preview = window.open('about:blank', '_blank');
        if (!preview) {
            setError('Allow popups to view this bill.');
            return;
        }
        try {
            preview.document.title = 'Purchase Bill';
        } catch {
            /* the blank tab can ignore a title until the PDF loads */
        }
        try {
            const blob = await downloadPurchaseBillPdf(billPdfSource(), { output: 'blob' });
            const url = URL.createObjectURL(blob);
            preview.location.href = url;
            try { preview.opener = null; } catch { /* ignore */ }
            window.setTimeout(() => URL.revokeObjectURL(url), 120000);
            if (error && error.startsWith('Could not')) setError('');
        } catch (viewError) {
            if (!preview.closed) preview.close();
            setError(viewError?.message || 'Could not open the purchase bill.');
        }
    };

    return (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-3 sm:p-6">
            <form
                onSubmit={(event) => event.preventDefault()}
                className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
                role="dialog"
                aria-modal="true"
                aria-label={viewOnly ? 'Bill' : 'Add Bill'}
            >
                <div className="flex items-center justify-between gap-3 border-b border-[#EEF2F7] px-5 py-4">
                    <div className="flex items-center gap-2">
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                            <Boxes size={18} />
                        </span>
                        <h2 className="text-lg font-semibold text-slate-900">{viewOnly ? 'Bill' : 'Add Bill'}</h2>
                    </div>
                    <div className="flex items-center gap-2">
                        <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100">
                            <X size={18} />
                        </button>
                    </div>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                    {error ? <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p> : null}
                    {officerCanDecide ? (
                        <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                            This bill is waiting for your approval.
                            {submittedByName ? ` Submitted by ${submittedByName}.` : ''}
                            {' '}You can edit it, then approve or reject.
                        </p>
                    ) : null}
                    {!officerCanDecide && !viewOnly && (loadedStatus === 'pending' || editPending) ? (
                        <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                            Waiting for {approverName || 'the purchase officer'}.
                            {submittedByName ? ` Submitted by ${submittedByName}.` : ''}
                        </p>
                    ) : null}
                    {editEntryId && locked && !viewOnly && loadedStatus === 'posted' && !editPending ? (
                        <p className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">This bill is approved.</p>
                    ) : null}
                    {loading ? <p className="text-sm text-slate-500">Loading items...</p> : (
                        <div className="space-y-4">
                            {!locked || viewOnly ? (
                                <>
                                    <div>
                                        <p className="mb-2 text-sm font-medium text-slate-700">Purchase Source</p>
                                        {viewOnly ? (
                                            <div className="inline-flex rounded-xl bg-[#F3F4F8] p-1">
                                                <span className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white">
                                                    {purchaseSource === 'manual' ? <Pencil size={15} /> : <Store size={15} />}
                                                    {purchaseSource === 'manual' ? 'Manual' : 'Vendor'}
                                                </span>
                                            </div>
                                        ) : (
                                        <div className="inline-flex rounded-xl bg-[#F3F4F8] p-1">
                                            <button
                                                type="button"
                                                onClick={() => setPurchaseSource('vendor')}
                                                className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-sm font-semibold ${purchaseSource === 'vendor' ? 'bg-indigo-600 text-white' : 'text-slate-600'}`}
                                            >
                                                <Store size={15} /> Vendor
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setPurchaseSource('manual')}
                                                className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-sm font-semibold ${purchaseSource === 'manual' ? 'bg-indigo-600 text-white' : 'text-slate-600'}`}
                                            >
                                                <Pencil size={15} /> Manual
                                            </button>
                                        </div>
                                        )}
                                    </div>
                                    {purchaseSource === 'vendor' ? (
                                        <div className="grid grid-cols-1 gap-3 rounded-xl bg-[#F5F7FB] p-4 sm:grid-cols-2 xl:grid-cols-4">
                                            {viewOnly ? (
                                                <>
                                                <label>
                                                    <span className="mb-1.5 block text-sm font-medium text-slate-700">Vendor Name</span>
                                                    <input value={vendorText || 'N/A'} disabled className={fieldClass} />
                                                </label>
                                                <label>
                                                    <span className="mb-1.5 block text-sm font-medium text-slate-700">Payment Terms</span>
                                                    <input value={paymentTerms || 'N/A'} disabled className={fieldClass} />
                                                </label>
                                                </>
                                            ) : (
                                                <TypeSuggest
                                                    label="Vendor Name"
                                                    required
                                                    text={vendorText}
                                                    options={vendorOptions}
                                                    placeholder="Select vendor"
                                                    onText={typeVendor}
                                                    onPick={chooseVendor}
                                                    onCommit={commitVendor}
                                                />
                                            )}
                                            <label>
                                                <span className="mb-1.5 block text-sm font-medium text-slate-700">Purchase Date {viewOnly ? null : <span className="text-red-500">*</span>}</span>
                                                <input
                                                    type={viewOnly ? 'text' : 'date'}
                                                    value={viewOnly ? (formatViewDate(purchaseDate) || 'N/A') : purchaseDate}
                                                    disabled={viewOnly}
                                                    onChange={(event) => setPurchaseDate(event.target.value)}
                                                    className={fieldClass}
                                                />
                                            </label>
                                            <label>
                                                <span className="mb-1.5 block text-sm font-medium text-slate-700">Bill No {viewOnly ? null : <span className="text-red-500">*</span>}</span>
                                                <input value={viewOnly ? (billNo || 'N/A') : billNo} disabled={viewOnly} onChange={(event) => setBillNo(event.target.value)} placeholder={viewOnly ? '' : 'Enter bill no'} className={fieldClass} />
                                            </label>
                                            <label>
                                                <span className="mb-1.5 block text-sm font-medium text-slate-700">LPO No</span>
                                                <input value={viewOnly ? (lpoNo || 'N/A') : lpoNo} disabled={viewOnly} onChange={(event) => setLpoNo(event.target.value)} placeholder={viewOnly ? '' : 'Enter LPO no (optional)'} className={fieldClass} />
                                            </label>
                                            {viewOnly ? (
                                                <label>
                                                    <span className="mb-1.5 block text-sm font-medium text-slate-700">Status</span>
                                                    <input value={billStatus || 'N/A'} disabled className={fieldClass} />
                                                </label>
                                            ) : null}
                                            <label className="sm:col-span-2 xl:col-span-4">
                                                <span className="mb-1.5 block text-sm font-medium text-slate-700">Note</span>
                                                <textarea
                                                    value={viewOnly ? (note || 'N/A') : note}
                                                    disabled={viewOnly}
                                                    onChange={(event) => setNote(event.target.value)}
                                                    placeholder={viewOnly ? '' : 'Enter note...'}
                                                    className={`${fieldClass} h-auto min-h-[88px] py-2`}
                                                />
                                            </label>
                                        </div>
                                    ) : viewOnly ? (
                                        <div className="grid grid-cols-1 gap-3 rounded-xl bg-[#F5F7FB] p-4 sm:grid-cols-2">
                                            <label>
                                                <span className="mb-1.5 block text-sm font-medium text-slate-700">Bill No</span>
                                                <input value={billNo || 'N/A'} disabled className={fieldClass} />
                                            </label>
                                            <label>
                                                <span className="mb-1.5 block text-sm font-medium text-slate-700">Status</span>
                                                <input value={billStatus || 'N/A'} disabled className={fieldClass} />
                                            </label>
                                            <label className="sm:col-span-2">
                                                <span className="mb-1.5 block text-sm font-medium text-slate-700">Note</span>
                                                <textarea
                                                    value={note}
                                                    disabled
                                                    placeholder="Enter note..."
                                                    className={`${fieldClass} h-auto min-h-[88px] py-2`}
                                                />
                                            </label>
                                        </div>
                                    ) : (
                                        <label className="block">
                                            <span className="mb-1.5 block text-sm font-medium text-slate-700">Note</span>
                                            <textarea
                                                value={note}
                                                onChange={(event) => setNote(event.target.value)}
                                                placeholder="Enter note..."
                                                className={`${fieldClass} h-auto min-h-[88px] py-2`}
                                            />
                                        </label>
                                    )}
                                    {viewOnly ? null : (
                                        <div className="rounded-xl bg-[#F5F7FB] p-4">
                                            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                                                <TypeSuggest
                                                    label="Category"
                                                    required
                                                    text={categoryText}
                                                    options={categoryOptions}
                                                    placeholder="Select or type category"
                                                    onText={typeCategory}
                                                    onPick={chooseCategory}
                                                    onCommit={commitCategory}
                                                />
                                                <TypeSuggest
                                                    label="Sub Category"
                                                    required
                                                    text={subcategoryText}
                                                    options={subcategoryOptions}
                                                    placeholder="Select or type sub category"
                                                    onText={typeSubcategory}
                                                    onPick={chooseSubcategory}
                                                    onCommit={commitSubcategory}
                                                />
                                                <TypeSuggest
                                                    label="Item"
                                                    required
                                                    text={itemText}
                                                    options={itemOptions}
                                                    placeholder="Select or type item"
                                                    onText={typeItem}
                                                    onPick={chooseItem}
                                                    onCommit={commitItem}
                                                />
                                                <TypeSuggest
                                                    label="Brand"
                                                    required
                                                    text={brandText}
                                                    options={brandOptions}
                                                    placeholder="Select or type brand"
                                                    onText={typeBrand}
                                                    onPick={chooseBrand}
                                                    onCommit={commitBrand}
                                                />
                                                <TypeSuggest
                                                    label="Model No"
                                                    required
                                                    text={modelNumber}
                                                    options={editingKey ? [] : modelOptions}
                                                    placeholder="Enter model no"
                                                    onText={editingKey ? setModelNumber : typeModel}
                                                    onPick={editingKey ? (value) => setModelNumber(cleanText(value)) : chooseModel}
                                                    onCommit={editingKey ? (value) => setModelNumber(cleanText(value)) : commitModel}
                                                />
                                                <label>
                                                    <span className="mb-1.5 block text-sm font-medium text-slate-700">In Stock</span>
                                                    <input
                                                        value={existingStockLabel}
                                                        readOnly
                                                        tabIndex={-1}
                                                        placeholder="—"
                                                        aria-label="Current stock"
                                                        className={`${fieldClass} cursor-default bg-slate-50`}
                                                    />
                                                </label>
                                                <div className="flex items-end justify-end gap-2 lg:col-span-3">
                                                    <button type="button" onClick={resetItemFields} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-600">
                                                        <RotateCcw size={16} /> Reset
                                                    </button>
                                                    <button type="button" onClick={editingKey ? updateMaterial : addMaterial} className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white">
                                                        {editingKey ? <Check size={16} /> : <Plus size={16} />} {editingKey ? 'Update' : 'Add'}
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </>
                            ) : null}
                            {locked && !viewOnly && purchaseSource === 'vendor' ? (
                                <div className="grid grid-cols-1 gap-3 rounded-xl bg-[#F5F7FB] p-4 text-sm text-slate-700 sm:grid-cols-2 xl:grid-cols-4">
                                    <p><span className="block text-xs text-slate-400">Vendor</span>{vendorText || '—'}</p>
                                    <p><span className="block text-xs text-slate-400">Purchase date</span>{purchaseDate || '—'}</p>
                                    <p><span className="block text-xs text-slate-400">Bill no</span>{billNo || '—'}</p>
                                    <p><span className="block text-xs text-slate-400">LPO no</span>{lpoNo || '—'}</p>
                                    <p className="sm:col-span-2 xl:col-span-4 whitespace-pre-wrap"><span className="block text-xs text-slate-400">Note</span>{note || '—'}</p>
                                </div>
                            ) : locked && !viewOnly ? (
                                <div className="rounded-xl bg-[#F5F7FB] p-4 text-sm text-slate-700">
                                    <p className="whitespace-pre-wrap"><span className="block text-xs text-slate-400">Note</span>{note || '—'}</p>
                                </div>
                            ) : null}
                            <div className="overflow-x-auto rounded-xl border border-[#EEF2F7]">
                                <table className="w-full min-w-[720px] text-left text-sm">
                                    <thead className="bg-[#EEF1F8] text-slate-500">
                                        <tr>
                                            {(showLineActions ? ['Sl.No', 'Item', 'Qty', 'Unit Price', 'Total', ''] : ['Sl.No', 'Item', 'Qty', 'Unit Price', 'Total']).map((heading) => (
                                                <th key={heading || 'action'} className="px-3 py-3 font-medium">{heading}</th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {lines.length === 0 ? (
                                            <tr>
                                                <td colSpan={showLineActions ? 6 : 5} className="px-3 py-6 text-center text-slate-400">No items added yet.</td>
                                            </tr>
                                        ) : lines.map((line, index) => {
                                            const marked = lineMarkedByError(error, line, index);
                                            const itemText = marked ? 'text-red-600' : 'text-slate-800';
                                            const detailText = marked ? 'text-red-600' : 'text-slate-400';
                                            return (
                                            <tr key={line.key} className={`border-t border-[#EEF2F7] ${editingKey === line.key ? 'bg-indigo-50' : ''}`}>
                                                <td className={`px-3 py-3 ${marked ? 'font-semibold text-red-600' : 'text-slate-500'}`}>{index + 1}</td>
                                                <td className={`px-3 py-3 align-top ${itemText}`}>
                                                    <div className="flex flex-col gap-1">
                                                        <p className={`text-sm font-medium leading-5 ${itemText}`}>{line.itemName || line.description}</p>
                                                        {line.description && line.itemName && line.description !== line.itemName ? (
                                                            <p className={`text-xs leading-4 ${detailText}`}>{line.description}</p>
                                                        ) : null}
                                                        {line.modelNumber ? <p className={`text-xs leading-4 ${detailText}`}>Model {line.modelNumber}</p> : null}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-3">
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step="0.01"
                                                        value={line.quantity}
                                                        readOnly={locked}
                                                        disabled={viewOnly || locked}
                                                        onChange={(event) => updateLine(line.key, { quantity: event.target.value })}
                                                        className={`h-10 w-24 rounded-lg border px-2 text-sm outline-none focus:border-indigo-500 read-only:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-50 ${marked ? 'border-red-300 font-semibold text-red-600' : 'border-[#E2E8F0]'}`}
                                                    />
                                                </td>
                                                <td className="px-3 py-3">
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step="0.01"
                                                        value={line.unitPrice}
                                                        readOnly={locked}
                                                        disabled={viewOnly || locked}
                                                        onChange={(event) => updateLine(line.key, { unitPrice: event.target.value })}
                                                        className={`h-10 w-32 rounded-lg border px-2 text-sm outline-none focus:border-indigo-500 read-only:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-50 ${marked ? 'border-red-300 font-semibold text-red-600' : 'border-[#E2E8F0]'}`}
                                                    />
                                                </td>
                                                <td className={`px-3 py-3 font-semibold ${marked ? 'text-red-600' : 'text-slate-900'}`}>{money(lineTotal(line.quantity, line.unitPrice))}</td>
                                                {showLineActions ? (
                                                <td className="px-3 py-3">
                                                    <div className="flex items-center gap-3">
                                                        <button type="button" onClick={() => startEdit(line)} aria-label={`Edit row ${index + 1}`} className="text-indigo-500 hover:text-indigo-700">
                                                            <Pencil size={16} />
                                                        </button>
                                                        <button type="button" onClick={() => removeLine(line.key)} aria-label={`Remove row ${index + 1}`} className="text-red-500 hover:text-red-700">
                                                            <Trash2 size={16} />
                                                        </button>
                                                    </div>
                                                </td>
                                                ) : null}
                                            </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                            {lines.length ? (
                                <p className="text-right text-sm font-semibold text-slate-800">Grand total {money(grandTotal)}</p>
                            ) : null}
                            <div>
                                <p className="mb-2 text-sm font-medium text-slate-800">Bill Attachment <span className="font-normal text-slate-400">(Optional)</span></p>
                                {locked ? (
                                    attachment?.url ? (
                                        <a href={attachment.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-[#D5DDEA] bg-[#F8FAFC] px-4 py-3 text-sm font-medium text-indigo-600 hover:underline">
                                            {attachment.name || 'Attachment'}
                                        </a>
                                    ) : (
                                        <p className="rounded-xl border border-[#D5DDEA] bg-[#F8FAFC] px-4 py-3 text-sm text-slate-600">{attachment?.name || 'No attachment'}</p>
                                    )
                                ) : (
                                    <div
                                        onDragOver={(event) => {
                                            event.preventDefault();
                                            setDragOver(true);
                                        }}
                                        onDragLeave={() => setDragOver(false)}
                                        onDrop={(event) => {
                                            event.preventDefault();
                                            setDragOver(false);
                                            useBill(event.dataTransfer.files?.[0]);
                                        }}
                                        className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-4 py-5 text-center ${dragOver ? 'border-indigo-400 bg-indigo-50' : 'border-[#D5DDEA] bg-[#F8FAFC]'}`}
                                    >
                                        <Upload size={18} className="text-indigo-500" />
                                        <button type="button" onClick={() => fileRef.current?.click()} className="mt-1 text-sm font-semibold text-indigo-600">
                                            Choose File
                                        </button>
                                        <p className="text-xs text-slate-400">or drag and drop · PDF only (max 5 MB)</p>
                                        {attachment?.name ? (
                                            <button type="button" onClick={() => setAttachment(null)} className="mt-2 text-xs text-slate-500 hover:text-red-600">
                                                {attachment.name} · Remove
                                            </button>
                                        ) : null}
                                        <input
                                            ref={fileRef}
                                            type="file"
                                            accept={ERP_PDF_ACCEPT}
                                            className="hidden"
                                            onChange={(event) => {
                                                useBill(event.target.files?.[0]);
                                                event.target.value = '';
                                            }}
                                        />
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[#EEF2F7] px-5 py-4">
                    {viewOnly ? null : (
                    <button
                        type="button"
                        onClick={printBill}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-4 text-sm font-semibold text-indigo-700 hover:bg-indigo-50"
                    >
                        <Printer size={15} /> Print Bill
                    </button>
                    )}
                    {viewOnly ? null : (
                    <button
                        type="button"
                        onClick={viewBill}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-4 text-sm font-semibold text-indigo-700 hover:bg-indigo-50"
                    >
                        <Eye size={15} /> View Bill
                    </button>
                    )}
                    {viewOnly ? null : ((!locked && !purchaserAssigned) || (error && error !== PURCHASER_REQUIRED)) ? (
                        <div className="mr-auto flex min-w-[220px] max-w-xl flex-col gap-1">
                            {!locked && !purchaserAssigned ? (
                                <p className="text-sm font-medium text-amber-700">{PURCHASER_REQUIRED}</p>
                            ) : null}
                            {error && error !== PURCHASER_REQUIRED ? (
                                <p className="text-sm text-red-600">{error}</p>
                            ) : null}
                        </div>
                    ) : !viewOnly && !locked && !directPost && purchaserAssigned ? (
                        <p className="mr-auto max-w-md text-sm text-slate-500">
                            Submit sends this bill to {approverName || 'the purchase officer'} for approval.
                        </p>
                    ) : null}
                    {viewOnly ? (
                        <button type="button" onClick={onClose} className="h-10 rounded-lg bg-slate-100 px-4 text-sm font-semibold text-slate-700">Close</button>
                    ) : null}
                    {viewOnly ? null : <button type="button" onClick={onClose} className="h-10 rounded-lg bg-slate-100 px-4 text-sm font-semibold text-slate-600">Cancel</button>}
                    {viewOnly || loading ? null : officerCanDecide ? (
                        <>
                            <button type="button" onClick={() => decide('reject')} disabled={saving || loading} className="h-10 rounded-lg border border-red-200 px-4 text-sm font-semibold text-red-600 disabled:opacity-60">
                                {saving ? 'Saving...' : 'Reject'}
                            </button>
                            <button type="button" onClick={() => submit('posted')} disabled={saving || loading} className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white disabled:opacity-60">
                                <Check size={15} /> {saving ? 'Saving...' : 'Approve'}
                            </button>
                        </>
                    ) : locked ? null : (
                        <>
                            {resubmitOnly ? null : (
                                <button type="button" onClick={() => submit('draft')} disabled={saving || loading} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-indigo-200 px-4 text-sm font-semibold text-indigo-700 disabled:opacity-60">
                                    <FileText size={15} /> Draft
                                </button>
                            )}
                            <button type="button" onClick={() => submit('posted')} disabled={saving || loading || !purchaserAssigned} title={!purchaserAssigned ? PURCHASER_REQUIRED : undefined} className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60">
                                <Check size={15} /> {saving ? 'Saving...' : actionLabel}
                            </button>
                        </>
                    )}
                </div>
            </form>
        </div>
    );
}
