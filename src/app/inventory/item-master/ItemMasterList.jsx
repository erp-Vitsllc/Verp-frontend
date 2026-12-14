'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter, useSearchParams } from 'next/navigation';
import { Bell, ChevronDown, Download, LayoutGrid, List, MoreVertical, Pencil, Plus, Receipt, Search, Trash2 } from 'lucide-react';
import ListTableRowLink from '@/components/ListTableRowLink';
import { SortHeading, sortRowsByColumn, useColumnSort } from '@/components/ListColumnSort';
import { usePersistListReturnState } from '@/hooks/usePersistListReturnState';
import { buildListReturnHref, navigateFromList } from '@/utils/listReturnNavigation';
import NotificationInboxModal from '@/components/notifications/NotificationInboxModal';
import { mapDashboardNotificationToRow } from '@/utils/notificationInboxPresentation';
import { announceInventoryBellCountsRefresh } from '../inventoryBellCounts';
import { purchaseRows } from '../PurchaseApprovalBell';
import {
    PURCHASE_APPROVALS_CHANGED,
    listPurchaseApprovals,
    sameActor,
    withdrawPurchaseApproval,
} from '../purchaseApprovalApi';
import PageSizeSelect from '../PageSizeSelect';
import { pageLimit, pageSizeParam, pageWindow, slicePage } from '../listPageSize';
import { fieldClass } from './CatalogModal';
import AddStockModal from './AddStockModal';
import { AddBrandModal, AddCategoryModal, AddSubcategoryModal } from './CatalogForms';
import { useInventoryAccess } from './itemMasterAccess';
import {
    apiMessage,
    deleteBrand,
    deleteCategory,
    deleteItem,
    deleteSubcategory,
    listBrandImages,
    listBrands,
    listCategories,
    listCategoryImages,
    listBoqNewItems,
    listItemOptions,
    listItems,
    listSubcategories,
    listSubcategoryImages,
} from './itemMasterApi';

const STATUSES = ['Stock In', 'Out of Stock'];
const SUBCATEGORY_STOCK_STATUSES = ['Stock In', 'Low Stock', 'Out of Stock'];
const DEFAULT_STOCK_STATUS = 'Stock In';
const TABS = [
    { id: 'items', label: 'Items' },
    { id: 'category', label: 'Category' },
    { id: 'subcategory', label: 'Sub Category' },
    { id: 'brand', label: 'Brand' },
];

const primaryButtonClass = 'inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-sm font-semibold text-white';
const quietButtonClass = 'inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm font-medium text-slate-700';

const STOCK_DELETE_TITLE = 'Delete is unavailable while stock is greater than 0.';

const statusClass = {
    'Stock In': 'bg-emerald-50 text-emerald-600',
    Active: 'bg-emerald-50 text-emerald-600',
    'Low Stock': 'bg-orange-50 text-orange-600',
    'Out of Stock': 'bg-red-50 text-red-600',
};

function statusBadgeClass(status) {
    if (String(status || '').startsWith('Waiting for ') || status === 'Pending for approval') return 'bg-amber-50 text-amber-700';
    return statusClass[status] || 'bg-slate-100 text-slate-600';
}

function approvalFilterParam(params) {
    const value = params.get('approval');
    if (value === 'pending' || value === 'all') return value;
    return 'active';
}

const APPROVAL_OPTIONS = [
    { value: 'active', label: 'Active' },
    { value: 'pending', label: 'Pending for approval' },
    { value: 'all', label: 'All' },
];

function matchesApproval(row, filter) {
    const status = row?.approvalStatus === 'pending' ? 'pending' : 'active';
    if (filter === 'all') return true;
    if (filter === 'pending') return status === 'pending';
    return status === 'active';
}

function reviewItemHref(row) {
    if (row?.approvalStatus !== 'pending') return '';
    if (row.held) {
        const href = String(row.href || '');
        if (!href) return '';
        return href.includes('review=1') ? href : `${href}${href.includes('?') ? '&' : '?'}review=1`;
    }
    if (row._id) return `/inventory/item-master/${row._id}/edit?review=1`;
    return '';
}

function ownsPending(row) {
    return row?.approvalStatus === 'pending' && sameActor(row.requestedByUserId);
}

function reviewRecord(approval, canDecide) {
    const body = approval?.payload && typeof approval.payload === 'object' ? approval.payload : {};
    const image = body.image && typeof body.image === 'object' ? body.image : {};
    return {
        approvalId: approval.id,
        canDecide,
        name: body.name || approval.title || '',
        categoryId: body.categoryId || (approval.kind === 'subcategory' ? approval.parentId : ''),
        reservationQuantity: body.reservationQuantity,
        imageName: image.name || '',
    };
}

function asRows(value) {
    return Array.isArray(value) ? value : [];
}

function countOf(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
}

function formatAmount(value) {
    const amount = countOf(value);
    const hasFils = Math.round(amount * 100) % 100 !== 0;
    return `AED ${amount.toLocaleString('en-US', {
        minimumFractionDigits: hasFils ? 2 : 0,
        maximumFractionDigits: 2,
    })}`;
}

function subcategoryStockStatus(row) {
    const quantity = countOf(row?.stockQuantity ?? row?.subcategoryQuantity);
    if (quantity <= 0) return 'Out of Stock';
    if (row?.reservationQuantity == null || row?.reservationQuantity === '') return 'Stock In';
    const reservation = Number(row.reservationQuantity);
    if (!Number.isFinite(reservation)) return 'Stock In';
    return quantity >= reservation ? 'Stock In' : 'Low Stock';
}

function matchesName(row, query) {
    if (!query) return true;
    return String(row?.name || '').toLowerCase().includes(query);
}

function idList(values) {
    return [...new Set((Array.isArray(values) ? values : []).map((value) => String(value || '')).filter(Boolean))];
}

function listNoun(list) {
    if (list === 'items') return 'items';
    if (list === 'category') return 'categories';
    if (list === 'subcategory') return 'subcategories';
    return 'brands';
}

function rowsForLink(rows, link, listName) {
    if (!link || link.list !== listName) return rows;
    if (link.categoryId) {
        const categoryId = String(link.categoryId);
        return rows.filter((row) => String(row.categoryId || '') === categoryId);
    }
    const allow = new Set(idList(link.allow));
    return rows.filter((row) => allow.has(String(row._id)));
}

function upsertSorted(current, saved) {
    const next = current.filter((row) => String(row._id) !== String(saved?._id));
    if (saved?._id) next.push(saved);
    next.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    return next;
}

function csvCell(value) {
    const text = String(value ?? '');
    const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
}

function availableClass(row) {
    const quantity = Number(row.availableQuantity);
    if (!Number.isFinite(quantity) || quantity <= 0 || row.status === 'Out of Stock') return 'text-red-500';
    return 'text-slate-600';
}

function textParam(params, key) {
    return String(params.get(key) || '');
}

function brandImageSrc(value) {
    const text = String(value || '');
    return text.startsWith('data:image/') ? text : '';
}

function brandInitials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '—';
    return parts.slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}

function pageParam(params) {
    const value = Number(params.get('page'));
    return Number.isInteger(value) && value > 0 ? value : 1;
}

function tabParam(params) {
    const value = textParam(params, 'tab');
    return TABS.some((tab) => tab.id === value) ? value : 'items';
}

function selectedStockStatus(value) {
    if (value === 'All' || STATUSES.includes(value)) return value;
    return DEFAULT_STOCK_STATUS;
}

function stockStatusParam(params) {
    return selectedStockStatus(textParam(params, 'status'));
}

function vendorBrandsParam(params) {
    return params.get('vendorBrands') === '1';
}

function itemListHref({ tab, search, categoryId, subcategoryId, itemOptionId, brandId, status, approval, page, pageSize, vendorBrands }) {
    return buildListReturnHref('/inventory/item-master', {
        tab: tab && tab !== 'items' ? tab : '',
        search,
        category: categoryId,
        subcategory: subcategoryId,
        item: itemOptionId,
        brand: brandId,
        status: status !== DEFAULT_STOCK_STATUS ? status : '',
        approval: approval === 'pending' || approval === 'all' ? approval : '',
        page: page > 1 ? page : '',
        size: pageSize && pageSize !== '10' ? pageSize : '',
        vendorBrands: vendorBrands ? '1' : '',
    });
}

function sortedByName(rows) {
    return rows.slice().sort((left, right) => String(left?.name || '').localeCompare(String(right?.name || '')));
}

function itemFilterChoices(itemOptions, subcategories, categoryId, subcategoryId) {
    const subcategoryName = new Map(subcategories.map((row) => [String(row._id), row.name || '']));
    const allowedSubIds = categoryId
        ? new Set(subcategories.filter((row) => String(row.categoryId || '') === String(categoryId)).map((row) => String(row._id)))
        : null;
    const visible = itemOptions.filter((row) => {
        const subId = String(row.subcategoryId || '');
        if (subcategoryId) return subId === String(subcategoryId);
        if (allowedSubIds) return allowedSubIds.has(subId);
        return true;
    });
    const nameCounts = new Map();
    visible.forEach((row) => {
        const name = String(row.name || '');
        nameCounts.set(name, (nameCounts.get(name) || 0) + 1);
    });
    return sortedByName(visible).map((row) => {
        const name = row.name || 'Item';
        const subName = subcategoryName.get(String(row.subcategoryId || ''));
        const label = (nameCounts.get(String(row.name || '')) || 0) > 1 && subName ? `${name} (${subName})` : name;
        return { id: String(row._id), label };
    });
}

const BRAND_THUMB_COLUMNS = 12;

function thumbPageLimit(pageSize) {
    if (pageSize === 'all') return 'all';
    const rows = Number(pageSize);
    return Number.isFinite(rows) && rows > 0 ? String(rows * BRAND_THUMB_COLUMNS) : pageSize;
}

function pageIdKey(rows, page, pageSize) {
    const range = pageWindow(rows.length, page, pageSize);
    return slicePage(rows, range.currentPage, pageSize).map((row) => String(row._id || '')).filter(Boolean).join(',');
}

function usePagedImages({ enabled, idKey, token, load }) {
    const requestRef = useRef(0);
    const loadedRef = useRef({});
    const pendingRef = useRef(new Set());
    const appliedToken = useRef(token);
    const [images, setImages] = useState({});
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (!enabled || !idKey || !localStorage.getItem('token')) return undefined;
        if (appliedToken.current !== token) {
            appliedToken.current = token;
            loadedRef.current = {};
            pendingRef.current = new Set();
            setImages({});
        }
        const ids = idKey.split(',').filter((id) => (
            id && !Object.prototype.hasOwnProperty.call(loadedRef.current, id) && !pendingRef.current.has(id)
        ));
        if (!ids.length) return undefined;
        const requestId = requestRef.current + 1;
        requestRef.current = requestId;
        ids.forEach((id) => pendingRef.current.add(id));
        setLoading(true);
        const chunks = [];
        for (let index = 0; index < ids.length; index += 40) chunks.push(ids.slice(index, index + 40));
        let cancelled = false;
        Promise.all(chunks.map((chunk) => load(chunk)))
            .then((groups) => {
                if (cancelled || requestId !== requestRef.current) return;
                const next = { ...loadedRef.current };
                ids.forEach((id) => {
                    next[id] = '';
                    pendingRef.current.delete(id);
                });
                asRows(groups.flat()).forEach((row) => {
                    const id = String(row?._id || '');
                    if (id) next[id] = brandImageSrc(row.image);
                });
                loadedRef.current = next;
                setImages(next);
            })
            .catch(() => {
                if (cancelled) return;
                ids.forEach((id) => pendingRef.current.delete(id));
            })
            .finally(() => {
                if (!cancelled && requestId === requestRef.current) setLoading(false);
            });
        return () => {
            cancelled = true;
            ids.forEach((id) => pendingRef.current.delete(id));
        };
    }, [enabled, idKey, load, token]);

    return { images, loading };
}

function pageNumbers(page, pages) {
    const values = new Set([1, page - 1, page, page + 1, pages].filter((value) => value >= 1 && value <= pages));
    return [...values].sort((a, b) => a - b);
}

export default function ItemMasterList() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const searchKey = searchParams.toString();
    const appliedSearchKey = useRef(searchKey);
    const access = useInventoryAccess();
    const catalogRequest = useRef(0);
    const openedApproval = useRef('');
    const openedRecord = useRef('');
    const vendorBrandsRef = useRef(vendorBrandsParam(searchParams));
    const [tab, setTab] = useState(() => tabParam(searchParams));
    const [categories, setCategories] = useState([]);
    const [subcategories, setSubcategories] = useState([]);
    const [itemOptions, setItemOptions] = useState([]);
    const [brands, setBrands] = useState([]);
    const [rows, setRows] = useState([]);
    const itemSort = useColumnSort('availableQuantity', 'desc');
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(() => pageParam(searchParams));
    const [pageSize, setPageSize] = useState(() => pageSizeParam(searchParams));
    const [search, setSearch] = useState(() => textParam(searchParams, 'search'));
    const [appliedSearch, setAppliedSearch] = useState(() => textParam(searchParams, 'search').trim());
    const [catalogSearch, setCatalogSearch] = useState('');
    const [categoryId, setCategoryId] = useState(() => textParam(searchParams, 'category'));
    const [subcategoryId, setSubcategoryId] = useState(() => textParam(searchParams, 'subcategory'));
    const [itemOptionId, setItemOptionId] = useState(() => textParam(searchParams, 'item'));
    const [brandId, setBrandId] = useState(() => textParam(searchParams, 'brand'));
    const [status, setStatus] = useState(() => stockStatusParam(searchParams));
    const [subcategoryStock, setSubcategoryStock] = useState('All');
    const [approvalFilter, setApprovalFilter] = useState(() => approvalFilterParam(searchParams));
    const [linkedList, setLinkedList] = useState(null);
    const [modal, setModal] = useState('');
    const [addStockOpen, setAddStockOpen] = useState(() => searchParams.get('addStock') === '1' || Boolean(searchParams.get('stockEntry')));
    const [reviewEntryId, setReviewEntryId] = useState(() => searchParams.get('stockEntry') || '');
    const [boqNewItems, setBoqNewItems] = useState({ isPurchaseOfficer: false, items: [] });
    const [catalogApprovals, setCatalogApprovals] = useState({ canDecide: false, isPurchaseOfficer: false, approvals: [] });
    const [showNotifications, setShowNotifications] = useState(false);
    const [returnToSubcategory, setReturnToSubcategory] = useState(false);
    const [itemError, setItemError] = useState('');
    const [catalogError, setCatalogError] = useState('');
    const [loading, setLoading] = useState(true);
    const [catalogLoading, setCatalogLoading] = useState(true);
    const [reloadToken, setReloadToken] = useState(0);
    const [deletingId, setDeletingId] = useState('');
    const [draft, setDraft] = useState(null);
    const [brandView, setBrandView] = useState('thumbnail');
    const [brandStock, setBrandStock] = useState(() => (vendorBrandsParam(searchParams) ? 'all' : 'instock'));
    const [vendorBrandsOnly, setVendorBrandsOnly] = useState(() => vendorBrandsParam(searchParams));
    const [imageTokens, setImageTokens] = useState({ category: 0, subcategory: 0, brand: 0 });

    const notificationRows = useMemo(() => {
        const created = boqNewItems.isPurchaseOfficer
            ? boqNewItems.items.map((entry) => ({
                id: String(entry.id),
                kind: 'item',
                workOrderId: entry.workOrderId,
                itemKey: entry.itemKey,
                requestType: 'Item Approval',
                type: 'Item Approval',
                itemId: entry.itemId || '',
                extra1: entry.item || 'New item',
                extra2: [
                    entry.modelNo || '',
                    entry.workOrderNo || '',
                    entry.status === 'rejected' ? 'Rejected' : 'Pending for approval',
                ].filter(Boolean).join(' · '),
                subjectName: entry.workOrderNo || 'Item Master',
                status: 'Pending',
                requestedDate: null,
            }))
            : [];
        const held = catalogApprovals.isPurchaseOfficer
            ? purchaseRows(catalogApprovals.approvals, catalogApprovals.canDecide)
            : [];
        return [...created, ...held].map((item, index) => {
            const row = mapDashboardNotificationToRow(item, index);
            row.title = item.extra1;
            row.category = item.extra2;
            row.status = 'Pending';
            return row;
        });
    }, [boqNewItems, catalogApprovals]);

    function openHeldApproval(approval, canDecide = catalogApprovals.canDecide) {
        if (!approval) return;
        openedApproval.current = String(approval.id || '');
        if (approval.kind === 'item') {
            router.push(`/inventory/item-master/add?approvalId=${encodeURIComponent(approval.id)}`);
            return;
        }
        if (approval.kind === 'category' || approval.kind === 'subcategory' || approval.kind === 'brand') {
            setTab(approval.kind);
            setDraft(reviewRecord(approval, canDecide));
            setModal(approval.kind);
        }
    }

    function openApproval(item) {
        setShowNotifications(false);
        if (item?.kind === 'catalog') {
            const kind = item.catalogKind;
            if (kind === 'item') {
                router.push(`/inventory/item-master/${item.id}/edit?review=1`);
                return;
            }
            if (kind === 'category' || kind === 'subcategory' || kind === 'brand') {
                setTab(kind);
                setDraft({
                    ...(item.record || {}),
                    _id: item.id,
                    approvalStatus: 'pending',
                    canDecide: Boolean(item.canDecide),
                    review: true,
                });
                setModal(kind);
            }
            return;
        }
        if (item?.kind === 'purchase') {
            const approval = (catalogApprovals.approvals || []).find((row) => row.id === String(item.id));
            openHeldApproval(approval, item.canDecide);
            return;
        }
        if (!item?.id) return;
        if (item.kind === 'item') {
            if (item.itemId) {
                router.push(`/inventory/item-master/${item.itemId}/edit`);
                return;
            }
            const next = new URLSearchParams();
            next.set('boqWorkOrder', item.workOrderId || '');
            next.set('boqItem', item.itemKey || '');
            router.push(`/inventory/item-master/add?${next.toString()}`);
            return;
        }
        setReviewEntryId(String(item.id));
        setAddStockOpen(true);
        const next = new URLSearchParams(searchParams.toString());
        next.set('stockEntry', String(item.id));
        router.replace(`/inventory/item-master?${next.toString()}`);
    }

    const stockFilter = selectedStockStatus(status);
    const listHref = useMemo(() => itemListHref({
        tab,
        search: search.trim(),
        categoryId,
        subcategoryId,
        itemOptionId,
        brandId,
        status: status !== DEFAULT_STOCK_STATUS ? status : '',
        approval: approvalFilter,
        page,
        pageSize,
        vendorBrands: vendorBrandsOnly,
    }), [approvalFilter, brandId, categoryId, itemOptionId, page, pageSize, search, status, subcategoryId, tab, vendorBrandsOnly]);

    usePersistListReturnState({
        tab: tab !== 'items' ? tab : '',
        search: search.trim(),
        category: categoryId,
        subcategory: subcategoryId,
        item: itemOptionId,
        brand: brandId,
        status: status !== DEFAULT_STOCK_STATUS ? status : '',
        approval: approvalFilter === 'active' ? '' : approvalFilter,
        page: page > 1 ? page : '',
        size: pageSize !== '10' ? pageSize : '',
        vendorBrands: vendorBrandsOnly ? '1' : '',
    });

    useEffect(() => {
        if (appliedSearchKey.current === searchKey) return;
        appliedSearchKey.current = searchKey;
        const nextSearch = textParam(searchParams, 'search');
        setTab(tabParam(searchParams));
        setSearch(nextSearch);
        setAppliedSearch(nextSearch.trim());
        setCategoryId(textParam(searchParams, 'category'));
        setSubcategoryId(textParam(searchParams, 'subcategory'));
        setItemOptionId(textParam(searchParams, 'item'));
        setBrandId(textParam(searchParams, 'brand'));
        setStatus(stockStatusParam(searchParams));
        setApprovalFilter(approvalFilterParam(searchParams));
        setPage(pageParam(searchParams));
        setPageSize(pageSizeParam(searchParams));
        const nextVendorBrands = vendorBrandsParam(searchParams);
        if (nextVendorBrands && !vendorBrandsRef.current) {
            setBrandView('thumbnail');
            setBrandStock('all');
        }
        vendorBrandsRef.current = nextVendorBrands;
        setVendorBrandsOnly(nextVendorBrands);
    }, [searchKey, searchParams]);

    useEffect(() => {
        const next = search.trim();
        if (next === appliedSearch) return undefined;
        const timer = setTimeout(() => {
            setAppliedSearch(next);
            setPage(1);
        }, 300);
        return () => clearTimeout(timer);
    }, [appliedSearch, search]);

    useEffect(() => {
        const reviewId = searchParams.get('stockEntry') || '';
        if (reviewId) {
            setReviewEntryId(reviewId);
            setAddStockOpen(true);
        }
        if (searchParams.get('addStock') === '1') setAddStockOpen(true);
    }, [searchParams]);

    useEffect(() => {
        if (!access.ready || !access.canViewItems) return undefined;
        if (!localStorage.getItem('token')) return undefined;
        let cancelled = false;
        listBoqNewItems()
            .then((result) => {
                if (cancelled) return;
                setBoqNewItems({
                    isPurchaseOfficer: Boolean(result?.isPurchaseOfficer),
                    items: Array.isArray(result?.items) ? result.items : [],
                });
                announceInventoryBellCountsRefresh();
            })
            .catch(() => {});
        listPurchaseApprovals(['category', 'subcategory', 'brand', 'item'])
            .then((result) => {
                if (cancelled) return;
                setCatalogApprovals({
                    canDecide: Boolean(result?.viewerCanDecide),
                    isPurchaseOfficer: Boolean(result?.isPurchaseOfficer),
                    approvals: Array.isArray(result?.approvals) ? result.approvals : [],
                });
                announceInventoryBellCountsRefresh();
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [access.ready, access.canViewItems, reloadToken]);

    useEffect(() => {
        const refresh = () => setReloadToken((value) => value + 1);
        window.addEventListener(PURCHASE_APPROVALS_CHANGED, refresh);
        return () => window.removeEventListener(PURCHASE_APPROVALS_CHANGED, refresh);
    }, []);

    useEffect(() => {
        const id = searchParams.get('approvalId') || '';
        if (!id || openedApproval.current === id) return;
        const approval = (catalogApprovals.approvals || []).find((row) => row.id === id);
        if (!approval) return;
        openedApproval.current = id;
        if (approval.kind === 'item') {
            router.replace(`/inventory/item-master/add?approvalId=${encodeURIComponent(id)}`);
            return;
        }
        if (approval.kind === 'category' || approval.kind === 'subcategory' || approval.kind === 'brand') {
            setTab(approval.kind);
            setDraft(reviewRecord(approval, catalogApprovals.canDecide));
            setModal(approval.kind);
        }
    }, [catalogApprovals, router, searchParams]);

    const loadCatalog = useCallback((quiet = false) => {
        const requestId = catalogRequest.current + 1;
        catalogRequest.current = requestId;
        if (!localStorage.getItem('token')) {
            setCatalogLoading(false);
            return Promise.resolve();
        }
        if (!quiet) setCatalogLoading(true);
        return Promise.all([
            listCategories({ approval: 'all' }),
            listSubcategories({ approval: 'all' }),
            listItemOptions(),
            listBrands({ approval: 'all' }),
        ])
            .then(([categoryRows, subcategoryRows, optionRows, brandRows]) => {
                if (requestId !== catalogRequest.current) return;
                setCategories(asRows(categoryRows));
                setSubcategories(asRows(subcategoryRows));
                setItemOptions(asRows(optionRows));
                setBrands(asRows(brandRows));
                setCatalogError('');
            })
            .catch((err) => {
                if (requestId !== catalogRequest.current) return;
                setCatalogError(apiMessage(err, 'Could not load this list.'));
            })
            .finally(() => {
                if (requestId === catalogRequest.current) setCatalogLoading(false);
            });
    }, []);

    useEffect(() => {
        if (!access.ready || !access.canViewItems) {
            if (access.ready) setCatalogLoading(false);
            return;
        }
        loadCatalog();
    }, [access.ready, access.canViewItems, loadCatalog]);

    useEffect(() => {
        if (!access.ready || !access.canViewItems || tab === 'items') return undefined;
        loadCatalog(true);
        return undefined;
    }, [access.ready, access.canViewItems, tab, loadCatalog]);

    useEffect(() => {
        let cancelled = false;
        if (!access.ready || !access.canViewItems) {
            if (access.ready) setLoading(false);
            return undefined;
        }
        if (!localStorage.getItem('token')) {
            setLoading(false);
            return undefined;
        }
        setLoading(true);
        listItems({
            page,
            limit: pageLimit(pageSize),
            search: appliedSearch,
            categoryId,
            subcategoryId,
            itemOptionId,
            brandId,
            status: approvalFilter === 'pending' ? 'All' : stockFilter,
            approval: approvalFilter,
            excludeStockWaiting: approvalFilter === 'active' ? '1' : '',
            sort: itemSort.sortKey,
            dir: itemSort.sortDir,
        })
            .then((result) => {
                if (cancelled) return;
                setRows(result.items || []);
                setTotal(result.total || 0);
                setItemError('');
            })
            .catch((err) => {
                if (!cancelled) setItemError(apiMessage(err, 'Could not load items.'));
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [access.ready, access.canViewItems, page, pageSize, appliedSearch, categoryId, subcategoryId, itemOptionId, brandId, status, reloadToken, itemSort.sortKey, itemSort.sortDir, approvalFilter]);

    const { pageCount: pages, currentPage, from, to } = pageWindow(total, page, pageSize);
    const catalogQuery = catalogSearch.trim().toLowerCase();
    const categoryScope = rowsForLink(categories, linkedList, 'category');
    const subcategoryScope = rowsForLink(subcategories, linkedList, 'subcategory');
    const brandScope = rowsForLink(brands, linkedList, 'brand')
        .filter((row) => !vendorBrandsOnly || Boolean(row.onVendor));
    const brandEmptyLink = linkedList?.list === 'brand'
        ? linkedList
        : (vendorBrandsOnly ? { caption: 'brands used by a vendor' } : null);
    const visibleCategories = categoryScope.filter((row) => matchesApproval(row, approvalFilter) && matchesName(row, catalogQuery));
    const visibleSubcategories = subcategoryScope.filter((row) => (
        matchesApproval(row, approvalFilter)
        && matchesName(row, catalogQuery)
        && (subcategoryStock === 'All' || subcategoryStockStatus(row) === subcategoryStock)
    ));
    const visibleBrands = brandScope.filter((row) => matchesApproval(row, approvalFilter) && matchesName(row, catalogQuery));
    const thumbnailBrands = visibleBrands
        .filter((row) => {
            if (row.approvalStatus === 'pending') return true;
            if (brandStock === 'all') return true;
            return brandStock === 'out' ? !row.inStock : Boolean(row.inStock);
        })
        .slice()
        .sort((left, right) => countOf(right.stockQuantity) - countOf(left.stockQuantity) || String(left.name || '').localeCompare(String(right.name || '')));
    const categoryImageKey = useMemo(
        () => (tab === 'category' ? pageIdKey(visibleCategories, page, pageSize) : ''),
        [page, pageSize, tab, visibleCategories],
    );
    const subcategoryImageKey = useMemo(
        () => (tab === 'subcategory' ? pageIdKey(visibleSubcategories, page, pageSize) : ''),
        [page, pageSize, tab, visibleSubcategories],
    );
    const brandImageKey = useMemo(
        () => (tab === 'brand' && brandView === 'thumbnail' ? pageIdKey(thumbnailBrands, page, thumbPageLimit(pageSize)) : ''),
        [brandView, page, pageSize, tab, thumbnailBrands],
    );
    const imagesEnabled = Boolean(access.ready && access.canViewItems);
    const categoryPics = usePagedImages({
        enabled: imagesEnabled && tab === 'category',
        idKey: categoryImageKey,
        token: imageTokens.category,
        load: listCategoryImages,
    });
    const subcategoryPics = usePagedImages({
        enabled: imagesEnabled && tab === 'subcategory',
        idKey: subcategoryImageKey,
        token: imageTokens.subcategory,
        load: listSubcategoryImages,
    });
    const brandPics = usePagedImages({
        enabled: imagesEnabled && tab === 'brand' && brandView === 'thumbnail',
        idKey: brandImageKey,
        token: imageTokens.brand,
        load: listBrandImages,
    });

    useEffect(() => {
        if (tab === 'items') {
            if (loading || page <= pages) return;
            setPage(pages);
            return;
        }
        if (catalogLoading) return;
        const count = tab === 'category'
            ? visibleCategories.length
            : tab === 'subcategory'
                ? visibleSubcategories.length
                : (brandView === 'thumbnail' ? thumbnailBrands.length : visibleBrands.length);
        const pagingSize = tab === 'brand' && brandView === 'thumbnail' ? thumbPageLimit(pageSize) : pageSize;
        const { pageCount } = pageWindow(count, page, pagingSize);
        if (page > pageCount) setPage(pageCount);
    }, [
        catalogLoading,
        loading,
        brandView,
        page,
        pageSize,
        pages,
        tab,
        visibleBrands.length,
        thumbnailBrands.length,
        visibleCategories.length,
        visibleSubcategories.length,
    ]);

    const clearItemLink = () => {
        setCategoryId('');
        setSubcategoryId('');
        setItemOptionId('');
        setBrandId('');
        setPage(1);
    };

    const showAllLinked = () => {
        if (linkedList?.list === 'items') clearItemLink();
        setCatalogSearch('');
        setLinkedList(null);
    };

    const changePageSize = (next) => {
        setPageSize(next);
        setPage(1);
    };

    const clearVendorBrandFilter = () => {
        vendorBrandsRef.current = false;
        setVendorBrandsOnly(false);
        setBrandStock('instock');
    };

    const selectTab = (next) => {
        if (next === tab) return;
        if (linkedList?.list === 'items') clearItemLink();
        setLinkedList(null);
        setPage(1);
        if (next !== 'brand' && vendorBrandsOnly) clearVendorBrandFilter();
        if (next === 'brand') setBrandView('thumbnail');
        setTab(next);
    };

    const showCatalog = (list, { caption, categoryId: parentCategoryId = '', allow = [] }) => {
        setCatalogSearch('');
        setPage(1);
        setLinkedList({
            list,
            caption,
            categoryId: parentCategoryId,
            allow: parentCategoryId ? [] : idList(allow),
        });
        if (list === 'brand') setBrandView('thumbnail');
        setTab(list);
    };

    const showItems = ({ caption, categoryId: nextCategoryId = '', subcategoryId: nextSubcategoryId = '', brandId: nextBrandId = '' }) => {
        setSearch('');
        setAppliedSearch('');
        setStatus(DEFAULT_STOCK_STATUS);
        setPage(1);
        setCategoryId(nextCategoryId);
        setSubcategoryId(nextSubcategoryId);
        setItemOptionId('');
        setBrandId(nextBrandId);
        setLinkedList({ list: 'items', caption, categoryId: '', allow: [] });
        setTab('items');
    };

    const itemStillInCategory = (optionId, categoryValue) => {
        if (!optionId) return true;
        if (!categoryValue) return true;
        const option = itemOptions.find((row) => String(row._id) === String(optionId));
        if (!option) return itemOptions.length === 0;
        const sub = subcategories.find((row) => String(row._id) === String(option.subcategoryId || ''));
        return Boolean(sub) && String(sub.categoryId || '') === String(categoryValue);
    };

    const chooseCategory = (value) => {
        setPage(1);
        setCategoryId(value);
        setSubcategoryId((current) => {
            if (!value || !current) return current;
            const match = subcategories.find((row) => String(row._id) === String(current));
            return match && String(match.categoryId || '') === String(value) ? current : '';
        });
        setItemOptionId((current) => (itemStillInCategory(current, value) ? current : ''));
        setLinkedList((current) => (current?.list === 'items' ? null : current));
    };

    const chooseSubcategory = (value) => {
        setPage(1);
        setSubcategoryId(value);
        setItemOptionId((current) => {
            if (!value || !current) return current;
            const option = itemOptions.find((row) => String(row._id) === String(current));
            if (!option) return itemOptions.length === 0 ? current : '';
            return String(option.subcategoryId || '') === String(value) ? current : '';
        });
        setLinkedList((current) => (current?.list === 'items' ? null : current));
    };

    const chooseItem = (value) => {
        setPage(1);
        setItemOptionId(value);
        setLinkedList((current) => (current?.list === 'items' ? null : current));
    };

    const chooseBrand = (value) => {
        setPage(1);
        setBrandId(value);
        setLinkedList((current) => (current?.list === 'items' ? null : current));
    };

    const openCount = (source, columnKey, row) => {
        const caption = `${source} ${row.name || ''}`.trim();
        if (columnKey === 'itemCount') {
            if (source === 'category') showItems({ caption, categoryId: row._id });
            else if (source === 'subcategory') showItems({ caption, subcategoryId: row._id });
            else if (source === 'brand') showItems({ caption, brandId: row._id });
            return;
        }
        if (columnKey === 'subcategoryCount' && source === 'category') {
            showCatalog('subcategory', { caption, categoryId: row._id });
            return;
        }
        if (columnKey === 'subcategoryCount' && source === 'brand') {
            showCatalog('subcategory', { caption, allow: row.subcategoryIds });
            return;
        }
        if (columnKey === 'brandCount') {
            showCatalog('brand', { caption, allow: row.brandIds });
            return;
        }
        if (columnKey === 'categoryCount') {
            const allow = row.categoryIds?.length ? row.categoryIds : [row.categoryId];
            showCatalog('category', { caption, allow });
        }
    };

    const closeModal = () => {
        const backToSubcategory = returnToSubcategory;
        setModal(backToSubcategory ? 'subcategory' : '');
        setReturnToSubcategory(false);
        if (!backToSubcategory) setDraft(null);
    };

    const dismissModal = () => {
        setModal('');
        setDraft(null);
        setReturnToSubcategory(false);
    };

    const openCreate = (kind) => {
        setDraft(null);
        setModal(kind);
    };

    const openPendingReview = (kind, row) => {
        if (row?.held || row?.approvalId) {
            const approval = (catalogApprovals.approvals || []).find((item) => item.id === row.approvalId);
            if (approval) {
                setTab(kind);
                setDraft({ ...reviewRecord(approval, catalogApprovals.canDecide), review: true });
                setModal(kind);
                return;
            }
        }
        setDraft({
            ...row,
            canDecide: Boolean(row?.approvalStatus === 'pending' && catalogApprovals.canDecide),
            review: true,
        });
        setModal(kind);
    };

    const openCatalogRow = (kind, row, whenActive) => {
        if (row?.approvalStatus === 'pending') {
            openPendingReview(kind, row);
            return;
        }
        whenActive();
    };

    const openBrand = (row) => {
        openCatalogRow('brand', row, () => {
            if (!vendorBrandsOnly) {
                showItems({ caption: `brand ${row.name || ''}`.trim(), brandId: row._id });
                return;
            }
            const name = String(row?.name || '').trim();
            const params = new URLSearchParams();
            if (name) params.set('brand', name);
            const query = params.toString();
            navigateFromList(
                router,
                query ? `/inventory/vendor-management?${query}` : '/inventory/vendor-management',
                listHref,
            );
        });
    };

    const openEdit = (kind, row) => {
        if (row?.held || row?.approvalId) {
            const approval = (catalogApprovals.approvals || []).find((item) => item.id === row.approvalId);
            if (approval) {
                openHeldApproval(approval, catalogApprovals.canDecide);
                return;
            }
        }
        setDraft({
            ...row,
            canDecide: row?.approvalStatus === 'pending' && catalogApprovals.canDecide,
        });
        setModal(kind);
    };

    useEffect(() => {
        const id = String(searchParams.get('recordId') || '');
        if (!id || openedRecord.current === id) return undefined;
        const target = searchParams.get('tab') || 'items';
        if (target === 'items') {
            openedRecord.current = id;
            router.push(`/inventory/item-master/${id}/edit`);
            return undefined;
        }
        const pool = target === 'category' ? categories : target === 'subcategory' ? subcategories : target === 'brand' ? brands : [];
        const row = pool.find((item) => String(item._id) === id);
        if (!row) return undefined;
        openedRecord.current = id;
        openEdit(target, row);
        return undefined;
    }, [brands, categories, router, searchParams, subcategories]);

    const refreshImages = (kind) => {
        setImageTokens((current) => (
            Object.prototype.hasOwnProperty.call(current, kind)
                ? { ...current, [kind]: current[kind] + 1 }
                : current
        ));
    };

    const finishCatalogSave = (kind, saved) => {
        if (draft?.approvalId || saved?.decided) {
            setDraft(null);
            setModal('');
            setReturnToSubcategory(false);
            setReloadToken((value) => value + 1);
            return;
        }
        if (saved?.pendingApproval && !saved?._id) {
            setDraft(null);
            setModal('');
            setReturnToSubcategory(false);
            setReloadToken((value) => value + 1);
            return;
        }
        refreshImages(kind);
        if (draft?._id) {
            setDraft(null);
            setModal('');
            setReturnToSubcategory(false);
            loadCatalog(true);
            return;
        }
        if (kind === 'category') setCategories((current) => upsertSorted(current, saved));
        else if (kind === 'subcategory') setSubcategories((current) => upsertSorted(current, saved));
        else setBrands((current) => upsertSorted(current, saved));
        if (kind === 'category') closeModal();
        else setModal('');
        loadCatalog(true);
    };

    const removeItem = async (row) => {
        const label = [row.itemCode, row.itemName, row.description].filter(Boolean).join(' ');
        if (!window.confirm(`Delete ${label || 'this item'}?`)) return;
        setDeletingId(String(row._id));
        setItemError('');
        try {
            if (row.held || row.approvalId) await withdrawPurchaseApproval(row.approvalId);
            else await deleteItem(row._id);
            if (rows.length === 1 && page > 1) setPage((current) => current - 1);
            setReloadToken((value) => value + 1);
        } catch (err) {
            setItemError(apiMessage(err, 'Could not delete this item.'));
        } finally {
            setDeletingId('');
        }
    };

    const removeCatalog = async (kind, row) => {
        const label = row.name || 'this row';
        const message = row.approvalStatus === 'pending' && row.requestedByName
            ? `Delete ${label}? This pending change is removed.`
            : `Delete ${label}?`;
        if (!window.confirm(message)) return;
        setDeletingId(String(row._id));
        setCatalogError('');
        try {
            if (row.held || row.approvalId) {
                await withdrawPurchaseApproval(row.approvalId);
            } else if (kind === 'category') await deleteCategory(row._id);
            else if (kind === 'subcategory') await deleteSubcategory(row._id);
            else await deleteBrand(row._id);
            const drop = (current) => current.filter((item) => String(item._id) !== String(row._id));
            if (kind === 'category') setCategories(drop);
            else if (kind === 'subcategory') setSubcategories(drop);
            else setBrands(drop);
            refreshImages(kind);
            loadCatalog(true);
        } catch (err) {
            setCatalogError(apiMessage(err, 'Could not delete this row.'));
        } finally {
            setDeletingId('');
        }
    };

    const exportCsv = async () => {
        try {
            const result = await listItems({
                page: 1,
                limit: 0,
                search: appliedSearch,
                categoryId,
                subcategoryId,
                itemOptionId,
                brandId,
                status: approvalFilter === 'pending' ? 'All' : stockFilter,
                approval: approvalFilter,
                excludeStockWaiting: approvalFilter === 'active' ? '1' : '',
            });
            const header = ['Item Code', 'Item Name', 'Brand', 'Model', 'Description', 'Category', 'Subcategory', 'Qty', 'Status', 'Sub Qty'];
            const lines = [header.map(csvCell).join(',')];
            (result.items || []).forEach((row) => {
                const cells = [row.itemCode, row.itemName, row.brandName, row.modelNumber, row.description, row.categoryName, row.subcategoryName, row.availableQuantity, row.status, row.subcategoryStatus];
                lines.push(cells.map(csvCell).join(','));
            });
            const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = 'item-master.csv';
            link.click();
            URL.revokeObjectURL(url);
        } catch (err) {
            setItemError(apiMessage(err, 'Could not export items.'));
        }
    };

    if (access.ready && !access.canViewItems) {
        return (
            <div className="rounded-2xl border border-[#E6EDF5] bg-white p-5 shadow-sm">
                <h1 className="text-2xl font-bold text-slate-900">Item Master</h1>
                <p className="mt-3 text-sm text-slate-500">You do not have permission to view Item Master.</p>
            </div>
        );
    }

    const searchPlaceholder = {
        items: 'Search code, name, brand, model, category, qty, status...',
        category: 'Search category...',
        subcategory: 'Search subcategory...',
        brand: 'Search brand...',
    }[tab];
    const subcategoryChoices = sortedByName(
        (categoryId
            ? subcategories.filter((row) => String(row.categoryId || '') === String(categoryId))
            : subcategories
        ).filter((row) => matchesApproval(row, approvalFilter)),
    );
    const itemChoices = itemFilterChoices(itemOptions, subcategories, categoryId, subcategoryId);
    const mayEditItem = (row) => (
        row?.approvalStatus === 'pending' ? (ownsPending(row) || catalogApprovals.canDecide) : access.canEditItem
    );
    const mayDeleteItem = (row) => (
        row?.approvalStatus === 'pending' ? ownsPending(row) : access.canDeleteItem
    );
    const mayEditCatalog = (allowed, row) => (
        row?.approvalStatus === 'pending' ? (ownsPending(row) || catalogApprovals.canDecide) : allowed
    );
    const mayDeleteCatalog = (allowed, row) => (
        row?.approvalStatus === 'pending' ? ownsPending(row) : allowed
    );
    const showItemActions = access.canEditItem || access.canDeleteItem || catalogApprovals.canDecide || rows.some((row) => ownsPending(row));
    const showRowActions = showItemActions;
    const itemColumns = [
        { label: 'Item Code', key: 'itemCode' },
        { label: 'Item Name', key: 'itemName' },
        { label: 'Brand', key: 'brandName' },
        { label: 'Model', key: 'modelNumber' },
        { label: 'Description', key: 'description' },
        { label: 'Category', key: 'categoryName' },
        { label: 'Subcategory', key: 'subcategoryName' },
        { label: 'Qty', key: 'availableQuantity' },
        { label: 'Stock Status', key: 'status' },
        { label: 'Sub Qty', key: 'subcategoryStatus' },
        ...(showRowActions ? [{ label: 'Actions', key: '' }] : []),
    ];
    const itemColumnCount = itemColumns.length;
    const itemColumnWidth = `${100 / itemColumnCount}%`;
    const sortedItemRows = sortRowsByColumn(rows, itemSort.sortKey, itemSort.sortDir, (row, key) => (
        key === 'availableQuantity' ? countOf(row.availableQuantity) : (key === 'status' && row.approvalStatus === 'pending' ? 'Pending for approval' : (row[key] ?? ''))
    ));

    return (
        <div className="rounded-2xl border border-[#E6EDF5] bg-white p-5 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-2xl font-bold text-slate-900">Item Master</h1>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        aria-label="Item notifications"
                        aria-expanded={showNotifications}
                        title="Approvals"
                        onClick={() => setShowNotifications(true)}
                        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-slate-600 hover:bg-slate-50"
                    >
                        <Bell size={18} />
                        {notificationRows.length ? (
                            <span className="absolute -right-1.5 -top-1.5 z-10 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[calc(10px*var(--erp-ui))] font-bold text-white ring-2 ring-white">
                                {notificationRows.length > 99 ? '99+' : notificationRows.length}
                            </span>
                        ) : null}
                    </button>
                    {tab === 'items' && (access.canCreateItem || access.canEditItem) ? (
                        <button type="button" onClick={() => {
                            setReviewEntryId('');
                            setAddStockOpen(true);
                            if (searchParams.get('stockEntry')) {
                                const next = new URLSearchParams(searchParams.toString());
                                next.delete('stockEntry');
                                const query = next.toString();
                                router.replace(query ? `/inventory/item-master?${query}` : '/inventory/item-master');
                            }
                        }} className={primaryButtonClass}>
                            <Receipt size={15} /> Add Bill
                        </button>
                    ) : null}
                    {tab === 'items' && access.canCreateItem ? (
                        <button type="button" onClick={() => navigateFromList(router, '/inventory/item-master/add', listHref)} className={primaryButtonClass}>
                            <Plus size={15} /> Add Item
                        </button>
                    ) : null}
                    {tab === 'items' ? (
                        <button type="button" onClick={exportCsv} className={quietButtonClass}>
                            <Download size={15} /> Export
                        </button>
                    ) : null}
                    {tab === 'category' && access.canCreateCategory ? (
                        <button type="button" onClick={() => openCreate('category')} className={primaryButtonClass}>
                            <Plus size={15} /> Add Category
                        </button>
                    ) : null}
                    {tab === 'subcategory' && access.canCreateSubcategory ? (
                        <button type="button" onClick={() => openCreate('subcategory')} className={primaryButtonClass}>
                            <Plus size={15} /> Add Sub Category
                        </button>
                    ) : null}
                    {tab === 'brand' && access.canCreateBrand ? (
                        <button type="button" onClick={() => openCreate('brand')} className={primaryButtonClass}>
                            <Plus size={15} /> Add Brand
                        </button>
                    ) : null}
                </div>
            </div>

            <div role="tablist" aria-label="Item Master" className="mb-4 flex gap-1 overflow-x-auto border-b border-[#E6EDF5]">
                {TABS.map((item) => (
                    <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={tab === item.id}
                        onClick={() => selectTab(item.id)}
                        className={`shrink-0 border-b-2 px-3 pb-2 text-sm font-medium ${tab === item.id ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
                    >
                        {item.label}
                    </button>
                ))}
            </div>

            <div className="mb-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-end gap-3">
                    <div className={`relative ${tab === 'items' ? 'w-full max-w-md' : 'min-w-0 flex-1'}`}>
                        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            className={`${fieldClass} pl-9`}
                            placeholder={searchPlaceholder}
                            value={tab === 'items' ? search : catalogSearch}
                            onChange={(event) => {
                                const value = event.target.value;
                                if (tab === 'items') {
                                    setSearch(value);
                                    return;
                                }
                                setPage(1);
                                setCatalogSearch(value);
                            }}
                        />
                    </div>
                    {tab !== 'items' ? (
                        <select
                            aria-label="Status"
                            value={approvalFilter}
                            onChange={(event) => {
                                setPage(1);
                                setApprovalFilter(event.target.value);
                            }}
                            className="h-9 rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-slate-700"
                        >
                            {APPROVAL_OPTIONS.map((option) => (
                                <option key={option.value} value={option.value}>{option.label}</option>
                            ))}
                        </select>
                    ) : null}
                    {tab === 'subcategory' ? (
                        <div className="w-44 shrink-0">
                            <Filter
                                label="Stock Status"
                                value={subcategoryStock}
                                onChange={(value) => {
                                    setPage(1);
                                    setSubcategoryStock(value);
                                }}
                                options={[{ value: 'All', label: 'All' }, ...SUBCATEGORY_STOCK_STATUSES.map((value) => ({ value, label: value }))]}
                            />
                        </div>
                    ) : null}
                    {tab === 'brand' && brandView === 'thumbnail' ? (
                        <select
                            aria-label="Brand stock"
                            value={brandStock}
                            onChange={(event) => {
                                setBrandStock(event.target.value);
                                setPage(1);
                            }}
                            className="h-9 rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-slate-700"
                        >
                            <option value="all">All</option>
                            <option value="instock">In stock</option>
                            <option value="out">Out of stock</option>
                        </select>
                    ) : null}
                    {tab === 'brand' ? (
                        <BrandViewSwitch value={brandView} onChange={setBrandView} />
                    ) : null}
                </div>
                {tab === 'items' ? (
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                        <Filter
                            label="Category"
                            value={categoryId}
                            onChange={chooseCategory}
                            options={filterOptions(categories.filter((row) => matchesApproval(row, approvalFilter)))}
                        />
                        <Filter
                            label="Subcategory"
                            value={subcategoryId}
                            onChange={chooseSubcategory}
                            options={filterOptions(subcategoryChoices)}
                        />
                        <Filter
                            label="Item"
                            value={itemOptionId}
                            onChange={chooseItem}
                            options={[{ value: '', label: 'All' }, ...itemChoices.map((row) => ({ value: row.id, label: row.label }))]}
                        />
                        <Filter
                            label="Brand"
                            value={brandId}
                            onChange={chooseBrand}
                            options={filterOptions(brands.filter((row) => matchesApproval(row, approvalFilter)))}
                        />
                        <Filter
                            label="Stock Status"
                            value={stockFilter}
                            onChange={(value) => { setPage(1); setStatus(value); }}
                            options={[{ value: 'All', label: 'All' }, ...STATUSES.map((value) => ({ value, label: value }))]}
                        />
                        <Filter
                            label="Approval"
                            value={approvalFilter}
                            onChange={(value) => {
                                setPage(1);
                                setApprovalFilter(value === 'pending' || value === 'all' ? value : 'active');
                            }}
                            options={APPROVAL_OPTIONS}
                        />
                    </div>
                ) : null}
            </div>

            {linkedList ? (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#EAF3FF] px-3 py-2 text-sm text-slate-700">
                    <p>
                        Showing only <span className="font-semibold">{listNoun(linkedList.list)}</span> for {linkedList.caption}
                    </p>
                    <button type="button" onClick={showAllLinked} className="font-semibold text-blue-700 hover:underline">
                        Show all
                    </button>
                </div>
            ) : null}
            {tab === 'brand' && vendorBrandsOnly ? (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#EAF3FF] px-3 py-2 text-sm text-slate-700">
                    <p>Showing only brands used by at least one vendor. Click a brand to open those vendors.</p>
                    <button type="button" onClick={() => { clearVendorBrandFilter(); setPage(1); }} className="font-semibold text-blue-700 hover:underline">
                        Show all
                    </button>
                </div>
            ) : null}

            {tab === 'items' && itemError ? <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700">{itemError}</p> : null}
            {catalogError ? <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700">{catalogError}</p> : null}

            {tab === 'items' ? (
                <>
                    <div className="overflow-x-auto">
                        <table className="w-full table-fixed border-separate border-spacing-x-3 border-spacing-y-0 text-left" style={{ minWidth: `${itemColumnCount * 132}px` }}>
                            <colgroup>
                                {itemColumns.map((column) => (
                                    <col key={column.label} style={{ width: itemColumnWidth }} />
                                ))}
                            </colgroup>
                            <thead>
                                <tr className="text-[calc(11px*var(--erp-ui))] uppercase tracking-wide text-slate-400">
                                    {itemColumns.map((column) => (
                                        <SortHeading
                                            key={column.label}
                                            label={column.label}
                                            columnKey={column.key}
                                            sortKey={itemSort.sortKey}
                                            sortDir={itemSort.sortDir}
                                            onSort={(key) => {
                                                itemSort.onSort(key);
                                                setPage(1);
                                            }}
                                            className="h-12 rounded-lg bg-[#F8FAFC] px-2 text-center align-middle font-medium"
                                            align="center"
                                        />
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {loading ? (
                                    <tr><td colSpan={itemColumnCount} className="px-3 py-8 text-center text-sm text-slate-400">Loading items...</td></tr>
                                ) : rows.length === 0 ? (
                                    <tr><td colSpan={itemColumnCount} className="px-3 py-8 text-center text-sm text-slate-400">{approvalFilter === 'pending' && !appliedSearch && !categoryId && !subcategoryId && !itemOptionId && !brandId ? 'Nothing is pending for approval.' : (search || categoryId || subcategoryId || itemOptionId || brandId || status !== DEFAULT_STOCK_STATUS || approvalFilter !== 'active' ? 'No items match this filter.' : 'No items yet.')}</td></tr>
                                ) : sortedItemRows.map((row) => {
                                    const rowHref = reviewItemHref(row) || (row.held ? (row.href || '') : `/inventory/item-master/${row._id}`);
                                    const savedItem = Boolean(row._id) && !row.held;
                                    const shownStatus = row.approvalStatus === 'pending' ? 'Pending for approval' : row.status;
                                    const line = (
                                        <tr className="cursor-pointer text-[calc(13px*var(--erp-ui))] font-normal leading-5 text-slate-600 hover:bg-slate-50 [&>td]:border-b [&>td]:border-slate-100">
                                            <td className="whitespace-nowrap px-2 py-3 text-center align-middle text-[calc(13px*var(--erp-ui))] font-normal leading-5">{row.itemCode || '—'}</td>
                                            <td className="px-2 py-3 text-center align-middle">
                                                <p className="line-clamp-2 break-words text-[calc(13px*var(--erp-ui))] font-normal leading-5 text-slate-600" title={row.itemName || ''}>{row.itemName || '—'}</p>
                                            </td>
                                            <ItemLinkCell
                                                name={row.brandName}
                                                label="brand"
                                                small
                                                onOpen={savedItem && row.brandId ? () => showItems({ caption: `brand ${row.brandName || ''}`.trim(), brandId: row.brandId }) : null}
                                            />
                                            <td className="px-2 py-3 text-center align-middle">
                                                <p className="line-clamp-2 break-words text-xs font-normal leading-4 text-slate-500" title={row.modelNumber || ''}>{row.modelNumber || '—'}</p>
                                            </td>
                                            <DescriptionCell row={row} />
                                            <ItemLinkCell
                                                name={row.categoryName}
                                                label="category"
                                                onOpen={savedItem && row.categoryId ? () => showItems({ caption: `category ${row.categoryName || ''}`.trim(), categoryId: row.categoryId }) : null}
                                            />
                                            <ItemLinkCell
                                                name={row.subcategoryName}
                                                label="subcategory"
                                                onOpen={savedItem && row.subcategoryId ? () => showItems({ caption: `subcategory ${row.subcategoryName || ''}`.trim(), subcategoryId: row.subcategoryId }) : null}
                                            />
                                            <td className={`whitespace-nowrap px-2 py-3 text-center align-middle ${availableClass(row)}`}>{row.availableQuantity === '' || row.availableQuantity == null ? '—' : row.availableQuantity}</td>
                                            <td className="px-2 py-3 text-center align-middle">
                                                <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${statusBadgeClass(shownStatus)}`}>
                                                    {shownStatus}
                                                </span>
                                            </td>
                                            <td className="px-2 py-3 text-center align-middle">
                                                {row.subcategoryStatus ? (
                                                    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${statusBadgeClass(row.subcategoryStatus)}`} title={`Subcategory quantity ${countOf(row.subcategoryQuantity)}`}>
                                                        {row.subcategoryStatus}
                                                    </span>
                                                ) : '—'}
                                            </td>
                                            {showRowActions ? (
                                                <td
                                                    className="px-2 py-3 text-center align-middle"
                                                    onClick={(event) => event.stopPropagation()}
                                                    data-row-nav-ignore=""
                                                >
                                                    <ItemActionMenu
                                                        deleting={deletingId === String(row._id)}
                                                        editLabel={`Edit ${row.itemCode || row.itemName || 'item'}`}
                                                        deleteLabel={`Delete ${row.itemCode || row.itemName || 'item'}`}
                                                        onEdit={mayEditItem(row) ? () => navigateFromList(router, row.held ? row.href : `/inventory/item-master/${row._id}/edit`, listHref) : null}
                                                        onDelete={mayDeleteItem(row) ? () => removeItem(row) : null}
                                                        deleteDisabled={!row.held && countOf(row.availableQuantity) > 0}
                                                        deleteTitle={STOCK_DELETE_TITLE}
                                                    />
                                                </td>
                                            ) : null}
                                        </tr>
                                    );
                                    if (!rowHref) return <Fragment key={row.key || row._id}>{line}</Fragment>;
                                    return (
                                        <ListTableRowLink
                                            key={row.key || row._id}
                                            href={rowHref}
                                            router={router}
                                            listReturnHref={listHref}
                                        >
                                            {line}
                                        </ListTableRowLink>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    <ListPager
                        from={from}
                        to={to}
                        total={total}
                        noun="items"
                        page={currentPage}
                        pages={pages}
                        pageSize={pageSize}
                        onPageChange={setPage}
                        onPageSizeChange={changePageSize}
                    />
                </>
            ) : null}

            {tab === 'category' ? (
                <CatalogTable
                    noun="categories"
                    rows={visibleCategories}
                    loading={catalogLoading && categories.length === 0}
                    empty={visibleCategories.length === 0 && approvalFilter === 'pending' && !catalogQuery
                        ? 'Nothing is pending for approval.'
                        : catalogEmpty(catalogError, categories, categoryScope, catalogQuery, 'Categories could not be loaded.', 'No categories yet.', 'No categories match your search.', linkedList)}
                    serial
                    images={categoryPics.images}
                    imagesLoading={categoryPics.loading}
                    columns={[
                        { label: 'Category Name', key: 'name' },
                        { label: 'Status', key: 'approvalLabel' },
                        { label: 'Sub Category', key: 'subcategoryCount', count: true },
                        { label: 'Brand', key: 'brandCount', count: true },
                        { label: 'Item', key: 'itemCount', count: true },
                        { label: 'Amount', key: 'stockAmount', money: true },
                    ]}
                    onOpen={(columnKey, row) => openCount('category', columnKey, row)}
                    onRow={(row) => openCatalogRow('category', row, () => showCatalog('subcategory', { caption: `category ${row.name || ''}`.trim(), categoryId: row._id }))}
                    onEdit={(access.canEditCategory || access.canDeleteCategory || catalogApprovals.canDecide || visibleCategories.some((row) => ownsPending(row))) ? (row) => openEdit('category', row) : null}
                    onDelete={(access.canEditCategory || access.canDeleteCategory || catalogApprovals.canDecide || visibleCategories.some((row) => ownsPending(row))) ? (row) => removeCatalog('category', row) : null}
                    canEditRow={(row) => mayEditCatalog(access.canEditCategory, row)}
                    canDeleteRow={(row) => mayDeleteCatalog(access.canDeleteCategory, row)}
                    deleteLocked={(row) => row.approvalStatus !== 'pending' && countOf(row.stockQuantity) > 0}
                    deletingId={deletingId}
                    page={page}
                    pageSize={pageSize}
                    onPageChange={setPage}
                    onPageSizeChange={changePageSize}
                />
            ) : null}

            {tab === 'subcategory' ? (
                <CatalogTable
                    noun="subcategories"
                    rows={visibleSubcategories.map((row) => ({ ...row, stockStatus: subcategoryStockStatus(row) }))}
                    loading={catalogLoading && subcategories.length === 0}
                    empty={visibleSubcategories.length === 0 && subcategoryStock !== 'All'
                        ? 'No subcategories match this stock status.'
                        : visibleSubcategories.length === 0 && approvalFilter === 'pending' && !catalogQuery
                            ? 'Nothing is pending for approval.'
                            : catalogEmpty(catalogError, subcategories, subcategoryScope, catalogQuery, 'Subcategories could not be loaded.', 'No subcategories yet.', 'No subcategories match your search.', linkedList)}
                    serial
                    images={subcategoryPics.images}
                    imagesLoading={subcategoryPics.loading}
                    columns={[
                        { label: 'Subcategory Name', key: 'name' },
                        { label: 'Status', key: 'approvalLabel' },
                        { label: 'Category', key: 'categoryCount', count: true },
                        { label: 'Brand', key: 'brandCount', count: true },
                        { label: 'Item', key: 'itemCount', count: true },
                        { label: 'Amount', key: 'stockAmount', money: true },
                        { label: 'Sub Qty', key: 'stockStatus', badge: true },
                    ]}
                    onOpen={(columnKey, row) => openCount('subcategory', columnKey, row)}
                    onRow={(row) => openCatalogRow('subcategory', row, () => showItems({
                        caption: `subcategory ${row.name || ''}`.trim(),
                        categoryId: row.categoryId || '',
                        subcategoryId: row._id,
                    }))}
                    onEdit={(access.canEditSubcategory || access.canDeleteSubcategory || catalogApprovals.canDecide || visibleSubcategories.some((row) => ownsPending(row))) ? (row) => openEdit('subcategory', row) : null}
                    onDelete={(access.canEditSubcategory || access.canDeleteSubcategory || catalogApprovals.canDecide || visibleSubcategories.some((row) => ownsPending(row))) ? (row) => removeCatalog('subcategory', row) : null}
                    canEditRow={(row) => mayEditCatalog(access.canEditSubcategory, row)}
                    canDeleteRow={(row) => mayDeleteCatalog(access.canDeleteSubcategory, row)}
                    deleteLocked={(row) => row.approvalStatus !== 'pending' && countOf(row.stockQuantity) > 0}
                    deletingId={deletingId}
                    page={page}
                    pageSize={pageSize}
                    onPageChange={setPage}
                    onPageSizeChange={changePageSize}
                />
            ) : null}

            {tab === 'brand' ? (
                brandView === 'list' ? (
                    <CatalogTable
                        noun="brands"
                        rows={visibleBrands}
                        loading={catalogLoading && brands.length === 0}
                        empty={visibleBrands.length === 0 && approvalFilter === 'pending' && !catalogQuery && !vendorBrandsOnly
                            ? 'Nothing is pending for approval.'
                            : catalogEmpty(catalogError, brands, brandScope, catalogQuery, 'Brands could not be loaded.', 'No brands yet.', 'No brands match your search.', brandEmptyLink)}
                        serial
                        columns={[
                            { label: 'Brand Name', key: 'name' },
                            { label: 'Status', key: 'approvalLabel' },
                            { label: 'Category', key: 'categoryCount', count: true },
                            { label: 'Subcategory', key: 'subcategoryCount', count: true },
                            { label: 'Item', key: 'itemCount', count: true },
                            { label: 'Amount', key: 'stockAmount', money: true },
                        ]}
                        onOpen={(columnKey, row) => openCount('brand', columnKey, row)}
                        onRow={openBrand}
                        onEdit={(access.canEditBrand || access.canDeleteBrand || catalogApprovals.canDecide || visibleBrands.some((row) => ownsPending(row))) ? (row) => openEdit('brand', row) : null}
                        onDelete={(access.canEditBrand || access.canDeleteBrand || catalogApprovals.canDecide || visibleBrands.some((row) => ownsPending(row))) ? (row) => removeCatalog('brand', row) : null}
                        canEditRow={(row) => mayEditCatalog(access.canEditBrand, row)}
                        canDeleteRow={(row) => mayDeleteCatalog(access.canDeleteBrand, row)}
                        deletingId={deletingId}
                        page={page}
                        pageSize={pageSize}
                        onPageChange={setPage}
                        onPageSizeChange={changePageSize}
                    />
                ) : (
                    <BrandThumbnailGrid
                        rows={thumbnailBrands}
                        openNoun={vendorBrandsOnly ? 'vendors' : 'items'}
                        loading={catalogLoading && brands.length === 0}
                        empty={visibleBrands.length > 0 && thumbnailBrands.length === 0
                            ? (brandStock === 'out'
                                ? 'No brands are out of stock.'
                                : brandStock === 'all'
                                    ? 'No brands match this filter.'
                                    : 'No brands are in stock.')
                            : catalogEmpty(catalogError, brands, brandScope, catalogQuery, 'Brands could not be loaded.', 'No brands yet.', 'No brands match your search.', brandEmptyLink)}
                        images={brandPics.images}
                        imagesLoading={brandPics.loading}
                        page={page}
                        pageSize={pageSize}
                        onPageChange={setPage}
                        onPageSizeChange={changePageSize}
                        onOpen={openBrand}
                        onEdit={(row) => openEdit('brand', row)}
                        onDelete={(row) => removeCatalog('brand', row)}
                        canEditRow={(row) => mayEditCatalog(access.canEditBrand, row)}
                        canDeleteRow={(row) => mayDeleteCatalog(access.canDeleteBrand, row)}
                        deletingId={deletingId}
                    />
                )
            ) : null}

            {modal === 'category' ? (
                <AddCategoryModal
                    key={draft?.approvalId || draft?._id || 'new-category'}
                    record={draft}
                    onClose={closeModal}
                    onSaved={(saved) => finishCatalogSave('category', saved)}
                />
            ) : null}
            {modal === 'subcategory' ? (
                <AddSubcategoryModal
                    key={draft?.approvalId || draft?._id || 'new-subcategory'}
                    record={draft}
                    categories={categories}
                    loadError={catalogError}
                    canCreateCategory={access.canCreateCategory}
                    onClose={dismissModal}
                    onCreateCategory={() => {
                        setDraft(null);
                        setReturnToSubcategory(true);
                        setModal('category');
                    }}
                    onSaved={(saved) => finishCatalogSave('subcategory', saved)}
                />
            ) : null}
            {modal === 'brand' ? (
                <AddBrandModal
                    key={draft?.approvalId || draft?._id || 'new-brand'}
                    record={draft}
                    onClose={dismissModal}
                    onSaved={(saved) => finishCatalogSave('brand', saved)}
                />
            ) : null}
            <NotificationInboxModal
                isOpen={showNotifications}
                onClose={() => setShowNotifications(false)}
                title="Item notifications"
                subtitle="Approvals waiting for you."
                items={notificationRows}
                emptyMessage="No approvals."
                getItemHref={(item) => {
                    if (item?.kind === 'item') {
                        if (item.itemId) return `/inventory/item-master/${item.itemId}/edit`;
                        const next = new URLSearchParams();
                        next.set('boqWorkOrder', item.workOrderId || '');
                        next.set('boqItem', item.itemKey || '');
                        return `/inventory/item-master/add?${next.toString()}`;
                    }
                    if (item?.kind === 'catalog') {
                        if (item.catalogKind === 'item' && item.id) return `/inventory/item-master/${item.id}/edit?review=1`;
                        return item.path || '';
                    }
                    if (item?.kind === 'purchase') return item.path || '';
                    return '';
                }}
                onItemClick={openApproval}
            />
            {addStockOpen ? (
                <AddStockModal
                    key={reviewEntryId || 'new-bill'}
                    reviewEntryId={reviewEntryId}
                    onClose={() => {
                        setAddStockOpen(false);
                        setReviewEntryId('');
                        if (searchParams.get('addStock') === '1' || searchParams.get('stockEntry')) {
                            const next = new URLSearchParams(searchParams.toString());
                            next.delete('addStock');
                            next.delete('stockEntry');
                            const query = next.toString();
                            router.replace(query ? `/inventory/item-master?${query}` : '/inventory/item-master');
                        }
                    }}
                    onSaved={() => setReloadToken((value) => value + 1)}
                />
            ) : null}
        </div>
    );
}

function catalogEmpty(error, allRows, scopedRows, query, errorLabel, emptyLabel, searchLabel, link) {
    if (error) return errorLabel;
    if (allRows.length === 0) return emptyLabel;
    if (scopedRows.length === 0) return `No matches for ${link?.caption || 'this filter'}.`;
    if (query) return searchLabel;
    return emptyLabel;
}

function descriptionLine(parts) {
    return parts.map((part) => String(part || '').trim()).filter(Boolean).join(', ');
}

function DescriptionCell({ row }) {
    const primary = descriptionLine([row?.subcategoryName, row?.itemName]);
    const secondary = descriptionLine([row?.brandName, row?.modelNumber]);
    const fallback = !primary && !secondary ? String(row?.description || '').trim() : '';
    return (
        <td className="px-2 py-3 text-center align-middle">
            <div className="flex flex-col gap-0.5">
                {primary || fallback ? (
                    <p className="line-clamp-1 break-words text-xs font-normal leading-4 text-slate-500">{primary || fallback}</p>
                ) : null}
                {secondary ? <p className="line-clamp-1 break-words text-xs font-normal leading-4 text-slate-500">{secondary}</p> : null}
            </div>
        </td>
    );
}

function ItemLinkCell({ name, label, onOpen, small = false }) {
    const textClass = small ? 'text-xs font-normal leading-4' : 'text-[calc(13px*var(--erp-ui))] font-normal leading-5';
    const text = <span className={`line-clamp-2 break-words font-normal ${textClass}`}>{name || '—'}</span>;
    if (!onOpen) {
        return <td className={`px-2 py-3 text-center align-middle ${small ? 'text-slate-500' : 'text-slate-600'}`}>{text}</td>;
    }
    return (
        <td className="p-0 text-center align-middle" onClick={(event) => event.stopPropagation()}>
            <button
                type="button"
                onClick={onOpen}
                className={`w-full px-2 py-3 text-center text-blue-700 hover:bg-blue-50 hover:underline ${textClass}`}
                aria-label={`Show items for ${label} ${name || ''}`.trim()}
            >
                {text}
            </button>
        </td>
    );
}

function ItemActionMenu({ editLabel, deleteLabel, deleting, onEdit, onDelete, deleteDisabled = false, deleteTitle = '', align = 'end' }) {
    const [menu, setMenu] = useState(null);
    const locked = Boolean(deleteDisabled);

    useEffect(() => {
        if (!menu) return undefined;
        const dismiss = () => setMenu(null);
        const close = (event) => {
            if (event.target?.closest?.('[data-item-actions]')) return;
            setMenu(null);
        };
        const onKey = (event) => {
            if (event.key === 'Escape') setMenu(null);
        };
        window.addEventListener('mousedown', close);
        window.addEventListener('keydown', onKey);
        window.addEventListener('scroll', dismiss, true);
        return () => {
            window.removeEventListener('mousedown', close);
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('scroll', dismiss, true);
        };
    }, [menu]);

    const openMenu = (event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const width = 144;
        const height = 84;
        const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
        const below = rect.bottom + 4;
        const top = below + height > window.innerHeight ? Math.max(8, rect.top - height - 4) : below;
        setMenu((current) => (current ? null : { top, left }));
    };

    return (
        <div className={`flex ${align === 'start' ? 'justify-start' : 'justify-end'}`} data-item-actions="">
            <button
                type="button"
                aria-label="Actions"
                aria-expanded={Boolean(menu)}
                onClick={openMenu}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
            >
                <MoreVertical size={16} />
            </button>
            {menu && typeof document !== 'undefined' ? createPortal(
                <div
                    data-item-actions=""
                    className="fixed z-[80] w-36 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 text-sm shadow-lg"
                    style={{ top: menu.top, left: menu.left }}
                >
                    {onEdit ? (
                        <button
                            type="button"
                            aria-label={editLabel}
                            onClick={() => {
                                setMenu(null);
                                onEdit();
                            }}
                            className="flex w-full items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-slate-50"
                        >
                            <Pencil size={14} /> Edit
                        </button>
                    ) : null}
                    {onDelete ? (
                        <button
                            type="button"
                            aria-label={deleteLabel}
                            disabled={deleting || locked}
                            title={locked ? (deleteTitle || STOCK_DELETE_TITLE) : (deleting ? 'Deleting...' : 'Delete')}
                            onClick={() => {
                                if (deleting || locked) return;
                                setMenu(null);
                                onDelete();
                            }}
                            className="flex w-full items-center gap-2 px-3 py-2 text-left text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            <Trash2 size={14} /> {deleting ? 'Deleting...' : 'Delete'}
                        </button>
                    ) : null}
                </div>,
                document.body,
            ) : null}
        </div>
    );
}

function BrandViewSwitch({ value, onChange }) {
    const options = [
        { id: 'thumbnail', label: 'Thumbnail view', icon: LayoutGrid },
        { id: 'list', label: 'List view', icon: List },
    ];
    return (
        <div role="tablist" aria-label="Brand layout" className="flex h-9 shrink-0 items-center rounded-lg border border-[#E2E8F0] bg-white p-0.5">
            {options.map((option) => {
                const Icon = option.icon;
                const selected = value === option.id;
                return (
                    <button
                        key={option.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => onChange(option.id)}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium ${selected ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}
                    >
                        <Icon size={14} />
                        {option.label}
                    </button>
                );
            })}
        </div>
    );
}

function BrandThumbnailGrid({ rows, loading, empty, images, imagesLoading, page, pageSize, onPageChange, onPageSizeChange, onOpen, openNoun = 'items', onEdit = null, onDelete = null, canEditRow = null, canDeleteRow = null, deletingId = '' }) {
    const limit = thumbPageLimit(pageSize);
    const range = pageWindow(rows.length, page, limit);
    const pageRows = slicePage(rows, range.currentPage, limit);
    return (
        <>
            {loading ? (
                <p className="py-8 text-center text-sm text-slate-400">Loading...</p>
            ) : rows.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-400">{empty}</p>
            ) : (
                <div className="grid grid-cols-12 gap-3">
                    {pageRows.map((row) => {
                        const image = brandImageSrc(images[String(row._id)]);
                        const name = row.name || 'Brand';
                        return (
                            <div key={row._id} className="relative min-w-0">
                                <button
                                    type="button"
                                    title={name}
                                    aria-label={row.approvalStatus === 'pending' ? `Review ${name}` : `Show ${openNoun} for ${name}`}
                                    onClick={() => onOpen(row)}
                                    className={`flex aspect-square w-full min-w-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-[#E6EDF5] shadow-sm transition hover:border-blue-300 hover:shadow focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${image ? 'bg-white p-2' : 'bg-[#F8FAFC]'}`}
                                >
                                    {image ? (
                                        <img src={image} alt="" className="h-full w-full object-contain" />
                                    ) : imagesLoading ? (
                                        <span className="h-8 w-8 animate-pulse rounded-md bg-slate-200" />
                                    ) : (
                                        <span className="px-1 text-center text-sm font-semibold text-slate-400">{brandInitials(row.name)}</span>
                                    )}
                                </button>
                                {row.approvalStatus === 'pending' ? (
                                    <span className="absolute left-1 top-1 rounded-full bg-amber-50 px-1.5 py-0.5 text-[calc(10px*var(--erp-ui))] font-semibold text-amber-700">Pending</span>
                                ) : null}
                                {row.approvalStatus === 'pending' && ((canEditRow && canEditRow(row)) || (canDeleteRow && canDeleteRow(row))) ? (
                                    <span className="mt-1 flex justify-center gap-2 text-[calc(11px*var(--erp-ui))] font-semibold">
                                        {canEditRow && canEditRow(row) && onEdit ? (
                                            <button type="button" className="text-blue-700" onClick={() => onEdit(row)}>Edit</button>
                                        ) : null}
                                        {canDeleteRow && canDeleteRow(row) && onDelete ? (
                                            <button type="button" className="text-rose-700" disabled={String(deletingId) === String(row._id)} onClick={() => onDelete(row)}>Delete</button>
                                        ) : null}
                                    </span>
                                ) : null}
                            </div>
                        );
                    })}
                </div>
            )}
            <ListPager
                from={range.from}
                to={range.to}
                total={rows.length}
                noun="brands"
                page={range.currentPage}
                pages={range.pageCount}
                pageSize={pageSize}
                onPageChange={onPageChange}
                onPageSizeChange={onPageSizeChange}
            />
        </>
    );
}

function CatalogImage({ src, pending, name }) {
    return (
        <span className="inline-flex h-10 w-10 items-center justify-center overflow-hidden rounded-lg border border-[#E6EDF5] bg-[#F8FAFC]">
            {src ? (
                <img src={src} alt="" className="h-full w-full object-contain" />
            ) : pending ? (
                <span className="h-4 w-4 animate-pulse rounded bg-slate-200" />
            ) : (
                <span className="text-[calc(10px*var(--erp-ui))] font-semibold text-slate-400">{brandInitials(name)}</span>
            )}
        </span>
    );
}

function CatalogTable({ noun, rows, loading, empty, columns, onOpen, onRow = null, onEdit, onDelete, canEditRow = null, canDeleteRow = null, deleteLocked = null, deletingId, page, pageSize, onPageChange, onPageSizeChange, serial = false, images = null, imagesLoading = false }) {
    const showActions = Boolean(onEdit || onDelete);
    const showImage = images != null;
    const columnCount = columns.length + (showActions ? 1 : 0) + (serial ? 1 : 0) + (showImage ? 1 : 0);
    const sort = useColumnSort('stockAmount', 'desc');
    const valueOf = (row, key) => {
        const column = columns.find((item) => item.key === key);
        if (column?.count || column?.money) return countOf(row[key]);
        return row[key] ?? '';
    };
    const sortedRows = sortRowsByColumn(rows, sort.sortKey, sort.sortDir, valueOf);
    const range = pageWindow(sortedRows.length, page, pageSize);
    const pageRows = slicePage(sortedRows, range.currentPage, pageSize);
    const headCell = 'h-12 rounded-lg bg-[#F8FAFC] px-2 text-center align-middle font-medium';
    const columnWidth = `${100 / columnCount}%`;
    return (
        <>
            <div className="overflow-x-auto">
                <table className="w-full table-fixed border-separate border-spacing-x-3 border-spacing-y-0 text-left" style={{ minWidth: `${columnCount * 132}px` }}>
                    <colgroup>
                        {Array.from({ length: columnCount }, (_, index) => (
                            <col key={index} style={{ width: columnWidth }} />
                        ))}
                    </colgroup>
                    <thead>
                        <tr className="text-[calc(11px*var(--erp-ui))] uppercase tracking-wide text-slate-400">
                            {serial ? <th className={headCell}>Sl No</th> : null}
                            {showImage ? <th className={headCell}>Image</th> : null}
                            {columns.map((column) => (
                                <SortHeading
                                    key={column.key}
                                    label={column.label}
                                    columnKey={column.key}
                                    sortKey={sort.sortKey}
                                    sortDir={sort.sortDir}
                                    onSort={sort.onSort}
                                    className={headCell}
                                    align="center"
                                />
                            ))}
                            {showActions ? <th className={headCell}>Actions</th> : null}
                        </tr>
                    </thead>
                    <tbody>
                        {loading ? (
                            <tr><td colSpan={columnCount} className="px-4 py-8 text-center text-sm text-slate-400">Loading...</td></tr>
                        ) : rows.length === 0 ? (
                            <tr><td colSpan={columnCount} className="px-4 py-8 text-center text-sm text-slate-400">{empty}</td></tr>
                        ) : pageRows.map((row, index) => (
                            <tr
                                key={row._id}
                                className={`text-[calc(13px*var(--erp-ui))] font-normal leading-5 text-slate-600 ${onRow ? 'cursor-pointer hover:bg-slate-50' : ''}`}
                                onClick={onRow ? () => onRow(row) : undefined}
                            >
                                {serial ? (
                                    <td className="border-b border-slate-100 px-4 py-3 tabular-nums text-slate-500">{range.from + index}</td>
                                ) : null}
                                {showImage ? (
                                    <td className="border-b border-slate-100 px-4 py-2">
                                        <CatalogImage
                                            src={brandImageSrc(images[String(row._id)])}
                                            pending={imagesLoading && !Object.prototype.hasOwnProperty.call(images, String(row._id))}
                                            name={row.name}
                                        />
                                    </td>
                                ) : null}
                                {columns.map((column) => {
                                    if (column.money) {
                                        return (
                                            <td key={column.key} className="whitespace-nowrap border-b border-slate-100 px-2 py-3 text-center tabular-nums text-slate-700">
                                                {formatAmount(row[column.key])}
                                            </td>
                                        );
                                    }
                                    if (!column.count) {
                                        const value = column.key && column.key !== 'name' ? (row[column.key] || '—') : row.name;
                                        const badge = column.badge || column.key === 'approvalLabel';
                                        return (
                                            <td key={column.key} className="whitespace-normal break-words border-b border-slate-100 px-2 py-3 text-center" title={String(value || '')}>
                                                {badge ? (
                                                    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${statusBadgeClass(value === '—' ? 'Active' : value)}`}>
                                                        {value === '—' ? 'Active' : value}
                                                    </span>
                                                ) : value}
                                            </td>
                                        );
                                    }
                                    const value = countOf(row[column.key]);
                                    const action = `Show ${column.label} for ${row.name || 'this row'}`;
                                    return (
                                        <td key={column.key} className="border-b border-slate-100 p-0 text-center">
                                            <button
                                                type="button"
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    onOpen(column.key, row);
                                                }}
                                                className="w-full px-2 py-3 text-center text-[calc(13px*var(--erp-ui))] font-normal tabular-nums text-blue-700 hover:bg-blue-50 hover:underline"
                                                aria-label={action}
                                                title={action}
                                            >
                                                {value}
                                            </button>
                                        </td>
                                    );
                                })}
                                {showActions ? (
                                    <td className="whitespace-nowrap border-b border-slate-100 px-4 py-3" onClick={(event) => event.stopPropagation()}>
                                        <ItemActionMenu
                                            align="start"
                                            deleting={String(deletingId) === String(row._id)}
                                            editLabel={`Edit ${row.name || noun}`}
                                            deleteLabel={`Delete ${row.name || noun}`}
                                            onEdit={onEdit && (!canEditRow || canEditRow(row)) ? () => onEdit(row) : null}
                                            onDelete={onDelete && (!canDeleteRow || canDeleteRow(row)) ? () => onDelete(row) : null}
                                            deleteDisabled={Boolean(deleteLocked && deleteLocked(row))}
                                            deleteTitle={STOCK_DELETE_TITLE}
                                        />
                                    </td>
                                ) : null}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <ListPager
                from={range.from}
                to={range.to}
                total={rows.length}
                noun={noun}
                page={range.currentPage}
                pages={range.pageCount}
                pageSize={pageSize}
                onPageChange={onPageChange}
                onPageSizeChange={onPageSizeChange}
            />
        </>
    );
}

function ListPager({ from, to, total, noun, page, pages, pageSize, onPageChange, onPageSizeChange }) {
    return (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-500">
            <p>Showing {from} to {to} of {total} {noun}</p>
            <div className="flex flex-wrap items-center gap-3">
                <PageSizeSelect value={pageSize} onChange={onPageSizeChange} />
                <div className="flex items-center gap-1">
                    <PagerButton label="<" disabled={page <= 1} onClick={() => onPageChange(page - 1)} />
                    {pageNumbers(page, pages).map((value, index, list) => (
                        <span key={value} className="flex items-center">
                            {index > 0 && value - list[index - 1] > 1 ? <span className="px-1">...</span> : null}
                            <button
                                type="button"
                                onClick={() => onPageChange(value)}
                                className={`h-8 min-w-8 rounded-lg px-2 ${value === page ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                            >
                                {value}
                            </button>
                        </span>
                    ))}
                    <PagerButton label=">" disabled={page >= pages} onClick={() => onPageChange(page + 1)} />
                </div>
            </div>
        </div>
    );
}

function filterOptions(rows) {
    return [
        { value: '', label: 'All' },
        ...rows.map((row) => ({ value: String(row._id), label: row.name || '' })),
    ];
}

function Filter({ label, value, onChange, options }) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [active, setActive] = useState(0);
    const [menu, setMenu] = useState(null);
    const rootRef = useRef(null);
    const menuRef = useRef(null);
    const listRef = useRef(null);
    const searchRef = useRef(null);
    const optionsRef = useRef(options);
    const valueRef = useRef(value);
    const focusedRef = useRef(false);
    optionsRef.current = options;
    valueRef.current = value;
    const selected = options.find((option) => option.value === String(value ?? ''));
    const selectedLabel = selected?.label || 'All';
    const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase();
        if (!needle) return options;
        return options.filter((option) => option.label.toLowerCase().includes(needle));
    }, [options, query]);

    const place = useCallback(() => {
        const rect = rootRef.current?.querySelector('button')?.getBoundingClientRect();
        if (!rect) return;
        const width = Math.max(rect.width, 220);
        const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
        const openUp = window.innerHeight - rect.bottom < 280 && rect.top > 280;
        const top = openUp ? rect.top - 4 : rect.bottom + 4;
        setMenu((current) => {
            if (current && current.top === top && current.left === left && current.width === width && current.openUp === openUp) return current;
            return { top, left, width, openUp };
        });
    }, []);

    useEffect(() => {
        if (!open) return undefined;
        place();
        const onPointerDown = (event) => {
            if (rootRef.current?.contains(event.target)) return;
            if (menuRef.current?.contains(event.target)) return;
            setOpen(false);
            setQuery('');
        };
        window.addEventListener('resize', place);
        window.addEventListener('scroll', place, true);
        document.addEventListener('mousedown', onPointerDown);
        return () => {
            window.removeEventListener('resize', place);
            window.removeEventListener('scroll', place, true);
            document.removeEventListener('mousedown', onPointerDown);
        };
    }, [open, place]);

    useEffect(() => {
        if (!open) return;
        const index = optionsRef.current.findIndex((option) => option.value === String(valueRef.current ?? ''));
        setActive(index >= 0 ? index : 0);
    }, [open]);

    useEffect(() => {
        if (!open) {
            focusedRef.current = false;
            return undefined;
        }
        if (!menu || focusedRef.current) return undefined;
        const frame = window.requestAnimationFrame(() => {
            searchRef.current?.focus();
            focusedRef.current = true;
        });
        return () => window.cancelAnimationFrame(frame);
    }, [open, menu]);

    useEffect(() => {
        setActive(0);
    }, [query]);

    useEffect(() => {
        if (!open) return;
        const list = listRef.current;
        const node = list?.querySelector('[data-active="true"]');
        if (!list || !node) return;
        const top = node.offsetTop;
        const bottom = top + node.offsetHeight;
        if (top < list.scrollTop) list.scrollTop = top;
        else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    }, [active, open, query, menu]);

    function close() {
        setOpen(false);
        setQuery('');
    }

    function choose(next) {
        onChange(next);
        close();
    }

    const menuNode = open && menu ? createPortal(
        <div
            ref={menuRef}
            className="fixed z-[80] overflow-hidden rounded-lg border border-[#E2E8F0] bg-white shadow-lg"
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
                        ref={searchRef}
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Search"
                        aria-label={`Search ${label}`}
                        className="h-9 w-full rounded-md border border-[#E2E8F0] bg-white pl-8 pr-3 text-sm text-slate-800 outline-none focus:border-blue-500"
                        onKeyDown={(event) => {
                            if (event.key === 'Escape') {
                                event.preventDefault();
                                event.stopPropagation();
                                close();
                                return;
                            }
                            if (event.key === 'ArrowDown') {
                                event.preventDefault();
                                setActive((current) => Math.min(current + 1, Math.max(filtered.length - 1, 0)));
                                return;
                            }
                            if (event.key === 'ArrowUp') {
                                event.preventDefault();
                                setActive((current) => Math.max(current - 1, 0));
                                return;
                            }
                            if (event.key === 'Enter') {
                                event.preventDefault();
                                const option = filtered[active];
                                if (option) choose(option.value);
                            }
                        }}
                    />
                </label>
            </div>
            <ul ref={listRef} role="listbox" aria-label={label} className="max-h-60 overflow-y-auto py-1">
                {filtered.length === 0 ? (
                    <li className="px-3 py-2 text-sm text-slate-400">No matches.</li>
                ) : filtered.map((option, index) => {
                    const picked = option.value === String(value ?? '');
                    const highlighted = index === active;
                    return (
                        <li key={`${option.value}:${option.label}`}>
                            <button
                                type="button"
                                role="option"
                                aria-selected={picked}
                                data-active={highlighted ? 'true' : 'false'}
                                onMouseEnter={() => setActive(index)}
                                onClick={() => choose(option.value)}
                                className={`block w-full truncate px-3 py-2 text-left text-sm ${highlighted ? 'bg-slate-200 font-medium text-slate-900' : picked ? 'bg-slate-100 font-medium text-slate-900' : 'text-slate-700 hover:bg-slate-100'}`}
                            >
                                {option.label}
                            </button>
                        </li>
                    );
                })}
            </ul>
        </div>,
        document.body,
    ) : null;

    return (
        <div ref={rootRef} className="relative">
            <span className="mb-1 block whitespace-nowrap text-xs font-medium text-slate-500">{label}</span>
            <button
                type="button"
                aria-label={label}
                aria-haspopup="listbox"
                aria-expanded={open}
                onClick={() => (open ? close() : setOpen(true))}
                onKeyDown={(event) => {
                    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setOpen(true);
                    }
                }}
                className={`${fieldClass} flex items-center justify-between gap-2 text-left ${open ? 'border-blue-500' : ''}`}
            >
                <span className="min-w-0 truncate text-slate-800">{selectedLabel}</span>
                <ChevronDown size={16} className={`shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
            </button>
            {menuNode}
        </div>
    );
}

function PagerButton({ label, disabled, onClick }) {
    return (
        <button type="button" disabled={disabled} onClick={onClick} className="h-8 w-8 rounded-lg text-slate-500 disabled:opacity-40">
            {label}
        </button>
    );
}
