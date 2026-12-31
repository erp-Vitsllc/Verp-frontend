import { TASK_MANAGER_FOLDER_IDS } from '@/constants/taskManagerModulePermissions';
import { getUserPermissions, hasAnyPermission, isAdmin } from '@/utils/permissions';

export const TASK_MANAGER_FOLDERS = [
    { id: 'mine', label: 'My Task', permissionModule: 'task_manager_mine', href: '/task-manager' },
    { id: 'today', label: 'Due Today', permissionModule: 'task_manager_mine', href: '/task-manager?board=today' },
    { id: 'overdue', label: 'Over Due', permissionModule: 'task_manager_overdue', href: '/task-manager?board=overdue' },
    { id: 'review', label: 'Awaiting Approval', permissionModule: 'task_manager_approval', extraModules: ['task_manager_acceptance'], href: '/task-manager?board=review' },
    { id: 'requests', label: 'Requested by Me', permissionModule: 'task_manager_created', extraModules: ['task_manager_mine'], href: '/task-manager?board=requests' },
    { id: 'completed', label: 'Closed Task', permissionModule: 'task_manager_completed', href: '/task-manager?board=completed' },
    { id: 'all', label: 'All Task', permissionModule: 'task_manager_all', href: '/task-manager?board=all' },
    { id: 'group', label: 'Group Task', permissionModule: 'task_manager_all', href: '/task-manager?board=group' },
    { id: 'project', label: 'Project Task', permissionModule: 'task_manager_project', href: '/task-manager?board=all&type=Project%20Task' },
    { id: 'allcompleted', label: 'All Closed Task', permissionModule: 'task_manager_completed', href: '/task-manager?board=allcompleted' },
    { id: 'cancelled', label: 'Cancelled Task', permissionModule: 'task_manager_cancelled', href: '/task-manager?board=cancelled' },
];

function permissionRowAllowed(row) {
    return row?.isView === true || row?.isActive === true;
}

function folderModules(folder) {
    return [folder.permissionModule, ...(folder.extraModules || [])];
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
    const folder = TASK_MANAGER_FOLDERS.find((item) => item.permissionModule === permissionModule || item.extraModules?.includes(permissionModule));
    const modules = folder ? folderModules(folder) : [permissionModule];
    if (taskManagerPermissionsConfigured(permissions)) {
        if (modules.some((id) => permissionRowAllowed(permissions[id]))) return true;
        return permissionModule !== 'task_manager' && permissionRowAllowed(permissions.task_manager)
            && !TASK_MANAGER_FOLDER_IDS.some((id) => permissions[id]);
    }
    return hasAnyPermission('hrm');
}

export function visibleTaskFolders() {
    return TASK_MANAGER_FOLDERS.filter((folder) => folderModules(folder).some((id) => canViewTaskFolder(id)));
}

export function taskFolderForView(board, typeFilter) {
    if (typeFilter === 'Project Task') {
        return TASK_MANAGER_FOLDERS.find((folder) => folder.id === 'project');
    }
    const id = board === 'acceptance' ? 'review' : board;
    return TASK_MANAGER_FOLDERS.find((folder) => folder.id === id) || TASK_MANAGER_FOLDERS[0];
}

export function firstAllowedTaskFolderHref() {
    return visibleTaskFolders()[0]?.href || '/dashboard';
}
