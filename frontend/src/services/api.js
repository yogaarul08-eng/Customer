import axios from 'axios';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '';
const TOKEN_KEY = 'c360_access_token';

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export const httpClient = axios.create({
  baseURL: API_BASE,
  timeout: 120000,
});

httpClient.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

httpClient.interceptors.response.use(
  (response) => response.data,
  (error) => {
    const detail =
      error?.response?.data?.detail ||
      error?.response?.data?.message ||
      error?.message ||
      'Request failed';
    const wrapped = new Error(typeof detail === 'string' ? detail : JSON.stringify(detail));
    wrapped.status = error?.response?.status;
    return Promise.reject(wrapped);
  }
);

async function downloadBlob(url, filename) {
  const token = getStoredToken();
  const res = await axios.get(`${API_BASE}${url}`, {
    responseType: 'blob',
    timeout: 120000,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const blobUrl = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(blobUrl);
}

export const api = {
  health: () => httpClient.get('/api/health'),

  auth: {
    register: (payload) => httpClient.post('/api/auth/register', payload),
    login: (payload) => httpClient.post('/api/auth/login', payload),
    me: () => httpClient.get('/api/auth/me'),
  },

  datasets: {
    list: () => httpClient.get('/api/datasets'),
    get: (id) => httpClient.get(`/api/datasets/${id}`),
    upload: (formData) =>
      httpClient.post('/api/datasets/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      }),
    loadSample: (sampleKey) =>
      httpClient.post('/api/datasets/load-sample', { sample_key: sampleKey }),
    preview: (id, { limit = 25, cleaned = false } = {}) =>
      httpClient.get(`/api/datasets/${id}/preview`, { params: { limit, cleaned } }),
    clean: (id, payload) => httpClient.post(`/api/datasets/${id}/clean`, payload),
    updateSchema: (id, payload) => httpClient.patch(`/api/datasets/${id}/schema`, payload),
    remove: (id) => httpClient.delete(`/api/datasets/${id}`),
  },

  ml: {
    train: (datasetId, payload) => httpClient.post(`/api/ml/datasets/${datasetId}/train`, payload),
    listModels: (datasetId, includeHistory = false) =>
      httpClient.get(`/api/ml/datasets/${datasetId}/models`, {
        params: { include_history: includeHistory },
      }),
    segment: (datasetId, payload) =>
      httpClient.post(`/api/ml/datasets/${datasetId}/segment`, payload),
    getSegments: (datasetId) => httpClient.get(`/api/ml/datasets/${datasetId}/segments`),
    getDrift: (datasetId, compareDatasetId) =>
      httpClient.get(`/api/ml/datasets/${datasetId}/drift`, {
        params: compareDatasetId ? { compare_dataset_id: compareDatasetId } : {},
      }),
    getMonitoring: (datasetId, compareDatasetId) =>
      httpClient.get(`/api/ml/datasets/${datasetId}/monitoring`, {
        params: compareDatasetId ? { compare_dataset_id: compareDatasetId } : {},
      }),
  },

  predictions: {
    runBatch: (datasetId, modelRunId = null, riskThresholds = null) =>
      httpClient.post(`/api/predictions/datasets/${datasetId}/batch`, {
        model_run_id: modelRunId,
        risk_thresholds: riskThresholds,
      }),
    runSingle: (payload) => httpClient.post('/api/predictions/single', payload),
    list: (datasetId, { riskTier = 'All', search = '', limit = 50, offset = 0 } = {}) =>
      httpClient.get(`/api/predictions/datasets/${datasetId}`, {
        params: {
          risk_tier: riskTier,
          limit,
          offset,
          ...(search.trim() ? { search: search.trim() } : {}),
        },
      }),
    getDetail: (predictionId) => httpClient.get(`/api/predictions/${predictionId}`),
    listRetentionActions: (datasetId, { status = 'All', priority = 'All', limit = 150 } = {}) =>
      httpClient.get(`/api/predictions/datasets/${datasetId}/retention-actions`, {
        params: { status, priority, limit },
      }),
    updateRetentionStatus: (actionId, status) =>
      httpClient.patch(`/api/predictions/retention-actions/${actionId}`, { status }),
  },

  analytics: {
    getDashboard: (datasetId) => httpClient.get(`/api/analytics/datasets/${datasetId}/dashboard`),
  },

  reports: {
    getExecutiveSummary: (datasetId) => httpClient.get(`/api/reports/datasets/${datasetId}/summary`),
    downloadCsv: (datasetId) =>
      downloadBlob(
        `/api/reports/datasets/${datasetId}/export-csv`,
        `customer360_predictions_dataset_${datasetId}.csv`
      ),
    downloadExcel: (datasetId) =>
      downloadBlob(
        `/api/reports/datasets/${datasetId}/export-excel`,
        `customer360_report_dataset_${datasetId}.xlsx`
      ),
    downloadPdf: (datasetId) =>
      downloadBlob(
        `/api/reports/datasets/${datasetId}/export-pdf`,
        `customer360_executive_report_${datasetId}.pdf`
      ),
    downloadCustomerPdf: (datasetId, predictionId, customerId = 'customer') =>
      downloadBlob(
        `/api/reports/datasets/${datasetId}/customers/${predictionId}/pdf`,
        `customer360_customer_${customerId}.pdf`
      ),
  },
};
