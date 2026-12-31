'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { Suspense, useState, useEffect, useLayoutEffect, useRef } from 'react';
import {
    LayoutDashboard,
    Users2,
    User,
    Users,
    Building2,
    CalendarClock,
    CalendarX2,
    Banknote,
    ClipboardList,
    ListTodo,
    UserRound,
    Layers,
    Send,
    Hourglass,
    CircleCheck,
    Briefcase,
    FileWarning,
    HandCoins,
    Award,
    Package,
    Car,
    Wrench,
    ContactRound,
    TrendingUp,
    Calculator,
    CreditCard,
    Factory,
    FileBarChart2,
    Settings,
    GitBranch,
    Trash2,
    Activity,
    Warehouse,
    Boxes,
    Store,
    ChevronRight,
    Search,
    Receipt,
    Truck,
    Wallet,
    MessageCircle,
    Bell,
} from 'lucide-react';
import { hasAnyPermission, isAdmin, getUserPermissions, canViewWhatsAppInbox } from '@/utils/permissions';
import {
    canOpenTaskManager,
    canViewTaskFolder,
} from '@/app/task-manager/taskManagerAccess';
import {
    canAccessAssetModuleViaFlowchart,
    ensureAssetFlowchartRoleMeta,
} from '@/utils/assetFlowchartModuleAccess';
import axiosInstance, { isSessionAuthError, shouldSkipSidebarPolling, pauseSidebarPolling, blockSidebarPollingForAuth } from '@/utils/axios';
import { viewerKeysFromStorage, workOrderPendingNotices } from '@/app/production/work-order/workOrderPendingCount';
import {
    EMPTY_INVENTORY_BELL_COUNTS,
    INVENTORY_BELL_COUNTS_REFRESH,
    inventoryBellCountsEqual,
    loadInventoryBellCounts,
} from '@/app/inventory/inventoryBellCounts';
import { toNextImageProfileSrc } from '@/utils/employeeProfileImage';
import { performLogout } from '@/utils/authSession';
import { loadModuleNotificationBundle, invalidateModuleNotificationFeedsCache, MODULE_NOTIFICATIONS_UPDATED, getCachedModuleNotificationBundle, getCachedModuleNotificationFeeds, peekCachedModuleNotificationBundle, readPersistedModuleNotificationCounts } from '@/utils/moduleNotifications';
import {
    ASSET_PENDING_INBOX_CHANGED,
} from '@/app/HRM/Asset/utils/assetPendingInboxCount';
import {
    FINE_PENDING_INBOX_CHANGED,
} from '@/app/HRM/Fine/utils/finePendingInboxCount';
import {
    PAYMENT_PENDING_INBOX_CHANGED,
} from '@/app/Accounts/Payments/utils/paymentPendingInboxCount';
import {
    REWARD_PENDING_INBOX_CHANGED,
} from '@/app/HRM/Reward/utils/rewardPendingInboxCount';
import {
    LOAN_PENDING_INBOX_CHANGED,
} from '@/app/HRM/LoanAndAdvance/utils/loanPendingInboxCount';
import {
    ATTENDANCE_PENDING_INBOX_CHANGED,
} from '@/app/HRM/Attendance/utils/attendancePendingInboxCount';
import {
    LEAVE_PENDING_INBOX_CHANGED,
} from '@/app/HRM/Leave/utils/leavePendingInboxCount';
import {
    SALARY_PENDING_INBOX_CHANGED,
} from '@/app/HRM/Salary/utils/salaryPendingInboxCount';

const logoPath = '/assets/employee/sidebar-logo.png';

const SIDEBAR_ICON_STROKE = 1.75;

const EMPTY_SIDEBAR_COUNTS = {
    company: 0,
    employee: 0,
    attendance: 0,
    leave: 0,
    salary: 0,
    fine: 0,
    reward: 0,
    loan: 0,
    toolsAsset: 0,
    vehicleAsset: 0,
    utilityBill: 0,
    asset: 0,
    payments: 0,
};

function normalizeSidebarCounts(counts = {}) {
    const toolsAsset = counts.toolsAsset || 0;
    const vehicleAsset = counts.vehicleAsset || 0;
    const utilityBill = counts.utilityBill || 0;
    return {
        company: counts.company || 0,
        employee: counts.employee || 0,
        attendance: counts.attendance || 0,
        leave: counts.leave || 0,
        salary: counts.salary || 0,
        fine: counts.fine || 0,
        reward: counts.reward || 0,
        loan: counts.loan || 0,
        toolsAsset,
        vehicleAsset,
        utilityBill,
        asset:
            typeof counts.asset === 'number'
                ? counts.asset
                : toolsAsset + vehicleAsset + utilityBill,
        payments: counts.payment || counts.payments || 0,
    };
}

function sidebarCountsEqual(a, b) {
    if (a === b) return true;
    if (!a || !b) return false;
    return (
        a.company === b.company &&
        a.employee === b.employee &&
        a.attendance === b.attendance &&
        a.leave === b.leave &&
        a.salary === b.salary &&
        a.fine === b.fine &&
        a.reward === b.reward &&
        a.loan === b.loan &&
        a.toolsAsset === b.toolsAsset &&
        a.vehicleAsset === b.vehicleAsset &&
        a.utilityBill === b.utilityBill &&
        a.asset === b.asset &&
        a.payments === b.payments
    );
}

function SidebarNavIcon({ icon: Icon, active, size = 18, className = '' }) {
    if (!Icon) return null;
    return (
        <Icon
            size={size}
            strokeWidth={SIDEBAR_ICON_STROKE}
            className={`shrink-0 ${active ? '!text-white' : 'text-slate-400 group-hover:text-slate-200'} ${className}`}
        />
    );
}

// Menu items with their permission mappings
const menuItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, permissionModule: 'dashboard', href: '/dashboard' },
    {
        id: 'task-manager',
        label: 'Task Manager',
        icon: ListTodo,
        permissionModule: 'task_manager',
        href: '/task-manager',
        submenu: [
            {
                label: 'My Task',
                icon: ClipboardList,
                href: '/task-manager',
                permissionModule: 'task_manager_mine',
                taskFolder: 'mine',
                children: [
                    { label: 'Due Today', icon: CalendarClock, href: '/task-manager?board=today', permissionModule: 'task_manager_mine', taskFolder: 'today' },
                    { label: 'Over Due', icon: CalendarX2, href: '/task-manager?board=overdue', permissionModule: 'task_manager_overdue', taskFolder: 'overdue' },
                    { label: 'Awaiting Approval', icon: Hourglass, href: '/task-manager?board=review', permissionModule: 'task_manager_approval', taskFolder: 'review' },
                    { label: 'Requested by Me', icon: UserRound, href: '/task-manager?board=requests', permissionModule: 'task_manager_created', taskFolder: 'requests' },
                    { label: 'Closed Task', icon: CircleCheck, href: '/task-manager?board=completed', permissionModule: 'task_manager_completed', taskFolder: 'completed' },
                ],
            },
            {
                label: 'All Task',
                icon: Layers,
                href: '/task-manager?board=all',
                permissionModule: 'task_manager_all',
                taskFolder: 'all',
                children: [
                    { label: 'Group Task', icon: GitBranch, href: '/task-manager?board=group', permissionModule: 'task_manager_all', taskFolder: 'group' },
                    { label: 'Project Task', icon: Briefcase, href: '/task-manager?board=all&type=Project%20Task', permissionModule: 'task_manager_project', taskFolder: 'project' },
                    { label: 'All Closed Task', icon: CircleCheck, href: '/task-manager?board=allcompleted', permissionModule: 'task_manager_completed', taskFolder: 'allcompleted' },
                ],
            },
        ],
    },
    {
        id: 'HRM',
        label: 'HRM',
        icon: Users2,
        permissionModule: 'hrm',
        submenu: [
            { label: 'Company', icon: Building2, permissionModule: 'hrm_company' },
            { label: 'Employees', icon: User, permissionModule: 'hrm_employees_list' },
            {
                label: 'Payroll',
                icon: Wallet,
                children: [
                    { label: 'Attendance', icon: CalendarClock, permissionModule: 'hrm_attendance' },
                    { label: 'Leave', icon: CalendarX2, permissionModule: 'hrm_leave' },
                    { label: 'Salary', icon: Banknote, permissionModule: 'hrm_salary' },
                ],
            },
            { label: 'NCR', icon: ClipboardList, permissionModule: 'hrm_ncr' },
            { label: 'Fine', icon: FileWarning, permissionModule: 'hrm_fine' },
            { label: 'Loan and Advance', icon: HandCoins, permissionModule: 'hrm_loan' },
            { label: 'Reward', icon: Award, permissionModule: 'hrm_reward' },
            {
                label: 'Asset',
                icon: Package,
                permissionModule: 'hrm_asset',
                children: [
                    { label: 'Vehicle', icon: Car, permissionModule: 'hrm_asset_vehicle' },
                    { label: 'Tools Asset', icon: Wrench, permissionModule: 'hrm_asset_tools' },
                    { label: 'Utility Bills', icon: Receipt, permissionModule: 'hrm_asset' },
                ],
            },
        ],
    },
    {
        id: 'Production',
        label: 'Production',
        icon: Factory,
        permissionModule: 'production',
        submenu: [
            {
                label: 'Work Order',
                icon: ClipboardList,
                href: '/production/work-order',
                permissionModule: 'production',
            },
        ],
    },
    {
        id: 'inventory',
        label: 'Inventory',
        icon: Warehouse,
        href: '/inventory',
        permissionModule: 'inventory',
        submenu: [
            { label: 'Item Master', icon: Boxes, href: '/inventory/item-master', permissionModule: 'inventory_item_master' },
            { label: 'Vendor Management', icon: Store, href: '/inventory/vendor-management', permissionModule: 'inventory_vendor' },
            { label: 'Bills', icon: Receipt, href: '/inventory/bills', permissionModule: 'inventory' },
            { label: 'Delivery', icon: Truck, href: '/inventory/delivery', permissionModule: 'inventory' },
        ],
    },
    {
        id: 'CRM',
        label: 'CRM',
        icon: ContactRound,
        permissionModule: 'crm',
        submenu: [
            { label: 'Customer', icon: Users, href: '/CRM/Customer', permissionModule: 'crm' },
        ],
    },
    { id: 'Sales', label: 'Sales', icon: TrendingUp, permissionModule: 'sales' },
    {
        id: 'Accounts',
        label: 'Accounts',
        icon: Calculator,
        permissionModule: 'accounts',
        submenu: [
            { label: 'Customers', icon: Users, permissionModule: 'crm' },
            { label: 'Vendors', icon: Users, permissionModule: 'purchases' },
            { label: 'Expenses', icon: HandCoins, permissionModule: 'purchases' },
            { label: 'Bills', icon: Receipt, permissionModule: 'purchases' },
            { label: 'Payments Made', icon: CreditCard, permissionModule: 'purchases' },
            { label: 'Payments', icon: CreditCard, permissionModule: 'accounts' },
        ],
    },
    { id: 'Reports', label: 'Reports', icon: FileBarChart2, permissionModule: 'reports' },
    {
        id: 'Settings',
        label: 'Settings',
        icon: Settings,
        permissionModule: 'settings',
        submenu: [
            {
                label: 'Users & Groups',
                icon: Users,
                permissionModule: 'settings_user_group',
            },
            { label: 'Flowchart', icon: GitBranch, permissionModule: 'settings' },
            { label: 'WhatsApp Messages', icon: MessageCircle, whatsappInbox: true },
            { label: 'WhatsApp Permission', icon: Bell, notificationEmails: true },
            { label: 'Activity Logs', icon: Activity, restoreRecovery: true },
            { label: 'Deleted Records', icon: Trash2, restoreRecovery: true },
        ],
    },
];

function isVehicleSidebarItem(label) {
    return label === 'Vehicle' || label === 'Vehicle Asset';
}

function isToolsAssetSidebarItem(label) {
    return label === 'Tools Asset' || label === 'Tools Assets';
}

function isUtilityBillsSidebarItem(label) {
    return (
        label === 'Utility Bills' ||
        label === 'Sim Card' ||
        label === 'SIM Card' ||
        label === 'Telecommunication'
    );
}

function isAssetParentSidebarItem(label) {
    return label === 'Asset';
}

function isPayrollParentSidebarItem(label) {
    return label === 'Payroll';
}

function isAssetSectionPath(pathname) {
    return typeof pathname === 'string' && pathname.startsWith('/HRM/Asset');
}

function isPayrollSectionPath(pathname) {
    if (typeof pathname !== 'string') return false;
    return (
        pathname === '/HRM/Payroll' ||
        pathname.startsWith('/HRM/Payroll/') ||
        pathname.startsWith('/HRM/Salary') ||
        pathname.startsWith('/HRM/Attendance') ||
        pathname === '/HRM/Leave' ||
        pathname.startsWith('/HRM/Leave/')
    );
}

function isDashboardParentSidebarItem(label) {
    return isAssetParentSidebarItem(label) || isPayrollParentSidebarItem(label);
}

function isTaskFolderParentSidebarItem(parentId, subItem) {
    return parentId === 'task-manager' && Array.isArray(subItem?.children) && subItem.children.length > 0;
}

const ASSET_DASHBOARD_HREF = '/HRM/Asset/dashboard';
const PAYROLL_DASHBOARD_HREF = '/HRM/Payroll';

/**
 * Path for real links so right-click / middle-click get standard browser behavior (e.g. Open in new tab).
 * Returns null for expand-only rows, Logout, and items with no route wired in the sidebar.
 */
function getSidebarSubmenuHref(parentId, subItem) {
    if (!subItem?.label) return null;
    if (subItem.label === 'Logout') return null;
    if (parentId === 'HRM' && isAssetParentSidebarItem(subItem.label)) return ASSET_DASHBOARD_HREF;
    if (parentId === 'HRM' && isPayrollParentSidebarItem(subItem.label)) return PAYROLL_DASHBOARD_HREF;
    if (isTaskFolderParentSidebarItem(parentId, subItem) && subItem.href) return subItem.href;
    if (Array.isArray(subItem.children) && subItem.children.length > 0) return null;
    if (subItem.href) return subItem.href;

    const label = subItem.label;
    if (parentId === 'HRM') {
        if (label === 'Employees') return '/emp';
        if (label === 'Attendance') return '/HRM/Attendance';
        if (label === 'Leave') return '/HRM/Leave/annual-leave';
        if (label === 'Salary') return '/HRM/Salary';
        if (label === 'Reward') return '/HRM/Reward';
        if (label === 'Fine') return '/HRM/Fine';
        if (label === 'Loan and Advance' || label === 'Loan/Advance') return '/HRM/LoanAndAdvance';
        if (isVehicleSidebarItem(label)) return '/HRM/Asset/Vehicle/dashboard';
        if (isUtilityBillsSidebarItem(label)) return '/HRM/Asset/UtilityBills';
        if (isToolsAssetSidebarItem(label)) return '/HRM/Asset';
        if (label === 'Company') return '/Company';
    }
    if (parentId === 'Settings') {
        if (label === 'Users & Groups') return '/Settings/User';
        if (label === 'Flowchart') return '/Settings/FlowChart';
        if (label === 'Activity Logs') return '/Settings/ActivityLogs';
        if (label === 'WhatsApp Messages') return '/Settings/WhatsAppMessages';
        if (label === 'WhatsApp Permission') return '/Settings/NotificationEmails';
        if (label === 'Deleted Records') return '/Settings/DeletedRecords';
    }
    if (parentId === 'Accounts' && label === 'Customers') return '/CRM/Customers';
    if (parentId === 'Accounts' && label === 'Vendors') return '/Accounts/Vendors';
    if (parentId === 'Accounts' && label === 'Expenses') return '/Accounts/Expenses';
    if (parentId === 'Accounts' && label === 'Bills') return '/Accounts/Bills';
    if (parentId === 'Accounts' && label === 'Payments Made') return '/Accounts/PaymentsMade';
    if (parentId === 'Accounts' && label === 'Payments') return '/Accounts/Payments';
}

function SidebarContent() {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const taskSearchKey = searchParams?.toString() || '';
    const [pendingTaskFolder, setPendingTaskFolder] = useState('');
    const [isOpen, setIsOpen] = useState(true);
    const [openMenu, setOpenMenu] = useState('');
    const [openSubmenu, setOpenSubmenu] = useState('');
    const [mounted, setMounted] = useState(false);
    const sidebarRef = useRef(null);
    const menuItemRefs = useRef({});
    const hasInitializedRef = useRef(false);
    const [userData, setUserData] = useState({
        name: 'User',
        designation: '',
        status: 'online',
        photo: '',
    });
    const [sidebarCounts, setSidebarCounts] = useState(EMPTY_SIDEBAR_COUNTS);
    const [taskManagerCount, setTaskManagerCount] = useState(0);
    const [workOrderCount, setWorkOrderCount] = useState(0);
    const [inventoryCounts, setInventoryCounts] = useState(EMPTY_INVENTORY_BELL_COUNTS);
    const [canRestoreRecovery, setCanRestoreRecovery] = useState(false);
    const [canWhatsAppInbox, setCanWhatsAppInbox] = useState(false);
    const [canNotificationEmails, setCanNotificationEmails] = useState(false);
    const [assetFlowchartReady, setAssetFlowchartReady] = useState(false);

    // Handle client-side mounting to prevent hydration mismatch
    useEffect(() => {
        setMounted(true);
    }, []);

    // Get user data from localStorage
    useEffect(() => {
        if (typeof window !== 'undefined') {
            const userDataStr = localStorage.getItem('employeeUser') || localStorage.getItem('user');
            if (userDataStr) {
                try {
                    const user = JSON.parse(userDataStr);
                    setUserData({
                        name: user.name || user.username || 'User',
                        designation: user.designation || user.department || '',
                        status: 'online',
                        photo: toNextImageProfileSrc(user.profilePicture || user.profilePic) || '',
                    });
                } catch (e) {
                    console.error('Error parsing user data:', e);
                }
            }
        }
    }, []);

    useEffect(() => {
        if (!mounted) return;
        let active = true;
        axiosInstance.get('/Employee/me', { skipToast: true })
            .then((res) => {
                if (!active) return;
                const employee = res.data || {};
                const photo = toNextImageProfileSrc(employee.profilePicture || employee.profilePic) || '';
                if (!photo && !employee.firstName) return;
                const name = [employee.firstName, employee.lastName].filter(Boolean).join(' ').trim();
                setUserData((prev) => ({
                    ...prev,
                    name: name || prev.name,
                    designation: employee.designation || prev.designation,
                    photo: photo || prev.photo,
                }));
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, [mounted]);

    useEffect(() => {
        if (!mounted) return;
        if (isAdmin()) {
            setCanRestoreRecovery(true);
            setCanWhatsAppInbox(true);
            setCanNotificationEmails(true);
            return;
        }
        setCanWhatsAppInbox(canViewWhatsAppInbox());
        const skipToast = { skipToast: true };
        axiosInstance
            .get('/AdminDeletionArchive/access', skipToast)
            .then((res) => setCanRestoreRecovery(!!res.data?.allowed))
            .catch(() => setCanRestoreRecovery(false));
        axiosInstance
            .get('/whatsapp/access', skipToast)
            .then((res) => setCanWhatsAppInbox(!!res.data?.allowed))
            .catch(() => setCanWhatsAppInbox(canViewWhatsAppInbox()));
        axiosInstance
            .get('/NotificationEmailPermission/access', skipToast)
            .then((res) => setCanNotificationEmails(!!res.data?.allowed))
            .catch(() => setCanNotificationEmails(false));
    }, [mounted]);

    // Warm flowchart AC / Admin Officer override so Vehicle + Tools show without group perms
    useEffect(() => {
        if (!mounted) return;
        let cancelled = false;
        ensureAssetFlowchartRoleMeta()
            .catch(() => null)
            .finally(() => {
                if (!cancelled) setAssetFlowchartReady(true);
            });
        return () => {
            cancelled = true;
        };
    }, [mounted]);

    useLayoutEffect(() => {
        if (!mounted) return;

        let inFlight = false;
        let loadToken = 0;
        let debounceTimer = null;

        const applySidebarCounts = (counts = {}) => {
            const next = normalizeSidebarCounts(counts);
            setSidebarCounts((prev) => (sidebarCountsEqual(prev, next) ? prev : next));
        };

        const refreshInventoryBells = () => {
            if (shouldSkipSidebarPolling()) return;
            loadInventoryBellCounts()
                .then((counts) => {
                    setInventoryCounts((prev) => (inventoryBellCountsEqual(prev, counts) ? prev : counts));
                })
                .catch(() => {});
        };

        let inventoryTimer = null;
        const scheduleInventoryRefresh = () => {
            if (inventoryTimer) clearTimeout(inventoryTimer);
            inventoryTimer = setTimeout(() => {
                inventoryTimer = null;
                refreshInventoryBells();
            }, 250);
        };

        const loadSidebarCounts = async () => {
            if (shouldSkipSidebarPolling()) return;
            refreshInventoryBells();

            axiosInstance
                .get('/Employee/task-manager/assignee-count', { skipToast: true })
                .then((res) => {
                    if (window.location.pathname.startsWith('/task-manager')) return;
                    const count = Number(res.data?.count) || 0;
                    setTaskManagerCount((prev) => (prev === count ? prev : count));
                })
                .catch(() => {});

            axiosInstance
                .get('/WorkOrder', { skipToast: true })
                .then((res) => {
                    const rows = Array.isArray(res.data?.workOrders) ? res.data.workOrders : [];
                    const count = workOrderPendingNotices(rows, viewerKeysFromStorage()).count;
                    setWorkOrderCount((prev) => (prev === count ? prev : count));
                })
                .catch(() => {});

            const peeked =
                peekCachedModuleNotificationBundle()?.counts ||
                getCachedModuleNotificationBundle()?.counts ||
                readPersistedModuleNotificationCounts();
            if (peeked) applySidebarCounts(peeked);

            if (getCachedModuleNotificationFeeds() && peeked) return;

            const token = ++loadToken;
            if (inFlight) return;

            inFlight = true;
            try {
                const { bundle } = await loadModuleNotificationBundle(axiosInstance, {
                    skipExpirySync: true,
                    skipEmployees: true,
                });
                if (token === loadToken) applySidebarCounts(bundle.counts);
            } catch (err) {
                if (token !== loadToken) return;
                if (isSessionAuthError(err)) {
                    blockSidebarPollingForAuth();
                } else if (!err?.response) {
                    pauseSidebarPolling(30000);
                }
            } finally {
                inFlight = false;
                if (loadToken !== token) loadSidebarCounts();
            }
        };

        const scheduleRefresh = () => {
            scheduleInventoryRefresh();
            if (debounceTimer) clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
                debounceTimer = null;
                if (getCachedModuleNotificationFeeds()) return;
                loadSidebarCounts();
            }, 400);
        };

        /** Coalesce inbox mutation events so one approve doesn't stampede 7 APIs repeatedly. */
        let inboxRefreshTimer = null;
        const scheduleInboxRefresh = () => {
            if (inboxRefreshTimer) clearTimeout(inboxRefreshTimer);
            inboxRefreshTimer = setTimeout(() => {
                inboxRefreshTimer = null;
                invalidateModuleNotificationFeedsCache();
                loadSidebarCounts();
            }, 250);
        };

        loadSidebarCounts();
        const intervalId = setInterval(() => loadSidebarCounts(), 90 * 1000);
        const handleFocus = () => scheduleRefresh();
        const handleVisibility = () => {
            if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
                scheduleRefresh();
            }
        };
        if (typeof window !== 'undefined') {
            window.addEventListener('focus', handleFocus);
        }
        const handleInboxChanged = () => {
            scheduleInboxRefresh();
        };
        const handleModuleNotificationsUpdated = (event) => {
            const counts = event?.detail?.counts;
            if (counts) {
                applySidebarCounts(counts);
                return;
            }
            scheduleInboxRefresh();
        };
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', handleVisibility);
        }
        const handleTaskManagerCount = (event) => {
            const count = Number(event?.detail?.count);
            if (!Number.isFinite(count)) return;
            setTaskManagerCount(count);
        };
        const handleWorkOrderCount = (event) => {
            const count = Number(event?.detail?.count);
            if (!Number.isFinite(count)) return;
            setWorkOrderCount(count);
        };
        const handleInventoryBells = () => scheduleInventoryRefresh();
        if (typeof window !== 'undefined') {
            window.addEventListener('task-manager-assignee-count', handleTaskManagerCount);
            window.addEventListener('work-order-pending-count', handleWorkOrderCount);
            window.addEventListener(INVENTORY_BELL_COUNTS_REFRESH, handleInventoryBells);
            window.addEventListener(MODULE_NOTIFICATIONS_UPDATED, handleModuleNotificationsUpdated);
            window.addEventListener(ASSET_PENDING_INBOX_CHANGED, handleInboxChanged);
            window.addEventListener(FINE_PENDING_INBOX_CHANGED, handleInboxChanged);
            window.addEventListener(PAYMENT_PENDING_INBOX_CHANGED, handleInboxChanged);
            window.addEventListener(REWARD_PENDING_INBOX_CHANGED, handleInboxChanged);
            window.addEventListener(LOAN_PENDING_INBOX_CHANGED, handleInboxChanged);
            window.addEventListener(ATTENDANCE_PENDING_INBOX_CHANGED, handleInboxChanged);
            window.addEventListener(LEAVE_PENDING_INBOX_CHANGED, handleInboxChanged);
            window.addEventListener(SALARY_PENDING_INBOX_CHANGED, handleInboxChanged);
        }
        return () => {
            clearInterval(intervalId);
            if (debounceTimer) clearTimeout(debounceTimer);
            if (inboxRefreshTimer) clearTimeout(inboxRefreshTimer);
            if (inventoryTimer) clearTimeout(inventoryTimer);
            if (typeof window !== 'undefined') {
                window.removeEventListener('focus', handleFocus);
                window.removeEventListener('task-manager-assignee-count', handleTaskManagerCount);
                window.removeEventListener('work-order-pending-count', handleWorkOrderCount);
                window.removeEventListener(INVENTORY_BELL_COUNTS_REFRESH, handleInventoryBells);
                window.removeEventListener(MODULE_NOTIFICATIONS_UPDATED, handleModuleNotificationsUpdated);
                window.removeEventListener(ASSET_PENDING_INBOX_CHANGED, handleInboxChanged);
                window.removeEventListener(FINE_PENDING_INBOX_CHANGED, handleInboxChanged);
                window.removeEventListener(PAYMENT_PENDING_INBOX_CHANGED, handleInboxChanged);
                window.removeEventListener(REWARD_PENDING_INBOX_CHANGED, handleInboxChanged);
                window.removeEventListener(LOAN_PENDING_INBOX_CHANGED, handleInboxChanged);
                window.removeEventListener(ATTENDANCE_PENDING_INBOX_CHANGED, handleInboxChanged);
                window.removeEventListener(LEAVE_PENDING_INBOX_CHANGED, handleInboxChanged);
                window.removeEventListener(SALARY_PENDING_INBOX_CHANGED, handleInboxChanged);
            }
            if (typeof document !== 'undefined') {
                document.removeEventListener('visibilitychange', handleVisibility);
            }
        };
    }, [mounted]);

    const getSidebarBadgeCount = (parentId, label) => {
        if (parentId === 'HRM') {
            if (label === 'Company') return sidebarCounts.company;
            if (label === 'Employees') return sidebarCounts.employee;
            if (label === 'Attendance') return sidebarCounts.attendance || 0;
            if (label === 'Leave') return sidebarCounts.leave || 0;
            if (label === 'Salary') return sidebarCounts.salary || 0;
            if (label === 'Payroll') return (sidebarCounts.attendance || 0) + (sidebarCounts.salary || 0);
            if (label === 'Fine') return sidebarCounts.fine;
            if (label === 'Reward') return sidebarCounts.reward;
            if (label === 'Loan and Advance' || label === 'Loan/Advance') return sidebarCounts.loan || 0;
            if (label === 'Asset') {
                return (
                    (sidebarCounts.asset ??
                        (sidebarCounts.vehicleAsset || 0) +
                            (sidebarCounts.toolsAsset || 0) +
                            (sidebarCounts.utilityBill || 0)) || 0
                );
            }
            if (isVehicleSidebarItem(label)) return sidebarCounts.vehicleAsset;
            if (isToolsAssetSidebarItem(label)) return sidebarCounts.toolsAsset;
            if (isUtilityBillsSidebarItem(label)) return sidebarCounts.utilityBill || 0;
            return 0;
        }
        if (parentId === 'Accounts' && label === 'Payments') return sidebarCounts.payments;
        if (parentId === 'Production' && label === 'Work Order') return workOrderCount;
        if (parentId === 'inventory') {
            if (label === 'Item Master') return inventoryCounts.itemMaster || 0;
            if (label === 'Vendor Management') return inventoryCounts.vendor || 0;
            if (label === 'Bills') return inventoryCounts.bills || 0;
            if (label === 'Delivery') return inventoryCounts.delivery || 0;
        }
        if (parentId === 'CRM' && label === 'Customer') return inventoryCounts.customer || 0;
        return 0;
    };

    const accountsTotalBadgeCount = sidebarCounts.payments || 0;
    const inventoryTotalBadgeCount = (inventoryCounts.bills || 0)
        + (inventoryCounts.itemMaster || 0)
        + (inventoryCounts.vendor || 0)
        + (inventoryCounts.delivery || 0);
    const crmTotalBadgeCount = inventoryCounts.customer || 0;

    const hrmTotalBadgeCount =
        (sidebarCounts.company || 0) +
        (sidebarCounts.employee || 0) +
        (sidebarCounts.attendance || 0) +
        (sidebarCounts.leave || 0) +
        (sidebarCounts.salary || 0) +
        (sidebarCounts.fine || 0) +
        (sidebarCounts.reward || 0) +
        (sidebarCounts.loan || 0) +
        (sidebarCounts.toolsAsset || 0) +
        (sidebarCounts.vehicleAsset || 0) +
        (sidebarCounts.utilityBill || 0);

    // Load sidebar state from localStorage on mount; keep closed on phone/tablet so content fits.
    useEffect(() => {
        if (typeof window !== 'undefined') {
            const savedIsOpen = localStorage.getItem('sidebar_isOpen');
            const savedOpenMenu = localStorage.getItem('sidebar_openMenu');
            const savedOpenSubmenu = localStorage.getItem('sidebar_openSubmenu');

            if (savedIsOpen !== null) setIsOpen(savedIsOpen === 'true');
            if (savedOpenMenu) setOpenMenu(savedOpenMenu);
            if (savedOpenSubmenu) setOpenSubmenu(savedOpenSubmenu);

            const narrow = window.matchMedia('(max-width: 1279px)');
            const closeOnNarrow = () => {
                if (narrow.matches) setIsOpen(false);
            };
            closeOnNarrow();
            narrow.addEventListener('change', closeOnNarrow);
            return () => narrow.removeEventListener('change', closeOnNarrow);
        }
    }, []);

    // Save sidebar state to localStorage whenever it changes
    useEffect(() => {
        if (mounted) {
            localStorage.setItem('sidebar_isOpen', isOpen);
            localStorage.setItem('sidebar_openMenu', openMenu);
            localStorage.setItem('sidebar_openSubmenu', openSubmenu);
        }
    }, [isOpen, openMenu, openSubmenu, mounted]);

    useEffect(() => {
        if (!mounted || typeof window === 'undefined') return undefined;
        const narrow = window.matchMedia('(max-width: 1279px)');
        const lockBackground = () => {
            document.body.classList.toggle('erp-nav-locked', narrow.matches && isOpen);
        };
        lockBackground();
        narrow.addEventListener('change', lockBackground);
        return () => {
            narrow.removeEventListener('change', lockBackground);
            document.body.classList.remove('erp-nav-locked');
        };
    }, [isOpen, mounted]);

    // Determine which menu should be open based on current pathname
    // Robust detection for HRM, Asset, and Settings modules
    useEffect(() => {
        if (!pathname || !mounted) return;

        const lowPath = pathname.toLowerCase();

        // HRM Detection (Employees, Attendance, Leave, Fine, Reward, Loan, Asset, Company)
        if (
            pathname.startsWith('/emp') ||
            pathname.startsWith('/HRM') ||
            pathname.startsWith('/Company')
        ) {
            setOpenMenu((prev) => (prev === 'HRM' ? prev : 'HRM'));

            // Sub-module detection for HRM
            if (isAssetSectionPath(pathname) || pathname.includes('/Asset')) {
                setOpenSubmenu((prev) => (prev === 'HRM-Asset' ? prev : 'HRM-Asset'));
            } else if (isPayrollSectionPath(pathname)) {
                setOpenSubmenu((prev) => (prev === 'HRM-Payroll' ? prev : 'HRM-Payroll'));
            }
        }
        // CRM Detection. Customer is checked before Customers so the Accounts list stays under Accounts.
        else if (pathname === '/CRM/Customer' || pathname.startsWith('/CRM/Customer/')) {
            setOpenMenu((prev) => (prev === 'CRM' ? prev : 'CRM'));
        }
        // Accounts Detection (Customers, Vendors, Expenses, Bills, Payments Made, Payments)
        else if (pathname.startsWith('/Accounts') || pathname.startsWith('/CRM/Customers')) {
            setOpenMenu((prev) => (prev === 'Accounts' ? prev : 'Accounts'));
        }
        else if (pathname.startsWith('/CRM')) {
            setOpenMenu((prev) => (prev === 'CRM' ? prev : 'CRM'));
        }
        // Settings Detection
        else if (pathname.startsWith('/Settings')) {
            setOpenMenu((prev) => (prev === 'Settings' ? prev : 'Settings'));
            if (pathname.includes('/FlowChart')) {
                setOpenSubmenu((prev) => (prev === 'Settings-Flowchart' ? prev : 'Settings-Flowchart'));
            }
        }
        // Dashboard Detection
        else if (pathname === '/dashboard') {
            // Usually we don't need to force open anything for dashboard, but let's be clean
            // setOpenMenu('dashboard'); 
        }
        else if (pathname === '/task-manager' || pathname.startsWith('/task-manager/')) {
            setOpenMenu((prev) => (prev === 'task-manager' ? prev : 'task-manager'));
        }
        else if (pathname === '/inventory' || pathname.startsWith('/inventory/')) {
            setOpenMenu((prev) => (prev === 'inventory' ? prev : 'inventory'));
        }
        else if (pathname === '/production' || pathname.startsWith('/production/')) {
            setOpenMenu((prev) => (prev === 'Production' ? prev : 'Production'));
        }
    }, [pathname, mounted]);

    useEffect(() => {
        setPendingTaskFolder('');
    }, [pathname, taskSearchKey]);

    // Auto-scroll to opened dropdown
    useEffect(() => {
        if (!isOpen || !sidebarRef.current) return;

        // Wait for DOM to update after state change
        const timeoutId = setTimeout(() => {
            let elementToScroll = null;

            // If a menu is open, scroll to it
            if (openMenu) {
                const menuElement = menuItemRefs.current[openMenu];
                if (menuElement) {
                    elementToScroll = menuElement;
                }
            }

            // If a submenu is open, scroll to it (higher priority)
            if (openSubmenu) {
                const submenuElement = menuItemRefs.current[openSubmenu];
                if (submenuElement) {
                    elementToScroll = submenuElement;
                }
            }

            // Scroll to the element if found
            if (elementToScroll && sidebarRef.current) {
                const sidebar = sidebarRef.current;
                const sidebarRect = sidebar.getBoundingClientRect();
                const elementRect = elementToScroll.getBoundingClientRect();

                // Check if element is outside visible area
                const isAboveViewport = elementRect.top < sidebarRect.top;
                const isBelowViewport = elementRect.bottom > sidebarRect.bottom;

                if (isAboveViewport || isBelowViewport) {
                    // Use scrollIntoView for reliable scrolling
                    elementToScroll.scrollIntoView({
                        behavior: 'smooth',
                        block: 'start',
                        inline: 'nearest'
                    });
                }
            }
        }, 100); // Small delay to ensure DOM is updated

        return () => clearTimeout(timeoutId);
    }, [openMenu, openSubmenu, isOpen]);

    const toggleSidebar = () => setIsOpen((prev) => !prev);

    const handleSubmenuClick = (parentId, subItem, nestKey = null) => {
        if (subItem.children) {
            const visibleChildren = (subItem.children || []).filter((child) =>
                isSubmenuItemVisible(child),
            );
            if (visibleChildren.length === 0) {
                return;
            }
            const key = nestKey || `${parentId}-${subItem.label}`;
            setOpenSubmenu(openSubmenu === key ? (nestKey ? `${parentId}-Payroll` : '') : key);
            return;
        }

        if (parentId === 'HRM' && subItem.label === 'Employees') {
            router.push('/emp');
        } else if (parentId === 'HRM' && subItem.label === 'Attendance') {
            router.push('/HRM/Attendance');
        } else if (parentId === 'HRM' && subItem.label === 'Leave') {
            router.push('/HRM/Leave/annual-leave');
        } else if (parentId === 'HRM' && subItem.label === 'Salary') {
            router.push('/HRM/Salary');
        } else if (parentId === 'HRM' && subItem.label === 'Reward') {
            router.push('/HRM/Reward');
        } else if (parentId === 'HRM' && subItem.label === 'Fine') {
            router.push('/HRM/Fine');
        } else if (parentId === 'HRM' && (subItem.label === 'Loan and Advance' || subItem.label === 'Loan/Advance')) {
            router.push('/HRM/LoanAndAdvance');
        } else if (parentId === 'HRM' && isVehicleSidebarItem(subItem.label)) {
            router.push('/HRM/Asset/Vehicle/dashboard');
        } else if (parentId === 'HRM' && isUtilityBillsSidebarItem(subItem.label)) {
            router.push('/HRM/Asset/UtilityBills');
        } else if (parentId === 'HRM' && isToolsAssetSidebarItem(subItem.label)) {
            router.push('/HRM/Asset');
        } else if (parentId === 'Settings' && subItem.label === 'Users & Groups') {
            router.push('/Settings/User');
        } else if (parentId === 'Settings' && subItem.label === 'Logout') {
            performLogout({ reason: 'manual' });
        } else if (parentId === 'Settings' && subItem.label === 'Flowchart') {
            router.push('/Settings/FlowChart');
        } else if (parentId === 'Settings' && subItem.label === 'Activity Logs') {
            router.push('/Settings/ActivityLogs');
        } else if (parentId === 'Settings' && subItem.label === 'WhatsApp Messages') {
            router.push('/Settings/WhatsAppMessages');
        } else if (parentId === 'Settings' && subItem.label === 'WhatsApp Permission') {
            router.push('/Settings/NotificationEmails');
        } else if (parentId === 'Settings' && subItem.label === 'Deleted Records') {
            router.push('/Settings/DeletedRecords');
        } else if (parentId === 'HRM' && subItem.label === 'Company') {
            router.push('/Company');
        } else if (parentId === 'Accounts' && subItem.label === 'Vendors') {
            router.push('/Accounts/Vendors');
        } else if (parentId === 'Accounts' && subItem.label === 'Customers') {
            router.push('/CRM/Customers');
        } else if (parentId === 'Accounts' && subItem.label === 'Vendors') {
            router.push('/Accounts/Vendors');
        } else if (parentId === 'Accounts' && subItem.label === 'Expenses') {
            router.push('/Accounts/Expenses');
        } else if (parentId === 'Accounts' && subItem.label === 'Bills') {
            router.push('/Accounts/Bills');
        } else if (parentId === 'Accounts' && subItem.label === 'Payments Made') {
            router.push('/Accounts/PaymentsMade');
        } else if (parentId === 'Accounts' && subItem.label === 'Payments') {
            router.push('/Accounts/Payments');
        }
    };

    // Determine if a subsection is active based on pathname
    const isTaskFolderActive = (folderId) => {
        if (pathname !== '/task-manager') return false;
        if (pendingTaskFolder) return pendingTaskFolder === folderId;
        const params = searchParams || new URLSearchParams();
        const type = params.get('type') || '';
        const board = params.get('board') || (params.get('scope') === 'All Task' ? 'all' : 'mine');
        if (folderId === 'project') return type === 'Project Task';
        if (type === 'Project Task') return false;
        if (folderId === 'review') return board === 'review' || board === 'acceptance';
        if (folderId === 'mine') return board === 'mine';
        if (folderId === 'requests') return board === 'requests';
        return board === folderId;
    };

    const isSubmenuActive = (parentId, subItem) => {
        if (parentId === 'task-manager' && subItem?.taskFolder) {
            return isTaskFolderActive(subItem.taskFolder);
        }
        if (subItem?.href && (pathname === subItem.href || pathname?.startsWith(`${subItem.href}/`))) {
            return true;
        }
        if (subItem?.children && subItem.children.length) {
            if (parentId === 'HRM' && isAssetParentSidebarItem(subItem.label)) {
                return isAssetSectionPath(pathname);
            }
            if (parentId === 'HRM' && isPayrollParentSidebarItem(subItem.label)) {
                return isPayrollSectionPath(pathname);
            }
            return subItem.children.some(child => isSubmenuActive(parentId, child));
        }
        if (parentId === 'HRM' && subItem.label === 'Employees') {
            return pathname?.startsWith('/emp');
        } else if (parentId === 'HRM' && subItem.label === 'Attendance') {
            return pathname?.startsWith('/HRM/Attendance');
        } else if (parentId === 'HRM' && subItem.label === 'Leave') {
            return pathname === '/HRM/Leave' || pathname?.startsWith('/HRM/Leave/');
        } else if (parentId === 'HRM' && subItem.label === 'Salary') {
            return pathname?.startsWith('/HRM/Salary');
        } else if (parentId === 'HRM' && subItem.label === 'Reward') {
            return pathname?.startsWith('/HRM/Reward');
        } else if (parentId === 'HRM' && subItem.label === 'Fine') {
            return pathname?.startsWith('/HRM/Fine');
        } else if (parentId === 'HRM' && (subItem.label === 'Loan and Advance' || subItem.label === 'Loan/Advance')) {
            return pathname?.startsWith('/HRM/LoanAndAdvance');
        } else if (parentId === 'HRM' && isVehicleSidebarItem(subItem.label)) {
            return pathname?.startsWith('/HRM/Asset/Vehicle');
        } else if (parentId === 'HRM' && isUtilityBillsSidebarItem(subItem.label)) {
            return (
                pathname?.startsWith('/HRM/Asset/UtilityBills') ||
                pathname?.startsWith('/HRM/Asset/Telecommunication')
            );
        } else if (parentId === 'HRM' && isToolsAssetSidebarItem(subItem.label)) {
            return pathname === '/HRM/Asset' || pathname?.startsWith('/HRM/Asset/details');
        } else if (parentId === 'Settings' && subItem.label === 'Users & Groups') {
            return (
                pathname === '/Settings/User' ||
                pathname?.startsWith('/Settings/User/') ||
                pathname === '/Settings/Group' ||
                pathname?.startsWith('/Settings/Group/') ||
                pathname === '/Settings/Devices' ||
                pathname?.startsWith('/Settings/Devices/')
            );
        } else if (parentId === 'Settings' && subItem.label === 'Flowchart') {
            return pathname?.startsWith('/Settings/FlowChart');
        } else if (parentId === 'Settings' && subItem.label === 'Activity Logs') {
            return pathname?.startsWith('/Settings/ActivityLogs');
        } else if (parentId === 'Settings' && subItem.label === 'WhatsApp Messages') {
            return pathname?.startsWith('/Settings/WhatsAppMessages');
        } else if (parentId === 'Settings' && subItem.label === 'WhatsApp Permission') {
            return pathname?.startsWith('/Settings/NotificationEmails');
        } else if (parentId === 'Settings' && subItem.label === 'Deleted Records') {
            return pathname?.startsWith('/Settings/DeletedRecords');
        } else if (parentId === 'HRM' && subItem.label === 'Company') {
            return pathname?.startsWith('/Company');
        } else if (parentId === 'Accounts' && subItem.label === 'Vendors') {
            return pathname?.startsWith('/Accounts/Vendors');
        } else if (parentId === 'Accounts' && subItem.label === 'Customers') {
            return pathname?.startsWith('/CRM/Customers');
        } else if (parentId === 'Accounts' && subItem.label === 'Vendors') {
            return pathname?.startsWith('/Accounts/Vendors');
        } else if (parentId === 'Accounts' && subItem.label === 'Expenses') {
            return pathname?.startsWith('/Accounts/Expenses');
        } else if (parentId === 'Accounts' && subItem.label === 'Bills') {
            return pathname?.startsWith('/Accounts/Bills');
        } else if (parentId === 'Accounts' && subItem.label === 'Payments Made') {
            return pathname?.startsWith('/Accounts/PaymentsMade');
        } else if (parentId === 'Accounts' && subItem.label === 'Payments') {
            return (
                pathname === '/Accounts/Payments' ||
                pathname?.startsWith('/Accounts/Payments/') ||
                (pathname?.startsWith('/Accounts/Payment') &&
                    !pathname?.startsWith('/Accounts/PaymentsMade'))
            );
        }
        return false;
    };

    // Check if menu item should be visible based on permissions
    const isMenuItemVisible = (item) => {
        // During SSR or before mount, show all items to prevent hydration mismatch
        if (!mounted) {
            return true;
        }

        // Dashboard is always visible
        if (item.id === 'dashboard') {
            return true;
        }

        // Admin sees everything
        if (isAdmin()) {
            return true;
        }

        // Flowchart AC / Admin Officer: keep HRM visible so Asset → Vehicle / Tools is reachable
        if (item.id === 'HRM' && assetFlowchartReady) {
            const vehicleOk = canAccessAssetModuleViaFlowchart(
                'hrm_asset_vehicle',
                hasAnyPermission('hrm_asset_vehicle'),
            );
            const toolsOk = canAccessAssetModuleViaFlowchart(
                'hrm_asset_tools',
                hasAnyPermission('hrm_asset_tools'),
            );
            if (vehicleOk || toolsOk) return true;
        }

        // Accounts hosts ERP Payments, Zoho payables, and the customer list.
        if (
            item.id === 'Accounts' &&
            (hasAnyPermission('accounts') || hasAnyPermission('purchases') || hasAnyPermission('crm'))
        ) {
            return true;
        }

        // Settings: WhatsApp Messages, WhatsApp Permission, or Deleted Records without a settings module row.
        if (
            item.id === 'Settings' &&
            (canViewWhatsAppInbox() || canWhatsAppInbox || canNotificationEmails || canRestoreRecovery)
        ) {
            return true;
        }

        if (item.id === 'task-manager') {
            return canOpenTaskManager();
        }

        // Check if user has isView permission for this module
        if (item.permissionModule) {
            const permissions = getUserPermissions();
            const modulePermission = permissions[item.permissionModule];

            // Check if module has View permission (isView must be true, or isActive for backward compatibility)
            if (modulePermission && (modulePermission.isView === true || modulePermission.isActive === true)) {
                return true;
            }

            // Also check child modules
            const childModules = Object.keys(permissions).filter(key => key.startsWith(item.permissionModule + '_'));
            for (const childModuleId of childModules) {
                const childPermission = permissions[childModuleId];
                if (childPermission && (childPermission.isView === true || childPermission.isActive === true)) {
                    return true;
                }
            }

            return false;
        }

        // If no permission module specified, show it
        return true;
    };

    // Check if submenu item should be visible
    const isSubmenuItemVisible = (subItem) => {
        // During SSR or before mount, show all items to prevent hydration mismatch
        if (!mounted) {
            return true;
        }

        // Logout is always visible
        if (subItem.label === 'Logout') {
            return true;
        }

        if (subItem.whatsappInbox) {
            return canViewWhatsAppInbox() || canWhatsAppInbox;
        }

        if (subItem.notificationEmails) {
            return isAdmin() || canNotificationEmails;
        }

        if (subItem.restoreRecovery) {
            return isAdmin() || canRestoreRecovery;
        }

        // Nested parents (Asset, Payroll): show only when at least one child is allowed.
        // Parent View alone must not reveal unchecked children.
        if (
            subItem.children &&
            (subItem.permissionModule === 'hrm_asset' || subItem.label === 'Payroll')
        ) {
            return subItem.children.some((child) => isSubmenuItemVisible(child));
        }

        if (subItem.taskFolder && subItem.children) {
            return canViewTaskFolder(subItem.permissionModule)
                || subItem.children.some((child) => isSubmenuItemVisible(child));
        }

        if (subItem.children) {
            return isMenuItemVisible(subItem);
        }

        // Admin sees everything
        if (isAdmin()) {
            return true;
        }

        // Match PermissionGuard / route access: any view on this module OR on descendants (e.g. hrm_company_list).
        // Groups often grant only child keys (hrm_company_*) without a row for the parent hrm_company.
        // Flowchart Asset Controller / Admin Officer bypass Vehicle + Tools group perms.
        if (subItem.permissionModule) {
            if (String(subItem.permissionModule).startsWith('task_manager')) {
                return canViewTaskFolder(subItem.permissionModule);
            }
            return canAccessAssetModuleViaFlowchart(
                subItem.permissionModule,
                hasAnyPermission(subItem.permissionModule),
            );
        }

        // If no permission module specified, show it by default
        return true;
    };

    return (
        <>
            {isOpen ? (
                <button
                    type="button"
                    aria-label="Close menu"
                    className="erp-sidebar-backdrop fixed inset-0 z-30 bg-slate-950/45 xl:hidden"
                    onClick={() => setIsOpen(false)}
                />
            ) : null}
            {/* Sidebar Container */}
            <div
                ref={sidebarRef}
                className={`erp-sidebar fixed left-0 bg-[#141622] text-slate-100 shadow-2xl transition-all duration-300 overflow-y-auto overflow-x-hidden z-40 [&_span]:text-inherit ${isOpen ? 'w-72' : 'w-0'
                    }`}
            >
                {isOpen && (
                    <div className="h-full flex flex-col">
                        {/* Header */}
                        <div className="p-5 flex items-center justify-between border-b border-gray-700/50">
                            <Image
                                src={logoPath}
                                alt="ViS Logo"
                                width={100}
                                height={100}
                                className="object-contain"
                                style={{ height: 'auto', width: 'auto' }}
                                priority
                            />
                            <button
                                type="button"
                                onClick={toggleSidebar}
                                aria-label="Collapse menu"
                                className="h-11 w-11 shrink-0 rounded-md flex items-center justify-center text-white bg-gradient-to-br from-blue-500 to-indigo-600 shadow-lg hover:from-blue-600 hover:to-indigo-700 transition-all"
                            >
                                <ChevronRight size={18} className="transition-transform duration-300 rotate-180" />
                            </button>
                        </div>

                        {/* Profile */}
                        <div className="p-4 border-b border-gray-700/50 flex items-center gap-3">
                            <div className="w-16 h-16 rounded-lg bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center overflow-hidden text-white font-bold text-xl">
                                {userData.photo ? (
                                    <img src={userData.photo} alt="" className="h-full w-full object-cover" />
                                ) : (
                                    userData.name ? userData.name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) : 'U'
                                )}
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="break-words font-semibold text-white">{userData.name}</p>
                                <p className="break-words text-xs text-slate-300">{userData.designation || 'Employee'}</p>
                                <p className="text-xs text-green-400 flex items-center gap-1 mt-0.5">
                                    <span className="w-2 h-2 rounded-full bg-green-400" />
                                    {userData.status}
                                </p>
                            </div>
                            <button className="text-slate-300 hover:text-white transition-colors">
                                <Settings size={18} strokeWidth={SIDEBAR_ICON_STROKE} />
                            </button>
                        </div>

                        {/* Search */}
                        <div className="p-4">
                            <div className="relative">
                                <Search size={18} strokeWidth={SIDEBAR_ICON_STROKE} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                                <input
                                    type="text"
                                    placeholder="Search"
                                    className="w-full bg-[#252943] border border-gray-700/50 rounded-lg pl-10 pr-3 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-transparent transition-all"
                                />
                            </div>
                        </div>

                        {/* Menu */}
                        <nav className="flex-1 px-3 pb-4">
                            {menuItems.map((item) => {
                                // Only show menu items user has permission for
                                if (!isMenuItemVisible(item)) {
                                    return null;
                                }

                                const Icon = item.icon;
                                const isMenuOpen = openMenu === item.id;
                                // Check if any submenu item is active (for visual indication only)
                                const hasActiveSubmenu = item.submenu?.some(sub => isSubmenuActive(item.id, sub));

                                const isHrefItem = Boolean(item.href && !item.submenu);
                                const isHrefActive = isHrefItem && (
                                    pathname === item.href || pathname.startsWith(`${item.href}/`)
                                );
                                const isSplitItem = Boolean(item.href && item.submenu);
                                const isSplitActive = isSplitItem && (
                                    pathname === item.href || pathname.startsWith(`${item.href}/`)
                                );
                                // Visual active state: direct link, open menu, or an active submenu
                                const finalIsActive = isHrefItem
                                    ? isHrefActive
                                    : isSplitItem
                                        ? isSplitActive || hasActiveSubmenu
                                        : isMenuOpen || hasActiveSubmenu;

                                return (
                                    <div
                                        key={item.id}
                                        className="mb-1"
                                        ref={(el) => {
                                            if (el && item.submenu) {
                                                menuItemRefs.current[item.id] = el;
                                            }
                                        }}
                                    >
                                        {isSplitItem ? (
                                            <div
                                                className={`flex items-center w-full px-4 py-3 rounded-lg transition-all group ${finalIsActive
                                                    ? 'bg-[#5e6c93] !text-white shadow-lg'
                                                    : 'text-slate-100 hover:bg-[#252943] hover:text-white'
                                                    }`}
                                            >
                                                <Link
                                                    href={item.href}
                                                    onClick={() => setOpenMenu(item.id)}
                                                    className="flex items-center flex-1 min-w-0"
                                                >
                                                    <Icon size={20} strokeWidth={SIDEBAR_ICON_STROKE} className={`shrink-0 ${finalIsActive ? '!text-white' : 'text-slate-400 group-hover:text-slate-200'}`} />
                                                    <span className={`ml-3 text-sm font-medium flex-1 text-left ${finalIsActive ? '!text-white' : ''}`}>{item.label}</span>
                                                </Link>
                                                {item.id === 'task-manager' && taskManagerCount > 0 && (
                                                    <span className="mr-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-bold flex items-center justify-center ring-2 ring-[#141622] tabular-nums">
                                                        {taskManagerCount > 99 ? '99+' : taskManagerCount}
                                                    </span>
                                                )}
                                                {item.id === 'inventory' && inventoryTotalBadgeCount > 0 && (
                                                    <span className="mr-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-bold flex items-center justify-center ring-2 ring-[#141622] tabular-nums">
                                                        {inventoryTotalBadgeCount > 99 ? '99+' : inventoryTotalBadgeCount}
                                                    </span>
                                                )}
                                                <button
                                                    type="button"
                                                    aria-label={isMenuOpen ? `Collapse ${item.label} menu` : `Expand ${item.label} menu`}
                                                    onClick={() => setOpenMenu(isMenuOpen ? '' : item.id)}
                                                    className="shrink-0 p-0.5 rounded-md hover:bg-white/10"
                                                >
                                                    <ChevronRight
                                                        size={18}
                                                        className={`transition-transform shrink-0 ${isMenuOpen ? 'rotate-90' : ''} ${finalIsActive ? '!text-white' : ''}`}
                                                    />
                                                </button>
                                            </div>
                                        ) : isHrefItem ? (
                                            <Link
                                                href={item.href}
                                                className={`flex items-center w-full px-4 py-3 rounded-lg transition-all group ${finalIsActive
                                                    ? 'bg-[#5e6c93] !text-white shadow-lg'
                                                    : 'text-slate-100 hover:bg-[#252943] hover:text-white'
                                                    }`}
                                            >
                                                <Icon size={20} strokeWidth={SIDEBAR_ICON_STROKE} className={`shrink-0 ${finalIsActive ? '!text-white' : 'text-slate-400 group-hover:text-slate-200'}`} />
                                                <span className={`ml-3 text-sm font-medium flex-1 text-left ${finalIsActive ? '!text-white' : ''}`}>{item.label}</span>
                                                {item.id === 'task-manager' && taskManagerCount > 0 && (
                                                    <span className="ml-2 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-bold flex items-center justify-center ring-2 ring-[#141622] tabular-nums">
                                                        {taskManagerCount > 99 ? '99+' : taskManagerCount}
                                                    </span>
                                                )}
                                            </Link>
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (item.submenu) {
                                                        setOpenMenu(isMenuOpen ? '' : item.id);
                                                    }
                                                }}
                                                className={`flex items-center w-full px-4 py-3 rounded-lg transition-all group ${finalIsActive
                                                    ? 'bg-[#5e6c93] !text-white shadow-lg'
                                                    : 'text-slate-100 hover:bg-[#252943] hover:text-white'
                                                    }`}
                                            >
                                                <Icon size={20} strokeWidth={SIDEBAR_ICON_STROKE} className={`shrink-0 ${finalIsActive ? '!text-white' : 'text-slate-400 group-hover:text-slate-200'}`} />
                                                <span className={`ml-3 text-sm font-medium flex-1 text-left ${finalIsActive ? '!text-white' : ''}`}>{item.label}</span>
                                                {item.id === 'HRM' && hrmTotalBadgeCount > 0 && (
                                                    <span className="mr-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-bold flex items-center justify-center ring-2 ring-[#141622] tabular-nums">
                                                        {hrmTotalBadgeCount > 99 ? '99+' : hrmTotalBadgeCount}
                                                    </span>
                                                )}
                                                {item.id === 'Accounts' && accountsTotalBadgeCount > 0 && (
                                                    <span className="mr-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-bold flex items-center justify-center ring-2 ring-[#141622] tabular-nums">
                                                        {accountsTotalBadgeCount > 99 ? '99+' : accountsTotalBadgeCount}
                                                    </span>
                                                )}
                                                {item.id === 'Production' && workOrderCount > 0 && (
                                                    <span className="mr-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-bold flex items-center justify-center ring-2 ring-[#141622] tabular-nums">
                                                        {workOrderCount > 99 ? '99+' : workOrderCount}
                                                    </span>
                                                )}
                                                {item.id === 'CRM' && crmTotalBadgeCount > 0 && (
                                                    <span className="mr-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-bold flex items-center justify-center ring-2 ring-[#141622] tabular-nums">
                                                        {crmTotalBadgeCount > 99 ? '99+' : crmTotalBadgeCount}
                                                    </span>
                                                )}
                                                {item.submenu && (
                                                    <ChevronRight
                                                        size={18}
                                                        className={`transition-transform shrink-0 ${isMenuOpen ? 'rotate-90' : ''}`}
                                                    />
                                                )}
                                            </button>
                                        )}

                                        {item.submenu && isMenuOpen && (
                                            <div className="ml-3 mt-1 space-y-0.5">
                                                {item.submenu.map((subItem, idx) => {
                                                    // Only show submenu items user has permission for
                                                    if (!isSubmenuItemVisible(subItem)) {
                                                        return null;
                                                    }

                                                    const hasChildren = Array.isArray(subItem.children) && subItem.children.length > 0;
                                                    const subKey = `${item.id}-${subItem.label}`;
                                                    // Payroll stays open while a nested Salary group is expanded
                                                    const isSubOpen =
                                                        openSubmenu === subKey ||
                                                        (hasChildren &&
                                                            typeof openSubmenu === 'string' &&
                                                            openSubmenu.startsWith(`${subKey}-`));
                                                    const isSubActive = isSubmenuActive(item.id, subItem);
                                                    const isLogout = subItem.label === 'Logout';

                                                    const isTaskFolderParent = isTaskFolderParentSidebarItem(item.id, subItem);
                                                    const subNavClass = `flex items-center w-full px-3 py-2.5 text-sm transition-colors group rounded-lg ${isLogout
                                                        ? 'text-red-400 hover:text-red-300 hover:bg-red-500/10'
                                                        : isSubActive
                                                            ? 'bg-[#5e6c93] !text-white font-medium shadow-sm'
                                                            : isTaskFolderParent
                                                                ? 'bg-[#101322] text-slate-100 hover:text-white hover:bg-[#1a1f33]'
                                                                : 'text-slate-100 hover:text-white hover:bg-[#252943]/80'
                                                        }`;

                                                    const isDashboardParent =
                                                        (item.id === 'HRM' && isDashboardParentSidebarItem(subItem.label))
                                                        || isTaskFolderParent;
                                                    const subHref = hasChildren && !isDashboardParent
                                                        ? null
                                                        : getSidebarSubmenuHref(item.id, subItem);
                                                    const showNestedChildren = hasChildren && (isTaskFolderParent || isSubOpen);

                                                    return (
                                                        <div
                                                            key={`${item.id}-${idx}`}
                                                            ref={(el) => {
                                                                if (el) {
                                                                    menuItemRefs.current[subKey] = el;
                                                                }
                                                            }}
                                                        >
                                                            {subHref ? (
                                                                isDashboardParent ? (
                                                                    <div className={subNavClass}>
                                                                        <Link
                                                                            href={subHref}
                                                                            onClick={() => {
                                                                                setOpenMenu(item.id);
                                                                                if (isTaskFolderParent && subItem.taskFolder) {
                                                                                    setPendingTaskFolder(subItem.taskFolder);
                                                                                } else {
                                                                                    setOpenSubmenu(subKey);
                                                                                }
                                                                            }}
                                                                            className="flex items-center flex-1 min-w-0"
                                                                        >
                                                                            <SidebarNavIcon icon={subItem.icon} active={isSubActive && !isLogout} size={17} className="mr-2.5" />
                                                                            <span className={`flex-1 text-left ${isSubActive && !isLogout ? '!text-white' : ''}`}>{subItem.label}</span>
                                                                            {getSidebarBadgeCount(item.id, subItem.label) > 0 && (
                                                                                <span className="mr-2 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-bold flex items-center justify-center ring-2 ring-[#141622]">
                                                                                    {getSidebarBadgeCount(item.id, subItem.label) > 99 ? '99+' : getSidebarBadgeCount(item.id, subItem.label)}
                                                                                </span>
                                                                            )}
                                                                        </Link>
                                                                        {isTaskFolderParent ? null : (
                                                                        <button
                                                                            type="button"
                                                                            aria-label={isSubOpen ? `Collapse ${subItem.label} menu` : `Expand ${subItem.label} menu`}
                                                                            onClick={(e) => {
                                                                                e.preventDefault();
                                                                                e.stopPropagation();
                                                                                setOpenMenu(item.id);
                                                                                setOpenSubmenu(isSubOpen ? '' : subKey);
                                                                            }}
                                                                            className="shrink-0 p-0.5 rounded-md hover:bg-white/10"
                                                                        >
                                                                            <ChevronRight
                                                                                size={16}
                                                                                className={`transition-transform ${isSubOpen ? 'rotate-90' : ''} ${isSubActive ? '!text-white' : ''}`}
                                                                            />
                                                                        </button>
                                                                        )}
                                                                    </div>
                                                                ) : (
                                                                    <Link
                                                                        href={subHref}
                                                                        className={subNavClass}
                                                                    >
                                                                        <SidebarNavIcon icon={subItem.icon} active={isSubActive && !isLogout} size={17} className="mr-2.5" />
                                                                        <span className={`flex-1 text-left ${isSubActive && !isLogout ? '!text-white' : ''}`}>{subItem.label}</span>
                                                                        {getSidebarBadgeCount(item.id, subItem.label) > 0 && (
                                                                            <span className="mr-2 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-bold flex items-center justify-center ring-2 ring-[#141622]">
                                                                                {getSidebarBadgeCount(item.id, subItem.label) > 99 ? '99+' : getSidebarBadgeCount(item.id, subItem.label)}
                                                                            </span>
                                                                        )}
                                                                        <ChevronRight
                                                                            size={16}
                                                                            className={`ml-auto transition-opacity ${isSubActive ? 'opacity-100 !text-white' : 'opacity-0 group-hover:opacity-100'}`}
                                                                        />
                                                                    </Link>
                                                                )
                                                            ) : (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleSubmenuClick(item.id, subItem)}
                                                                    className={subNavClass}
                                                                >
                                                                    <SidebarNavIcon icon={subItem.icon} active={isSubActive && !isLogout} size={17} className="mr-2.5" />
                                                                    <span className={`flex-1 text-left ${isSubActive && !isLogout ? '!text-white' : ''}`}>{subItem.label}</span>
                                                                    {getSidebarBadgeCount(item.id, subItem.label) > 0 && (
                                                                        <span className="mr-2 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-bold flex items-center justify-center ring-2 ring-[#141622]">
                                                                            {getSidebarBadgeCount(item.id, subItem.label) > 99 ? '99+' : getSidebarBadgeCount(item.id, subItem.label)}
                                                                        </span>
                                                                    )}
                                                                    {hasChildren ? (
                                                                        <ChevronRight
                                                                            size={16}
                                                                            className={`ml-auto transition-transform ${isSubOpen ? 'rotate-90' : ''} ${isSubActive ? '!text-white' : ''}`}
                                                                        />
                                                                    ) : (
                                                                        <ChevronRight
                                                                            size={16}
                                                                            className={`ml-auto transition-opacity ${isSubActive ? 'opacity-100 !text-white' : 'opacity-0 group-hover:opacity-100'}`}
                                                                        />
                                                                    )}
                                                                </button>
                                                            )}

                                                            {showNestedChildren && (
                                                                <div className="ml-4 mt-0.5 space-y-0.5">
                                                                    {subItem.children.map((child, childIdx) => {
                                                                        if (!isSubmenuItemVisible(child)) {
                                                                            return null;
                                                                        }
                                                                        const childHasChildren =
                                                                            Array.isArray(child.children) &&
                                                                            child.children.length > 0;
                                                                        const childNestKey = `${subKey}-${child.label}`;
                                                                        const isChildNestOpen =
                                                                            openSubmenu === childNestKey ||
                                                                            (childHasChildren &&
                                                                                typeof openSubmenu === 'string' &&
                                                                                openSubmenu.startsWith(`${childNestKey}-`));
                                                                        const isChildActive = isSubmenuActive(item.id, child);
                                                                        const childIsLogout = child.label === 'Logout';
                                                                        const childNavClass = `flex items-center w-full px-3 py-2.5 text-sm transition-colors group rounded-lg ${childIsLogout
                                                                            ? 'text-red-400 hover:text-red-300 hover:bg-red-500/10'
                                                                            : isChildActive
                                                                                ? 'bg-[#5e6c93] !text-white font-medium shadow-sm'
                                                                                : 'text-slate-100 hover:text-white hover:bg-[#252943]/80'
                                                                            }`;
                                                                        const childHref = !childHasChildren
                                                                            ? getSidebarSubmenuHref(item.id, child)
                                                                            : null;
                                                                        return (
                                                                            <div key={`${item.id}-${idx}-${childIdx}`}>
                                                                                {childHref ? (
                                                                                    <Link
                                                                                        href={childHref}
                                                                                        onClick={() => {
                                                                                            if (child.taskFolder) setPendingTaskFolder(child.taskFolder);
                                                                                        }}
                                                                                        className={childNavClass}
                                                                                    >
                                                                                        <SidebarNavIcon icon={child.icon} active={isChildActive && !childIsLogout} size={16} className="mr-2.5" />
                                                                                        <span className={`flex-1 text-left ${isChildActive && !childIsLogout ? '!text-white' : ''}`}>{child.label}</span>
                                                                                        {getSidebarBadgeCount(item.id, child.label) > 0 && (
                                                                                            <span className="mr-2 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-bold flex items-center justify-center ring-2 ring-[#141622]">
                                                                                                {getSidebarBadgeCount(item.id, child.label) > 99 ? '99+' : getSidebarBadgeCount(item.id, child.label)}
                                                                                            </span>
                                                                                        )}
                                                                                    </Link>
                                                                                ) : (
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() =>
                                                                                            handleSubmenuClick(
                                                                                                item.id,
                                                                                                child,
                                                                                                childHasChildren ? childNestKey : null,
                                                                                            )
                                                                                        }
                                                                                        className={childNavClass}
                                                                                    >
                                                                                        <SidebarNavIcon icon={child.icon} active={isChildActive && !childIsLogout} size={16} className="mr-2.5" />
                                                                                        <span className={`flex-1 text-left ${isChildActive && !childIsLogout ? '!text-white' : ''}`}>{child.label}</span>
                                                                                        {getSidebarBadgeCount(item.id, child.label) > 0 && (
                                                                                            <span className="mr-2 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-bold flex items-center justify-center ring-2 ring-[#141622]">
                                                                                                {getSidebarBadgeCount(item.id, child.label) > 99 ? '99+' : getSidebarBadgeCount(item.id, child.label)}
                                                                                            </span>
                                                                                        )}
                                                                                        {childHasChildren ? (
                                                                                            <ChevronRight
                                                                                                size={14}
                                                                                                className={`ml-auto transition-transform ${isChildNestOpen ? 'rotate-90' : ''} ${isChildActive ? '!text-white' : ''}`}
                                                                                            />
                                                                                        ) : null}
                                                                                    </button>
                                                                                )}

                                                                                {childHasChildren && isChildNestOpen ? (
                                                                                    <div className="ml-4 mt-0.5 space-y-0.5">
                                                                                        {child.children.map((grand, grandIdx) => {
                                                                                            if (!isSubmenuItemVisible(grand)) {
                                                                                                return null;
                                                                                            }
                                                                                            const isGrandActive = isSubmenuActive(item.id, grand);
                                                                                            const grandIsLogout = grand.label === 'Logout';
                                                                                            const grandNavClass = `flex items-center w-full px-3 py-2.5 text-sm transition-colors group rounded-lg ${grandIsLogout
                                                                                                ? 'text-red-400 hover:text-red-300 hover:bg-red-500/10'
                                                                                                : isGrandActive
                                                                                                    ? 'bg-[#5e6c93] !text-white font-medium shadow-sm'
                                                                                                    : 'text-slate-100 hover:text-white hover:bg-[#252943]/80'
                                                                                                }`;
                                                                                            const grandHref = getSidebarSubmenuHref(item.id, grand);
                                                                                            return (
                                                                                                <div key={`${item.id}-${idx}-${childIdx}-${grandIdx}`}>
                                                                                                    {grandHref ? (
                                                                                                        <Link
                                                                                                            href={grandHref}
                                                                                                            className={grandNavClass}
                                                                                                        >
                                                                                                            <SidebarNavIcon icon={grand.icon} active={isGrandActive && !grandIsLogout} size={15} className="mr-2.5" />
                                                                                                            <span className={`flex-1 text-left ${isGrandActive && !grandIsLogout ? '!text-white' : ''}`}>{grand.label}</span>
                                                                                                            {getSidebarBadgeCount(item.id, grand.label) > 0 && (
                                                                                                                <span className="mr-2 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-bold flex items-center justify-center ring-2 ring-[#141622]">
                                                                                                                    {getSidebarBadgeCount(item.id, grand.label) > 99 ? '99+' : getSidebarBadgeCount(item.id, grand.label)}
                                                                                                                </span>
                                                                                                            )}
                                                                                                        </Link>
                                                                                                    ) : (
                                                                                                        <button
                                                                                                            type="button"
                                                                                                            onClick={() => handleSubmenuClick(item.id, grand)}
                                                                                                            className={grandNavClass}
                                                                                                        >
                                                                                                            <SidebarNavIcon icon={grand.icon} active={isGrandActive && !grandIsLogout} size={15} className="mr-2.5" />
                                                                                                            <span className={`flex-1 text-left ${isGrandActive && !grandIsLogout ? '!text-white' : ''}`}>{grand.label}</span>
                                                                                                            {getSidebarBadgeCount(item.id, grand.label) > 0 && (
                                                                                                                <span className="mr-2 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[calc(10px*var(--erp-ui))] font-bold flex items-center justify-center ring-2 ring-[#141622]">
                                                                                                                    {getSidebarBadgeCount(item.id, grand.label) > 99 ? '99+' : getSidebarBadgeCount(item.id, grand.label)}
                                                                                                                </span>
                                                                                                            )}
                                                                                                        </button>
                                                                                                    )}
                                                                                                </div>
                                                                                            );
                                                                                        })}
                                                                                    </div>
                                                                                ) : null}
                                                                            </div>
                                                                        );
                                                                    })}
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </nav>
                    </div>
                )}
            </div>

            {/* Toggle Button when collapsed */}
            {!isOpen && (
                <button
                    type="button"
                    onClick={toggleSidebar}
                    aria-label="Open menu"
                    className="erp-sidebar-toggle fixed z-50 flex h-11 w-11 items-center justify-center rounded-xl text-white bg-gradient-to-br from-blue-500 to-indigo-600 shadow-xl hover:from-blue-600 hover:to-indigo-700 transition-all"
                    style={{
                        top: 'max(0.75rem, env(safe-area-inset-top, 0px))',
                        left: 'max(0.75rem, env(safe-area-inset-left, 0px))',
                    }}
                >
                    <ChevronRight size={18} className="transition-transform duration-300" />
                </button>
            )}

            {/* Content spacer. On phones the open menu overlays instead of pushing the page off-screen. */}
            <div className={`erp-sidebar-spacer shrink-0 transition-all duration-300 ${isOpen ? 'ml-72 w-0' : 'ml-0 w-16'}`} />
        </>
    );
}

export default function Sidebar() {
    return (
        <Suspense fallback={<div className="erp-sidebar-spacer shrink-0 ml-72 w-0" />}>
            <SidebarContent />
        </Suspense>
    );
}
