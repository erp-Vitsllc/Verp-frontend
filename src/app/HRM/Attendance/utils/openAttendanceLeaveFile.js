import axiosInstance from '@/utils/axios';

function httpUrl(value) {
    const url = String(value || '').trim();
    return /^https?:\/\//i.test(url) ? url : '';
}

function openUrl(url) {
    window.open(url, '_blank', 'noopener,noreferrer');
}

/** Open a stored sick-leave file. Asks the server for a fresh link when the day is known. */
export async function openAttendanceLeaveFile(file) {
    const attendanceId = String(file?.attendanceId || '').trim();
    const employeeMongoId = String(file?.employeeMongoId || '').trim();
    const date = String(file?.date || '').trim();
    const name = String(file?.name || '').trim();
    const direct = httpUrl(file?.url);

    if (attendanceId || (employeeMongoId && date) || name) {
        try {
            const response = await axiosInstance.get(`/Attendance/attachment/${attendanceId || 'lookup'}`, {
                params: {
                    employeeMongoId,
                    date,
                    name,
                },
                skipToast: true,
            });
            const url = httpUrl(response?.data?.url);
            if (url) {
                openUrl(url);
                return;
            }
        } catch (error) {
            if (direct) {
                openUrl(direct);
                return;
            }
            const message = error?.response?.data?.message || error?.message || 'The file could not be opened.';
            const failure = new Error(message);
            failure.cause = error;
            throw failure;
        }
    }

    if (direct) {
        openUrl(direct);
        return;
    }
    throw new Error('The file could not be opened.');
}
