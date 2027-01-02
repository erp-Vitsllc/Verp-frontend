'use client';

import { useState, useEffect, useCallback, useRef, Suspense, useMemo } from 'react';
import { usePersistListReturnState } from '@/hooks/usePersistListReturnState';
import { useSearchParams, useRouter } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import Navbar from '@/components/Navbar';
import PermissionGuard from '@/components/PermissionGuard';
import ListTableRowLink from '@/components/ListTableRowLink';
import axiosInstance from '@/utils/axios';
import AddRewardModal from './components/AddRewardModal';
import PendingRewardRequestsModal from './components/PendingRewardRequestsModal';
import { Trash2, X, Bell } from 'lucide-react';
import SortableTh, { compareSortValues, recordIdSortValue, toggleSortState } from '@/components/SortableTh';
import ErpListPagination, { ERP_HRM_LIST_PAGE_SIZES, resolveListPageSize } from '@/components/ErpListPagination';
import { useToast } from '@/hooks/use-toast';
import ErpErrorBanner from '@/components/ErpErrorBanner';
import { isAdmin } from '@/utils/permissions';
import { canAccessCreateReward } from '@/app/HRM/Reward/utils/rewardPermissionAccess';
import { formatRewardStatusLabel, formatRewardPaymentStatusLabel, buildRewardHeaderStats, rewardMatchesStatusFilter, isRewardApprovedStatus, isRewardVisibleInDefaultList } from '@/app/HRM/Reward/utils/rewardStatusDisplay';
import { fetchRewardPendingInbox } from '@/utils/pendingInboxFetch';
import {
    countVisibleRewardPendingInbox,
    notifyRewardPendingInboxChanged,
} from '@/app/HRM/Reward/utils/rewardPendingInboxCount';
import { clearModuleNotificationFeedsCache } from '@/utils/moduleNotifications';
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    LabelList,
    Cell
} from 'recharts';
import RechartsBox from '@/components/charts/RechartsBox';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";

// Animated Counter Component
const AnimatedCounter = ({ value, duration = 600 }) => {
    const [count, setCount] = useState(0);

    useEffect(() => {
        let startTime;
        let animationFrame;

        const animate = (timestamp) => {
            if (!startTime) startTime = timestamp;
            const progress = timestamp - startTime;

            if (progress < duration) {
                const percentage = progress / duration;
                // Ease out quart
                const easeOut = 1 - Math.pow(1 - percentage, 4);
                setCount(Math.floor(easeOut * value));
                animationFrame = requestAnimationFrame(animate);
            } else {
                setCount(value);
            }
        };

        animationFrame = requestAnimationFrame(animate);

        return () => cancelAnimationFrame(animationFrame);
    }, [value, duration]);

    return <>{count}</>;
};

function RewardContent() {
    const searchParams = useSearchParams();
    const router = useRouter(); // Initialize router
    const { toast } = useToast();
    const filterType = searchParams.get('filter'); // 'my_team' checking
    const [mounted, setMounted] = useState(false);
    const [rewards, setRewards] = useState([]);
    const [employees, setEmployees] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [showAddModal, setShowAddModal] = useState(false);
    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
    const [selectedStatus, setSelectedStatus] = useState(() => searchParams.get('status') || 'All');
    const [rewardToDelete, setRewardToDelete] = useState(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const [selectedEmployeeRewards, setSelectedEmployeeRewards] = useState(null);
    const [isEmpModalOpen, setIsEmpModalOpen] = useState(false);
    const [pendingInboxModalOpen, setPendingInboxModalOpen] = useState(false);
    const [pendingInboxCount, setPendingInboxCount] = useState(0);
    const [sortKey, setSortKey] = useState('rewardId');
    const [sortDirection, setSortDirection] = useState('desc');
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const fetchingRef = useRef(false);

    const listReturnParams = useMemo(() => ({
        status: selectedStatus,
        ...(filterType ? { filter: filterType } : {}),
    }), [selectedStatus, filterType]);

    usePersistListReturnState(listReturnParams);

    useEffect(() => {
        const status = searchParams.get('status');
        if (status) setSelectedStatus(status);
    }, [searchParams]);

    useEffect(() => {
        setMounted(true);
    }, []);

    // Fetch employees for dropdown
    const fetchEmployees = useCallback(async () => {
        try {
            const response = await axiosInstance.get('/Employee');
            setEmployees(response.data.employees || []);
        } catch (err) {
            console.error('Error fetching employees:', err);
        }
    }, []);

    // Fetch rewards from backend
    const fetchRewards = useCallback(async () => {
        if (fetchingRef.current) {
            return;
        }

        try {
            fetchingRef.current = true;
            setLoading(true);
            setError('');

            let endpoint = '/Reward';
            const params = {};

            // Check if filter=my_team is active
            if (filterType === 'my_team') {
                const userData = localStorage.getItem('employeeUser');
                if (userData) {
                    try {
                        const user = JSON.parse(userData);
                        // backend expects 'reporteeOf' to filter by manager's ID
                        // We use employeeId because backend looks up by employeeId OR _id
                        if (user.employeeId) {
                            params.reporteeOf = user.employeeId;
                        }
                    } catch (e) {
                        console.error('Error parsing user data for filter:', e);
                    }
                }
            }

            const response = await axiosInstance.get(endpoint, { params });
            setRewards(response.data.rewards || response.data || []);
        } catch (err) {
            console.error('Error fetching rewards:', err);
            setError(err.response?.data?.message || err.message || 'Failed to fetch rewards');
            setRewards([]);
        } finally {
            setLoading(false);
            fetchingRef.current = false;
        }
    }, [filterType]);

    const fetchPendingInboxCount = useCallback(async ({ force = false } = {}) => {
        try {
            const items = await fetchRewardPendingInbox(axiosInstance, { skipToast: true, force });
            setPendingInboxCount(countVisibleRewardPendingInbox(items));
            // Do NOT notify on warm/poll — mutations/modals call notifyRewardPendingInboxChanged().
        } catch {
            setPendingInboxCount(0);
        }
    }, []);

    useEffect(() => {
        if (mounted) {
            fetchRewards();
            fetchEmployees();
            fetchPendingInboxCount();
        }
    }, [mounted, fetchRewards, fetchEmployees, fetchPendingInboxCount]);

    const handleAddReward = () => {
        setShowAddModal(true);
    };

    const handleModalSuccess = () => {
        fetchRewards();
        notifyRewardPendingInboxChanged();
        fetchPendingInboxCount({ force: true });
    };

    const handleDeleteClick = (reward) => {
        setRewardToDelete(reward);
        setIsDeleteDialogOpen(true);
    };

    const handleDeleteConfirm = async () => {
        if (!rewardToDelete) return;

        try {
            setIsDeleting(true);
            await axiosInstance.delete(`/Reward/${rewardToDelete._id}`);
            toast({
                title: "Success",
                description: "Reward record deleted successfully",
                variant: "success",
            });
            notifyRewardPendingInboxChanged();
            clearModuleNotificationFeedsCache();
            fetchRewards();
            fetchPendingInboxCount({ force: true });
        } catch (err) {
            console.error('Error deleting reward:', err);
            toast({
                title: "Error",
                description: err.response?.data?.message || "Failed to delete reward",
                variant: "destructive",
            });
        } finally {
            setIsDeleting(false);
            setIsDeleteDialogOpen(false);
            setRewardToDelete(null);
        }
    };

    const currentViewer = useMemo(() => {
        if (typeof window === 'undefined') return null;
        try {
            const raw =
                localStorage.getItem('employeeUser') || localStorage.getItem('user') || '';
            if (!raw) return isAdmin() ? { isAdmin: true } : null;
            const user = JSON.parse(raw);
            return { ...user, isAdmin: isAdmin() };
        } catch {
            return isAdmin() ? { isAdmin: true } : null;
        }
    }, [mounted]);

    // Drafts stay in this list only for their creator. Everyone else sees the other statuses.
    const visibleRewards = useMemo(
        () => rewards.filter((reward) => isRewardVisibleInDefaultList(reward, currentViewer)),
        [rewards, currentViewer],
    );

    // Header cards: Total = all except Draft; each card name matches its filter exactly.
    const stats = useMemo(() => buildRewardHeaderStats(visibleRewards), [visibleRewards]);

    const filteredRewards = useMemo(
        () =>
            visibleRewards.filter((r) =>
                rewardMatchesStatusFilter(r, selectedStatus, currentViewer),
            ),
        [visibleRewards, selectedStatus, currentViewer],
    );

    const sortedRewards = useMemo(() => {
        const list = [...filteredRewards];
        const dir = sortDirection;
        const getVal = (r) => {
            switch (sortKey) {
                case 'slNo':
                case 'rewardId':
                    return recordIdSortValue(r.rewardId || r._id || '');
                case 'employeeId':
                    return r.employeeId || '';
                case 'employeeName':
                    return r.employeeName || '';
                case 'rewardType':
                    return r.rewardType || '';
                case 'rewardStatus':
                    return formatRewardStatusLabel(r.rewardStatus, r) || r.rewardStatus || '';
                case 'paymentStatus':
                    return formatRewardPaymentStatusLabel(r) || '';
                default:
                    return recordIdSortValue(r.rewardId || '');
            }
        };
        list.sort((a, b) => compareSortValues(getVal(a), getVal(b), dir));
        return list;
    }, [filteredRewards, sortKey, sortDirection]);

    useEffect(() => {
        setCurrentPage(1);
    }, [selectedStatus, filterType, sortKey, sortDirection, pageSize]);

    const rewardPageSize = resolveListPageSize(pageSize, sortedRewards.length);
    const rewardTotalPages = Math.max(1, Math.ceil(sortedRewards.length / rewardPageSize) || 1);
    const rewardSafePage = Math.min(currentPage, rewardTotalPages);
    const pagedRewards = useMemo(() => {
        const start = (rewardSafePage - 1) * rewardPageSize;
        return sortedRewards.slice(start, start + rewardPageSize);
    }, [sortedRewards, rewardSafePage, rewardPageSize]);

    const handleSort = useCallback((key) => {
        const next = toggleSortState(sortKey, sortDirection, key);
        setSortKey(next.sortKey);
        setSortDirection(next.sortDirection);
    }, [sortKey, sortDirection]);

    // Calculate Bar Chart Data (Rewards per employee)
    const chartData = useMemo(() => {
        const empDataMap = Object.create(null);
        rewards
            .filter((r) => isRewardApprovedStatus(r))
            .forEach((r) => {
                const name = r.employeeName || 'N/A';
                const displayName = name.split(' ')[0];
                if (!empDataMap[name]) {
                    empDataMap[name] = { name: displayName, fullName: name, value: 0, rewards: [] };
                }
                empDataMap[name].value += 1;
                empDataMap[name].rewards.push(r);
            });
        return Object.values(empDataMap)
            .sort((a, b) => b.value - a.value)
            .slice(0, 8);
    }, [rewards]);

    const handleBarClick = (data) => {
        if (data && data.rewards) {
            setSelectedEmployeeRewards(data);
            setIsEmpModalOpen(true);
        }
    };

    if (!mounted) {
        return null;
    }

    return (
        <PermissionGuard moduleId="hrm_reward" permissionType="view">
            <div className="flex min-h-screen w-full max-w-full overflow-x-hidden" style={{ backgroundColor: '#F2F6F9' }}>
                <Sidebar />
                <div className="flex-1 flex flex-col min-w-0 w-full max-w-full">
                    <Navbar />
                    <div className="p-3 sm:p-5 lg:p-8 w-full max-w-full overflow-x-hidden" style={{ backgroundColor: '#F2F6F9' }}>
                        {/* Header and Actions in Single Row */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 mb-4 sm:mb-6 lg:mb-8">
                            {/* Left Side - Header */}
                            <div className="min-w-0">
                                <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-800 mb-1 sm:mb-2">Rewards</h1>
                                <p className="text-sm sm:text-base text-gray-600">
                                    Manage and track employee rewards
                                </p>
                            </div>

                            {/* Right Side - Actions Bar */}
                            <div className="flex flex-wrap items-center gap-2 sm:gap-3 lg:gap-4">
                                <button
                                    type="button"
                                    onClick={() => setPendingInboxModalOpen(true)}
                                    className="relative p-1.5 sm:p-2 hover:bg-amber-50 rounded-lg transition-colors bg-white shadow-sm border border-amber-200/80 text-amber-800 shrink-0"
                                    title="Reward notifications assigned to you"
                                >
                                    <Bell size={20} />
                                    {pendingInboxCount > 0 ? (
                                        <span className="absolute -top-1 -right-1 min-w-[1.125rem] h-[1.125rem] px-0.5 rounded-full bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-black leading-none flex items-center justify-center border-2 border-white shadow-sm tabular-nums">
                                            {pendingInboxCount > 99 ? '99+' : pendingInboxCount}
                                        </span>
                                    ) : null}
                                </button>
                                {mounted && canAccessCreateReward() && (
                                    <button
                                        onClick={handleAddReward}
                                        className="bg-teal-500 hover:bg-teal-600 text-white px-3 sm:px-6 py-1.5 sm:py-2 rounded-lg font-medium flex items-center gap-1.5 sm:gap-2 transition-colors shadow-sm text-xs sm:text-sm whitespace-nowrap"
                                    >
                                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                            <path d="M12 5v14M5 12h14"></path>
                                        </svg>
                                        Add Reward
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Reward Dashboard */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4 lg:gap-6 mb-4 sm:mb-6 lg:mb-8 items-stretch">
                            {/* Stats Grid (White BG / Grey Boxes) */}
                            <div className={`bg-white rounded-xl p-3 sm:p-4 lg:p-6 border ${selectedStatus !== 'All' ? 'border-blue-500 ring-1 ring-blue-500' : 'border-gray-100'} shadow-sm flex flex-col overflow-hidden transition-all h-auto min-h-[220px] sm:min-h-[280px] lg:h-[320px]`}>
                                <h3 className="text-sm sm:text-base lg:text-lg font-bold text-gray-800 mb-2 sm:mb-4 flex justify-between items-center gap-2">
                                    Reward Statistics
                                    {selectedStatus !== 'All' && (
                                        <span className="text-xs font-medium text-blue-600 bg-blue-50 px-2 py-1 rounded">
                                            Filtered: {selectedStatus}
                                        </span>
                                    )}
                                    {selectedStatus === 'All' && (
                                        <span className="text-[calc(10px*var(--erp-ui))] sm:text-xs font-medium text-slate-500">
                                            My drafts + all other statuses
                                        </span>
                                    )}
                                </h3>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 lg:gap-4 flex-1">
                                    {/* Row 1 */}
                                    <div
                                        onClick={() => setSelectedStatus('All')}
                                        className={`p-2 sm:p-3 lg:p-4 rounded-lg flex flex-col items-center justify-center text-center cursor-pointer transition-all hover:scale-[1.02] ${selectedStatus === 'All' ? 'bg-blue-100 shadow-inner' : 'bg-gray-100'}`}
                                    >
                                        <span className="text-[calc(9px*var(--erp-ui))] sm:text-xs font-bold text-gray-500 uppercase mb-1 sm:mb-2 min-h-[1.5rem] sm:h-8 flex items-center justify-center leading-tight">Total Rewards</span>
                                        <span className="text-xl sm:text-2xl lg:text-3xl font-black text-[#EA3D2F]">
                                            <AnimatedCounter value={stats.total} />
                                        </span>
                                    </div>
                                    <div
                                        onClick={() => setSelectedStatus('Pending')}
                                        className={`p-2 sm:p-3 lg:p-4 rounded-lg flex flex-col items-center justify-center text-center cursor-pointer transition-all hover:scale-[1.02] ${selectedStatus === 'Pending' ? 'bg-blue-100 shadow-inner' : 'bg-gray-100'}`}
                                    >
                                        <span className="text-[calc(9px*var(--erp-ui))] sm:text-xs font-bold text-gray-500 uppercase mb-1 sm:mb-2 min-h-[1.5rem] sm:h-8 flex items-center justify-center leading-tight">Pending Reward</span>
                                        <span className="text-xl sm:text-2xl lg:text-3xl font-black text-[#EA3D2F]">
                                            <AnimatedCounter value={stats.pending} />
                                        </span>
                                    </div>
                                    <div
                                        onClick={() => setSelectedStatus('Approved')}
                                        className={`p-2 sm:p-3 lg:p-4 rounded-lg flex flex-col items-center justify-center text-center cursor-pointer transition-all hover:scale-[1.02] ${selectedStatus === 'Approved' ? 'bg-blue-100 shadow-inner' : 'bg-gray-100'}`}
                                    >
                                        <span className="text-[calc(9px*var(--erp-ui))] sm:text-xs font-bold text-gray-500 uppercase mb-1 sm:mb-2 min-h-[1.5rem] sm:h-8 flex items-center justify-center leading-tight">Approved Reward</span>
                                        <span className="text-xl sm:text-2xl lg:text-3xl font-black text-[#EA3D2F]">
                                            <AnimatedCounter value={stats.approved} />
                                        </span>
                                    </div>
                                    <div
                                        onClick={() => setSelectedStatus('Rejected')}
                                        className={`p-2 sm:p-3 lg:p-4 rounded-lg flex flex-col items-center justify-center text-center cursor-pointer transition-all hover:scale-[1.02] ${selectedStatus === 'Rejected' ? 'bg-blue-100 shadow-inner' : 'bg-gray-100'}`}
                                    >
                                        <span className="text-[calc(9px*var(--erp-ui))] sm:text-xs font-bold text-gray-500 uppercase mb-1 sm:mb-2 min-h-[1.5rem] sm:h-8 flex items-center justify-center leading-tight">Rejected Reward</span>
                                        <span className="text-xl sm:text-2xl lg:text-3xl font-black text-[#EA3D2F]">
                                            <AnimatedCounter value={stats.rejected} />
                                        </span>
                                    </div>
                                    {/* Row 2 */}
                                    <div
                                        onClick={() => setSelectedStatus('Draft')}
                                        className={`p-2 sm:p-3 lg:p-4 rounded-lg flex flex-col items-center justify-center text-center cursor-pointer transition-all hover:scale-[1.02] ${selectedStatus === 'Draft' ? 'bg-blue-100 shadow-inner' : 'bg-gray-100'}`}
                                    >
                                        <span className="text-[calc(9px*var(--erp-ui))] sm:text-xs font-bold text-gray-500 uppercase mb-1 sm:mb-2 min-h-[1.5rem] sm:h-8 flex items-center justify-center leading-tight">Draft Reward</span>
                                        <span className="text-xl sm:text-2xl lg:text-3xl font-black text-[#EA3D2F]">
                                            <AnimatedCounter value={stats.draft} />
                                        </span>
                                    </div>
                                    <div
                                        onClick={() => setSelectedStatus('Cash')}
                                        className={`p-2 sm:p-3 lg:p-4 rounded-lg flex flex-col items-center justify-center text-center cursor-pointer transition-all hover:scale-[1.02] ${selectedStatus === 'Cash' ? 'bg-blue-100 shadow-inner' : 'bg-gray-100'}`}
                                    >
                                        <span className="text-[calc(9px*var(--erp-ui))] sm:text-xs font-bold text-gray-500 uppercase mb-1 sm:mb-2 min-h-[1.5rem] sm:h-8 flex items-center justify-center leading-tight">Cash Reward</span>
                                        <span className="text-xl sm:text-2xl lg:text-3xl font-black text-[#EA3D2F]">
                                            <AnimatedCounter value={stats.cash} />
                                        </span>
                                    </div>
                                    <div
                                        onClick={() => setSelectedStatus('Gift')}
                                        className={`p-2 sm:p-3 lg:p-4 rounded-lg flex flex-col items-center justify-center text-center cursor-pointer transition-all hover:scale-[1.02] ${selectedStatus === 'Gift' ? 'bg-blue-100 shadow-inner' : 'bg-gray-100'}`}
                                    >
                                        <span className="text-[calc(9px*var(--erp-ui))] sm:text-xs font-bold text-gray-500 uppercase mb-1 sm:mb-2 min-h-[1.5rem] sm:h-8 flex items-center justify-center leading-tight">Gift Reward</span>
                                        <span className="text-xl sm:text-2xl lg:text-3xl font-black text-[#EA3D2F]">
                                            <AnimatedCounter value={stats.gift} />
                                        </span>
                                    </div>
                                    <div
                                        onClick={() => setSelectedStatus('Certificate')}
                                        className={`p-2 sm:p-3 lg:p-4 rounded-lg flex flex-col items-center justify-center text-center cursor-pointer transition-all hover:scale-[1.02] ${selectedStatus === 'Certificate' ? 'bg-blue-100 shadow-inner' : 'bg-gray-100'}`}
                                    >
                                        <span className="text-[calc(9px*var(--erp-ui))] sm:text-xs font-bold text-gray-500 uppercase mb-1 sm:mb-2 min-h-[1.5rem] sm:h-8 flex items-center justify-center leading-tight">Certificate Reward</span>
                                        <span className="text-xl sm:text-2xl lg:text-3xl font-black text-[#EA3D2F]">
                                            <AnimatedCounter value={stats.certificate} />
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Bar Chart Panel */}
                            <div className="bg-white rounded-xl p-3 sm:p-4 lg:p-6 border border-gray-100 shadow-sm flex flex-col overflow-hidden h-auto min-h-[220px] sm:min-h-[280px] lg:h-[320px]">
                                <h3 className="text-xs sm:text-sm font-bold text-[#475569] mb-3 sm:mb-6 lg:mb-8 text-center uppercase tracking-widest">Reward List</h3>
                                <div className="flex-1 w-full min-h-[180px] sm:min-h-[240px] lg:min-h-[280px] min-w-0">
                                    <RechartsBox height={300} minHeight={240}>
                                        <BarChart
                                            data={chartData}
                                            margin={{ top: 20, right: 10, left: -20, bottom: 20 }}
                                            barGap={8}
                                        >
                                            <defs>
                                                <linearGradient id="barGradient" x1="0" y1="0" x2="0" y2="1">
                                                    <stop offset="0%" stopColor="#2563EB" stopOpacity={0.9} />
                                                    <stop offset="100%" stopColor="#60A5FA" stopOpacity={0.8} />
                                                </linearGradient>
                                            </defs>
                                            <CartesianGrid strokeDasharray="0" vertical={false} stroke="#F1F5F9" />
                                            <XAxis
                                                dataKey="name"
                                                axisLine={{ stroke: '#E2E8F0' }}
                                                tickLine={false}
                                                tick={{ fill: '#64748B', fontSize: 12, fontWeight: 500 }}
                                                interval={0}
                                                dy={10}
                                            />
                                            <YAxis hide={true} />
                                            <Tooltip
                                                cursor={{ fill: 'transparent' }}
                                                content={({ active, payload }) => {
                                                    if (active && payload && payload.length) {
                                                        const data = payload[0].payload;
                                                        return (
                                                            <div className="bg-white p-3 rounded-lg border border-gray-100 shadow-lg outline-none">
                                                                <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Employee</p>
                                                                <p className="text-sm font-bold text-gray-800">{data.fullName}</p>
                                                                <div className="flex items-center gap-2 mt-2">
                                                                    <div className="w-2 h-2 rounded-full bg-blue-500"></div>
                                                                    <p className="text-sm font-medium text-gray-600">Rewards: <span className="font-bold text-gray-900">{data.value}</span></p>
                                                                </div>
                                                            </div>
                                                        );
                                                    }
                                                    return null;
                                                }}
                                            />
                                            <Bar
                                                dataKey="value"
                                                fill="url(#barGradient)"
                                                radius={[4, 4, 0, 0]}
                                                barSize={45}
                                                animationDuration={1000}
                                                onClick={(data) => handleBarClick(data)}
                                                className="cursor-pointer"
                                            >
                                                <LabelList
                                                    dataKey="value"
                                                    position="top"
                                                    style={{ fill: '#475569', fontSize: 13, fontWeight: 'bold' }}
                                                    offset={10}
                                                />
                                            </Bar>
                                        </BarChart>
                                    </RechartsBox>
                                </div>
                            </div>
                        </div>

                        {/* Error Message */}
                        {error && (
                            <ErpErrorBanner className="mb-4" />
                        )}

                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3 sm:mb-4">
                            <h2 className="text-lg sm:text-xl font-bold text-gray-800">Reward Directory</h2>
                            <div className="relative min-w-[140px] sm:min-w-[180px] flex-1 sm:flex-none">
                                <select
                                    value={selectedStatus}
                                    onChange={(e) => setSelectedStatus(e.target.value)}
                                    className="w-full h-[34px] sm:h-[38px] px-3 sm:px-4 border border-gray-800/10 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-xs sm:text-sm bg-white appearance-none cursor-pointer shadow-sm transition-all font-medium"
                                    aria-label="Filter by status"
                                >
                                    <option value="All">Default (my Draft + others)</option>
                                    <option value="Pending">Pending</option>
                                    <option value="Approved">Approved</option>
                                    <option value="Rejected">Rejected</option>
                                    <option value="Draft">Draft</option>
                                    <option value="Cash">Cash</option>
                                    <option value="Gift">Gift</option>
                                    <option value="Certificate">Certificate</option>
                                </select>
                            </div>
                        </div>

                        {/* Rewards Table */}
                        <div className="bg-white rounded-lg shadow-sm overflow-hidden w-full max-w-full border border-gray-200">
                            <div className="overflow-x-auto w-full max-w-full">
                                <table className="w-full min-w-[640px] sm:min-w-[780px] lg:min-w-0 table-auto text-xs sm:text-sm">
                                    <thead className="bg-gray-50 border-b border-gray-200">
                                        <tr>
                                            <SortableTh
                                                label="SL No"
                                                sortKey="slNo"
                                                activeKey={sortKey}
                                                direction={sortDirection}
                                                onSort={handleSort}
                                                className="w-14 sm:w-16"
                                            />
                                            <SortableTh
                                                label="Reward ID"
                                                sortKey="rewardId"
                                                activeKey={sortKey}
                                                direction={sortDirection}
                                                onSort={handleSort}
                                            />
                                            <SortableTh
                                                label="Emp. ID"
                                                sortKey="employeeId"
                                                activeKey={sortKey}
                                                direction={sortDirection}
                                                onSort={handleSort}
                                            />
                                            <SortableTh
                                                label="Name"
                                                sortKey="employeeName"
                                                activeKey={sortKey}
                                                direction={sortDirection}
                                                onSort={handleSort}
                                            />
                                            <SortableTh
                                                label="Reward Type"
                                                sortKey="rewardType"
                                                activeKey={sortKey}
                                                direction={sortDirection}
                                                onSort={handleSort}
                                            />
                                            <SortableTh
                                                label="Reward Status"
                                                sortKey="rewardStatus"
                                                activeKey={sortKey}
                                                direction={sortDirection}
                                                onSort={handleSort}
                                            />
                                            <SortableTh
                                                label="Payment Status"
                                                sortKey="paymentStatus"
                                                activeKey={sortKey}
                                                direction={sortDirection}
                                                onSort={handleSort}
                                            />
                                            <th className="px-2 sm:px-4 lg:px-6 py-2 sm:py-3 text-right text-[calc(10px*var(--erp-ui))] sm:text-xs font-semibold text-gray-700 uppercase tracking-wider">
                                                Actions
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="bg-white divide-y divide-gray-200">
                                        {loading ? (
                                            <tr>
                                                <td colSpan="8" className="px-2 sm:px-4 lg:px-6 py-6 sm:py-8 text-center text-xs sm:text-sm text-gray-500">
                                                    Loading rewards...
                                                </td>
                                            </tr>
                                        ) : sortedRewards.length === 0 ? (
                                            <tr>
                                                <td colSpan="8" className="px-2 sm:px-4 lg:px-6 py-6 sm:py-8 text-center text-xs sm:text-sm text-gray-500">
                                                    No rewards found matching "{selectedStatus}".
                                                </td>
                                            </tr>
                                        ) : (
                                            pagedRewards.map((reward, index) => {
                                                const rewardHref = `/HRM/Reward/rewrd.${reward.rewardId || reward._id}`;
                                                return (
                                                <ListTableRowLink
                                                    key={reward._id || reward.rewardId}
                                                    href={rewardHref}
                                                    router={router}
                                                >
                                                <tr
                                                    className="relative hover:bg-gray-50 transition-colors group cursor-pointer"
                                                >
                                                    <td className="px-2 sm:px-4 lg:px-6 py-2 sm:py-3 whitespace-nowrap text-xs sm:text-sm text-gray-500 tabular-nums">
                                                        <div className="relative z-10 pointer-events-none">{(rewardSafePage - 1) * rewardPageSize + index + 1}</div>
                                                    </td>
                                                    <td className="px-2 sm:px-4 lg:px-6 py-2 sm:py-3 whitespace-nowrap text-xs sm:text-sm font-medium text-gray-900">
                                                        <div className="relative z-10 pointer-events-none">
                                                            {reward.rewardId || 'N/A'}
                                                        </div>
                                                    </td>
                                                    <td className="px-2 sm:px-4 lg:px-6 py-2 sm:py-3 whitespace-nowrap text-xs sm:text-sm text-gray-700">
                                                        <div className="relative z-10 pointer-events-none">{reward.employeeId || 'N/A'}</div>
                                                    </td>
                                                    <td className="px-2 sm:px-4 lg:px-6 py-2 sm:py-3 whitespace-nowrap text-xs sm:text-sm text-gray-700">
                                                        <div className="relative z-10 pointer-events-none">{reward.employeeName || 'N/A'}</div>
                                                    </td>
                                                    <td className="px-2 sm:px-4 lg:px-6 py-2 sm:py-3 whitespace-nowrap text-xs sm:text-sm text-gray-700">
                                                        <div className="relative z-10 pointer-events-none">{reward.rewardType || 'N/A'}</div>
                                                    </td>
                                                    <td className="px-2 sm:px-4 lg:px-6 py-2 sm:py-3 whitespace-nowrap">
                                                        <div className="relative z-10 pointer-events-none">
                                                            <span
                                                                className={`px-3 py-1 rounded-full text-xs font-medium ${reward.rewardStatus === 'Active' || reward.rewardStatus === 'Approved' || reward.rewardStatus === 'Approved (Paid)' || reward.rewardStatus === 'Pending Accounts' || reward.rewardStatus === 'Completed'
                                                                    ? 'bg-green-100 text-green-800'
                                                                    : reward.rewardStatus === 'Pending' || reward.rewardStatus === 'Pending Authorization'
                                                                        ? 'bg-yellow-100 text-yellow-800'
                                                                        : reward.rewardStatus === 'Rejected' || reward.rewardStatus === 'Cancelled'
                                                                            ? 'bg-red-100 text-red-800'
                                                                            : 'bg-gray-100 text-gray-700'
                                                                    }`}
                                                            >
                                                                {formatRewardStatusLabel(reward.rewardStatus, reward) || 'N/A'}
                                                            </span>
                                                        </div>
                                                    </td>
                                                    <td className="px-2 sm:px-4 lg:px-6 py-2 sm:py-3 whitespace-nowrap">
                                                        <div className="relative z-10 pointer-events-none">
                                                            {(() => {
                                                                const paymentStatus = formatRewardPaymentStatusLabel(reward);
                                                                return (
                                                                    <span
                                                                        className={`px-3 py-1 rounded-full text-xs font-medium ${
                                                                            paymentStatus === 'Billed'
                                                                                ? 'bg-emerald-100 text-emerald-800'
                                                                                : paymentStatus === 'Pending'
                                                                                    ? 'bg-amber-100 text-amber-800'
                                                                                    : 'bg-gray-100 text-gray-500'
                                                                        }`}
                                                                    >
                                                                        {paymentStatus}
                                                                    </span>
                                                                );
                                                            })()}
                                                        </div>
                                                    </td>
                                                    <td className="px-2 sm:px-4 lg:px-6 py-2 sm:py-3 whitespace-nowrap text-right">
                                                        <div className="relative z-20 flex items-center justify-end gap-2">
                                                            {(isAdmin() || canAccessCreateReward()) && (
                                                                <button
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        handleDeleteClick(reward);
                                                                    }}
                                                                    className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all"
                                                                    title="Delete Reward"
                                                                >
                                                                    <Trash2 size={18} />
                                                                </button>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                                </ListTableRowLink>
                                                );
                                            })
                                        )}
                                    </tbody>
                                </table>
                            </div>
                            {!loading && sortedRewards.length > 0 ? (
                                <ErpListPagination
                                    currentPage={rewardSafePage}
                                    pageSize={pageSize}
                                    totalItems={sortedRewards.length}
                                    onPageChange={setCurrentPage}
                                    onPageSizeChange={setPageSize}
                                    itemLabel="rewards"
                                    pageSizes={ERP_HRM_LIST_PAGE_SIZES}
                                />
                            ) : null}
                        </div>
                    </div>
                </div>
            </div>

            {/* Add Reward Modal */}
            <AddRewardModal
                isOpen={showAddModal}
                onClose={() => setShowAddModal(false)}
                onSuccess={handleModalSuccess}
                employees={employees}
            />

            <PendingRewardRequestsModal
                isOpen={pendingInboxModalOpen}
                onClose={() => setPendingInboxModalOpen(false)}
                onRefreshParent={() => {
                    fetchRewards();
                    fetchPendingInboxCount({ force: true });
                }}
                onPendingInboxCount={setPendingInboxCount}
            />

            {/* Employee Reward List Modal */}
            {isEmpModalOpen && selectedEmployeeRewards && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
                    <div
                        className="absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity"
                        onClick={() => setIsEmpModalOpen(false)}
                    ></div>
                    <div className="relative bg-white rounded-[24px] shadow-2xl w-full max-w-[600px] max-h-[80dvh] flex flex-col overflow-hidden animate-in fade-in zoom-in duration-200">
                        {/* Header */}
                        <div className="px-8 py-6 border-b border-gray-100 flex items-center justify-between bg-white sticky top-0 z-10">
                            <div>
                                <h3 className="text-xl font-bold text-gray-800">
                                    Rewards: {selectedEmployeeRewards.fullName}
                                </h3>
                                <p className="text-sm text-gray-500 mt-0.5">
                                    Total Rewards Earned: {selectedEmployeeRewards.value}
                                </p>
                            </div>
                            <button
                                onClick={() => setIsEmpModalOpen(false)}
                                className="p-2 hover:bg-gray-100 rounded-full transition-colors text-gray-400 hover:text-gray-600"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        {/* List Area */}
                        <div className="flex-1 overflow-y-auto p-6 space-y-3 custom-scrollbar">
                            {selectedEmployeeRewards.rewards.map((reward, idx) => (
                                <div
                                    key={reward._id || idx}
                                    className="relative group p-4 rounded-2xl border border-gray-100 hover:border-blue-200 hover:bg-blue-50/50 transition-all cursor-pointer flex items-center justify-between"
                                >
                                    <Link
                                        href={`/HRM/Reward/rewrd.${reward.rewardId || reward._id}`}
                                        onClick={() => setIsEmpModalOpen(false)}
                                        className="absolute inset-0 z-[1]"
                                    />
                                    <div className="relative z-10 pointer-events-none flex items-center gap-4">
                                        <div className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 font-bold text-sm">
                                            #{idx + 1}
                                        </div>
                                        <div>
                                            <div className="font-bold text-gray-800 group-hover:text-blue-700 transition-colors">
                                                {reward.title || reward.rewardType || 'Reward'}
                                            </div>
                                            <div className="text-xs text-gray-400 font-medium">
                                                ID: {reward.rewardId || 'N/A'} • {reward.rewardType}
                                            </div>
                                        </div>
                                    </div>
                                    <div className="relative z-10 pointer-events-none flex flex-col items-end gap-1.5">
                                        <span className={`px-2.5 py-1 rounded-full text-[calc(10px*var(--erp-ui))] font-bold uppercase tracking-wider ${reward.rewardStatus === 'Approved' || reward.rewardStatus === 'Approved (Paid)' || reward.rewardStatus === 'Active' || reward.rewardStatus === 'Pending Accounts' || reward.rewardStatus === 'Completed'
                                            ? 'bg-green-100 text-green-700'
                                            : reward.rewardStatus === 'Pending' || reward.rewardStatus === 'Pending Authorization'
                                                ? 'bg-yellow-100 text-yellow-700'
                                                : 'bg-gray-100 text-gray-600'
                                            }`}>
                                            {formatRewardStatusLabel(reward.rewardStatus, reward)}
                                        </span>
                                        <span className={`px-2.5 py-1 rounded-full text-[calc(10px*var(--erp-ui))] font-bold uppercase tracking-wider ${
                                            formatRewardPaymentStatusLabel(reward) === 'Billed'
                                                ? 'bg-emerald-100 text-emerald-700'
                                                : formatRewardPaymentStatusLabel(reward) === 'Pending'
                                                    ? 'bg-amber-100 text-amber-700'
                                                    : 'bg-gray-100 text-gray-500'
                                        }`}>
                                            {formatRewardPaymentStatusLabel(reward)}
                                        </span>
                                        {reward.amount && (
                                            <span className="text-sm font-bold text-gray-800">
                                                {reward.amount} AED
                                            </span>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>

                        {/* Footer */}
                        <div className="px-8 py-4 bg-gray-50 border-t border-gray-100 flex justify-end">
                            <button
                                onClick={() => setIsEmpModalOpen(false)}
                                className="px-5 py-2 text-sm font-bold text-gray-600 hover:text-gray-800 transition-colors"
                            >
                                Close Window
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete Reward Record?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Are you sure you want to delete this reward record? This action cannot be undone.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={(e) => {
                                e.preventDefault();
                                handleDeleteConfirm();
                            }}
                            className="bg-red-600 hover:bg-red-700 text-white"
                            disabled={isDeleting}
                        >
                            {isDeleting ? "Deleting..." : "Delete"}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </PermissionGuard>
    );
}

export default function RewardPage() {
    return (
        <Suspense fallback={<div>Loading page...</div>}>
            <RewardContent />
        </Suspense>
    );
}

