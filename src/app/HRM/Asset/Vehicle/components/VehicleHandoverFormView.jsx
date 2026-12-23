'use client';

import React, { useMemo } from 'react';
import { buildVehicleHandoverFormData } from '../utils/vehicleHandoverFormViewData';
import { buildBodyConditionDisplayViews } from '../utils/vehicleHandoverBodyCondition';
import { PdfRoot } from './VehicleHandoverPdfParts';
import VehicleHandoverPdfPageFrame, { VehicleHandoverPdfPageStyles } from './VehicleHandoverPdfPageFrame';
import {
    VehicleHandoverCompactPage1,
    VehicleHandoverCompactPage2,
} from './VehicleHandoverCompactPdf';

const VehicleHandoverFormView = React.forwardRef(function VehicleHandoverFormView(
    { historyEntry, vehicle, isPrint = false },
    ref,
) {
    const formData = useMemo(
        () => buildVehicleHandoverFormData(historyEntry, vehicle),
        [historyEntry, vehicle],
    );
    const bodyViews = useMemo(
        () => buildBodyConditionDisplayViews(historyEntry),
        [historyEntry],
    );

    if (!formData) return null;

    const { headerTable, accessories, officeUse, receiver, additionalInfo } = formData;
    const containerClass = isPrint
        ? 'flex flex-col items-center gap-0'
        : 'mx-auto flex w-fit max-w-full flex-col items-center gap-3 py-1';

    return (
        <PdfRoot
            ref={ref}
            id="vehicle-handover-form-view"
            className={containerClass}
            data-pdf-pagination-ready="true"
        >
            <VehicleHandoverPdfPageStyles />
            <style jsx>{`
                @media print {
                    div {
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                    }
                }
            `}</style>

            <VehicleHandoverPdfPageFrame branded>
                <VehicleHandoverCompactPage1 headerTable={headerTable} accessories={accessories} />
            </VehicleHandoverPdfPageFrame>

            <VehicleHandoverPdfPageFrame branded isLast>
                <VehicleHandoverCompactPage2
                    headerTable={headerTable}
                    bodyViews={bodyViews}
                    additionalInfo={additionalInfo}
                    receiver={receiver}
                    officeUse={officeUse}
                />
            </VehicleHandoverPdfPageFrame>
        </PdfRoot>
    );
});

VehicleHandoverFormView.displayName = 'VehicleHandoverFormView';

export default VehicleHandoverFormView;
