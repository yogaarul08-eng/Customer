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

async function request(path, { method = 'GET', body, headers = {}, isFormData = false } = {}) {
  const token = getStoredToken();
  const reqHeaders = { ...headers };
  if (token) {
    reqHeaders.Authorization = `Bearer ${token}`;
  }
  if (!isFormData && body !== undefined) {
    reqHeaders['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: reqHeaders,
    body: isFormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 204) {
    return null;
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const message =
      (typeof data === 'object' && data !== null && (data.detail || data.message)) ||
      (typeof data === 'string' && data) ||
      `Request failed (${res.status})`;
    const error = new Error(typeof message === 'string' ? message : JSON.stringify(message));
    error.status = res.status;
    throw error;
  }

  return data;
}

export const api = {
  health: () => request('/api/health'),

  auth: {
    register: (payload) => request('/api/auth/register', { method: 'POST', body: payload }),
    login: (payload) => request('/api/auth/login', { method: 'POST', body: payload }),
    me: () => request('/api/auth/me'),
  },

  datasets: {
    list: () => request('/api/datasets'),
    get: (id) => request(`/api/datasets/${id}`),
    upload: (formData) =>
      request('/api/datasets/upload', { method: 'POST', body: formData, isFormData: true }),
    loadSample: (sampleKey) =>
      request('/api/datasets/load-sample', { method: 'POST', body: { sample_key: sampleKey } }),
    preview: (id, { limit = 25, cleaned = false } = {}) =>
      request(`/api/datasets/${id}/preview?limit=${limit}&cleaned=${cleaned}`),
    clean: (id, payload) =>
      request(`/api/datasets/${id}/clean`, { method: 'POST', body: payload }),
    remove: (id) => request(`/api/datasets/${id}`, { method: 'DELETE' }),
  },

  ml: {
    train: (datasetId, payload) =>
      request(`/api/ml/datasets/${datasetId}/train`, { method: 'POST', body: payload }),
    listModels: (datasetId) => request(`/api/ml/datasets/${datasetId}/models`),
    segment: (datasetId, payload) =>
      request(`/api/ml/datasets/${datasetId}/segment`, { method: 'POST', body: payload }),
    getSegments: (datasetId) => request(`/api/ml/datasets/${datasetId}/segments`),
    getDrift: (datasetId, compareDatasetId) => {
      const qs = compareDatasetId ? `?compare_dataset_id=${compareDatasetId}` : '';
      return request(`/api/ml/datasets/${datasetId}/drift${qs}`);
    },
  },

  predictions: {
    runBatch: (datasetId, modelRunId = null) =>
      request(`/api/predictions/datasets/${datasetId}/batch`, {
        method: 'POST',
        body: { model_run_id: modelRunId },
      }),
    runSingle: (payload) => request('/api/predictions/single', { method: 'POST', body: payload }),
    list: (datasetId, { riskTier = 'All', search = '', limit = 50, offset = 0 } = {}) => {
      const params = new URLSearchParams({
        risk_tier: riskTier,
        limit: String(limit),
        offset: String(offset),
      });
      if (search.trim()) params.set('search', search.trim());
      return request(`/api/predictions/datasets/${datasetId}?${params.toString()}`);
    },
    getDetail: (predictionId) => request(`/api/predictions/${predictionId}`),
    listRetentionActions: (datasetId, { status = 'All', priority = 'All', limit = 150 } = {}) => {
      const params = new URLSearchParams({
        status,
        priority,
        limit: String(limit),
      });
      return request(`/api/predictions/datasets/${datasetId}/retention-actions?${params.toString()}`);
    },
    updateRetentionStatus: (actionId, status) =>
      request(`/api/predictions/retention-actions/${actionId}`, {
        method: 'PATCH',
        body: { status },
      }),
  },

  analytics: {
    getDashboard: (datasetId) => request(`/api/analytics/datasets/${datasetId}/dashboard`),
  },

  reports: {
    getExecutiveSummary: (datasetId) => request(`/api/reports/datasets/${datasetId}/summary`),
    downloadCsv: async (datasetId) => {
      const token = getStoredToken();
      const res = await fetch(`${API_BASE}/api/reports/datasets/${datasetId}/export-csv`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        throw new Error(`Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `customer360_predictions_dataset_${datasetId}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    },
  },
};
