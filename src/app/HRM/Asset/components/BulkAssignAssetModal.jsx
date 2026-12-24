'use client';

import { useState, useEffect, useMemo } from 'react';
import Select from 'react-select';
import { X, UserPlus, CheckCircle2, Trash2, Plus, Table, User, Package, Camera, Image as ImageIcon, Building2 } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { ERP_JPEG_ACCEPT, validateErpJpegFile } from '@/utils/uploadFileTypes';
import { isPoolAssignableAssetStatus } from '@/utils/assetStatusHelpers';
import { hasPositiveAssetValue, ZERO_ASSET_VALUE_TRANSFER_MESSAGE } from '../utils/canPerformAssetAction';
import BulkAssetCheckboxList from './BulkAssetCheckboxList';

function typeIdStr(a) {
    const t = a?.typeId;
    if (t && typeof t === 'object' && t._id != null) return String(t._id);
    if (t != null && t !== '') return String(t);
    return '';
}
function typeLabel(a) {
    if (a?.typeId && typeof a.typeId === 'object' && a.typeId.name) {
        const s = String(a.typeId.name).trim();
        if (s && s !== '-') return s;
    }
    if (a?.type != null) {
        const s = String(a.type).trim();
        if (s && s !== '-') return s;
    }
    return '';
}
function categoryIdStr(a) {
    const c = a?.categoryId;
    if (c && typeof c === 'object' && c._id != null) return String(c._id);
    if (c != null && c !== '') return String(c);
    return '';
}
function categoryLabel(a) {
    if (a?.categoryId && typeof a.categoryId === 'object' && a.categoryId.name) {
        const s = String(a.categoryId.name).trim();
        if (s && s !== '-') return s;
    }
    if (a?.category != null) {
        const s = String(a.category).trim();
        if (s && s !== '-') return s;
    }
    return '';
}
/** Stable value for react-select: prefer Mongo id, else normalized display name */
function typeFilterKey(a) {
    const id = typeIdStr(a);
    if (id) return `id:${id}`;
    const n = typeLabel(a);
    return n ? `n:${n}` : 'n:—';
}
function categoryFilterKey(a) {
    const id = categoryIdStr(a);
    if (id) return `id:${id}`;
    const n = categoryLabel(a);
    return n ? `n:${n}` : 'n:—';
}
/** Match type filter: by id on asset, or by resolving catalog type row + comparing display names (fallback when ids differ / missing). */
function assetMatchesTypeKey(a, key, catalogList = []) {
    if (!key) return false;
    if (typeFilterKey(a) === key) return true;
    if (!key.startsWith('id:')) return false;
    const wantId = key.slice(3);
    if (typeIdStr(a) && typeIdStr(a) === wantId) return true;
    const row =
        catalogList.find((r) => r.assetId?.startsWith('asset-type-') && String(r._id) === wantId) ||
        catalogList.find(
            (r) =>
                String(r._id) === wantId &&
                r.type != null &&
                r.category == null &&
                r.name == null &&
                r.status == null
        );
    if (!row) return false;
    const want = String(row.type || '').trim();
    const got = typeLabel(a);
    return Boolean(want && got && want === got);
}

function assetMatchesCategoryKey(a, key, catalogList = []) {
    if (!key) return false;
    if (categoryFilterKey(a) === key) return true;
    if (!key.startsWith('id:')) return false;
    const wantId = key.slice(3);
    if (categoryIdStr(a) && categoryIdStr(a) === wantId) return true;
    const row =
        catalogList.find((r) => r.assetId?.startsWith('asset-cat-') && String(r._id) === wantId) ||
        catalogList.find(
            (r) =>
                String(r._id) === wantId &&
                r.category != null &&
                r.type != null &&
                r.name == null &&
                r.status == null
        );
    if (!row) return false;
    const want = String(row.category || '').trim();
    const got = categoryLabel(a);
    return Boolean(want && got && want === got);
}

const selectControlStyles = {
    control: (base) => ({
        ...base,
        borderColor: '#e2e8f0',
        borderRadius: '0.75rem',
        paddingTop: '4px',
        paddingBottom: '4px',
        '&:hover': { borderColor: '#3b82f6' }
    }),
    menu: (base) => ({ ...base, zIndex: 9999 })
};

export default function BulkAssignAssetModal({
    isOpen,
    onClose,
    selectedAssets = [],
    allAvailableAssets = [],
    onUpdate,
    /** 'assign' = pool Unassigned/Returned; 'reassign' = currently Assigned assets of a holder */
    mode = 'assign',
    /** Display name of the current holder whose Assigned assets are being reassigned */
    sourceHolderLabel = '',
    poolLoading = false,
}) {
    const isReassignMode = mode === 'reassign';
    const { toast } = useToast();
    const [loading, setLoading] = useState(false);
    const [employees, setEmployees] = useState([]);
    const [companies, setCompanies] = useState([]);
    const [companyAllocationAllowed, setCompanyAllocationAllowed] = useState(true);
    const [companyAllocationMessage, setCompanyAllocationMessage] = useState('');
    /** Full unified list from GET /AssetType (type + category rows) so Type/Category lists are not limited to the unassigned pool. */
    const [catalogList, setCatalogList] = useState([]);
    const [catalogLoading, setCatalogLoading] = useState(false);

    // Assignment Builder State
    const [stagedAssignments, setStagedAssignments] = useState([]);
    const [checkedAssetIds, setCheckedAssetIds] = useState([]);
    const [formState, setFormState] = useState({
        targetAssetId: '',
        assignedTo: '',
        assignedToType: 'Employee',
        assignmentType: 'Permanent',
        assignedDays: '',
        assetPhoto: '',
        filterTypeKey: '',
        filterCategoryKey: ''
    });

    useEffect(() => {
        if (isOpen) {
            fetchEmployees();
            fetchCompanies();
            axiosInstance
                .get('/AssetItem/company-allocation/coordinator', { skipToast: true })
                .then((res) => {
                    const allowed = !!res.data?.canAllocateToCompany;
                    setCompanyAllocationAllowed(allowed);
                    setCompanyAllocationMessage(res.data?.message || '');
                })
                .catch(() => {
                    setCompanyAllocationAllowed(false);
                    setCompanyAllocationMessage(
                        'No Assigned User or Admin in Flowchart. Configure one in Settings → Flowchart before allocating to a company.'
                    );
                });
            setStagedAssignments([]);
            setFormState({
                targetAssetId: '',
                assignedTo: '',
                assignedToType: 'Employee',
                assignmentType: 'Permanent',
                assignedDays: '',
                assetPhoto: '',
                filterTypeKey: '',
                filterCategoryKey: ''
            });
        }
    }, [isOpen]);

    const selectedAssetsKey = (selectedAssets || [])
        .map((asset) => String(asset?._id || asset?.id || ''))
        .filter(Boolean)
        .join(',');

    useEffect(() => {
        if (!isOpen) return;
        setCheckedAssetIds(selectedAssetsKey ? selectedAssetsKey.split(',') : []);
    }, [isOpen, selectedAssetsKey]);

    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;
        (async () => {
            setCatalogLoading(true);
            try {
                const res = await axiosInstance.get('/AssetType', { params: { scope: 'tools' } });
                if (!cancelled) {
                    setCatalogList(Array.isArray(res.data) ? res.data : []);
                }
            } catch {
                if (!cancelled) setCatalogList([]);
            } finally {
                if (!cancelled) setCatalogLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [isOpen]);

    const fetchEmployees = async () => {
        try {
            const response = await axiosInstance.get('/employee');
            setEmployees(response.data.employees || []);
        } catch (error) {
            toast({ variant: "destructive", title: "Error", description: "Failed to load employees" });
        }
    };

    const fetchCompanies = async () => {
        try {
            const response = await axiosInstance.get('/Company');
            setCompanies(response.data.companies || response.data || []);
        } catch (error) {
            toast({ variant: "destructive", title: "Error", description: "Failed to load companies" });
        }
    };

    const isEligiblePoolAsset = (a) => {
        const status = String(a?.status || '').trim();
        if (isReassignMode) return status === 'Assigned';
        return isPoolAssignableAssetStatus(status);
    };

    const validateStagedAssetsAgainstLivePool = async (rows) => {
        const res = await axiosInstance.get('/AssetType', { params: { scope: 'tools' }, skipToast: true });
        const catalog = Array.isArray(res.data) ? res.data : [];
        const byId = new Map(
            catalog
                .filter((row) => row?._id && String(row.assetId || '').startsWith('VEGA-ASSET-'))
                .map((row) => [String(row._id), row]),
        );

        const invalid = [];
        for (const row of rows) {
            const id = String(row?.asset?._id || '');
            if (!id) continue;
            const fresh = byId.get(id);
            const status = String(fresh?.status ?? row?.asset?.status ?? '').trim();
            if (!isEligiblePoolAsset({ status })) {
                invalid.push(fresh?.assetId || fresh?.name || id);
            }
        }
        return invalid;
    };

    const eligiblePool = useMemo(() => {
        return (allAvailableAssets.length > 0 ? allAvailableAssets : selectedAssets).filter(isEligiblePoolAsset);
    }, [selectedAssets, allAvailableAssets, isReassignMode]);

    const hasBulkEligiblePool = useMemo(() => eligiblePool.length >= 1, [eligiblePool]);

    const typeOptions = useMemo(() => {
        if (!hasBulkEligiblePool) return [];

        const sortOpts = (arr) =>
            [...arr].sort((x, y) => x.label.localeCompare(y.label, undefined, { sensitivity: 'base' }));

        const map = new Map();
        for (const a of eligiblePool) {
            const hasCategory =
                (a?.categoryId && typeof a.categoryId === 'object' && String(a.categoryId?.name || '').trim() !== '') ||
                String(a?.category || '').trim() !== '';
            if (!hasCategory) continue;
            const value = typeFilterKey(a);
            const label = typeLabel(a) || '—';
            if (!map.has(value)) map.set(value, { value, label });
        }
        return sortOpts([...map.values()]);
    }, [eligiblePool, hasBulkEligiblePool]);

    const categoryOptions = useMemo(() => {
        if (!formState.filterTypeKey || !hasBulkEligiblePool) return [];

        const sortOpts = (arr) =>
            [...arr].sort((x, y) => x.label.localeCompare(y.label, undefined, { sensitivity: 'base' }));

        const ofType = eligiblePool.filter((a) => assetMatchesTypeKey(a, formState.filterTypeKey, catalogList));
        const map = new Map();
        for (const a of ofType) {
            const value = categoryFilterKey(a);
            const label = categoryLabel(a) || '—';
            if (label === '—') continue;
            if (!map.has(value)) map.set(value, { value, label });
        }
        return sortOpts([...map.values()]);
    }, [catalogList, eligiblePool, formState.filterTypeKey, hasBulkEligiblePool]);

    // Eligible pool + type + category + not already staged
    const availableAssets = useMemo(() => {
        if (!hasBulkEligiblePool) return [];

        const stagedIds = new Set(stagedAssignments.map((s) => String(s.asset._id)));
        let list = eligiblePool.filter((a) => !stagedIds.has(String(a._id)));
        if (formState.filterTypeKey) {
            list = list.filter((a) => assetMatchesTypeKey(a, formState.filterTypeKey, catalogList));
        }
        if (formState.filterCategoryKey) {
            list = list.filter((a) => assetMatchesCategoryKey(a, formState.filterCategoryKey, catalogList));
        }
        return list;
    }, [eligiblePool, stagedAssignments, formState.filterTypeKey, formState.filterCategoryKey, catalogList, hasBulkEligiblePool]);

    const handleAddAssignment = () => {
        if (formState.assignedToType === 'Company' && !companyAllocationAllowed) {
            return toast({
                variant: 'destructive',
                title: 'Company allocation blocked',
                description:
                    companyAllocationMessage ||
                    'Assign an Assigned User or Admin in Settings → Flowchart before allocating assets to a company.',
            });
        }
        if (!formState.filterTypeKey) {
            return toast({ variant: 'destructive', title: 'Wait!', description: 'Please select an asset type first.' });
        }
        if (!formState.filterCategoryKey) {
            return toast({ variant: 'destructive', title: 'Wait!', description: 'Please select a category under that type.' });
        }
        if (!formState.targetAssetId) {
            return toast({ variant: "destructive", title: "Wait!", description: "Please select an asset." });
        }
        const lockedType =
            stagedAssignments.length > 0 ? stagedAssignments[0].assigneeType : formState.assignedToType;
        const lockedAssigneeId =
            stagedAssignments.length > 0
                ? stagedAssignments[0].assigneeType === 'Employee'
                    ? stagedAssignments[0].employee?._id
                    : stagedAssignments[0].company?._id
                : formState.assignedTo;
        if (!lockedAssigneeId) {
            return toast({
                variant: "destructive",
                title: "Wait!",
                description: lockedType === 'Company' ? "Please select a company." : "Please select an employee."
            });
        }
        if (stagedAssignments.length > 0) {
            if (formState.assignedToType !== lockedType) {
                return toast({
                    variant: "destructive",
                    title: "Wait!",
                    description: "Remove all staged rows to change assignment target type."
                });
            }
            if (String(lockedAssigneeId) !== String(formState.assignedTo)) {
                return toast({
                    variant: "destructive",
                    title: "Wait!",
                    description: "Target must match the assignee locked by your staged rows."
                });
            }
        }
        if (formState.assignmentType === 'Temporary') {
            if (!formState.assignedDays) {
                return toast({ variant: "destructive", title: "Wait!", description: "Please specify duration." });
            }
        }

        let employee = null;
        let company = null;
        if (lockedType === 'Company') {
            company = companies.find((c) => String(c._id) === String(lockedAssigneeId));
            if (!company) {
                return toast({ variant: "destructive", title: "Error", description: "Could not resolve the selected company." });
            }
        } else {
            employee = employees.find((e) => String(e._id) === String(lockedAssigneeId));
            if (!employee) {
                return toast({ variant: "destructive", title: "Error", description: "Could not resolve the selected employee." });
            }
        }

        const pool = eligiblePool;
        const asset = pool.find(
            (a) =>
                String(a._id) === String(formState.targetAssetId) &&
                assetMatchesTypeKey(a, formState.filterTypeKey, catalogList) &&
                assetMatchesCategoryKey(a, formState.filterCategoryKey, catalogList)
        );

        if (!asset) return;
        if (!isEligiblePoolAsset(asset)) {
            return toast({
                variant: 'destructive',
                title: 'Invalid asset',
                description: isReassignMode
                    ? 'Only assets with status Assigned can be bulk reassigned.'
                    : 'Only Unassigned or Returned assets can be assigned from the pool.',
            });
        }

        if (isReassignMode && lockedType === 'Employee') {
            const currentHolderId = asset?.assignedTo?._id ?? asset?.assignedTo;
            if (currentHolderId && String(currentHolderId) === String(lockedAssigneeId)) {
                return toast({
                    variant: 'destructive',
                    title: 'Same holder',
                    description: 'Choose a different employee — this asset is already assigned to them.',
                });
            }
        }

        if (stagedAssignments.some((row) => String(row.asset._id) === String(asset._id))) {
            return toast({
                variant: 'destructive',
                title: 'Already staged',
                description: `${asset.assetId || asset.name || 'This asset'} is already in the assignment list.`,
            });
        }

        const newAssignment = {
            asset,
            assigneeType: lockedType,
            employee,
            company,
            assignmentType: formState.assignmentType,
            assignedDays: formState.assignedDays,
            assetPhoto: formState.assetPhoto,
            id: Math.random().toString(36).substr(2, 9) // Local UI ID
        };

        setStagedAssignments([...stagedAssignments, newAssignment]);
        // After adding a row, clear type/category/asset pickers so the next row starts fresh.
        setFormState((prev) => ({
            ...prev,
            filterTypeKey: '',
            filterCategoryKey: '',
            targetAssetId: '',
            assetPhoto: ''
        }));
    };

    const removeStaged = (id) => {
        const row = stagedAssignments.find((s) => s.id === id);
        setStagedAssignments(stagedAssignments.filter((s) => s.id !== id));
        const assetId = row?.asset?._id || row?.asset?.id;
        if (assetId) {
            setCheckedAssetIds((prev) => prev.filter((value) => String(value) !== String(assetId)));
        }
    };

    useEffect(() => {
        if (!isOpen || !isReassignMode) return;
        if (!formState.assignedTo) {
            setStagedAssignments([]);
            return;
        }

        let employee = null;
        let company = null;
        if (formState.assignedToType === 'Company') {
            company = companies.find((c) => String(c._id) === String(formState.assignedTo)) || null;
            if (!company) return;
        } else {
            employee = employees.find((e) => String(e._id) === String(formState.assignedTo)) || null;
            if (!employee) return;
        }

        const checked = new Set((checkedAssetIds || []).map(String));
        const next = eligiblePool
            .filter((asset) => checked.has(String(asset._id || asset.id)))
            .map((asset) => ({
                asset,
                assigneeType: formState.assignedToType,
                employee,
                company,
                assignmentType: formState.assignmentType,
                assignedDays: formState.assignedDays,
                assetPhoto: formState.assetPhoto,
                id: String(asset._id || asset.id),
            }));
        setStagedAssignments(next);
    }, [
        isOpen,
        isReassignMode,
        formState.assignedTo,
        formState.assignedToType,
        formState.assignmentType,
        formState.assignedDays,
        formState.assetPhoto,
        checkedAssetIds,
        eligiblePool,
        employees,
        companies,
    ]);

    const handleProcessAll = async () => {
        if (stagedAssignments.length === 0) {
            return toast({ variant: "destructive", title: "Error", description: "Your assignment list is empty." });
        }

        // Proactive Signature Check
        try {
            const userData = JSON.parse(localStorage.getItem('user') || '{}');
            const empId = userData.employeeObjectId;

            if (empId) {
                const empRes = await axiosInstance.get(`/employee/${empId}`);
                // API returns { message, employee: {...} } so we need to access .employee
                const empData = empRes.data.employee || empRes.data;

                if (!empData?.signature?.url) {
                    return toast({
                        variant: "destructive",
                        title: "Signature Required",
                        description: "You must set up your digital signature in your profile settings before assigning assets."
                    });
                }
            }
        } catch (err) {
        }

        setLoading(true);
        try {
            const staleAssets = await validateStagedAssetsAgainstLivePool(stagedAssignments);
            if (staleAssets.length > 0) {
                setLoading(false);
                return toast({
                    variant: 'destructive',
                    title: isReassignMode ? 'Reassign blocked' : 'Assignment blocked',
                    description: isReassignMode
                        ? `These assets are no longer Assigned (refresh the list and try again): ${staleAssets.join(', ')}`
                        : `These assets are no longer Unassigned/Returned (refresh the list and try again): ${staleAssets.join(', ')}`,
                });
            }

            const zeroValueAssets = stagedAssignments
                .filter((row) => !hasPositiveAssetValue(row.asset))
                .map((row) => row.asset?.assetId || row.asset?._id)
                .filter(Boolean);
            if (zeroValueAssets.length > 0) {
                setLoading(false);
                return toast({
                    variant: 'destructive',
                    title: isReassignMode ? 'Reassign blocked' : 'Assignment blocked',
                    description: `${ZERO_ASSET_VALUE_TRANSFER_MESSAGE} (${zeroValueAssets.join(', ')})`,
                });
            }

            if (isReassignMode) {
                const items = stagedAssignments.map((row) => ({
                    assetId: row.asset._id,
                    assignedTo: row.assigneeType === 'Employee' ? row.employee?._id : row.company?._id,
                    assignedToType: row.assigneeType,
                    assignmentType: row.assignmentType,
                    assignedDays: row.assignmentType === 'Temporary' ? row.assignedDays : undefined,
                    assetPhoto: row.assetPhoto,
                }));
                const response = await axiosInstance.put('/AssetItem/bulk/reassign', { items });
                toast({
                    title: 'Success',
                    description: response?.data?.message || `Successfully reassigned ${items.length} asset(s).`,
                });
                if (onUpdate) onUpdate();
                onClose();
                return;
            }

            const groups = stagedAssignments.reduce((acc, curr) => {
                const targetId =
                    curr.assigneeType === 'Employee' ? curr.employee._id : curr.company._id;
                const key = `${curr.assigneeType}-${targetId}-${curr.assignmentType}-${curr.assignedDays || ''}`;
                if (!acc[key]) {
                    acc[key] = {
                        assigneeType: curr.assigneeType,
                        assetIds: [],
                        assignedTo: targetId,
                        assignmentType: curr.assignmentType,
                        assignedDays: curr.assignedDays,
                        assetPhotos: {}
                    };
                }
                const assetId = String(curr.asset._id);
                if (!acc[key].assetIds.some((id) => String(id) === assetId)) {
                    acc[key].assetIds.push(curr.asset._id);
                }
                if (curr.assetPhoto) {
                    acc[key].assetPhotos[curr.asset._id] = curr.assetPhoto;
                }
                return acc;
            }, {});

            let assignedCount = 0;
            for (const payload of Object.values(groups)) {
                if (payload.assigneeType === 'Employee') {
                    await axiosInstance.put('/AssetItem/bulk/assign', {
                        assetIds: payload.assetIds,
                        assignedTo: payload.assignedTo,
                        assignmentType: payload.assignmentType,
                        assignedDays: payload.assignmentType === 'Temporary' ? payload.assignedDays : ''
                    });
                    assignedCount += payload.assetIds.length;
                } else {
                    await axiosInstance.put('/AssetItem/bulk/assign-company', {
                        assetIds: payload.assetIds,
                        assignedTo: payload.assignedTo,
                        assignmentType: payload.assignmentType,
                        assignedDays:
                            payload.assignmentType === 'Temporary' ? payload.assignedDays : '',
                    });
                    assignedCount += payload.assetIds.length;
                }
            }

            toast({ title: "Success", description: `Successfully processed ${assignedCount} assignment(s).` });
            if (onUpdate) onUpdate();
            onClose();
        } catch (error) {
            const errMsg = error.response?.data?.message || "Failed to process some assignments.";
            toast({ variant: "destructive", title: "Error", description: errMsg });
        } finally {
            setLoading(false);
        }
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-white rounded-[32px] shadow-2xl w-full max-w-5xl overflow-hidden animate-in zoom-in-95 duration-200 border border-gray-100 flex flex-col max-h-[90dvh]">
                {/* Header */}
                <div className="flex items-center justify-between px-8 py-6 border-b border-gray-50 bg-gray-50/30">
                    <div className="flex items-center gap-4">
                        <div className="w-12 h-12 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-lg shadow-blue-100">
                            <Table size={24} strokeWidth={2.5} />
                        </div>
                        <div>
                            <h2 className="text-xl font-black text-slate-900 uppercase tracking-widest">
                                {isReassignMode ? 'Bulk Reassign' : 'Bulk Assignment'}
                            </h2>
                            {isReassignMode && sourceHolderLabel ? (
                                <p className="text-[calc(11px*var(--erp-ui))] font-semibold text-slate-500 mt-1">
                                    Assigned assets of {sourceHolderLabel}
                                </p>
                            ) : null}
                        </div>
                    </div>
                    <button onClick={onClose} className="p-3 text-slate-400 hover:text-slate-900 hover:bg-slate-50 rounded-2xl transition-all">
                        <X size={24} />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto p-8 space-y-8">
                    {isReassignMode ? (
                        <BulkAssetCheckboxList
                            assets={eligiblePool}
                            selectedIds={checkedAssetIds}
                            onChange={setCheckedAssetIds}
                            loading={poolLoading}
                            title="Assigned assets"
                            emptyLabel="No assigned assets found"
                            maxHeightClass="max-h-[260px]"
                        />
                    ) : null}
                    {/* Assignment Form Section */}
                    <div className="bg-slate-50/50 rounded-[24px] p-6 border border-slate-100 space-y-6">

                        {/* Row 1: Employee vs Company + target (same pattern as single Assign Asset modal) */}
                        <div className="space-y-3">
                            <label className="text-[calc(10px*var(--erp-ui))] font-black text-slate-500 uppercase tracking-widest block pl-1">
                                {isReassignMode ? 'Reassign To' : 'Assign To'}
                            </label>
                            {stagedAssignments.length > 0 && (
                                <p className="text-[calc(9px*var(--erp-ui))] font-semibold text-slate-500 leading-snug pl-1">
                                    {isReassignMode
                                        ? 'One target per batch. Uncheck every asset to change employee or company.'
                                        : 'One target per batch. Remove all staged rows below to change employee/company or type.'}
                                </p>
                            )}
                            <div className="grid grid-cols-2 gap-4 p-1 bg-slate-100 rounded-2xl">
                                <button
                                    type="button"
                                    disabled={stagedAssignments.length > 0}
                                    onClick={() =>
                                        setFormState((prev) => ({
                                            ...prev,
                                            assignedToType: 'Employee',
                                            assignedTo: ''
                                        }))
                                    }
                                    className={`py-3 rounded-xl text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest transition-all disabled:opacity-60 ${
                                        formState.assignedToType === 'Employee'
                                            ? 'bg-white text-blue-600 shadow-sm'
                                            : 'text-slate-500 hover:text-slate-700'
                                    }`}
                                >
                                    Individual Employee
                                </button>
                                <button
                                    type="button"
                                    disabled={stagedAssignments.length > 0 || !companyAllocationAllowed}
                                    onClick={() => {
                                        if (!companyAllocationAllowed) return;
                                        setFormState((prev) => ({
                                            ...prev,
                                            assignedToType: 'Company',
                                            assignedTo: ''
                                        }));
                                    }}
                                    title={
                                        !companyAllocationAllowed
                                            ? companyAllocationMessage ||
                                              'Configure Assigned User or Admin in Flowchart first'
                                            : undefined
                                    }
                                    className={`py-3 rounded-xl text-[calc(10px*var(--erp-ui))] font-black uppercase tracking-widest transition-all disabled:opacity-60 ${
                                        formState.assignedToType === 'Company'
                                            ? 'bg-white text-blue-600 shadow-sm'
                                            : 'text-slate-500 hover:text-slate-700'
                                    }`}
                                >
                                    Entire Company
                                </button>
                            </div>
                            {!companyAllocationAllowed && (
                                <p className="text-[calc(10px*var(--erp-ui))] font-semibold text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2 leading-snug">
                                    {companyAllocationMessage ||
                                        'Company allocation requires an Assigned User or Admin in Flowchart. The coordinator will accept before assets appear on company tabs.'}
                                </p>
                            )}
                            {formState.assignedToType === 'Employee' ? (
                                <Select
                                    value={employees
                                        .map((emp) => ({
                                            value: emp._id,
                                            label: `${emp.firstName} ${emp.lastName}${emp.employeeId ? ` (${emp.employeeId})` : ''}`
                                        }))
                                        .find((opt) => String(opt.value) === String(formState.assignedTo))}
                                    onChange={(selectedOption) =>
                                        setFormState((prev) => ({ ...prev, assignedTo: selectedOption?.value || '' }))
                                    }
                                    options={employees.map((emp) => ({
                                        value: emp._id,
                                        label: `${emp.firstName} ${emp.lastName}${emp.employeeId ? ` (${emp.employeeId})` : ''}`
                                    }))}
                                    className="basic-single"
                                    classNamePrefix="select"
                                    placeholder="Select employee..."
                                    isClearable={stagedAssignments.length === 0}
                                    isDisabled={stagedAssignments.length > 0}
                                    isSearchable
                                    styles={selectControlStyles}
                                />
                            ) : (
                                <Select
                                    value={companies
                                        .map((c) => ({
                                            value: c._id,
                                            label: `${c.name || 'Company'}${c.companyId ? ` (${c.companyId})` : ''}`
                                        }))
                                        .find((opt) => String(opt.value) === String(formState.assignedTo))}
                                    onChange={(selectedOption) =>
                                        setFormState((prev) => ({ ...prev, assignedTo: selectedOption?.value || '' }))
                                    }
                                    options={companies.map((c) => ({
                                        value: c._id,
                                        label: `${c.name || 'Company'}${c.companyId ? ` (${c.companyId})` : ''}`
                                    }))}
                                    className="basic-single"
                                    classNamePrefix="select"
                                    placeholder="Select company..."
                                    isClearable={stagedAssignments.length === 0}
                                    isDisabled={stagedAssignments.length > 0}
                                    isSearchable
                                    styles={selectControlStyles}
                                />
                            )}
                        </div>

                        {/* Row 2: filter by type → category */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div className="space-y-2">
                                <label className="text-[calc(10px*var(--erp-ui))] font-black text-slate-500 uppercase tracking-widest block pl-1">Type</label>
                                <Select
                                    value={typeOptions.find((opt) => opt.value === formState.filterTypeKey) || null}
                                    onChange={(selectedOption) =>
                                        setFormState((prev) => ({
                                            ...prev,
                                            filterTypeKey: selectedOption?.value || '',
                                            filterCategoryKey: '',
                                            targetAssetId: ''
                                        }))
                                    }
                                    options={typeOptions}
                                    className="basic-single"
                                    classNamePrefix="select"
                                    placeholder={catalogLoading ? 'Loading types...' : 'Select type...'}
                                    isClearable
                                    isSearchable
                                    isLoading={catalogLoading}
                                    isDisabled={catalogLoading || typeOptions.length === 0}
                                    styles={selectControlStyles}
                                />
                            </div>
                            <div className="space-y-2">
                                <label className="text-[calc(10px*var(--erp-ui))] font-black text-slate-500 uppercase tracking-widest block pl-1">Category</label>
                                <Select
                                    value={categoryOptions.find((opt) => opt.value === formState.filterCategoryKey) || null}
                                    onChange={(selectedOption) =>
                                        setFormState((prev) => ({
                                            ...prev,
                                            filterCategoryKey: selectedOption?.value || '',
                                            targetAssetId: ''
                                        }))
                                    }
                                    options={categoryOptions}
                                    className="basic-single"
                                    classNamePrefix="select"
                                    placeholder={formState.filterTypeKey ? 'Select category...' : 'Choose type first'}
                                    isClearable
                                    isSearchable
                                    isDisabled={!formState.filterTypeKey}
                                    styles={selectControlStyles}
                                />
                            </div>
                        </div>

                        {/* Row 3: pick asset + duration, then stage to the assignee above */}
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start md:items-end">
                            {!isReassignMode ? (
                            <div className="space-y-2 md:col-span-5">
                                <label className="text-[calc(10px*var(--erp-ui))] font-black text-slate-500 uppercase tracking-widest block pl-1">Select Asset</label>
                                <p className="text-[calc(9px*var(--erp-ui))] font-semibold text-slate-400 pl-1">
                                    {isReassignMode
                                        ? 'Assigned status only (filters by type & category if selected).'
                                        : 'Unassigned or Returned only (filters by type & category if selected).'}
                                </p>
                                <Select
                                    value={availableAssets
                                        .map((asset) => ({
                                            value: String(asset._id),
                                            label: `${asset.assetId ? `${asset.assetId} - ` : ''}${asset.name || 'Unnamed Asset'}${
                                                isReassignMode && asset.status
                                                    ? ` [${asset.status}]`
                                                    : ''
                                            }`
                                        }))
                                        .find((opt) => String(opt.value) === String(formState.targetAssetId)) || null}
                                    onChange={(selectedOption) => {
                                        const assetId = selectedOption?.value ? String(selectedOption.value) : '';
                                        if (assetId) {
                                            const asset = eligiblePool.find((a) => String(a._id) === assetId);
                                            if (asset) {
                                                const typeKey = typeFilterKey(asset);
                                                const catKey = categoryFilterKey(asset);
                                                setFormState((prev) => ({
                                                    ...prev,
                                                    targetAssetId: assetId,
                                                    filterTypeKey: typeKey,
                                                    filterCategoryKey: catKey
                                                }));
                                            }
                                        } else {
                                            setFormState((prev) => ({
                                                ...prev,
                                                targetAssetId: ''
                                            }));
                                        }
                                    }}
                                    options={availableAssets.map((asset) => ({
                                        value: String(asset._id),
                                        label: `${asset.assetId ? `${asset.assetId} - ` : ''}${asset.name || 'Unnamed Asset'}${
                                            isReassignMode && asset.status ? ` [${asset.status}]` : ''
                                        }`
                                    }))}
                                    className="basic-single"
                                    classNamePrefix="select"
                                    placeholder={
                                        availableAssets.length === 0
                                            ? (!formState.filterTypeKey || !formState.filterCategoryKey
                                                ? (isReassignMode
                                                    ? 'No assigned assets available'
                                                    : 'No unassigned assets available')
                                                : (isReassignMode
                                                    ? 'No assigned assets in this category'
                                                    : 'No unassigned assets in this category'))
                                            : 'Search or Select Asset...'
                                    }
                                    isClearable
                                    isSearchable
                                    styles={selectControlStyles}
                                />
                            </div>
                            ) : null}

                            <div className="space-y-2 md:col-span-4">
                                <label className="text-[calc(10px*var(--erp-ui))] font-black text-slate-500 uppercase tracking-widest block pl-1">Duration</label>
                                <div className="flex gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setFormState({ ...formState, assignmentType: 'Permanent', assignedDays: '' })}
                                        className={`flex-1 py-3 rounded-xl border text-[calc(10px*var(--erp-ui))] font-black uppercase transition-all ${formState.assignmentType === 'Permanent' ? 'bg-blue-600 border-blue-600 text-white shadow-lg' : 'bg-white border-slate-200 text-slate-400 hover:border-slate-300'}`}
                                    >
                                        Permanent
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setFormState({ ...formState, assignmentType: 'Temporary' })}
                                        className={`flex-1 py-3 rounded-xl border text-[calc(10px*var(--erp-ui))] font-black uppercase transition-all ${formState.assignmentType === 'Temporary' ? 'bg-amber-500 border-amber-500 text-white shadow-lg' : 'bg-white border-slate-200 text-slate-400 hover:border-slate-300'}`}
                                    >
                                        Temp
                                    </button>
                                </div>
                                {formState.assignmentType === 'Temporary' && (
                                    <input
                                        type="number"
                                        placeholder="Max 60 Days"
                                        min="1"
                                        max="60"
                                        value={formState.assignedDays}
                                        onChange={(e) => setFormState({ ...formState, assignedDays: e.target.value })}
                                        className="w-full mt-2 px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm font-bold outline-none animate-in slide-in-from-top-2 duration-200 focus:ring-2 focus:ring-amber-500/20"
                                    />
                                )}
                            </div>

                            {!isReassignMode ? (
                            <div className="md:col-span-3 flex flex-col justify-end min-h-[42px]">
                                <button
                                    type="button"
                                    onClick={handleAddAssignment}
                                    className="w-full bg-slate-900 text-white py-4 px-6 rounded-xl text-xs font-black uppercase tracking-[0.2em] shadow-xl shadow-slate-200 hover:bg-black transition-all active:scale-95 flex items-center justify-center gap-2"
                                >
                                    <Plus size={18} strokeWidth={3} />
                                    Add
                                </button>
                            </div>
                            ) : null}
                        </div>

                        {/* Photo upload — applies to the next staged row */}
                        <div>
                                <div className="p-4 rounded-[20px] bg-white border border-slate-100 shadow-sm">
                                    <div className="flex items-center gap-4">
                                        <div className="flex-1">
                                            <div className="flex items-center gap-2 mb-2">
                                                <label className="text-[calc(10px*var(--erp-ui))] font-black text-slate-500 uppercase tracking-widest block pl-1">
                                                    Asset Condition Photo <span className="text-[calc(9px*var(--erp-ui))] text-slate-400 font-bold ml-1">(Optional)</span>
                                                </label>
                                            </div>
                                            <label className="relative group cursor-pointer block">
                                                <div className={`flex items-center justify-center gap-4 p-4 border-2 border-dashed rounded-2xl transition-all ${formState.assetPhoto ? 'bg-emerald-50/30 border-emerald-200' : 'bg-slate-50 border-slate-200 hover:border-blue-400'}`}>
                                                    {formState.assetPhoto ? (
                                                        <div className="relative flex items-center gap-4 w-full">
                                                            <img src={formState.assetPhoto} className="h-16 w-24 object-cover rounded-xl shadow-sm border border-white" />
                                                            <div className="flex-1">
                                                                <p className="text-[calc(10px*var(--erp-ui))] font-black text-emerald-600 uppercase">Photo Attached Successfully</p>
                                                                <p className="text-[calc(8px*var(--erp-ui))] text-slate-400 uppercase mt-0.5">Click to replace photo</p>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div className="flex items-center gap-4 w-full">
                                                            <div className="w-10 h-10 rounded-xl bg-white border border-slate-100 shadow-sm flex items-center justify-center text-slate-400 group-hover:scale-110 transition-transform">
                                                                <Camera size={20} strokeWidth={2.5} />
                                                            </div>
                                                            <span className="text-[calc(10px*var(--erp-ui))] font-black text-slate-400 uppercase tracking-widest">Upload Asset Handover Photo</span>
                                                        </div>
                                                    )}
                                                </div>
                                                <input
                                                    type="file"
                                                    className="hidden"
                                                    accept={ERP_JPEG_ACCEPT}
                                                    onChange={(e) => {
                                                        const file = e.target.files?.[0];
                                                        if (!file) return;
                                                        const check = validateErpJpegFile(file);
                                                        if (!check.ok) {
                                                            toast({ variant: 'destructive', title: 'Invalid file', description: check.message });
                                                            if (e.target) e.target.value = '';
                                                            return;
                                                        }
                                                        const reader = new FileReader();
                                                        reader.onloadend = () => setFormState({ ...formState, assetPhoto: reader.result });
                                                        reader.readAsDataURL(file);
                                                    }}
                                                />
                                            </label>
                                        </div>
                                        {formState.assetPhoto && (
                                            <button
                                                onClick={() => setFormState({ ...formState, assetPhoto: '' })}
                                                className="px-4 py-3 text-rose-500 hover:bg-rose-50 rounded-xl border border-rose-100 transition-all font-black text-[calc(9px*var(--erp-ui))] uppercase tracking-widest mt-6"
                                            >
                                                Remove
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                    </div>

                    {/* Batch Table Section */}
                    <div className="space-y-4">

                        <div className="border border-slate-100 rounded-[24px] overflow-hidden bg-white shadow-sm">
                            {stagedAssignments.length > 0 && stagedAssignments[0]?.assigneeType === 'Employee' && stagedAssignments[0]?.employee && (
                                <div className="flex items-center gap-3 px-6 py-3 bg-blue-50/90 border-b border-blue-100/80">
                                    <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 shrink-0">
                                        <User size={16} strokeWidth={2.5} />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-[calc(9px*var(--erp-ui))] font-black text-slate-500 uppercase tracking-widest">Assigned to (all rows)</p>
                                        <p className="text-sm font-bold text-slate-900 truncate">
                                            {stagedAssignments[0].employee.firstName} {stagedAssignments[0].employee.lastName}
                                            {stagedAssignments[0].employee.employeeId ? (
                                                <span className="text-slate-500 font-mono text-xs font-semibold ml-2">
                                                    {stagedAssignments[0].employee.employeeId}
                                                </span>
                                            ) : null}
                                        </p>
                                    </div>
                                </div>
                            )}
                            {stagedAssignments.length > 0 && stagedAssignments[0]?.assigneeType === 'Company' && stagedAssignments[0]?.company && (
                                <div className="flex items-center gap-3 px-6 py-3 bg-indigo-50/90 border-b border-indigo-100/80">
                                    <div className="w-8 h-8 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                                        <Building2 size={16} strokeWidth={2.5} />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-[calc(9px*var(--erp-ui))] font-black text-slate-500 uppercase tracking-widest">Company (all rows)</p>
                                        <p className="text-sm font-bold text-slate-900 truncate">
                                            {stagedAssignments[0].company.name || 'Company'}
                                            {stagedAssignments[0].company.companyId ? (
                                                <span className="text-slate-500 font-mono text-xs font-semibold ml-2">
                                                    {stagedAssignments[0].company.companyId}
                                                </span>
                                            ) : null}
                                        </p>
                                    </div>
                                </div>
                            )}
                            <table className="w-full text-left">
                                <thead className="bg-slate-50/80 border-b border-slate-50 font-sans">
                                    <tr>
                                        <th className="px-6 py-4 text-[calc(10px*var(--erp-ui))] font-black text-slate-400 uppercase tracking-widest">Asset Details</th>
                                        <th className="px-6 py-4 text-[calc(10px*var(--erp-ui))] font-black text-slate-400 uppercase tracking-widest">Type</th>
                                        <th className="px-6 py-4 text-[calc(10px*var(--erp-ui))] font-black text-slate-400 uppercase tracking-widest">Category</th>
                                        <th className="px-6 py-4 text-[calc(10px*var(--erp-ui))] font-black text-slate-400 uppercase tracking-widest">Duration</th>
                                        <th className="px-6 py-4 text-center text-[calc(10px*var(--erp-ui))] font-black text-slate-400 uppercase tracking-widest">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-50">
                                    {stagedAssignments.length === 0 ? (
                                        <tr>
                                            <td colSpan="5" className="px-6 py-12 text-center">
                                                <div className="flex flex-col items-center gap-3 opacity-20">
                                                    <Package size={48} strokeWidth={1} />
                                                    <p className="text-xs font-black uppercase tracking-widest">
                                                        {isReassignMode ? 'No reassignments staged' : 'No assignments staged'}
                                                    </p>
                                                </div>
                                            </td>
                                        </tr>
                                    ) : (
                                        stagedAssignments.map((s) => (
                                            <tr key={s.id} className="group hover:bg-slate-50 transition-colors">
                                                <td className="px-6 py-4 font-bold text-sm text-slate-900">
                                                    <div>{s.asset.name}</div>
                                                    <div className="text-[calc(10px*var(--erp-ui))] text-blue-600 font-mono tracking-tighter">{s.asset.assetId}</div>
                                                    {isReassignMode && s.asset.status ? (
                                                        <div className="text-[calc(9px*var(--erp-ui))] font-black uppercase text-emerald-600 mt-0.5">
                                                            {s.asset.status}
                                                        </div>
                                                    ) : null}
                                                </td>
                                                <td className="px-6 py-4">
                                                    <span className="text-[calc(10px*var(--erp-ui))] font-black text-slate-500 uppercase">{s.asset.type || 'Standard'}</span>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <span className="text-[calc(10px*var(--erp-ui))] font-black text-slate-500 uppercase">{s.asset.category || 'Asset'}</span>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <div className="flex flex-col gap-1">
                                                        <span className={`px-2 py-1 rounded-md text-[calc(9px*var(--erp-ui))] font-black uppercase w-fit ${s.assignmentType === 'Permanent' ? 'bg-blue-50 text-blue-600' : 'bg-amber-50 text-amber-600'}`}>
                                                            {s.assignmentType} {s.assignedDays ? `(${s.assignedDays}D)` : ''}
                                                        </span>
                                                        {s.assetPhoto && (
                                                            <div className="flex items-center gap-1 text-[calc(8px*var(--erp-ui))] font-black text-emerald-600 uppercase tracking-tighter">
                                                                <ImageIcon size={10} /> Photo Attached
                                                            </div>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="px-6 py-4 text-center">
                                                    <button
                                                        onClick={() => removeStaged(s.id)}
                                                        className="p-2 text-slate-300 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all"
                                                    >
                                                        <Trash2 size={16} />
                                                    </button>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>

                {/* Footer Actions */}
                <div className="px-8 py-6 border-t border-gray-50 bg-gray-50/30 flex items-center justify-between">
                    <button
                        onClick={onClose}
                        className="px-8 py-3 bg-white border border-slate-200 text-slate-600 rounded-2xl text-xs font-black uppercase tracking-widest hover:bg-slate-50 transition-all active:scale-95"
                    >
                        Cancel
                    </button>
                    <button
                        onClick={handleProcessAll}
                        disabled={loading || stagedAssignments.length === 0}
                        className="px-12 py-4 bg-blue-600 text-white rounded-[20px] text-xs font-black uppercase tracking-[0.2em] shadow-xl shadow-blue-200 hover:bg-blue-700 disabled:opacity-50 disabled:shadow-none transition-all active:scale-95 flex items-center gap-3"
                    >
                        {loading ? (
                            <div className="w-5 h-5 border-[3px] border-white/30 border-t-white rounded-full animate-spin" />
                        ) : (
                            <>
                                <CheckCircle2 size={18} strokeWidth={3} />
                                {isReassignMode
                                    ? `Confirm reassignments (${stagedAssignments.length})`
                                    : `Confirm assignments (${stagedAssignments.length})`}
                            </>
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
}
