'use client';

import { Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Sidebar from '@/components/Sidebar';
import Navbar from '@/components/Navbar';
import PermissionGuard from '@/components/PermissionGuard';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { Search, RotateCcw, Truck, Plus, LayoutDashboard, Bell, Trash2, Filter, Pencil, Car, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import { isAdmin, hasPermission } from '@/utils/permissions';
import {
    isVehicleProfileActivationActive,
} from '@/app/HRM/Asset/Vehicle/utils/vehicleAdminDeleteAccess';
import { canAccessAddVehicle, canAccessActiveFleet, canAccessSoldFleet, canAccessAddFuel, canEditVehicleAsset } from '@/app/HRM/Asset/Vehicle/utils/vehiclePermissionAccess';

import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { rememberListFilterStep, rememberListFilterStepFrom, replaceNavigationUrl, tryNavigateListReturn } from '@/utils/listReturnNavigation';
import { useRegisterErpBackHandler } from '@/contexts/ErpBackHandlerContext';
import ListTableRowLink from '@/components/ListTableRowLink';
import Link from 'next/link';
import AddVehicleModal from '@/app/HRM/Asset/Vehicle/components/AddVehicleModal';
import VehiclePlateThumbnail from '@/app/HRM/Asset/Vehicle/components/VehiclePlateThumbnail';
import {
    getVehicleProfileStatusLabel,
    resolveVehicleListAssigneeStr,
    resolveVehicleListAssignedToDisplay,
    resolveVehicleListServiceStatusLabel,
    sumVehicleListPendingServiceCount,
    vehicleProfileStatusBadgeClass,
} from '@/app/HRM/Asset/Vehicle/components/vehicleAssetStatusUi';
import VehicleListAssignmentStatusCell from '@/app/HRM/Asset/Vehicle/components/VehicleListAssignmentStatusCell';
import VehicleListServiceStatusCell from '@/app/HRM/Asset/Vehicle/components/VehicleListServiceStatusCell';
import VehicleAccessServicePanel from '@/app/HRM/Asset/Vehicle/components/VehicleAccessServicePanel';
import VehicleServiceAccessSummary from '@/app/HRM/Asset/Vehicle/components/VehicleServiceAccessSummary';
import VehicleInitiateServiceModal from '@/app/HRM/Asset/Vehicle/components/VehicleInitiateServiceModal';
import VehicleAccessHandoverPanel from '@/app/HRM/Asset/Vehicle/components/VehicleAccessHandoverPanel';
import VehicleAccessFinePanel from '@/app/HRM/Asset/Vehicle/components/VehicleAccessFinePanel';
import VehicleAccessFuelPanel from '@/app/HRM/Asset/Vehicle/components/VehicleAccessFuelPanel';
import VehicleKilometersUpdatesPanel from '@/app/HRM/Asset/Vehicle/components/VehicleKilometersUpdatesPanel';
import VehicleAccessMenuModal from '@/app/HRM/Asset/Vehicle/components/VehicleAccessMenuModal';
import PendingAssetRequestsModal from '@/app/HRM/Asset/components/PendingAssetRequestsModal';
import {
    countVisibleAssetPendingInbox,
    countDisplayableAssetPendingInbox,
    invalidateAssetPendingInbox,
    ASSET_PENDING_INBOX_CHANGED,
} from '@/app/HRM/Asset/utils/assetPendingInboxCount';
import { fetchAssetPendingInbox } from '@/utils/pendingInboxFetch';
import {
    MODULE_NOTIFICATIONS_UPDATED,
    getVehicleModuleInboxCount,
    getVehicleModuleInboxRows,
} from '@/utils/moduleNotifications';
import { AssetListSummaryPanels } from '@/app/HRM/Asset/components/ListPageSummaryCards';
import {
    readVehicleListCache,
    saveVehicleListCache,
} from '@/app/HRM/Asset/Vehicle/utils/vehicleFleetCache';
import {
    isVehicleAssetRequestApproved,
    isVehicleAssetRequestPending,
    isVehicleHandoverAccepted,
    isVehicleHandoverPending,
    isVehicleRegistrationDue,
    isVehicleRegistrationDueSoon,
    isVehicleServiceDue,
    isVehicleServiceDueSoon,
} from '@/app/HRM/Asset/Vehicle/utils/vehicleReminderMatch';
import { applyVehicleAccessFineQuery, vehicleDashboardKpiHref, vehicleMatchesModelYearFilter } from '@/app/HRM/Asset/Vehicle/utils/vehicleFleetDashboardNavigation';
import {
    isVehicleAccessFineTypeIncluded,
    isVehicleAccessFineVisible,
    vehicleAccessMenuHref,
    vehicleAccessPath,
    vehicleAccessServiceTypeFromSlug,
    vehicleAccessHandoverStatusFromSlug,
    VEHICLE_ACCESS_MENU_PARAM,
    VEHICLE_ACCESS_PANEL_KEYS,
} from '@/app/HRM/Asset/Vehicle/utils/vehicleAccessNav';
import { sumEmployeeOutstandingOnFines } from '@/app/HRM/Fine/utils/employeeFineFinancials';

const VEHICLE_STATUS_FILTERS = [
    'All',
    'MyVehicle',
    'MyDraft',
    'Assigned',
    'Unassigned',
    'AwaitingApproval',
    'AwaitingActivation',
    'OnService',
    'ServiceDue',
    'ServiceDueSoon',
    'RegistrationDue',
    'RegistrationDueSoon',
    'AssetRequestPending',
    'AssetRequestApproved',
    'HandoverPending',
    'HandoverAccepted',
    'Returned',
    'Sold',
    'TotalLoss',
    'Disposed',
];

const VEHICLE_LIST_COLUMNS = [
    { key: 'assetId', label: 'Id', type: 'text' },
    { key: 'plateNumber', label: 'Plate No', type: 'text' },
    { key: 'modelYear', label: 'Model Year', type: 'number' },
    { key: 'currentKm', label: 'Current KM', type: 'number' },
    { key: 'registrationExpiry', label: 'Registration Expiry', type: 'date' },
    { key: 'gpsStatus', label: 'GPS Status', type: 'text' },
    { key: 'status', label: 'Status', type: 'text' },
    { key: 'assignedTo', label: 'Assigned To', type: 'text' },
    { key: 'serviceStatus', label: 'Service Status', type: 'text' },
];

function vehicleRegistrationExpiryValue(v) {
    return (
        v?.registrationExpiryDate ||
        v?.registrationExpiry ||
        v?.documents?.find?.((d) =>
            String(d?.type || '')
                .toLowerCase()
                .includes('registration'),
        )?.expiryDate ||
        null
    );
}

function vehicleListSortValue(v, key) {
    switch (key) {
        case 'assetId':
            return String(v?.assetId || v?.vehicleCode || '').trim();
        case 'plateNumber':
            return String(v?.plateNumber || '').trim();
        case 'modelYear': {
            const n = Number(v?.modelYear);
            return Number.isFinite(n) ? n : null;
        }
        case 'currentKm': {
            const raw =
                v?.locator?.currentKilometer != null
                    ? v.locator.currentKilometer
                    : v?.currentKilometer;
            const n = Number(raw);
            return Number.isFinite(n) ? n : null;
        }
        case 'registrationExpiry': {
            const raw = vehicleRegistrationExpiryValue(v);
            if (!raw) return null;
            const t = new Date(raw).getTime();
            return Number.isFinite(t) ? t : null;
        }
        case 'gpsStatus':
            return isVehicleGpsConnected(v) ? 'Connected' : 'Not connected';
        case 'status':
            return getVehicleProfileStatusLabel(v) || '';
        case 'assignedTo':
            return String(resolveVehicleListAssignedToDisplay(v) || resolveVehicleListAssigneeStr(v) || v?.status || '').trim();
        case 'serviceStatus':
            return resolveVehicleListServiceStatusLabel(v) || '';
        default:
            return '';
    }
}

function compareVehicleListSortValues(a, b, key, type, direction) {
    const dir = direction === 'desc' ? -1 : 1;
    const av = vehicleListSortValue(a, key);
    const bv = vehicleListSortValue(b, key);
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

const SOLD_TOTAL_LOSS_VIEW = 'sold-total-loss';

function buildVehicleListHref({
    searchQuery = '',
    statusFilter = 'All',
    fleetListTab = 'active',
    modelYearFilter = '',
    includeFineAccess = false,
    accessPanel = '',
    fineFocus = null,
} = {}) {
    const params = new URLSearchParams();
    if (searchQuery) params.set('search', searchQuery);
    if (statusFilter && statusFilter !== 'All') params.set('status', statusFilter);
    if (fleetListTab === 'sold_total_loss') params.set('view', SOLD_TOTAL_LOSS_VIEW);
    if (modelYearFilter) params.set('modelYear', String(modelYearFilter));
    const panel = includeFineAccess ? 'fine' : String(accessPanel || '').trim().toLowerCase();
    if (panel === 'fine') {
        applyVehicleAccessFineQuery(params, {
            access: 'fine',
            vehicleId: fineFocus?.vehicleId,
            fineIds: fineFocus?.fineIds,
            from: fineFocus?.from,
            to: fineFocus?.to,
            plate: fineFocus?.plate,
        });
    } else if (panel === 'service' || panel === 'handover' || panel === 'fuel' || panel === 'kilometers') {
        params.set('access', panel);
    }
    const qs = params.toString();
    return qs ? `/HRM/Asset/Vehicle?${qs}` : '/HRM/Asset/Vehicle';
}

const VEHICLE_STATUS_LABELS = {
    All: 'All Status',
    MyVehicle: 'My Vehicle',
    MyDraft: 'My Draft',
    Assigned: 'Assigned',
    Unassigned: 'Unassigned',
    AwaitingApproval: 'Awaiting Approval',
    AwaitingActivation: 'Awaiting Activation',
    OnService: 'On Service',
    ServiceDue: 'Service overdue',
    ServiceDueSoon: 'Service due (30 days)',
    RegistrationDue: 'Registration overdue',
    RegistrationDueSoon: 'Registration due (30 days)',
    AssetRequestPending: 'Pending asset requests',
    AssetRequestApproved: 'Approved asset requests',
    HandoverPending: 'Handover pending acceptance',
    HandoverAccepted: 'Handover accepted',
    Returned: 'Returned',
    Sold: 'Sold',
    TotalLoss: 'Total loss',
    Disposed: 'Sold / Total loss',
};

function normalizeVehicleStatusFilter(raw) {
    if (!raw || raw === 'null' || raw === 'undefined') return 'All';
    return VEHICLE_STATUS_FILTERS.includes(raw) ? raw : 'All';
}

function isVehicleAwaitingCreation(v) {
    const s = String(v?.status || '').trim();
    if (s === 'Submitted for Approval') return true;
    return !!v?.actionRequiredBy && s === 'Pending';
}

function isVehicleDraft(v) {
    return String(v?.status || '').trim() === 'Draft';
}

function vehicleDispositionKey(v) {
    return String(v?.vehicleDispositionStatus || 'active')
        .toLowerCase()
        .trim();
}

function isSoldOrTotalLossDisposition(v) {
    const d = vehicleDispositionKey(v);
    if (d === 'sold' || d === 'total loss' || d === 'total_loss') return true;
    const status = String(v?.status || '').trim().toLowerCase();
    return status === 'sold' || status === 'total loss' || status === 'total_loss';
}

/** Tools assets (VEGA-ASSET-*) must not appear on the Vehicle fleet list. */
function isToolsAssetNotFleetVehicle(v) {
    const id = String(v?.assetId || '').trim().toUpperCase();
    if (!id.startsWith('VEGA-ASSET-')) return false;
    if (String(v?.plateNumber || '').trim()) return false;
    if (v?.locatorDeviceId != null && v.locatorDeviceId !== '') return false;
    if (v?.locator?.deviceId != null && v.locator.deviceId !== '') return false;
    if (String(v?.plateEmirate || '').trim()) return false;
    if (String(v?.vehicleBrand || '').trim()) return false;
    if (String(v?.vehicleCode || '').trim()) return false;
    const typeName = String(v?.typeId?.name || v?.type || '').toLowerCase();
    if (
        typeName.includes('vehicle') ||
        typeName.includes('car') ||
        typeName.includes('fleet') ||
        typeName.includes('truck')
    ) {
        return false;
    }
    return true;
}

function vehiclePassesDraftVisibilityForFleetList(v, ctx) {
    if (!isVehicleDraft(v)) return true;
    const creatorRef = v?.createdBy && typeof v.createdBy === 'object' ? v.createdBy._id : v?.createdBy;
    const creatorId = creatorRef ? String(creatorRef) : '';
    if (creatorId && ctx.loggedInEmployeeIds.size > 0 && !ctx.loggedInEmployeeIds.has(creatorId)) {
        return false;
    }
    return true;
}

function isVehicleAwaitingActivation(v) {
    const a = String(v?.vehicleProfileActivationStatus || '').toLowerCase();
    return a === 'inactive' || a === 'pending';
}

function isVehicleProfileInactiveForListEdit(vehicle) {
    return getVehicleProfileStatusLabel(vehicle) === 'Inactive';
}

function isVehicleGpsConnected(vehicle) {
    return vehicle?.locator?.deviceId != null || vehicle?.locatorDeviceId != null;
}

function matchesVehicleStatusFilter(v, filter, ctx) {
    const status = String(v?.status || '').toLowerCase();

    // Drafts are private to their creator. The backend (`buildDraftVisibilityQuery`) already
    // enforces this, so anything that reaches us with status='Draft' is implicitly the viewer's
    // own draft. If `createdBy` is present we additionally verify ownership; if it is missing we
    // trust the server filter (don't hide the row from its own creator just because the payload
    // omits the field).
    if (isVehicleDraft(v)) {
        if (!vehiclePassesDraftVisibilityForFleetList(v, ctx)) return false;
        if (filter !== 'All' && filter !== 'MyDraft') return false;
    }

    if (filter === 'All') return true;

    if (filter === 'MyVehicle') {
        const assignedToIdRaw =
            v?.assignedTo && typeof v.assignedTo === 'object'
                ? v.assignedTo._id || v.assignedTo.id || v.assignedTo.employeeObjectId || v.assignedTo.employeeId || ''
                : v?.assignedTo || '';
        const assignedToId = String(assignedToIdRaw || '');
        return (
            ctx.loggedInEmployeeIds.size > 0 &&
            !!assignedToId &&
            ctx.loggedInEmployeeIds.has(assignedToId) &&
            !v.assignedCompany
        );
    }
    if (filter === 'MyDraft') {
        // The Draft guard above already restricted to my drafts (or trusted the server filter).
        return isVehicleDraft(v);
    }
    if (filter === 'Assigned') return status === 'assigned';
    if (filter === 'Unassigned') {
        return status === 'unassigned' || status === 'available';
    }
    if (filter === 'AwaitingApproval') return isVehicleAwaitingCreation(v);
    if (filter === 'AwaitingActivation') return isVehicleAwaitingActivation(v);
    if (filter === 'OnService') return status === 'service' || status === 'on service';
    if (filter === 'ServiceDue') return isVehicleServiceDue(v);
    if (filter === 'ServiceDueSoon') return isVehicleServiceDueSoon(v);
    if (filter === 'RegistrationDue') return isVehicleRegistrationDue(v);
    if (filter === 'RegistrationDueSoon') return isVehicleRegistrationDueSoon(v);
    if (filter === 'AssetRequestPending') return isVehicleAssetRequestPending(v);
    if (filter === 'AssetRequestApproved') return isVehicleAssetRequestApproved(v);
    if (filter === 'HandoverPending') return isVehicleHandoverPending(v);
    if (filter === 'HandoverAccepted') return isVehicleHandoverAccepted(v);
    if (filter === 'Returned') return status === 'returned';
    if (filter === 'Sold') return vehicleDispositionKey(v) === 'sold';
    if (filter === 'TotalLoss') return vehicleDispositionKey(v) === 'total loss';
    if (filter === 'Disposed') {
        const d = String(v?.vehicleDispositionStatus || '').toLowerCase();
        return d === 'sold' || d === 'total loss' || d === 'disposed' || status === 'disposed';
    }
    return false;
}

function readFleetListTabFromUrl() {
    if (typeof window === 'undefined') return 'active';
    const view = new URLSearchParams(window.location.search).get('view');
    return view === SOLD_TOTAL_LOSS_VIEW ? 'sold_total_loss' : 'active';
}

function VehicleAssetPageContent() {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const [mounted, setMounted] = useState(false);
    // Start empty on server + first client paint so SSR HTML matches hydration.
    // Session cache is applied in useEffect after mount (avoids 0 vs N mismatch).
    const [vehicles, setVehicles] = useState([]);
    const [loading, setLoading] = useState(true);
    const [gpsRefreshing, setGpsRefreshing] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState('All');
    const [modelYearFilter, setModelYearFilter] = useState('');
    const [showFilters, setShowFilters] = useState(true);
    const [sortKey, setSortKey] = useState('assetId');
    const [sortDirection, setSortDirection] = useState('asc');
    const { toast } = useToast();
    const [isAddVehicleModalOpen, setIsAddVehicleModalOpen] = useState(false);
    const [addVehicleEditId, setAddVehicleEditId] = useState(null);
    const [addVehicleModalTitle, setAddVehicleModalTitle] = useState(undefined);
    const [vehicleInboxOpen, setVehicleInboxOpen] = useState(false);
    const [vehicleInboxCount, setVehicleInboxCount] = useState(0);
    const [accessServiceOpen, setAccessServiceOpen] = useState(false);
    const [serviceAccessRows, setServiceAccessRows] = useState([]);
    const [serviceListReload, setServiceListReload] = useState(0);
    const [initiateServiceOpen, setInitiateServiceOpen] = useState(false);
    const [selectedAccessServiceType, setSelectedAccessServiceType] = useState('All');
    const [accessHandoverOpen, setAccessHandoverOpen] = useState(false);
    const [selectedHandoverCategory, setSelectedHandoverCategory] = useState('all-handover');
    const [accessFineOpen, setAccessFineOpen] = useState(false);
    const [accessFuelOpen, setAccessFuelOpen] = useState(false);
    const [accessKmOpen, setAccessKmOpen] = useState(false);
    const [accessMenuOpen, setAccessMenuOpen] = useState(false);
    const [canManageFuel, setCanManageFuel] = useState(false);
    const [pendingHandoverCount, setPendingHandoverCount] = useState(0);
    const [pendingFineCount, setPendingFineCount] = useState(0);
    const [pendingFuelCount, setPendingFuelCount] = useState(0);
    const [selectedFineType, setSelectedFineType] = useState('all');
    const [fineFocus, setFineFocus] = useState({
        vehicleId: '',
        fineIds: '',
        from: '',
        to: '',
        plate: '',
    });
    const [fleetListTab, setFleetListTab] = useState('active');
    const accessPanelOpen = accessServiceOpen || accessHandoverOpen || accessFineOpen || accessFuelOpen || accessKmOpen;

    const vehicleListHref = useMemo(() => {
        const href = buildVehicleListHref({
            searchQuery,
            statusFilter,
            fleetListTab,
            modelYearFilter,
            includeFineAccess: accessFineOpen,
            accessPanel: accessServiceOpen
                ? 'service'
                : accessHandoverOpen
                  ? 'handover'
                  : accessFuelOpen
                    ? 'fuel'
                    : accessKmOpen
                      ? 'kilometers'
                      : '',
            fineFocus,
        });
        return accessMenuOpen ? vehicleAccessMenuHref(href) : href;
    }, [
        searchQuery,
        statusFilter,
        fleetListTab,
        modelYearFilter,
        accessFineOpen,
        accessServiceOpen,
        accessHandoverOpen,
        accessFuelOpen,
        accessKmOpen,
        fineFocus,
        accessMenuOpen,
    ]);

    const vehicleDetailsMenuHref = useMemo(
        () =>
            vehicleAccessMenuHref(
                buildVehicleListHref({
                    searchQuery,
                    statusFilter,
                    fleetListTab,
                    modelYearFilter,
                }),
            ),
        [searchQuery, statusFilter, fleetListTab, modelYearFilter],
    );

    const closeAccessMenu = useCallback(() => {
        setAccessMenuOpen(false);
        if (typeof window === 'undefined') return;
        const params = new URLSearchParams(window.location.search);
        if (params.get(VEHICLE_ACCESS_MENU_PARAM) === '1') {
            if (!tryNavigateListReturn(router)) {
                replaceNavigationUrl(
                    buildVehicleListHref({
                        searchQuery,
                        statusFilter,
                        fleetListTab,
                        modelYearFilter,
                    }),
                );
            }
        }
    }, [router, searchQuery, statusFilter, fleetListTab, modelYearFilter]);

    const prefetchFuelAccess = useCallback(() => {
        axiosInstance
            .get('/VehicleFuel/vehicles', { skipToast: true })
            .then((res) => {
                setCanManageFuel(Boolean(res.data?.canManage));
            })
            .catch(() => {
                setCanManageFuel(false);
            });
    }, []);

    const loadAccessMenuPendingCounts = useCallback(async () => {
        const includeFuel = canAccessAddFuel() || canManageFuel;
        const [handoverResult, fineResult, fuelResult] = await Promise.allSettled([
            axiosInstance.get('/AssetItem/vehicle-access-handovers', { skipToast: true }),
            axiosInstance.get('/Fine', {
                params: { vehicleLinked: '1', limit: 1000 },
                skipToast: true,
            }),
            includeFuel
                ? axiosInstance.get('/VehicleFuel/access-list', {
                      params: { countsOnly: '1' },
                      skipToast: true,
                  })
                : Promise.resolve(null),
        ]);

        if (handoverResult.status === 'fulfilled') {
            setPendingHandoverCount(Number(handoverResult.value?.data?.total) || 0);
        }
        if (fineResult.status === 'fulfilled') {
            const payload = fineResult.value?.data;
            const list = Array.isArray(payload?.fines)
                ? payload.fines
                : Array.isArray(payload)
                  ? payload
                  : [];
            setPendingFineCount(
                list.filter(
                    (fine) =>
                        isVehicleAccessFineVisible(fine) &&
                        isVehicleAccessFineTypeIncluded(fine) &&
                        sumEmployeeOutstandingOnFines([fine]) > 0.01,
                ).length,
            );
        }
        if (!includeFuel) {
            setPendingFuelCount(0);
        } else if (fuelResult.status === 'fulfilled' && fuelResult.value) {
            setPendingFuelCount(Number(fuelResult.value?.data?.pendingCount) || 0);
        }
    }, [canManageFuel]);

    const openAccessMenu = useCallback(() => {
        rememberListFilterStep(vehicleDetailsMenuHref);
        setAccessMenuOpen(true);
        prefetchFuelAccess();
        loadAccessMenuPendingCounts();
    }, [vehicleDetailsMenuHref, prefetchFuelAccess, loadAccessMenuPendingCounts]);

    useEffect(() => {
        if (!mounted) return;
        loadAccessMenuPendingCounts();
    }, [mounted, loadAccessMenuPendingCounts]);

    const openAccessPath = useCallback(
        (panel) => {
            const listBase = buildVehicleListHref({
                searchQuery,
                statusFilter,
                fleetListTab,
                modelYearFilter,
            });
            const path = vehicleAccessPath(panel, listBase);
            if (!path) return;
            rememberListFilterStepFrom(vehicleDetailsMenuHref, path);
            setAccessMenuOpen(false);
            setAccessServiceOpen(panel === 'service');
            setAccessHandoverOpen(panel === 'handover');
            setAccessFineOpen(panel === 'fine');
            setAccessFuelOpen(panel === 'fuel');
            setAccessKmOpen(panel === 'kilometers');
            if (panel === 'service') setSelectedAccessServiceType('All');
            if (panel === 'handover') setSelectedHandoverCategory('all-handover');
            if (panel === 'fine') {
                setSelectedFineType('all');
                setFineFocus({ vehicleId: '', fineIds: '', from: '', to: '', plate: '' });
            }
        },
        [searchQuery, statusFilter, fleetListTab, modelYearFilter, vehicleDetailsMenuHref],
    );

    const handleAccessOverlayBack = useCallback(() => {
        if (accessMenuOpen && !accessPanelOpen) {
            closeAccessMenu();
            return;
        }
        if (accessPanelOpen) {
            setAccessMenuOpen(false);
            setAccessServiceOpen(false);
            setAccessHandoverOpen(false);
            setAccessFineOpen(false);
            setAccessFuelOpen(false);
            setAccessKmOpen(false);
            replaceNavigationUrl(
                buildVehicleListHref({
                    searchQuery,
                    statusFilter,
                    fleetListTab,
                    modelYearFilter,
                }),
            );
        }
    }, [
        accessMenuOpen,
        accessPanelOpen,
        closeAccessMenu,
        searchQuery,
        statusFilter,
        fleetListTab,
        modelYearFilter,
    ]);

    useRegisterErpBackHandler(
        accessMenuOpen || accessPanelOpen ? handleAccessOverlayBack : null,
    );

    const vehicleInboxWarmRef = useRef(false);
    const [deleteConfirm, setDeleteConfirm] = useState({ isOpen: false, vehicle: null });

    const openInactiveVehicleEdit = useCallback(async (vehicle, e) => {
        e?.stopPropagation();
        try {
            let editId = vehicle._id;
            if (vehicle.isLocatorOnly || String(vehicle._id).startsWith('locator-')) {
                const res = await axiosInstance.post(
                    '/locator/ensure-vehicle',
                    {
                        deviceId: vehicle.locator?.deviceId,
                        deviceName: vehicle.locator?.deviceName || vehicle.name || '',
                        plateEmirate: vehicle.plateEmirate,
                        plateNumber: vehicle.plateNumber,
                    },
                    { skipToast: true },
                );
                editId = res.data?.data?._id;
            }
            if (!editId) {
                throw new Error('Vehicle record not found');
            }
            setAddVehicleEditId(String(editId));
            setAddVehicleModalTitle(
                vehicle.needsLocatorSetup || !String(vehicle.plateNumber || '').trim()
                    ? 'Setup Locator vehicle'
                    : undefined,
            );
            setIsAddVehicleModalOpen(true);
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Edit failed',
                description: error?.response?.data?.message || 'Could not open vehicle editor.',
            });
        }
    }, [toast]);

    const canViewActiveFleet = mounted && canAccessActiveFleet();
    const canViewSoldFleet = mounted && canAccessSoldFleet();

    const setFleetListTabAndUrl = useCallback(
        (next) => {
            const p = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
            if (next === 'sold_total_loss') p.set('view', SOLD_TOTAL_LOSS_VIEW);
            else p.delete('view');
            const qs = p.toString();
            const base = pathname || '/HRM/Asset/Vehicle';
            router.replace(qs ? `${base}?${qs}` : base, { scroll: false });
            setFleetListTab(next);
        },
        [pathname, router],
    );

    const fetchVehicleInboxCount = useCallback(async ({ force = false } = {}) => {
        try {
            const items = await fetchAssetPendingInbox(axiosInstance, {
                inboxScope: 'vehicle',
                skipSync: true,
                skipToast: true,
                force,
            });
            const merged = [...(items || []), ...getVehicleModuleInboxRows()];
            setVehicleInboxCount(countDisplayableAssetPendingInbox(merged));
        } catch {
            setVehicleInboxCount(countDisplayableAssetPendingInbox(getVehicleModuleInboxRows()));
        }
    }, []);

    const warmVehicleInboxBadge = useCallback(() => {
        if (vehicleInboxWarmRef.current) return;
        vehicleInboxWarmRef.current = true;
        const cached = countDisplayableAssetPendingInbox(getVehicleModuleInboxRows());
        if (cached > 0) setVehicleInboxCount(cached);
        else if (getVehicleModuleInboxCount() > 0) setVehicleInboxCount(getVehicleModuleInboxCount());
        fetchVehicleInboxCount();
    }, [fetchVehicleInboxCount]);

    const vehiclesRef = useRef(vehicles);
    vehiclesRef.current = vehicles;

    const fetchVehicles = useCallback(async ({ silent = false, fresh = false } = {}) => {
        const hasRowsOnScreen = (vehiclesRef.current?.length || 0) > 0;
        const hasCachedRows = hasRowsOnScreen || (readVehicleListCache()?.length || 0) > 0;
        try {
            // Keep cached rows visible — only show spinner when there is nothing to paint.
            if (!silent && !hasCachedRows) setLoading(true);

            // Fast path: ERP list only — GPS lives on AssetItem from the hourly Locator sync.
            // Do NOT call live Locator here; that was freezing Vehicle Asset pages.
            const fleetRes = await axiosInstance.get('/AssetItem/vehicle-fleet-dashboard', {
                params: { scope: 'list', ...(fresh ? { fresh: '1' } : {}) },
                timeout: 20000,
                skipToast: true,
            });
            const fleetVehicles = Array.isArray(fleetRes.data?.vehicles)
                ? fleetRes.data.vehicles
                : [];
            const erpRows = fleetVehicles.filter((row) => !isToolsAssetNotFleetVehicle(row));
            setVehicles(erpRows);
            saveVehicleListCache(erpRows);
            if (!silent) setLoading(false);
        } catch (error) {
            if (!hasCachedRows) {
                toast({
                    variant: 'destructive',
                    title: 'Error',
                    description: 'Failed to fetch vehicle assets.',
                });
            }
            if (!silent) setLoading(false);
        } finally {
            if (!silent) setLoading(false);
        }
    }, [toast]);

    const handleDeleteVehicle = useCallback(async () => {
        if (!deleteConfirm.vehicle?._id) return;
        const vehicle = deleteConfirm.vehicle;
        const profileActive = isVehicleProfileActivationActive(vehicle);
        try {
            if (profileActive) {
                const res = await axiosInstance.post(`/AssetItem/${vehicle._id}/request-vehicle-delete`, {}, {
                    skipToast: true,
                });
                if (res.data?.deleted) {
                    toast({ title: 'Deleted', description: 'Vehicle deleted successfully.' });
                } else {
                    toast({
                        title: 'Delete request sent',
                        description: res.data?.message || 'HR approval is required for active vehicles.',
                    });
                }
            } else {
                await axiosInstance.delete(`/AssetItem/${vehicle._id}`, { skipToast: true });
                toast({ title: 'Deleted', description: 'Vehicle deleted successfully.' });
            }
            setDeleteConfirm({ isOpen: false, vehicle: null });
            fetchVehicles();
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Delete failed',
                description: error?.response?.data?.message || 'Could not delete vehicle.',
            });
        }
    }, [deleteConfirm.vehicle, fetchVehicles, toast]);

    const isFleetAdmin = mounted && isAdmin();
    const canEditInactiveVehicleFromList =
        mounted && (isAdmin() || canEditVehicleAsset());
    // List delete matches Tools assets: portal Super User / admin only.
    const canDeleteVehicleFromList = isFleetAdmin;
    const showVehicleRowActions = canEditInactiveVehicleFromList || canDeleteVehicleFromList;
    const tableColSpan = showVehicleRowActions ? 11 : 10;

    useEffect(() => {
        setMounted(true);
        const cached = readVehicleListCache();
        if (cached?.length) {
            setVehicles(cached);
            setLoading(false);
        }
        fetchVehicles();
    }, [fetchVehicles]);

    useEffect(() => {
        const timer = setInterval(() => {
            fetchVehicles({ silent: true });
        }, 60 * 60 * 1000);
        return () => clearInterval(timer);
    }, [fetchVehicles]);

    const refreshGps = useCallback(async () => {
        if (gpsRefreshing) return;
        setGpsRefreshing(true);
        try {
            const res = await axiosInstance.post('/locator/refresh-gps', {}, {
                timeout: 120000,
                skipToast: true,
            });
            if (res.data?.success === false) {
                toast({
                    variant: 'destructive',
                    title: 'GPS refresh failed',
                    description: res.data?.message || 'Current values were kept.',
                });
                return;
            }
            await fetchVehicles({ silent: true, fresh: true });
            toast({
                title: 'GPS updated',
                description: 'Current KM and GPS status now show the latest Locator values.',
            });
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'GPS refresh failed',
                description: error?.response?.data?.message || 'Current values were kept.',
            });
        } finally {
            setGpsRefreshing(false);
        }
    }, [fetchVehicles, gpsRefreshing, toast]);

    useEffect(() => {
        if (!mounted) return;
        const timer = setTimeout(() => {
            rememberListFilterStep(vehicleListHref);
        }, 350);
        return () => clearTimeout(timer);
    }, [mounted, vehicleListHref]);

    useEffect(() => {
        if (!mounted || typeof window === 'undefined') return;
        setFleetListTab(readFleetListTabFromUrl());
        const fromUrl = normalizeVehicleStatusFilter(
            new URLSearchParams(window.location.search).get('status'),
        );
        setStatusFilter(fromUrl);
        if (fromUrl !== 'All') setShowFilters(true);

        const q = new URLSearchParams(window.location.search);
        const yearFromUrl = String(q.get('modelYear') || '').trim();
        if (yearFromUrl) {
            setModelYearFilter(yearFromUrl);
            setShowFilters(true);
        }

        const access = String(q.get('access') || '').trim().toLowerCase();
        if (q.get(VEHICLE_ACCESS_MENU_PARAM) === '1') {
            setAccessMenuOpen(true);
            setAccessServiceOpen(false);
            setAccessHandoverOpen(false);
            setAccessFineOpen(false);
            setAccessFuelOpen(false);
            setAccessKmOpen(false);
            prefetchFuelAccess();
            return;
        }

        if (VEHICLE_ACCESS_PANEL_KEYS.includes(access)) {
            setAccessMenuOpen(false);
            setAccessServiceOpen(access === 'service');
            setAccessHandoverOpen(access === 'handover');
            setAccessFineOpen(access === 'fine');
            setAccessFuelOpen(access === 'fuel');
            setAccessKmOpen(access === 'kilometers');
            if (access === 'service') {
                const type = vehicleAccessServiceTypeFromSlug(q.get('serviceType'));
                if (type) setSelectedAccessServiceType(type);
            }
            if (access === 'handover') {
                const status = vehicleAccessHandoverStatusFromSlug(q.get('handover'));
                setSelectedHandoverCategory(status?.key || 'all-handover');
            }
            if (access === 'fine') {
                setSelectedFineType('all');
                setFineFocus({
                    vehicleId: String(q.get('vehicleId') || '').trim(),
                    fineIds: String(q.get('fineIds') || '').trim(),
                    from: String(q.get('from') || '').trim(),
                    to: String(q.get('to') || '').trim(),
                    plate: String(q.get('plate') || '').trim(),
                });
            }
            return;
        }

        setAccessMenuOpen(false);
        setAccessServiceOpen(false);
        setAccessHandoverOpen(false);
        setAccessFineOpen(false);
        setAccessFuelOpen(false);
        setAccessKmOpen(false);
    }, [mounted, pathname, searchParams, prefetchFuelAccess]);

    useEffect(() => {
        if (!mounted) return;
        if (fleetListTab === 'sold_total_loss' && !canViewSoldFleet && canViewActiveFleet) {
            setFleetListTabAndUrl('active');
            return;
        }
        if (fleetListTab === 'active' && !canViewActiveFleet && canViewSoldFleet) {
            setFleetListTabAndUrl('sold_total_loss');
        }
    }, [
        mounted,
        fleetListTab,
        canViewActiveFleet,
        canViewSoldFleet,
        setFleetListTabAndUrl,
    ]);

    useEffect(() => {
        if (!mounted || typeof window === 'undefined') return;
        const fromUrl = new URLSearchParams(window.location.search).get('search');
        if (fromUrl) setSearchQuery(fromUrl);
    }, [mounted]);

    useEffect(() => {
        if (!mounted) return;
        const t = setTimeout(() => warmVehicleInboxBadge(), 400);
        return () => clearTimeout(t);
    }, [mounted, warmVehicleInboxBadge]);

    useEffect(() => {
        if (!mounted || typeof window === 'undefined') return;
        const onInboxChanged = () => {
            fetchVehicleInboxCount({ force: true });
        };
        const onModuleUpdated = () => {
            fetchVehicleInboxCount({ force: true });
        };
        window.addEventListener(ASSET_PENDING_INBOX_CHANGED, onInboxChanged);
        window.addEventListener(MODULE_NOTIFICATIONS_UPDATED, onModuleUpdated);
        return () => {
            window.removeEventListener(ASSET_PENDING_INBOX_CHANGED, onInboxChanged);
            window.removeEventListener(MODULE_NOTIFICATIONS_UPDATED, onModuleUpdated);
        };
    }, [mounted, fetchVehicleInboxCount]);

    const filteredVehicles = useMemo(() => {
        const q = (searchQuery || '').toLowerCase().trim();

        const ctx = (() => {
            if (typeof window === 'undefined') {
                return { primaryLoggedInUserId: '', loggedInEmployeeIds: new Set() };
            }
            try {
                const user = JSON.parse(localStorage.getItem('user') || '{}');
                const ids = [user._id, user.id, user.employeeObjectId, user.employeeId]
                    .filter(Boolean)
                    .map((v) => String(v));
                return {
                    primaryLoggedInUserId: ids[0] || '',
                    loggedInEmployeeIds: new Set(ids),
                };
            } catch {
                return { primaryLoggedInUserId: '', loggedInEmployeeIds: new Set() };
            }
        })();

        return vehicles.filter((v) => {
            if (!vehiclePassesDraftVisibilityForFleetList(v, ctx)) return false;
            const matchesSearch =
                !q ||
                v.vehicleCode?.toLowerCase().includes(q) ||
                v.plateNumber?.toLowerCase().includes(q) ||
                v.assetId?.toLowerCase().includes(q) ||
                v.locator?.deviceName?.toLowerCase().includes(q) ||
                v.locator?.driverName?.toLowerCase().includes(q) ||
                v.locatorOwnerName?.toLowerCase().includes(q) ||
                (v.assignedTo?.firstName?.toLowerCase() || '').includes(q) ||
                (v.assignedTo?.lastName?.toLowerCase() || '').includes(q);
            if (!matchesSearch) return false;
            if (fleetListTab === 'sold_total_loss') {
                if (!isSoldOrTotalLossDisposition(v)) return false;
            } else {
                if (isSoldOrTotalLossDisposition(v)) return false;
                if (!matchesVehicleStatusFilter(v, statusFilter, ctx)) return false;
            }
            return vehicleMatchesModelYearFilter(v, modelYearFilter);
        });
    }, [vehicles, searchQuery, statusFilter, fleetListTab, modelYearFilter]);

    const pendingServiceStatusCount = useMemo(
        () => sumVehicleListPendingServiceCount(filteredVehicles),
        [filteredVehicles],
    );

    const pendingServiceMenuCount = useMemo(
        () =>
            sumVehicleListPendingServiceCount(
                vehicles.filter((vehicle) => !isSoldOrTotalLossDisposition(vehicle)),
            ),
        [vehicles],
    );

    const sortedFilteredVehicles = useMemo(() => {
        const column = VEHICLE_LIST_COLUMNS.find((c) => c.key === sortKey) || VEHICLE_LIST_COLUMNS[0];
        return [...filteredVehicles].sort((a, b) =>
            compareVehicleListSortValues(a, b, column.key, column.type, sortDirection),
        );
    }, [filteredVehicles, sortKey, sortDirection]);

    const handleSort = useCallback((key) => {
        const column = VEHICLE_LIST_COLUMNS.find((c) => c.key === key);
        if (!column) return;
        if (sortKey === key) {
            setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
            return;
        }
        setSortKey(key);
        setSortDirection(column.type === 'date' || column.type === 'number' ? 'desc' : 'asc');
    }, [sortKey]);

    const vehicleListStats = useMemo(() => {
        const rows = vehicles;
        const st = (v) => String(v?.status || '').trim().toLowerCase();

        const assignedRows = rows.filter((v) => st(v) === 'assigned');
        const unassignedRows = rows.filter((v) => ['unassigned', 'available'].includes(st(v)));
        const soldRows = rows.filter(isSoldOrTotalLossDisposition);

        const sumVal = (arr) => arr.reduce((acc, v) => acc + (Number(v.assetValue) || 0), 0);

        const warRows = rows.filter(
            (v) =>
                v.warrantyEnabled === true ||
                !!v.warrantyExpiryDate ||
                Number(v.warrantyYears) > 0,
        );

        const inServiceRows = rows.filter((v) => {
            const low = st(v);
            return low === 'service' || low === 'on service';
        });
        const pendingRows = rows.filter((v) => isVehicleAwaitingCreation(v));

        const assigneeIds = new Set();
        assignedRows.forEach((v) => {
            const raw =
                v.assignedTo && typeof v.assignedTo === 'object'
                    ? v.assignedTo._id || v.assignedTo.employeeObjectId || v.assignedTo.employeeId
                    : v.assignedTo;
            if (raw) assigneeIds.add(String(raw));
        });

        return {
            total: rows.length,
            totalVal: sumVal(rows),
            assigned: assignedRows.length,
            assignedVal: sumVal(assignedRows),
            unassigned: unassignedRows.length,
            unassignedVal: sumVal(unassignedRows),
            lossDamage: soldRows.length,
            lossDamageVal: sumVal(soldRows),
            warranty: warRows.length,
            inService: inServiceRows.length,
            pendingApproval: pendingRows.length,
            assignedPeople: assigneeIds.size,
        };
    }, [vehicles]);

    const handleSummaryCardClick = useCallback(
        (filterKey) => {
            setShowFilters(true);
            setSearchQuery('');
            setFleetListTabAndUrl('active');

            switch (filterKey) {
                case 'total':
                    setStatusFilter('All');
                    router.push('/HRM/Asset/Vehicle');
                    break;
                case 'assigned':
                    setStatusFilter('Assigned');
                    router.push(vehicleDashboardKpiHref('assigned'));
                    break;
                case 'unassigned':
                    setStatusFilter('Unassigned');
                    router.push(vehicleDashboardKpiHref('unassigned'));
                    break;
                case 'inService':
                    setStatusFilter('OnService');
                    router.push(vehicleDashboardKpiHref('inService'));
                    break;
                case 'pendingApproval':
                    setStatusFilter('AwaitingApproval');
                    router.push('/HRM/Asset/Vehicle?status=AwaitingApproval');
                    break;
                default:
                    break;
            }
        },
        [router, setFleetListTabAndUrl],
    );

    const isSummaryCardActive = useCallback(
        (filterKey) => {
            switch (filterKey) {
                case 'total':
                    return statusFilter === 'All' && fleetListTab === 'active';
                case 'assigned':
                    return statusFilter === 'Assigned';
                case 'unassigned':
                    return statusFilter === 'Unassigned';
                case 'inService':
                    return statusFilter === 'OnService';
                case 'pendingApproval':
                    return statusFilter === 'AwaitingApproval';
                default:
                    return false;
            }
        },
        [statusFilter, fleetListTab],
    );

    const vehicleSummaryLeftCards = useMemo(
        () => [
            { label: 'Total Vehicle', value: vehicleListStats.total, filterKey: 'total', href: '/HRM/Asset/Vehicle' },
            { label: 'Assigned Vehicle', value: vehicleListStats.assigned, filterKey: 'assigned', href: vehicleDashboardKpiHref('assigned') },
            { label: 'Unassigned Vehicle', value: vehicleListStats.unassigned, filterKey: 'unassigned', href: vehicleDashboardKpiHref('unassigned') },
            { label: 'Sold Vehicle', value: vehicleListStats.lossDamage },
            { label: 'Total Vehicle Value', value: vehicleListStats.totalVal, suffix: 'AED' },
            { label: 'Assigned Vehicle Value', value: vehicleListStats.assignedVal, suffix: 'AED' },
            { label: 'Unassigned Vehicle Value', value: vehicleListStats.unassignedVal, suffix: 'AED' },
            { label: 'Sold Vehicle Value', value: vehicleListStats.lossDamageVal, suffix: 'AED' },
        ],
        [vehicleListStats],
    );

    const vehicleSummaryRightCards = useMemo(
        () => [
            { label: 'Warranty', value: vehicleListStats.warranty },
            { label: 'In Service', value: vehicleListStats.inService, filterKey: 'inService', href: vehicleDashboardKpiHref('inService') },
            { label: 'Pending for approval', value: vehicleListStats.pendingApproval, filterKey: 'pendingApproval', href: '/HRM/Asset/Vehicle?status=AwaitingApproval' },
            { label: 'Assigned People', value: vehicleListStats.assignedPeople },
        ],
        [vehicleListStats],
    );

    const formatDate = (value) => {
        if (!value) return '-';
        const d = new Date(value);
        if (Number.isNaN(d.getTime())) return '-';
        return d.toLocaleDateString('en-GB', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
        });
    };

    return (
        <PermissionGuard moduleId="hrm_asset_vehicle" redirectTo="/dashboard">
            <div className="flex min-h-screen w-full max-w-full overflow-x-hidden bg-[#f2f6f9]">
                <Sidebar />
                <div className="flex-1 flex flex-col min-w-0 w-full max-w-full">
                    <Navbar />
                    <div className="p-3 sm:p-5 lg:p-8 w-full max-w-full overflow-x-hidden">

                        {accessServiceOpen ? (
                            <VehicleServiceAccessSummary
                                rows={serviceAccessRows}
                                vehicles={vehicles}
                                reloadToken={serviceListReload}
                            />
                        ) : (
                            <AssetListSummaryPanels
                                leftCards={vehicleSummaryLeftCards}
                                rightCards={vehicleSummaryRightCards}
                                onCardClick={handleSummaryCardClick}
                                isCardActive={isSummaryCardActive}
                                compact
                            />
                        )}

                        {/* Header */}
                        <div className="@container mb-3 sm:mb-4">
                        <div className="flex flex-nowrap items-center gap-[clamp(0.35rem,1cqw,0.75rem)]">
                            <div className="flex shrink-0 items-center gap-[clamp(0.25rem,0.6cqw,0.5rem)]">
                                <h1 className="whitespace-nowrap text-[clamp(0.85rem,1.8cqw,1.25rem)] font-bold leading-none text-gray-800">Vehicle Assets</h1>
                                <span className="whitespace-nowrap rounded-full bg-blue-100 px-[clamp(0.3rem,0.6cqw,0.5rem)] py-0.5 text-[clamp(9px,1.15cqw,11px)] font-semibold text-blue-700">
                                    {vehicles.length}
                                </span>
                            </div>

                            <div className="flex min-w-0 flex-1 flex-nowrap items-center justify-end gap-[clamp(0.25rem,0.65cqw,0.75rem)]">
                                {accessServiceOpen ? (
                                    <button
                                        type="button"
                                        onClick={() => setInitiateServiceOpen(true)}
                                        className="inline-flex shrink-0 items-center whitespace-nowrap rounded-lg bg-blue-600 px-[clamp(0.4rem,0.85cqw,1rem)] py-[clamp(0.28rem,0.4cqw,0.5rem)] text-[clamp(10px,1.2cqw,14px)] font-semibold text-white shadow-sm transition-colors hover:bg-blue-700"
                                    >
                                        Initiate Service
                                    </button>
                                ) : null}
                                <button
                                    type="button"
                                    onClick={refreshGps}
                                    disabled={gpsRefreshing}
                                    className="inline-flex shrink-0 items-center gap-[clamp(0.2rem,0.4cqw,0.5rem)] whitespace-nowrap rounded-lg border border-gray-200 bg-white px-[clamp(0.4rem,0.85cqw,1rem)] py-[clamp(0.28rem,0.4cqw,0.5rem)] text-[clamp(10px,1.2cqw,14px)] font-semibold text-slate-700 shadow-sm transition-colors hover:bg-gray-50 disabled:pointer-events-none disabled:opacity-60"
                                    title="Pull the latest GPS and current KM from Locator"
                                >
                                    <RotateCcw className={`size-[clamp(12px,1.5cqw,16px)] shrink-0 ${gpsRefreshing ? 'animate-spin' : ''}`} />
                                    {gpsRefreshing ? 'Refreshing GPS…' : 'Refresh GPS'}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setVehicleInboxOpen(true)}
                                    onMouseEnter={warmVehicleInboxBadge}
                                    onFocus={warmVehicleInboxBadge}
                                    className="relative inline-flex shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white p-[clamp(0.3rem,0.5cqw,0.5rem)] text-gray-500 shadow-sm transition-colors hover:bg-gray-50 hover:text-gray-700"
                                    title="Vehicle service workflow — pending inbox"
                                >
                                    <Bell className="size-[clamp(14px,1.7cqw,20px)]" />
                                    {vehicleInboxCount > 0 ? (
                                        <span className="absolute -top-1 -right-1 min-w-[1.125rem] h-[1.125rem] px-0.5 rounded-full bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-black leading-none flex items-center justify-center border-2 border-white shadow-sm tabular-nums">
                                            {vehicleInboxCount > 99 ? '99+' : vehicleInboxCount}
                                        </span>
                                    ) : null}
                                </button>

                                <Link
                                    href="/HRM/Asset/Vehicle/dashboard"
                                    className="inline-flex shrink-0 items-center gap-[clamp(0.2rem,0.4cqw,0.5rem)] whitespace-nowrap rounded-lg border border-gray-200 bg-white px-[clamp(0.4rem,0.85cqw,1rem)] py-[clamp(0.28rem,0.4cqw,0.5rem)] text-[clamp(10px,1.2cqw,14px)] font-semibold text-slate-700 shadow-sm transition-colors hover:bg-gray-50"
                                >
                                    <LayoutDashboard className="size-[clamp(13px,1.6cqw,18px)] shrink-0" />
                                    Fleet dashboard
                                </Link>
                                <button
                                    type="button"
                                    onClick={openAccessMenu}
                                    className={`inline-flex shrink-0 items-center gap-[clamp(0.2rem,0.4cqw,0.5rem)] whitespace-nowrap rounded-lg px-[clamp(0.4rem,0.85cqw,1rem)] py-[clamp(0.28rem,0.4cqw,0.5rem)] text-[clamp(10px,1.2cqw,14px)] font-semibold shadow-sm transition-colors ${
                                        accessPanelOpen || accessMenuOpen
                                            ? 'bg-teal-700 text-white hover:bg-teal-800'
                                            : 'bg-teal-600 text-white hover:bg-teal-700'
                                    }`}
                                >
                                    <Car className="size-[clamp(12px,1.5cqw,16px)] shrink-0" />
                                    Vehicle Details
                                    {pendingServiceMenuCount > 0 ? (
                                        <span
                                            className="inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-teal-800 px-1.5 text-[calc(9px*var(--erp-ui))] font-black text-white tabular-nums"
                                            title={`${pendingServiceMenuCount} pending services`}
                                        >
                                            {pendingServiceMenuCount}
                                        </span>
                                    ) : null}
                                </button>

                                <button
                                    onClick={fetchVehicles}
                                    className="shrink-0 rounded-lg border border-gray-200 bg-white p-[clamp(0.3rem,0.5cqw,0.5rem)] text-gray-500 shadow-sm transition-colors hover:bg-gray-50 hover:text-gray-700"
                                    title="Refresh list"
                                >
                                    <RotateCcw className="size-[clamp(13px,1.6cqw,18px)]" />
                                </button>

                                {mounted && canAccessAddVehicle() && (
                                <button
                                    onClick={() => {
                                        setAddVehicleEditId(null);
                                        setIsAddVehicleModalOpen(true);
                                    }}
                                    className="inline-flex shrink-0 items-center gap-[clamp(0.2rem,0.4cqw,0.5rem)] whitespace-nowrap rounded-lg bg-teal-600 px-[clamp(0.4rem,0.85cqw,1rem)] py-[clamp(0.28rem,0.4cqw,0.5rem)] text-[clamp(10px,1.2cqw,14px)] font-semibold text-white shadow-sm transition-colors hover:bg-teal-700"
                                >
                                    <Plus className="size-[clamp(13px,1.6cqw,18px)] shrink-0" />
                                    <span>Add Vehicle</span>
                                </button>
                                )}

                                <div className="relative">
                                    <Search className="pointer-events-none absolute left-[clamp(0.4rem,0.7cqw,0.75rem)] top-1/2 size-[clamp(12px,1.4cqw,16px)] -translate-y-1/2 text-gray-400" />
                                    <input
                                        type="text"
                                        placeholder="Search vehicles..."
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        className="w-[clamp(5.5rem,12cqw,16rem)] min-w-0 rounded-lg border border-gray-200 bg-white py-[clamp(0.28rem,0.4cqw,0.5rem)] pl-[clamp(1.5rem,2.4cqw,2.5rem)] pr-[clamp(0.4rem,0.7cqw,1rem)] text-[clamp(10px,1.2cqw,14px)] shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                                    />
                                </div>

                                <button
                                    onClick={() => setShowFilters((s) => !s)}
                                    className={`relative shrink-0 rounded-lg border bg-white p-[clamp(0.3rem,0.5cqw,0.5rem)] shadow-sm transition-colors ${
                                        statusFilter !== 'All' || fleetListTab === 'sold_total_loss' || modelYearFilter
                                            ? 'text-blue-600 border-blue-200 hover:bg-blue-50'
                                            : 'text-gray-500 border-gray-200 hover:bg-gray-50 hover:text-gray-700'
                                    }`}
                                    title="Filter vehicles by status"
                                >
                                    <Filter className="size-[clamp(13px,1.6cqw,18px)]" />
                                    {(statusFilter !== 'All' || fleetListTab === 'sold_total_loss' || modelYearFilter) && (
                                        <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-blue-500 border-2 border-white" />
                                    )}
                                </button>
                            </div>
                        </div>
                        </div>

                        {accessServiceOpen ? (
                            <VehicleInitiateServiceModal
                                isOpen={initiateServiceOpen}
                                vehicles={vehicles}
                                rows={serviceAccessRows}
                                onClose={() => setInitiateServiceOpen(false)}
                                onSuccess={() => setServiceListReload((value) => value + 1)}
                            />
                        ) : null}

                        {accessServiceOpen ? (
                            <VehicleAccessServicePanel
                                selectedType={selectedAccessServiceType}
                                onSelectType={setSelectedAccessServiceType}
                                onClose={handleAccessOverlayBack}
                                listReturnHref={vehicleListHref}
                                reloadToken={serviceListReload}
                                onRowsChange={setServiceAccessRows}
                            />
                        ) : null}

                        {accessHandoverOpen ? (
                            <VehicleAccessHandoverPanel
                                selectedCategory={selectedHandoverCategory}
                                onSelectCategory={setSelectedHandoverCategory}
                                onClose={handleAccessOverlayBack}
                                listReturnHref={vehicleListHref}
                            />
                        ) : null}

                        {accessFineOpen ? (
                            <VehicleAccessFinePanel
                                selectedType={selectedFineType}
                                onSelectType={setSelectedFineType}
                                onClose={handleAccessOverlayBack}
                                focusVehicleId={fineFocus.vehicleId}
                                focusFineIds={fineFocus.fineIds}
                                focusFrom={fineFocus.from}
                                focusTo={fineFocus.to}
                                focusPlate={fineFocus.plate}
                                listReturnHref={vehicleListHref}
                            />
                        ) : null}

                        {accessFuelOpen ? (
                            <VehicleAccessFuelPanel
                                initialMonthKey={String(searchParams.get('monthKey') || '').trim()}
                                onClose={handleAccessOverlayBack}
                                listReturnHref={vehicleListHref}
                            />
                        ) : null}

                        {accessKmOpen ? (
                            <VehicleKilometersUpdatesPanel
                                initialMonthKey={String(searchParams.get('monthKey') || '').trim()}
                                focusVehicleId={String(searchParams.get('excessVehicle') || '').trim()}
                                focusDate={String(searchParams.get('excessDate') || '').trim()}
                                onClose={handleAccessOverlayBack}
                                listReturnHref={vehicleListHref}
                            />
                        ) : null}

                        {showFilters && !accessPanelOpen && (
                            <div className="@container mb-4 rounded-lg border border-gray-200 bg-white p-[clamp(0.5rem,1.4cqw,1rem)] sm:mb-6">
                                <div className="flex flex-nowrap items-center gap-[clamp(0.35rem,1cqw,1rem)]">
                                    <div
                                        className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5"
                                        role="tablist"
                                        aria-label="Fleet list scope"
                                    >
                                        {canViewActiveFleet ? (
                                        <button
                                            type="button"
                                            role="tab"
                                            aria-selected={fleetListTab === 'active'}
                                            onClick={() => setFleetListTabAndUrl('active')}
                                            className={`whitespace-nowrap rounded-md px-[clamp(0.45rem,1cqw,0.75rem)] py-[clamp(0.25rem,0.4cqw,0.375rem)] text-[clamp(9px,1.15cqw,12px)] font-bold uppercase tracking-wide transition-colors ${
                                                fleetListTab === 'active'
                                                    ? 'bg-blue-600 text-white shadow-sm'
                                                    : 'text-gray-500 hover:text-gray-800'
                                            }`}
                                        >
                                            Active fleet
                                        </button>
                                        ) : null}
                                        {canViewSoldFleet ? (
                                        <button
                                            type="button"
                                            role="tab"
                                            aria-selected={fleetListTab === 'sold_total_loss'}
                                            onClick={() => setFleetListTabAndUrl('sold_total_loss')}
                                            className={`whitespace-nowrap rounded-md px-[clamp(0.45rem,1cqw,0.75rem)] py-[clamp(0.25rem,0.4cqw,0.375rem)] text-[clamp(9px,1.15cqw,12px)] font-bold uppercase tracking-wide transition-colors ${
                                                fleetListTab === 'sold_total_loss'
                                                    ? 'bg-amber-600 text-white shadow-sm'
                                                    : 'text-gray-600 hover:text-gray-900'
                                            }`}
                                        >
                                            Sold &amp; total loss
                                        </button>
                                        ) : null}
                                    </div>
                                    {fleetListTab === 'active' ? (
                                        <>
                                            <span className="shrink-0 whitespace-nowrap text-[clamp(10px,1.2cqw,14px)] font-medium text-gray-700">Filter by</span>
                                            <div className="relative">
                                                <select
                                                    value={statusFilter}
                                                    onChange={(e) => setStatusFilter(e.target.value)}
                                                    className="max-w-[clamp(7rem,20cqw,14rem)] cursor-pointer appearance-none rounded-lg border border-gray-200 bg-white py-[clamp(0.25rem,0.4cqw,0.5rem)] pl-[clamp(0.45rem,0.8cqw,1rem)] pr-8 text-[clamp(10px,1.2cqw,14px)] focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                                                >
                                                    {VEHICLE_STATUS_FILTERS.map((value) => (
                                                        <option key={value} value={value}>
                                                            {VEHICLE_STATUS_LABELS[value]}
                                                        </option>
                                                    ))}
                                                </select>
                                                <svg
                                                    width="16"
                                                    height="16"
                                                    viewBox="0 0 24 24"
                                                    fill="none"
                                                    stroke="currentColor"
                                                    strokeWidth="2"
                                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                                                >
                                                    <polyline points="6 9 12 15 18 9"></polyline>
                                                </svg>
                                            </div>
                                        </>
                                    ) : (
                                        <span className="min-w-0 flex-1 truncate text-[clamp(10px,1.15cqw,12px)] text-gray-600" title="Quick view: only Sold and Total loss vehicles. They also appear on Active fleet.">
                                            Quick view: only <strong className="text-gray-800">Sold</strong> and{' '}
                                            <strong className="text-gray-800">Total loss</strong> vehicles. They also
                                            appear on Active fleet (use the Sold / Total loss filters).
                                        </span>
                                    )}
                                    {modelYearFilter ? (
                                        <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800">
                                            Model year {modelYearFilter}
                                            <button
                                                type="button"
                                                onClick={() => setModelYearFilter('')}
                                                className="text-teal-600 hover:text-teal-900"
                                                title="Clear model year filter"
                                            >
                                                ×
                                            </button>
                                        </span>
                                    ) : null}
                                    {(statusFilter !== 'All' || fleetListTab === 'sold_total_loss' || modelYearFilter) && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setStatusFilter('All');
                                                setModelYearFilter('');
                                                setFleetListTabAndUrl('active');
                                            }}
                                            className="text-xs sm:text-sm text-gray-600 hover:text-gray-800 font-medium"
                                        >
                                            Clear filters
                                        </button>
                                    )}
                                    <span className="ml-auto shrink-0 whitespace-nowrap text-[clamp(10px,1.15cqw,12px)] font-medium tabular-nums text-gray-500">
                                        {filteredVehicles.length} of {vehicles.length}
                                    </span>
                                </div>
                            </div>
                        )}

                        {!accessPanelOpen ? (
                        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden w-full max-w-full">
                            <div className="overflow-x-auto w-full max-w-full">
                                <table className="w-full min-w-[980px] table-auto text-left border-collapse text-[calc(11px*var(--erp-ui))] sm:text-xs">
                                    <thead>
                                        <tr className="bg-gray-50/50 border-b border-gray-100 text-[calc(9px*var(--erp-ui))] sm:text-[calc(10px*var(--erp-ui))] uppercase text-gray-500 font-semibold tracking-wider">
                                            <th className="px-2 sm:px-3 py-2 sm:py-2.5 whitespace-nowrap w-10 sm:w-12">
                                                SL
                                            </th>
                                            {VEHICLE_LIST_COLUMNS.map((column) => {
                                                const isActive = sortKey === column.key;
                                                return (
                                                    <th
                                                        key={column.key}
                                                        className="relative px-2 sm:px-3 py-2 sm:py-2.5 whitespace-nowrap"
                                                    >
                                                        <button
                                                            type="button"
                                                            onClick={() => handleSort(column.key)}
                                                            className={`inline-flex items-center gap-1 hover:text-gray-700 ${
                                                                isActive ? 'text-teal-700' : ''
                                                            }`}
                                                            title={`Sort by ${column.label}`}
                                                            aria-label={`Sort by ${column.label}${
                                                                isActive
                                                                    ? sortDirection === 'asc'
                                                                        ? ', ascending'
                                                                        : ', descending'
                                                                    : ''
                                                            }`}
                                                        >
                                                            {column.label}
                                                            {column.key === 'serviceStatus' && pendingServiceStatusCount > 0 ? (
                                                                <span
                                                                    className="ml-1 inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-red-100 px-1.5 py-0.5 text-[calc(9px*var(--erp-ui))] font-black text-red-600 tabular-nums"
                                                                    title={`${pendingServiceStatusCount} pending services`}
                                                                >
                                                                    {pendingServiceStatusCount}
                                                                </span>
                                                            ) : null}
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
                                            })}
                                            {showVehicleRowActions && <th className="px-2 sm:px-3 py-2 sm:py-2.5 text-right w-14 sm:w-20" />}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-50">
                                        {loading && vehicles.length === 0 ? (
                                            <>
                                                {Array.from({ length: 8 }).map((_, i) => (
                                                    <tr key={`sk-${i}`} className="animate-pulse">
                                                        {Array.from({ length: tableColSpan }).map((__, j) => (
                                                            <td key={j} className="px-2 sm:px-3 py-2.5">
                                                                <div className="h-3 rounded bg-gray-100 w-[70%]" />
                                                            </td>
                                                        ))}
                                                    </tr>
                                                ))}
                                            </>
                                        ) : vehicles.length === 0 ? (
                                            <tr>
                                                <td colSpan={tableColSpan} className="px-4 sm:px-6 py-8 sm:py-12 text-center text-gray-500">
                                                    <div className="flex flex-col items-center gap-3">
                                                        <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center text-gray-400">
                                                            <Truck size={24} />
                                                        </div>
                                                        <p className="font-medium">No vehicles found</p>
                                                        <p className="text-xs text-gray-400">Add assets with type "Vehicle" to see them here.</p>
                                                    </div>
                                                </td>
                                            </tr>
                                        ) : filteredVehicles.length === 0 ? (
                                            <tr>
                                                <td colSpan={tableColSpan} className="px-4 sm:px-6 py-8 sm:py-12 text-center text-gray-500">
                                                    <div className="flex flex-col items-center gap-3">
                                                        <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center text-gray-400">
                                                            <Filter size={22} />
                                                        </div>
                                                        <p className="font-medium">No vehicles match the current filter</p>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setSearchQuery('');
                                                                setStatusFilter('All');
                                                                setModelYearFilter('');
                                                                setFleetListTabAndUrl('active');
                                                            }}
                                                            className="text-xs font-bold text-blue-600 hover:underline"
                                                        >
                                                            Clear filters
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ) : (
                                            sortedFilteredVehicles.map((vehicle, index) => {
                                                const isLocatorOnly = vehicle.isLocatorOnly === true;
                                                const locatorDeviceId = vehicle.locator?.deviceId;
                                                const locatorNameParam = vehicle.locator?.deviceName
                                                    ? `?locatorName=${encodeURIComponent(vehicle.locator.deviceName)}`
                                                    : '';
                                                const vehicleHref =
                                                    isLocatorOnly && locatorDeviceId != null
                                                        ? `/HRM/Asset/Vehicle/details/locator-${locatorDeviceId}${locatorNameParam}`
                                                        : `/HRM/Asset/Vehicle/details/${vehicle._id}`;
                                                const listReturn = vehicleListHref;
                                                const showRowDelete =
                                                    !isLocatorOnly &&
                                                    canDeleteVehicleFromList &&
                                                    !String(vehicle._id).startsWith('locator-');
                                                const deleteNeedsHr = isVehicleProfileActivationActive(vehicle);
                                                const displayKm =
                                                    vehicle.locator?.currentKilometer != null
                                                        ? vehicle.locator.currentKilometer
                                                        : vehicle.currentKilometer;
                                                const gpsStatus = vehicle.locator?.gpsStatus || '';
                                                const gpsConnected = isVehicleGpsConnected(vehicle);

                                                const row = (
                                                    <tr
                                                        className="hover:bg-blue-50/30 transition-colors group cursor-pointer"
                                                    >
                                                        <td className="px-2 sm:px-3 py-1.5 sm:py-2 whitespace-nowrap tabular-nums text-gray-500 font-semibold text-[calc(11px*var(--erp-ui))] sm:text-xs">
                                                            {index + 1}
                                                        </td>
                                                        <td className="px-2 sm:px-3 py-1.5 sm:py-2 whitespace-nowrap">
                                                            <span className="font-semibold text-gray-800 text-[calc(11px*var(--erp-ui))] sm:text-xs whitespace-nowrap">
                                                                {vehicle.assetId || '-'}
                                                            </span>
                                                        </td>
                                                        <td className="px-2 sm:px-3 py-1.5 sm:py-2 text-[calc(11px*var(--erp-ui))] sm:text-xs font-medium text-gray-700 whitespace-nowrap">
                                                            {vehicle.plateEmirate || vehicle.plateNumber ? (
                                                                <VehiclePlateThumbnail
                                                                    plateEmirate={vehicle.plateEmirate}
                                                                    plateNumber={vehicle.plateNumber}
                                                                    size="compact"
                                                                />
                                                            ) : (
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => openInactiveVehicleEdit(vehicle, e)}
                                                                    className="inline-flex items-center px-2 py-1 rounded-md text-[calc(10px*var(--erp-ui))] font-semibold text-gray-400 bg-gray-50 ring-1 ring-gray-200 hover:bg-gray-100 hover:text-gray-600 transition-colors whitespace-nowrap"
                                                                >
                                                                    No plate
                                                                </button>
                                                            )}
                                                        </td>
                                                        <td className="px-2 sm:px-3 py-1.5 sm:py-2 text-[calc(11px*var(--erp-ui))] sm:text-xs text-gray-600 whitespace-nowrap">
                                                            {vehicle.modelYear || '-'}
                                                        </td>
                                                        <td className="px-2 sm:px-3 py-1.5 sm:py-2 text-[calc(11px*var(--erp-ui))] sm:text-xs text-gray-600 font-mono whitespace-nowrap">
                                                            {displayKm != null && displayKm !== '' ? (
                                                                <span title={gpsStatus ? `GPS: ${gpsStatus}` : undefined}>
                                                                    {Number(displayKm).toLocaleString()} km
                                                                </span>
                                                            ) : (
                                                                '-'
                                                            )}
                                                        </td>
                                                        <td className="px-2 sm:px-3 py-1.5 sm:py-2 text-[calc(11px*var(--erp-ui))] sm:text-xs text-gray-600 whitespace-nowrap">
                                                            {formatDate(
                                                                vehicle.registrationExpiryDate ||
                                                                    vehicle.registrationExpiry ||
                                                                    vehicle.documents?.find?.(
                                                                        (d) =>
                                                                            String(d?.type || '')
                                                                                .toLowerCase()
                                                                                .includes('registration'),
                                                                    )?.expiryDate,
                                                            )}
                                                        </td>

                                                        <td className="px-2 sm:px-3 py-1.5 sm:py-2 whitespace-nowrap">
                                                            <span
                                                                className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[calc(9px*var(--erp-ui))] font-bold uppercase tracking-wide whitespace-nowrap ${
                                                                    gpsConnected
                                                                        ? 'bg-teal-50 text-teal-800 ring-1 ring-teal-200'
                                                                        : 'bg-slate-100 text-slate-600 ring-1 ring-slate-200'
                                                                }`}
                                                                title={gpsConnected && gpsStatus ? gpsStatus : undefined}
                                                            >
                                                                {gpsConnected ? 'Connected' : 'Not connected'}
                                                            </span>
                                                        </td>

                                                        <td className="px-2 sm:px-3 py-1.5 sm:py-2 whitespace-nowrap">
                                                            <span
                                                                className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[calc(9px*var(--erp-ui))] font-bold uppercase tracking-wide whitespace-nowrap ${vehicleProfileStatusBadgeClass(vehicle)}`}
                                                            >
                                                                {getVehicleProfileStatusLabel(vehicle)}
                                                            </span>
                                                        </td>

                                                        <td className="px-2 sm:px-3 py-1.5 sm:py-2 whitespace-nowrap">
                                                            <VehicleListAssignmentStatusCell vehicle={vehicle} />
                                                        </td>
                                                        <td className="px-2 sm:px-3 py-1.5 sm:py-2 whitespace-nowrap">
                                                            <VehicleListServiceStatusCell vehicle={vehicle} />
                                                        </td>
                                                        {showVehicleRowActions && (
                                                            <td className="px-2 sm:px-3 py-1.5 sm:py-2 whitespace-nowrap">
                                                                <div className="flex items-center justify-end gap-2">
                                                                    {canEditInactiveVehicleFromList &&
                                                                        isVehicleProfileInactiveForListEdit(vehicle) && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={(e) => openInactiveVehicleEdit(vehicle, e)}
                                                                                className="p-1 text-gray-400 hover:text-blue-500 hover:bg-blue-50 rounded-lg transition-all"
                                                                                title="Edit vehicle profile"
                                                                            >
                                                                                <Pencil size={18} />
                                                                            </button>
                                                                        )}
                                                                    {showRowDelete && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                setDeleteConfirm({ isOpen: true, vehicle });
                                                                            }}
                                                                            className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all"
                                                                            title={
                                                                                deleteNeedsHr
                                                                                    ? 'Request delete (HR approval required for active vehicles)'
                                                                                    : 'Delete vehicle'
                                                                            }
                                                                        >
                                                                            <Trash2 size={18} />
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            </td>
                                                        )}
                                                    </tr>
                                                );

                                                return (
                                                    <ListTableRowLink
                                                        key={vehicle._id}
                                                        href={vehicleHref}
                                                        enabled
                                                        router={router}
                                                        listReturnHref={listReturn}
                                                    >
                                                        {row}
                                                    </ListTableRowLink>
                                                );
                                            })
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                        ) : null}
                    </div>
                </div>
            </div>
            <VehicleAccessMenuModal
                open={accessMenuOpen}
                onClose={closeAccessMenu}
                showFuel={canAccessAddFuel() || canManageFuel}
                activePanel={
                    accessServiceOpen
                        ? 'service'
                        : accessHandoverOpen
                          ? 'handover'
                          : accessFineOpen
                            ? 'fine'
                            : accessFuelOpen
                              ? 'fuel'
                              : accessKmOpen
                                ? 'kilometers'
                                : null
                }
                pendingCounts={{
                    service: pendingServiceMenuCount,
                    handover: pendingHandoverCount,
                    fine: pendingFineCount,
                    fuel: pendingFuelCount,
                }}
                listHref={buildVehicleListHref({
                    searchQuery,
                    statusFilter,
                    fleetListTab,
                    modelYearFilter,
                })}
                onSelect={openAccessPath}
            />
            <PendingAssetRequestsModal
                isOpen={vehicleInboxOpen}
                inboxScope="vehicle"
                onPendingInboxCount={setVehicleInboxCount}
                onClose={() => {
                    setVehicleInboxOpen(false);
                    fetchVehicleInboxCount();
                }}
                onRefreshParent={() => {
                    fetchVehicles();
                    fetchVehicleInboxCount({ force: true });
                }}
            />

            {isAddVehicleModalOpen && (
                <AddVehicleModal
                    isOpen={isAddVehicleModalOpen}
                    editAssetId={addVehicleEditId}
                    modalTitle={addVehicleModalTitle}
                    isLocatorSetup={Boolean(addVehicleModalTitle)}
                    onClose={() => {
                        setIsAddVehicleModalOpen(false);
                        setAddVehicleEditId(null);
                        setAddVehicleModalTitle(undefined);
                    }}
                    onSuccess={() => {
                        fetchVehicles();
                        setAddVehicleEditId(null);
                        setAddVehicleModalTitle(undefined);
                        toast({
                            title: 'Success',
                            description: addVehicleEditId
                                ? 'Vehicle details saved.'
                                : 'Vehicle added successfully.',
                        });
                    }}
                />
            )}

            <AlertDialog
                open={deleteConfirm.isOpen}
                onOpenChange={(open) => !open && setDeleteConfirm({ isOpen: false, vehicle: null })}
            >
                <AlertDialogContent className="bg-white rounded-[24px]">
                    <AlertDialogHeader>
                        <AlertDialogTitle className="text-xl font-bold">Delete vehicle</AlertDialogTitle>
                        <AlertDialogDescription className="text-sm text-gray-500">
                            {isVehicleProfileActivationActive(deleteConfirm.vehicle) ? (
                                <>
                                    Request deletion of{' '}
                                    <span className="font-bold text-gray-900">
                                        {deleteConfirm.vehicle?.assetId ||
                                            deleteConfirm.vehicle?.plateNumber ||
                                            'this vehicle'}
                                    </span>
                                    ? Active vehicles require HR approval before they are removed.
                                </>
                            ) : (
                                <>
                                    Permanently delete{' '}
                                    <span className="font-bold text-gray-900">
                                        {deleteConfirm.vehicle?.assetId ||
                                            deleteConfirm.vehicle?.plateNumber ||
                                            'this vehicle'}
                                    </span>
                                    ? Inactive vehicles can be deleted without HR approval. This cannot be undone.
                                </>
                            )}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="gap-2">
                        <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={(e) => {
                                e.preventDefault();
                                handleDeleteVehicle();
                            }}
                            className="bg-red-600 hover:bg-red-700 text-white rounded-xl"
                        >
                            Delete
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </PermissionGuard>
    );
}

export default function VehicleAssetPage() {
    return (
        <Suspense
            fallback={
                <div className="flex min-h-screen w-full bg-[#F2F6F9] items-center justify-center">
                    <div className="w-8 h-8 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" />
                </div>
            }
        >
            <VehicleAssetPageContent />
        </Suspense>
    );
}
