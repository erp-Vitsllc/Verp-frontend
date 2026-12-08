'use client';

import { useEffect, useState } from 'react';
import { saveListReturnState } from '@/utils/listReturnNavigation';
import { useRouter } from 'next/navigation';
import axiosInstance from '@/utils/axios';
import Sidebar from '@/components/Sidebar';
import Navbar from '@/components/Navbar';
import NavButton from '@/components/NavButton';
import PermissionGuard from '@/components/PermissionGuard';
import { hasAnyPermission, isAdmin, hasPermission } from '@/utils/permissions';
import { useToast } from '@/hooks/use-toast';
import { navHrefProps } from '@/utils/linkContextMenu';
import UserGroupDeviceTabs from '@/app/Settings/UserGroupDeviceTabs';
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

export default function GroupPage() {
    const router = useRouter();
    const { toast } = useToast();
    const [groups, setGroups] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [deletingId, setDeletingId] = useState(null);
    const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
    const [groupToDelete, setGroupToDelete] = useState(null);
    const [mounted, setMounted] = useState(false);

    // Handle client-side mounting to prevent hydration mismatch
    useEffect(() => {
        setMounted(true);
    }, []);

    useEffect(() => {
        if (mounted) {
            fetchGroups();
        }
    }, [mounted]);

    useEffect(() => {
        if (mounted) saveListReturnState('/Settings/Group');
    }, [mounted]);

    const fetchGroups = async () => {
        try {
            setLoading(true);
            const response = await axiosInstance.get('/User/groups/all');
            setGroups(response.data.groups || []);
        } catch (err) {
            console.error('Error fetching groups:', err);
            setError(err.response?.data?.message || 'Failed to fetch groups');
        } finally {
            setLoading(false);
        }
    };

    const handleEdit = (groupId) => {
        router.push(`/Settings/Group/${groupId}/edit`);
    };

    const handleDeleteClick = (groupId) => {
        setGroupToDelete(groupId);
        setConfirmDeleteOpen(true);
    };

    const handleDelete = async () => {
        if (!groupToDelete) return;

        setDeletingId(groupToDelete);
        setConfirmDeleteOpen(false);
        try {
            await axiosInstance.delete(`/User/groups/${groupToDelete}`);
            toast({
                title: "Group Deleted",
                description: "Group has been deleted successfully.",
                variant: "success"
            });
            fetchGroups(); // Refresh the list
        } catch (err) {
            console.error('Error deleting group:', err);
            const errorMessage = err.response?.data?.message || err.message || 'Failed to delete group';
            toast({
                title: "Delete Failed",
                description: errorMessage,
                variant: "destructive"
            });
        } finally {
            setDeletingId(null);
            setGroupToDelete(null);
        }
    };

    // Check permission before rendering
    useEffect(() => {
        if (!mounted) return;

        const token = localStorage.getItem('token');
        if (!token) {
            router.replace('/login');
            return;
        }

        // Check if user has permission to view settings
        if (!isAdmin() && !hasAnyPermission('settings_user_group')) {
            router.replace('/dashboard');
        }
    }, [router, mounted]);

    return (
        <PermissionGuard moduleId="settings_user_group" permissionType="view">
            <div className="flex min-h-screen w-full max-w-full overflow-x-hidden" style={{ backgroundColor: '#F2F6F9' }}>
                <Sidebar />
                <div className="flex-1 flex flex-col min-w-0 w-full max-w-full">
                    <Navbar />
                    <div className="p-3 sm:p-5 lg:p-8 w-full max-w-full overflow-x-hidden">
                        <UserGroupDeviceTabs />
                        {/* Header */}
                        <div className="mb-4 sm:mb-6">
                            <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-800 mb-1 sm:mb-2">Groups</h1>
                            <nav className="text-xs sm:text-sm text-gray-600">
                                <span>Home</span>
                                <span className="mx-2">/</span>
                                <span>Settings</span>
                                <span className="mx-2">/</span>
                                <span className="text-gray-800 font-medium">Groups</span>
                            </nav>
                        </div>

                        {/* Create Button */}
                        {mounted && (isAdmin() || hasPermission('settings_user_group', 'isCreate')) && (
                            <div className="flex items-center justify-end mb-3 sm:mb-4">
                                <NavButton
                                    href="/Settings/Group/create"
                                    router={router}
                                    className="px-3 sm:px-4 py-1.5 sm:py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium flex items-center gap-1.5 sm:gap-2 transition-colors text-xs sm:text-sm whitespace-nowrap"
                                >
                                    <span>+</span>
                                    Create Group
                                </NavButton>
                            </div>
                        )}

                        {/* Groups List */}
                        <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
                            {loading ? (
                                <div className="p-4 sm:p-8 text-center text-xs sm:text-sm text-gray-500">Loading groups...</div>
                            ) : error ? (
                                <div className="p-4 sm:p-8 text-center text-xs sm:text-sm text-red-500">{error}</div>
                            ) : (
                                <div className="overflow-x-auto w-full max-w-full">
                                    <table className="w-full min-w-[480px] table-auto text-xs sm:text-sm">
                                        <thead className="bg-gray-50 border-b border-gray-200">
                                            <tr>
                                                <th className="px-3 sm:px-6 py-2 sm:py-3 text-left text-[calc(10px*var(--erp-ui))] sm:text-xs font-medium text-gray-700 uppercase tracking-wider">Name</th>
                                                <th className="px-3 sm:px-6 py-2 sm:py-3 text-left text-[calc(10px*var(--erp-ui))] sm:text-xs font-medium text-gray-700 uppercase tracking-wider">Status</th>
                                                <th className="px-3 sm:px-6 py-2 sm:py-3 text-left text-[calc(10px*var(--erp-ui))] sm:text-xs font-medium text-gray-700 uppercase tracking-wider">Actions</th>
                                            </tr>
                                        </thead>
                                        <tbody className="bg-white divide-y divide-gray-200">
                                            {groups.length === 0 ? (
                                                <tr>
                                                    <td colSpan={3} className="px-3 sm:px-6 py-6 sm:py-8 text-center text-gray-500">
                                                        No groups found
                                                    </td>
                                                </tr>
                                            ) : (
                                                groups.map((group) => (
                                                    <tr key={group._id} className="hover:bg-gray-50">
                                                        <td className="px-3 sm:px-6 py-2.5 sm:py-4 whitespace-nowrap font-medium text-gray-900">
                                                            {group.name}
                                                        </td>
                                                        <td className="px-3 sm:px-6 py-2.5 sm:py-4 whitespace-nowrap">
                                                            <span className={`px-2 py-1 text-[calc(10px*var(--erp-ui))] sm:text-xs font-semibold rounded-full ${group.status === 'Active'
                                                                    ? 'bg-green-100 text-green-800'
                                                                    : 'bg-gray-100 text-gray-800'
                                                                }`}>
                                                                {group.status}
                                                            </span>
                                                        </td>
                                                        <td className="px-3 sm:px-6 py-2.5 sm:py-4 whitespace-nowrap font-medium">
                                                            {mounted && (
                                                                <div className="flex items-center gap-2 sm:gap-3">
                                                                    {(isAdmin() || hasPermission('settings_user_group', 'isEdit')) && !group.isSystemGroup && (
                                                                        <button
                                                                            type="button"
                                                                            {...navHrefProps(`/Settings/Group/${group._id}/edit`)}
                                                                            onClick={() => handleEdit(group._id)}
                                                                            className="text-blue-600 hover:text-blue-700 hover:brightness-110 active:brightness-90 transition-all duration-200 font-medium"
                                                                        >
                                                                            Edit
                                                                        </button>
                                                                    )}
                                                                    {(isAdmin() || hasPermission('settings_user_group', 'isDelete')) && !group.isSystemGroup && (
                                                                        <button
                                                                            onClick={() => handleDeleteClick(group._id)}
                                                                            disabled={deletingId === group._id}
                                                                            className="text-red-600 hover:text-red-700 hover:brightness-110 active:brightness-90 transition-all duration-200 font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                                                                        >
                                                                            {deletingId === group._id ? 'Deleting...' : 'Delete'}
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </td>
                                                    </tr>
                                                ))
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
            <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete Group?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Are you sure you want to delete this group? This action cannot be undone.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={handleDelete}>Delete</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </PermissionGuard>
    );
}

