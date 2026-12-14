'use client';

import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
    getRemainingIdleMs,
    IDLE_TIMEOUT_MS,
    isAuthenticated,
    performLogout,
    touchActivity,
} from '@/utils/authSession';
import { isPrivacyPolicyPath } from '@/utils/notFoundRedirect';

const IdleSessionContext = createContext({
    remainingMs: IDLE_TIMEOUT_MS,
    isIdleTrackingActive: false,
});

function throttle(fn, waitMs) {
    let lastRun = 0;
    return (...args) => {
        const now = Date.now();
        if (now - lastRun >= waitMs) {
            lastRun = now;
            fn(...args);
        }
    };
}

/** Session ticks must not re-render the page under this provider. */
const IdleSessionFrame = memo(function IdleSessionFrame({ children }) {
    return children;
});

export function IdleSessionProvider({ children }) {
    const pathname = usePathname();
    const [remainingMs, setRemainingMs] = useState(IDLE_TIMEOUT_MS);
    const logoutTriggeredRef = useRef(false);

    const isLoginRoute = pathname === '/login' || pathname?.startsWith('/login/');
    const isPolicyRoute = isPrivacyPolicyPath(pathname);
    const isIdleTrackingActive = isAuthenticated() && !isLoginRoute && !isPolicyRoute;

    const syncRemaining = useCallback(() => {
        setRemainingMs(getRemainingIdleMs());
    }, []);

    const recordActivity = useCallback(() => {
        if (!isAuthenticated() || isLoginRoute || isPolicyRoute) return;
        touchActivity();
        syncRemaining();
    }, [isLoginRoute, isPolicyRoute, syncRemaining]);

    useEffect(() => {
        logoutTriggeredRef.current = false;
    }, [pathname]);

    useEffect(() => {
        if (!isIdleTrackingActive) {
            setRemainingMs(IDLE_TIMEOUT_MS);
            return undefined;
        }

        touchActivity();
        syncRemaining();

        const throttledActivity = throttle(recordActivity, 1000);
        const activityEvents = [
            'mousemove',
            'mousedown',
            'keydown',
            'keyup',
            'scroll',
            'touchstart',
            'click',
            'wheel',
            'pointerdown',
        ];

        activityEvents.forEach((eventName) => {
            window.addEventListener(eventName, throttledActivity, { passive: true });
        });

        const handleVisibilityChange = () => {
            if (document.visibilityState !== 'visible') return;
            const remaining = getRemainingIdleMs();
            setRemainingMs(remaining);
            if (remaining <= 0 && !logoutTriggeredRef.current) {
                logoutTriggeredRef.current = true;
                performLogout({ reason: 'idle' });
            }
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);

        // Sync context every 15s when plenty of time left; every 1s in the last 10 minutes.
        // Logout still triggers as soon as remaining hits 0 on a tick.
        const tick = window.setInterval(() => {
            const remaining = getRemainingIdleMs();
            setRemainingMs((prev) => {
                const urgent = remaining <= 10 * 60 * 1000;
                if (!urgent && Math.abs(prev - remaining) < 14_000) return prev;
                return remaining;
            });

            if (remaining <= 0 && !logoutTriggeredRef.current) {
                logoutTriggeredRef.current = true;
                performLogout({ reason: 'idle' });
            }
        }, 1000);

        return () => {
            activityEvents.forEach((eventName) => {
                window.removeEventListener(eventName, throttledActivity);
            });
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.clearInterval(tick);
        };
    }, [isIdleTrackingActive, recordActivity, syncRemaining]);

    const value = useMemo(
        () => ({
            remainingMs,
            isIdleTrackingActive,
        }),
        [remainingMs, isIdleTrackingActive],
    );

    return (
        <IdleSessionContext.Provider value={value}>
            <IdleSessionFrame>{children}</IdleSessionFrame>
        </IdleSessionContext.Provider>
    );
}

export function useIdleSession() {
    return useContext(IdleSessionContext);
}
