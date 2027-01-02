'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import Select from 'react-select';
import { X, Undo2, ArrowRightLeft, ListChecks, Package, CalendarClock, PackageX, Building2, User, UserPlus } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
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
import { MAX_ASSET_LEAVE_DAYS } from '@/utils/assetStatusHelpers';
import { isAdmin } from '@/utils/permissions';

/**
 * List-page bulk actions: pick holder (employee or company), then select one or more Assigned assets.
 * mode: 'return' — bulk return (assignee → AC; AC → assigned employee or reportee)
 * mode: 'transfer' — Annual Leave / End of Services, or Other Users (same bulk reassign as Bulk Assign)
 *
 * When profileHolderObjectId is set (employee profile context), the holder is fixed — no employee/company picker.
 * Asset list (HRM → Asset) omits this prop so admins/AC can choose any holder.
 */
export default function BulkHolderActionModal({
    isOpen,
    mode,
    onClose,
    onSuccess,
    profileHolderObjectId = null,
    profileHolderName = '',
    /** Pre-select these asset Mongo ids when they appear in the eligible list (e.g. from pending-requests modal). */
    initialAssetIds = null,
}) {
    const { toast } = useToast();

    const [holderType, setHolderType] = useState('employee'); // 'employee' | 'company'
    const [employees, setEmployees] = useState([]);
    const [companies, setCompanies] = useState([]);
    const [allAssigned, setAllAssigned] = useState([]);

    const [selectedEmployeeId, setSelectedEmployeeId] = useState(null);
    const [selectedCompanyId, setSelectedCompanyId] = useState(null);
    const [selectedAssetIds, setSelectedAssetIds] = useState([]);

    const [currentEmpId, setCurrentEmpId] = useState(null);
    const [isElevated, setIsElevated] = useState(false);

    const [loading, setLoading] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [confirmOpen, setConfirmOpen] = useState(false);

    // Transfer-only
    const [actionOption, setActionOption] = useState('Leave');
    const [leaveDuration, setLeaveDuration] = useState('');
    const [targetEmployeeId, setTargetEmployeeId] = useState(null);
    const [assignmentType, setAssignmentType] = useState('Permanent');
    const [assignedDays, setAssignedDays] = useState('');

    const resetForm = useCallback(() => {
        setHolderType('employee');
        setSelectedEmployeeId(null);
        setSelectedCompanyId(null);
        setSelectedAssetIds([]);
        setActionOption('Leave');
        setLeaveDuration('');
        setTargetEmployeeId(null);
        setAssignmentType('Permanent');
        setAssignedDays('');
        setConfirmOpen(false);
    }, []);

    const detectElevated = useCallback(async (employeeId) => {
        try {
            const user = JSON.parse(typeof window !== 'undefined' ? localStorage.getItem('user') || '{}' : '{}');
            if (isAdmin()) {
                setIsElevated(true);
                return true;
            }
            if (employeeId) {
                const ctrlRes = await axiosInstance
                    .get(`/AssetItem/unassigned/controller/${encodeURIComponent(employeeId)}?checkOnly=true`, { skipToast: true })
                    .catch(() => null);
                if (ctrlRes?.status === 200 && ctrlRes.data?.isAuthorized === true) {
                    setIsElevated(true);
                    return true;
                }
            }
        } catch {
            /* ignore */
        }
        setIsElevated(false);
        return false;
    }, []);

    useEffect(() => {
        if (!isOpen || !mode) return;

        resetForm();
        setLoading(true);

        (async () => {
            try {
                const [empRes, compRes, assignedRes, meRes] = await Promise.all([
                    axiosInstance.get('/employee'),
                    axiosInstance.get('/Company'),
                    axiosInstance.get('/AssetItem/assigned/all'),
                    axiosInstance.get('/Employee/me').catch(() => null),
                ]);

                setEmployees(empRes.data?.employees || []);
                setCompanies(compRes.data?.companies || compRes.data || []);
                const list = Array.isArray(assignedRes.data) ? assignedRes.data : [];
                setAllAssigned(list);

                const me = meRes?.data;
                const oid = me?._id?.toString() || me?.id?.toString() || null;
                setCurrentEmpId(oid || null);

                const elevated = await detectElevated(me?.employeeId);

                if (profileHolderObjectId) {
                    setHolderType('employee');
                    setSelectedEmployeeId(profileHolderObjectId);
                } else if (oid && !elevated) {
                    setSelectedEmployeeId(oid);
                    setHolderType('employee');
                }
            } catch (e) {
                toast({ variant: 'destructive', title: 'Error', description: 'Failed to load data for bulk action.' });
            } finally {
                setLoading(false);
            }
        })();
    }, [isOpen, mode, resetForm, detectElevated, toast, profileHolderObjectId]);

    const eligibleAssets = useMemo(() => {
        const noPending = (a) => !a.pendingAction;
        const isAssigned = (a) => String(a.status || '') === 'Assigned';

        if (holderType === 'employee') {
            if (!selectedEmployeeId) return [];
            return allAssigned.filter((a) => {
                if (!isAssigned(a) || !noPending(a)) return false;
                const at = a.assignedTo?._id || a.assignedTo;
                return at && String(at) === String(selectedEmployeeId);
            });
        }

        if (!selectedCompanyId) return [];
        return allAssigned.filter((a) => {
            if (!isAssigned(a) || !noPending(a)) return false;
            if (String(a.assignedToType || '').toLowerCase() !== 'company') return false;
            const c = a.assignedCompany?._id || a.assignedCompany;
            return c && String(c) === String(selectedCompanyId);
        });
    }, [allAssigned, holderType, selectedEmployeeId, selectedCompanyId]);

    useEffect(() => {
        setSelectedAssetIds((prev) => prev.filter((id) => eligibleAssets.some((a) => String(a._id) === String(id))));
    }, [eligibleAssets]);

    useEffect(() => {
        if (!isOpen || !mode) return;
        if (!initialAssetIds || !Array.isArray(initialAssetIds) || initialAssetIds.length === 0) return;
        const eligible = new Set(eligibleAssets.map((a) => String(a._id)));
        const pre = initialAssetIds.filter((id) => eligible.has(String(id)));
        if (pre.length) setSelectedAssetIds(pre);
    }, [isOpen, mode, eligibleAssets, initialAssetIds]);

    const employeeOptions = useMemo(() => {
        const opts = (employees || []).map((e) => ({
            value: e._id,
            label: `${e.firstName || ''} ${e.lastName || ''} (${e.employeeId || ''})`.trim(),
        }));
        if (!isElevated && currentEmpId) {
            return opts.filter((o) => String(o.value) === String(currentEmpId));
        }
        return opts;
    }, [employees, isElevated, currentEmpId]);

    const companyOptions = useMemo(() => {
        return (companies || []).map((c) => ({
            value: c._id,
            label: c.name || c.companyId || String(c._id),
        }));
    }, [companies]);

    const targetEmployeeOptions = useMemo(() => {
        return (employees || [])
            .filter((employee) => {
                if (holderType !== 'employee' || !selectedEmployeeId) return true;
                return String(employee._id) !== String(selectedEmployeeId);
            })
            .map((employee) => ({
                value: employee._id,
                label: `${employee.firstName || ''} ${employee.lastName || ''} (${employee.employeeId || ''})`.trim(),
            }));
    }, [employees, holderType, selectedEmployeeId]);

    const selectedTargetEmployee = targetEmployeeOptions.find(
        (option) => String(option.value) === String(targetEmployeeId),
    ) || null;

    const toggleAsset = (id) => {
        const sid = String(id);
        setSelectedAssetIds((prev) => (prev.some((x) => String(x) === sid) ? prev.filter((x) => String(x) !== sid) : [...prev, id]));
    };

    const selectAllEligible = () => {
        setSelectedAssetIds(eligibleAssets.map((a) => a._id));
    };

    const handleSubmitReturn = async () => {
        if (selectedAssetIds.length === 0) {
            toast({ variant: 'destructive', title: 'Select assets', description: 'Pick at least one asset.' });
            return;
        }

        const ids = selectedAssetIds.map((x) => String(x));
        const primary = ids[0];

        const assigneeSelf =
            holderType === 'employee' &&
            selectedEmployeeId &&
            currentEmpId &&
            String(selectedEmployeeId) === String(currentEmpId);

        setSubmitting(true);
        try {
            if (assigneeSelf) {
                if (ids.length > 1) {
                    await axiosInstance.put(`/AssetItem/${primary}/return`, { bulkAssetIds: ids });
                } else {
                    await axiosInstance.put(`/AssetItem/${primary}/return`, {});
                }
                toast({
                    title: 'Success',
                    description:
                        ids.length > 1
                            ? 'Return request sent to Asset Controller for the selected assets.'
                            : 'Return request sent to Asset Controller.',
                });
            } else {
                const acReturnRes = ids.length > 1
                    ? await axiosInstance.put(`/AssetItem/${primary}/return`, { bulkAssetIds: ids })
                    : await axiosInstance.put(`/AssetItem/${primary}/return`, {});
                toast({
                    title: 'Success',
                    description:
                        acReturnRes?.data?.message ||
                        'Return request sent to the assigned employee (or their reportee) for approval.',
                });
            }

            if (onSuccess) onSuccess();
            onClose();
        } catch (err) {
            toast({
                variant: 'destructive',
                title: 'Error',
                description: err.response?.data?.message || 'Bulk return failed.',
            });
        } finally {
            setSubmitting(false);
            setConfirmOpen(false);
        }
    };

    const handleSubmitTransfer = async () => {
        if (selectedAssetIds.length === 0) {
            toast({ variant: 'destructive', title: 'Select assets', description: 'Pick at least one asset.' });
            return;
        }

        if (actionOption === 'Leave') {
            const d = parseInt(leaveDuration, 10);
            if (!Number.isInteger(d) || d < 1 || d > MAX_ASSET_LEAVE_DAYS) {
                toast({ variant: 'destructive', title: 'Duration', description: `Enter leave duration between 1 and ${MAX_ASSET_LEAVE_DAYS} days.` });
                return;
            }
        }

        const ids = selectedAssetIds.map((x) => String(x));
        const reasonText = actionOption === 'Leave' ? `Leave duration: ${leaveDuration} days` : 'End of Services return requested';
        const payloadBase = {
            actionType: actionOption,
            reason: reasonText,
        };
        if (actionOption === 'Leave') {
            const d = parseInt(leaveDuration, 10);
            payloadBase.duration = d;
            payloadBase.leaveDuration = d;
        }

        setSubmitting(true);
        try {
            const res = ids.length > 1
                ? await axiosInstance.put('/AssetItem/bulk/request-action', {
                    assetIds: ids,
                    ...payloadBase,
                })
                : await axiosInstance.put(`/AssetItem/${ids[0]}/request-action`, payloadBase);

            toast({
                title: 'Success',
                description:
                    res?.data?.message ||
                    (actionOption === 'Leave' && isElevated
                        ? `${ids.length} asset(s) placed On Leave.`
                        : `${actionOption === 'Leave' ? 'Annual Leave' : actionOption} request sent to Asset Controller for ${ids.length} asset(s).`),
            });
            if (onSuccess) onSuccess();
            onClose();
        } catch (err) {
            toast({
                variant: 'destructive',
                title: 'Error',
                description: err.response?.data?.message || 'Request failed.',
            });
        } finally {
            setSubmitting(false);
            setConfirmOpen(false);
        }
    };

    const handleSubmitOtherUsers = async () => {
        if (selectedAssetIds.length === 0) {
            toast({ variant: 'destructive', title: 'Select assets', description: 'Pick at least one asset.' });
            return;
        }
        if (!targetEmployeeId) {
            toast({ variant: 'destructive', title: 'Select employee', description: 'Choose the employee these assets should be assigned to.' });
            return;
        }
        if (holderType === 'employee' && selectedEmployeeId && String(targetEmployeeId) === String(selectedEmployeeId)) {
            toast({
                variant: 'destructive',
                title: 'Same holder',
                description: 'Choose a different employee. These assets are already assigned to this person.',
            });
            return;
        }
        if (assignmentType === 'Temporary') {
            const days = parseInt(assignedDays, 10);
            if (!Number.isInteger(days) || days < 1 || days > 60) {
                toast({ variant: 'destructive', title: 'Duration', description: 'Enter a temporary assignment length between 1 and 60 days.' });
                return;
            }
        }

        try {
            const userData = JSON.parse(localStorage.getItem('user') || '{}');
            const actorId = userData.employeeObjectId;
            if (actorId) {
                const actorRes = await axiosInstance.get(`/employee/${actorId}`);
                const actor = actorRes.data?.employee || actorRes.data;
                if (!actor?.signature?.url) {
                    toast({
                        variant: 'destructive',
                        title: 'Signature required',
                        description: 'Add your digital signature in profile settings before assigning assets.',
                    });
                    setConfirmOpen(false);
                    return;
                }
            }
        } catch {
            /* Same as bulk reassign: continue and let the assign API return the real error. */
        }

        const items = selectedAssetIds.map((assetId) => ({
            assetId,
            assignedTo: targetEmployeeId,
            assignedToType: 'Employee',
            assignmentType,
            assignedDays: assignmentType === 'Temporary' ? parseInt(assignedDays, 10) : undefined,
        }));

        setSubmitting(true);
        try {
            const res = await axiosInstance.put('/AssetItem/bulk/reassign', { items });
            toast({
                title: 'Success',
                description:
                    res?.data?.message ||
                    `Reassign sent for ${items.length} asset(s). The target employee, or their HOD, will approve.`,
            });
            if (onSuccess) onSuccess();
            onClose();
        } catch (err) {
            toast({
                variant: 'destructive',
                title: 'Error',
                description: err.response?.data?.message || 'Bulk reassign failed.',
            });
        } finally {
            setSubmitting(false);
            setConfirmOpen(false);
        }
    };

    const openConfirm = () => {
        if (selectedAssetIds.length === 0) {
            toast({ variant: 'destructive', title: 'Select assets', description: 'Pick at least one asset.' });
            return;
        }
        if (mode === 'transfer' && actionOption === 'Leave') {
            const duration = parseInt(leaveDuration, 10);
            if (!Number.isInteger(duration) || duration < 1 || duration > MAX_ASSET_LEAVE_DAYS) {
                toast({
                    variant: 'destructive',
                    title: 'Duration',
                    description: `Enter leave duration between 1 and ${MAX_ASSET_LEAVE_DAYS} days.`,
                });
                return;
            }
        }
        if (mode === 'transfer' && actionOption === 'Other Users') {
            if (!targetEmployeeId) {
                toast({ variant: 'destructive', title: 'Select employee', description: 'Choose the employee these assets should be assigned to.' });
                return;
            }
            if (holderType === 'employee' && selectedEmployeeId && String(targetEmployeeId) === String(selectedEmployeeId)) {
                toast({
                    variant: 'destructive',
                    title: 'Same holder',
                    description: 'Choose a different employee. These assets are already assigned to this person.',
                });
                return;
            }
            if (assignmentType === 'Temporary') {
                const days = parseInt(assignedDays, 10);
                if (!Number.isInteger(days) || days < 1 || days > 60) {
                    toast({ variant: 'destructive', title: 'Duration', description: 'Enter a temporary assignment length between 1 and 60 days.' });
                    return;
                }
            }
        }
        setConfirmOpen(true);
    };

    if (!isOpen || !mode) return null;

    const title = mode === 'return' ? 'Bulk return' : 'Bulk transfer to store';
    const Icon = mode === 'return' ? Undo2 : ArrowRightLeft;
    const profileLocked = !!profileHolderObjectId;

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-md animate-in fade-in duration-200">
            <div className="bg-white rounded-[28px] shadow-2xl w-full max-w-xl max-h-[92dvh] flex flex-col overflow-hidden border border-gray-100">
                <div className="flex items-center justify-between p-5 border-b border-gray-100 bg-gray-50/50">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-amber-50 flex items-center justify-center text-amber-700 border border-amber-100">
                            <Icon size={20} />
                        </div>
                        <div>
                            <h2 className="text-lg font-bold text-gray-900">{title}</h2>
                            <p className="text-[calc(11px*var(--erp-ui))] font-semibold text-gray-400 uppercase tracking-wider">
                                {profileLocked
                                    ? `Assets for ${profileHolderName || 'this profile'} — select items below`
                                    : actionOption === 'Other Users'
                                        ? 'Choose holder, select assets, then the employee to assign'
                                        : 'Choose holder, then select assets'}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-full transition-all"
                    >
                        <X size={20} />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto p-5 space-y-5">
                    {loading ? (
                        <p className="text-sm text-center text-gray-500 py-10">Loading…</p>
                    ) : (
                        <>
                            {!profileLocked && (
                                <div className="flex rounded-2xl border border-slate-200 bg-slate-50/80 p-1 gap-1">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setHolderType('employee');
                                            setSelectedCompanyId(null);
                                            if (!isElevated && currentEmpId) setSelectedEmployeeId(currentEmpId);
                                        }}
                                        className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wide transition-all ${holderType === 'employee' ? 'bg-white shadow text-amber-800' : 'text-slate-500'
                                            }`}
                                    >
                                        <User size={16} /> Employee
                                    </button>
                                    <button
                                        type="button"
                                        disabled={!isElevated}
                                        onClick={() => {
                                            setHolderType('company');
                                            setSelectedEmployeeId(null);
                                        }}
                                        className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wide transition-all ${holderType === 'company' ? 'bg-white shadow text-amber-800' : 'text-slate-500'
                                            } ${!isElevated ? 'opacity-40 cursor-not-allowed' : ''}`}
                                        title={!isElevated ? 'Only Asset Controller / Admin can select company holder' : ''}
                                    >
                                        <Building2 size={16} /> Company
                                    </button>
                                </div>
                            )}

                            {holderType === 'employee' ? (
                                <div className="space-y-2">
                                    <label className="text-[calc(11px*var(--erp-ui))] font-black text-slate-500 uppercase tracking-widest">
                                        {profileLocked ? 'Profile employee' : 'Assigned employee'}
                                    </label>
                                    {profileLocked ? (
                                        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-800 flex items-center gap-2">
                                            <User size={18} className="text-amber-600 shrink-0" />
                                            <span className="truncate">{profileHolderName || 'This employee'}</span>
                                        </div>
                                    ) : (
                                        <Select
                                            classNamePrefix="rs"
                                            placeholder="Select employee…"
                                            options={employeeOptions}
                                            value={employeeOptions.find((o) => String(o.value) === String(selectedEmployeeId)) || null}
                                            onChange={(opt) => setSelectedEmployeeId(opt ? opt.value : null)}
                                            isClearable={isElevated}
                                        />
                                    )}
                                </div>
                            ) : (
                                <div className="space-y-2">
                                    <label className="text-[calc(11px*var(--erp-ui))] font-black text-slate-500 uppercase tracking-widest">Company allocation</label>
                                    <Select
                                        classNamePrefix="rs"
                                        placeholder="Select company…"
                                        options={companyOptions}
                                        value={companyOptions.find((o) => String(o.value) === String(selectedCompanyId)) || null}
                                        onChange={(opt) => setSelectedCompanyId(opt ? opt.value : null)}
                                        isClearable
                                    />
                                </div>
                            )}

                            <div className="space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                    <label className="text-[calc(11px*var(--erp-ui))] font-black text-slate-500 uppercase tracking-widest flex items-center gap-2">
                                        <ListChecks size={14} /> Assets ({eligibleAssets.length})
                                    </label>
                                    {eligibleAssets.length > 1 && (
                                        <button
                                            type="button"
                                            onClick={selectAllEligible}
                                            className="text-[calc(10px*var(--erp-ui))] font-bold uppercase text-amber-700 hover:underline"
                                        >
                                            Select all
                                        </button>
                                    )}
                                </div>
                                <div className="max-h-[200px] overflow-y-auto border rounded-2xl p-2 space-y-1 bg-slate-50/50">
                                    {eligibleAssets.length === 0 ? (
                                        <p className="text-xs text-center text-slate-400 py-6 font-semibold uppercase">
                                            No eligible Assigned assets for this holder
                                        </p>
                                    ) : (
                                        eligibleAssets.map((a) => {
                                            const id = a._id;
                                            const checked = selectedAssetIds.some((x) => String(x) === String(id));
                                            return (
                                                <label
                                                    key={String(id)}
                                                    className="flex items-center gap-3 p-3 bg-white border border-slate-100 rounded-xl cursor-pointer hover:border-amber-200"
                                                >
                                                    <input
                                                        type="checkbox"
                                                        className="w-4 h-4 rounded text-amber-600"
                                                        checked={checked}
                                                        onChange={() => toggleAsset(id)}
                                                    />
                                                    <Package size={18} className="text-slate-400 shrink-0" />
                                                    <div className="min-w-0 flex-1">
                                                        <p className="text-sm font-bold text-slate-800 truncate">{a.name}</p>
                                                        <p className="text-[calc(10px*var(--erp-ui))] font-mono text-slate-400">{a.assetId}</p>
                                                    </div>
                                                </label>
                                            );
                                        })
                                    )}
                                </div>
                            </div>

                            {mode === 'transfer' && (
                                <>
                                    <div className="grid grid-cols-3 gap-2">
                                        {isElevated ? <button
                                            type="button"
                                            onClick={() => setActionOption('Leave')}
                                            className={`flex flex-col items-center justify-center p-3 border-2 rounded-2xl transition-all ${actionOption === 'Leave'
                                                    ? 'border-amber-400 bg-amber-50 text-amber-800'
                                                    : 'border-slate-100 bg-white text-slate-400'
                                                }`}
                                        >
                                            <CalendarClock size={22} className="mb-1" />
                                            <span className="text-[calc(10px*var(--erp-ui))] font-bold uppercase text-center leading-tight">Annual Leave</span>
                                        </button> : null}
                                        <button
                                            type="button"
                                            onClick={() => setActionOption('End of Services')}
                                            className={`flex flex-col items-center justify-center p-3 border-2 rounded-2xl transition-all ${actionOption === 'End of Services'
                                                    ? 'border-rose-400 bg-rose-50 text-rose-800'
                                                    : 'border-slate-100 bg-white text-slate-400'
                                                }`}
                                        >
                                            <PackageX size={22} className="mb-1" />
                                            <span className="text-[calc(10px*var(--erp-ui))] font-bold uppercase text-center leading-tight">End of Services</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setActionOption('Other Users')}
                                            className={`flex flex-col items-center justify-center p-3 border-2 rounded-2xl transition-all ${actionOption === 'Other Users'
                                                    ? 'border-indigo-400 bg-indigo-50 text-indigo-800'
                                                    : 'border-slate-100 bg-white text-slate-400'
                                                }`}
                                        >
                                            <UserPlus size={22} className="mb-1" />
                                            <span className="text-[calc(10px*var(--erp-ui))] font-bold uppercase text-center leading-tight">Other Users</span>
                                        </button>
                                    </div>
                                    {actionOption === 'Leave' && (
                                        <div className="space-y-2">
                                            <label className="text-[calc(11px*var(--erp-ui))] font-black text-amber-600 uppercase tracking-widest">Duration (days)</label>
                                            <input
                                                type="number"
                                                min={1}
                                                max={MAX_ASSET_LEAVE_DAYS}
                                                value={leaveDuration}
                                                onChange={(e) => setLeaveDuration(e.target.value)}
                                                className="w-full px-4 py-3 border border-amber-200 rounded-xl text-sm font-bold"
                                                placeholder={`1–${MAX_ASSET_LEAVE_DAYS}`}
                                            />
                                        </div>
                                    )}
                                    {actionOption === 'Other Users' && (
                                        <div className="space-y-3">
                                            <div className="space-y-2">
                                                <label className="text-[calc(11px*var(--erp-ui))] font-black text-indigo-700 uppercase tracking-widest">
                                                    Assign to employee
                                                </label>
                                                <Select
                                                    classNamePrefix="rs"
                                                    placeholder="Select the employee to assign…"
                                                    options={targetEmployeeOptions}
                                                    value={selectedTargetEmployee}
                                                    onChange={(opt) => setTargetEmployeeId(opt ? opt.value : null)}
                                                    isClearable
                                                />
                                                <p className="text-[calc(11px*var(--erp-ui))] text-slate-500">
                                                    One email lists every selected asset. The target employee approves, or their HOD if they cannot accept.
                                                </p>
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[calc(11px*var(--erp-ui))] font-black text-slate-500 uppercase tracking-widest">Assignment</label>
                                                <div className="flex gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setAssignmentType('Permanent');
                                                            setAssignedDays('');
                                                        }}
                                                        className={`flex-1 py-2.5 rounded-xl border text-[calc(10px*var(--erp-ui))] font-black uppercase ${assignmentType === 'Permanent' ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-slate-200 text-slate-500'}`}
                                                    >
                                                        Permanent
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setAssignmentType('Temporary')}
                                                        className={`flex-1 py-2.5 rounded-xl border text-[calc(10px*var(--erp-ui))] font-black uppercase ${assignmentType === 'Temporary' ? 'bg-amber-500 border-amber-500 text-white' : 'bg-white border-slate-200 text-slate-500'}`}
                                                    >
                                                        Temporary
                                                    </button>
                                                </div>
                                                {assignmentType === 'Temporary' && (
                                                    <input
                                                        type="number"
                                                        min={1}
                                                        max={60}
                                                        value={assignedDays}
                                                        onChange={(e) => setAssignedDays(e.target.value)}
                                                        className="w-full px-4 py-3 border border-amber-200 rounded-xl text-sm font-bold"
                                                        placeholder="1–60 days"
                                                    />
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </>
                            )}
                        </>
                    )}
                </div>

                <div className="p-5 bg-slate-50/50 border-t border-slate-100 flex gap-3">
                    <button
                        type="button"
                        onClick={onClose}
                        className="flex-1 py-3 rounded-xl border border-slate-200 text-[calc(11px*var(--erp-ui))] font-black uppercase tracking-widest text-slate-600 bg-white"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        disabled={submitting || loading || selectedAssetIds.length === 0 || (mode === 'transfer' && actionOption === 'Other Users' && !targetEmployeeId)}
                        onClick={openConfirm}
                        className="flex-[2] py-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-[calc(11px*var(--erp-ui))] font-black uppercase tracking-widest shadow-lg shadow-amber-200 disabled:opacity-50"
                    >
                        {mode === 'return'
                            ? 'Submit bulk return'
                            : actionOption === 'Other Users'
                                ? 'Submit bulk reassign'
                                : 'Submit bulk transfer'}
                    </button>
                </div>
            </div>

            <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
                <AlertDialogContent className="bg-white rounded-[24px]">
                    <AlertDialogHeader>
                        <AlertDialogTitle className="text-xl font-bold">Confirm</AlertDialogTitle>
                        <AlertDialogDescription className="text-sm text-gray-600">
                            {mode === 'return'
                                ? `Process return for ${selectedAssetIds.length} asset(s) for the selected holder?`
                                : actionOption === 'Other Users'
                                    ? `Reassign ${selectedAssetIds.length} asset(s) to ${selectedTargetEmployee?.label || 'the selected employee'}? One email is sent with the asset list. That employee approves, or their HOD if they cannot accept.`
                                    : `Send ${actionOption === 'Leave' ? 'Annual Leave' : actionOption} for ${selectedAssetIds.length} asset(s) to the Asset Controller workflow?`}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="gap-2">
                        <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            className="rounded-xl bg-amber-600 hover:bg-amber-700 text-white"
                            onClick={(e) => {
                                e.preventDefault();
                                if (mode === 'return') handleSubmitReturn();
                                else if (actionOption === 'Other Users') handleSubmitOtherUsers();
                                else handleSubmitTransfer();
                            }}
                        >
                            {submitting ? 'Working…' : 'Confirm'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
