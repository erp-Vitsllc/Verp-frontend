import axios from 'axios';
import { toast } from '@/hooks/use-toast';
import { clearAuthSession } from '@/utils/authSession';
import { registerActionGuardInterceptors } from '@/utils/actionRequestGuard';
import {
    isPrivacyPolicyPath,
    redirectToNotFound,
    shouldApiErrorRedirectToNotFound,
} from '@/utils/notFoundRedirect';
import { getWebDeviceId, peekWebPublicIp, refreshWebPublicIp } from '@/utils/webLoginDevice';

const DEFAULT_API_URL = 'http://localhost:5000/api';
const CONFIGURED_API_URL = process.env.NEXT_PUBLIC_API_URL || DEFAULT_API_URL;

/** When the UI is opened via LAN IP, `localhost` in the API URL points at the wrong machine. */
export function resolveClientApiBaseUrl() {
    if (typeof window === 'undefined') return CONFIGURED_API_URL;
    try {
        const configured = new URL(CONFIGURED_API_URL);
        const pageHost = window.location.hostname;
        const isLoopbackHost = (host) =>
            host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
        const isLocalPage = isLoopbackHost(pageHost);
        const configuredIsLocalhost = isLoopbackHost(configured.hostname);
        if (!isLocalPage && configuredIsLocalhost) {
            return `${window.location.protocol}//${pageHost}:${configured.port || '5000'}/api`;
        }
    } catch {
        /* use configured */
    }
    return CONFIGURED_API_URL;
}

let apiOriginForErrors = 'http://localhost:5000';
try {
    apiOriginForErrors = new URL(CONFIGURED_API_URL).origin;
} catch {
    /* keep default */
}

const axiosInstance = axios.create({
    baseURL: CONFIGURED_API_URL,
    headers: {
        'Content-Type': 'application/json',
    },
    timeout: 90000, // 90 seconds timeout (increased for large file uploads)
});

/** Prevent duplicate session-expired toasts/redirects when many requests fail at once. */
let sessionExpiryHandled = false;

/** Pause sidebar badge polling after auth failure or backend unreachable (stops request storms). */
let sidebarAuthBlocked = false;
let sidebarPollingPausedUntil = 0;

export function resetSessionExpiryHandled() {
    sessionExpiryHandled = false;
}

export function resetSidebarPollingState() {
    sidebarAuthBlocked = false;
    sidebarPollingPausedUntil = 0;
}

export function blockSidebarPollingForAuth() {
    sidebarAuthBlocked = true;
}

export function pauseSidebarPolling(ms = 30000) {
    sidebarPollingPausedUntil = Date.now() + ms;
}

export function shouldSkipSidebarPolling() {
    if (typeof window === 'undefined') return true;
    if (!localStorage.getItem('token')) return true;
    if (sidebarAuthBlocked) return true;
    if (Date.now() < sidebarPollingPausedUntil) return true;
    return false;
}

export function isSessionAuthError(error) {
    const status = error?.response?.status ?? error?.originalError?.response?.status;
    if (status === 401) return true;
    if (error?.silent && error?.isAuthError) return true;
    const msg = String(error?.message || '').toLowerCase();
    return msg.includes('token expired') || msg.includes('not authorized');
}

// Request interceptor
axiosInstance.interceptors.request.use(
    async (config) => {
        if (typeof window !== 'undefined') {
            config.baseURL = resolveClientApiBaseUrl();
            try {
                apiOriginForErrors = new URL(config.baseURL).origin;
            } catch {
                /* keep previous */
            }
        }

        const requestUrl = (config?.url || '').toString().toLowerCase();
        const isAuthEndpoint =
            requestUrl.endsWith('/login') ||
            requestUrl.includes('/login?') ||
            requestUrl.includes('/api/login');

        // For file uploads (FormData), don't set Content-Type header
        // Let the browser set it automatically with the correct boundary
        if (config.data instanceof FormData) {
            delete config.headers['Content-Type'];
        }

        // Add authorization token from localStorage if available
        if (typeof window !== 'undefined' && !isAuthEndpoint) {
            const token = localStorage.getItem('token');
            if (token) {
                config.headers.Authorization = `Bearer ${token}`;
            }
            const deviceId = getWebDeviceId();
            if (deviceId) {
                config.headers['x-verp-device-id'] = deviceId;
            }
            // Do not hold the page request on the public-IP lookup. Login still waits for it.
            const publicIp = peekWebPublicIp();
            if (publicIp) {
                config.headers['x-verp-public-ip'] = publicIp;
            }
            void refreshWebPublicIp();
        }

        // Preserve custom config flags (like skipToast) for response interceptor
        // These will be available in error.config in the response interceptor
        return config;
    },
    (error) => {
        return Promise.reject(error);
    }
);

// Response interceptor
axiosInstance.interceptors.response.use(
    (response) => {
        return response;
    },
    (error) => {
        // AbortController / effect cleanup — not a real failure; skip logs & toasts
        const isCanceled =
            error?.code === 'ERR_CANCELED' ||
            error?.name === 'CanceledError' ||
            error?.name === 'AbortError';
        if (isCanceled) {
            return Promise.reject(error);
        }

        // Check if this is a silent error (permission check)
        const requestUrl = error.config?.url || '';
        const isUnassignedAssetsCheck = requestUrl.includes('/AssetItem/unassigned/controller/') ||
            requestUrl.includes('unassigned/controller');
        const isSilentError = error.config?.skipToast || isUnassignedAssetsCheck;
        const isEmployeeProfileFetch =
            /\/Employee\/[^/]+$/.test(requestUrl) &&
            !requestUrl.includes('/Employee/dashboard') &&
            !requestUrl.includes('/Employee/upload') &&
            !requestUrl.includes('/Employee/reportee');

        const status = error.response?.status;
        const isNetworkError = !error.response && Boolean(error.request);
        if (error.response && status === 404) {
            if (!isEmployeeProfileFetch) {
                console.warn('Axios 404 (Not Found):', requestUrl);
            }
        } else if (!isSilentError && !isNetworkError && status !== 401 && !(status >= 400 && status < 500)) {
            console.error('Axios Error:', error);
        } else if (!isSilentError && !isNetworkError && status >= 400 && status < 500) {
            console.warn('Axios client error:', requestUrl, error.response?.data?.message || status);
        }
        if (error.response) {
            // Server responded with error status
            const errorData = error.response.data || {};

            // Handle 401 Unauthorized - token expired or invalid
            if (error.response.status === 401) {
                const errorMessage = errorData.message || 'Session expired';
                const isLoginRequest =
                    requestUrl.toLowerCase().endsWith('/login') ||
                    requestUrl.toLowerCase().includes('/login?') ||
                    requestUrl.toLowerCase().includes('/api/login');
                const isTokenExpired =
                    !isLoginRequest &&
                    (errorMessage.toLowerCase().includes('token expired') ||
                        errorMessage.toLowerCase().includes('expired'));
                const isDeviceSignedOut = errorData.code === 'SESSION_TERMINATED';

                const skipSessionExpiry = Boolean(error.config?.skipSessionExpiry);
                if (
                    !isLoginRequest &&
                    !skipSessionExpiry &&
                    typeof window !== 'undefined' &&
                    !sessionExpiryHandled
                ) {
                    sessionExpiryHandled = true;
                    blockSidebarPollingForAuth();

                    if (isDeviceSignedOut) {
                        toast({
                            title: 'Signed out',
                            description: 'This device was removed from Active Session. Sign in again.',
                            variant: 'destructive',
                        });
                    } else if (isTokenExpired) {
                        toast({
                            title: 'Session Expired',
                            description: 'Your session has expired. Please sign in again.',
                            variant: 'destructive',
                        });
                    }

                    clearAuthSession();

                    // The privacy policy stays on this page even if a stored token is missing or invalid.
                    if (window.location.pathname !== '/login' && !isPrivacyPolicyPath(window.location.pathname)) {
                        setTimeout(() => {
                            const currentPath = window.location.pathname;
                            window.location.href = `/login?redirectTo=${encodeURIComponent(currentPath)}`;
                        }, isTokenExpired ? 1500 : 0);
                    }
                }

                return Promise.reject({
                    message: errorMessage,
                    ...errorData,
                    response: error.response,
                    config: error.config,
                    originalError: error,
                    silent: !isLoginRequest,
                    isAuthError: !isLoginRequest,
                });
            }

            const willRedirectToNotFound = shouldApiErrorRedirectToNotFound(error);

            // Handle 403 Forbidden - permission denied
            if (error.response.status === 403) {
                const errorMessage = errorData.message || 'Access denied. You don\'t have permission to perform this action.';

                // Skip toast if skipToast flag is set in request config (for permission checks)
                const skipToast = error.config?.skipToast || false;

                // Also skip toast for unassigned assets check (it's just a permission check)
                const requestUrl = error.config?.url || '';
                const isUnassignedAssetsCheck = requestUrl.includes('/AssetItem/unassigned/controller/') ||
                    requestUrl.includes('unassigned/controller');

                // Show toast only when staying on the page (not redirecting to 404)
                if (
                    !skipToast &&
                    !isUnassignedAssetsCheck &&
                    !willRedirectToNotFound &&
                    typeof window !== 'undefined'
                ) {
                    toast({
                        title: "Access Denied",
                        description: errorMessage,
                        variant: "destructive",
                    });
                }

                // Skip console logging for unassigned assets check (it's expected for non-controllers)
                if (isUnassignedAssetsCheck || skipToast) {
                    // Silently handle - don't log to console, don't show toast
                    return Promise.reject({
                        message: errorMessage,
                        ...errorData,
                        response: error.response,
                        originalError: error,
                        silent: true // Flag to indicate this is a silent error
                    });
                }
            }

            // Preserve the original error message from backend
            const errorMessage = errorData.message || `Server error: ${error.response.status}`;
            // Perform logging based on status
            if (error.response.status === 404) {
                // For 404, we already warned above. No need for detailed noise.
            } else if (error.response.status === 403) {
                // Check if this is a silent permission check
                const requestUrl = error.config?.url || '';
                const isSilent403 = error.config?.skipToast ||
                    requestUrl.includes('/AssetItem/unassigned/controller/') ||
                    requestUrl.includes('unassigned/controller');
                if (!isSilent403) {
                    // Only log non-silent 403 errors
                    console.error('Backend error response:', errorData);
                    console.error('Backend error message:', errorMessage);
                }
            } else if (error.response.status === 401) {
                // Session missing or invalid; storage clear + redirect already applied above.
            } else if (error.response.status === 429) {
                // Align with commonLimiter window — stop badge polls from burning the IP bucket further.
                pauseSidebarPolling(2 * 60 * 1000);
                // Background polls (sidebar, etc.) — avoid console spam when rate-limited.
            } else if (error.config?.skipToast) {
                // Background permission / meta checks — caller handles failure.
            } else {
                console.error('Backend error response:', errorData);
                console.error('Backend error message:', errorMessage);
                if (error.config?.url) {
                    console.error('Failed request:', error.config.method?.toUpperCase(), error.config.url);
                }
            }

            const rejection = {
                message: errorMessage,
                ...errorData,
                response: error.response,
                originalError: error,
            };
            if (willRedirectToNotFound) {
                redirectToNotFound();
                return Promise.reject({
                    ...rejection,
                    silent: true,
                    redirectedToNotFound: true,
                });
            }
            const method = String(error.config?.method || 'get').toLowerCase();
            if (
                !isSilentError &&
                typeof window !== 'undefined' &&
                method !== 'get' &&
                method !== 'head' &&
                error.response.status >= 500
            ) {
                toast({
                    title: 'Request failed',
                    description: errorMessage,
                    variant: 'destructive',
                });
            }
            return Promise.reject(rejection);
        } else if (error.request) {

            if (error.code === 'ECONNABORTED' || error.message?.includes('timeout')) {
                const timeoutRejection = {
                    message: 'Request timed out. The server may be slow or the database connection may be hanging. Please check server logs and database connectivity.',
                    code: 'TIMEOUT',
                    request: error.request,
                };
                if (!isSilentError && typeof window !== 'undefined') {
                    pauseSidebarPolling(30000);
                    toast({
                        title: 'Request timed out',
                        description: timeoutRejection.message,
                        variant: 'destructive',
                    });
                }
                return Promise.reject(timeoutRejection);
            }

            const networkRejection = {
                message: `No response from server. Please check if the backend is running (${apiOriginForErrors}) and the database is connected.`,
                request: error.request,
            };
            if (!isSilentError && typeof window !== 'undefined') {
                pauseSidebarPolling(30000);
                toast({
                    title: 'Connection problem',
                    description: networkRejection.message,
                    variant: 'destructive',
                });
            }
            return Promise.reject(networkRejection);
        } else {
            // Something else happened
            return Promise.reject({ message: error.message || 'An error occurred' });
        }
    }
);

export default axiosInstance;

registerActionGuardInterceptors(axiosInstance);

