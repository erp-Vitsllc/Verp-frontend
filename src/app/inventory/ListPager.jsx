'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import PageSizeSelect from './PageSizeSelect';

function pageNumbers(page, pages) {
    const values = new Set([1, page - 1, page, page + 1, pages].filter((value) => value >= 1 && value <= pages));
    return [...values].sort((left, right) => left - right);
}

export default function ListPager({
    from,
    to,
    total,
    noun = 'items',
    page,
    pages,
    pageSize,
    onPageChange,
    onPageSizeChange,
    disabled = false,
}) {
    return (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-500">
            <p>Showing {from} to {to} of {total} {noun}</p>
            <div className="flex flex-wrap items-center gap-3">
                <PageSizeSelect value={pageSize} onChange={onPageSizeChange} disabled={disabled} />
                <div className="flex items-center gap-1">
                    <button
                        type="button"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 disabled:opacity-40"
                        disabled={disabled || page <= 1}
                        onClick={() => onPageChange(page - 1)}
                        aria-label="Previous page"
                    >
                        <ChevronLeft className="h-4 w-4" />
                    </button>
                    {pageNumbers(page, pages).map((value, index, list) => (
                        <span key={value} className="flex items-center">
                            {index > 0 && value - list[index - 1] > 1 ? <span className="px-1">...</span> : null}
                            <button
                                type="button"
                                disabled={disabled}
                                onClick={() => onPageChange(value)}
                                className={`h-8 min-w-8 rounded-lg px-2 ${value === page ? 'bg-blue-600 font-semibold text-white' : 'text-slate-600 hover:bg-slate-100 disabled:opacity-40'}`}
                            >
                                {value}
                            </button>
                        </span>
                    ))}
                    <button
                        type="button"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 disabled:opacity-40"
                        disabled={disabled || page >= pages}
                        onClick={() => onPageChange(page + 1)}
                        aria-label="Next page"
                    >
                        <ChevronRight className="h-4 w-4" />
                    </button>
                </div>
            </div>
        </div>
    );
}
