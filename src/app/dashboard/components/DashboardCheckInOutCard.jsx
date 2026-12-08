'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Clock, LogIn, LogOut } from 'lucide-react';
import axiosInstance from '@/utils/axios';
import { normalizeWorkLocationKey } from '@/utils/workLocations';
import { notifyAttendancePendingInboxChanged } from '@/app/HRM/Attendance/utils/attendancePendingInboxCount';
import { isNextDayCheckout, NextDayCheckoutTime } from '@/app/HRM/Attendance/utils/nextDayCheckout';
import { dashboardHover, dashboardItem } from './dashboardMotion';
import DashboardSalaryEnrollLock, {
    EMPTY_SALARY_LOCK,
    salaryLockFromAttendancePayload,
} from './DashboardSalaryEnrollLock';
import ConfirmAlertDialog from '@/components/ConfirmAlertDialog';
import LocationTurnOnModal from '@/components/LocationTurnOnModal';
import {
    buildDashboardPunchBody,
    detectDashboardPunchSource,
    isLocationRequiredError,
    promptSystemLocation,
} from '@/utils/dashboardPunchMeta';
import { employeeClockShift, shiftClockLabel, shiftMeridiemClock } from '@/utils/workPayLocation';

export const ATTENDANCE_CHECK_CHANGED = 'verp:attendance-check-changed';

const WEB_CONTACT_LOCK =
    'Cannot check in. Add your Company Email ID in Work Details first, then check in.';
const APP_CONTACT_LOCK =
    'Cannot check in. Add your WhatsApp number in Basic Details first, then check in.';
const WEB_ACCESS_LOCK =
    'Cannot check in from the website. Enable Web access first.';
const APP_ACCESS_LOCK =
    'Cannot check in from the mobile app. Enable App access first.';

function contactLockFromPayload(data) {
    const flags = data?.contactGate || data?.employee || {};
    const source = detectDashboardPunchSource();
    if (source === 'app' && flags.portalApp === false) return APP_ACCESS_LOCK;
    if (source !== 'app' && flags.web === false) return WEB_ACCESS_LOCK;
    if (source === 'app' && flags.hasWhatsappNumber === false) return APP_CONTACT_LOCK;
    if (source !== 'app' && flags.hasCompanyEmail === false) return WEB_CONTACT_LOCK;
    return '';
}

function getDubaiDateKey(date = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dubai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(date);
}

function formatClock(value) {
    if (!value) return '';
    const s = String(value).trim();
    if (/^\d{2}:\d{2}/.test(s)) return s.slice(0, 5);
    return s;
}

/** Parse HH:mm or HH:mm:ss as seconds since midnight. */
function clockToSeconds(clock) {
    if (!clock) return null;
    const parts = String(clock)
        .trim()
        .split(':')
        .map((n) => Number(n));
    if (parts.length < 2 || parts.some((n) => Number.isNaN(n))) return null;
    const [h, m, s = 0] = parts;
    return h * 3600 + m * 60 + s;
}

function getDubaiNowSeconds() {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Dubai',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
        hourCycle: 'h23',
    }).formatToParts(new Date());
    const pick = (type) => Number(parts.find((p) => p.type === type)?.value || 0);
    return pick('hour') * 3600 + pick('minute') * 60 + pick('second');
}

function formatElapsed(totalSeconds) {
    const sec = Math.max(0, Math.floor(totalSeconds));
    const h = String(Math.floor(sec / 3600)).padStart(2, '0');
    const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
}

function priorSessionSeconds(record) {
    const date = record?.date || '';
    return (Array.isArray(record?.punchSessions) ? record.punchSessions : []).reduce((sum, session) => {
        const start = clockToSeconds(session?.timeIn);
        const end = clockToSeconds(session?.timeOut);
        if (start == null || end == null) return sum;
        let span = end - start;
        if (span < 0 || (session?.timeOutDate && date && session.timeOutDate > date)) span += 24 * 3600;
        return sum + Math.max(0, span);
    }, 0);
}

/** Current Dubai clock HH:mm:ss — used for optimistic check-in when API omits time. */
function getDubaiClockNow() {
    const sec = getDubaiNowSeconds();
    const h = String(Math.floor(sec / 3600)).padStart(2, '0');
    const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
}

function notifyAttendanceChanged() {
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(ATTENDANCE_CHECK_CHANGED));
    }
    notifyAttendancePendingInboxChanged();
}

const WEEKDAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function weekdayKeyFromDateKey(dateKey) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) return null;
    return WEEKDAY_KEYS[new Date(`${dateKey}T12:00:00.000Z`).getUTCDay()] || null;
}

function resolveTodayHours(week, dateKey, shiftMinutes = 0) {
    const dayKey = weekdayKeyFromDateKey(dateKey);
    const day = dayKey ? week?.[dayKey] : null;
    if (!day) return { isOffDay: false, range: '' };
    if (day.isOffDay) return { isOffDay: true, range: '' };
    if (String(week?.timingMode || '').toLowerCase() === 'flexible') {
        const dayHours = Number(day.workingHours);
        const weekHours = Number(week?.hoursPerDay);
        const label = Number.isFinite(dayHours) && dayHours > 0
            ? dayHours
            : Number.isFinite(weekHours) && weekHours > 0
              ? weekHours
              : 9;
        return { isOffDay: false, range: `${label} hours` };
    }
    return {
        isOffDay: false,
        range: `${shiftMeridiemClock(day.startHour, day.startMinute, day.startMeridiem, shiftMinutes)} – ${shiftMeridiemClock(day.endHour, day.endMinute, day.endMeridiem, shiftMinutes)}`,
    };
}

function hoursText(hours) {
    if (!hours) return '—';
    if (hours.isOffDay) return 'Off day';
    return hours.range || '—';
}

export default function DashboardCheckInOutCard() {
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [dateKey, setDateKey] = useState(() => getDubaiDateKey());
    const [timeIn, setTimeIn] = useState('');
    const [timeOut, setTimeOut] = useState('');
    const [timeOutDate, setTimeOutDate] = useState('');
    const [elapsed, setElapsed] = useState(0);
    const [priorSeconds, setPriorSeconds] = useState(0);
    const [staffType, setStaffType] = useState('office');
    const [openFlexiblePunch, setOpenFlexiblePunch] = useState(false);
    const [punchDate, setPunchDate] = useState('');
    const [officeHours, setOfficeHours] = useState({ isOffDay: false, range: '' });
    const [siteHours, setSiteHours] = useState({ isOffDay: false, range: '' });
    const [punchShift, setPunchShift] = useState(0);
    const [payCountry, setPayCountry] = useState('');
    const [salaryLock, setSalaryLock] = useState(EMPTY_SALARY_LOCK);
    const [contactLock, setContactLock] = useState('');
    const [attendanceSuspended, setAttendanceSuspended] = useState(false);
    const [locationModalOpen, setLocationModalOpen] = useState(false);
    const [locationBusy, setLocationBusy] = useState(false);
    const [locationError, setLocationError] = useState('');
    const [confirmAction, setConfirmAction] = useState(null);
    const pendingPunchRef = useRef('');
    const tickRef = useRef(null);

    const checkedIn = Boolean(timeIn);
    const checkedOut = Boolean(timeOut);
    const running = checkedIn && !checkedOut;
    const shownIn = shiftClockLabel(timeIn, punchShift);
    const shownOut = shiftClockLabel(timeOut, punchShift);

    const loadToday = useCallback(async ({ soft = false } = {}) => {
        if (!soft) setLoading(true);
        try {
            const today = getDubaiDateKey();
            setDateKey(today);
            const month = today.slice(0, 7);
            const res = await axiosInstance.get('/Attendance/me', {
                params: { month },
                skipToast: true,
            });
            const lock = salaryLockFromAttendancePayload(res.data);
            if (lock.locked) {
                setSalaryLock(lock);
                setTimeIn('');
                setTimeOut('');
                setTimeOutDate('');
                setPriorSeconds(0);
                setContactLock(contactLockFromPayload(res.data));
                setAttendanceSuspended(Boolean(res.data?.employee?.attendanceSuspended || res.data?.todayRecord?.attendanceSuspended));
                setError('');
                return;
            }
            setSalaryLock(EMPTY_SALARY_LOCK);
            const record = res.data?.todayRecord || null;
            const nextStaff = normalizeWorkLocationKey(res.data?.employee?.staffType);
            setTimeIn(record?.timeIn || '');
            setTimeOut(record?.timeOut || '');
            setTimeOutDate(record?.timeOutDate || '');
            setPriorSeconds(priorSessionSeconds(record));
            setPunchDate(record?.date || today);
            setOpenFlexiblePunch(Boolean(res.data?.openFlexiblePunch));
            setStaffType(nextStaff);
            const payEmployee = res.data?.employee || {};
            const weeks = res.data?.workingTime || {};
            const scheduleWeek = res.data?.scheduleWeek;
            setPunchShift(employeeClockShift(payEmployee, scheduleWeek?.timingMode));
            setPayCountry(payEmployee.workLocation === 'outside_uae' ? (payEmployee.workingFromCountry || '') : '');
            setOfficeHours(resolveTodayHours(
                weeks.office,
                today,
                employeeClockShift(payEmployee, weeks.office?.timingMode),
            ));
            setSiteHours(resolveTodayHours(
                weeks.site,
                today,
                employeeClockShift(payEmployee, weeks.site?.timingMode),
            ));
            setContactLock(contactLockFromPayload(res.data));
            setAttendanceSuspended(Boolean(res.data?.employee?.attendanceSuspended || res.data?.todayRecord?.attendanceSuspended));
            setError('');
        } catch (err) {
            if (err?.response?.data?.salaryEnrolled === false || err?.response?.data?.attendanceLocked) {
                setSalaryLock(salaryLockFromAttendancePayload(err.response.data));
                setTimeIn('');
                setTimeOut('');
                setTimeOutDate('');
                setPriorSeconds(0);
                setError('');
                return;
            }
            if (!soft) {
                setTimeIn('');
                setTimeOut('');
                setTimeOutDate('');
            }
            setError(err?.response?.data?.message || 'Could not load check-in status.');
        } finally {
            if (!soft) setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadToday();
    }, [loadToday]);

    useEffect(() => {
        const onChanged = () => loadToday({ soft: true });
        window.addEventListener(ATTENDANCE_CHECK_CHANGED, onChanged);
        return () => window.removeEventListener(ATTENDANCE_CHECK_CHANGED, onChanged);
    }, [loadToday]);

    // Midnight rollover (Asia/Dubai) — timer resets; incomplete day becomes Unauthorized on server
    useEffect(() => {
        const checkDay = () => {
            const next = getDubaiDateKey();
            if (next !== dateKey) {
                setDateKey(next);
                if (!openFlexiblePunch) {
                    setTimeIn('');
                    setTimeOut('');
                    setTimeOutDate('');
                    setElapsed(0);
                }
                loadToday();
                notifyAttendanceChanged();
            }
        };
        const id = setInterval(checkDay, 15 * 1000);
        const onVisible = () => {
            if (document.visibilityState === 'visible') checkDay();
        };
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('focus', checkDay);
        return () => {
            clearInterval(id);
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('focus', checkDay);
        };
    }, [dateKey, loadToday, openFlexiblePunch]);

    // Live timer: starts on check-in, stops on check-out, resets after midnight
    useEffect(() => {
        if (tickRef.current) {
            clearInterval(tickRef.current);
            tickRef.current = null;
        }

        const inSec = clockToSeconds(timeIn);
        const outSec = clockToSeconds(timeOut);

        if (inSec == null) {
            setElapsed(0);
            return undefined;
        }

        if (outSec != null) {
            let span = outSec - inSec;
            if (span < 0 || (timeOutDate && punchDate && timeOutDate > punchDate)) span += 24 * 3600;
            setElapsed(Math.max(0, span) + priorSeconds);
            return undefined;
        }

        const tick = () => {
            if (openFlexiblePunch && punchDate) {
                const start = clockToSeconds(timeIn);
                if (start == null) {
                    setElapsed(0);
                    return;
                }
                const [year, month, day] = punchDate.split('-').map(Number);
                const startMs = Date.UTC(year, month - 1, day, 0, 0, 0) + start * 1000 - 4 * 60 * 60 * 1000;
                setElapsed(Math.max(0, Math.floor((Date.now() - startMs) / 1000)) + priorSeconds);
                return;
            }
            setElapsed(Math.max(0, getDubaiNowSeconds() - inSec) + priorSeconds);
        };
        tick();
        tickRef.current = setInterval(tick, 1000);
        return () => {
            if (tickRef.current) clearInterval(tickRef.current);
        };
    }, [timeIn, timeOut, timeOutDate, openFlexiblePunch, punchDate, priorSeconds]);

    const handlePunchError = (err, fallbackMessage) => {
        if (err?.response?.data?.salaryEnrolled === false || err?.response?.data?.attendanceLocked) {
            setSalaryLock(salaryLockFromAttendancePayload(err.response.data));
            return;
        }
        if (isLocationRequiredError(err)) {
            setLocationError(err.response?.data?.message || err.message || '');
            setLocationModalOpen(true);
            return;
        }
        const msg = err?.response?.data?.message || fallbackMessage;
        if (err?.response?.data?.punchContactLocked) {
            setContactLock(msg);
        }
        setError(msg);
        const record = err?.response?.data?.record;
        if (record?.timeIn) setTimeIn(record.timeIn);
        if (record?.timeOut) setTimeOut(record.timeOut);
        if (record?.timeOutDate) setTimeOutDate(record.timeOutDate);
    };

    const handleCheckIn = async (coords = null) => {
        if (attendanceSuspended || salaryLock.locked || contactLock || running || saving || loading) return;
        pendingPunchRef.current = 'in';
        setSaving(true);
        setError('');
        try {
            const res = await axiosInstance.post(
                '/Attendance/me/check-in',
                await buildDashboardPunchBody({ requireLocation: true, coords }),
                { skipToast: true },
            );
            const nextIn =
                res.data?.timeIn ||
                res.data?.record?.timeIn ||
                getDubaiClockNow();
            setTimeIn(nextIn);
            setTimeOut('');
            setTimeOutDate('');
            setPriorSeconds(priorSessionSeconds(res.data?.record));
            notifyAttendanceChanged();
            setLocationModalOpen(false);
        } catch (err) {
            handlePunchError(err, 'Check-in failed.');
        } finally {
            setSaving(false);
        }
    };

    const handleCheckOut = async (coords = null) => {
        if (attendanceSuspended || salaryLock.locked || contactLock || !checkedIn || checkedOut || saving || loading) return;
        pendingPunchRef.current = 'out';
        setSaving(true);
        setError('');
        try {
            const res = await axiosInstance.post(
                '/Attendance/me/check-out',
                await buildDashboardPunchBody({ requireLocation: true, coords }),
                { skipToast: true },
            );
            const nextOut =
                res.data?.timeOut ||
                res.data?.record?.timeOut ||
                getDubaiClockNow();
            setTimeOut(nextOut);
            setTimeOutDate(res.data?.record?.timeOutDate || res.data?.timeOutDate || '');
            notifyAttendanceChanged();
            setLocationModalOpen(false);
        } catch (err) {
            handlePunchError(err, 'Check-out failed.');
        } finally {
            setSaving(false);
        }
    };

    const handleTurnOnLocation = async () => {
        if (locationBusy) return;
        setLocationBusy(true);
        setLocationError('');
        try {
            const coords = await promptSystemLocation();
            if (pendingPunchRef.current === 'out') {
                await handleCheckOut(coords);
            } else {
                await handleCheckIn(coords);
            }
        } catch (err) {
            setLocationError(
                err.response?.data?.message ||
                err.message ||
                'Turn on location, allow access, then try again.',
            );
        } finally {
            setLocationBusy(false);
        }
    };

    const statusLabel = useMemo(() => {
        if (loading) return 'Loading…';
        if (attendanceSuspended) return 'Suspended account';
        if (checkedOut) return 'Present';
        if (checkedIn) return 'Checked in';
        return 'Not checked in';
    }, [loading, attendanceSuspended, checkedIn, checkedOut]);

    const checkInButtonLabel = useMemo(() => {
        if (saving && !running) return 'Saving…';
        if (running) return `In ${formatClock(shownIn) || '—'}`;
        return 'Check In';
    }, [saving, running, shownIn]);

    const checkoutNextDay = isNextDayCheckout({
        date: punchDate || dateKey,
        timeIn,
        timeOut,
        timeOutDate,
    });

    const checkOutButtonLabel = useMemo(() => {
        if (saving && checkedIn && !checkedOut) return 'Saving…';
        if (checkedOut) {
            const clock = formatClock(shownOut) || '—';
            return checkoutNextDay ? `Out ${clock} (next day)` : `Out ${clock}`;
        }
        return 'Check Out';
    }, [saving, checkedIn, checkedOut, shownOut, checkoutNextDay]);

    return (
        <motion.div
            variants={dashboardItem}
            whileHover={dashboardHover}
            className="dash-card-lift relative col-span-12 sm:col-span-6 lg:col-span-3 bg-white rounded-2xl sm:rounded-[20px] p-3 sm:p-4 lg:p-6 shadow-sm border border-slate-100 flex flex-col justify-between min-h-[220px] sm:min-h-[280px] lg:h-[380px] lg:min-h-[380px] lg:max-h-[380px] overflow-hidden"
        >
            <div>
                <h3 className="text-[calc(10px*var(--erp-ui))] sm:text-xs lg:text-sm font-black text-slate-800 uppercase tracking-wider">
                    Check In / Out
                </h3>
                <div className="mt-1.5 space-y-0.5 text-[calc(11px*var(--erp-ui))] sm:text-xs tabular-nums">
                    <p className={staffType === 'office' ? 'font-bold text-slate-800' : 'font-semibold text-slate-500'}>
                        Office hrs{' '}
                        <span className="font-semibold text-slate-600">· {hoursText(officeHours)}</span>
                    </p>
                    <p className={staffType === 'site' ? 'font-bold text-slate-800' : 'font-semibold text-slate-500'}>
                        Site hrs{' '}
                        <span className="font-semibold text-slate-600">· {hoursText(siteHours)}</span>
                    </p>
                    {payCountry && punchShift ? (
                        <p className="font-medium text-slate-500">{payCountry} time</p>
                    ) : null}
                </div>
                <p className="text-slate-400 text-[calc(10px*var(--erp-ui))] sm:text-xs mt-1 sm:mt-2 leading-relaxed">
                    If you forget to check out, the day is auto-marked as mispunched. Check out to
                    mark the day Present. After midnight it resets to 00:00:00.
                </p>
                <p className="text-[calc(11px*var(--erp-ui))] text-slate-400 tabular-nums mt-2">{dateKey}</p>
            </div>

            <div className="flex-1 flex flex-col items-center justify-center py-2 sm:py-3 gap-2 min-h-0">
                <div className="flex flex-col items-center justify-center">
                    <Clock
                        className={`w-5 h-5 mb-1 ${running ? 'text-[#EA3D2F]' : 'text-slate-300'}`}
                        strokeWidth={2}
                    />
                    <p
                        className={`text-xl sm:text-2xl lg:text-3xl font-black tabular-nums tracking-tight ${running ? 'text-slate-900' : 'text-slate-500'
                            }`}
                    >
                        {loading ? '--:--:--' : formatElapsed(elapsed)}
                    </p>
                    <p className="text-[calc(10px*var(--erp-ui))] font-bold uppercase tracking-wider text-slate-400 mt-1">
                        {statusLabel}
                    </p>
                </div>

                <div className="w-full space-y-1 text-center">
                    {timeIn ? (
                        <p className="text-xs sm:text-sm text-slate-600 tabular-nums">
                            <span className="text-slate-400 font-medium">In</span>{' '}
                            <span className="font-semibold">{formatClock(shownIn)}</span>
                            {timeOut ? (
                                <>
                                    <span className="text-slate-300 mx-1.5">·</span>
                                    <span className="text-slate-400 font-medium">Out</span>{' '}
                                    <NextDayCheckoutTime time={formatClock(shownOut)} nextDay={checkoutNextDay} />
                                </>
                            ) : (
                                <span className="text-amber-600 text-[calc(11px*var(--erp-ui))] ml-1.5 font-medium">
                                    · Check out required
                                </span>
                            )}
                        </p>
                    ) : attendanceSuspended ? (
                        <p className="text-xs font-semibold text-slate-600">Suspended account</p>
                    ) : null}
                    {contactLock ? (
                        <p className="text-[calc(11px*var(--erp-ui))] text-amber-600 px-1">{contactLock}</p>
                    ) : error ? (
                        <div className="space-y-1">
                            <p className="text-[calc(11px*var(--erp-ui))] text-red-500 px-1">{error}</p>
                            <button
                                type="button"
                                onClick={() => loadToday()}
                                className="text-[calc(11px*var(--erp-ui))] font-semibold text-sky-600 hover:text-sky-700 underline"
                            >
                                Retry
                            </button>
                        </div>
                    ) : null}
                </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
                <button
                    type="button"
                    disabled={attendanceSuspended || salaryLock.locked || Boolean(contactLock) || saving || loading || running}
                    onClick={() => setConfirmAction('in')}
                    className="flex-1 h-10 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0B7A3E] hover:bg-[#086433] !text-white text-xs sm:text-sm font-bold transition-transform duration-200 ease-out hover:-translate-y-0.5 active:scale-[0.97] disabled:opacity-55 disabled:cursor-not-allowed disabled:hover:bg-[#0B7A3E] disabled:hover:translate-y-0 disabled:!text-white"
                    title={attendanceSuspended ? 'Suspended account' : running ? `Checked in at ${formatClock(shownIn)}` : 'Check in'}
                >
                    {running ? (
                        <Check className="w-4 h-4 shrink-0 !text-white" strokeWidth={2.5} />
                    ) : (
                        <LogIn className="w-4 h-4 shrink-0 !text-white" />
                    )}
                    <span className="truncate !text-white">{checkInButtonLabel}</span>
                </button>
                <button
                    type="button"
                    disabled={attendanceSuspended || salaryLock.locked || Boolean(contactLock) || saving || loading || !checkedIn || checkedOut}
                    onClick={() => setConfirmAction('out')}
                    className="flex-1 h-10 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#B71C1C] hover:bg-[#9A1616] !text-white text-xs sm:text-sm font-bold transition-transform duration-200 ease-out hover:-translate-y-0.5 active:scale-[0.97] disabled:opacity-55 disabled:cursor-not-allowed disabled:hover:bg-[#B71C1C] disabled:hover:translate-y-0 disabled:!text-white"
                    title={
                        attendanceSuspended
                            ? 'Suspended account'
                            : checkedOut
                            ? `Checked out at ${formatClock(shownOut)}${checkoutNextDay ? ' (next day)' : ''}`
                            : checkedIn
                                ? 'Check out'
                                : 'Check in first'
                    }
                >
                    {checkedOut ? (
                        <Check className="w-4 h-4 shrink-0 !text-white" strokeWidth={2.5} />
                    ) : (
                        <LogOut className="w-4 h-4 shrink-0 !text-white" />
                    )}
                    <span className="truncate !text-white">{checkOutButtonLabel}</span>
                </button>
            </div>
            <DashboardSalaryEnrollLock {...salaryLock} />
            <ConfirmAlertDialog
                open={confirmAction != null}
                onOpenChange={(next) => {
                    if (!next && !saving) setConfirmAction(null);
                }}
                title={
                    confirmAction === 'out'
                        ? 'Are you sure to checkout?'
                        : 'Are you sure to check in?'
                }
                description={
                    confirmAction === 'out'
                        ? `You have ${formatElapsed(elapsed)} worked.`
                        : ''
                }
                confirmLabel="OK"
                cancelLabel="Cancel"
                destructive={confirmAction === 'out'}
                loading={saving}
                onConfirm={async () => {
                    const action = confirmAction;
                    if (action === 'out') await handleCheckOut();
                    else await handleCheckIn();
                    setConfirmAction(null);
                }}
            />
            <LocationTurnOnModal
                open={locationModalOpen}
                busy={locationBusy || saving}
                error={locationError}
                onTurnOn={handleTurnOnLocation}
                onClose={() => {
                    if (locationBusy) return;
                    setLocationModalOpen(false);
                }}
            />
        </motion.div>
    );
}
