'use client';

import Image from 'next/image';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import EmployeeHeroCardBackground from './EmployeeHeroCardBackground';

const AUTO_ADVANCE_MS = 5000;

export default function EmploymentSummary({ statusItems, getStatusColor, activeTab }) {
    const [pageIndex, setPageIndex] = useState(0);
    const [hovered, setHovered] = useState(false);
    const [pageVisible, setPageVisible] = useState(true);

    const pointsPerPage = activeTab === 'salary' ? 6 : 5;
    const pages = useMemo(() => {
        const items = Array.isArray(statusItems) ? statusItems : [];
        if (items.length === 0) return [];
        const out = [];
        for (let i = 0; i < items.length; i += pointsPerPage) {
            out.push(items.slice(i, i + pointsPerPage));
        }
        return out;
    }, [statusItems, pointsPerPage]);

    const hasMultiplePages = pages.length > 1;

    useEffect(() => {
        setPageIndex(0);
    }, [activeTab]);

    useEffect(() => {
        if (pages.length === 0) {
            setPageIndex(0);
            return;
        }
        setPageIndex((prev) => Math.min(prev, pages.length - 1));
    }, [pages.length]);

    const goToPreviousPage = useCallback(() => {
        if (pages.length <= 1) return;
        setPageIndex((prev) => (prev - 1 + pages.length) % pages.length);
    }, [pages.length]);

    const goToNextPage = useCallback(() => {
        if (pages.length <= 1) return;
        setPageIndex((prev) => (prev + 1) % pages.length);
    }, [pages.length]);

    useEffect(() => {
        if (hovered || !hasMultiplePages) return;
        const timer = setInterval(() => {
            setPageIndex((prev) => (prev + 1) % pages.length);
        }, AUTO_ADVANCE_MS);
        return () => clearInterval(timer);
    }, [hovered, hasMultiplePages, pages.length]);

    useEffect(() => {
        if (!hasMultiplePages) return;
        setPageVisible(false);
        const t = setTimeout(() => setPageVisible(true), 40);
        return () => clearTimeout(t);
    }, [pageIndex, hasMultiplePages]);

    const navButtonClass =
        'inline-flex size-[clamp(1.65rem,7cqw,2.25rem)] items-center justify-center rounded-full border border-white/30 bg-white/10 text-white transition-colors hover:bg-white/25 hover:border-white/50 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-white/10';

    return (
        <div className="@container relative flex h-full min-h-0 flex-col overflow-hidden rounded-2xl text-white shadow-md">
            <EmployeeHeroCardBackground />

            <div
                className="relative z-10 flex min-h-0 flex-1 flex-col p-[clamp(0.7rem,3.2cqw,1.25rem)]"
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
            >
                <h2 className="mb-[clamp(0.25rem,1.2cqw,0.5rem)] wrap-normal text-[clamp(1rem,4.2cqw,1.5rem)] font-semibold leading-tight text-white drop-shadow-sm">
                    {activeTab === 'salary' ? 'Salary Summary' : 'Employment Summary'}
                </h2>
                <div className="flex min-h-0 flex-1 items-center gap-[clamp(0.35rem,2cqw,1rem)]">
                    <div className={`relative shrink-0 self-center ${activeTab === 'salary' ? 'h-[clamp(4.25rem,20cqw,7.5rem)] w-[clamp(4.5rem,22cqw,8.75rem)]' : 'h-[clamp(3.5rem,16cqw,7.5rem)] w-[clamp(2.5rem,12cqw,5.5rem)]'}`}>
                        <Image
                            src={activeTab === 'salary' ? '/assets/employee/salary-icon.png' : '/assets/employee/tie-img.png'}
                            alt="Employment Summary"
                            fill
                            className="object-contain object-left"
                            loading="lazy"
                            sizes={activeTab === 'salary' ? '140px' : '90px'}
                            quality={85}
                        />
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col justify-center">
                        <div
                            className={`space-y-[clamp(0.2rem,1cqw,0.375rem)] transition-all duration-500 ease-in-out ${
                                pageVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
                            }`}
                        >
                            {pages.length > 0 ? (
                                (pages[pageIndex] || []).map((item, index) => (
                                    <div key={`${item.text}-${index}`} className="flex min-w-0 items-start gap-[clamp(0.3rem,1.2cqw,0.5rem)]">
                                        <div
                                            className={`mt-[0.35em] h-[clamp(0.35rem,1.4cqw,0.5rem)] w-[clamp(0.7rem,2.6cqw,1rem)] shrink-0 rounded-full ${
                                                item.color || (getStatusColor ? getStatusColor(item.type) : 'bg-gray-400')
                                            }`}
                                        />
                                        <p className="min-w-0 wrap-normal text-[clamp(11px,2.7cqw,14px)] leading-snug text-white">{item.text}</p>
                                    </div>
                                ))
                            ) : (
                                <div className="flex items-center gap-3">
                                    <div className="h-2 w-5 rounded-full bg-white/20" />
                                    <p className="wrap-normal text-[clamp(12px,2.8cqw,14px)] text-white/70">No summary items</p>
                                </div>
                            )}
                        </div>

                        {hasMultiplePages ? (
                            <div className="mt-[clamp(0.35rem,1.5cqw,0.75rem)] flex items-center justify-center gap-2">
                                {pages.map((_, idx) => (
                                    <button
                                        key={`summary-dot-${idx}`}
                                        type="button"
                                        onClick={() => setPageIndex(idx)}
                                        aria-label={`Go to summary page ${idx + 1}`}
                                        className={`h-1.5 w-1.5 rounded-full transition-all duration-300 ${
                                            idx === pageIndex ? 'scale-125 bg-white' : 'bg-white/35 hover:bg-white/60'
                                        }`}
                                    />
                                ))}
                            </div>
                        ) : null}
                    </div>

                    {hasMultiplePages ? (
                        <div className="flex shrink-0 flex-col items-center justify-center gap-[clamp(0.25rem,1cqw,0.5rem)] self-center">
                            <button
                                type="button"
                                onClick={goToPreviousPage}
                                aria-label="Previous summary page"
                                className={navButtonClass}
                            >
                                <ChevronLeft className="size-[clamp(14px,3.2cqw,18px)]" />
                            </button>
                            <span className="wrap-normal text-[clamp(9px,2.2cqw,11px)] font-semibold uppercase tracking-wide text-white/80">
                                {pageIndex + 1} / {pages.length}
                            </span>
                            <button
                                type="button"
                                onClick={goToNextPage}
                                aria-label="Next summary page"
                                className={navButtonClass}
                            >
                                <ChevronRight className="size-[clamp(14px,3.2cqw,18px)]" />
                            </button>
                        </div>
                    ) : null}
                </div>
            </div>
        </div>
    );
};
