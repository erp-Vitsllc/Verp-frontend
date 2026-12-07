/** A work order is either still going or finished. Other stored steps stay internal. */
export function workStatusLabel(status) {
    return String(status || '').trim() === 'Completed' ? 'Completed' : 'On Progress';
}

export const WORK_STATUS_CLASS = {
    'On Progress': 'bg-blue-50 text-blue-600',
    Completed: 'bg-emerald-50 text-emerald-600',
};
