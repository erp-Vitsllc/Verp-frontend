'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import Navbar from '@/components/Navbar';
import PermissionGuard from '@/components/PermissionGuard';
import ListReturnBackButton from '@/components/ListReturnBackButton';
import axiosInstance from '@/utils/axios';
import { useToast } from '@/hooks/use-toast';
import { Loader2 } from 'lucide-react';
import { useInheritedTaskAction } from '@/app/task-manager/useInheritedTaskAction';
import VehicleServiceFlowBoard from '@/app/HRM/Asset/Vehicle/components/VehicleServiceFlowBoard';
import VehicleOilServiceWorkflowPanel from '@/app/HRM/Asset/Vehicle/components/VehicleOilServiceWorkflowPanel';
import VehicleOilServiceDetailHeaderCards from '@/app/HRM/Asset/Vehicle/components/VehicleOilServiceDetailHeaderCards';
import { normalizeMongoId } from '@/app/HRM/Asset/Vehicle/components/vehicleServiceUtils';
import { canUserActAsVehicleServiceHr, canUserEditShopSchedule, isCurrentUserFlowchartAdminOfficer } from '@/app/HRM/Asset/Vehicle/utils/vehicleOilServiceAccess';
import { VEHICLE_HANDOVER_ASSIGN_WORKFLOW_TRACKER_CONFIG } from '@/app/HRM/Asset/Vehicle/utils/vehicleHandoverAssignWorkflowTrackerConfig';
import { parseStoredSessionUser } from '@/utils/permissions';
import { fetchFlowchartRows } from '@/utils/flowchartRowsCache';
import {
    pickFlowchartAccountsRow,
    pickFlowchartHrRow,
} from '@/app/HRM/Asset/Vehicle/utils/vehicleHandoverAssignWorkflow';

const { servicePage: carWashPageLayout } = VEHICLE_HANDOVER_ASSIGN_WORKFLOW_TRACKER_CONFIG;

function sameEmployee(row, user) {
    if (!row || !user) return false;
    const empRef = row.empObjectId;
    const rowMongo = typeof empRef === 'object' && empRef ? empRef._id || empRef.id : empRef;
    const myEmp = user.employeeObjectId;
    const myId = user._id || user.id;
    if (rowMongo && myEmp && String(rowMongo) === String(myEmp)) return true;
    if (rowMongo && myId && String(rowMongo) === String(myId)) return true;
    const norm = (value) => String(value || '').toLowerCase().replace(/\s+/g, '');
    const rowCode = norm(row.employeeId || (typeof empRef === 'object' && empRef?.employeeId) || '');
    const myCode = norm(user.employeeId || '');
    return Boolean(rowCode && myCode && rowCode === myCode);
}

function CarWashServicePage() {
    const params = useParams();
    const router = useRouter();
    const { toast } = useToast();
    const vehicleId = normalizeMongoId(params?.id);
    const serviceId = normalizeMongoId(params?.serviceId);
    const [asset, setAsset] = useState(null);
    const [loading, setLoading] = useState(true);
    const [currentUser, setCurrentUser] = useState(null);
    const [flowchartRows, setFlowchartRows] = useState([]);
    const inherited = useInheritedTaskAction(vehicleId, { serviceId });

    const load = useCallback(async () => {
        if (!vehicleId) return;
        try {
            const response = await axiosInstance.get(`/AssetItem/detail/${vehicleId}`, {
                params: serviceId ? { serviceId } : undefined,
            });
            setAsset(response.data || null);
        } catch (error) {
            toast({
                variant: 'destructive',
                title: 'Could not load car wash',
                description: error.response?.data?.message || 'Try again.',
            });
        } finally {
            setLoading(false);
        }
    }, [serviceId, toast, vehicleId]);

    useEffect(() => {
        setCurrentUser(parseStoredSessionUser());
        fetchFlowchartRows().then((rows) => setFlowchartRows(Array.isArray(rows) ? rows : [])).catch(() => setFlowchartRows([]));
        load();
    }, [load]);

    const service = useMemo(() => {
        const rows = Array.isArray(asset?.services) ? asset.services : [];
        return rows.find((row) => normalizeMongoId(row?._id) === serviceId) || null;
    }, [asset, serviceId]);

    const canAdmin = useMemo(
        () => canUserEditShopSchedule(currentUser, flowchartRows),
        [currentUser, flowchartRows],
    );
    const canAdminReview = useMemo(
        () => isCurrentUserFlowchartAdminOfficer(currentUser, flowchartRows),
        [currentUser, flowchartRows],
    );
    const canHr = canUserActAsVehicleServiceHr(
        currentUser,
        sameEmployee(pickFlowchartHrRow(flowchartRows), currentUser),
        inherited.canAct,
    );
    const canAccounts = sameEmployee(pickFlowchartAccountsRow(flowchartRows), currentUser) || inherited.canAct;

    return (
        <div className="flex min-h-screen w-full bg-[#F2F6F9]">
            <Sidebar />
            <div className="flex min-w-0 flex-1 flex-col">
                <Navbar />
                <div className="flex-1 flex flex-col items-stretch justify-start py-8 relative overflow-y-auto w-full px-6 md:px-8">
                    <div className="w-full flex items-center justify-between mb-2 print:hidden">
                        <ListReturnBackButton onNavigate={() => router.push(`/HRM/Asset/Vehicle/details/${vehicleId}?tab=service`)} />
                    </div>
                    {loading ? (
                        <div className="flex justify-center py-16">
                            <Loader2 className="animate-spin text-slate-400" size={28} />
                        </div>
                    ) : !service ? (
                        <p className="mt-6 text-sm text-slate-600">This car wash request could not be found.</p>
                    ) : (
                        <>
                            <VehicleOilServiceDetailHeaderCards
                                vehicle={asset}
                                service={service}
                                isDraft={false}
                                canEditAssignment={false}
                            />
                            <div className={carWashPageLayout.rowClassName}>
                                <div className={carWashPageLayout.mainColumnClassName}>
                                    <VehicleServiceFlowBoard
                                        asset={asset}
                                        service={service}
                                        vehicleId={vehicleId}
                                        serviceId={serviceId}
                                        serviceType="Car Wash"
                                        canAdmin={canAdmin}
                                        canAdminReview={canAdminReview}
                                        canHr={canHr}
                                        canAccounts={canAccounts}
                                        onUpdated={(updated) => {
                                            if (updated?._id) setAsset(updated);
                                            else load();
                                        }}
                                    />
                                </div>
                                <div className={carWashPageLayout.sideColumnClassName}>
                                    <VehicleOilServiceWorkflowPanel
                                        asset={asset}
                                        service={service}
                                        flowchartRows={flowchartRows}
                                        className="min-h-[320px] flex-1"
                                    />
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}

export default function Page() {
    return (
        <PermissionGuard moduleId="hrm_asset_vehicle" redirectTo="/dashboard">
            <CarWashServicePage />
        </PermissionGuard>
    );
}
