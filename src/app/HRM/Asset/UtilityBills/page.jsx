'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import Navbar from '@/components/Navbar';
import ListTableRowLink from '@/components/ListTableRowLink';
import EmployeeNameLink from '@/components/EmployeeNameLink';
import { Bell, ChevronDown, Pencil, Plus, Search, Trash2, UserPlus, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import AddUtilityModal, { UTILITY_TOGGLE_FIELDS } from './components/AddUtilityModal';
import CreateUtilityEntryModal from './components/CreateUtilityEntryModal';
import AssignUtilityEntryModal from './components/AssignUtilityEntryModal';
import AddBillModal from './components/AddBillModal';
import UtilityBillReviewModal from './components/UtilityBillReviewModal';
import UtilityStatusChangeReviewModal from './components/UtilityStatusChangeReviewModal';
import UtilityTypeOverviewCard from './components/UtilityTypeOverviewCard';
import UtilityBillPendingCard from './components/UtilityBillPendingCard';
import FieldViewModal from './components/FieldViewModal';
import UtilityBillSummaryTable from './components/UtilityBillSummaryTable';
import PendingAssetRequestsModal from '../components/PendingAssetRequestsModal';
import axiosInstance from '@/utils/axios';
import { fetchAssetPendingInbox } from '@/utils/pendingInboxFetch';
import { collapseSimBillPaymentReminders } from '@/utils/assetInboxScope';
import { ASSET_PENDING_INBOX_CHANGED } from '../utils/assetPendingInboxCount';
import { useToast } from '@/hooks/use-toast';
import { invalidateAssetPendingInbox } from '../utils/assetPendingInboxCount';
import { isAdmin } from '@/utils/permissions';
import {
    clearUtilityBillDraft,
    entryLifecycleStatus,
    isEntryActive,
    loadJsonArray,
    normalizePaymentDay,
    normalizeUtilityEntries,
    normalizeUtilityEntry,
    normalizeUtilityFields,
    UTILITIES_STORAGE_KEY,
    UTILITY_ENTRIES_STORAGE_KEY,
    UTILITY_LOCAL_MIGRATED_KEY,
    UTILITY_PROVIDERS_STORAGE_KEY,
    UTILITY_TYPES_STORAGE_KEY,
} from './utils/utilityBillsStorage';
import {
    createUtilityEntryApi,
    deleteUtilityConfig,
    deleteUtilityEntryApi,
    fetchUtilityConfigs,
    fetchUtilityEntries,
    fetchUtilityEntry,
    fetchUtilityOverviewBills,
    saveUtilityConfig,
    updateUtilityEntryApi,
    addUtilityTypeNameApi,
    addUtilityProviderApi,
    removeUtilityTypeNameApi,
} from './utils/utilityBillsApi';
import { openUtilityAttachment } from './utils/openUtilityAttachment';
import {
    buildMonthWiseAmountQty,
    buildPendingBillOverview,
    buildTypeOverviewCards,
    ALL_MONTHS,
    currentPeriod,
    utilityBillYears,
} from './utils/utilityOverviewStats';
import { buildUtilityTypeMonthSummaryRows } from './utils/utilityBillSummary';
import { clearModuleNotificationFeedsCache } from '@/utils/moduleNotifications';

const CELL_MAX_LEN = 42;
const LONG_TEXT_KEYS = new Set(['planDetails', 'location', 'paymentDetails']);

/** Match Fine / Loan primary & secondary action buttons. */
const ERP_PRIMARY_BTN =
    'bg-teal-500 hover:bg-teal-600 text-white px-3 sm:px-6 py-1.5 sm:py-2 rounded-lg font-medium flex items-center gap-1.5 sm:gap-2 transition-colors shadow-sm text-xs sm:text-sm whitespace-nowrap';
const ERP_SECONDARY_BTN =
    'bg-white hover:bg-teal-50 text-teal-700 border border-teal-200 px-3 sm:px-6 py-1.5 sm:py-2 rounded-lg font-medium flex items-center gap-1.5 sm:gap-2 transition-colors shadow-sm text-xs sm:text-sm whitespace-nowrap';

function normalizeUtilities(list) {
    return (Array.isArray(list) ? list : []).map((u) => ({
        ...u,
        id: String(u.id || u._id || ''),
        status: entryLifecycleStatus(u),
        fields: normalizeUtilityFields(u.fields || {}),
    }));
}

/** One-time push of legacy localStorage utility data into the DB. */
async function migrateLocalUtilityDataIfNeeded() {
    try {
        if (typeof window === 'undefined') return;
        if (localStorage.getItem(UTILITY_LOCAL_MIGRATED_KEY) === '1') return;

        const localConfigs = loadJsonArray(UTILITIES_STORAGE_KEY);
        const localEntries = loadJsonArray(UTILITY_ENTRIES_STORAGE_KEY);
        const localTypes = loadJsonArray(UTILITY_TYPES_STORAGE_KEY);
        const localProviders = loadJsonArray(UTILITY_PROVIDERS_STORAGE_KEY);

        const hasLocalData =
            localConfigs.length > 0 ||
            localEntries.length > 0 ||
            localTypes.length > 0 ||
            localProviders.length > 0;

        if (!hasLocalData) {
            localStorage.setItem(UTILITY_LOCAL_MIGRATED_KEY, '1');
            return;
        }

        for (const name of localTypes) {
            const n = String(name || '').trim();
            if (n) {
                try {
                    await addUtilityTypeNameApi(n);
                } catch {
                    /* ignore duplicates / permission */
                }
            }
        }
        for (const name of localProviders) {
            const n = String(name || '').trim();
            if (n) {
                try {
                    await addUtilityProviderApi(n);
                } catch {
                    /* ignore */
                }
            }
        }
        for (const cfg of localConfigs) {
            if (!cfg?.type) continue;
            try {
                await saveUtilityConfig({
                    type: cfg.type,
                    fields: normalizeUtilityFields(cfg.fields || {}),
                    attachment: cfg.attachment || null,
                    status: entryLifecycleStatus(cfg),
                });
            } catch {
                /* ignore */
            }
        }
        for (const entry of localEntries) {
            if (!entry?.type) continue;
            try {
                let saved = null;
                try {
                    saved = await createUtilityEntryApi(
                        {
                            id: entry.id ? String(entry.id) : undefined,
                            type: entry.type,
                            values: normalizePaymentDay(entry.values || {}),
                        },
                        { skipToast: true },
                    );
                } catch (err) {
                    // Already migrated on a prior attempt — reuse existing row.
                    const status = err?.response?.status;
                    const msg = String(err?.message || err?.response?.data?.message || '');
                    if (status === 409 || /already exists/i.test(msg)) {
                        saved =
                            err?.entry ||
                            err?.response?.data?.entry ||
                            (entry.id ? { id: String(entry.id) } : null);
                    } else {
                        continue;
                    }
                }
                if (!saved?.id) continue;
                const patch = {};
                if (entry.status) patch.status = entryLifecycleStatus(entry);
                if (entry.assignedTo) {
                    patch.assignedTo = entry.assignedTo;
                    patch.assignedToType = entry.assignedToType || 'Employee';
                    patch.assignedToId = entry.assignedToId || '';
                    patch.assignedAt = entry.assignedAt || new Date().toISOString();
                }
                if (Object.keys(patch).length) {
                    try {
                        await updateUtilityEntryApi(saved.id, patch);
                    } catch {
                        /* ignore */
                    }
                }
            } catch {
                /* ignore */
            }
        }

        localStorage.setItem(UTILITY_LOCAL_MIGRATED_KEY, '1');
        localStorage.removeItem(UTILITIES_STORAGE_KEY);
        localStorage.removeItem(UTILITY_ENTRIES_STORAGE_KEY);
        localStorage.removeItem(UTILITY_TYPES_STORAGE_KEY);
        localStorage.removeItem(UTILITY_PROVIDERS_STORAGE_KEY);
    } catch {
        /* ignore migration errors — page still loads from DB */
    }
}

function entryStatusBadgeClass(status) {
    return entryLifecycleStatus({ status }) === 'Active'
        ? 'bg-teal-50 text-teal-700 border-teal-200'
        : 'bg-gray-100 text-gray-500 border-gray-200';
}

function formatCellValue(key, values) {
    const v = values || {};
    if (key === 'contractPeriod') {
        const start = v.contractStart || '—';
        const end = v.contractEnd || '—';
        return `${start} → ${end}`;
    }
    if (key === 'monthlyRental') {
        if (v.monthlyRental === '' || v.monthlyRental == null) return '—';
        const n = Number(v.monthlyRental);
        return Number.isFinite(n) ? `${n.toLocaleString('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED` : String(v.monthlyRental);
    }
    if (key === 'paymentDate' || key === 'paymentDay') {
        const rawRental = v.monthlyRental;
        const rental = Number(rawRental);
        if (rawRental !== '' && rawRental != null && Number.isFinite(rental) && rental === 0) {
            return 'Not Applicable';
        }
        const n = Number(v.paymentDay ?? v.paymentDate);
        if (Number.isInteger(n) && n >= 1 && n <= 31) return `Day ${n} every month`;
        return '—';
    }
    if (key === 'assignment') return null;
    if (key === 'attachment') {
        const file = v.attachment;
        if (file && typeof file === 'object' && file.name) return String(file.name);
        return '—';
    }
    return v[key] || '—';
}

/** True when contract end date is before today (expired). */
function isContractPeriodExpired(values) {
    const end = String(values?.contractEnd || '').trim();
    if (!end) return false;
    const endDate = new Date(end);
    if (Number.isNaN(endDate.getTime())) return false;
    const endDay = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate()).getTime();
    const today = new Date();
    const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    return endDay < todayStart;
}

function isLongCellValue(key, text) {
    const t = String(text ?? '');
    if (LONG_TEXT_KEYS.has(key)) return t.length > 28 || t.includes('\n');
    return t.length > CELL_MAX_LEN || t.includes('\n');
}

function truncateCellText(text) {
    const t = String(text ?? '—').replace(/\s+/g, ' ').trim();
    if (t.length <= CELL_MAX_LEN) return t;
    return `${t.slice(0, CELL_MAX_LEN - 1)}…`;
}

function utilityColumnSortType(key) {
    if (key === 'monthlyRental' || key === 'paymentDate' || key === 'paymentDay') return 'number';
    if (key === 'contractPeriod') return 'date';
    return 'text';
}

function utilityEntrySortValue(entry, key) {
    const values = entry?.values || {};
    switch (key) {
        case 'provider':
            return String(values.provider || '').trim();
        case 'contractPeriod': {
            const raw = values.contractEnd || values.contractStart || null;
            if (!raw) return null;
            const t = new Date(raw).getTime();
            return Number.isFinite(t) ? t : null;
        }
        case 'monthlyRental': {
            const n = Number(values.monthlyRental);
            return Number.isFinite(n) ? n : null;
        }
        case 'planDetails':
            return String(values.planDetails || '').trim();
        case 'paymentDate':
        case 'paymentDay': {
            const n = Number(values.paymentDay ?? values.paymentDate);
            return Number.isInteger(n) && n >= 1 && n <= 31 ? n : null;
        }
        case 'location':
            return String(values.location || '').trim();
        case 'accountNumber':
            return String(values.accountNumber || values.accountNo || entry?.accountNo || '').trim();
        case 'attachment': {
            const file = values.attachment;
            return file && typeof file === 'object' && file.name ? String(file.name) : '';
        }
        case 'status':
            return String(entryLifecycleStatus(entry) || entry?.status || '').trim();
        case 'assignment':
            return String(entry?.assignedTo || '').trim();
        default:
            return String(values[key] || '').trim();
    }
}

function compareUtilityEntrySortValues(a, b, key, type, direction) {
    const dir = direction === 'desc' ? -1 : 1;
    const av = utilityEntrySortValue(a, key);
    const bv = utilityEntrySortValue(b, key);
    const aEmpty = av == null || av === '';
    const bEmpty = bv == null || bv === '';
    if (aEmpty && bEmpty) return 0;
    if (aEmpty) return 1;
    if (bEmpty) return -1;

    if (type === 'number' || type === 'date') {
        return (Number(av) - Number(bv)) * dir;
    }

    return (
        String(av).localeCompare(String(bv), undefined, {
            numeric: true,
            sensitivity: 'base',
        }) * dir
    );
}

/**
 * Utility Bills list — header cards + type tabs for each created utility.
 */
function countUtilityBillPending(items = []) {
    const rows = (Array.isArray(items) ? items : []).filter((row) => {
        const t = String(row?.requestType || row?.type || '').trim();
        return (
            t === 'Utility Bill Payment' ||
            t === 'Utility Bill Payment Reminder' ||
            t === 'Utility Entry Status Change'
        );
    });
    return collapseSimBillPaymentReminders(rows).length;
}

function UtilityBillsPageContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const { toast } = useToast();
    const canAdminDelete = isAdmin();
    const [addModalOpen, setAddModalOpen] = useState(false);
    const [editingUtility, setEditingUtility] = useState(null);
    const [createEntryOpen, setCreateEntryOpen] = useState(false);
    const [editingEntry, setEditingEntry] = useState(null);
    const [assignEntry, setAssignEntry] = useState(null);
    const [manageMenuEntryId, setManageMenuEntryId] = useState(null);
    const [addBillsOpen, setAddBillsOpen] = useState(false);
    const [savingBill, setSavingBill] = useState(false);
    const [reviewBatchId, setReviewBatchId] = useState('');
    const [statusChangeReviewId, setStatusChangeReviewId] = useState('');
    const [viewFieldModal, setViewFieldModal] = useState(null);
    const [pendingInboxModalOpen, setPendingInboxModalOpen] = useState(false);
    const [pendingInboxCount, setPendingInboxCount] = useState(0);
    const [utilities, setUtilities] = useState([]);
    const [entries, setEntries] = useState([]);
    const [activeTypeTab, setActiveTypeTab] = useState('');
    /** Sub-tabs under type tabs: Summary | Active | Deactivated */
    const [listStatusTab, setListStatusTab] = useState('summary');
    /** Search within the active utility type tab rows. */
    const [tabSearchQuery, setTabSearchQuery] = useState('');
    const [sortKey, setSortKey] = useState('provider');
    const [sortDirection, setSortDirection] = useState('asc');
    /** Bills across every utility type — powers the overview amounts. */
    const [allTypeBills, setAllTypeBills] = useState([]);
    const [pageReady, setPageReady] = useState(false);
    const [overviewMonth, setOverviewMonth] = useState(() => currentPeriod().month);
    const [overviewYear, setOverviewYear] = useState(() => currentPeriod().year);

    useEffect(() => {
        const batchId = String(searchParams?.get('batchId') || '').trim();
        const statusChangeId = String(searchParams?.get('statusChangeId') || '').trim();
        const review = String(searchParams?.get('review') || '') === '1';
        if (statusChangeId && review) {
            setStatusChangeReviewId(statusChangeId);
        }
        if (!batchId) return;
        // Group / bulk approval from notification → open review modal (HR / Accounts / creator buttons).
        setReviewBatchId(batchId);
    }, [searchParams]);

    const loadOverviewBills = useCallback(async () => {
        try {
            const bills = await fetchUtilityOverviewBills();
            setAllTypeBills(Array.isArray(bills) ? bills : []);
        } catch {
            setAllTypeBills([]);
        }
    }, []);

    const reloadUtilitiesAndEntries = useCallback(async () => {
        const billsPromise = loadOverviewBills();
        try {
            await migrateLocalUtilityDataIfNeeded();
            const [configs, entryList] = await Promise.all([
                fetchUtilityConfigs(),
                fetchUtilityEntries(),
            ]);
            const loaded = normalizeUtilities(configs);
            const loadedEntries = normalizeUtilityEntries(entryList);
            setUtilities(loaded);
            setEntries(loadedEntries);
            if (loaded.length > 0) {
                setActiveTypeTab((prev) =>
                    prev && loaded.some((u) => u.type === prev) ? prev : loaded[0].type,
                );
            }
        } catch (err) {
            toast({
                variant: 'destructive',
                title: 'Could not load utilities',
                description: err?.response?.data?.message || 'Please refresh and try again.',
            });
            setUtilities([]);
            setEntries([]);
        } finally {
            setPageReady(true);
        }
        await billsPromise;
    }, [loadOverviewBills, toast]);

    useEffect(() => {
        reloadUtilitiesAndEntries();
    }, [reloadUtilitiesAndEntries]);

    useEffect(() => {
        const refreshBills = () => {
            if (document.visibilityState === 'visible') loadOverviewBills();
        };
        window.addEventListener('focus', refreshBills);
        document.addEventListener('visibilitychange', refreshBills);
        return () => {
            window.removeEventListener('focus', refreshBills);
            document.removeEventListener('visibilitychange', refreshBills);
        };
    }, [loadOverviewBills]);

    const fetchPendingInboxCount = useCallback(async ({ force = false } = {}) => {
        try {
            const items = await fetchAssetPendingInbox(axiosInstance, {
                inboxScope: 'tools',
                skipSync: !force,
                skipToast: true,
                force,
            });
            setPendingInboxCount(countUtilityBillPending(items));
        } catch {
            setPendingInboxCount(0);
        }
    }, []);

    useEffect(() => {
        const startId = window.setTimeout(() => fetchPendingInboxCount(), 400);
        const intervalId = setInterval(() => fetchPendingInboxCount(), 5 * 60 * 1000);
        const onInboxChanged = () => fetchPendingInboxCount({ force: true });
        window.addEventListener(ASSET_PENDING_INBOX_CHANGED, onInboxChanged);
        return () => {
            window.clearTimeout(startId);
            clearInterval(intervalId);
            window.removeEventListener(ASSET_PENDING_INBOX_CHANGED, onInboxChanged);
        };
    }, [fetchPendingInboxCount]);

    const typeTabs = useMemo(() => {
        const map = new Map();
        utilities.forEach((u) => {
            if (!u?.type) return;
            map.set(u.type, u);
        });
        return Array.from(map.values());
    }, [utilities]);

    useEffect(() => {
        if (typeTabs.length === 0) {
            setActiveTypeTab('');
            return;
        }
        if (!typeTabs.some((t) => t.type === activeTypeTab)) {
            setActiveTypeTab(typeTabs[0].type);
        }
    }, [typeTabs, activeTypeTab]);

    const activeUtility = useMemo(
        () => typeTabs.find((t) => t.type === activeTypeTab) || null,
        [typeTabs, activeTypeTab],
    );

    const activeEntries = useMemo(
        () => entries.filter((e) => e.type === activeTypeTab),
        [entries, activeTypeTab],
    );

    const statusFilteredEntries = useMemo(() => {
        if (listStatusTab === 'deactivated') {
            return activeEntries.filter((e) => !isEntryActive(e));
        }
        return activeEntries.filter((e) => isEntryActive(e));
    }, [activeEntries, listStatusTab]);

    const activeStatusCount = useMemo(
        () => activeEntries.filter((e) => isEntryActive(e)).length,
        [activeEntries],
    );

    const deactivatedStatusCount = useMemo(
        () => activeEntries.filter((e) => !isEntryActive(e)).length,
        [activeEntries],
    );

    const summaryRows = useMemo(
        () =>
            buildUtilityTypeMonthSummaryRows({
                entries,
                bills: allTypeBills,
                utilityType: activeTypeTab,
                // Summary lists all months — ignore Utility Overview header month/year filters.
                year: null,
                month: ALL_MONTHS,
            }),
        [entries, allTypeBills, activeTypeTab],
    );

    const tableColumns = useMemo(() => {
        if (!activeUtility?.fields) return [];
        const cols = UTILITY_TOGGLE_FIELDS.filter(
            (f) => activeUtility.fields[f.key] === 'yes' && f.key !== 'assignment',
        );
        if (activeUtility.fields.attachment === 'yes') {
            cols.push({ key: 'attachment', label: 'Attachment' });
        }
        return cols;
    }, [activeUtility]);

    const activeUtilityType = activeUtility?.type || '';

    useEffect(() => {
        if (!activeUtilityType) return;
        const fields = activeUtility?.fields || {};
        const cols = UTILITY_TOGGLE_FIELDS.filter(
            (f) => fields[f.key] === 'yes' && f.key !== 'assignment',
        );
        setSortKey(cols[0]?.key || 'status');
        setSortDirection('asc');
    }, [activeUtilityType]);

    const displayedEntries = useMemo(() => {
        const q = String(tabSearchQuery || '').trim().toLowerCase();
        const filtered = !q
            ? statusFilteredEntries
            : statusFilteredEntries.filter((entry) => {
                  const values = entry?.values || {};
                  const assignedName =
                      entry?.assignedToType === 'company'
                          ? entry?.assignedCompanyName || entry?.assignedCompany?.name || ''
                          : entry?.assignedEmployeeName ||
                            [entry?.assignedEmployee?.firstName, entry?.assignedEmployee?.lastName]
                                .filter(Boolean)
                                .join(' ') ||
                            '';
                  const haystack = [
                      entry?.accountNo,
                      entry?.id,
                      values.accountNo,
                      values.provider,
                      values.planDetails,
                      values.location,
                      values.paymentDetails,
                      values.monthlyRental,
                      values.contractStart,
                      values.contractEnd,
                      assignedName,
                      entry?.status,
                      entry?.assignedTo,
                      ...tableColumns.map((col) => formatCellValue(col.key, values)),
                  ]
                      .filter((v) => v != null && v !== '—')
                      .map((v) => String(v).toLowerCase())
                      .join(' ');
                  return haystack.includes(q);
              });

        const type = utilityColumnSortType(sortKey);
        return [...filtered].sort((a, b) =>
            compareUtilityEntrySortValues(a, b, sortKey, type, sortDirection),
        );
    }, [statusFilteredEntries, tabSearchQuery, tableColumns, sortKey, sortDirection]);

    const handleSort = useCallback(
        (key) => {
            if (sortKey === key) {
                setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
                return;
            }
            setSortKey(key);
            setSortDirection('asc');
        },
        [sortKey],
    );

    const renderSortableHeader = (key, label, { align = 'left' } = {}) => {
        const isActive = sortKey === key;
        const alignClass = align === 'right' ? 'text-right' : 'text-left';
        return (
            <th
                key={key}
                className={`px-2 sm:px-4 lg:px-6 py-2 sm:py-3 ${alignClass} text-[calc(10px*var(--erp-ui))] sm:text-xs font-semibold text-gray-500 uppercase tracking-wider whitespace-nowrap`}
            >
                <button
                    type="button"
                    onClick={() => handleSort(key)}
                    className={`inline-flex items-center gap-1 hover:text-gray-700 ${
                        align === 'right' ? 'ml-auto' : ''
                    } ${isActive ? 'text-teal-700' : ''}`}
                    title={`Sort by ${label}`}
                    aria-label={`Sort by ${label}${
                        isActive
                            ? sortDirection === 'asc'
                                ? ', ascending'
                                : ', descending'
                            : ''
                    }`}
                >
                    {label}
                    {isActive ? (
                        sortDirection === 'asc' ? (
                            <ArrowUp size={12} className="opacity-100" />
                        ) : (
                            <ArrowDown size={12} className="opacity-100" />
                        )
                    ) : (
                        <ArrowUpDown size={12} className="opacity-40" />
                    )}
                </button>
            </th>
        );
    };

    const showAssignColumn = activeUtility?.fields?.assignment === 'yes';

    /** Overview boxes: only types that are in use (count > 0). Zero-count types stay hidden. */
    const typeOverviewCards = useMemo(
        () =>
            buildTypeOverviewCards({
                typeTabs,
                entries,
                bills: allTypeBills,
                year: overviewYear,
                month: overviewMonth,
            }),
        [typeTabs, entries, allTypeBills, overviewYear, overviewMonth],
    );

    const overviewYearOptions = useMemo(() => utilityBillYears(allTypeBills), [allTypeBills]);

    const overviewTypeNames = useMemo(
        () => typeOverviewCards.map((card) => String(card.type || '')).filter(Boolean),
        [typeOverviewCards],
    );

    const monthWiseChart = useMemo(
        () =>
            buildMonthWiseAmountQty({
                bills: allTypeBills,
                typeNames: overviewTypeNames,
                year: overviewYear,
            }),
        [allTypeBills, overviewTypeNames, overviewYear],
    );

    const pendingOverview = useMemo(
        () =>
            buildPendingBillOverview({
                bills: allTypeBills,
                entries,
            }),
        [allTypeBills, entries],
    );

    const openAddUtility = () => {
        setEditingUtility(null);
        setAddModalOpen(true);
    };

    const openEditUtility = (utility) => {
        setEditingUtility(utility);
        setActiveTypeTab(utility.type);
        setAddModalOpen(true);
    };

    const isUtilityTabUsed = (typeName) =>
        entries.some((e) => String(e.type || '').toLowerCase() === String(typeName || '').toLowerCase());

    const handleDeleteUtility = async (utility) => {
        const typeName = utility?.type || '';
        if (!typeName) return;
        const used = isUtilityTabUsed(typeName);
        if (used && !canAdminDelete) {
            window.alert(`“${typeName}” has records, so Delete is disabled until those records are removed.`);
            return;
        }
        const confirmMsg = used
            ? `Delete “${typeName}” and all of its records and bills? This cannot be undone.`
            : `Delete “${typeName}” type? This removes the tab and the type from the dropdown.`;
        if (!window.confirm(confirmMsg)) return;

        try {
            if (canAdminDelete) {
                // Admin force-delete: cascade entries/bills and deactivate catalog type.
                await removeUtilityTypeNameApi(typeName);
            } else if (utility.id) {
                await deleteUtilityConfig(utility.id);
            }
            setUtilities((prev) =>
                prev.filter(
                    (u) => String(u.type || '').toLowerCase() !== String(typeName).toLowerCase(),
                ),
            );
            if (used) {
                setEntries((prev) =>
                    prev.filter(
                        (e) => String(e.type || '').toLowerCase() !== String(typeName).toLowerCase(),
                    ),
                );
            }
            if (String(activeTypeTab).toLowerCase() === String(typeName).toLowerCase()) {
                setActiveTypeTab('');
            }
            invalidateAssetPendingInbox();
        } catch (err) {
            toast({
                variant: 'destructive',
                title: 'Could not delete utility',
                description: err?.response?.data?.message || 'Please try again.',
            });
        }
    };

    const handleDeleteEntry = async (entry) => {
        if (!canAdminDelete || !entry?.id) return;
        const label =
            entry.values?.accountNumber ||
            entry.values?.provider ||
            entry.type ||
            entry.id;
        if (
            !window.confirm(
                `Delete this ${entry.type || 'utility'} record (${label}) and all of its bills? This cannot be undone.`,
            )
        ) {
            return;
        }
        try {
            await deleteUtilityEntryApi(entry.id);
            setEntries((prev) => prev.filter((e) => String(e.id) !== String(entry.id)));
            invalidateAssetPendingInbox();
            toast({ title: 'Record deleted' });
        } catch (err) {
            toast({
                variant: 'destructive',
                title: 'Could not delete record',
                description: err?.response?.data?.message || 'Please try again.',
            });
        }
    };

    const usedTypeNames = useMemo(
        () => typeTabs.map((t) => t.type).filter(Boolean),
        [typeTabs],
    );

    const handleSaveUtility = async (payload) => {
        try {
            const saved = await saveUtilityConfig({
                type: payload.type,
                fields: normalizeUtilityFields(payload.fields || {}),
                attachment: payload.attachment || null,
            });
            if (!saved) throw new Error('No config returned');
            setUtilities((prev) => {
                const typeKey = String(saved.type || '').toLowerCase();
                const withoutSameType = prev.filter(
                    (u) => String(u.type || '').toLowerCase() !== typeKey,
                );
                return [normalizeUtilities([saved])[0], ...withoutSameType];
            });
            setActiveTypeTab(saved.type);
            setEditingUtility(null);
        } catch (err) {
            toast({
                variant: 'destructive',
                title: 'Could not save utility',
                description: err?.response?.data?.message || 'Please try again.',
            });
        }
    };

    const billableEntries = useMemo(
        () => activeEntries.filter((e) => isEntryActive(e)),
        [activeEntries],
    );

    const addBillExistingBills = useMemo(() => {
        const type = String(activeTypeTab || activeUtility?.type || '')
            .trim()
            .toLowerCase();
        if (!type) return allTypeBills || [];
        return (allTypeBills || []).filter(
            (bill) => String(bill?.utilityType || '').trim().toLowerCase() === type,
        );
    }, [allTypeBills, activeTypeTab, activeUtility]);

    const openAddBills = () => {
        if (!billableEntries.length) {
            window.alert(
                activeEntries.length
                    ? `All ${activeUtility?.type || 'utility'} records are inactive. Activate one to add bills.`
                    : `Create a ${activeUtility?.type || 'utility'} record first, then add bills.`,
            );
            return;
        }
        setAddBillsOpen(true);
        loadOverviewBills();
    };

    const handleAddBills = async (payload) => {
        const rows = Array.isArray(payload?.rows) ? payload.rows : [];
        if (!rows.length) return { ok: false };
        setSavingBill(true);
        try {
            const res = await axiosInstance.post('/UtilityBill/batch', {
                utilityType: payload.utilityType || activeUtility?.type || '',
                billMonth: payload.billMonth,
                notes: payload.notes || '',
                rows: rows.map((row) => ({
                    entryId: row.entryId,
                    actualAmount: row.actualAmount,
                    contractAmount: row.contractAmount,
                    accountNo: row.accountNo,
                    provider: row.provider,
                    paymentDay: row.paymentDay,
                    billNumber: row.billNumber,
                    billDate: row.billDate || '',
                    expenseAccountId: row.expenseAccountId || payload.expenseAccountId,
                    expenseAccountName: row.expenseAccountName || payload.expenseAccountName,
                    partyAccountId: row.partyAccountId || '',
                    partyAccountName: row.partyAccountName || '',
                    partyAccountCode: row.partyAccountCode || '',
                    differenceAmount: row.difference,
                    payBy: row.payBy,
                    companyDiffAmount: row.companyDiffAmount,
                    employeeDiffAmount: row.employeeDiffAmount,
                    companyPayAmount: row.companyPayAmount,
                    employeePayAmount: row.employeePayAmount,
                    payByCompanyId: row.payByCompanyId,
                    payByCompanyName: row.payByCompanyName,
                    payByEmployeeId: row.payByEmployeeId,
                    payByEmployeeName: row.payByEmployeeName,
                    attachment: row.attachment || null,
                    lineItems: Array.isArray(row.lineItems) ? row.lineItems : [],
                })),
            });
            if (payload.clearDraftOnSuccess) {
                clearUtilityBillDraft(payload.utilityType || activeUtility?.type || '');
            }
            if (!payload.keepOpen) {
                setAddBillsOpen(false);
            }
            toast({
                title: 'Bills submitted',
                description: res.data?.message || 'Each bill continues on its own notification.',
            });
            invalidateAssetPendingInbox('tools');
            clearModuleNotificationFeedsCache();
            fetchPendingInboxCount({ force: true });
            loadOverviewBills();
            return { ok: true };
        } catch (err) {
            toast({
                variant: 'destructive',
                title: 'Could not submit bills',
                description: err?.response?.data?.message || 'Please try again.',
            });
            return { ok: false };
        } finally {
            setSavingBill(false);
        }
    };

    const closeReviewModal = () => {
        setReviewBatchId('');
        const next = new URLSearchParams(searchParams?.toString?.() || '');
        next.delete('batchId');
        next.delete('review');
        next.delete('billMonth');
        const qs = next.toString();
        router.replace(qs ? `/HRM/Asset/UtilityBills?${qs}` : '/HRM/Asset/UtilityBills');
    };

    const closeStatusChangeReviewModal = () => {
        setStatusChangeReviewId('');
        const next = new URLSearchParams(searchParams?.toString?.() || '');
        next.delete('statusChangeId');
        next.delete('review');
        const qs = next.toString();
        router.replace(qs ? `/HRM/Asset/UtilityBills?${qs}` : '/HRM/Asset/UtilityBills');
    };

    /** Open review from a pending-inbox click. Same-page router.push does not open these modals. */
    const handlePendingActivatePath = useCallback(
        (path) => {
            const href = String(path || '').trim();
            if (!href.includes('/HRM/Asset/UtilityBills')) return false;
            try {
                const url = new URL(href, 'http://local');
                const onList = url.pathname.replace(/\/$/, '') === '/HRM/Asset/UtilityBills';
                if (!onList) return false;
                const nextHref = href.startsWith('/') ? href : `${url.pathname}${url.search}`;
                const statusChangeId = String(url.searchParams.get('statusChangeId') || '').trim();
                if (statusChangeId) {
                    setStatusChangeReviewId(statusChangeId);
                    router.replace(nextHref);
                    return true;
                }
                const batchId = String(url.searchParams.get('batchId') || '').trim();
                if (batchId) {
                    setReviewBatchId(batchId);
                    router.replace(nextHref);
                    return true;
                }
            } catch {
                return false;
            }
            return false;
        },
        [router],
    );

    const handleStatusChangeResolved = async (data) => {
        if (data?.applyLocalStatus && data?.entryId) {
            try {
                const updated = await updateUtilityEntryApi(data.entryId, {
                    status: data.applyLocalStatus,
                    pendingStatusChange: null,
                });
                if (updated) {
                    setEntries((prev) =>
                        normalizeUtilityEntries(
                            prev.map((e) =>
                                String(e.id) === String(data.entryId) ? updated : e,
                            ),
                        ),
                    );
                }
            } catch {
                await reloadUtilitiesAndEntries();
            }
        }
        invalidateAssetPendingInbox('all');
        clearModuleNotificationFeedsCache();
        fetchPendingInboxCount({ force: true });
        toast({
            title: data?.message || 'Request updated',
        });
    };

    const handleSaveEntry = async (payload) => {
        try {
            const values = normalizePaymentDay(payload.values || {});
            const entryId = String(payload.entryId || '').trim();
            if (entryId) {
                const updated = await updateUtilityEntryApi(entryId, {
                    type: payload.type,
                    values,
                });
                if (!updated) throw new Error('No entry returned');
                setEntries((prev) =>
                    prev.map((e) =>
                        String(e.id) === entryId ? normalizeUtilityEntry(updated) : e,
                    ),
                );
                toast({ title: 'Record updated' });
                return;
            }
            const entry = await createUtilityEntryApi({
                type: payload.type,
                values,
            });
            if (!entry) throw new Error('No entry returned');
            setEntries((prev) => [normalizeUtilityEntry(entry), ...prev]);
            invalidateAssetPendingInbox('tools');
            clearModuleNotificationFeedsCache();
            fetchPendingInboxCount({ force: true });
        } catch (err) {
            toast({
                variant: 'destructive',
                title: payload.entryId
                    ? 'Could not update utility record'
                    : 'Could not create utility record',
                description: err?.response?.data?.message || 'Please try again.',
            });
        }
    };

    const handleAssignSave = async (payload) => {
        if (!assignEntry?.id) return;
        const assignedTo = payload?.assignedTo || payload?.assignedToName || '';
        const assignedToType = payload?.assignedToType || 'Employee';
        const assignedToId = payload?.assignedToId || '';
        try {
            const updated = await updateUtilityEntryApi(assignEntry.id, {
                assignedTo,
                assignedToType,
                assignedToId,
                assignedAt: new Date().toISOString(),
            });
            if (updated) {
                setEntries((prev) =>
                    prev.map((e) => (e.id === assignEntry.id ? normalizeUtilityEntry(updated) : e)),
                );
            }
            toast({
                title: assignEntry.assignedTo ? 'Reassigned' : 'Assigned',
                description: assignEntry.assignedTo
                    ? 'Assignment updated. HR and Admin Officer were notified.'
                    : 'Assigned successfully. HR and Admin Officer were notified.',
            });
        } catch (err) {
            toast({
                variant: 'destructive',
                title: 'Could not assign',
                description: err?.response?.data?.message || 'Please try again.',
            });
        }
    };

    const handleReturnAssignment = async (entry) => {
        if (!entry?.id || !entry?.assignedTo) return;
        const confirmed = window.confirm(
            `Return ${entry.type || 'this account'} from ${entry.assignedTo}? It will become unassigned.`,
        );
        if (!confirmed) return;
        setManageMenuEntryId(null);
        try {
            const updated = await updateUtilityEntryApi(entry.id, {
                assignedTo: '',
                assignedToType: '',
                assignedToId: '',
                assignedAt: null,
            });
            if (updated) {
                setEntries((prev) =>
                    prev.map((e) => (e.id === entry.id ? normalizeUtilityEntry(updated) : e)),
                );
            } else {
                setEntries((prev) =>
                    prev.map((e) =>
                        e.id === entry.id
                            ? {
                                  ...e,
                                  assignedTo: '',
                                  assignedToType: '',
                                  assignedToId: '',
                                  assignedAt: null,
                              }
                            : e,
                    ),
                );
            }
            toast({
                title: 'Returned',
                description: 'Assignment cleared. HR and Admin Officer were notified.',
            });
        } catch (err) {
            toast({
                variant: 'destructive',
                title: 'Could not return',
                description: err?.response?.data?.message || 'Please try again.',
            });
        }
    };

    useEffect(() => {
        if (!manageMenuEntryId) return undefined;
        const onDocClick = () => setManageMenuEntryId(null);
        const onKey = (e) => {
            if (e.key === 'Escape') setManageMenuEntryId(null);
        };
        document.addEventListener('click', onDocClick);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('click', onDocClick);
            document.removeEventListener('keydown', onKey);
        };
    }, [manageMenuEntryId]);

    return (
        <div className="flex min-h-screen w-full max-w-full overflow-x-hidden" style={{ backgroundColor: '#F2F6F9' }}>
            <Sidebar />
            <div className="flex-1 flex flex-col min-w-0 w-full max-w-full">
                <Navbar />
                <div className="p-3 sm:p-4 lg:p-5 w-full max-w-full overflow-x-hidden" style={{ backgroundColor: '#F2F6F9' }}>
                    <div className="mb-2 flex flex-col justify-between gap-1.5 sm:flex-row sm:items-center sm:gap-2">
                        <div className="min-w-0">
                            <h1 className="mb-0 text-xl font-bold leading-tight text-[#1A2B48] sm:text-2xl lg:text-[1.65rem]">
                                Utility Bills
                            </h1>
                            <p className="text-xs sm:text-sm text-gray-600 leading-tight">
                                Manage utility bills and payment status
                            </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 sm:gap-3 lg:gap-4 w-full sm:w-auto">
                            <button
                                type="button"
                                onClick={() => setPendingInboxModalOpen(true)}
                                className="relative p-1.5 sm:p-2 hover:bg-amber-50 rounded-lg transition-colors bg-white shadow-sm border border-amber-200/80 text-amber-800 shrink-0"
                                title="Pending utility bill HR approvals"
                            >
                                <Bell size={20} />
                                {pendingInboxCount > 0 ? (
                                    <span className="absolute -top-1 -right-1 min-w-[1.125rem] h-[1.125rem] px-0.5 rounded-full bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-black leading-none flex items-center justify-center border-2 border-white shadow-sm tabular-nums">
                                        {pendingInboxCount > 99 ? '99+' : pendingInboxCount}
                                    </span>
                                ) : null}
                            </button>
                            <button
                                type="button"
                                onClick={openAddUtility}
                                className={ERP_PRIMARY_BTN}
                            >
                                <Plus size={18} strokeWidth={2} />
                                Add Utility
                            </button>
                        </div>
                    </div>

                    <div className="mb-3 grid w-full max-w-full grid-cols-1 items-stretch gap-2.5 sm:mb-3 lg:grid-cols-[minmax(0,1.85fr)_minmax(300px,1fr)] lg:gap-3">
                        <div className="relative z-10 flex h-auto min-h-[320px] w-full min-w-0 flex-col overflow-visible rounded-2xl border border-[#EEF0F4] bg-white p-2.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-3 lg:h-[340px]">
                            <UtilityTypeOverviewCard
                                loading={!pageReady}
                                cards={typeOverviewCards}
                                activeType={activeTypeTab}
                                onSelectType={(type) => {
                                    setActiveTypeTab(type);
                                    setListStatusTab('summary');
                                    setTabSearchQuery('');
                                }}
                                month={overviewMonth}
                                year={overviewYear}
                                yearOptions={overviewYearOptions}
                                onMonthChange={setOverviewMonth}
                                onYearChange={setOverviewYear}
                                chartRows={monthWiseChart.rows}
                                chartTypes={monthWiseChart.types}
                            />
                        </div>

                        <div className="flex h-auto min-h-[320px] w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-[#EEF0F4] bg-white p-2.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-3 lg:h-[340px]">
                            <UtilityBillPendingCard
                                pending={pendingOverview}
                                typeNames={overviewTypeNames}
                            />
                        </div>
                    </div>

                    <div className="mb-4 sm:mb-6">
                        {!pageReady ? (
                            <div className="bg-white rounded-xl shadow-sm border border-dashed border-gray-200 px-4 py-5 text-center">
                                <p className="text-sm text-gray-500">Loading utility bills…</p>
                            </div>
                        ) : typeTabs.length === 0 ? (
                            <div className="bg-white rounded-xl shadow-sm border border-dashed border-gray-200 px-4 py-5 text-center">
                                <p className="text-sm text-gray-500">
                                    Created utility types will appear here as tabs. Click “Add Utility” to create one.
                                </p>
                            </div>
                        ) : (
                            <div className="bg-white rounded-lg shadow-sm overflow-hidden w-full max-w-full border border-gray-200">
                                <div className="flex items-center gap-3 sm:gap-5 lg:gap-8 border-b border-gray-200 px-2 sm:px-4 overflow-x-auto">
                                    {typeTabs.map((tab) => {
                                        const active = tab.type === activeTypeTab;
                                        const tabUsed = isUtilityTabUsed(tab.type);
                                        return (
                                            <div
                                                key={tab.id || tab.type}
                                                className="relative group shrink-0 flex items-center gap-1"
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setActiveTypeTab(tab.type);
                                                        setListStatusTab('summary');
                                                        setTabSearchQuery('');
                                                    }}
                                                    className={`pb-2 sm:pb-3 pt-2 text-xs sm:text-sm font-semibold transition-all relative whitespace-nowrap ${
                                                        active
                                                            ? 'text-blue-600'
                                                            : 'text-gray-400 hover:text-gray-600'
                                                    }`}
                                                >
                                                    {tab.type}
                                                    {active ? (
                                                        <div className="absolute bottom-[-1px] left-0 w-full h-[2px] bg-blue-500" />
                                                    ) : null}
                                                </button>

                                                {canAdminDelete ? (
                                                    <div className="flex items-center gap-0.5 pb-1">
                                                        <button
                                                            type="button"
                                                            title="Edit / rename type"
                                                            onClick={() => openEditUtility(tab)}
                                                            className="inline-flex items-center justify-center p-1 rounded-md text-teal-700 hover:bg-teal-50"
                                                        >
                                                            <Pencil size={13} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            title={
                                                                tabUsed
                                                                    ? 'Delete type and all records'
                                                                    : 'Delete type'
                                                            }
                                                            onClick={() => handleDeleteUtility(tab)}
                                                            className="inline-flex items-center justify-center p-1 rounded-md text-red-600 hover:bg-red-50"
                                                        >
                                                            <Trash2 size={13} />
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <div
                                                        className="absolute left-1/2 top-full z-20 hidden -translate-x-1/2 group-hover:flex flex-col items-center pt-1"
                                                        onClick={(e) => e.stopPropagation()}
                                                    >
                                                        <div className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white p-1 shadow-md whitespace-nowrap">
                                                            <button
                                                                type="button"
                                                                title="Edit"
                                                                onClick={() => openEditUtility(tab)}
                                                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-teal-700 hover:bg-teal-50"
                                                            >
                                                                <Pencil size={12} />
                                                                Edit
                                                            </button>
                                                            <button
                                                                type="button"
                                                                title="Has records — delete disabled"
                                                                disabled={tabUsed}
                                                                onClick={() => handleDeleteUtility(tab)}
                                                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                                                            >
                                                                <Trash2 size={12} />
                                                                Delete
                                                            </button>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>

                                <div className="p-3 sm:p-4 lg:p-5">
                                    {activeUtility ? (
                                        <>
                                            <div className="flex items-center gap-3 sm:gap-5 lg:gap-8 mb-4 sm:mb-6 border-b border-gray-200 overflow-x-auto">
                                                {[
                                                    {
                                                        id: 'summary',
                                                        label: 'Summary',
                                                        count: summaryRows.length,
                                                    },
                                                    {
                                                        id: 'active',
                                                        label: 'Active',
                                                        count: activeStatusCount,
                                                    },
                                                    {
                                                        id: 'deactivated',
                                                        label: 'Deactivated',
                                                        count: deactivatedStatusCount,
                                                    },
                                                ].map((tab) => (
                                                    <button
                                                        key={tab.id}
                                                        type="button"
                                                        onClick={() => setListStatusTab(tab.id)}
                                                        className={`pb-2 sm:pb-3 text-xs sm:text-sm font-semibold transition-all relative whitespace-nowrap ${
                                                            listStatusTab === tab.id
                                                                ? 'text-blue-600'
                                                                : 'text-gray-400 hover:text-gray-600'
                                                        }`}
                                                    >
                                                        <span className="inline-flex items-center gap-1.5">
                                                            {tab.label}
                                                            <span
                                                                className={`px-1.5 py-0.5 rounded-full text-[calc(10px*var(--erp-ui))] font-bold tabular-nums ${
                                                                    listStatusTab === tab.id
                                                                        ? 'bg-blue-100 text-blue-600'
                                                                        : 'bg-gray-100 text-gray-500'
                                                                }`}
                                                            >
                                                                {tab.count}
                                                            </span>
                                                        </span>
                                                        {listStatusTab === tab.id ? (
                                                            <div className="absolute bottom-[-1px] left-0 w-full h-[2px] bg-blue-500" />
                                                        ) : null}
                                                    </button>
                                                ))}
                                            </div>

                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3 sm:mb-4">
                                                <h2 className="text-base sm:text-lg font-bold text-gray-800">
                                                    {listStatusTab === 'summary'
                                                        ? `${activeUtility.type} Summary`
                                                        : `${activeUtility.type} Directory`}
                                                </h2>
                                                <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto w-full sm:w-auto">
                                                    <div className="relative flex-1 sm:flex-initial sm:min-w-[220px]">
                                                        <Search
                                                            size={16}
                                                            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                                                        />
                                                        <input
                                                            type="search"
                                                            value={tabSearchQuery}
                                                            onChange={(e) => setTabSearchQuery(e.target.value)}
                                                            placeholder={`Search ${activeUtility.type}…`}
                                                            className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-xs sm:text-sm text-gray-800 placeholder:text-gray-400 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                                                            aria-label={`Search ${activeUtility.type} rows`}
                                                        />
                                                    </div>
                                                    {listStatusTab === 'active' || listStatusTab === 'summary' ? (
                                                        <button
                                                            type="button"
                                                            onClick={openAddBills}
                                                            className={ERP_SECONDARY_BTN}
                                                        >
                                                            <Plus size={18} strokeWidth={2} />
                                                            Add Bills
                                                        </button>
                                                    ) : null}
                                                    {listStatusTab !== 'summary' ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setEditingEntry(null);
                                                                setCreateEntryOpen(true);
                                                            }}
                                                            className={ERP_PRIMARY_BTN}
                                                        >
                                                            <Plus size={18} strokeWidth={2} />
                                                            Create {activeUtility.type}
                                                        </button>
                                                    ) : null}
                                                </div>
                                            </div>

                                            {listStatusTab === 'summary' ? (
                                                <UtilityBillSummaryTable
                                                    rows={summaryRows}
                                                    searchQuery={tabSearchQuery}
                                                    utilityType={activeUtility.type}
                                                />
                                            ) : statusFilteredEntries.length === 0 ? (
                                                <div className="px-2 sm:px-4 lg:px-6 py-6 sm:py-8 text-center text-xs sm:text-sm text-gray-500">
                                                    {listStatusTab === 'deactivated'
                                                        ? `No deactivated ${activeUtility.type} records.`
                                                        : `No active records yet. Create a ${activeUtility.type} to get started.`}
                                                </div>
                                            ) : displayedEntries.length === 0 ? (
                                                <div className="px-2 sm:px-4 lg:px-6 py-6 sm:py-8 text-center text-xs sm:text-sm text-gray-500">
                                                    No {activeUtility.type} rows match “{tabSearchQuery.trim()}”.
                                                </div>
                                            ) : (
                                                <div className="overflow-x-auto rounded-lg border border-gray-200">
                                                    <table className="w-full min-w-[640px] sm:min-w-[780px] lg:min-w-0 table-auto text-xs sm:text-sm">
                                                        <thead>
                                                            <tr className="bg-gray-50 border-b border-gray-200">
                                                                <th className="px-2 sm:px-3 lg:px-4 py-2 sm:py-3 text-left text-[calc(10px*var(--erp-ui))] sm:text-xs font-semibold text-gray-500 uppercase tracking-wider whitespace-nowrap w-12 sm:w-14">
                                                                    Sl No
                                                                </th>
                                                                {tableColumns.map((col) =>
                                                                    renderSortableHeader(col.key, col.label),
                                                                )}
                                                                {renderSortableHeader('status', 'Status')}
                                                                {showAssignColumn
                                                                    ? renderSortableHeader('assignment', 'Assignment')
                                                                    : null}
                                                                {canAdminDelete ? (
                                                                    <th className="px-2 sm:px-4 lg:px-6 py-2 sm:py-3 text-right text-[calc(10px*var(--erp-ui))] sm:text-xs font-semibold text-gray-500 uppercase tracking-wider whitespace-nowrap">
                                                                        Actions
                                                                    </th>
                                                                ) : null}
                                                            </tr>
                                                        </thead>
                                                        <tbody className="divide-y divide-gray-100">
                                                            {displayedEntries.map((entry, index) => {
                                                                const entryHref = `/HRM/Asset/UtilityBills/details/${encodeURIComponent(entry.id)}`;
                                                                return (
                                                                <ListTableRowLink
                                                                    key={entry.id}
                                                                    href={entryHref}
                                                                    router={router}
                                                                    listReturnHref="/HRM/Asset/UtilityBills"
                                                                >
                                                                <tr
                                                                    className={`cursor-pointer transition-colors bg-white hover:bg-blue-50/50 ${
                                                                        manageMenuEntryId === entry.id
                                                                            ? 'relative z-50'
                                                                            : ''
                                                                    }`}
                                                                >
                                                                    <td className="px-2 sm:px-3 lg:px-4 py-2 sm:py-3 align-middle whitespace-nowrap text-xs sm:text-sm text-gray-500 tabular-nums">
                                                                        {index + 1}
                                                                    </td>
                                                                    {tableColumns.map((col) => {
                                                                        const raw = formatCellValue(col.key, entry.values);
                                                                        const long = isLongCellValue(col.key, raw);
                                                                        const display = truncateCellText(raw);

                                                                        if (col.key === 'provider') {
                                                                            return (
                                                                                <td key={col.key} className="px-2 sm:px-4 lg:px-6 py-2 sm:py-3 align-middle whitespace-nowrap">
                                                                                    <span className="text-xs sm:text-sm font-medium text-gray-900">
                                                                                        {raw || '—'}
                                                                                    </span>
                                                                                </td>
                                                                            );
                                                                        }

                                                                        if (col.key === 'monthlyRental') {
                                                                            return (
                                                                                <td key={col.key} className="px-2 sm:px-4 lg:px-6 py-2 sm:py-3 whitespace-nowrap text-xs sm:text-sm font-bold text-gray-700 tabular-nums">
                                                                                    {raw}
                                                                                </td>
                                                                            );
                                                                        }

                                                                        if (col.key === 'contractPeriod') {
                                                                            const expired = isContractPeriodExpired(entry.values);
                                                                            return (
                                                                                <td
                                                                                    key={col.key}
                                                                                    className={`px-2 sm:px-4 lg:px-6 py-2 sm:py-3 whitespace-nowrap text-xs sm:text-sm tabular-nums ${
                                                                                        expired
                                                                                            ? 'bg-emerald-50 text-emerald-700 font-semibold'
                                                                                            : 'text-gray-700'
                                                                                    }`}
                                                                                    title={expired ? 'Contract period expired' : undefined}
                                                                                >
                                                                                    {raw}
                                                                                </td>
                                                                            );
                                                                        }

                                                                        if (col.key === 'paymentDate') {
                                                                            return (
                                                                                <td key={col.key} className="px-2 sm:px-4 lg:px-6 py-2 sm:py-3 whitespace-nowrap text-xs sm:text-sm text-gray-700 tabular-nums">
                                                                                    {raw}
                                                                                </td>
                                                                            );
                                                                        }

                                                                        if (col.key === 'attachment') {
                                                                            const file = entry.values?.attachment;
                                                                            const hasFile =
                                                                                file &&
                                                                                typeof file === 'object' &&
                                                                                file.name;
                                                                            return (
                                                                                <td
                                                                                    key={col.key}
                                                                                    className="px-2 sm:px-4 lg:px-6 py-2 sm:py-3 align-middle whitespace-nowrap"
                                                                                    onClick={(e) => e.stopPropagation()}
                                                                                >
                                                                                    {hasFile ? (
                                                                                        <div className="flex items-center gap-1.5 min-w-0">
                                                                                            <span
                                                                                                className="text-xs sm:text-sm text-gray-700 truncate max-w-[120px]"
                                                                                                title={file.name}
                                                                                            >
                                                                                                {file.name}
                                                                                            </span>
                                                                                            <button
                                                                                                type="button"
                                                                                                onClick={async () => {
                                                                                                    const onError = (
                                                                                                        message,
                                                                                                    ) =>
                                                                                                        toast({
                                                                                                            variant: 'destructive',
                                                                                                            title: 'Attachment',
                                                                                                            description:
                                                                                                                message,
                                                                                                        });
                                                                                                    let target = file;
                                                                                                    if (
                                                                                                        !target?.dataUrl &&
                                                                                                        entry?.id
                                                                                                    ) {
                                                                                                        try {
                                                                                                            const loaded =
                                                                                                                await fetchUtilityEntry(
                                                                                                                    entry.id,
                                                                                                                );
                                                                                                            target =
                                                                                                                loaded
                                                                                                                    ?.entry
                                                                                                                    ?.values
                                                                                                                    ?.attachment ||
                                                                                                                target;
                                                                                                        } catch (err) {
                                                                                                            onError(
                                                                                                                err
                                                                                                                    ?.response
                                                                                                                    ?.data
                                                                                                                    ?.message ||
                                                                                                                    'Could not load attachment.',
                                                                                                            );
                                                                                                            return;
                                                                                                        }
                                                                                                    }
                                                                                                    openUtilityAttachment(
                                                                                                        target,
                                                                                                        { onError },
                                                                                                    );
                                                                                                }}
                                                                                                className="shrink-0 text-xs font-semibold text-teal-600 hover:text-teal-700"
                                                                                            >
                                                                                                View
                                                                                            </button>
                                                                                        </div>
                                                                                    ) : (
                                                                                        <span className="text-xs sm:text-sm text-gray-400">
                                                                                            —
                                                                                        </span>
                                                                                    )}
                                                                                </td>
                                                                            );
                                                                        }

                                                                        return (
                                                                            <td
                                                                                key={col.key}
                                                                                className="px-2 sm:px-4 lg:px-6 py-2 sm:py-3 align-middle max-w-[180px]"
                                                                            >
                                                                                <div className="flex items-center gap-1.5 min-w-0">
                                                                                    <span className="text-xs sm:text-sm text-gray-700 truncate">
                                                                                        {display}
                                                                                    </span>
                                                                                    {long ? (
                                                                                        <button
                                                                                            type="button"
                                                                                            onClick={(e) => {
                                                                                                e.stopPropagation();
                                                                                                setViewFieldModal({
                                                                                                    title: col.label,
                                                                                                    fields: [
                                                                                                        {
                                                                                                            key: col.key,
                                                                                                            label: col.label,
                                                                                                            value: raw,
                                                                                                        },
                                                                                                    ],
                                                                                                });
                                                                                            }}
                                                                                            className="shrink-0 text-xs font-semibold text-teal-600 hover:text-teal-700"
                                                                                        >
                                                                                            View
                                                                                        </button>
                                                                                    ) : null}
                                                                                </div>
                                                                            </td>
                                                                        );
                                                                    })}
                                                                    <td className="px-2 sm:px-4 lg:px-6 py-2 sm:py-3 align-middle whitespace-nowrap">
                                                                        <span
                                                                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[calc(10px*var(--erp-ui))] font-bold uppercase tracking-wide ${entryStatusBadgeClass(entry.status)}`}
                                                                        >
                                                                            {entryLifecycleStatus(entry)}
                                                                        </span>
                                                                    </td>
                                                                    {showAssignColumn ? (
                                                                        <td
                                                                            className="px-2 sm:px-4 lg:px-6 py-2 sm:py-3 align-middle whitespace-nowrap"
                                                                            onClick={(e) => e.stopPropagation()}
                                                                        >
                                                                            <div className="flex items-center gap-2">
                                                                                {entry.assignedTo ? (
                                                                                    entry.assignedToType === 'Employee' &&
                                                                                    entry.assignedToId ? (
                                                                                        <EmployeeNameLink
                                                                                            employeeId={entry.assignedToId}
                                                                                            name={entry.assignedTo}
                                                                                            className="max-w-[140px] truncate text-xs sm:text-sm font-medium"
                                                                                            title={entry.assignedTo}
                                                                                        />
                                                                                    ) : (
                                                                                        <span
                                                                                            className="max-w-[140px] truncate text-xs sm:text-sm text-gray-700"
                                                                                            title={entry.assignedTo}
                                                                                        >
                                                                                            {entry.assignedTo}
                                                                                        </span>
                                                                                    )
                                                                                ) : (
                                                                                    <span className="text-xs sm:text-sm text-gray-400">—</span>
                                                                                )}
                                                                                {entry.assignedTo ? (
                                                                                    <div className="relative">
                                                                                        <button
                                                                                            type="button"
                                                                                            onClick={(e) => {
                                                                                                e.stopPropagation();
                                                                                                setManageMenuEntryId((prev) =>
                                                                                                    prev === entry.id ? null : entry.id,
                                                                                                );
                                                                                            }}
                                                                                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-teal-200 bg-white hover:bg-teal-50 text-teal-700 text-xs font-medium"
                                                                                        >
                                                                                            Manage
                                                                                            <ChevronDown size={12} />
                                                                                        </button>
                                                                                        {manageMenuEntryId === entry.id ? (
                                                                                            <div
                                                                                                className="absolute right-0 z-[100] mt-1 min-w-[140px] rounded-lg border border-gray-200 bg-white py-1 shadow-lg"
                                                                                                onClick={(e) => e.stopPropagation()}
                                                                                            >
                                                                                                <button
                                                                                                    type="button"
                                                                                                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-gray-700 hover:bg-teal-50 hover:text-teal-800"
                                                                                                    onClick={() => {
                                                                                                        setManageMenuEntryId(null);
                                                                                                        setAssignEntry(entry);
                                                                                                    }}
                                                                                                >
                                                                                                    <UserPlus size={12} />
                                                                                                    Reassign
                                                                                                </button>
                                                                                                <button
                                                                                                    type="button"
                                                                                                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-gray-700 hover:bg-slate-50"
                                                                                                    onClick={() => handleReturnAssignment(entry)}
                                                                                                >
                                                                                                    Return
                                                                                                </button>
                                                                                            </div>
                                                                                        ) : null}
                                                                                    </div>
                                                                                ) : (
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() => setAssignEntry(entry)}
                                                                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-teal-200 bg-white hover:bg-teal-50 text-teal-700 text-xs font-medium"
                                                                                    >
                                                                                        <UserPlus size={12} />
                                                                                        Assign
                                                                                    </button>
                                                                                )}
                                                                            </div>
                                                                        </td>
                                                                    ) : null}
                                                                    {canAdminDelete ? (
                                                                        <td
                                                                            className="px-2 sm:px-4 lg:px-6 py-2 sm:py-3 align-middle whitespace-nowrap text-right"
                                                                            onClick={(e) => e.stopPropagation()}
                                                                        >
                                                                            <div className="inline-flex items-center justify-end gap-1.5">
                                                                                <button
                                                                                    type="button"
                                                                                    title="Edit record"
                                                                                    onClick={() => {
                                                                                        setEditingEntry(entry);
                                                                                        setCreateEntryOpen(true);
                                                                                    }}
                                                                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-teal-200 bg-white hover:bg-teal-50 text-teal-700 text-xs font-medium"
                                                                                >
                                                                                    <Pencil size={12} />
                                                                                    Edit
                                                                                </button>
                                                                                <button
                                                                                    type="button"
                                                                                    title="Delete record"
                                                                                    onClick={() => handleDeleteEntry(entry)}
                                                                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-red-200 bg-white hover:bg-red-50 text-red-600 text-xs font-medium"
                                                                                >
                                                                                    <Trash2 size={12} />
                                                                                    Delete
                                                                                </button>
                                                                            </div>
                                                                        </td>
                                                                    ) : null}
                                                                </tr>
                                                                </ListTableRowLink>
                                                                );
                                                            })}
                                                        </tbody>
                                                    </table>
                                                </div>
                                            )}
                                        </>
                                    ) : (
                                        <p className="text-sm text-gray-500 text-center py-6">
                                            Select a utility tab above.
                                        </p>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            <AddUtilityModal
                isOpen={addModalOpen}
                onClose={() => {
                    setAddModalOpen(false);
                    setEditingUtility(null);
                }}
                onSave={handleSaveUtility}
                onCatalogChanged={reloadUtilitiesAndEntries}
                utilityType={editingUtility?.type || ''}
                initialFields={editingUtility?.fields || null}
                usedTypes={usedTypeNames}
            />

            <CreateUtilityEntryModal
                isOpen={createEntryOpen}
                onClose={() => {
                    setCreateEntryOpen(false);
                    setEditingEntry(null);
                }}
                utilityType={activeUtility?.type || ''}
                enabledFields={activeUtility?.fields || {}}
                initialEntry={editingEntry}
                onSave={handleSaveEntry}
            />

            <AssignUtilityEntryModal
                isOpen={Boolean(assignEntry)}
                onClose={() => setAssignEntry(null)}
                entry={assignEntry}
                onSave={handleAssignSave}
            />

            <AddBillModal
                isOpen={addBillsOpen}
                onClose={() => setAddBillsOpen(false)}
                entries={billableEntries}
                existingBills={addBillExistingBills}
                utilityType={activeUtility?.type || ''}
                utilityAttachment={activeUtility?.attachment || null}
                onSubmit={handleAddBills}
                saving={savingBill}
            />

            <UtilityBillReviewModal
                isOpen={Boolean(reviewBatchId)}
                batchId={reviewBatchId}
                entries={billableEntries}
                existingBills={addBillExistingBills}
                utilityAttachment={activeUtility?.attachment || null}
                onClose={closeReviewModal}
                onChanged={() => {
                    // Clear Accounts/HR utility notification + pending inbox after they act
                    invalidateAssetPendingInbox('all');
                    clearModuleNotificationFeedsCache();
                    fetchPendingInboxCount({ force: true });
                    loadOverviewBills();
                }}
            />

            <UtilityStatusChangeReviewModal
                isOpen={Boolean(statusChangeReviewId)}
                requestId={statusChangeReviewId}
                onClose={closeStatusChangeReviewModal}
                onResolved={handleStatusChangeResolved}
            />

            <FieldViewModal
                isOpen={Boolean(viewFieldModal)}
                onClose={() => setViewFieldModal(null)}
                title={viewFieldModal?.title || 'Details'}
                fields={viewFieldModal?.fields || []}
            />

            <PendingAssetRequestsModal
                isOpen={pendingInboxModalOpen}
                onClose={() => setPendingInboxModalOpen(false)}
                inboxScope="utility"
                onActivatePath={handlePendingActivatePath}
                onRefreshParent={() => fetchPendingInboxCount({ force: true })}
                onPendingInboxCount={() => fetchPendingInboxCount({ force: true })}
            />
        </div>
    );
}

export default function UtilityBillsPage() {
    return (
        <Suspense
            fallback={
                <div className="flex min-h-screen w-full bg-[#F2F6F9] items-center justify-center">
                    <div className="w-8 h-8 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" />
                </div>
            }
        >
            <UtilityBillsPageContent />
        </Suspense>
    );
}
