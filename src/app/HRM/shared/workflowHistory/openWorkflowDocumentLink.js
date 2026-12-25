import axiosInstance from '@/utils/axios';
import { openAttachmentInNewTab } from '@/utils/attachmentPreview';

/**
 * Open workflow history PDFs through the API (avoids expired Wasabi presigned URLs).
 */
export async function openWorkflowDocumentLink(link, { entityKind, entityRouteId } = {}) {
    if (!link) return;

    const { publicId, source, url, label } = link;
    const name = label || 'Document';

    try {
        if (publicId) {
            await openAttachmentInNewTab(publicId, { name });
            return;
        }

        if (entityKind === 'fine' && entityRouteId) {
            const response = await axiosInstance.get(
                `/Fine/${encodeURIComponent(entityRouteId)}/approved-report-pdf`,
                { responseType: 'blob' },
            );
            const blob = response.data instanceof Blob
                ? response.data
                : new Blob([response.data], { type: 'application/pdf' });
            const dataUrl = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsDataURL(blob);
            });
            await openAttachmentInNewTab(
                { data: dataUrl, name, mimeType: 'application/pdf' },
                { name },
            );
            return;
        }

        if (entityKind === 'loan' && entityRouteId) {
            const response = await axiosInstance.get(
                `/Employee/loans/${encodeURIComponent(entityRouteId)}/acknowledgment-pdf`,
                { responseType: 'blob' },
            );
            const blob = response.data instanceof Blob
                ? response.data
                : new Blob([response.data], { type: 'application/pdf' });
            const dataUrl = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsDataURL(blob);
            });
            await openAttachmentInNewTab(
                { data: dataUrl, name, mimeType: 'application/pdf' },
                { name },
            );
            return;
        }

        if (url) {
            await openAttachmentInNewTab(url, { name });
            return;
        }

        if (source === 'asset-loss-report' || source === 'approved-form' || source === 'acknowledgment') {
            throw new Error('Document reference missing');
        }
    } catch (error) {
        console.error('[openWorkflowDocumentLink]', error);
        if (url) {
            await openAttachmentInNewTab(url, { name });
        }
    }
}
