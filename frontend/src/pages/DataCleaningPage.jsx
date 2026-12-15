import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  FileSpreadsheet,
  FlaskConical,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { api } from '../services/api';
import { DataOriginBadge, DataOriginBanner } from '../components/ui/Common';

export default function DataCleaningPage({
  datasets,
  activeDataset,
  onSelectDataset,
  onDatasetsChanged,
  onNavigate,
}) {
  const [uploading, setUploading] = useState(false);
  const [loadingSample, setLoadingSample] = useState('');
  const [cleaning, setCleaning] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Upload form state
  const [file, setFile] = useState(null);
  const [datasetName, setDatasetName] = useState('');
  const [targetCol, setTargetCol] = useState('');
  const [idCol, setIdCol] = useState('');

  // Cleaning config state
  const [cleanCfg, setCleanCfg] = useState({
    numeric_impute: 'median',
    categorical_impute: 'mode',
    drop_duplicates: true,
    cap_outliers: true,
  });

  // Preview state
  const [preview, setPreview] = useState(null);
  const [showCleaned, setShowCleaned] = useState(false);

  // Schema & Feature configurator + Delete confirmation modal
  const [schemaCfg, setSchemaCfg] = useState({
    target_column: '',
    id_column: '',
    excluded_features: [],
  });
  const [savingSchema, setSavingSchema] = useState(false);
  const [confirmDeleteDs, setConfirmDeleteDs] = useState(null);

  useEffect(() => {
    if (!activeDataset?.id) {
      setPreview(null);
      return;
    }
    setSchemaCfg({
      target_column: activeDataset.target_column || '',
      id_column: activeDataset.id_column || '',
      excluded_features: activeDataset.schema_json?.excluded_features || [],
    });
    setShowCleaned(Boolean(activeDataset.is_cleaned));
    api.datasets
      .preview(activeDataset.id, { limit: 20, cleaned: activeDataset.is_cleaned })
      .then(setPreview)
      .catch(() => {});
  }, [activeDataset?.id, activeDataset?.is_cleaned, activeDataset?.target_column]);

  const togglePreviewMode = async (cleanedFlag) => {
    setShowCleaned(cleanedFlag);
    if (!activeDataset) return;
    try {
      const res = await api.datasets.preview(activeDataset.id, { limit: 20, cleaned: cleanedFlag });
      setPreview(res);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!file) {
      setError('Please choose a .csv or .xlsx/.xls file.');
      return;
    }
    setError('');
    setSuccessMsg('');
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (datasetName.trim()) fd.append('name', datasetName.trim());
      if (targetCol.trim()) fd.append('target_column', targetCol.trim());
      if (idCol.trim()) fd.append('id_column', idCol.trim());

      const created = await api.datasets.upload(fd);
      setFile(null);
      setDatasetName('');
      setTargetCol('');
      setIdCol('');
      setSuccessMsg(`Uploaded "${created.name}" (${created.row_count} rows, ${created.column_count} columns).`);
      await onDatasetsChanged(created.id);
    } catch (err) {
      setError(err.message || 'Failed to upload dataset.');
    } finally {
      setUploading(false);
    }
  };

  const handleLoadSample = async (sampleKey) => {
    setError('');
    setSuccessMsg('');
    setLoadingSample(sampleKey);
    try {
      const created = await api.datasets.loadSample(sampleKey);
      setSuccessMsg(`Loaded sample dataset "${created.name}". Clearly tagged as SAMPLE TEST DATA.`);
      await onDatasetsChanged(created.id);
    } catch (err) {
      setError(err.message || 'Failed to load sample dataset.');
    } finally {
      setLoadingSample('');
    }
  };

  const handleClean = async () => {
    if (!activeDataset) return;
    setError('');
    setSuccessMsg('');
    setCleaning(true);
    try {
      const updated = await api.datasets.clean(activeDataset.id, cleanCfg);
      setSuccessMsg(
        `Cleaning complete: ${updated.cleaning_report_json.duplicates_removed} duplicates removed, ${updated.cleaning_report_json.total_missing_imputed} missing values imputed, ${updated.cleaning_report_json.total_outliers_capped} outliers capped.`
      );
      await onDatasetsChanged(updated.id);
      const prevRes = await api.datasets.preview(updated.id, { limit: 20, cleaned: true });
      setPreview(prevRes);
      setShowCleaned(true);
    } catch (err) {
      setError(err.message || 'Cleaning failed.');
    } finally {
      setCleaning(false);
    }
  };

  const handleDelete = async (dsId) => {
    setError('');
    try {
      await api.datasets.remove(dsId);
      setConfirmDeleteDs(null);
      await onDatasetsChanged(null);
    } catch (err) {
      setError(err.message || 'Delete failed.');
    }
  };

  const handleSaveSchema = async () => {
    if (!activeDataset) return;
    setError('');
    setSuccessMsg('');
    setSavingSchema(true);
    try {
      const updated = await api.datasets.updateSchema(activeDataset.id, {
        target_column: schemaCfg.target_column,
        id_column: schemaCfg.id_column || null,
        excluded_features: schemaCfg.excluded_features,
      });
      setSuccessMsg(
        `Updated schema: target="${updated.target_column}", ID="${updated.id_column || 'none'}", excluded=${updated.schema_json?.excluded_features?.length || 0} columns.`
      );
      await onDatasetsChanged(updated.id);
    } catch (err) {
      setError(err.message || 'Failed to update dataset schema.');
    } finally {
      setSavingSchema(false);
    }
  };

  const toggleExcludedCol = (colName) => {
    setSchemaCfg((prev) => ({
      ...prev,
      excluded_features: prev.excluded_features.includes(colName)
        ? prev.excluded_features.filter((c) => c !== colName)
        : [...prev.excluded_features, colName],
    }));
  };

  const profile = activeDataset?.profile_json || {};
  const cleaningReport = activeDataset?.cleaning_report_json || {};
  const previewRows = preview?.rows || [];
  const previewCols = previewRows.length > 0 ? Object.keys(previewRows[0]).filter((k) => k !== 'record_id') : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Customer Data Upload &amp; Cleaning Studio
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Ingest CSV or Excel files, inspect data quality profiling, and run deterministic preprocessing before ML training.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Upload + Sample Datasets Row */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <form onSubmit={handleUpload} className="saas-card p-6 lg:col-span-3 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-brand-50 dark:bg-brand-950/60 text-brand-600 dark:text-brand-400">
              <Upload className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Upload CSV or Excel Dataset
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Supports `.csv`, `.xlsx`, `.xls` with automatic target &amp; customer ID schema detection
              </p>
            </div>
          </div>

          <label className="block border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-brand-500 dark:hover:border-brand-500 rounded-xl p-5 text-center cursor-pointer transition bg-slate-50/50 dark:bg-slate-950/40">
            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
            <FileSpreadsheet className="w-8 h-8 mx-auto text-slate-400 mb-2" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              {file ? file.name : 'Click to select CSV or Excel file'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Must include a binary churn target column (0/1 or Yes/No) and at least 30 rows for ML training
            </p>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Dataset Name (optional)
              </label>
              <input
                type="text"
                value={datasetName}
                onChange={(e) => setDatasetName(e.target.value)}
                placeholder="Q4 Enterprise Accounts"
                className="saas-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Target Column Override
              </label>
              <input
                type="text"
                value={targetCol}
                onChange={(e) => setTargetCol(e.target.value)}
                placeholder="Auto-detect (churn)"
                className="saas-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                ID Column Override
              </label>
              <input
                type="text"
                value={idCol}
                onChange={(e) => setIdCol(e.target.value)}
                placeholder="Auto-detect (customer_id)"
                className="saas-input"
              />
            </div>
          </div>

          <button type="submit" disabled={uploading || !file} className="saas-btn-primary">
            <Upload className="w-4 h-4" />
            {uploading ? 'Ingesting & Profiling...' : 'Upload & Profile Dataset'}
          </button>
        </form>

        {/* Bundled Sample Datasets */}
        <div className="saas-card p-6 lg:col-span-2 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center gap-2.5 mb-3">
              <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400">
                <FlaskConical className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Sample Test Datasets
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Explicitly flagged as SAMPLE DATA across all views
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">Telco Subscription Churn</span>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800">
                    CSV • 808 rows
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Includes contract type, tenure, fiber/DSL, support tickets, NPS, and realistic missing/duplicate defects.
                </p>
                <button
                  type="button"
                  disabled={loadingSample === 'telco'}
                  onClick={() => handleLoadSample('telco')}
                  className="saas-btn-secondary mt-3 w-full text-xs py-1.5"
                >
                  {loadingSample === 'telco' ? 'Loading Telco Sample...' : 'Load Telco Sample (CSV)'}
                </button>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">B2B SaaS Accounts</span>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800">
                    XLSX • 505 rows
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Seat utilization, MRR, plan tier, login activity, adoption score, and CSM coverage.
                </p>
                <button
                  type="button"
                  disabled={loadingSample === 'saas'}
                  onClick={() => handleLoadSample('saas')}
                  className="saas-btn-secondary mt-3 w-full text-xs py-1.5"
                >
                  {loadingSample === 'saas' ? 'Loading SaaS Sample...' : 'Load B2B SaaS Sample (Excel)'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Saved Datasets List */}
      {datasets.length > 0 && (
        <div className="saas-card p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
            <Database className="w-4 h-4 text-brand-500" />
            Your Workspace Datasets ({datasets.length})
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
                  <th className="py-2 pr-4">Dataset</th>
                  <th className="py-2 pr-4">Origin</th>
                  <th className="py-2 pr-4">Shape</th>
                  <th className="py-2 pr-4">Target / ID</th>
                  <th className="py-2 pr-4">Completeness</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {datasets.map((ds) => (
                  <tr
                    key={ds.id}
                    className={
                      ds.id === activeDataset?.id
                        ? 'bg-brand-50/40 dark:bg-brand-950/20'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }
                  >
                    <td className="py-2.5 pr-4 font-medium">
                      <button
                        type="button"
                        onClick={() => onSelectDataset(ds.id)}
                        className="text-left hover:text-brand-600 dark:hover:text-brand-400"
                      >
                        {ds.name}
                      </button>
                    </td>
                    <td className="py-2.5 pr-4">
                      <DataOriginBadge isSample={ds.source_type === 'sample'} />
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs">
                      {ds.row_count} × {ds.column_count}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-500">
                      {ds.target_column} / {ds.id_column || 'auto'}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs">
                      {ds.profile_json?.completeness_pct ?? 100}%
                    </td>
                    <td className="py-2.5 pr-4">
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                          ds.is_cleaned
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {ds.is_cleaned ? 'Cleaned' : 'Raw'}
                      </span>
                    </td>
                    <td className="py-2.5 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => onSelectDataset(ds.id)}
                        className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline"
                      >
                        {ds.id === activeDataset?.id ? 'Active' : 'Select'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteDs(ds)}
                        className="p-1 text-slate-400 hover:text-rose-600"
                        title="Delete dataset"
                      >
                        <Trash2 className="w-4 h-4 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Active Dataset Cleaning & Profiling */}
      {activeDataset && (
        <>
          <DataOriginBanner dataset={activeDataset} />

          {/* Active Dataset Schema & Feature Column Configurator */}
          <div className="saas-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Target, Identifier &amp; Feature Column Configuration
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Select the churn target column, customer ID column, and toggle which feature columns enter ML training.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSaveSchema}
                disabled={savingSchema}
                className="saas-btn-secondary text-xs"
              >
                {savingSchema ? 'Saving Schema...' : 'Save Column Configuration'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Target Churn Column
                </label>
                <select
                  value={schemaCfg.target_column}
                  onChange={(e) => setSchemaCfg((s) => ({ ...s, target_column: e.target.value }))}
                  className="saas-input text-xs font-mono"
                >
                  {(activeDataset.schema_json?.all_columns || []).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Customer Identifier Column
                </label>
                <select
                  value={schemaCfg.id_column}
                  onChange={(e) => setSchemaCfg((s) => ({ ...s, id_column: e.target.value }))}
                  className="saas-input text-xs font-mono"
                >
                  <option value="">None (Auto Row IDs)</option>
                  {(activeDataset.schema_json?.all_columns || [])
                    .filter((c) => c !== schemaCfg.target_column)
                    .map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-2">
                Feature Columns (click to include/exclude from ML training)
              </span>
              <div className="flex flex-wrap gap-2">
                {(activeDataset.schema_json?.all_columns || [])
                  .filter((c) => c !== schemaCfg.target_column && c !== schemaCfg.id_column)
                  .map((col) => {
                    const excluded = schemaCfg.excluded_features.includes(col);
                    return (
                      <button
                        key={col}
                        type="button"
                        onClick={() => toggleExcludedCol(col)}
                        className={`px-2.5 py-1 rounded-md text-xs font-mono border transition ${
                          excluded
                            ? 'bg-slate-100 dark:bg-slate-800/60 border-slate-300 dark:border-slate-700 text-slate-400 line-through'
                            : 'bg-brand-50 dark:bg-brand-950/60 border-brand-300 dark:border-brand-700 text-brand-700 dark:text-brand-300 font-semibold'
                        }`}
                      >
                        {col}
                      </button>
                    );
                  })}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Cleaning Engine Controls */}
            <div className="saas-card p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Wand2 className="w-5 h-5 text-brand-600" />
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Data Cleaning Pipeline
                </h3>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <span className="text-slate-500">Missing Cells</span>
                  <p className="text-lg font-bold mt-0.5">{profile.total_missing_cells ?? 0}</p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <span className="text-slate-500">Duplicate Rows</span>
                  <p className="text-lg font-bold mt-0.5">{profile.duplicate_rows ?? 0}</p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Numeric Imputation Strategy
                </label>
                <select
                  value={cleanCfg.numeric_impute}
                  onChange={(e) => setCleanCfg((c) => ({ ...c, numeric_impute: e.target.value }))}
                  className="saas-input"
                >
                  <option value="median">Median Imputation (Recommended)</option>
                  <option value="mean">Mean Imputation</option>
                  <option value="drop">Drop Rows with Missing Numerics</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Categorical Imputation Strategy
                </label>
                <select
                  value={cleanCfg.categorical_impute}
                  onChange={(e) => setCleanCfg((c) => ({ ...c, categorical_impute: e.target.value }))}
                  className="saas-input"
                >
                  <option value="mode">Most Frequent (Mode)</option>
                  <option value="unknown">Fill with "Unknown"</option>
                  <option value="drop">Drop Rows with Missing Categoricals</option>
                </select>
              </div>

              <label className="flex items-center gap-2.5 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={cleanCfg.drop_duplicates}
                  onChange={(e) => setCleanCfg((c) => ({ ...c, drop_duplicates: e.target.checked }))}
                  className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                />
                Deduplicate customer records
              </label>

              <label className="flex items-center gap-2.5 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={cleanCfg.cap_outliers}
                  onChange={(e) => setCleanCfg((c) => ({ ...c, cap_outliers: e.target.checked }))}
                  className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                />
                Winsorize extreme IQR numeric outliers
              </label>

              <div className="pt-2 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleClean}
                  disabled={cleaning}
                  className="saas-btn-primary w-full"
                >
                  <Sparkles className="w-4 h-4" />
                  {cleaning ? 'Running Cleaning Pipeline...' : 'Run Cleaning & Preprocessing'}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('models')}
                  className="saas-btn-secondary w-full"
                >
                  Proceed to Model Training Lab →
                </button>
              </div>

              {cleaningReport?.final_rows !== undefined && (
                <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-xs space-y-1">
                  <p className="font-semibold text-emerald-800 dark:text-emerald-300">
                    Last Cleaning Audit
                  </p>
                  <p>
                    Rows: {cleaningReport.initial_rows} → {cleaningReport.final_rows} (
                    {cleaningReport.duplicates_removed} duplicates removed)
                  </p>
                  <p>
                    Imputed: {cleaningReport.total_missing_imputed} cells • Outliers capped:{' '}
                    {cleaningReport.total_outliers_capped}
                  </p>
                </div>
              )}
            </div>

            {/* Column Schema & Quality Table */}
            <div className="saas-card p-6 lg:col-span-2">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-3">
                Schema &amp; Feature Quality Profile
              </h3>
              <div className="overflow-x-auto max-h-[380px]">
                <table className="w-full text-xs text-left">
                  <thead className="sticky top-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase">
                    <tr>
                      <th className="py-2 pr-3">Column</th>
                      <th className="py-2 pr-3">Role / Type</th>
                      <th className="py-2 pr-3">Missing</th>
                      <th className="py-2 pr-3">Unique</th>
                      <th className="py-2">Distribution Summary</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {(profile.columns || []).map((col) => (
                      <tr key={col.name}>
                        <td className="py-2 pr-3 font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {col.name}
                        </td>
                        <td className="py-2 pr-3">
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium">
                            {col.dtype}
                          </span>
                        </td>
                        <td className="py-2 pr-3 font-mono">
                          {col.missing_count > 0 ? (
                            <span className="text-amber-600 dark:text-amber-400 font-semibold">
                              {col.missing_count} ({col.missing_pct}%)
                            </span>
                          ) : (
                            <span className="text-emerald-600 dark:text-emerald-400">0</span>
                          )}
                        </td>
                        <td className="py-2 pr-3 font-mono">{col.unique_count}</td>
                        <td className="py-2 text-slate-500 dark:text-slate-400 font-mono">
                          {col.dtype === 'numeric' && col.mean !== undefined
                            ? `mean=${col.mean}, med=${col.median}, min=${col.min}, max=${col.max}${col.outliers_iqr ? `, outliers=${col.outliers_iqr}` : ''}`
                            : col.top_values
                            ? Object.entries(col.top_values)
                                .slice(0, 3)
                                .map(([k, v]) => `${k} (${v})`)
                                .join(', ')
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Data Preview Table */}
          <div className="saas-card p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Dataset Records Preview (First 20 Rows)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Switch between raw ingested records and preprocessed records
                </p>
              </div>
              <div className="flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => togglePreviewMode(false)}
                  className={`px-3 py-1.5 rounded-md transition ${
                    !showCleaned ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500'
                  }`}
                >
                  Raw Records
                </button>
                <button
                  type="button"
                  disabled={!activeDataset.is_cleaned}
                  onClick={() => togglePreviewMode(true)}
                  className={`px-3 py-1.5 rounded-md transition disabled:opacity-40 ${
                    showCleaned ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500'
                  }`}
                >
                  Cleaned Records
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase">
                    {previewCols.map((c) => (
                      <th key={c} className="py-2 pr-4 whitespace-nowrap font-mono">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {previewRows.map((row, idx) => (
                    <tr key={row.record_id || idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      {previewCols.map((c) => (
                        <td key={c} className="py-2 pr-4 whitespace-nowrap font-mono">
                          {row[c] === null || row[c] === undefined ? (
                            <span className="text-rose-500 italic">null</span>
                          ) : (
                            String(row[c])
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
      {confirmDeleteDs && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
          <div className="saas-card w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Delete Dataset?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Permanently remove <strong>{confirmDeleteDs.name}</strong> along with its trained models,
              predictions, and retention playbooks? This cannot be undone.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteDs(null)}
                className="saas-btn-secondary text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleDelete(confirmDeleteDs.id)}
                className="inline-flex items-center justify-center rounded-lg bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-semibold text-white"
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
