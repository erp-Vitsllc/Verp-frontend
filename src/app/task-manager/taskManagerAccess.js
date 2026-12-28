import { TASK_MANAGER_FOLDER_IDS } from '@/constants/taskManagerModulePermissions';
import { getUserPermissions, hasAnyPermission, isAdmin } from '@/utils/permissions';

export const TASK_MANAGER_FOLDERS = [
    { id: 'mine', label: 'My Task', permissionModule: 'task_manager_mine', href: '/task-manager' },
    { id: 'all', label: 'All Task', permissionModule: 'task_manager_all', href: '/task-manager?board=all' },
    { id: 'requests', label: 'Created by Me', permissionModule: 'task_manager_created', href: '/task-manager?board=requests' },
    { id: 'review', label: 'Pending Approval', permissionModule: 'task_manager_approval', href: '/task-manager?board=review' },
    { id: 'acceptance', label: 'Pending for Acceptance', permissionModule: 'task_manager_acceptance', href: '/task-manager?board=acceptance' },
    { id: 'overdue', label: 'Overdue Tasks', permissionModule: 'task_manager_overdue', href: '/task-manager?board=overdue' },
    { id: 'completed', label: 'Completed Task', permissionModule: 'task_manager_completed', href: '/task-manager?board=completed' },
    { id: 'cancelled', label: 'Cancelled Task', permissionModule: 'task_manager_cancelled', href: '/task-manager?board=cancelled' },
    { id: 'project', label: 'Project Task', permissionModule: 'task_manager_project', href: '/task-manager?board=all&type=Project%20Task' },
];

function permissionRowAllowed(row) {
    return row?.isView === true || row?.isActive === true;
}

/** Groups saved before Task Manager folders existed still follow HRM view. */
export function taskManagerPermissionsConfigured(permissions = getUserPermissions()) {
    if (!permissions || typeof permissions !== 'object') return false;
    if (permissions.task_manager) return true;
    return TASK_MANAGER_FOLDER_IDS.some((id) => permissions[id]);
}

export function canOpenTaskManager() {
    if (isAdmin()) return true;
    if (hasAnyPermission('task_manager')) return true;
    if (taskManagerPermissionsConfigured()) {
        return TASK_MANAGER_FOLDER_IDS.some((id) => permissionRowAllowed(getUserPermissions()?.[id]));
    }
    return hasAnyPermission('hrm');
}

export function canViewTaskFolder(permissionModule) {
    if (isAdmin()) return true;
    const permissions = getUserPermissions() || {};
    if (taskManagerPermissionsConfigured(permissions)) {
        if (permissionRowAllowed(permissions[permissionModule])) return true;
        return permissionModule !== 'task_manager' && permissionRowAllowed(permissions.task_manager)
            && !TASK_MANAGER_FOLDER_IDS.some((id) => permissions[id]);
    }
    return hasAnyPermission('hrm');
}

export function visibleTaskFolders() {
    return TASK_MANAGER_FOLDERS.filter((folder) => canViewTaskFolder(folder.permissionModule));
}

export function taskFolderForView(board, typeFilter) {
    if (typeFilter === 'Project Task') {
        return TASK_MANAGER_FOLDERS.find((folder) => folder.id === 'project');
    }
    return TASK_MANAGER_FOLDERS.find((folder) => folder.id === board) || TASK_MANAGER_FOLDERS[0];
}

export function firstAllowedTaskFolderHref() {
    return visibleTaskFolders()[0]?.href || '/dashboard';
}
