/**
 * Handover Assign — Workflow Tracker layout config.
 * Edit values here to tune the outer card and inner timeline spacing.
 */

export const VEHICLE_HANDOVER_ASSIGN_WORKFLOW_TRACKER_CONFIG = {
    /** Outer white card wrapper */
    card: {
        stretchFullHeight: false,
        paddingClass: 'p-5',
        roundedClass: 'rounded-2xl',
        borderClass: 'border border-gray-100',
        backgroundClass: 'bg-white shadow-sm',
    },

    /** Timeline header + step list */
    timeline: {
        title: 'Handover Workflow History',
        subtitle: 'All status, stages, dates, and user who performed task',
        emptyMessage: 'No workflow history available yet.',
        size: 'large',
        /** Compact steps — do not stretch to fill sidebar height */
        verticalSpread: false,
        accessoriesSideVerticalSpread: false,
    },

    /** Step row sizing */
    steps: {
        minHeightPx: 64,
        gapBottomClass: 'pb-7',
        paddingLeftClass: 'pl-12',
        spreadMinHeightPx: 72,
    },

    /** Full-height spread mode */
    spread: {
        trailingLine: false,
        listPaddingYClass: 'py-3',
    },

    header: {
        paddingBottomClass: 'pb-2',
        marginBottomClass: 'mb-3',
    },

    list: {
        paddingYClass: 'py-2',
        marginLeftClass: 'ml-2',
    },

    text: {
        labelGapClass: 'gap-2',
        leadingClass: 'leading-snug',
        actorMarginTopClass: 'mt-0.5',
        dateMarginTopClass: 'mt-0',
    },

    connector: {
        topClass: 'top-8',
        leftClass: 'left-[16px]',
        widthClass: 'w-1',
    },

    /** Detail pages — service cards on the left, a wider history column on the right. */
    page: {
        rowClassName: 'grid w-full grid-cols-1 items-start gap-6 lg:grid-cols-5',
        mainColumnClassName: 'flex w-full min-w-0 flex-col gap-6 lg:col-span-3',
        sideColumnClassName:
            'flex w-full min-w-0 flex-col gap-6 lg:col-span-2 lg:sticky lg:top-6 h-fit self-start',
        columnClassName: 'w-full min-w-0 self-start lg:col-span-2 h-fit',
        panelClassName: 'w-full h-fit',
    },

    /** Service pages — large form column, narrower history column. */
    servicePage: {
        rowClassName:
            'grid w-full grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(240px,3fr)]',
        mainColumnClassName: 'flex w-full min-w-0 flex-col gap-4',
        sideColumnClassName:
            'flex w-full min-w-0 flex-col gap-4 lg:sticky lg:top-6 h-fit self-start',
        columnClassName: 'w-full min-w-0 self-start h-fit',
        panelClassName: 'w-full h-fit',
    },
};
