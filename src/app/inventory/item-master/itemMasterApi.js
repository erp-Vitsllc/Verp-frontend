import axiosInstance from '@/utils/axios';

const base = '/Inventory';

function dataOf(response) {
    return response.data;
}

export function apiMessage(error, fallback) {
    return error?.response?.data?.message || error?.message || fallback;
}

const listImages = (path) => (ids) => axiosInstance
    .get(`${base}/${path}/images`, { params: { ids: ids.join(',') } })
    .then(dataOf);

export const listCategories = (params) => axiosInstance.get(`${base}/categories`, { params: params || undefined }).then(dataOf);
export const listCategoryImages = listImages('categories');
export const createCategory = (payload) => axiosInstance.post(`${base}/categories`, payload).then(dataOf);
export const updateCategory = (id, payload) => axiosInstance.put(`${base}/categories/${id}`, payload).then(dataOf);
export const deleteCategory = (id) => axiosInstance.delete(`${base}/categories/${id}`).then(dataOf);
export const decideCategory = (id, body) => axiosInstance.post(`${base}/categories/${id}/decision`, body).then(dataOf);

export const listSubcategoryImages = listImages('subcategories');
export const listSubcategories = (categoryId) => {
    const params = categoryId && typeof categoryId === 'object'
        ? categoryId
        : (categoryId ? { categoryId } : {});
    return axiosInstance.get(`${base}/subcategories`, { params }).then(dataOf);
};
export const createSubcategory = (payload) => axiosInstance.post(`${base}/subcategories`, payload).then(dataOf);
export const updateSubcategory = (id, payload) => axiosInstance.put(`${base}/subcategories/${id}`, payload).then(dataOf);
export const deleteSubcategory = (id) => axiosInstance.delete(`${base}/subcategories/${id}`).then(dataOf);
export const decideSubcategory = (id, body) => axiosInstance.post(`${base}/subcategories/${id}/decision`, body).then(dataOf);

export const listItemOptions = (subcategoryId) => axiosInstance
    .get(`${base}/item-options`, { params: subcategoryId ? { subcategoryId } : {} })
    .then(dataOf);
export const createItemOption = (payload) => axiosInstance.post(`${base}/item-options`, payload).then(dataOf);

export const listBrands = (params) => axiosInstance.get(`${base}/brands`, { params: params || undefined }).then(dataOf);
export const listBrandImages = listImages('brands');
export const createBrand = (payload) => axiosInstance.post(`${base}/brands`, payload).then(dataOf);
export const updateBrand = (id, payload) => axiosInstance.put(`${base}/brands/${id}`, payload).then(dataOf);
export const deleteBrand = (id) => axiosInstance.delete(`${base}/brands/${id}`).then(dataOf);
export const decideBrand = (id, body) => axiosInstance.post(`${base}/brands/${id}/decision`, body).then(dataOf);

export const listItems = (params) => axiosInstance.get(`${base}/items`, { params }).then(dataOf);
export const getInventoryDashboard = (params) => axiosInstance.get(`${base}/dashboard`, { params, skipToast: true }).then(dataOf);
export const getItem = (id) => axiosInstance.get(`${base}/items/${id}`).then(dataOf);
export const listItemPurchaseHistory = (id) => axiosInstance.get(`${base}/items/${id}/purchase-history`).then(dataOf);
export const listItemDeliveryHistory = (id) => axiosInstance.get(`${base}/items/${id}/delivery-history`).then(dataOf);
export const listItemDocuments = (id) => axiosInstance.get(`${base}/items/${id}/documents`).then(dataOf);
export const createItem = (payload) => axiosInstance.post(`${base}/items`, payload).then(dataOf);
export const updateItem = (id, payload) => axiosInstance.put(`${base}/items/${id}`, payload).then(dataOf);
export const deleteItem = (id) => axiosInstance.delete(`${base}/items/${id}`).then(dataOf);
export const decideItem = (id, body) => axiosInstance.post(`${base}/items/${id}/decision`, body).then(dataOf);
export const listStockOptions = () => axiosInstance.get(`${base}/items/stock-options`).then(dataOf);
export const createPendingItem = (payload) => axiosInstance.post(`${base}/items/pending`, payload).then(dataOf);
export const addItemStock = (id, payload) => axiosInstance.post(`${base}/items/${id}/stock`, payload).then(dataOf);
export const listStockEntries = (status) => axiosInstance.get(`${base}/stock-entries`, { params: { status } }).then(dataOf);
export const getStockEntry = (id) => axiosInstance.get(`${base}/stock-entries/${id}`).then(dataOf);
export const saveStockEntry = (payload) => axiosInstance.post(`${base}/stock-entries`, payload).then(dataOf);
export const getStockApprovalContext = () => axiosInstance.get(`${base}/stock-entries/approval-context`).then(dataOf);
export const listBoqNewItems = () => axiosInstance.get(`${base}/boq-new-items`, { skipToast: true }).then(dataOf);
export const decideBoqNewItem = (payload) => axiosInstance.post(`${base}/boq-new-items/decide`, payload).then(dataOf);
export const approveStockEntry = (id) => axiosInstance.post(`${base}/stock-entries/${id}/approve`).then(dataOf);
export const rejectStockEntry = (id) => axiosInstance.post(`${base}/stock-entries/${id}/reject`).then(dataOf);

export function readImageFile(file, { required = false } = {}) {
    if (!file) {
        if (required) return Promise.reject(new Error('Image is required.'));
        return Promise.resolve(null);
    }
    if (!file.type.startsWith('image/')) {
        return Promise.reject(new Error('Choose an image file.'));
    }
    if (file.size > 1_500_000) {
        return Promise.reject(new Error('Image must be under 1.5 MB.'));
    }
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve({ data: String(reader.result || ''), name: file.name });
        reader.onerror = () => reject(new Error('Could not read the image.'));
        reader.readAsDataURL(file);
    });
}

export function buildItemDescription({ brandName, subcategoryName, itemName, modelNumber, manufacturerPartNumber }) {
    return [brandName, subcategoryName, itemName, modelNumber, manufacturerPartNumber]
        .map((part) => String(part || '').trim())
        .filter(Boolean)
        .join(' ');
}
