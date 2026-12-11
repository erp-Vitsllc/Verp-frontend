'use client';

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Download, FileText, GripVertical, Paperclip, Pencil, Printer, RefreshCw, Search } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';

const FOCUS = 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2f6fed]/40';
const COLUMNS = ['#', 'Description', 'Qty', 'Rate', 'Amount'];
const BOQ_TABS = [
    { id: 'proposed', label: 'Proposed BOQ' },
    { id: 'actual', label: 'Actual BOQ' },
    { id: 'mr', label: 'MR' },
    { id: 'vendor-lpo', label: 'Vendor LPO' },
];

function money(value) {
    const amount = Number(value);
    const safe = Number.isFinite(amount) ? amount : 0;
    return safe.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function addBoqPreparationCompleted(order) {
    const done = (row) => {
        const name = String(row?.taskName || '').trim().toLowerCase();
        return name === 'add boq preparation' && String(row?.taskStatus || '').trim().toLowerCase() === 'completed';
    };
    return [order?.mom, order?.momPublished].some((rows) => Array.isArray(rows) && rows.some(done));
}

function statusLabel(status) {
    const value = String(status || '').trim();
    if (!value) return '';
    if (/^draft$/i.test(value)) return 'Yet to be Approved';
    return value.replace(/_/g, ' ');
}

function savedQuote(order) {
    const snap = order?.quotationSnapshot;
    if (snap && typeof snap === 'object') return snap;
    return {
        number: order?.quotationRef || '',
        date: order?.quotationDate || '',
        customerName: order?.customer || '',
        projectName: '',
        salespersonName: order?.salespersonName || '',
        billTo: order?.customer ? [order.customer] : [],
        lines: [],
        status: '',
        notes: '',
        terms: '',
        valueExclVat: order?.valueExclVat,
    };
}

function BoqTabs({ active, onChange, pendingMrCount = 0 }) {
    return (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="BOQ">
            {BOQ_TABS.map((item) => {
                const selected = active === item.id;
                const pending = item.id === 'mr' ? Number(pendingMrCount) || 0 : 0;
                return (
                    <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        title={pending ? `${pending} material ${pending === 1 ? 'request is' : 'requests are'} still waiting for a full vendor LPO` : undefined}
                        onClick={() => onChange(item.id)}
                        className={selected
                            ? `inline-flex h-10 items-center gap-2 rounded-xl border border-[#2f6fed] bg-[#e8f1ff] px-4 text-[calc(15px*var(--erp-ui))] font-semibold text-[#2f6fed] ${FOCUS}`
                            : `inline-flex h-10 items-center gap-2 rounded-xl border border-[#e5edf6] bg-white px-4 text-[calc(15px*var(--erp-ui))] font-semibold text-slate-700 hover:bg-[#f4f7fb] ${FOCUS}`}
                    >
                        {item.id === 'proposed' ? <FileText size={16} /> : null}
                        {item.label}
                        {pending ? (
                            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 text-[calc(11px*var(--erp-ui))] font-bold text-white">
                                {pending}
                            </span>
                        ) : null}
                    </button>
                );
            })}
        </div>
    );
}

const ACTUAL_HEAD = [
    { key: 'category', label: 'Category', width: '10%' },
    { key: 'subcategory', label: 'Subcategory', width: '10%' },
    { key: 'item', label: 'Item', width: '9%' },
    { key: 'brand', label: 'Brand', width: '8%' },
    { key: 'modelNo', label: 'Model no', width: '9%' },
    { key: 'description', label: 'Description', width: '12%' },
    { key: 'availableStock', label: 'Available stock', width: '7%', align: 'right' },
    { key: 'quantity', label: 'Qty', width: '6%', align: 'right' },
    { key: 'unitPrice', label: 'Unit price', width: '7%', align: 'right' },
    { key: 'total', label: 'Total', width: '7%', align: 'right' },
    { key: 'vendorName', label: 'Vendor name', width: '8%' },
    { key: 'paymentTerms', label: 'Payment terms', width: '6%' },
];
const ACTUAL_SPAN = ACTUAL_HEAD.length + 1;
const COLUMN_SIZE = {
    drag: { min: 36, max: 72, floor: 44 },
    category: { min: 110, max: 420, floor: 140 },
    subcategory: { min: 120, max: 420, floor: 150 },
    item: { min: 110, max: 420, floor: 140 },
    brand: { min: 100, max: 360, floor: 120 },
    modelNo: { min: 120, max: 360, floor: 140 },
    description: { min: 200, max: 640, floor: 240 },
    availableStock: { min: 88, max: 160, floor: 110 },
    quantity: { min: 72, max: 160, floor: 84 },
    unitPrice: { min: 88, max: 180, floor: 100 },
    total: { min: 88, max: 180, floor: 100 },
    vendorName: { min: 140, max: 460, floor: 170 },
    paymentTerms: { min: 120, max: 360, floor: 140 },
    actions: { min: 44, max: 80, floor: 52 },
};
const COLUMN_PERCENT = {
    drag: 4,
    category: 9,
    subcategory: 9,
    item: 8,
    brand: 7,
    modelNo: 8,
    description: 14,
    availableStock: 8,
    quantity: 5,
    unitPrice: 6,
    total: 6,
    vendorName: 8,
    paymentTerms: 5,
    actions: 3,
};

function fittedWidth(key, texts) {
    const limit = COLUMN_SIZE[key] || { min: 80, max: 320, floor: 100 };
    let width = limit.floor;
    texts.forEach((text) => {
        String(text || '').split('\n').forEach((line) => {
            width = Math.max(width, Math.ceil(line.length * 7.2 + 28));
        });
    });
    return Math.min(limit.max, Math.max(limit.min, width));
}
const CATALOG_FIELDS = [
    ['category', 'categoryName', 'categoryId'],
    ['subcategory', 'subcategoryName', 'subcategoryId'],
    ['item', 'itemName', 'itemOptionId'],
    ['brand', 'brandName', 'brandId'],
    ['modelNo', 'modelNumber', 'itemId'],
];

function rowKey() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function storedClientKey(value) {
    const key = String(value || '').trim();
    return /^[a-z0-9-]{6,40}$/i.test(key) ? key : '';
}

function storedRowHeight(value) {
    const height = Math.round(Number(value));
    if (!Number.isFinite(height) || height < 28 || height > 720) return 0;
    return height;
}

function layoutStorageKey(orderId) {
    return `verp-actual-boq-layout:${String(orderId || '').trim()}`;
}

function readLocalBoqLayout(orderId) {
    if (!orderId || typeof window === 'undefined') return null;
    try {
        const raw = JSON.parse(window.localStorage.getItem(layoutStorageKey(orderId)) || 'null');
        if (!raw || typeof raw !== 'object') return null;
        return raw;
    } catch {
        return null;
    }
}

function newerBoqLayout(server, local) {
    const serverAt = Number(server?.savedAt) || 0;
    const localAt = Number(local?.savedAt) || 0;
    if (local && localAt > 0 && localAt >= serverAt) return local;
    if (server && serverAt > 0) return server;
    return local || server || null;
}

function boqLayoutFor(order) {
    return newerBoqLayout(order?.actualBoq?.tableLayout, readLocalBoqLayout(order?._id)) || { columns: {}, rows: {} };
}

function heightsFromRows(list) {
    const map = {};
    (Array.isArray(list) ? list : []).forEach((row) => {
        const height = storedRowHeight(row?.rowHeight);
        if (height) map[row.key] = height;
    });
    return map;
}

function emptyActualRow() {
    return {
        key: rowKey(),
        kind: 'line',
        itemId: '',
        categoryId: '',
        subcategoryId: '',
        itemOptionId: '',
        brandId: '',
        slNo: '',
        category: '',
        subcategory: '',
        item: '',
        brand: '',
        modelNo: '',
        descriptionNew: '',
        descriptionOld: '',
        quantity: '',
        unitPrice: '',
        total: '',
        vendorName: '',
        paymentTerms: '',
    };
}

/** Brand, item, model no, then subcategory. Same order as the item description. */
function liveItemDescription(line) {
    if (!line || line.kind === 'header') return '';
    return [line.brand, line.item, line.modelNo, line.subcategory]
        .map((part) => String(part || '').trim())
        .filter(Boolean)
        .join(' ');
}

function withLiveDescription(line) {
    if (!line || line.kind === 'header') return line;
    const description = liveItemDescription(line);
    const previous = String(line.descriptionNew || '').trim();
    let descriptionOld = String(line.descriptionOld || '').trim();
    if (!descriptionOld && previous && previous !== description) descriptionOld = previous;
    if (!descriptionOld) descriptionOld = description;
    return { ...line, descriptionNew: description, descriptionOld };
}

function shownDescription(row) {
    return liveItemDescription(row);
}

function sameName(left, right) {
    return String(left || '').trim().toLowerCase() === String(right || '').trim().toLowerCase();
}

function optionList(values, current) {
    const seen = new Map();
    const add = (value) => {
        const label = String(value || '').trim();
        if (!label) return;
        const key = label.toLowerCase();
        if (!seen.has(key)) seen.set(key, label);
    };
    values.forEach(add);
    add(current);
    return [...seen.values()].sort((left, right) => left.localeCompare(right, undefined, { sensitivity: 'base' }));
}

function fieldMatches(item, line, field, prop, idKey) {
    const id = String(line?.[idKey] || '');
    const name = String(line?.[field] || '').trim();
    if (field === 'modelNo') {
        if (!name) return true;
        return sameName(item.modelNumber, name);
    }
    if (!id && !name) return true;
    if (id) return String(item[idKey] || '') === id;
    return sameName(item[prop], name);
}

function itemMatches(item, line, skip) {
    return CATALOG_FIELDS.every(([field, prop, idKey]) => (
        field === skip || fieldMatches(item, line, field, prop, idKey)
    ));
}

function existingCatalogName(items, line, field) {
    const typed = String(line?.[field] || '').trim();
    if (!typed) return false;
    return (items || []).some((item) => {
        if (field === 'category') return sameName(item.categoryName, typed);
        if (field !== 'subcategory' || !sameName(item.subcategoryName, typed)) return false;
        const categoryId = String(line?.categoryId || '');
        const category = String(line?.category || '').trim();
        if (categoryId) return String(item.categoryId || '') === categoryId;
        if (category) return sameName(item.categoryName, category);
        return true;
    });
}

function catalogChoices(items, line, field) {
    const meta = CATALOG_FIELDS.find(([key]) => key === field);
    if (!meta) return [];
    const [, prop] = meta;
    const labels = [];
    items.forEach((item) => {
        if (!itemMatches(item, line, field)) return;
        labels.push(field === 'modelNo' ? item.modelNumber : item[prop]);
    });
    return optionList(labels, line?.[field]);
}

function catalogDescription(item) {
    return [item?.description, item?.moreDescription]
        .map((part) => String(part || '').trim())
        .filter(Boolean)
        .join('\n');
}

/** Saved unit price of an item that already exists. A new item has none. */
function catalogUnitPrice(item) {
    if (!item || item.pendingStock) return '';
    const price = Number(item.lastStockPrice);
    if (!Number.isFinite(price) || price <= 0) return '';
    return String(Math.round(price * 100) / 100);
}

function pricesMatch(left, right) {
    const a = Number(String(left ?? '').replace(/,/g, ''));
    const b = Number(String(right ?? '').replace(/,/g, ''));
    return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 0.001;
}

function applyCatalogItem(line, item) {
    const price = catalogUnitPrice(item);
    const next = {
        ...line,
        kind: 'line',
        itemId: String(item.id || ''),
        categoryId: String(item.categoryId || ''),
        subcategoryId: String(item.subcategoryId || ''),
        itemOptionId: String(item.itemOptionId || ''),
        brandId: String(item.brandId || ''),
        category: item.categoryName || '',
        subcategory: item.subcategoryName || '',
        item: item.itemName || '',
        brand: item.brandName || '',
        modelNo: item.modelNumber || '',
        descriptionNew: catalogDescription(item) || line.descriptionNew || '',
        ...(price ? { unitPrice: price } : {}),
    };
    return syncLineTotal(next);
}

function syncLineTotal(line) {
    const qtyText = String(line?.quantity ?? '').trim();
    const priceText = String(line?.unitPrice ?? '').trim();
    if (!qtyText || !priceText) return { ...line, total: '' };
    const qty = Number(qtyText);
    const price = Number(priceText);
    if (!Number.isFinite(qty) || !Number.isFinite(price)) return { ...line, total: '' };
    return { ...line, total: Math.round(qty * price * 100) / 100 };
}

function pickCatalogValue(line, field, value, items) {
    const meta = CATALOG_FIELDS.find(([key]) => key === field);
    if (!meta) return { ...line, [field]: value };
    const [, prop, idKey] = meta;
    const next = { ...line, [field]: value };
    if (field === 'modelNo') next.itemId = '';
    else next[idKey] = '';
    const typed = String(value || '').trim();
    if (!typed) return next;
    if (field === 'modelNo') {
        const owners = items.filter((item) => sameName(item.modelNumber, typed));
        const owner = owners.find((item) => !item.pendingStock) || owners[0];
        if (owner) return applyCatalogItem(next, owner);
        const previous = items.find((item) => sameName(item.modelNumber, line?.modelNo) && !item.pendingStock);
        const previousPrice = catalogUnitPrice(previous);
        if (previousPrice && pricesMatch(line?.unitPrice, previousPrice)) {
            return syncLineTotal({ ...next, unitPrice: '' });
        }
        return next;
    }
    const ids = new Set();
    items.forEach((item) => {
        if (sameName(item[prop], typed) && item[idKey]) ids.add(String(item[idKey]));
    });
    if (ids.size === 1) next[idKey] = [...ids][0];
    let pool = items.filter((item) => fieldMatches(item, next, field, prop, idKey));
    if (!pool.length) return next;
    CATALOG_FIELDS.forEach(([key, nameProp, keyId]) => {
        if (key === field) return;
        const current = String(next[key] || '').trim();
        if (!current) return;
        const source = key === 'modelNo' ? 'modelNumber' : nameProp;
        const matched = pool.filter((item) => sameName(item[source], current));
        if (matched.length) {
            pool = matched;
            return;
        }
        next[key] = '';
        if (key === 'modelNo') next.itemId = '';
        else next[keyId] = '';
    });
    if (pool.length === 1) return applyCatalogItem(next, pool[0]);
    if (field === 'subcategory' || field === 'item') {
        const owners = catalogOwners(next, field, items);
        if (field === 'item') applyUniqueCatalogField(next, owners, 'subcategory', 'subcategoryId', 'subcategoryName');
        applyUniqueCatalogField(next, owners, 'category', 'categoryId', 'categoryName');
    }
    return next;
}

function catalogOwners(line, field, items) {
    const meta = CATALOG_FIELDS.find(([key]) => key === field);
    if (!meta) return [];
    const [, prop, idKey] = meta;
    const id = String(line?.[idKey] || '');
    const name = String(line?.[field] || '').trim();
    if (!id && !name) return [];
    return items.filter((item) => (
        id ? String(item[idKey] || '') === id : sameName(item[prop], name)
    ));
}

function applyUniqueCatalogField(line, owners, field, idKey, nameKey) {
    const values = new Map();
    owners.forEach((item) => {
        const id = String(item[idKey] || '');
        const name = String(item[nameKey] || '').trim();
        if (!id && !name) return;
        values.set(id || name.toLowerCase(), { id, name });
    });
    if (values.size !== 1) return;
    const chosen = [...values.values()][0];
    line[idKey] = chosen.id;
    line[field] = chosen.name;
}

function editAmount(line, field, raw) {
    const cleaned = String(raw ?? '').replace(/,/g, '');
    if (cleaned !== '' && !/^\d*\.?\d*$/.test(cleaned)) return line;
    if (field === 'total') return line;
    return syncLineTotal({ ...line, [field]: cleaned });
}

function lineFromSaved(line) {
    const base = emptyActualRow();
    const rowHeight = storedRowHeight(line?.rowHeight);
    return syncLineTotal({
        ...base,
        key: storedClientKey(line?.clientKey) || base.key,
        ...(rowHeight ? { rowHeight } : {}),
        slNo: line?.slNo ?? '',
        itemId: line?.itemId || '',
        categoryId: line?.categoryId || '',
        subcategoryId: line?.subcategoryId || '',
        itemOptionId: line?.itemOptionId || '',
        brandId: line?.brandId || '',
        category: line?.category || '',
        subcategory: line?.subcategory || '',
        item: line?.item || '',
        brand: line?.brand || '',
        modelNo: line?.modelNo || '',
        descriptionNew: line?.descriptionNew || '',
        descriptionOld: line?.descriptionOld || '',
        quantity: line?.quantity ?? '',
        unitPrice: line?.unitPrice ?? '',
        vendorName: line?.vendorName || '',
        paymentTerms: paymentTermOption(line?.paymentTerms) || line?.paymentTerms || '',
        purchaserItemStatus: ['pending', 'approved', 'rejected'].includes(line?.purchaserItemStatus) ? line.purchaserItemStatus : '',
        newItemKey: line?.newItemKey || '',
        unitOfMeasure: ['Box', 'Metre', 'Quantity'].includes(line?.unitOfMeasure) ? line.unitOfMeasure : '',
        manufacturerPartNumber: line?.manufacturerPartNumber || '',
        hsCode: line?.hsCode || '',
        countryOfOrigin: line?.countryOfOrigin || '',
        reservationQuantity: Number(line?.reservationQuantity) || 0,
    });
}

function rowsFromTables(tables) {
    const rows = [];
    (Array.isArray(tables) ? tables : []).forEach((table) => {
        const inner = Array.isArray(table?.rows) ? table.rows : [];
        const hasHeader = inner.some((row) => row?.kind === 'header');
        const title = String(table?.title || '').trim();
        if (!hasHeader && title) rows.push({ key: rowKey(), kind: 'header', title });
        inner.forEach((row) => {
            if (row?.kind === 'header') {
                const name = String(row?.title || '').trim();
                if (!name) return;
                const rowHeight = storedRowHeight(row?.rowHeight);
                rows.push({
                    key: storedClientKey(row?.clientKey) || rowKey(),
                    kind: 'header',
                    title: name,
                    ...(rowHeight ? { rowHeight } : {}),
                });
                return;
            }
            rows.push(lineFromSaved(row));
        });
    });
    if (!rows.some((row) => row.kind !== 'header')) rows.push(emptyActualRow());
    return rows;
}

function catalogItem(row) {
    return {
        id: String(row?.id || row?._id || ''),
        categoryId: String(row?.categoryId || ''),
        subcategoryId: String(row?.subcategoryId || ''),
        itemOptionId: String(row?.itemOptionId || ''),
        brandId: String(row?.brandId || ''),
        categoryName: row?.categoryName || '',
        subcategoryName: row?.subcategoryName || '',
        itemName: row?.itemName || '',
        brandName: row?.brandName || '',
        modelNumber: row?.modelNumber || '',
        description: row?.description || '',
        moreDescription: row?.moreDescription || '',
        lastStockPrice: Number(row?.lastStockPrice) || 0,
        pendingStock: Boolean(row?.pendingStock),
        availableStock: Number(row?.availableQuantity) || 0,
    };
}

function stockOwners(line, catalog) {
    const itemName = String(line?.item || '').trim();
    if (!itemName) return [];
    let owners = (catalog || []).filter((item) => sameName(item.itemName, itemName));
    const subId = String(line?.subcategoryId || '');
    const subName = String(line?.subcategory || '').trim();
    if (subId) owners = owners.filter((item) => String(item.subcategoryId || '') === subId);
    else if (subName) owners = owners.filter((item) => sameName(item.subcategoryName, subName));
    const brandId = String(line?.brandId || '');
    const brandName = String(line?.brand || '').trim();
    if (brandId) owners = owners.filter((item) => String(item.brandId || '') === brandId);
    else if (brandName) owners = owners.filter((item) => sameName(item.brandName, brandName));
    const model = String(line?.modelNo || '').trim();
    if (model) owners = owners.filter((item) => sameName(item.modelNumber, model));
    return owners;
}

function availableStockFor(line, catalog) {
    const itemId = String(line?.itemId || '');
    if (itemId) {
        const match = (catalog || []).find((item) => item.id === itemId);
        if (match) return match.availableStock;
        return String(line?.item || line?.category || '').trim() ? 0 : '';
    }
    const itemName = String(line?.item || '').trim();
    if (!itemName) return '';
    const owners = stockOwners(line, catalog);
    if (!owners.length) return itemName ? 0 : '';
    return owners.reduce((sum, item) => sum + (Number(item.availableStock) || 0), 0);
}

function stockText(line, catalog) {
    const stock = availableStockFor(line, catalog);
    if (stock === '' || stock == null) return '';
    return Number(stock) === 0 ? 'Out of Stock' : String(stock);
}

const PURCHASER_NEW_ITEM_MESSAGE = 'New items are pending on the item page. Approve or reject them there. This actual BOQ can be approved after every new item is decided.';

function loadBoqCatalog() {
    const vendorsOf = (response) => (Array.isArray(response?.data?.vendors) ? response.data.vendors : []);
    const itemsOf = (response) => (Array.isArray(response?.data?.items) ? response.data.items.map(catalogItem) : []);
    return axiosInstance.get('/WorkOrder/boq-catalog', { skipToast: true })
        .then((response) => ({ items: itemsOf(response), vendors: vendorsOf(response) }))
        .catch(() => Promise.all([
            axiosInstance.get('/Inventory/items/stock-options', { skipToast: true }).catch(() => ({ data: {} })),
            axiosInstance.get('/WorkOrder/vendors', { skipToast: true }).catch(() => ({ data: {} })),
        ]).then(([itemsResponse, vendorsResponse]) => ({
            items: itemsOf(itemsResponse),
            vendors: vendorsOf(vendorsResponse),
        })));
}

const REQUIRED_LINE_COLUMNS = [
    ['category', 'Category'],
    ['subcategory', 'Subcategory'],
    ['item', 'Item'],
    ['brand', 'Brand'],
    ['modelNo', 'Model no'],
    ['descriptionNew', 'Description'],
    ['quantity', 'Qty'],
    ['unitPrice', 'Unit price'],
    ['total', 'Total'],
    ['vendorName', 'Vendor name'],
    ['paymentTerms', 'Payment terms'],
];

function blankBoqMessage(rows, catalog) {
    const list = Array.isArray(rows) ? rows : [];
    const lines = list.filter((row) => row?.kind !== 'header');
    if (!lines.length) return 'Add at least one row and fill every column.';
    const missing = [];
    list.forEach((row, index) => {
        const rowNo = index + 1;
        if (row?.kind === 'header') {
            if (!String(row.title || '').trim()) missing.push(`Row ${rowNo}: header`);
            return;
        }
        REQUIRED_LINE_COLUMNS.forEach(([key, label]) => {
            const value = key === 'descriptionNew'
                ? (liveItemDescription(row) || row?.[key])
                : row?.[key];
            if (String(value ?? '').trim() === '') missing.push(`Row ${rowNo}: ${label}`);
        });
        if (String(row?.category || '').trim() && !existingCatalogName(catalog, row, 'category')) {
            missing.push(`Row ${rowNo}: Category must already exist`);
        }
        if (String(row?.subcategory || '').trim() && !existingCatalogName(catalog, row, 'subcategory')) {
            missing.push(`Row ${rowNo}: Subcategory must already exist`);
        }
        const stock = availableStockFor(row, catalog);
        if (stock === '' || stock == null) missing.push(`Row ${rowNo}: Available stock`);
    });
    if (!missing.length) return '';
    const shown = missing.slice(0, 6);
    const extra = missing.length - shown.length;
    return `Every row and column must be filled. ${shown.join('; ')}${extra ? `; and ${extra} more` : ''}.`;
}

function rowPayload(row, rowHeight) {
    const height = storedRowHeight(rowHeight);
    if (row.kind === 'header') {
        const title = String(row.title || '').trim();
        if (!title) return null;
        return {
            kind: 'header',
            title,
            clientKey: row.key,
            ...(height ? { rowHeight: height } : {}),
        };
    }
    const rest = { ...row };
    delete rest.key;
    delete rest.rowHeight;
    const description = liveItemDescription(row);
    return {
        ...rest,
        kind: 'line',
        clientKey: row.key,
        descriptionNew: description,
        descriptionOld: String(row.descriptionOld || '').trim() || description,
        ...(height ? { rowHeight: height } : {}),
    };
}

const PAYMENT_TERM_OPTIONS = ['Cash', 'Due on receipt', '30 days', '60 days', '45 days', '90 days'];

/** A vendor term such as "Net 60" becomes one of the Actual BOQ choices. */
function paymentTermOption(value) {
    const key = String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!key) return '';
    const exact = PAYMENT_TERM_OPTIONS.find((item) => item.toLowerCase() === key);
    if (exact) return exact;
    if (/\bcash\b/.test(key)) return 'Cash';
    if (/due on receipt|due upon receipt/.test(key)) return 'Due on receipt';
    const days = key.match(/(\d+)\s*days?\b/) || key.match(/\bnet\s*(\d+)\b/);
    if (!days) return '';
    return PAYMENT_TERM_OPTIONS.find((item) => item.toLowerCase() === `${days[1]} days`) || '';
}

function paymentTermChoices(current) {
    const saved = String(current || '').trim();
    const known = paymentTermOption(saved);
    if (!saved || known) return PAYMENT_TERM_OPTIONS;
    return [...PAYMENT_TERM_OPTIONS, saved];
}

function paymentKind(terms) {
    const value = String(terms || '').trim().toLowerCase();
    if (!value) return '';
    if (/\bcash\b/.test(value) || value.includes('due on receipt') || value === 'cod' || value === 'immediate' || value === 'net 0' || value === '0') {
        return 'cash';
    }
    return 'credit';
}

function printAmount(value) {
    if (value === '' || value == null) return '';
    const amount = Number(value);
    if (!Number.isFinite(amount)) return String(value);
    return money(amount);
}

function printDescription(row) {
    return liveItemDescription(row) || String(row?.descriptionNew || '').trim();
}

async function downloadActualBoqPdf(order, tables) {
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const margin = 12;
    const usable = pageW - margin * 2;
    const headers = ['Description', 'Quantity', 'Price', 'Vendor'];
    const weights = [52, 14, 16, 18];
    const aligns = ['left', 'right', 'right', 'left'];
    const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
    const colW = weights.map((weight) => (usable * weight) / weightTotal);
    let y = 16;

    const drawHeaderRow = () => {
        if (y + 8 > pageH - 12) {
            pdf.addPage();
            y = 16;
        }
        pdf.setFillColor(47, 111, 237);
        pdf.rect(margin, y, usable, 8, 'F');
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(9);
        pdf.setTextColor(255, 255, 255);
        let x = margin;
        headers.forEach((label, index) => {
            const align = aligns[index];
            const textX = align === 'right' ? x + colW[index] - 2 : x + 2;
            pdf.text(label, textX, y + 5.2, { align });
            x += colW[index];
        });
        y += 8;
    };

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(14);
    pdf.setTextColor(15, 23, 42);
    pdf.text('Actual BOQ', margin, y);
    y += 6;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(71, 85, 105);
    const titleBits = [order?.workOrderNo, order?.customer].map((part) => String(part || '').trim()).filter(Boolean);
    if (titleBits.length) {
        pdf.text(titleBits.join('  ·  '), margin, y);
        y += 6;
    }
    y += 2;

    tables.forEach((table, tableIndex) => {
        const heading = String(table.title || '').trim() || (tables.length > 1 ? `Table ${tableIndex + 1}` : '');
        if (heading) {
            if (y + 8 > pageH - 12) {
                pdf.addPage();
                y = 16;
            }
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(10);
            pdf.setTextColor(15, 23, 42);
            pdf.text(heading, margin, y + 4);
            y += 7;
        }
        drawHeaderRow();
        let stripe = 0;
        (table.rows || []).forEach((row) => {
            if (row?.kind === 'header') {
                const section = String(row.title || '').trim();
                if (!section) return;
                if (y + 8 > pageH - 12) {
                    pdf.addPage();
                    y = 16;
                }
                pdf.setFont('helvetica', 'bold');
                pdf.setFontSize(10);
                pdf.setTextColor(15, 23, 42);
                pdf.text(section, margin, y + 4);
                y += 7;
                return;
            }
            const cells = [
                shownDescription(row),
                printAmount(row.quantity),
                printAmount(row.unitPrice),
                String(row.vendorName || '').trim(),
            ];
            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(8);
            const lines = cells.map((cell, index) => pdf.splitTextToSize(cell || ' ', Math.max(colW[index] - 4, 8)));
            const rowH = Math.max(7, Math.max(...lines.map((line) => line.length)) * 3.6 + 2);
            if (y + rowH > pageH - 12) {
                pdf.addPage();
                y = 16;
                drawHeaderRow();
                pdf.setFont('helvetica', 'normal');
                pdf.setFontSize(8);
            }
            if (stripe % 2 === 1) {
                pdf.setFillColor(244, 247, 251);
                pdf.rect(margin, y, usable, rowH, 'F');
            }
            stripe += 1;
            pdf.setTextColor(15, 23, 42);
            let x = margin;
            lines.forEach((line, index) => {
                const align = aligns[index];
                const textX = align === 'right' ? x + colW[index] - 2 : x + 2;
                pdf.text(line, textX, y + 4.5, { align });
                x += colW[index];
            });
            pdf.setDrawColor(226, 232, 240);
            pdf.line(margin, y + rowH, margin + usable, y + rowH);
            y += rowH;
        });
        const summary = tableSummary(table.rows);
        if (y + 8 > pageH - 12) {
            pdf.addPage();
            y = 16;
        }
        y += 5;
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9);
        pdf.setTextColor(51, 65, 85);
        pdf.text(
            `Cash: ${money(summary.cash)}    Credit: ${money(summary.credit)}    Vendor count: ${summary.vendorCount}    Total qty: ${quantityLabel(summary.quantity)}    Total count: ${summary.lineCount}    Total: ${money(summary.amount)}`,
            margin,
            y,
        );
        y += 8;
    });

    const fileName = String(order?.workOrderNo || 'actual-boq').replace(/[^\w.-]+/g, '-');
    pdf.save(`${fileName}-actual-boq.pdf`);
}

function quantityLabel(value) {
    const amount = Number(value);
    const safe = Number.isFinite(amount) ? amount : 0;
    return safe.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function lineIsFilled(row) {
    return ['category', 'subcategory', 'item', 'brand', 'modelNo', 'quantity', 'unitPrice', 'vendorName']
        .some((key) => String(row?.[key] ?? '').trim() !== '');
}

function tableSummary(rows) {
    const vendors = new Set();
    let cash = 0;
    let credit = 0;
    let amount = 0;
    let quantity = 0;
    let lineCount = 0;
    (Array.isArray(rows) ? rows : []).forEach((row) => {
        if (row?.kind === 'header') return;
        const raw = String(row?.total ?? '').trim();
        const lineTotal = raw === '' ? 0 : Number(raw);
        const total = Number.isFinite(lineTotal) ? lineTotal : 0;
        amount += total;
        const qtyRaw = String(row?.quantity ?? '').trim();
        const qty = qtyRaw === '' ? 0 : Number(qtyRaw);
        if (Number.isFinite(qty)) quantity += qty;
        if (lineIsFilled(row)) lineCount += 1;
        const kind = paymentKind(row?.paymentTerms);
        if (kind === 'cash') cash += total;
        if (kind === 'credit') credit += total;
        const vendor = String(row?.vendorName || '').trim().toLowerCase();
        if (vendor) vendors.add(vendor);
    });
    return { cash, credit, vendorCount: vendors.size, amount, quantity, lineCount };
}

function useFitTextArea(value, fill, layoutKey) {
    const ref = useRef(null);
    useLayoutEffect(() => {
        const node = ref.current;
        if (!node) return;
        if (fill) {
            node.style.height = '100%';
            return;
        }
        node.style.height = '0px';
        node.style.height = `${Math.max(28, node.scrollHeight)}px`;
    }, [value, fill, layoutKey]);
    return ref;
}

function ResizeHandle({ axis, title, onResize, onReset }) {
    const vertical = axis === 'col';
    return (
        <span
            role="separator"
            aria-orientation={vertical ? 'vertical' : 'horizontal'}
            title={title}
            onMouseDown={onResize}
            onDoubleClick={onReset}
            className={vertical
                ? 'absolute -right-1 top-0 z-20 h-full w-2 cursor-col-resize bg-slate-300/0 hover:bg-[#2f6fed]'
                : 'absolute -bottom-1 left-0 z-20 h-1.5 w-full cursor-row-resize bg-slate-300/0 hover:bg-[#2f6fed]'}
        />
    );
}

function CellSuggest({ value, options, onPick, readOnly = false, fill = false, layoutKey = 0, allowNew = false }) {
    const rootRef = useRef(null);
    const menuRef = useRef(null);
    const [open, setOpen] = useState(false);
    const [text, setText] = useState(value || '');
    const areaRef = useFitTextArea(text, fill, layoutKey);
    const [menuStyle, setMenuStyle] = useState(null);
    const [active, setActive] = useState(0);
    const needle = String(text || '').trim().toLowerCase();
    const shown = needle
        ? options.filter((option) => option.toLowerCase().includes(needle))
        : options;
    const typedValue = String(text || '').trim();
    const hasExact = options.some((option) => option.toLowerCase() === typedValue.toLowerCase());
    const canAdd = allowNew && Boolean(typedValue) && !hasExact;

    useEffect(() => {
        setText(value || '');
    }, [value]);

    useEffect(() => {
        setActive(0);
    }, [needle, shown.length]);

    useLayoutEffect(() => {
        if (!open) return undefined;
        const place = () => {
            const rect = rootRef.current?.getBoundingClientRect();
            if (!rect) return;
            const width = Math.max(rect.width, 200);
            const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
            const estimated = Math.min(224, (Math.max(shown.length, 1) + (canAdd ? 1 : 0)) * 32 + 8);
            const below = rect.bottom + 4;
            const top = below + estimated > window.innerHeight - 8
                ? Math.max(8, rect.top - estimated - 4)
                : below;
            setMenuStyle({ position: 'fixed', top, left, width, zIndex: 80 });
        };
        place();
        window.addEventListener('resize', place);
        window.addEventListener('scroll', place, true);
        return () => {
            window.removeEventListener('resize', place);
            window.removeEventListener('scroll', place, true);
        };
    }, [open, text, shown.length, canAdd]);

    useEffect(() => {
        if (!open) return undefined;
        const close = (event) => {
            const target = event.target;
            if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
            setOpen(false);
        };
        document.addEventListener('mousedown', close);
        return () => document.removeEventListener('mousedown', close);
    }, [open]);

    const pick = (option) => {
        setText(option);
        setOpen(false);
        if (option !== value) onPick(option);
    };

    const revert = () => {
        const typed = String(text || '').trim();
        if (!typed) {
            if (value) onPick('');
            else setText('');
            return;
        }
        const exact = options.filter((option) => option.toLowerCase() === typed.toLowerCase());
        if (exact.length === 1) {
            pick(exact[0]);
            return;
        }
        if (allowNew) {
            if (typed !== String(value || '').trim()) onPick(typed);
            else setText(value || '');
            return;
        }
        setText(value || '');
    };

    const menu = open && menuStyle ? createPortal(
        <ul
            ref={menuRef}
            style={menuStyle}
            className="max-h-56 overflow-y-auto rounded-lg border border-[#E6EDF5] bg-white py-1 shadow-lg"
            onMouseDown={(event) => event.preventDefault()}
        >
            {canAdd ? (
                <li>
                    <button
                        type="button"
                        onClick={() => pick(typedValue)}
                        className="w-full px-3 py-2 text-left text-[calc(12px*var(--erp-ui))] font-semibold text-[#2f6fed] hover:bg-[#e8f1ff]"
                    >
                        Add &quot;{typedValue}&quot;
                    </button>
                </li>
            ) : null}
            {shown.length ? shown.map((option, index) => (
                <li key={option}>
                    <button
                        type="button"
                        onMouseEnter={() => setActive(index)}
                        onClick={() => pick(option)}
                        className={`w-full px-3 py-2 text-left text-[calc(12px*var(--erp-ui))] ${index === active ? 'bg-blue-600 text-white' : 'text-slate-700'}`}
                    >
                        {option}
                    </button>
                </li>
            )) : canAdd ? null : (
                <li className="px-3 py-2 text-[calc(12px*var(--erp-ui))] text-slate-400">No matches</li>
            )}
        </ul>,
        document.body,
    ) : null;

    return (
        <div ref={rootRef} className={`relative min-w-0 ${fill ? 'h-full' : ''}`}>
            <textarea
                ref={areaRef}
                value={text}
                readOnly={readOnly}
                rows={1}
                placeholder={readOnly ? '' : (allowNew ? 'Select or type' : 'Select')}
                autoComplete="off"
                onChange={(event) => {
                    if (readOnly) return;
                    setText(event.target.value);
                    setOpen(true);
                }}
                onFocus={() => {
                    if (!readOnly) setOpen(true);
                }}
                onBlur={() => {
                    setOpen(false);
                    if (!readOnly) revert();
                }}
                onKeyDown={(event) => {
                    if (event.key === 'Enter') event.preventDefault();
                    if (readOnly) return;
                    if (event.key === 'Escape') {
                        event.stopPropagation();
                        setOpen(false);
                        setText(value || '');
                        return;
                    }
                    if (event.key === 'Enter' && allowNew && !shown.length) {
                        event.preventDefault();
                        setOpen(false);
                        if (typedValue && typedValue !== String(value || '').trim()) onPick(typedValue);
                        return;
                    }
                    if (!open || !shown.length) return;
                    if (event.key === 'ArrowDown') {
                        event.preventDefault();
                        setActive((current) => (current + 1) % shown.length);
                    } else if (event.key === 'ArrowUp') {
                        event.preventDefault();
                        setActive((current) => (current - 1 + shown.length) % shown.length);
                    } else if (event.key === 'Enter' && shown.length) {
                        pick(shown[Math.min(active, shown.length - 1)]);
                    }
                }}
                className={`w-full resize-none bg-transparent px-0.5 py-1 text-left text-[calc(12px*var(--erp-ui))] leading-snug text-slate-800 outline-none placeholder:text-slate-400 ${fill ? 'h-full overflow-auto' : 'overflow-hidden'} ${readOnly ? 'cursor-default' : ''}`}
            />
            {menu}
        </div>
    );
}

function GrowText({ value, onChange, readOnly = false, fill = false, layoutKey = 0, label, align = 'left', strong = false }) {
    const ref = useFitTextArea(value, fill, layoutKey);
    return (
        <textarea
            ref={ref}
            value={value ?? ''}
            readOnly={readOnly}
            rows={1}
            aria-label={label}
            onChange={(event) => onChange?.(event.target.value)}
            className={`w-full resize-none bg-transparent px-0.5 py-1 text-[calc(12px*var(--erp-ui))] leading-snug outline-none ${align === 'right' ? 'text-right tabular-nums' : 'text-left'} ${strong ? 'font-semibold text-slate-800' : 'text-slate-700'} ${fill ? 'h-full overflow-auto' : 'overflow-hidden'} ${readOnly ? 'cursor-default' : ''}`}
        />
    );
}

function actualBoqStage(order, purchaserGate) {
    const stored = String(order?.actualBoq?.approvalStage || '');
    if (stored === 'purchaser' || stored === 'manager') return stored;
    return purchaserGate ? 'purchaser' : 'manager';
}

function ActualBoqTable({ order, onSaved }) {
    const { toast } = useToast();
    const dragFrom = useRef(null);
    const dropAtRef = useRef(null);
    const [rows, setRows] = useState([]);
    const [updateRows, setUpdateRows] = useState([]);
    const [updateOpen, setUpdateOpen] = useState(false);
    const [updateMeta, setUpdateMeta] = useState({ status: '', title: 'Updates', reason: '' });
    const [approvedUpdates, setApprovedUpdates] = useState([]);
    const [updateRejectNote, setUpdateRejectNote] = useState('');
    const [catalog, setCatalog] = useState([]);
    const [vendors, setVendors] = useState([]);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [menu, setMenu] = useState(null);
    const [printing, setPrinting] = useState(false);
    const [saving, setSaving] = useState(false);
    const [rejectNote, setRejectNote] = useState('');
    const [headerAsk, setHeaderAsk] = useState(null);
    const [dropAt, setDropAt] = useState(null);
    const [dropScope, setDropScope] = useState('');
    const openedLayout = boqLayoutFor(order);
    const [colWidths, setColWidths] = useState(openedLayout.columns || {});
    const [rowHeights, setRowHeights] = useState(openedLayout.rows || {});
    const resizeRef = useRef(null);
    const layoutRef = useRef({ columns: openedLayout.columns || {}, rows: openedLayout.rows || {} });
    const rowsRef = useRef([]);
    const updateRowsRef = useRef([]);
    const persistLayoutRef = useRef(() => {});
    rowsRef.current = rows;
    updateRowsRef.current = updateRows;
    persistLayoutRef.current = () => {
        const orderId = String(order?._id || '');
        if (!orderId) return;
        const payload = {
            columns: layoutRef.current.columns || {},
            rows: layoutRef.current.rows || {},
            orderedHeights: rowsRef.current.map((row) => layoutRef.current.rows?.[row.key] || 0),
            savedAt: Date.now(),
        };
        try {
            window.localStorage.setItem(layoutStorageKey(orderId), JSON.stringify(payload));
        } catch {
            /* the work order copy still restores the layout */
        }
        const stamp = (list) => list.map((row) => ({ key: row.key, height: payload.rows[row.key] || 0 }));
        axiosInstance.patch(`/WorkOrder/${orderId}`, {
            saveActualBoqLayout: true,
            actualBoqLayout: {
                ...payload,
                mainRows: stamp(rowsRef.current),
                updateRows: stamp(updateRowsRef.current),
            },
        }, { skipToast: true }).catch(() => {});
    };
    const fitted = useMemo(() => {
        const map = {};
        const textsOf = (key) => {
            if (key === 'drag' || key === 'actions') return [''];
            const body = rows
                .filter((row) => row.kind !== 'header')
                .map((row) => (
                    key === 'description'
                        ? shownDescription(row)
                        : key === 'availableStock'
                            ? stockText(row, catalog)
                            : row[key]
                ));
            const head = ACTUAL_HEAD.find((column) => column.key === key);
            return head ? [head.label, ...body] : body;
        };
        Object.keys(COLUMN_SIZE).forEach((key) => {
            map[key] = colWidths[key] || fittedWidth(key, textsOf(key));
        });
        return map;
    }, [rows, colWidths, catalog]);

    useEffect(() => {
        const move = (event) => {
            const session = resizeRef.current;
            if (!session) return;
            const delta = session.kind === 'col' ? event.clientX - session.startX : event.clientY - session.startY;
            const size = Math.max(session.min, Math.min(session.max, Math.round(session.startSize + delta)));
            if (session.kind === 'col') {
                const base = Object.keys(layoutRef.current.columns || {}).length
                    ? layoutRef.current.columns
                    : (session.baseWidths || {});
                const next = { ...base, [session.key]: size };
                layoutRef.current = { ...layoutRef.current, columns: next };
                setColWidths(next);
            } else {
                const next = { ...(layoutRef.current.rows || {}), [session.key]: size };
                layoutRef.current = { ...layoutRef.current, rows: next };
                setRowHeights(next);
            }
        };
        const stop = () => {
            if (!resizeRef.current) return;
            resizeRef.current = null;
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
            persistLayoutRef.current();
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', stop);
        return () => {
            window.removeEventListener('mousemove', move);
            window.removeEventListener('mouseup', stop);
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
        };
    }, []);
    const capturedAt = order?.quotationSnapshot?.capturedAt || '';
    const savedStatus = order?.actualBoq?.status || '';
    const savedStamp = order?.actualBoq?.requestedAt || order?.actualBoq?.decidedAt || '';
    const updateStamp = (Array.isArray(order?.actualBoq?.updates) ? order.actualBoq.updates : []).map((item) => [
        item?.status || '',
        item?.title || '',
        item?.requestedAt || '',
        item?.decidedAt || '',
        item?.reason || '',
    ].join('~')).join('|');
    const vendorNames = useMemo(() => optionList(vendors.map((vendor) => vendor.name), ''), [vendors]);

    useEffect(() => {
        let cancelled = false;
        loadBoqCatalog()
            .then((result) => {
                if (cancelled) return;
                setCatalog(result.items);
                setVendors(result.vendors);
            })
            .catch(() => {
                if (!cancelled) {
                    setCatalog([]);
                    setVendors([]);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [savedStatus]);

    const rememberHeights = (next) => {
        const layout = boqLayoutFor(order);
        const ordered = Array.isArray(layout.orderedHeights) ? layout.orderedHeights : [];
        const indexed = {};
        if (ordered.length === next.length && !next.some((row) => storedRowHeight(row.rowHeight))) {
            next.forEach((row, index) => {
                const height = storedRowHeight(ordered[index]);
                if (height) indexed[row.key] = height;
            });
        }
        const extra = { ...indexed, ...heightsFromRows(next) };
        if (!Object.keys(extra).length) return;
        setRowHeights((current) => {
            const merged = { ...current, ...extra };
            layoutRef.current = { ...layoutRef.current, rows: merged };
            return merged;
        });
    };

    useEffect(() => {
        const saved = Array.isArray(order?.actualBoq?.tables) ? order.actualBoq.tables : [];
        if (saved.length) {
            const next = rowsFromTables(saved);
            setRows(next);
            rememberHeights(next);
            setLoading(false);
            setFailed(false);
            setMenu(null);
            return undefined;
        }
        if (!order?._id) return undefined;
        let cancelled = false;
        setLoading(true);
        setFailed(false);
        setMenu(null);
        axiosInstance.get(`/WorkOrder/${order._id}/actual-boq`, { skipToast: true })
            .then((response) => {
                if (cancelled) return;
                const lines = Array.isArray(response.data?.lines) ? response.data.lines : [];
                const next = lines.length ? lines.map((line) => lineFromSaved(line)) : [emptyActualRow()];
                setRows(next);
                rememberHeights(next);
            })
            .catch(() => {
                if (!cancelled) setFailed(true);
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [order?._id, capturedAt, savedStatus, savedStamp]);

    useEffect(() => {
        const updates = Array.isArray(order?.actualBoq?.updates) ? order.actualBoq.updates : [];
        const frozen = [];
        let open = null;
        updates.forEach((item, index) => {
            if (item?.status === 'approved') {
                frozen.push({
                    key: `${index}-${item?.title || 'Updates'}`,
                    title: item?.title || 'Updates',
                    rows: rowsFromTables(item?.tables),
                });
                return;
            }
            open = item;
        });
        setApprovedUpdates(frozen);
        if (!open) {
            setUpdateOpen(false);
            setUpdateRows([]);
            setUpdateMeta({ status: '', title: 'Updates', reason: '', saved: false });
            return;
        }
        setUpdateOpen(true);
        setUpdateMeta({
            status: open.status || 'draft',
            title: open.title || 'Updates',
            reason: open.reason || '',
            saved: Boolean(open.requestedAt),
        });
        const nextUpdate = rowsFromTables(open.tables);
        setUpdateRows(nextUpdate);
        const extra = heightsFromRows(nextUpdate);
        if (Object.keys(extra).length) {
            setRowHeights((current) => {
                const merged = { ...current, ...extra };
                layoutRef.current = { ...layoutRef.current, rows: merged };
                return merged;
            });
        }
        setMenu(null);
    }, [order?._id, updateStamp]);

    useEffect(() => {
        if (!menu) return undefined;
        const close = (event) => {
            const target = event.target;
            if (target?.closest?.('[data-boq-menu]') || target?.closest?.('[data-boq-plus]')) return;
            setMenu(null);
        };
        const dismiss = () => setMenu(null);
        const onKey = (event) => {
            if (event.key === 'Escape') setMenu(null);
        };
        window.addEventListener('mousedown', close);
        window.addEventListener('keydown', onKey);
        window.addEventListener('resize', dismiss);
        window.addEventListener('scroll', dismiss, true);
        return () => {
            window.removeEventListener('mousedown', close);
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('resize', dismiss);
            window.removeEventListener('scroll', dismiss, true);
        };
    }, [menu]);

    const applyRows = (scope, recipe) => {
        const setter = scope === 'update' ? setUpdateRows : setRows;
        setter((current) => recipe(current));
    };

    const openMenu = (event, rowIndex, scope) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const id = `row:${scope}:${rowIndex}`;
        const width = 156;
        const height = 152;
        const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
        const below = rect.bottom + 4;
        const top = below + height > window.innerHeight ? Math.max(8, rect.top - height - 4) : below;
        setMenu((current) => (current?.id === id ? null : { id, rowIndex, scope, top, left }));
    };

    const insertRow = (scope, rowIndex, row) => {
        applyRows(scope, (current) => {
            const next = current.slice();
            next.splice(rowIndex + 1, 0, row);
            return next;
        });
        setMenu(null);
    };

    const addRow = (scope, rowIndex) => insertRow(scope, rowIndex, emptyActualRow());

    const cloneRow = (scope, rowIndex) => {
        applyRows(scope, (current) => {
            const source = current[rowIndex];
            if (!source) return current;
            const next = current.slice();
            next.splice(rowIndex + 1, 0, { ...source, key: rowKey() });
            return next;
        });
        setMenu(null);
    };

    const deleteRow = (scope, rowIndex) => {
        applyRows(scope, (current) => {
            const next = current.filter((_, index) => index !== rowIndex);
            if (!next.some((row) => row.kind !== 'header')) next.push(emptyActualRow());
            return next.length ? next : [emptyActualRow()];
        });
        setMenu(null);
    };

    const askHeader = (scope, rowIndex) => {
        setMenu(null);
        setHeaderAsk({ scope, rowIndex, name: '' });
    };

    const confirmHeader = () => {
        const name = String(headerAsk?.name || '').trim();
        const rowIndex = headerAsk?.rowIndex;
        const scope = headerAsk?.scope || 'main';
        if (!name || rowIndex == null) return;
        applyRows(scope, (current) => {
            if (rowIndex < 0 || rowIndex >= current.length) return current;
            const next = current.slice();
            next.splice(rowIndex + 1, 0, { key: rowKey(), kind: 'header', title: name });
            return next;
        });
        setHeaderAsk(null);
    };

    const patchRow = (scope, rowIndex, next) => {
        applyRows(scope, (current) => current.map((row, index) => (index === rowIndex ? next : row)));
    };

    const moveRow = (scope, from, to) => {
        applyRows(scope, (current) => {
            if (from == null || to == null || from < 0 || from >= current.length) return current;
            if (from === to || from + 1 === to) return current;
            const next = current.slice();
            const [item] = next.splice(from, 1);
            const dest = from < to ? to - 1 : to;
            next.splice(dest, 0, item);
            return next;
        });
    };

    const onDragStart = (event, rowIndex, scope) => {
        dragFrom.current = { scope, index: rowIndex };
        dropAtRef.current = null;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', String(rowIndex));
    };

    const onDragOver = (event, rowIndex, scope) => {
        if (!dragFrom.current || dragFrom.current.scope !== scope) return;
        event.preventDefault();
        const rect = event.currentTarget.getBoundingClientRect();
        const next = event.clientY > rect.top + rect.height / 2 ? rowIndex + 1 : rowIndex;
        dropAtRef.current = next;
        setDropScope(scope);
        setDropAt(next);
    };

    const onDrop = (event) => {
        event.preventDefault();
        const from = dragFrom.current;
        if (from) moveRow(from.scope, from.index, dropAtRef.current);
        dragFrom.current = null;
        dropAtRef.current = null;
        setDropScope('');
        setDropAt(null);
    };

    const onDragEnd = () => {
        dragFrom.current = null;
        dropAtRef.current = null;
        setDropScope('');
        setDropAt(null);
    };

    const boqStatus = order?.actualBoq?.status || '';
    const pending = boqStatus === 'pending';
    const approved = boqStatus === 'approved';
    const purchaserItemRows = rows.filter((row) => row?.kind !== 'header' && row?.purchaserItemStatus);
    const purchaserGate = purchaserItemRows.length > 0;
    const purchaserItemsOpen = purchaserItemRows.some((row) => row.purchaserItemStatus !== 'approved');
    const stage = actualBoqStage(order, purchaserGate);
    const canDecide = pending && (stage === 'purchaser' ? Boolean(order?.viewerIsPurchaseOfficer) : Boolean(order?.viewerIsProjectManager));
    const canSave = !pending && !approved;
    const boqPreparationDone = addBoqPreparationCompleted(order);
    const canEditUpdate = approved && updateOpen && updateMeta.status !== 'pending' && !boqPreparationDone;
    const canDecideUpdate = approved && updateMeta.status === 'pending' && Boolean(order?.viewerIsPurchaseOfficer);

    const saveBoq = async (mode) => {
        if (saving || !canSave) return;
        if (mode === 'submit') {
            const gaps = blankBoqMessage(rows, catalog);
            if (gaps) {
                toast({ title: 'Cannot submit', description: gaps });
                return;
            }
        }
        setSaving(true);
        try {
            const response = await axiosInstance.patch(`/WorkOrder/${order._id}`, {
                ...(mode === 'submit' ? { submitActualBoq: true } : { saveActualBoqDraft: true }),
                actualBoqTables: [{
                    title: '',
                    rows: rows.map((row) => rowPayload(row, rowHeights[row.key])).filter(Boolean),
                }],
            });
            if (response.data?.workOrder) onSaved?.(response.data.workOrder);
            toast({
                title: mode === 'submit' ? 'Actual BOQ submitted' : 'Actual BOQ draft saved',
                description: response.data?.emailMessage || (mode === 'submit'
                    ? `Waiting for ${order?.projectManagerName || 'the project manager'} to approve.`
                    : 'The task and notification are assigned to you.'),
            });
        } catch (error) {
            toast({
                title: mode === 'submit' ? 'Could not submit' : 'Could not save the draft',
                description: error?.response?.data?.message || 'Try again.',
            });
        } finally {
            setSaving(false);
        }
    };

    const decideBoq = async (decision) => {
        if (saving || !canDecide) return;
        if (decision === 'reject' && !rejectNote.trim()) return;
        if (decision === 'approve') {
            const gaps = blankBoqMessage(rows, catalog);
            if (gaps) {
                toast({ title: 'Cannot approve', description: gaps });
                return;
            }
        }
        setSaving(true);
        try {
            const response = await axiosInstance.patch(`/WorkOrder/${order._id}`, {
                decideActualBoq: decision,
                rejectReason: rejectNote.trim(),
            });
            setRejectNote('');
            if (response.data?.workOrder) onSaved?.(response.data.workOrder);
            const forwarded = decision === 'approve' && response.data?.workOrder?.actualBoq?.approvalStage === 'manager';
            toast({
                title: decision === 'reject'
                    ? 'Actual BOQ rejected'
                    : forwarded
                        ? 'Sent to the project manager'
                        : 'Approved actual BOQ',
                description: response.data?.emailMessage || (decision === 'approve'
                    ? (forwarded ? 'The project manager has the actual BOQ.' : 'This actual BOQ is approved.')
                    : 'The rejection description was saved.'),
            });
        } catch (error) {
            toast({
                title: decision === 'approve' ? 'Could not approve' : 'Could not reject',
                description: error?.response?.data?.message || 'Try again.',
            });
        } finally {
            setSaving(false);
        }
    };

    const startUpdate = () => {
        if (addBoqPreparationCompleted(order)) return;
        const count = approvedUpdates.length;
        setUpdateMeta({
            status: 'draft',
            title: count === 0 ? 'Updates' : `Updates ${count + 1}`,
            reason: '',
            saved: false,
        });
        setUpdateRows([emptyActualRow()]);
        setUpdateOpen(true);
        setUpdateRejectNote('');
    };

    const saveUpdate = async (mode) => {
        if (saving || !canEditUpdate) return;
        if (mode === 'submit') {
            const gaps = blankBoqMessage(updateRows, catalog);
            if (gaps) {
                toast({ title: 'Cannot submit', description: gaps });
                return;
            }
        }
        setSaving(true);
        try {
            const response = await axiosInstance.patch(`/WorkOrder/${order._id}`, {
                ...(mode === 'submit' ? { submitActualBoqUpdate: true } : { saveActualBoqUpdateDraft: true }),
                actualBoqUpdateTables: [{
                    title: '',
                    rows: updateRows.map((row) => rowPayload(row, rowHeights[row.key])).filter(Boolean),
                }],
            });
            if (response.data?.workOrder) onSaved?.(response.data.workOrder);
            toast({
                title: mode === 'submit' ? `${updateMeta.title || 'Updates'} submitted` : `${updateMeta.title || 'Updates'} draft saved`,
                description: response.data?.emailMessage || (mode === 'submit'
                    ? `Waiting for ${order?.purchaseOfficerName || 'the purchase officer'} to approve.`
                    : 'The task and notification are assigned to you.'),
            });
        } catch (error) {
            toast({
                title: mode === 'submit' ? 'Could not submit' : 'Could not save the draft',
                description: error?.response?.data?.message || 'Try again.',
            });
        } finally {
            setSaving(false);
        }
    };

    const decideUpdate = async (decision) => {
        if (saving || !canDecideUpdate) return;
        if (decision === 'reject' && !updateRejectNote.trim()) return;
        if (decision === 'approve') {
            const gaps = blankBoqMessage(updateRows, catalog);
            if (gaps) {
                toast({ title: 'Cannot approve', description: gaps });
                return;
            }
        }
        setSaving(true);
        try {
            const response = await axiosInstance.patch(`/WorkOrder/${order._id}`, {
                decideActualBoqUpdate: decision,
                rejectReason: updateRejectNote.trim(),
            });
            setUpdateRejectNote('');
            if (response.data?.workOrder) onSaved?.(response.data.workOrder);
            toast({
                title: decision === 'approve' ? `${updateMeta.title || 'Updates'} approved` : `${updateMeta.title || 'Updates'} rejected`,
                description: response.data?.emailMessage || (decision === 'approve'
                    ? 'This update is approved. The next add starts a new table.'
                    : 'The rejection description was saved.'),
            });
        } catch (error) {
            toast({
                title: decision === 'approve' ? 'Could not approve' : 'Could not reject',
                description: error?.response?.data?.message || 'Try again.',
            });
        } finally {
            setSaving(false);
        }
    };

    if (loading) return <p className="text-sm text-slate-500">Loading actual BOQ…</p>;
    if (failed) return <p className="text-sm text-slate-500">Actual BOQ could not be loaded.</p>;
    if (!rows.length) return <p className="text-sm text-slate-500">No actual BOQ lines yet.</p>;

    const cell = 'relative break-words border border-slate-200 px-1 py-1 align-top font-normal';
    const head = 'relative break-words border border-slate-200 px-1 py-1 align-bottom font-semibold';
    const customColumns = Object.keys(colWidths).length > 0;
    const tableWidth = Object.values(fitted).reduce((sum, width) => sum + width, 0);
    const columnStyle = (key) => (customColumns ? { width: fitted[key] } : { width: `${COLUMN_PERCENT[key]}%` });

    const beginResize = (kind, key, event) => {
        event.preventDefault();
        event.stopPropagation();
        const limit = kind === 'col' ? (COLUMN_SIZE[key] || { min: 72, max: 640 }) : { min: 32, max: 720 };
        let baseWidths = null;
        let measured;
        if (kind === 'col') {
            const table = event.currentTarget.closest('table');
            const headers = table ? [...table.querySelectorAll('thead th')] : [];
            const keys = ['drag', ...ACTUAL_HEAD.map((column) => column.key), 'actions'];
            if (headers.length === keys.length) {
                baseWidths = {};
                keys.forEach((columnKey, index) => {
                    baseWidths[columnKey] = Math.round(headers[index].getBoundingClientRect().width);
                });
            }
            measured = baseWidths?.[key] || colWidths[key] || fitted[key];
        } else {
            measured = rowHeights[key] || event.currentTarget.parentElement?.getBoundingClientRect().height || 36;
        }
        resizeRef.current = {
            kind,
            key,
            startX: event.clientX,
            startY: event.clientY,
            startSize: measured,
            min: Math.min(limit.min, measured || limit.min),
            max: limit.max,
            baseWidths,
        };
        document.body.style.cursor = kind === 'col' ? 'col-resize' : 'row-resize';
        document.body.style.userSelect = 'none';
    };

    const resetSize = (kind, key, event) => {
        event.preventDefault();
        event.stopPropagation();
        const clear = (current) => {
            const next = { ...current };
            delete next[key];
            return next;
        };
        if (kind === 'col') {
            const next = clear(layoutRef.current.columns || {});
            layoutRef.current = { ...layoutRef.current, columns: next };
            setColWidths(next);
        } else {
            const next = clear(layoutRef.current.rows || {});
            layoutRef.current = { ...layoutRef.current, rows: next };
            setRowHeights(next);
        }
        persistLayoutRef.current();
    };

    const printPdf = async () => {
        if (printing || !rows.length) return;
        setPrinting(true);
        try {
            await downloadActualBoqPdf(order, [{ title: '', rows }]);
        } finally {
            setPrinting(false);
        }
    };

    const overall = tableSummary([
        ...(approved ? rows : []),
        ...approvedUpdates.flatMap((batch) => batch.rows),
    ]);
    const overallFigures = [
        ['Total BOQ', money(overall.amount)],
        ['Cash', money(overall.cash)],
        ['Credit', money(overall.credit)],
        ['Vendor count', String(overall.vendorCount)],
        ['Item count', String(overall.lineCount)],
    ];

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e6eef6] bg-[#f8fbff] px-4 py-3">
                <div className="flex min-w-0 flex-1 flex-wrap gap-x-6 gap-y-2">
                    {overallFigures.map(([label, value]) => (
                        <p key={label} className="text-[calc(12px*var(--erp-ui))] text-slate-500">
                            {label}
                            <span className="mt-0.5 block text-[calc(15px*var(--erp-ui))] font-semibold tabular-nums text-slate-800">{value}</span>
                        </p>
                    ))}
                </div>
                <button
                    type="button"
                    onClick={printPdf}
                    disabled={printing}
                    className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-[#e5edf6] bg-white px-3 text-[calc(13px*var(--erp-ui))] font-semibold text-[#2f6fed] hover:bg-[#f4f7fb] disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`}
                >
                    <Printer size={14} />
                    {printing ? 'Preparing…' : 'Print'}
                </button>
            </div>
            {(() => {
                const renderSheet = (sheetRows, locked, scope, title) => {
                const summary = tableSummary(sheetRows);
                const totalIndex = ACTUAL_HEAD.findIndex((column) => column.key === 'total');
                return (
                <div>
                {title ? <h3 className="mb-2 text-sm font-semibold text-slate-900">{title}</h3> : null}
                {!locked ? (
                    <p className="mb-2 text-[calc(12px*var(--erp-ui))] leading-5 text-slate-500">
                        {scope === 'main'
                            ? 'Choose an existing category and subcategory. Item, brand, and model no can be new. A new item is saved on the item page as Pending for approval, and its stock is Out of Stock.'
                            : 'Choose an existing category and subcategory. Item, brand, and model no can be new. A new item is saved on the item page. After it is approved it stays with the other items, and its stock is Out of Stock.'}
                    </p>
                ) : null}
                <div className="max-w-full overflow-auto">
                <table className={`border-collapse text-left text-[calc(12px*var(--erp-ui))] leading-snug text-slate-700 table-fixed ${customColumns ? '' : 'w-full'}`} style={customColumns ? { width: tableWidth } : undefined}>
                    <colgroup>
                        <col style={columnStyle('drag')} />
                        {ACTUAL_HEAD.map((column) => (
                            <col key={column.key} style={columnStyle(column.key)} />
                        ))}
                        <col style={columnStyle('actions')} />
                    </colgroup>
                    <thead>
                        <tr className="bg-[#f4f7fb] text-[calc(10px*var(--erp-ui))] uppercase tracking-wide text-slate-500">
                            <th className={head} aria-label="Drag row" style={columnStyle('drag')}>
                                <ResizeHandle
                                    axis="col"
                                    title="Drag to change width. Double-click to fit the text."
                                    onResize={(event) => beginResize('col', 'drag', event)}
                                    onReset={(event) => resetSize('col', 'drag', event)}
                                />
                            </th>
                            {ACTUAL_HEAD.map((column) => (
                                <th key={column.key} className={`${head} ${column.align === 'right' ? 'text-right' : ''}`} style={columnStyle(column.key)}>
                                    <ResizeHandle
                                        axis="col"
                                        title="Drag to change width. Double-click to fit the text."
                                        onResize={(event) => beginResize('col', column.key, event)}
                                        onReset={(event) => resetSize('col', column.key, event)}
                                    />
                                    {column.label}
                                </th>
                            ))}
                            <th className={head} aria-label="Row actions" style={columnStyle('actions')}>
                                <ResizeHandle
                                    axis="col"
                                    title="Drag to change width. Double-click to fit the text."
                                    onResize={(event) => beginResize('col', 'actions', event)}
                                    onReset={(event) => resetSize('col', 'actions', event)}
                                />
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {sheetRows.map((line, rowIndex) => {
                            const rowHeight = rowHeights[line.key];
                            const fill = Boolean(rowHeight);
                            const rowStyle = rowHeight ? { height: rowHeight } : undefined;
                            const rowEdge = (
                                <ResizeHandle
                                    axis="row"
                                    title="Drag to change height. Double-click to fit the text."
                                    onResize={(event) => beginResize('row', line.key, event)}
                                    onReset={(event) => resetSize('row', line.key, event)}
                                />
                            );
                            const marker = dropScope === scope && dropAt === rowIndex
                                ? 'shadow-[inset_0_2px_0_0_#2f6fed]'
                                : dropScope === scope && dropAt === rowIndex + 1 && rowIndex === sheetRows.length - 1
                                    ? 'shadow-[inset_0_-2px_0_0_#2f6fed]'
                                    : '';
                            const dragHandle = (
                                <div
                                    draggable={!locked}
                                    aria-label="Drag row"
                                    title="Drag row"
                                    onDragStart={(event) => {
                                        if (locked) {
                                            event.preventDefault();
                                            return;
                                        }
                                        onDragStart(event, rowIndex, scope);
                                    }}
                                    onDragEnd={onDragEnd}
                                    className={`mx-auto flex h-7 w-6 items-center justify-center rounded text-slate-500 ${locked ? 'cursor-default opacity-40' : 'cursor-grab hover:bg-slate-100 hover:text-slate-700 active:cursor-grabbing'}`}
                                >
                                    <GripVertical size={16} />
                                </div>
                            );
                            const plusButton = locked ? null : (
                                <button
                                    type="button"
                                    data-boq-plus=""
                                    aria-label="Row actions"
                                    aria-expanded={menu?.id === `row:${scope}:${rowIndex}`}
                                    onClick={(event) => openMenu(event, rowIndex, scope)}
                                    className="inline-flex h-5 w-5 items-center justify-center rounded border border-[#2f6fed] bg-white text-[calc(12px*var(--erp-ui))] font-bold leading-none text-[#2f6fed] hover:bg-[#e8f1ff]"
                                >
                                    +
                                </button>
                            );
                            if (line.kind === 'header') {
                                return (
                                    <tr
                                        key={line.key}
                                        className={`bg-[#f8fafc] ${marker}`}
                                        style={rowStyle}
                                        onDragOver={(event) => onDragOver(event, rowIndex, scope)}
                                        onDrop={onDrop}
                                    >
                                        <td className={`${cell} px-0.5 text-center`} style={rowStyle}>{dragHandle}{rowEdge}</td>
                                        <td colSpan={ACTUAL_SPAN} className={`${cell} px-2 py-2`} style={rowStyle}>
                                            {rowEdge}
                                            <div className="flex items-center gap-2">
                                                {locked ? (
                                                    <span className="min-w-0 flex-1 text-[calc(13px*var(--erp-ui))] font-semibold text-slate-800">{line.title}</span>
                                                ) : (
                                                    <input
                                                        value={line.title || ''}
                                                        onChange={(event) => patchRow(scope, rowIndex, { ...line, title: event.target.value })}
                                                        className="min-w-0 flex-1 bg-transparent text-[calc(13px*var(--erp-ui))] font-semibold text-slate-800 outline-none"
                                                        aria-label="Header name"
                                                    />
                                                )}
                                                {plusButton}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            }
                            const description = shownDescription(line);
                            const lineCell = cell;
                            return (
                                <tr
                                    key={line.key}
                                    className={marker}
                                    style={rowStyle}
                                    onDragOver={(event) => onDragOver(event, rowIndex, scope)}
                                    onDrop={onDrop}
                                >
                                    <td className={`${lineCell} px-0.5 text-center`} style={rowStyle}>{dragHandle}{rowEdge}</td>
                                    {CATALOG_FIELDS.map(([field]) => (
                                        <td key={field} className={lineCell} style={rowStyle}>
                                            {rowEdge}
                                            <CellSuggest
                                                value={line[field] || ''}
                                                options={catalogChoices(catalog, line, field)}
                                                readOnly={locked}
                                                allowNew={field === 'item' || field === 'brand' || field === 'modelNo'}
                                                fill={fill}
                                                layoutKey={fitted[field]}
                                                onPick={(value) => patchRow(scope, rowIndex, withLiveDescription(pickCatalogValue(line, field, value, catalog)))}
                                            />
                                        </td>
                                    ))}
                                    <td className={lineCell} style={rowStyle}>
                                        {rowEdge}
                                        <GrowText
                                            value={description}
                                            readOnly
                                            fill={fill}
                                            layoutKey={fitted.description}
                                            label="Description"
                                        />
                                    </td>
                                    <td className={lineCell} style={rowStyle}>
                                        {rowEdge}
                                        <p className={`px-0.5 py-1 text-right text-[calc(12px*var(--erp-ui))] font-medium tabular-nums ${stockText(line, catalog) === 'Out of Stock' ? 'text-red-600' : 'text-slate-700'}`}>
                                            {stockText(line, catalog)}
                                        </p>
                                    </td>
                                    {['quantity', 'unitPrice'].map((field) => (
                                        <td key={field} className={lineCell} style={rowStyle}>
                                            {rowEdge}
                                            <GrowText
                                                value={line[field] ?? ''}
                                                readOnly={locked}
                                                fill={fill}
                                                layoutKey={fitted[field]}
                                                align="right"
                                                label={field === 'unitPrice' ? 'Unit price' : 'Quantity'}
                                                onChange={(value) => patchRow(scope, rowIndex, editAmount(line, field, value))}
                                            />
                                        </td>
                                    ))}
                                    <td className={lineCell} style={rowStyle}>
                                        {rowEdge}
                                        <GrowText
                                            value={line.total ?? ''}
                                            readOnly
                                            fill={fill}
                                            layoutKey={fitted.total}
                                            align="right"
                                            strong
                                            label="Total"
                                        />
                                    </td>
                                    <td className={lineCell} style={rowStyle}>
                                        {rowEdge}
                                        <CellSuggest
                                            value={line.vendorName || ''}
                                            options={optionList(vendorNames, line.vendorName)}
                                            readOnly={locked}
                                            fill={fill}
                                            layoutKey={fitted.vendorName}
                                            onPick={(value) => {
                                                const vendor = vendors.find((row) => sameName(row.name, value));
                                                patchRow(scope, rowIndex, {
                                                    ...line,
                                                    vendorName: value,
                                                    paymentTerms: paymentTermOption(vendor?.paymentTerms) || line.paymentTerms,
                                                });
                                            }}
                                        />
                                    </td>
                                    <td className={lineCell} style={rowStyle}>
                                        {rowEdge}
                                        <select
                                            value={paymentTermOption(line.paymentTerms) || line.paymentTerms || ''}
                                            disabled={locked}
                                            aria-label="Payment terms"
                                            onChange={(event) => patchRow(scope, rowIndex, { ...line, paymentTerms: event.target.value })}
                                            className="w-full cursor-pointer bg-transparent px-0.5 py-1 text-[calc(12px*var(--erp-ui))] text-slate-800 outline-none disabled:cursor-default"
                                        >
                                            <option value="">{locked ? '' : 'Select'}</option>
                                            {paymentTermChoices(line.paymentTerms).map((option) => (
                                                <option key={option} value={option}>{option}</option>
                                            ))}
                                        </select>
                                    </td>
                                    <td className={`${lineCell} text-center`} style={rowStyle}>{rowEdge}{plusButton}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                    <tfoot>
                        <tr className="bg-[#f8fafc] text-[calc(12px*var(--erp-ui))] font-semibold text-slate-800">
                            <td className={cell} />
                            <td className={`${cell} px-1 py-1.5 text-right text-[calc(10px*var(--erp-ui))] uppercase tracking-wide text-slate-500`} colSpan={totalIndex}>Total</td>
                            <td className={`${cell} px-1 py-1.5 text-right tabular-nums`}>{money(summary.amount)}</td>
                            <td className={cell} colSpan={ACTUAL_HEAD.length - totalIndex} />
                        </tr>
                    </tfoot>
                </table>
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                    <p className="flex flex-wrap gap-x-4 gap-y-1 text-[calc(12px*var(--erp-ui))] text-slate-600">
                        <span>Cash: <span className="font-medium tabular-nums text-slate-800">{money(summary.cash)}</span></span>
                        <span>Credit: <span className="font-medium tabular-nums text-slate-800">{money(summary.credit)}</span></span>
                        <span>Vendor count: <span className="font-medium tabular-nums text-slate-800">{summary.vendorCount}</span></span>
                        <span>Total qty: <span className="font-medium tabular-nums text-slate-800">{quantityLabel(summary.quantity)}</span></span>
                        <span>Total count: <span className="font-medium tabular-nums text-slate-800">{summary.lineCount}</span></span>
                    </p>
                </div>
                </div>
                );
                };
                return (
                    <>

                    {renderSheet(rows, !canSave, 'main')}
                    {approved ? (
                        <div className="flex flex-col gap-5">
                            <p className="text-sm font-semibold text-emerald-700">Approved actual BOQ</p>
                            {approvedUpdates.map((batch) => (
                                <div key={batch.key}>
                                    {renderSheet(batch.rows, true, `saved:${batch.key}`, batch.title)}
                                    <p className="text-sm font-semibold text-emerald-700">Approved</p>
                                </div>
                            ))}
                            {updateOpen ? (
                                <div className="flex flex-col gap-3">
                                    {renderSheet(updateRows, !canEditUpdate, 'update', updateMeta.title || 'Updates')}
                                    {updateMeta.saved && updateMeta.status === 'draft' ? (
                                        <p className="text-sm text-slate-600">Draft saved. The task and notification are assigned to you.</p>
                                    ) : null}
                                    {updateMeta.status === 'pending' && !canDecideUpdate ? (
                                        <p className="text-sm text-amber-800">Waiting for {order?.purchaseOfficerName || 'the purchase officer'}.</p>
                                    ) : null}
                                    {updateMeta.status === 'rejected' && updateMeta.reason ? (
                                        <p className="text-sm text-rose-700">Rejected: {updateMeta.reason}</p>
                                    ) : null}
                                    {canDecideUpdate ? (
                                        <div className="flex flex-col gap-2">
                                            <p className="text-sm text-slate-600">Approve this update, or reject it with a description.</p>
                                            <textarea
                                                value={updateRejectNote}
                                                onChange={(event) => setUpdateRejectNote(event.target.value)}
                                                rows={2}
                                                placeholder="Description is required to reject"
                                                className="w-full rounded-xl border border-[#e5edf6] px-3 py-2 text-sm text-slate-700 outline-none focus:ring-2 focus:ring-[#2f6fed]/30"
                                            />
                                            <div className="flex flex-wrap gap-2">
                                                <button
                                                    type="button"
                                                    disabled={saving}
                                                    onClick={() => decideUpdate('approve')}
                                                    className={`inline-flex h-11 items-center rounded-xl bg-[#2f6fed] px-4 text-sm font-semibold text-white hover:bg-[#245fe0] disabled:opacity-60 ${FOCUS}`}
                                                >
                                                    {saving ? 'Saving…' : 'Approve'}
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={saving || !updateRejectNote.trim()}
                                                    onClick={() => decideUpdate('reject')}
                                                    className={`inline-flex h-11 items-center rounded-xl border border-rose-200 bg-white px-4 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60 ${FOCUS}`}
                                                >
                                                    Reject
                                                </button>
                                            </div>
                                        </div>
                                    ) : null}
                                    {canEditUpdate ? (
                                        <div className="flex flex-wrap gap-2">
                                            <button
                                                type="button"
                                                disabled={saving}
                                                onClick={() => saveUpdate('draft')}
                                                className={`inline-flex h-11 items-center rounded-xl border border-[#e5edf6] bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 ${FOCUS}`}
                                            >
                                                {saving ? 'Saving…' : 'Draft'}
                                            </button>
                                            <button
                                                type="button"
                                                disabled={saving}
                                                onClick={() => saveUpdate('submit')}
                                                className={`inline-flex h-11 items-center rounded-xl bg-[#2f6fed] px-4 text-sm font-semibold text-white hover:bg-[#245fe0] disabled:opacity-60 ${FOCUS}`}
                                            >
                                                {saving ? 'Saving…' : 'Submit'}
                                            </button>
                                        </div>
                                    ) : null}
                                </div>
                            ) : (
                                <div>
                                    <button
                                        type="button"
                                        onClick={startUpdate}
                                        disabled={boqPreparationDone}
                                        title={boqPreparationDone ? 'Add BOQ preparation is completed' : 'Add an actual BOQ update'}
                                        className={`inline-flex h-11 items-center rounded-xl bg-[#2f6fed] px-4 text-sm font-semibold text-white hover:bg-[#245fe0] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 disabled:hover:bg-slate-300 ${FOCUS}`}
                                    >
                                        Add
                                    </button>
                                </div>
                            )}
                        </div>
                    ) : null}
                    </>
                );
            })()}
            <div className="flex flex-col gap-3">
                {boqStatus === 'draft' ? (
                    <p className="text-sm text-slate-600">Draft saved. The task and notification are assigned to you.</p>
                ) : null}
                {pending && !canDecide ? (
                    <p className="text-sm text-amber-800">
                        {stage === 'purchaser'
                            ? (purchaserItemsOpen
                                ? `Waiting for ${order?.purchaseOfficerName || 'the purchase officer'}. New items are Pending for approval on the item page.`
                                : `Waiting for ${order?.purchaseOfficerName || 'the purchase officer'} to approve this actual BOQ.`)
                            : `Waiting for ${order?.projectManagerName || 'the project manager'}. Their notification opens this actual BOQ, where they can approve or reject.`}
                    </p>
                ) : null}
                {boqStatus === 'rejected' && order?.actualBoq?.reason ? (
                    <p className="text-sm text-rose-700">Rejected: {order.actualBoq.reason}</p>
                ) : null}
                {canDecide && purchaserItemsOpen ? (
                    <p className="text-sm text-amber-800">{PURCHASER_NEW_ITEM_MESSAGE}</p>
                ) : null}
                {canDecide && !purchaserItemsOpen ? (
                    <div className="flex flex-col gap-2">
                        <p className="text-sm text-slate-600">Approve this actual BOQ, or reject it with a description.</p>
                        <textarea
                            value={rejectNote}
                            onChange={(event) => setRejectNote(event.target.value)}
                            rows={2}
                            placeholder="Description is required to reject"
                            className="w-full rounded-xl border border-[#e5edf6] px-3 py-2 text-sm text-slate-700 outline-none focus:ring-2 focus:ring-[#2f6fed]/30"
                        />
                        <div className="flex flex-wrap gap-2">
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() => decideBoq('approve')}
                                className={`inline-flex h-11 items-center rounded-xl bg-[#2f6fed] px-4 text-sm font-semibold text-white hover:bg-[#245fe0] disabled:opacity-60 ${FOCUS}`}
                            >
                                {saving ? 'Saving…' : 'Approve'}
                            </button>
                            <button
                                type="button"
                                disabled={saving || !rejectNote.trim()}
                                onClick={() => decideBoq('reject')}
                                className={`inline-flex h-11 items-center rounded-xl border border-rose-200 bg-white px-4 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60 ${FOCUS}`}
                            >
                                Reject
                            </button>
                        </div>
                    </div>
                ) : null}
                {canSave ? (
                    <div className="flex flex-wrap gap-2">
                        <button
                            type="button"
                            disabled={saving}
                            onClick={() => saveBoq('draft')}
                            className={`inline-flex h-11 items-center rounded-xl border border-[#e5edf6] bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 ${FOCUS}`}
                        >
                            {saving ? 'Saving…' : 'Draft'}
                        </button>
                        <button
                            type="button"
                            disabled={saving}
                            onClick={() => saveBoq('submit')}
                            className={`inline-flex h-11 items-center rounded-xl bg-[#2f6fed] px-4 text-sm font-semibold text-white hover:bg-[#245fe0] disabled:opacity-60 ${FOCUS}`}
                        >
                            {saving ? 'Saving…' : 'Submit'}
                        </button>
                    </div>
                ) : null}
            </div>
            {menu && typeof document !== 'undefined' ? createPortal(
                <div
                    data-boq-menu=""
                    className="fixed z-[70] w-[156px] overflow-hidden rounded-lg border border-slate-200 bg-white py-1 text-left text-[calc(12px*var(--erp-ui))] text-slate-700 shadow-lg"
                    style={{ top: menu.top, left: menu.left }}
                >
                    <button type="button" onClick={() => addRow(menu.scope || 'main', menu.rowIndex)} className="block w-full px-3 py-1.5 text-left hover:bg-[#f4f7fb]">Add row</button>
                    <button type="button" onClick={() => cloneRow(menu.scope || 'main', menu.rowIndex)} className="block w-full px-3 py-1.5 text-left hover:bg-[#f4f7fb]">Clone row</button>
                    <button type="button" onClick={() => askHeader(menu.scope || 'main', menu.rowIndex)} className="block w-full px-3 py-1.5 text-left hover:bg-[#f4f7fb]">Insert header</button>
                    <button type="button" onClick={() => deleteRow(menu.scope || 'main', menu.rowIndex)} className="block w-full px-3 py-1.5 text-left text-rose-600 hover:bg-rose-50">Delete</button>
                </div>,
                document.body,
            ) : null}
            {headerAsk ? (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4">
                    <form
                        onSubmit={(event) => {
                            event.preventDefault();
                            confirmHeader();
                        }}
                        className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
                    >
                        <h3 className="text-base font-semibold text-slate-900">Header name</h3>
                        <input
                            autoFocus
                            value={headerAsk.name}
                            onChange={(event) => setHeaderAsk((current) => ({ ...current, name: event.target.value }))}
                            placeholder="Enter the header name"
                            className="mt-3 h-10 w-full rounded-xl border border-[#e5edf6] px-3 text-sm text-slate-800 outline-none focus:ring-2 focus:ring-[#2f6fed]/30"
                        />
                        <div className="mt-4 flex justify-end gap-2">
                            <button type="button" onClick={() => setHeaderAsk(null)} className={`inline-flex h-9 items-center rounded-xl border border-[#e5edf6] px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 ${FOCUS}`}>Cancel</button>
                            <button type="submit" disabled={!headerAsk.name.trim()} className={`inline-flex h-9 items-center rounded-xl bg-[#2f6fed] px-3 text-sm font-semibold text-white hover:bg-[#245fe0] disabled:opacity-60 ${FOCUS}`}>OK</button>
                        </div>
                    </form>
                </div>
            ) : null}
        </div>
    );
}

function mrDescription(row) {
    const live = liveItemDescription(row);
    if (live) return live;
    const next = String(row?.descriptionNew || '').trim();
    if (next) return next;
    const written = String(row?.description || '').trim();
    const old = String(row?.descriptionOld || '').trim();
    if (written && written !== old) return written;
    return next || written;
}

function shownLineDescription(order, row) {
    const source = boqSourceLine(order, row?.sourceKey);
    if (source) {
        const fromSource = liveItemDescription(source) || String(source.descriptionNew || '').trim();
        if (fromSource) return fromSource;
    }
    return mrDescription(row);
}

function mrQtyNumber(value) {
    const text = String(value ?? '').trim();
    if (!text) return 0;
    const amount = Number(text);
    if (!Number.isFinite(amount)) return 0;
    return Math.round(amount * 1000) / 1000;
}

function boqSourceLine(order, sourceKey) {
    const parts = String(sourceKey || '').split(':');
    if (parts[0] === 'boq') {
        return order?.actualBoq?.tables?.[Number(parts[1])]?.rows?.[Number(parts[2])] || null;
    }
    if (parts[0] === 'update') {
        return order?.actualBoq?.updates?.[Number(parts[1])]?.tables?.[Number(parts[2])]?.rows?.[Number(parts[3])] || null;
    }
    return null;
}

function mrGroupKey(sourceKey) {
    const parts = String(sourceKey || '').split(':');
    if (parts[0] === 'update') return `update:${parts[1]}`;
    return parts[0] || '';
}

function mrLine(row) {
    return syncLineTotal({
        sourceKey: row?.sourceKey || '',
        description: mrDescription(row),
        quantity: row?.quantity ?? '',
        boqQuantity: row?.boqQuantity ?? row?.quantity ?? '',
        unitPrice: row?.unitPrice ?? '',
        requiredDate: String(row?.requiredDate || '').slice(0, 10),
        leadTime: row?.leadTime || '',
        vendorName: row?.vendorName || '',
        paymentTerms: paymentTermOption(row?.paymentTerms) || row?.paymentTerms || '',
    });
}

function mrGroupRows(tables, keyPrefix) {
    const rows = [];
    (Array.isArray(tables) ? tables : []).forEach((table, tableIndex) => {
        (Array.isArray(table?.rows) ? table.rows : []).forEach((row, rowIndex) => {
            if (row?.kind === 'header') return;
            rows.push(mrLine({ ...row, sourceKey: `${keyPrefix}:${tableIndex}:${rowIndex}` }));
        });
    });
    return rows;
}

function approvedMrGroups(order) {
    const groups = [];
    if (order?.actualBoq?.status === 'approved') {
        const rows = mrGroupRows(order.actualBoq?.tables, 'boq');
        if (rows.length) groups.push({ sourceKey: 'boq', rows });
    }
    (Array.isArray(order?.actualBoq?.updates) ? order.actualBoq.updates : []).forEach((update, updateIndex) => {
        if (update?.status !== 'approved') return;
        const sourceKey = `update:${updateIndex}`;
        const rows = mrGroupRows(update?.tables, sourceKey);
        if (rows.length) groups.push({ sourceKey, rows });
    });
    return groups;
}

function withBoqQuantity(order, rows) {
    const quantities = boqQtyByKey(order);
    return rows.map((row) => mrLine({
        ...row,
        boqQuantity: quantities.has(row?.sourceKey) ? quantities.get(row.sourceKey) : (row?.boqQuantity ?? row?.quantity),
    }));
}

function mrDocumentNo(order, index) {
    const number = String(order?.workOrderNo || '').trim() || 'WO';
    return `MR-${number}-${String(index + 1).padStart(3, '0')}`;
}

function mrActivityWhen(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString('en-GB', {
        timeZone: 'Asia/Dubai',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

function mrActivityText(entry) {
    const who = String(entry?.byName || 'An employee').trim();
    const item = String(entry?.item || '').trim() || 'Item';
    const detail = String(entry?.detail || '').trim().replace(/\.$/, '');
    if (entry?.action === 'created') return `Created this material request by ${who}.`;
    if (entry?.action === 'added') return `Added ${item}${detail ? ` (${detail})` : ''} by ${who}.`;
    if (entry?.action === 'removed') return `Removed ${item} by ${who}.`;
    if (entry?.action === 'updated') return `Updated ${item}: ${detail} by ${who}.`;
    if (entry?.action === 'submitted') return `Submitted for approval by ${who}.`;
    if (entry?.action === 'approved') return `${detail || 'Approved this material request'} by ${who}.`;
    if (entry?.action === 'rejected') return `Rejected${detail ? `: ${detail}` : ''} by ${who}.`;
    if (entry?.action === 'recalled') return `Recalled this material request by ${who}. It is back before submission.`;
    return `${detail || item} by ${who}.`;
}

function mrHistory(batch) {
    const stored = Array.isArray(batch?.activities) ? batch.activities.filter((row) => row?.action) : [];
    const rows = stored.length ? [...stored] : [];
    if (!rows.length && batch?.requestedByName) {
        rows.push({
            at: batch.requestedAt,
            byName: batch.requestedByName,
            action: 'submitted',
            item: batch.title,
            detail: 'Submitted for approval.',
        });
    }
    if (!stored.length && batch?.decidedByName && (batch.status === 'approved' || batch.status === 'rejected')) {
        rows.push({
            at: batch.decidedAt,
            byName: batch.decidedByName,
            action: batch.status === 'rejected' ? 'rejected' : 'approved',
            item: batch.title,
            detail: batch.status === 'rejected' ? (batch.reason || '') : 'Approved this material request.',
        });
    }
    return rows.sort((left, right) => new Date(left?.at || 0) - new Date(right?.at || 0));
}

function mrBatchView(order, batch, index) {
    return {
        sourceKey: batch?.sourceKey || 'boq',
        title: mrDocumentNo(order, index),
        status: batch?.status || 'open',
        approvalStage: batch?.approvalStage || '',
        reason: batch?.reason || '',
        requestedByName: batch?.requestedByName || '',
        requestedAt: batch?.requestedAt || null,
        decidedByName: batch?.decidedByName || '',
        decidedAt: batch?.decidedAt || null,
        activities: Array.isArray(batch?.activities) ? batch.activities : [],
        viewerCanRecall: Boolean(batch?.viewerCanRecall),
        rows: withBoqQuantity(order, Array.isArray(batch?.rows) ? batch.rows : []).map((row) => ({
            ...row,
            description: shownLineDescription(order, row),
        })),
    };
}

function mrBatches(order) {
    const stored = order?.materialRequest?.batches;
    if (Array.isArray(stored) && stored.length) {
        return stored.map((batch, index) => mrBatchView(order, batch, index));
    }
    if (!order?.materialRequest?.built) return [];
    const rows = [];
    (Array.isArray(order.materialRequest.tables) ? order.materialRequest.tables : []).forEach((table) => {
        (Array.isArray(table?.rows) ? table.rows : []).forEach((row) => {
            if (row?.kind === 'header') return;
            rows.push(row);
        });
    });
    return [mrBatchView(order, {
        sourceKey: 'boq',
        status: order.materialRequest.status || 'open',
        approvalStage: order.materialRequest.approvalStage || '',
        reason: order.materialRequest.reason || '',
        requestedByName: order.materialRequest.requestedByName || '',
        requestedAt: order.materialRequest.requestedAt || null,
        decidedByName: order.materialRequest.decidedByName || '',
        decidedAt: order.materialRequest.decidedAt || null,
        rows,
    }, 0)];
}

function actualBoqQtyAllZero(order) {
    const tables = [
        ...(Array.isArray(order?.actualBoq?.tables) ? order.actualBoq.tables : []),
        ...(Array.isArray(order?.actualBoq?.updates) ? order.actualBoq.updates : []).flatMap((update) => (
            Array.isArray(update?.tables) ? update.tables : []
        )),
    ];
    return !tables.some((table) => (Array.isArray(table?.rows) ? table.rows : []).some((row) => (
        row?.kind !== 'header' && mrQtyNumber(row?.quantity) > 0
    )));
}

function boqQtyByKey(order) {
    const quantities = new Map();
    approvedMrGroups(order).forEach((group) => {
        group.rows.forEach((row) => quantities.set(row.sourceKey, mrQtyNumber(row.quantity)));
    });
    return quantities;
}

function consumedMrQty(batches, exceptSourceKey) {
    const totals = new Map();
    batches.forEach((batch) => {
        if (batch?.status === 'rejected') return;
        if (exceptSourceKey && batch.sourceKey === exceptSourceKey) return;
        (batch.rows || []).forEach((row) => {
            if (!row?.sourceKey) return;
            totals.set(row.sourceKey, mrQtyNumber(totals.get(row.sourceKey)) + mrQtyNumber(row.quantity));
        });
    });
    return totals;
}

function remainingMrRows(order, batches) {
    const consumed = consumedMrQty(batches);
    const quantities = boqQtyByKey(order);
    const rows = [];
    approvedMrGroups(order).forEach((group) => {
        group.rows.forEach((row) => {
            const boqQuantity = quantities.get(row.sourceKey) || 0;
            const balance = boqQuantity - mrQtyNumber(consumed.get(row.sourceKey));
            if (balance <= 0) return;
            rows.push(mrLine({ ...row, quantity: balance, boqQuantity }));
        });
    });
    return rows;
}

function mrRowsValue(rows) {
    return tableSummary(rows).amount;
}

function nextMrRows(order, batches) {
    const opened = new Set(batches.map((batch) => batch.sourceKey));
    const nextGroup = approvedMrGroups(order).find((group) => (
        !opened.has(group.sourceKey) && group.rows.some((row) => mrQtyNumber(row.quantity) > 0)
    ));
    const consumed = consumedMrQty(batches);
    const quantities = boqQtyByKey(order);
    const rows = [];
    approvedMrGroups(order).forEach((group) => {
        group.rows.forEach((row) => {
            const boqQuantity = quantities.get(row.sourceKey) || 0;
            const balance = boqQuantity - mrQtyNumber(consumed.get(row.sourceKey));
            if (balance <= 0) return;
            if (group.sourceKey !== nextGroup?.sourceKey && !opened.has(group.sourceKey)) return;
            rows.push(mrLine({ ...row, quantity: balance, boqQuantity }));
        });
    });
    return rows;
}

function nextMrCreate(order) {
    if (order?.actualBoq?.status !== 'approved') return null;
    const batches = mrBatches(order);
    const zero = actualBoqQtyAllZero(order);
    const rows = nextMrRows(order, batches);
    if (zero || !rows.length) return null;
    const number = mrDocumentNo(order, batches.length);
    const last = batches[batches.length - 1];
    const blocked = Boolean(batches.length) && last.status !== 'pending' && last.status !== 'approved';
    return {
        label: 'Create',
        number,
        disabled: blocked,
        reason: blocked ? 'Submit or approve the current material request before creating the next one.' : '',
    };
}

function mrPendingRows(order, batches, edits) {
    const live = batches.map((batch) => ({
        ...batch,
        rows: edits[batch.sourceKey] || batch.rows,
    }));
    const consumed = consumedMrQty(live);
    const opened = new Set();
    batches.forEach((batch) => {
        opened.add(batch.sourceKey);
        (batch.rows || []).forEach((row) => opened.add(mrGroupKey(row.sourceKey)));
        (edits[batch.sourceKey] || []).forEach((row) => opened.add(mrGroupKey(row.sourceKey)));
    });
    const onScreen = new Set();
    live.forEach((batch) => {
        if (batch.status === 'rejected') return;
        (batch.rows || []).forEach((row) => { if (row.sourceKey) onScreen.add(row.sourceKey); });
    });
    const quantities = boqQtyByKey(order);
    const pending = [];
    quantities.forEach((boqQuantity, sourceKey) => {
        const balance = boqQuantity - mrQtyNumber(consumed.get(sourceKey));
        if (balance <= 0 || onScreen.has(sourceKey) || !opened.has(mrGroupKey(sourceKey))) return;
        const line = approvedMrGroups(order).flatMap((group) => group.rows).find((row) => row.sourceKey === sourceKey);
        pending.push({ sourceKey, description: line?.description || 'Item', balance });
    });
    return pending;
}

async function updateWorkOrder(id, body) {
    try {
        const response = await axiosInstance.patch(`/WorkOrder/${id}`, body, { skipToast: true });
        return response.data || {};
    } catch (error) {
        throw new Error(error?.response?.data?.message || 'Could not save');
    }
}

function MaterialRequest({ order, onSaved }) {
    const { toast } = useToast();
    const preferLatest = useRef(false);
    const [edits, setEdits] = useState({});
    const [rejectNotes, setRejectNotes] = useState({});
    const [saving, setSaving] = useState(false);
    const [catalog, setCatalog] = useState([]);
    const [vendors, setVendors] = useState([]);
    const [activeTitle, setActiveTitle] = useState('');
    const [mrSection, setMrSection] = useState('mr');
    const batches = useMemo(() => mrBatches(order), [order]);
    const batchTitles = batches.map((batch) => batch.title).join('|');

    useEffect(() => {
        setActiveTitle((current) => {
            if (preferLatest.current) {
                preferLatest.current = false;
                return batches.at(-1)?.title || '';
            }
            if (batches.some((batch) => batch.title === current)) return current;
            return batches[0]?.title || '';
        });
    }, [batchTitles]);

    useEffect(() => {
        let ignore = false;
        loadBoqCatalog().then((result) => {
            if (ignore) return;
            setCatalog(result.items || []);
            setVendors(result.vendors || []);
        });
        return () => {
            ignore = true;
        };
    }, []);
    const createNext = nextMrCreate(order);
    const pendingRows = mrPendingRows(order, batches, edits);
    const liveBatches = batches.map((batch) => ({
        ...batch,
        rows: edits[batch.sourceKey] || batch.rows,
    }));
    const mrHeader = [
        ['Total MR value', liveBatches.filter((batch) => batch.status !== 'rejected').reduce((sum, batch) => sum + mrRowsValue(batch.rows), 0)],
        ['MR yet to create value', mrRowsValue(remainingMrRows(order, liveBatches))],
        ['MR pending for approval', liveBatches.filter((batch) => batch.status === 'pending').reduce((sum, batch) => sum + mrRowsValue(batch.rows), 0)],
    ];
    const stamp = useMemo(() => JSON.stringify(batches.map((batch) => ({
        sourceKey: batch.sourceKey,
        status: batch.status,
        stage: batch.approvalStage,
        reason: batch.reason,
        rows: batch.rows,
    }))), [batches]);

    useEffect(() => {
        const next = {};
        JSON.parse(stamp).forEach((batch) => { next[batch.sourceKey] = batch.rows; });
        setEdits(next);
        setRejectNotes({});
    }, [stamp]);

    const patchRow = (sourceKey, index, patch) => {
        setEdits((current) => {
            const rows = [...(current[sourceKey] || [])];
            rows[index] = syncLineTotal({ ...rows[index], ...patch });
            return { ...current, [sourceKey]: rows };
        });
    };
    const removeRow = (sourceKey, index) => {
        setEdits((current) => {
            const rows = [...(current[sourceKey] || [])];
            rows.splice(index, 1);
            return { ...current, [sourceKey]: rows };
        });
    };
    const balanceFor = (batchKey, row) => {
        const usedElsewhere = batches.reduce((sum, batch) => {
            if (batch.sourceKey === batchKey || batch.status === 'rejected') return sum;
            return sum + (edits[batch.sourceKey] || batch.rows).reduce((lineSum, line) => (
                line.sourceKey === row.sourceKey ? lineSum + mrQtyNumber(line.quantity) : lineSum
            ), 0);
        }, 0);
        const available = Math.max(0, mrQtyNumber(row.boqQuantity) - usedElsewhere);
        return { available, pending: Math.max(0, available - mrQtyNumber(row.quantity)) };
    };

    const payloadRows = (sourceKey) => (edits[sourceKey] || []).map((row) => ({
        sourceKey: row.sourceKey,
        description: row.description,
        quantity: row.quantity,
        unitPrice: row.unitPrice,
        requiredDate: row.requiredDate,
        leadTime: row.leadTime,
        vendorName: row.vendorName,
        paymentTerms: row.paymentTerms,
    }));

    const saveOrder = async (body, successTitle) => {
        setSaving(true);
        try {
            const response = await updateWorkOrder(order._id, body);
            if (body.createMaterialRequest) preferLatest.current = true;
            onSaved?.(response.workOrder);
            toast({ title: successTitle, description: response.emailMessage || '' });
        } catch (err) {
            toast({ title: 'Could not save', description: err.message, variant: 'destructive' });
        } finally {
            setSaving(false);
        }
    };

    const create = () => saveOrder({ createMaterialRequest: true }, `${createNext?.number || 'Material request'} created`);
    const saveDraft = (sourceKey) => saveOrder(
        { saveMaterialRequestDraft: true, mrSourceKey: sourceKey, materialRequestRows: payloadRows(sourceKey) },
        'Draft saved',
    );
    const submit = (sourceKey) => saveOrder(
        { submitMaterialRequest: true, mrSourceKey: sourceKey, materialRequestRows: payloadRows(sourceKey) },
        'Submitted for approval',
    );
    const recall = (sourceKey) => saveOrder(
        { recallMaterialRequest: true, mrSourceKey: sourceKey },
        'Recalled',
    );
    const decide = (sourceKey, decision) => {
        if (decision === 'reject' && !String(rejectNotes[sourceKey] || '').trim()) {
            toast({ title: 'Description required', description: 'Add a description before rejecting.', variant: 'destructive' });
            return;
        }
        saveOrder({
            decideMaterialRequest: decision,
            mrSourceKey: sourceKey,
            rejectReason: decision === 'reject' ? rejectNotes[sourceKey] : '',
            materialRequestRows: payloadRows(sourceKey),
        }, decision === 'approve' ? 'Approved' : 'Rejected');
    };

    const shown = batches.find((batch) => batch.title === activeTitle) || batches[0] || null;
    const vendorNames = useMemo(() => optionList(vendors.map((vendor) => vendor.name), ''), [vendors]);

    return (
        <div className="space-y-4">
            <div>
                <h3 className="text-base font-semibold text-slate-950">Material request</h3>
                <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 rounded-xl border border-[#e6eef6] bg-[#f8fbff] px-4 py-3">
                    {mrHeader.map(([label, value]) => (
                        <p key={label} className="text-[calc(12px*var(--erp-ui))] text-slate-500">
                            {label}
                            <span className="mt-0.5 block text-[calc(15px*var(--erp-ui))] font-semibold tabular-nums text-slate-800">{money(value)}</span>
                        </p>
                    ))}
                </div>
                <p className="mt-2 text-sm text-slate-500">
                    Each material request is its own tab. Under it, MR is the lines and Activities is that request’s history. Create appears after the tabs when approved actual BOQ quantity is still pending.
                </p>
            </div>
            {batches.length || createNext ? (
                <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Material requests">
                    {liveBatches.map((batch) => {
                        const selected = shown?.title === batch.title;
                        const tone = mrLpoTone(order, batch);
                        const toneClass = tone === 'full'
                            ? 'border-emerald-400 bg-emerald-100 text-emerald-900'
                            : tone === 'partial'
                                ? 'border-amber-300 bg-amber-100 text-amber-950'
                                : 'border-[#e5edf6] bg-white text-slate-700';
                        const total = money(mrRowsValue(batch.rows));
                        return (
                            <button
                                key={batch.title}
                                type="button"
                                role="tab"
                                aria-selected={selected}
                                title={`${total}. ${tone === 'full' ? 'Every item is on a vendor LPO' : tone === 'partial' ? 'Some items are on a vendor LPO' : 'No items are on a vendor LPO'}`}
                                onClick={() => setActiveTitle(batch.title)}
                                className={`inline-flex h-10 items-center gap-2 rounded-xl border px-4 text-[calc(14px*var(--erp-ui))] font-semibold ${toneClass} ${selected ? 'ring-2 ring-[#2f6fed]' : 'hover:brightness-95'} ${FOCUS}`}
                            >
                                <span>{batch.title}</span>
                                <span className="text-[calc(12px*var(--erp-ui))] font-medium tabular-nums opacity-80">{total}</span>
                            </button>
                        );
                    })}
                    {createNext ? (
                        <button
                            type="button"
                            disabled={saving || createNext.disabled}
                            title={createNext.reason || `Create ${createNext.number}`}
                            onClick={create}
                            className={`inline-flex h-10 items-center rounded-xl bg-[#7C3AED] px-4 text-sm font-semibold text-white hover:bg-[#6D28D9] disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`}
                        >
                            {saving ? 'Creating…' : 'Create'}
                        </button>
                    ) : null}
                </div>
            ) : null}
            {createNext?.disabled && createNext.reason ? (
                <p className="text-sm text-slate-500">{createNext.reason}</p>
            ) : null}
            {pendingRows.length ? (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
                    <h4 className="text-sm font-semibold text-amber-900">Pending balance</h4>
                    <p className="mt-1 text-xs text-amber-800">The next material request includes these quantities.</p>
                    <ul className="mt-2 space-y-1 text-sm text-amber-900">
                        {pendingRows.map((row) => (
                            <li key={row.sourceKey}>{row.description}: {row.balance}</li>
                        ))}
                    </ul>
                </div>
            ) : null}
            {shown ? [shown].map((batch) => {
                const rows = edits[batch.sourceKey] || batch.rows;
                const summary = tableSummary(rows);
                const canPrepare = ['open', 'draft', 'rejected'].includes(batch.status);
                const canDecide = batch.status === 'pending' && (
                    batch.approvalStage === 'manager' ? Boolean(order.viewerCanApproveMrManager) : Boolean(order.viewerIsPurchaseOfficer)
                );
                const canEdit = canPrepare || canDecide;
                const submitLabel = 'Submit for approval';
                const history = mrHistory(batch);
                const statusLabel = batch.status === 'pending'
                    ? (batch.approvalStage === 'manager' ? 'Waiting for the project manager' : 'Waiting for the purchase officer')
                    : batch.status === 'approved' ? 'Approved' : batch.status === 'rejected' ? 'Rejected' : batch.status === 'draft' ? 'Draft' : 'Open';
                return (
                    <div key={batch.sourceKey} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-sm font-semibold text-slate-900">{batch.title}</h4>
                            <span className="text-xs font-medium text-slate-500">{statusLabel}</span>
                        </div>
                        <div className="flex flex-wrap gap-2" role="tablist" aria-label={`${batch.title} sections`}>
                            {['mr', 'activities'].map((section) => {
                                const selected = mrSection === section;
                                return (
                                    <button
                                        key={section}
                                        type="button"
                                        role="tab"
                                        aria-selected={selected}
                                        onClick={() => setMrSection(section)}
                                        className={selected
                                            ? `inline-flex h-9 items-center rounded-lg border border-[#2f6fed] bg-[#e8f1ff] px-3 text-sm font-semibold text-[#2f6fed] ${FOCUS}`
                                            : `inline-flex h-9 items-center rounded-lg border border-[#e5edf6] bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-[#f4f7fb] ${FOCUS}`}
                                    >
                                        {section === 'mr' ? 'MR' : 'Activities'}
                                    </button>
                                );
                            })}
                        </div>
                        {batch.status === 'pending' && batch.viewerCanRecall ? (
                            <div className="flex flex-wrap items-center gap-3">
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => recall(batch.sourceKey)}
                                    className={`inline-flex h-10 items-center rounded-xl border border-amber-300 bg-amber-50 px-4 text-sm font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-60 ${FOCUS}`}
                                >
                                    Recall
                                </button>
                                <p className="text-sm text-slate-500">This returns the approval to before submission.</p>
                            </div>
                        ) : null}
                        {batch.status === 'rejected' && batch.reason ? (
                            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{batch.reason}</p>
                        ) : null}
                        {mrSection === 'activities' ? (
                            <div className="space-y-2">
                                {history.length ? history.map((entry, index) => (
                                    <div key={`${entry.action}-${entry.at || index}-${index}`} className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                                        <p className="text-xs font-medium text-slate-500">{mrActivityWhen(entry.at)}</p>
                                        <p className="mt-1 text-sm text-slate-800">{mrActivityText(entry)}</p>
                                    </div>
                                )) : (
                                    <p className="text-sm text-slate-500">No activity has been recorded for this material request yet.</p>
                                )}
                            </div>
                        ) : null}
                        {mrSection === 'mr' ? (
                        <>
                        <div className="overflow-x-auto rounded-2xl border border-slate-200">
                            <table className="w-full min-w-[980px] border-collapse text-sm">
                                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                                    <tr>
                                        {['Description', 'Available stock', 'Qty', 'Unit price', 'Total', 'Vendor name', 'Payment terms'].map((label) => (
                                            <th key={label} className="border-b border-slate-200 px-3 py-3">{label}</th>
                                        ))}
                                        {canEdit ? <th className="border-b border-slate-200 px-3 py-3">Remove</th> : null}
                                    </tr>
                                </thead>
                                <tbody>
                                    {rows.map((row, index) => {
                                        const stockLine = boqSourceLine(order, row.sourceKey);
                                        const stock = stockLine ? stockText(stockLine, catalog) : '';
                                        return (
                                        <tr key={row.sourceKey || index} className="border-b border-slate-100 align-top">
                                            <td className="px-3 py-2">
                                                <input value={row.description} disabled={!canEdit} onChange={(event) => patchRow(batch.sourceKey, index, { description: event.target.value })} className={`h-10 w-full min-w-[220px] rounded-lg border border-slate-200 px-2 ${FOCUS}`} />
                                            </td>
                                            <td className="px-3 py-2 text-right tabular-nums text-slate-700">{stock || '—'}</td>
                                            <td className="px-3 py-2">
                                                <input
                                                    value={row.quantity}
                                                    disabled={!canEdit}
                                                    onChange={(event) => {
                                                        const { available } = balanceFor(batch.sourceKey, row);
                                                        const typed = event.target.value;
                                                        const amount = Number(typed);
                                                        let quantity = typed;
                                                        if (typed !== '' && Number.isFinite(amount)) {
                                                            if (amount < 0) quantity = '0';
                                                            else if (amount > available) quantity = String(available);
                                                        }
                                                        patchRow(batch.sourceKey, index, { quantity });
                                                    }}
                                                    className={`h-10 w-24 rounded-lg border border-slate-200 px-2 ${FOCUS}`}
                                                />
                                                {balanceFor(batch.sourceKey, row).pending > 0 ? (
                                                    <p className="mt-1 text-xs font-medium text-amber-700">Pending {balanceFor(batch.sourceKey, row).pending}</p>
                                                ) : null}
                                            </td>
                                            <td className="px-3 py-2"><input value={row.unitPrice} disabled={!canEdit} onChange={(event) => patchRow(batch.sourceKey, index, { unitPrice: event.target.value })} className={`h-10 w-28 rounded-lg border border-slate-200 px-2 ${FOCUS}`} /></td>
                                            <td className="px-3 py-2 text-right tabular-nums text-slate-700">{money(row.total)}</td>
                                            <td className="min-w-[180px] px-3 py-2">
                                                <CellSuggest
                                                    value={row.vendorName || ''}
                                                    options={optionList(vendorNames, row.vendorName)}
                                                    readOnly={!canEdit}
                                                    onPick={(value) => {
                                                        const vendor = vendors.find((item) => sameName(item.name, value));
                                                        patchRow(batch.sourceKey, index, {
                                                            vendorName: value,
                                                            paymentTerms: paymentTermOption(vendor?.paymentTerms) || row.paymentTerms,
                                                        });
                                                    }}
                                                />
                                            </td>
                                            <td className="px-3 py-2">
                                                <select value={paymentTermOption(row.paymentTerms) || row.paymentTerms || ''} disabled={!canEdit} onChange={(event) => patchRow(batch.sourceKey, index, { paymentTerms: event.target.value })} className={`h-10 w-40 rounded-lg border border-slate-200 px-2 ${FOCUS}`}>
                                                    <option value="">Select</option>
                                                    {paymentTermChoices(row.paymentTerms).map((option) => (
                                                        <option key={option} value={option}>{option}</option>
                                                    ))}
                                                </select>
                                            </td>
                                            {canEdit ? (
                                                <td className="px-3 py-2">
                                                    <button type="button" onClick={() => removeRow(batch.sourceKey, index)} className={`h-10 rounded-lg border border-rose-200 px-3 text-sm font-semibold text-rose-700 hover:bg-rose-50 ${FOCUS}`}>Remove</button>
                                                </td>
                                            ) : null}
                                        </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                        <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600">
                            <span>Cash purchase: <span className="font-semibold tabular-nums text-slate-900">{money(summary.cash)}</span></span>
                            <span>Credit: <span className="font-semibold tabular-nums text-slate-900">{money(summary.credit)}</span></span>
                            <span>Subtotal: <span className="font-semibold tabular-nums text-slate-900">{money(summary.cash + summary.credit)}</span></span>
                            <span>Total: <span className="font-semibold tabular-nums text-slate-900">{money(summary.amount)}</span></span>
                        </p>
                        {canPrepare ? (
                            <div className="flex flex-wrap gap-2">
                                <button type="button" disabled={saving} onClick={() => saveDraft(batch.sourceKey)} className={`inline-flex h-11 items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 ${FOCUS}`}>Draft</button>
                                <button type="button" disabled={saving} onClick={() => submit(batch.sourceKey)} className={`inline-flex h-11 items-center rounded-xl bg-[#7C3AED] px-4 text-sm font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-60 ${FOCUS}`}>{submitLabel}</button>
                            </div>
                        ) : null}
                        {canDecide ? (
                            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                                <textarea
                                    value={rejectNotes[batch.sourceKey] || ''}
                                    onChange={(event) => setRejectNotes((current) => ({ ...current, [batch.sourceKey]: event.target.value }))}
                                    rows={2}
                                    placeholder="Description, required when rejecting"
                                    className={`w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm ${FOCUS}`}
                                />
                                <div className="flex flex-wrap gap-2">
                                    <button type="button" disabled={saving} onClick={() => decide(batch.sourceKey, 'approve')} className={`inline-flex h-11 items-center rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 ${FOCUS}`}>Approve</button>
                                    <button type="button" disabled={saving || !String(rejectNotes[batch.sourceKey] || '').trim()} onClick={() => decide(batch.sourceKey, 'reject')} className={`inline-flex h-11 items-center rounded-xl border border-rose-200 bg-white px-4 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60 ${FOCUS}`}>Reject</button>
                                </div>
                            </div>
                        ) : null}
                        </>
                        ) : null}
                    </div>
                );
            }) : (
                <p className="text-sm text-slate-500">
                    {order?.actualBoq?.status === 'approved'
                        ? 'Create the first material request from the approved actual BOQ.'
                        : 'The actual BOQ has to be approved before a material request can be created.'}
                </p>
            )}
        </div>
    );
}

function mrLpoTone(order, batch) {
    const lpos = Array.isArray(order?.vendorLpos) ? order.vendorLpos : [];
    const lines = Array.isArray(batch?.rows) ? batch.rows : [];
    if (!lines.length) return 'none';
    const added = new Set();
    lpos.forEach((entry) => {
        (entry.rows || []).forEach((line) => added.add(vendorLineKey(line)));
    });
    let covered = 0;
    lines.forEach((row) => {
        if (added.has(vendorLineKey({ ...row, mrTitle: batch.title }))) covered += 1;
    });
    if (!covered) return 'none';
    if (covered === lines.length) return 'full';
    return 'partial';
}

function pendingVendorLpoCount(order) {
    return mrBatches(order).filter((batch) => mrLpoTone(order, batch) !== 'full').length;
}

function vendorLineKey(row) {
    return [row?.mrTitle, row?.sourceKey, row?.description].map((part) => String(part || '').trim()).join('::');
}

function submittedVendorLines(order) {
    const rows = [];
    mrBatches(order).forEach((batch) => {
        if (batch.status !== 'pending' && batch.status !== 'approved') return;
        (batch.rows || []).forEach((row) => {
            const vendorName = String(row?.vendorName || '').trim();
            if (!vendorName) return;
            rows.push({
                sourceKey: row.sourceKey || '',
                mrTitle: batch.title,
                description: shownLineDescription(order, row),
                matchDescription: mrDescription(row),
                quantity: row.quantity ?? '',
                unitPrice: row.unitPrice ?? '',
                total: row.total ?? '',
                paymentTerms: row.paymentTerms || '',
                accountId: row.accountId || '',
                accountName: row.accountName || '',
                vendorName,
            });
        });
    });
    return rows;
}

function poListDate(value) {
    const text = String(value || '').trim();
    const match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return text || '—';
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function poStatusClass(status) {
    const value = String(status || '').toUpperCase();
    if (/APPROVED|BILLED/.test(value) && !/YET|PARTIAL/.test(value)) return 'font-semibold text-emerald-600';
    if (/CLOSED|CANCEL/.test(value)) return 'font-semibold text-rose-600';
    if (/PARTIAL/.test(value)) return 'font-semibold text-amber-500';
    if (/YET/.test(value)) return 'font-semibold text-orange-500';
    if (/ISSUED|OPEN/.test(value)) return 'font-semibold text-sky-600';
    return 'font-semibold text-slate-500';
}

function localVendorLpoList(order, lpos) {
    return lpos.map((entry) => ({
        vendorName: entry.vendorName,
        date: entry.lpoDate || '',
        location: 'VEGA DXB',
        purchaseOrderNumber: entry.lpoNo || '',
        reference: order?.workOrderNo || '',
        status: entry.status === 'close' ? 'CLOSED' : 'OPEN',
        billedStatus: '',
        amount: tableSummary(entry.rows).amount,
        currency: 'AED',
        deliveryDate: '',
    })).sort((left, right) => String(right.date || '').localeCompare(String(left.date || '')));
}

const VENDOR_LPO_COLUMNS = [
    { key: 'drag', label: '', width: 36, min: 32, max: 72 },
    { key: 'description', label: 'Item details', width: 340, min: 160, max: 760 },
    { key: 'account', label: 'Account', width: 200, min: 140, max: 360 },
    { key: 'quantity', label: 'Quantity', width: 110, min: 72, max: 220 },
    { key: 'rate', label: 'Rate', width: 120, min: 80, max: 240 },
    { key: 'amount', label: 'Amount', width: 130, min: 90, max: 260 },
    { key: 'actions', label: '', width: 52, min: 44, max: 96 },
];

function vendorDescKey(value) {
    return String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function remainingVendorLines(materialLines, formRows, storedLines = []) {
    const pool = new Map();
    (formRows || []).forEach((row) => {
        const key = vendorDescKey(row?.description);
        if (!key) return;
        pool.set(key, (pool.get(key) || 0) + mrQtyNumber(row?.quantity));
    });
    const storedDesc = new Map();
    (storedLines || []).forEach((row) => {
        const source = String(row?.sourceKey || '').trim();
        const key = vendorDescKey(row?.description);
        if (source && key && !storedDesc.has(source)) storedDesc.set(source, key);
    });
    const remaining = [];
    (materialLines || []).forEach((line) => {
        const need = mrQtyNumber(line?.quantity);
        if (need <= 0) return;
        const keys = [];
        [line?.description, line?.matchDescription, storedDesc.get(String(line?.sourceKey || '').trim())]
            .map(vendorDescKey)
            .forEach((key) => {
                if (key && !keys.includes(key)) keys.push(key);
            });
        if (!keys.length) return;
        let left = need;
        keys.forEach((key) => {
            if (left <= 0) return;
            const have = pool.get(key) || 0;
            const used = Math.min(left, have);
            if (used > 0) pool.set(key, have - used);
            left -= used;
        });
        left = Math.round(left * 1000) / 1000;
        if (left > 0) remaining.push({ ...line, quantity: left });
    });
    return remaining;
}

function AccountSelect({ value, name, accounts, onChange }) {
    const id = String(value || '');
    const known = accounts.some((account) => String(account.account_id || '') === id);
    return (
        <select
            value={id}
            onChange={(event) => {
                const nextId = event.target.value;
                const account = accounts.find((item) => String(item.account_id || '') === nextId);
                onChange({
                    accountId: nextId,
                    accountName: String(account?.account_name || account?.name || '').trim(),
                });
            }}
            aria-label="Account"
            className={`h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800 ${FOCUS}`}
        >
            <option value="">Select account</option>
            {id && !known ? <option value={id}>{name || id}</option> : null}
            {accounts.map((account) => {
                const accountId = String(account.account_id || '');
                if (!accountId) return null;
                return (
                    <option key={accountId} value={accountId}>
                        {account.account_name || account.name}
                    </option>
                );
            })}
        </select>
    );
}

const SUPPLY_PLACES = [
    { code: 'DU', label: 'Dubai' },
    { code: 'AZ', label: 'Abu Dhabi' },
    { code: 'SH', label: 'Sharjah' },
    { code: 'AJ', label: 'Ajman' },
    { code: 'UQ', label: 'Umm Al Quwain' },
    { code: 'RK', label: 'Ras Al Khaimah' },
    { code: 'FU', label: 'Fujairah' },
];

function poLineAmount(row) {
    const quantity = Number(row?.quantity);
    const rate = Number(row?.unitPrice);
    if (!Number.isFinite(quantity) || !Number.isFinite(rate)) return 0;
    return Math.round(quantity * rate * 100) / 100;
}

function poLineTax(row) {
    const percentage = Number(row?.taxPercentage);
    if (!Number.isFinite(percentage)) return 0;
    return Math.round(poLineAmount(row) * percentage) / 100;
}

async function readBlobError(error, fallback) {
    const data = error?.response?.data;
    if (data instanceof Blob) {
        try {
            const parsed = JSON.parse(await data.text());
            if (parsed?.message) return parsed.message;
        } catch {
            /* The PDF error body was not JSON. */
        }
    }
    return error?.response?.data?.message || error?.message || fallback;
}

function ZohoSyncButton({ visible, syncing, error, onSync }) {
    if (!visible && !error) return null;
    return (
        <div className="flex max-w-xl flex-col items-stretch gap-2 sm:items-end">
            {visible ? (
                <button
                    type="button"
                    disabled={syncing}
                    onClick={onSync}
                    className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60 ${FOCUS}`}
                >
                    <RefreshCw size={15} className={syncing ? 'animate-spin' : ''} />
                    {syncing ? 'Syncing…' : 'Sync to the Zoho updates'}
                </button>
            ) : null}
            {error ? <p className="whitespace-pre-line text-sm text-rose-700 sm:text-right">{error}</p> : null}
        </div>
    );
}

function VendorPoDocument({ orderId, vendorName, number, canEdit, onEdit, zohoChanged, syncing, syncError, onSync }) {
    const [url, setUrl] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let objectUrl = '';
        let ignore = false;
        setLoading(true);
        setError('');
        setUrl('');
        axiosInstance.get(`/WorkOrder/${orderId}/vendor-lpo-pdf`, {
            params: { vendorName },
            responseType: 'blob',
            skipToast: true,
        }).then((response) => {
            if (ignore) return;
            objectUrl = URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));
            setUrl(objectUrl);
        }).catch(async (loadError) => {
            if (!ignore) setError(await readBlobError(loadError, 'Could not open the purchase order'));
        }).finally(() => {
            if (!ignore) setLoading(false);
        });
        return () => {
            ignore = true;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [orderId, vendorName]);

    const download = () => {
        if (!url) return;
        const link = document.createElement('a');
        link.href = url;
        link.download = `${number || 'purchase-order'}.pdf`;
        link.click();
    };

    return (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h4 className="text-sm font-semibold text-slate-900">{number || vendorName}</h4>
                <div className="flex flex-wrap items-center justify-end gap-2">
                    <ZohoSyncButton visible={zohoChanged && canEdit} syncing={syncing} error={syncError} onSync={onSync} />
                    <button type="button" disabled={!url} onClick={download} className={`inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 ${FOCUS}`}>
                        <Download size={15} />
                        Download
                    </button>
                    {canEdit ? (
                        <button type="button" onClick={onEdit} className={`inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#7C3AED] px-3 text-sm font-semibold text-white hover:bg-[#6D28D9] ${FOCUS}`}>
                            <Pencil size={15} />
                            Edit
                        </button>
                    ) : null}
                </div>
            </div>
            {loading ? <p className="text-sm text-slate-500">Opening the purchase order…</p> : null}
            {error ? <p className="text-sm text-rose-700">{error}</p> : null}
            {url ? <iframe title={`${number || vendorName} purchase order`} src={url} className="h-[820px] w-full rounded-xl border border-slate-200 bg-slate-50" /> : null}
        </div>
    );
}

function VendorPoEditor({ orderId, vendorName, accounts, canSave, directToZoho, purchaseOfficerName, onCancel, onSaved, materialLines = [], storedLines = [], zohoChanged = false, syncing = false, syncError = '', onSync }) {
    const { toast } = useToast();
    const [form, setForm] = useState(null);
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [rejectReason, setRejectReason] = useState('');
    const [syncStamp, setSyncStamp] = useState(0);

    useEffect(() => {
        let ignore = false;
        setLoading(true);
        setError('');
        axiosInstance.get(`/WorkOrder/${orderId}/vendor-lpo-form`, {
            params: { vendorName },
            skipToast: true,
        }).then((response) => {
            if (ignore) return;
            const next = response.data?.form || null;
            setForm(next);
            setRows(Array.isArray(next?.rows) ? next.rows.map((row) => ({ ...row })) : []);
        }).catch((loadError) => {
            if (!ignore) setError(loadError?.response?.data?.message || 'Could not open the purchase order');
        }).finally(() => {
            if (!ignore) setLoading(false);
        });
        return () => {
            ignore = true;
        };
    }, [orderId, vendorName, syncStamp]);

    const subtotal = rows.reduce((sum, row) => sum + poLineAmount(row), 0);
    const taxTotal = rows.reduce((sum, row) => sum + poLineTax(row), 0);
    const pendingLines = remainingVendorLines(materialLines, rows, storedLines);

    const addRemainingRow = () => {
        const next = remainingVendorLines(materialLines, rows, storedLines)[0];
        if (!next) return;
        const sample = rows.find((row) => row.accountId || row.taxId) || rows[0] || {};
        setRows((current) => [...current, {
            sourceKey: next.sourceKey || '',
            mrTitle: next.mrTitle || '',
            description: next.description || '',
            quantity: next.quantity ?? '',
            unitPrice: next.unitPrice ?? '',
            paymentTerms: next.paymentTerms || '',
            accountId: next.accountId || sample.accountId || '',
            accountName: next.accountName || sample.accountName || '',
            taxId: sample.taxId || '',
            taxName: sample.taxName || '',
            taxPercentage: sample.taxPercentage || 0,
            lineItemId: '',
            vendorName: form?.vendorName || vendorName,
        }]);
    };

    const patchRow = (index, patch) => {
        setRows((current) => current.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)));
    };

    const saveForm = async () => {
        if (!form || saving || !canSave) return;
        setSaving(true);
        setError('');
        try {
            const response = await updateWorkOrder(orderId, {
                ...(form.mode === 'edit' ? { updateVendorZohoLpo: true } : { createVendorZohoLpo: true }),
                vendorName: form.vendorName,
                date: form.date,
                deliveryDate: form.deliveryDate,
                reference: form.reference,
                purchaseOrderNumber: form.purchaseOrderNumber,
                placeOfSupplyCode: form.placeOfSupplyCode,
                paymentTerms: form.paymentTerms,
                paymentTermsDays: form.paymentTermsDays,
                locationId: form.locationId,
                rows,
            });
            toast({
                title: response.approvalSent
                    ? 'Sent for approval'
                    : (form.mode === 'edit' ? 'Purchase order updated' : 'Purchase order created'),
                description: response.emailMessage || '',
            });
            onSaved?.(response.workOrder);
        } catch (saveError) {
            setError(saveError.message || 'Could not save the purchase order');
        } finally {
            setSaving(false);
        }
    };

    const decideForm = async (decision) => {
        if (!form || saving || !canSave) return;
        setSaving(true);
        setError('');
        try {
            const response = await updateWorkOrder(orderId, {
                decideVendorZohoLpo: decision,
                rejectReason,
                vendorName: form.vendorName,
                date: form.date,
                deliveryDate: form.deliveryDate,
                reference: form.reference,
                purchaseOrderNumber: form.purchaseOrderNumber,
                placeOfSupplyCode: form.placeOfSupplyCode,
                paymentTerms: form.paymentTerms,
                paymentTermsDays: form.paymentTermsDays,
                locationId: form.locationId,
                rows,
            });
            toast({
                title: decision === 'reject' ? 'Purchase order rejected' : 'Purchase order created',
                description: response.emailMessage || '',
            });
            onSaved?.(response.workOrder);
        } catch (saveError) {
            setError(saveError.message || 'Could not update the purchase order');
        } finally {
            setSaving(false);
        }
    };

    const showZohoSync = canSave && (zohoChanged || Boolean(form?.zohoChanged));
    const runSync = async () => {
        if (!onSync || syncing) return;
        try {
            await onSync();
            setSyncStamp((value) => value + 1);
        } catch {
            /* The purchase order view shows the material-request message. */
        }
    };

    if (loading) return <p className="text-sm text-slate-500">Opening the purchase order…</p>;
    if (!form) return <p className="text-sm text-rose-700">{error || 'Could not open the purchase order'}</p>;

    const fieldClass = `mt-1 h-10 w-full rounded-lg border border-slate-200 px-2 text-sm font-normal text-slate-800 ${FOCUS}`;
    const lockedClass = 'mt-1 h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 text-sm font-normal text-slate-700';

    return (
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h4 className="text-sm font-semibold text-slate-900">{form.mode === 'edit' ? 'Edit purchase order' : 'New purchase order'}</h4>
                <div className="flex flex-wrap items-center justify-end gap-3">
                    <ZohoSyncButton visible={form.mode === 'edit' && showZohoSync} syncing={syncing} error={syncError} onSync={runSync} />
                    {onCancel ? (
                        <button type="button" onClick={onCancel} className={`text-sm font-semibold text-[#2f6fed] ${FOCUS}`}>Back to purchase order</button>
                    ) : null}
                </div>
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <label className="text-xs font-semibold text-slate-500">
                    Vendor name
                    <input value={form.vendorName || ''} readOnly className={lockedClass} />
                </label>
                <label className="text-xs font-semibold text-slate-500">
                    Tax treatment
                    <input value={form.taxTreatment || ''} readOnly className={lockedClass} />
                </label>
                <label className="text-xs font-semibold text-slate-500">
                    Billing address
                    <textarea value={form.billingAddress || ''} readOnly rows={4} className="mt-1 w-full resize-y rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-sm font-normal text-slate-700" />
                </label>
                <label className="text-xs font-semibold text-slate-500">
                    Delivery address
                    <textarea value={form.deliveryAddress || form.locationName || ''} readOnly rows={4} className="mt-1 w-full resize-y rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-sm font-normal text-slate-700" />
                </label>
                <label className="text-xs font-semibold text-slate-500">
                    Place of supply
                    <select value={form.placeOfSupplyCode || 'DU'} onChange={(event) => setForm((current) => current && { ...current, placeOfSupplyCode: event.target.value })} className={fieldClass}>
                        {SUPPLY_PLACES.map((place) => <option key={place.code} value={place.code}>{place.label}</option>)}
                    </select>
                </label>
                <label className="text-xs font-semibold text-slate-500">
                    Location
                    <input value={form.locationName || 'VEGA DXB'} readOnly className={lockedClass} />
                </label>
                <label className="text-xs font-semibold text-slate-500">
                    Purchase order#
                    <input value={form.purchaseOrderNumber || ''} onChange={(event) => setForm((current) => current && { ...current, purchaseOrderNumber: event.target.value })} className={fieldClass} />
                </label>
                <label className="text-xs font-semibold text-slate-500">
                    Reference#
                    <input value={form.reference || ''} onChange={(event) => setForm((current) => current && { ...current, reference: event.target.value })} className={fieldClass} />
                </label>
                <label className="text-xs font-semibold text-slate-500">
                    Date
                    <input type="date" value={form.date || ''} onChange={(event) => setForm((current) => current && { ...current, date: event.target.value })} className={fieldClass} />
                </label>
                <label className="text-xs font-semibold text-slate-500">
                    Delivery date
                    <input type="date" value={form.deliveryDate || ''} onChange={(event) => setForm((current) => current && { ...current, deliveryDate: event.target.value })} className={fieldClass} />
                </label>
                <label className="text-xs font-semibold text-slate-500">
                    Payment terms
                    <input value={form.paymentTerms || ''} onChange={(event) => setForm((current) => current && { ...current, paymentTerms: event.target.value })} className={fieldClass} />
                </label>
            </div>
            <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="w-full min-w-[980px] border-collapse text-left text-sm text-slate-700">
                    <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        <tr>
                            {['Item details', 'Account', 'Quantity', 'Rate', 'Tax', 'Amount', ''].map((label) => (
                                <th key={label || 'remove'} className={`border-b border-slate-200 px-2 py-3 ${label === 'Quantity' || label === 'Rate' || label === 'Amount' ? 'text-right' : ''}`}>{label}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((row, index) => (
                            <tr key={row.lineItemId || row.sourceKey || index} className="border-b border-slate-100 align-top">
                                <td className="px-2 py-2">
                                    <textarea value={row.description || ''} rows={2} onChange={(event) => patchRow(index, { description: event.target.value })} className={`w-full resize-y rounded-lg border border-slate-200 px-2 py-1.5 text-sm ${FOCUS}`} aria-label="Item details" />
                                    <p className="mt-1 text-xs text-slate-400">{form.locationName || 'VEGA DXB'}</p>
                                </td>
                                <td className="px-2 py-2">
                                    <AccountSelect value={row.accountId} name={row.accountName} accounts={accounts} onChange={(patch) => patchRow(index, patch)} />
                                </td>
                                <td className="px-2 py-2">
                                    <input value={row.quantity ?? ''} onChange={(event) => patchRow(index, { quantity: event.target.value })} className={`h-10 w-full rounded-lg border border-slate-200 px-2 text-right ${FOCUS}`} aria-label="Quantity" />
                                </td>
                                <td className="px-2 py-2">
                                    <input value={row.unitPrice ?? ''} onChange={(event) => patchRow(index, { unitPrice: event.target.value })} className={`h-10 w-full rounded-lg border border-slate-200 px-2 text-right ${FOCUS}`} aria-label="Rate" />
                                </td>
                                <td className="px-2 py-2">
                                    <select
                                        value={row.taxId || ''}
                                        onChange={(event) => {
                                            const tax = (form.taxes || []).find((item) => item.id === event.target.value);
                                            patchRow(index, {
                                                taxId: event.target.value,
                                                taxName: tax?.name || '',
                                                taxPercentage: tax?.percentage || 0,
                                            });
                                        }}
                                        aria-label="Tax"
                                        className={`h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm ${FOCUS}`}
                                    >
                                        <option value="">No tax</option>
                                        {(form.taxes || []).map((tax) => (
                                            <option key={tax.id} value={tax.id}>{tax.name || `${tax.percentage}%`}</option>
                                        ))}
                                    </select>
                                </td>
                                <td className="px-2 py-2 text-right tabular-nums text-slate-800">{money(poLineAmount(row))}</td>
                                <td className="px-1 py-2 text-center">
                                    <button type="button" aria-label="Delete row" onClick={() => setRows((current) => current.filter((_, rowIndex) => rowIndex !== index))} className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-lg font-semibold text-rose-600 hover:bg-rose-50 ${FOCUS}`}>×</button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <div className="flex flex-wrap items-start justify-between gap-3">
                {pendingLines.length ? (
                    <button
                        type="button"
                        onClick={addRemainingRow}
                        className={`inline-flex h-10 items-center rounded-xl border border-[#e5edf6] bg-white px-4 text-sm font-semibold text-[#2f6fed] hover:bg-[#f4f7fb] ${FOCUS}`}
                    >
                        Add new row
                    </button>
                ) : <span />}
                <div className="text-sm text-slate-600">
                    <p>Subtotal: <span className="font-semibold tabular-nums text-slate-900">{money(subtotal)}</span></p>
                    <p>Tax: <span className="font-semibold tabular-nums text-slate-900">{money(taxTotal)}</span></p>
                    <p>Total: <span className="font-semibold tabular-nums text-slate-900">{money(subtotal + taxTotal)}</span></p>
                </div>
            </div>
            {error ? <p className="text-sm text-rose-700">{error}</p> : null}
            {form.approvalStatus === 'pending' && !directToZoho ? (
                <p className="text-sm text-slate-600">Waiting for {purchaseOfficerName || 'the purchase officer'} to approve. It is created in Zoho after approval.</p>
            ) : null}
            {form.approvalStatus === 'rejected' && form.approvalReason ? (
                <p className="text-sm text-rose-700">Rejected: {form.approvalReason}</p>
            ) : null}
            {form.mode !== 'edit' && form.approvalStatus !== 'pending' && !directToZoho ? (
                <p className="text-sm text-slate-600">This purchase order goes to {purchaseOfficerName || 'the purchase officer'} for approval. It is created in Zoho after they approve.</p>
            ) : null}
            <div className="flex flex-wrap gap-2">
                {form.approvalStatus === 'pending' && directToZoho ? (
                    <button type="button" disabled={!canSave || saving} onClick={() => decideForm('approve')} className={`inline-flex h-11 items-center rounded-xl bg-[#7C3AED] px-4 text-sm font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-60 ${FOCUS}`}>
                        {saving ? 'Saving…' : 'Approve and create in Zoho'}
                    </button>
                ) : (
                    <button type="button" disabled={!canSave || saving || (form.approvalStatus === 'pending' && !directToZoho)} onClick={saveForm} className={`inline-flex h-11 items-center rounded-xl bg-[#7C3AED] px-4 text-sm font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-60 ${FOCUS}`}>
                        {saving ? 'Saving…' : (form.mode === 'edit' ? 'Save' : (directToZoho ? 'Create in Zoho' : 'Send for approval'))}
                    </button>
                )}
                {onCancel ? (
                    <button type="button" onClick={onCancel} className={`inline-flex h-11 items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 ${FOCUS}`}>Cancel</button>
                ) : null}
            </div>
            {form.approvalStatus === 'pending' && directToZoho ? (
                <div className="flex flex-wrap items-end gap-2">
                    <label className="min-w-[240px] flex-1 text-xs font-semibold text-slate-500">
                        Reject note
                        <input value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} className={fieldClass} />
                    </label>
                    <button type="button" disabled={!canSave || saving || !rejectReason.trim()} onClick={() => decideForm('reject')} className={`inline-flex h-11 items-center rounded-xl border border-rose-200 bg-white px-4 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60 ${FOCUS}`}>
                        Reject
                    </button>
                </div>
            ) : null}
            {!canSave ? <p className="text-sm text-slate-500">Only the project manager, purchase officer, or accounts can save this purchase order.</p> : null}
        </div>
    );
}

const LPO_LIST_COLUMNS = ['Date', 'Location', 'Purchase order#', 'Reference#', 'Vendor name', 'Status', 'Billed status', 'Amount', 'Delivery date'];

function VendorLpoList({ rows, onOpen }) {
    return (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full min-w-[1100px] border-collapse text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                        {LPO_LIST_COLUMNS.map((label) => (
                            <th key={label} className={`border-b border-slate-200 px-3 py-3 whitespace-nowrap ${label === 'Amount' ? 'text-right' : ''}`}>{label}</th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {rows.length ? rows.map((row) => (
                        <tr
                            key={`${row.vendorName}-${row.purchaseOrderNumber}`}
                            tabIndex={0}
                            onClick={() => onOpen(row)}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                    event.preventDefault();
                                    onOpen(row);
                                }
                            }}
                            className="cursor-pointer border-b border-slate-100 hover:bg-[#f4f7fb]"
                        >
                            <td className="px-3 py-3 whitespace-nowrap text-slate-700">{poListDate(row.date)}</td>
                            <td className="px-3 py-3 whitespace-nowrap text-slate-700">{row.location || '—'}</td>
                            <td className="px-3 py-3 whitespace-nowrap font-medium text-[#2f6fed]">{row.purchaseOrderNumber || '—'}</td>
                            <td className="px-3 py-3 whitespace-nowrap text-slate-700">{row.reference || '—'}</td>
                            <td className="px-3 py-3 text-slate-800">{row.vendorName}</td>
                            <td className={`px-3 py-3 whitespace-nowrap uppercase ${poStatusClass(row.status)}`}>{row.status || '—'}</td>
                            <td className={`px-3 py-3 whitespace-nowrap uppercase ${poStatusClass(row.billedStatus)}`}>{row.billedStatus || '—'}</td>
                            <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums text-slate-800">
                                {`${row.currency || 'AED'}${money(row.amount)}`}
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap text-slate-700">{row.deliveryDate ? poListDate(row.deliveryDate) : '—'}</td>
                        </tr>
                    )) : (
                        <tr>
                            <td colSpan={LPO_LIST_COLUMNS.length} className="px-3 py-6 text-sm text-slate-500">No vendor LPOs have been added.</td>
                        </tr>
                    )}
                </tbody>
            </table>
        </div>
    );
}

function VendorNameSelect({ value, options, onChange, disabled }) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const rootRef = useRef(null);
    const inputRef = useRef(null);
    const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase();
        if (!needle) return options;
        return options.filter((name) => String(name || '').toLowerCase().includes(needle));
    }, [options, query]);

    useEffect(() => {
        if (!open) return undefined;
        const onPointerDown = (event) => {
            if (!rootRef.current?.contains(event.target)) {
                setOpen(false);
                setQuery('');
            }
        };
        document.addEventListener('mousedown', onPointerDown);
        return () => document.removeEventListener('mousedown', onPointerDown);
    }, [open]);

    useEffect(() => {
        if (open) inputRef.current?.focus();
    }, [open]);

    const choose = (name) => {
        onChange(name);
        setOpen(false);
        setQuery('');
    };

    return (
        <div ref={rootRef} className="relative mt-1">
            <button
                type="button"
                disabled={disabled}
                aria-haspopup="listbox"
                aria-expanded={open}
                onClick={() => setOpen((current) => !current)}
                className={`flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2 text-left text-sm font-normal text-slate-800 disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`}
            >
                <span className="truncate">{value || 'Select vendor'}</span>
                <ChevronDown size={16} className={`shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
            </button>
            {open ? (
                <div className="absolute z-30 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
                    <div className="border-b border-slate-100 p-2">
                        <label className="relative block">
                            <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                ref={inputRef}
                                value={query}
                                onChange={(event) => setQuery(event.target.value)}
                                placeholder="Search vendor"
                                aria-label="Search vendor"
                                className={`h-9 w-full rounded-md border border-slate-200 pl-8 pr-2 text-sm font-normal text-slate-800 ${FOCUS}`}
                                onKeyDown={(event) => {
                                    if (event.key === 'Escape') {
                                        event.preventDefault();
                                        setOpen(false);
                                        setQuery('');
                                        return;
                                    }
                                    if (event.key === 'Enter' && filtered[0]) {
                                        event.preventDefault();
                                        choose(filtered[0]);
                                    }
                                }}
                            />
                        </label>
                    </div>
                    <ul role="listbox" aria-label="Vendor" className="max-h-52 overflow-y-auto py-1">
                        {filtered.length ? filtered.map((name) => (
                            <li key={name}>
                                <button
                                    type="button"
                                    role="option"
                                    aria-selected={name === value}
                                    onClick={() => choose(name)}
                                    className={`block w-full truncate px-3 py-2 text-left text-sm ${name === value ? 'bg-[#e8f1ff] font-medium text-[#2f6fed]' : 'text-slate-800 hover:bg-slate-50'}`}
                                >
                                    {name}
                                </button>
                            </li>
                        )) : (
                            <li className="px-3 py-2 text-sm text-slate-500">No matching vendor.</li>
                        )}
                    </ul>
                </div>
            ) : null}
        </div>
    );
}

function VendorLpo({ order, onSaved }) {
    const { toast } = useToast();
    const [lpos, setLpos] = useState(() => (Array.isArray(order?.vendorLpos) ? order.vendorLpos : []));
    const [active, setActive] = useState('');
    const [composer, setComposer] = useState(null);
    const canGenerate = Boolean(order?.viewerCanGenerateVendorLpo);
    const [accounts, setAccounts] = useState([]);
    const [poList, setPoList] = useState(null);
    const [editingPo, setEditingPo] = useState(false);
    const [syncingZoho, setSyncingZoho] = useState(false);
    const [syncError, setSyncError] = useState('');
    const [colWidths, setColWidths] = useState({});
    const [rowHeights, setRowHeights] = useState({});
    const [dropAt, setDropAt] = useState(null);
    const colWidthsRef = useRef({});
    const rowHeightsRef = useRef({});
    const resizeRef = useRef(null);
    const dropAtRef = useRef(null);
    const composerDrag = useRef(null);
    const storedKey = JSON.stringify(Array.isArray(order?.vendorLpos) ? order.vendorLpos : []);
    const submitted = useMemo(() => submittedVendorLines(order), [order]);
    const vendorNames = useMemo(() => {
        const names = [];
        submitted.forEach((row) => {
            if (lpos.some((entry) => sameName(entry.vendorName, row.vendorName))) return;
            if (!names.some((name) => sameName(name, row.vendorName))) names.push(row.vendorName);
        });
        return names;
    }, [submitted, lpos]);

    useEffect(() => {
        if (!order?._id) return undefined;
        let ignore = false;
        axiosInstance.get(`/WorkOrder/${order._id}/vendor-lpos`, { skipToast: true })
            .then((response) => {
                if (ignore) return;
                const rows = response.data?.rows;
                setPoList(Array.isArray(rows) ? rows : []);
            })
            .catch(() => {
                if (!ignore) setPoList(null);
            });
        return () => {
            ignore = true;
        };
    }, [order?._id, storedKey]);

    useEffect(() => {
        let ignore = false;
        axiosInstance.get('/zoho/bills/support', { skipToast: true })
            .then((response) => {
                if (ignore) return;
                const list = response.data?.data?.accounts;
                setAccounts(Array.isArray(list) ? list : []);
            })
            .catch(() => {
                if (!ignore) setAccounts([]);
            });
        return () => {
            ignore = true;
        };
    }, []);

    useEffect(() => {
        setEditingPo(false);
        setSyncError('');
    }, [active]);

    useEffect(() => {
        const stored = JSON.parse(storedKey);
        setLpos(stored);
        setActive((current) => {
            if (current && current !== 'all') return current;
            if (current === 'all' && (stored.length || vendorNames.length)) return 'all';
            if (stored.length) return 'all';
            return vendorNames[0] || '';
        });
    }, [storedKey, vendorNames]);

    useEffect(() => {
        const move = (event) => {
            const session = resizeRef.current;
            if (!session) return;
            const delta = session.kind === 'col' ? event.clientX - session.startX : event.clientY - session.startY;
            const size = Math.max(session.min, Math.min(session.max, Math.round(session.startSize + delta)));
            if (session.kind === 'col') {
                const next = { ...colWidthsRef.current, [session.key]: size };
                colWidthsRef.current = next;
                setColWidths(next);
                return;
            }
            const next = { ...rowHeightsRef.current, [session.key]: size };
            rowHeightsRef.current = next;
            setRowHeights(next);
        };
        const stop = () => {
            if (!resizeRef.current) return;
            resizeRef.current = null;
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', stop);
        return () => {
            window.removeEventListener('mousemove', move);
            window.removeEventListener('mouseup', stop);
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
        };
    }, []);

    const columnWidth = (key) => {
        const column = VENDOR_LPO_COLUMNS.find((item) => item.key === key);
        return colWidths[key] || column?.width || 80;
    };

    const beginLpoResize = (kind, key, event) => {
        event.preventDefault();
        event.stopPropagation();
        const column = VENDOR_LPO_COLUMNS.find((item) => item.key === key);
        const limit = kind === 'col'
            ? { min: column?.min || 32, max: column?.max || 640 }
            : { min: 36, max: 280 };
        const measured = kind === 'col'
            ? (event.currentTarget.parentElement?.getBoundingClientRect().width || columnWidth(key))
            : (rowHeights[key] || event.currentTarget.parentElement?.getBoundingClientRect().height || 44);
        resizeRef.current = {
            kind,
            key,
            startX: event.clientX,
            startY: event.clientY,
            startSize: measured,
            min: limit.min,
            max: limit.max,
        };
        document.body.style.cursor = kind === 'col' ? 'col-resize' : 'row-resize';
        document.body.style.userSelect = 'none';
    };

    const resetLpoSize = (kind, key, event) => {
        event.preventDefault();
        event.stopPropagation();
        if (kind === 'col') {
            const next = { ...colWidthsRef.current };
            delete next[key];
            colWidthsRef.current = next;
            setColWidths(next);
            return;
        }
        const next = { ...rowHeightsRef.current };
        delete next[key];
        rowHeightsRef.current = next;
        setRowHeights(next);
    };

    const syncFromZoho = async (vendorName) => {
        if (syncingZoho) return;
        setSyncingZoho(true);
        setSyncError('');
        try {
            const response = await updateWorkOrder(order._id, {
                syncVendorZohoLpo: true,
                vendorName,
            });
            const saved = Array.isArray(response.workOrder?.vendorLpos) ? response.workOrder.vendorLpos : lpos;
            setLpos(saved);
            setPoList((current) => (
                Array.isArray(current)
                    ? current.map((row) => (sameName(row.vendorName, vendorName) ? { ...row, zohoChanged: false } : row))
                    : current
            ));
            onSaved?.(response.workOrder);
            toast({
                title: 'Zoho updates saved',
                description: response.emailMessage || '',
            });
        } catch (error) {
            const message = error.message || 'Could not sync the Zoho purchase order';
            setSyncError(message);
            toast({
                title: 'Could not sync the Zoho purchase order',
                description: message,
            });
            throw error;
        } finally {
            setSyncingZoho(false);
        }
    };

    const openGenerate = () => {
        if (!canGenerate) return;
        setComposer({
            step: 'pick',
            vendorName: vendorNames[0] || '',
            loading: false,
            error: '',
            draft: null,
            rows: [],
            date: '',
            reference: '',
        });
    };

    const loadVendorDraft = async () => {
        const vendorName = String(composer?.vendorName || '').trim();
        if (!vendorName) {
            setComposer((current) => current && { ...current, error: 'Choose the vendor who should receive the LPO' });
            return;
        }
        setComposer((current) => current && { ...current, loading: true, error: '' });
        try {
            const response = await axiosInstance.get(`/WorkOrder/${order._id}/vendor-lpo-draft`, {
                params: { vendorName },
                skipToast: true,
            });
            const draft = response.data?.draft || {};
            setComposer((current) => current && {
                ...current,
                step: 'order',
                loading: false,
                draft,
                rows: Array.isArray(draft.rows) ? draft.rows : [],
                date: draft.date || '',
                reference: draft.reference || '',
            });
        } catch (error) {
            setComposer((current) => current && {
                ...current,
                loading: false,
                error: error?.response?.data?.message || 'Could not prepare the purchase order',
            });
        }
    };

    const patchComposerRow = (key, patch) => {
        setComposer((current) => {
            if (!current) return current;
            return {
                ...current,
                rows: current.rows.map((row) => (
                    vendorLineKey(row) === key ? syncLineTotal({ ...row, ...patch }) : row
                )),
            };
        });
    };

    const addComposerRow = () => {
        setComposer((current) => {
            if (!current?.draft) return current;
            const next = remainingVendorLines(
                submitted.filter((row) => sameName(row.vendorName, current.draft.vendorName)),
                current.rows,
            )[0];
            if (!next) return current;
            return {
                ...current,
                rows: [...current.rows, syncLineTotal({ ...next, vendorName: current.draft.vendorName })],
            };
        });
    };

    const removeComposerRow = (key) => {
        setComposer((current) => (
            current ? { ...current, rows: current.rows.filter((row) => vendorLineKey(row) !== key) } : current
        ));
    };

    const moveComposerRow = (from, to) => {
        setComposer((current) => {
            if (!current) return current;
            const rows = [...current.rows];
            if (from == null || to == null || from < 0 || from >= rows.length) return current;
            if (from === to || from + 1 === to) return current;
            const [item] = rows.splice(from, 1);
            rows.splice(from < to ? to - 1 : to, 0, item);
            return { ...current, rows };
        });
    };

    const createZohoLpo = async () => {
        if (!composer?.draft || composer.loading) return;
        setComposer((current) => current && { ...current, loading: true, error: '' });
        try {
            const response = await updateWorkOrder(order._id, {
                createVendorZohoLpo: true,
                vendorName: composer.draft.vendorName,
                date: composer.date,
                reference: composer.reference,
                purchaseOrderNumber: composer.draft.purchaseOrderNumber,
                rows: composer.rows,
            });
            const saved = Array.isArray(response.workOrder?.vendorLpos) ? response.workOrder.vendorLpos : lpos;
            setLpos(saved);
            setActive(composer.draft.vendorName);
            setComposer(null);
            onSaved?.(response.workOrder);
            toast({
                title: response.approvalSent ? 'Sent for approval' : 'Purchase order created',
                description: response.emailMessage || '',
            });
        } catch (error) {
            setComposer((current) => current && { ...current, loading: false, error: error.message || 'Could not create the purchase order' });
        }
    };

    const tabVendors = useMemo(() => {
        const names = lpos.map((entry) => entry.vendorName).filter(Boolean);
        vendorNames.forEach((name) => {
            if (!names.some((item) => sameName(item, name))) names.push(name);
        });
        return names;
    }, [lpos, vendorNames]);
    const openListedVendor = (row) => {
        const numbered = lpos.find((entry) => row?.purchaseOrderNumber && sameName(entry.lpoNo, row.purchaseOrderNumber));
        const named = lpos.find((entry) => sameName(entry.vendorName, row?.vendorName));
        const fromTabs = tabVendors.find((name) => sameName(name, row?.vendorName));
        const name = numbered?.vendorName || named?.vendorName || fromTabs || String(row?.vendorName || '').trim();
        if (!name) return;
        setEditingPo(false);
        setActive(name);
    };
    const selectedStored = lpos.find((entry) => sameName(entry.vendorName, active)) || null;
    const selected = selectedStored || (tabVendors.some((name) => sameName(name, active)) ? { vendorName: active } : null);
    const selectedList = (Array.isArray(poList) ? poList : []).find((row) => sameName(row.vendorName, selected?.vendorName)) || null;
    const showAll = active === 'all' && tabVendors.length > 0;

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h3 className="text-base font-semibold text-slate-950">Vendor LPO</h3>
                    <p className="mt-1 text-sm text-slate-500">Generate an LPO from the vendor names on submitted material requests.</p>
                </div>
                <button
                    type="button"
                    disabled={!canGenerate || composer?.loading}
                    title={canGenerate ? 'Create a Zoho purchase order' : 'Only the project manager, purchase officer, or accounts can generate an LPO'}
                    onClick={openGenerate}
                    className={`inline-flex h-10 items-center rounded-xl bg-[#7C3AED] px-4 text-sm font-semibold text-white hover:bg-[#6D28D9] disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`}
                >
                    Generate LPO
                </button>
            </div>
            {composer?.step === 'pick' ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                    <p className="text-sm font-semibold text-slate-800">To whom do you want to send the LPO?</p>
                    {vendorNames.length ? (
                        <div className="mt-3 flex flex-wrap items-end gap-3">
                            <div className="min-w-[260px] flex-1 text-xs font-semibold text-slate-500">
                                Vendor
                                <VendorNameSelect
                                    value={composer.vendorName}
                                    options={vendorNames}
                                    disabled={composer.loading}
                                    onChange={(vendorName) => setComposer((current) => current && { ...current, vendorName, error: '' })}
                                />
                            </div>
                            <button
                                type="button"
                                disabled={composer.loading}
                                onClick={loadVendorDraft}
                                className={`inline-flex h-10 items-center rounded-xl bg-[#7C3AED] px-4 text-sm font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-60 ${FOCUS}`}
                            >
                                {composer.loading ? 'Loading…' : 'Continue'}
                            </button>
                            <button
                                type="button"
                                onClick={() => setComposer(null)}
                                className={`inline-flex h-10 items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 ${FOCUS}`}
                            >
                                Cancel
                            </button>
                        </div>
                    ) : (
                        <p className="mt-2 text-sm text-slate-500">
                            {submitted.length
                                ? 'Every vendor on the material requests already has an LPO.'
                                : 'No vendor name has been added on a submitted material request.'}
                        </p>
                    )}
                    {composer.error ? <p className="mt-3 text-sm text-rose-700">{composer.error}</p> : null}
                </div>
            ) : null}
            {composer?.step === 'order' && composer.draft ? (
                <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <h4 className="text-sm font-semibold text-slate-900">Zoho purchase order</h4>
                        <button type="button" onClick={() => setComposer((current) => current && { ...current, step: 'pick', error: '' })} className={`text-sm font-semibold text-[#2f6fed] ${FOCUS}`}>Change vendor</button>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        {[
                            ['Vendor name', composer.draft.vendorName],
                            ['Place of supply', composer.draft.placeOfSupply],
                            ['Location', composer.draft.locationName],
                            ['Purchase order', composer.draft.purchaseOrderNumber],
                            ['Payment terms', composer.draft.paymentTerms],
                        ].map(([label, value]) => (
                            <label key={label} className="text-xs font-semibold text-slate-500">
                                {label}
                                <input value={value || ''} readOnly className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 text-sm font-normal text-slate-700" />
                            </label>
                        ))}
                        <label className="text-xs font-semibold text-slate-500 sm:col-span-2">
                            Delivery address
                            <input value={composer.draft.deliveryAddress || composer.draft.locationName || ''} readOnly className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 text-sm font-normal text-slate-700" />
                        </label>
                        <label className="text-xs font-semibold text-slate-500">
                            Reference
                            <input value={composer.reference} onChange={(event) => setComposer((current) => current && { ...current, reference: event.target.value })} className={`mt-1 h-10 w-full rounded-lg border border-slate-200 px-2 text-sm font-normal text-slate-800 ${FOCUS}`} />
                        </label>
                        <label className="text-xs font-semibold text-slate-500">
                            Date
                            <input type="date" value={composer.date} onChange={(event) => setComposer((current) => current && { ...current, date: event.target.value })} className={`mt-1 h-10 w-full rounded-lg border border-slate-200 px-2 text-sm font-normal text-slate-800 ${FOCUS}`} />
                        </label>
                    </div>
                    <div className="overflow-x-auto rounded-2xl border border-slate-200">
                        <table className="table-fixed border-collapse text-left text-sm text-slate-700" style={{ width: VENDOR_LPO_COLUMNS.reduce((sum, column) => sum + columnWidth(column.key), 0) }}>
                            <colgroup>
                                {VENDOR_LPO_COLUMNS.map((column) => (
                                    <col key={column.key} style={{ width: columnWidth(column.key) }} />
                                ))}
                            </colgroup>
                            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                                <tr>
                                    {VENDOR_LPO_COLUMNS.map((column) => (
                                        <th key={column.key} className={`relative border-b border-slate-200 px-2 py-3 ${column.key === 'quantity' || column.key === 'rate' || column.key === 'amount' ? 'text-right' : ''}`}>
                                            <ResizeHandle axis="col" title="Drag to change width. Double-click to reset." onResize={(event) => beginLpoResize('col', column.key, event)} onReset={(event) => resetLpoSize('col', column.key, event)} />
                                            {column.label}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {composer.rows.map((row, index) => {
                                    const key = vendorLineKey(row);
                                    const height = rowHeights[key];
                                    return (
                                        <tr
                                            key={key}
                                            className="border-b border-slate-100 align-top"
                                            style={height ? { height } : undefined}
                                            onDragOver={(event) => {
                                                if (composerDrag.current == null) return;
                                                event.preventDefault();
                                                const rect = event.currentTarget.getBoundingClientRect();
                                                dropAtRef.current = event.clientY > rect.top + rect.height / 2 ? index + 1 : index;
                                                setDropAt(dropAtRef.current);
                                            }}
                                            onDrop={(event) => {
                                                event.preventDefault();
                                                moveComposerRow(composerDrag.current, dropAtRef.current);
                                                composerDrag.current = null;
                                                dropAtRef.current = null;
                                                setDropAt(null);
                                            }}
                                        >
                                            <td className="relative px-1 py-2 text-center">
                                                <ResizeHandle axis="row" title="Drag to change height. Double-click to reset." onResize={(event) => beginLpoResize('row', key, event)} onReset={(event) => resetLpoSize('row', key, event)} />
                                                <div
                                                    draggable
                                                    aria-label="Drag row"
                                                    onDragStart={(event) => {
                                                        composerDrag.current = index;
                                                        event.dataTransfer.effectAllowed = 'move';
                                                        event.dataTransfer.setData('text/plain', String(index));
                                                    }}
                                                    onDragEnd={() => {
                                                        composerDrag.current = null;
                                                        setDropAt(null);
                                                    }}
                                                    className="mx-auto flex h-8 w-6 cursor-grab items-center justify-center rounded text-slate-400 hover:bg-slate-100"
                                                >
                                                    <GripVertical size={16} />
                                                </div>
                                            </td>
                                            <td className="px-2 py-2">
                                                <textarea value={row.description || ''} rows={2} onChange={(event) => patchComposerRow(key, { description: event.target.value })} className={`w-full resize-y rounded-lg border border-slate-200 px-2 py-1.5 text-sm ${FOCUS}`} aria-label="Item details" />
                                            </td>
                                            <td className="px-2 py-2">
                                                <AccountSelect
                                                    value={row.accountId}
                                                    name={row.accountName}
                                                    accounts={accounts}
                                                    onChange={(patch) => patchComposerRow(key, patch)}
                                                />
                                            </td>
                                            <td className="px-2 py-2">
                                                <input value={row.quantity ?? ''} onChange={(event) => patchComposerRow(key, { quantity: event.target.value })} className={`h-10 w-full rounded-lg border border-slate-200 px-2 text-right ${FOCUS}`} aria-label="Quantity" />
                                            </td>
                                            <td className="px-2 py-2">
                                                <input value={row.unitPrice ?? ''} onChange={(event) => patchComposerRow(key, { unitPrice: event.target.value })} className={`h-10 w-full rounded-lg border border-slate-200 px-2 text-right ${FOCUS}`} aria-label="Rate" />
                                            </td>
                                            <td className="px-2 py-2 text-right tabular-nums">{money(row.total)}</td>
                                            <td className="px-1 py-2 text-center">
                                                <button type="button" aria-label="Delete row" onClick={() => removeComposerRow(key)} className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-lg font-semibold text-rose-600 hover:bg-rose-50 ${FOCUS}`}>×</button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        {remainingVendorLines(
                            submitted.filter((row) => sameName(row.vendorName, composer.draft.vendorName)),
                            composer.rows,
                        ).length ? (
                            <button type="button" onClick={addComposerRow} className={`inline-flex h-10 items-center rounded-xl border border-[#e5edf6] bg-white px-4 text-sm font-semibold text-[#2f6fed] hover:bg-[#f4f7fb] ${FOCUS}`}>Add new row</button>
                        ) : <span />}
                        <p className="text-sm text-slate-600">Total: <span className="font-semibold tabular-nums text-slate-900">{money(tableSummary(composer.rows).amount)}</span></p>
                    </div>
                    {composer.error ? <p className="text-sm text-rose-700">{composer.error}</p> : null}
                    {order?.viewerIsPurchaseOfficer ? null : (
                        <p className="text-sm text-slate-600">This purchase order goes to {order?.purchaseOfficerName || 'the purchase officer'} for approval. It is created in Zoho after they approve.</p>
                    )}
                    <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={composer.loading} onClick={createZohoLpo} className={`inline-flex h-11 items-center rounded-xl bg-[#7C3AED] px-4 text-sm font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-60 ${FOCUS}`}>
                            {composer.loading ? 'Sending…' : (order?.viewerIsPurchaseOfficer ? 'Create in Zoho' : 'Send for approval')}
                        </button>
                        <button type="button" onClick={() => setComposer(null)} className={`inline-flex h-11 items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 ${FOCUS}`}>Cancel</button>
                    </div>
                </div>
            ) : null}
            {tabVendors.length ? (
                <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Vendor LPOs">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={showAll}
                        onClick={() => setActive('all')}
                        className={showAll
                            ? `inline-flex h-10 items-center rounded-xl border border-[#2f6fed] bg-[#e8f1ff] px-4 text-[calc(14px*var(--erp-ui))] font-semibold text-[#2f6fed] ${FOCUS}`
                            : `inline-flex h-10 items-center rounded-xl border border-[#e5edf6] bg-white px-4 text-[calc(14px*var(--erp-ui))] font-semibold text-slate-700 hover:bg-[#f4f7fb] ${FOCUS}`}
                    >
                        LPO
                    </button>
                    {tabVendors.map((vendorName) => {
                        const selectedTab = sameName(vendorName, active);
                        return (
                            <button
                                key={vendorName}
                                type="button"
                                role="tab"
                                aria-selected={selectedTab}
                                onClick={() => setActive(vendorName)}
                                className={selectedTab
                                    ? `inline-flex h-10 items-center rounded-xl border border-[#2f6fed] bg-[#e8f1ff] px-4 text-[calc(14px*var(--erp-ui))] font-semibold text-[#2f6fed] ${FOCUS}`
                                    : `inline-flex h-10 items-center rounded-xl border border-[#e5edf6] bg-white px-4 text-[calc(14px*var(--erp-ui))] font-semibold text-slate-700 hover:bg-[#f4f7fb] ${FOCUS}`}
                            >
                                {vendorName}
                            </button>
                        );
                    })}
                </div>
            ) : (
                <p className="text-sm text-slate-500">Generate an LPO to open a tab for that vendor.</p>
            )}
            {selected ? (
                selected.zohoPurchaseOrderId && !editingPo ? (
                    <VendorPoDocument
                        orderId={order._id}
                        vendorName={selected.vendorName}
                        number={selected.lpoNo}
                        canEdit={canGenerate}
                        zohoChanged={Boolean(selectedList?.zohoChanged)}
                        syncing={syncingZoho}
                        syncError={syncError}
                        onSync={() => syncFromZoho(selected.vendorName)}
                        onEdit={() => setEditingPo(true)}
                    />
                ) : (
                    <VendorPoEditor
                        key={selected.vendorName}
                        orderId={order._id}
                        vendorName={selected.vendorName}
                        accounts={accounts}
                        canSave={canGenerate}
                        directToZoho={Boolean(order?.viewerIsPurchaseOfficer)}
                        purchaseOfficerName={order?.purchaseOfficerName || ''}
                        materialLines={submitted.filter((row) => sameName(row.vendorName, selected.vendorName))}
                        storedLines={Array.isArray(selectedStored?.rows) ? selectedStored.rows : []}
                        zohoChanged={Boolean(selectedList?.zohoChanged)}
                        syncing={syncingZoho}
                        syncError={syncError}
                        onSync={() => syncFromZoho(selected.vendorName)}
                        onCancel={selected.zohoPurchaseOrderId ? () => setEditingPo(false) : null}
                        onSaved={(workOrder) => {
                            const saved = Array.isArray(workOrder?.vendorLpos) ? workOrder.vendorLpos : lpos;
                            setLpos(saved);
                            setEditingPo(false);
                            onSaved?.(workOrder);
                        }}
                    />
                )
            ) : null}
            {showAll ? (
                <VendorLpoList
                    rows={poList || localVendorLpoList(order, lpos)}
                    onOpen={openListedVendor}
                />
            ) : null}
        </div>
    );
}

export default function WorkOrderQuotationPanel({ order, onOpen, onSaved, view = 'proposed', onViewChange }) {
    const quote = savedQuote(order);
    const lines = Array.isArray(quote.lines) ? quote.lines : [];
    const subTotal = Number(quote.valueExclVat) || 0;
    const status = statusLabel(quote.status);
    const hasQuote = Boolean(order?.quotationRef);

    return (
        <section className="rounded-2xl border border-[#e6eef6] bg-white p-4 shadow-[0_10px_28px_-22px_rgba(15,23,42,0.4)] sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <BoqTabs active={view} onChange={(next) => onViewChange?.(next)} pendingMrCount={pendingVendorLpoCount(order)} />
                {view === 'proposed' && hasQuote ? (
                    <div className="flex items-center gap-2">
                        {status ? (
                            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[calc(11px*var(--erp-ui))] font-semibold text-amber-700">{status}</span>
                        ) : null}
                        <button
                            type="button"
                            onClick={onOpen}
                            className={`inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#e5edf6] bg-white px-3 text-[calc(13px*var(--erp-ui))] font-semibold text-[#2f6fed] hover:bg-[#f4f7fb] ${FOCUS}`}
                        >
                            <Paperclip size={14} />
                            PDF
                        </button>
                    </div>
                ) : null}
            </div>
            {view === 'actual' ? (
                <ActualBoqTable order={order} onSaved={onSaved} />
            ) : null}
            {view === 'mr' ? <MaterialRequest order={order} onSaved={onSaved} /> : null}
            {view === 'vendor-lpo' ? <VendorLpo order={order} onSaved={onSaved} /> : null}
            {view === 'proposed' && !hasQuote ? (
                <p className="text-sm text-slate-500">No quotation is saved on this work order.</p>
            ) : null}
            {view === 'proposed' && hasQuote ? (
            <>
            <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] border-collapse text-left text-[calc(13px*var(--erp-ui))]">
                    <thead>
                        <tr className="border-b border-slate-200 bg-[#f4f7fb] text-[calc(11px*var(--erp-ui))] font-semibold uppercase tracking-wide text-slate-500">
                            {COLUMNS.map((column) => (
                                <th
                                    key={column}
                                    className={`px-3 py-2 font-semibold whitespace-nowrap ${column === 'Description' ? '' : column === '#' ? 'w-12' : 'text-right'}`}
                                >
                                    {column}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {lines.length === 0 ? (
                            <tr>
                                <td colSpan={COLUMNS.length} className="px-3 py-8 text-center text-sm text-slate-400">
                                    Open the quotation to see the saved document.
                                </td>
                            </tr>
                        ) : null}
                        {lines.map((line, index) => (
                            <tr
                                key={line.id || index}
                                className="border-b border-slate-100 last:border-0"
                            >
                                <td className="px-3 py-3 align-top text-slate-500 tabular-nums">{index + 1}</td>
                                <td className="px-3 py-3 whitespace-pre-line text-slate-700">{line.description}</td>
                                <td className="px-3 py-3 text-right align-top tabular-nums text-slate-700">{money(line.quantity)}</td>
                                <td className="px-3 py-3 text-right align-top tabular-nums text-slate-700">{money(line.rate)}</td>
                                <td className="px-3 py-3 text-right align-top font-medium tabular-nums text-slate-800">{money(line.amount)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <dl className="ml-auto mt-4 w-full max-w-xs text-sm">
                <div className="flex items-center justify-between gap-4">
                    <dt className="text-slate-500">Sub Total</dt>
                    <dd className="font-medium tabular-nums text-slate-800">{money(subTotal)}</dd>
                </div>
            </dl>
            </>
            ) : null}
        </section>
    );
}
