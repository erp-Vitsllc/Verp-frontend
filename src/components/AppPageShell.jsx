'use client';

import Sidebar from '@/components/Sidebar';
import Navbar from '@/components/Navbar';

/** Standard authenticated layout: sidebar + navbar + scrollable main area. */
export default function AppPageShell({ children }) {
    return (
        <div className="flex h-screen min-h-0 w-full max-w-full bg-[#F8FAFC] font-sans text-slate-800">
            <Sidebar />
            <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                <Navbar />
                <div className="scrollbar-hide w-full min-w-0 flex-1 overflow-x-hidden overflow-y-auto p-3 sm:p-6 lg:p-10">
                    {children}
                </div>
            </div>
        </div>
    );
}
