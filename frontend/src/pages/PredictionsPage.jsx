import { useCallback, useEffect, useState } from 'react';
import {
  Download,
  Play,
  Search,
  ShieldAlert,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import PlotlyChart from '../components/PlotlyChart';
import { DataOriginBanner, EmptyDatasetState, RiskTierBadge } from '../components/ui/Common';

export default function PredictionsPage({ activeDataset, onNavigate }) {
  const [models, setModels] = useState([]);
  const [selectedModelId, setSelectedModelId] = useState('');
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchSummary, setBatchSummary] = useState(null);

  const [predictions, setPredictions] = useState([]);
  const [total, setTotal] = useState(0);
  const [riskFilter, setRiskFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [loadingList, setLoadingList] = useState(false);

  // Single-customer simulator state
  const [simCustomerId, setSimCustomerId] = useState('SIM-9001');
  const [simFeatures, setSimFeatures] = useState({});
  const [saveSimRecord, setSaveSimRecord] = useState(true);
  const [simLoading, setSimLoading] = useState(false);
  const [simResult, setSimResult] = useState(null);

  // Detail modal & configurable risk thresholds
  const [inspectedPred, setInspectedPred] = useState(null);
  const [thresholds, setThresholds] = useState({ critical_min: 0.75, high_min: 0.55, medium_min: 0.35 });
  const [error, setError] = useState('');

  // Build sensible defaults from dataset profile_json
  useEffect(() => {
    if (!activeDataset?.profile_json?.columns) {
      setSimFeatures({});
      return;
    }
    const defaults = {};
    for (const col of activeDataset.profile_json.columns) {
      if (col.dtype === 'numeric') {
        defaults[col.name] = col.median ?? col.mean ?? 0;
      } else if (col.dtype === 'categorical') {
        const topKeys = Object.keys(col.top_values || {});
        defaults[col.name] = topKeys[0] || 'Unknown';
      }
    }
    setSimFeatures(defaults);
    setSimResult(null);
    setBatchSummary(null);
  }, [activeDataset?.id]);

  const loadModelsAndPredictions = useCallback(async () => {
    if (!activeDataset?.id) return;
    setLoadingList(true);
    setError('');
    try {
      const [mList, pRes] = await Promise.all([
        api.ml.listModels(activeDataset.id),
        api.predictions.list(activeDataset.id, { riskTier: riskFilter, search, limit: 60 }),
      ]);
      setModels(mList);
      if (!selectedModelId && mList.length > 0) {
        const best = mList.find((m) => m.is_best) || mList[0];
        setSelectedModelId(String(best.id));
      }
      setPredictions(pRes.items || []);
      setTotal(pRes.total || 0);
    } catch (err) {
      setError(err.message || 'Failed to load predictions.');
    } finally {
      setLoadingList(false);
    }
  }, [activeDataset?.id, riskFilter, search, selectedModelId]);

  useEffect(() => {
    loadModelsAndPredictions();
  }, [loadModelsAndPredictions]);

  if (!activeDataset) {
    return <EmptyDatasetState onNavigateData={() => onNavigate('data')} />;
  }

  const handleRunBatch = async () => {
    setError('');
    setBatchRunning(true);
    try {
      const modelId = selectedModelId ? Number(selectedModelId) : null;
      const summary = await api.predictions.runBatch(activeDataset.id, modelId, thresholds);
      setBatchSummary(summary);
      await loadModelsAndPredictions();
    } catch (err) {
      setError(err.message || 'Batch scoring failed.');
    } finally {
      setBatchRunning(false);
    }
  };

  const handleRunSingle = async (e) => {
    e.preventDefault();
    setError('');
    setSimLoading(true);
    try {
      const res = await api.predictions.runSingle({
        dataset_id: activeDataset.id,
        model_run_id: selectedModelId ? Number(selectedModelId) : null,
        external_customer_id: simCustomerId.trim() || 'SIM-9001',
        features: simFeatures,
        save_record: saveSimRecord,
        risk_thresholds: thresholds,
      });
      setSimResult(res);
      if (saveSimRecord) {
        await loadModelsAndPredictions();
      }
    } catch (err) {
      setError(err.message || 'Single-customer prediction failed.');
    } finally {
      setSimLoading(false);
    }
  };

  const featureColumns = (activeDataset.profile_json?.columns || []).filter(
    (c) => c.dtype === 'numeric' || c.dtype === 'categorical'
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Churn Prediction &amp; Risk Classification
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Score the entire dataset with calibrated probabilities or simulate individual customer scenarios with instant SHAP &amp; CLV output.
        </p>
      </div>

      <DataOriginBanner dataset={activeDataset} />

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {models.length === 0 ? (
        <div className="saas-card p-8 text-center">
          <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">
            No trained ML models exist for this dataset yet. Train models in Model Lab before running predictions.
          </p>
          <button onClick={() => onNavigate('models')} className="saas-btn-primary">
            Open Model Lab →
          </button>
        </div>
      ) : (
        <>
          {/* Batch Scoring Panel */}
          <div className="saas-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-brand-50 dark:bg-brand-950/60 text-brand-600 dark:text-brand-400">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Batch Scoring, Risk Tiering &amp; CLV Engine
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Generates calibrated churn probabilities, Critical/High/Medium/Low risk tiers, SHAP drivers, 36-mo CLV, and retention actions.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={selectedModelId}
                  onChange={(e) => setSelectedModelId(e.target.value)}
                  className="saas-input w-auto text-xs font-medium"
                >
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.display_name} {m.is_best ? '(Best)' : ''} — AUC {m.metrics_json.roc_auc.toFixed(3)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleRunBatch}
                  disabled={batchRunning}
                  className="saas-btn-primary"
                >
                  <Play className="w-4 h-4" />
                  {batchRunning ? 'Scoring & Computing SHAP...' : 'Score Full Dataset'}
                </button>
              </div>
            </div>

            {/* Configurable Risk Tier Thresholds */}
            <div className="flex flex-wrap items-center gap-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
              <span className="font-semibold text-slate-600 dark:text-slate-400">
                Configurable Risk Thresholds:
              </span>
              <label className="flex items-center gap-1.5">
                <span className="text-rose-600 dark:text-rose-400 font-semibold">Critical ≥</span>
                <input
                  type="number"
                  step="0.05"
                  min="0.4"
                  max="0.95"
                  value={thresholds.critical_min}
                  onChange={(e) =>
                    setThresholds((t) => ({ ...t, critical_min: Number(e.target.value) }))
                  }
                  className="saas-input w-20 py-1 text-xs font-mono"
                />
              </label>
              <label className="flex items-center gap-1.5">
                <span className="text-amber-600 dark:text-amber-400 font-semibold">High ≥</span>
                <input
                  type="number"
                  step="0.05"
                  min="0.2"
                  max="0.9"
                  value={thresholds.high_min}
                  onChange={(e) =>
                    setThresholds((t) => ({ ...t, high_min: Number(e.target.value) }))
                  }
                  className="saas-input w-20 py-1 text-xs font-mono"
                />
              </label>
              <label className="flex items-center gap-1.5">
                <span className="text-sky-600 dark:text-sky-400 font-semibold">Medium ≥</span>
                <input
                  type="number"
                  step="0.05"
                  min="0.05"
                  max="0.75"
                  value={thresholds.medium_min}
                  onChange={(e) =>
                    setThresholds((t) => ({ ...t, medium_min: Number(e.target.value) }))
                  }
                  className="saas-input w-20 py-1 text-xs font-mono"
                />
              </label>
            </div>

            {batchSummary && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60">
                  <span className="text-slate-500">Customers Scored</span>
                  <p className="text-lg font-bold mt-0.5">{batchSummary.scored_count}</p>
                </div>
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30">
                  <span className="text-rose-700 dark:text-rose-300">Predicted Churners</span>
                  <p className="text-lg font-bold mt-0.5 text-rose-700 dark:text-rose-300">
                    {batchSummary.predicted_churn_count}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30">
                  <span className="text-amber-700 dark:text-amber-300">Revenue at Risk</span>
                  <p className="text-lg font-bold mt-0.5">
                    ${batchSummary.total_revenue_at_risk.toLocaleString()}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30">
                  <span className="text-emerald-700 dark:text-emerald-300">Actions Generated</span>
                  <p className="text-lg font-bold mt-0.5">{batchSummary.retention_actions_generated}</p>
                </div>
              </div>
            )}
          </div>

          {/* Interactive Single-Customer Simulator */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form onSubmit={handleRunSingle} className="saas-card p-6 lg:col-span-7 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-5 h-5 text-brand-600" />
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    Live Single-Customer Churn Simulator
                  </h3>
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveSimRecord}
                    onChange={(e) => setSaveSimRecord(e.target.checked)}
                    className="rounded border-slate-300 text-brand-600"
                  />
                  Save to Prediction History
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 max-h-[340px] overflow-y-auto pr-1">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Customer ID
                  </label>
                  <input
                    type="text"
                    value={simCustomerId}
                    onChange={(e) => setSimCustomerId(e.target.value)}
                    className="saas-input text-xs py-1.5"
                  />
                </div>
                {featureColumns.map((col) => {
                  const topOptions = Object.keys(col.top_values || {});
                  return (
                    <div key={col.name}>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1 truncate">
                        {col.name}
                      </label>
                      {col.dtype === 'categorical' && topOptions.length > 0 ? (
                        <select
                          value={simFeatures[col.name] ?? ''}
                          onChange={(e) =>
                            setSimFeatures((prev) => ({ ...prev, [col.name]: e.target.value }))
                          }
                          className="saas-input text-xs py-1.5"
                        >
                          {topOptions.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type={col.dtype === 'numeric' ? 'number' : 'text'}
                          step="any"
                          value={simFeatures[col.name] ?? ''}
                          onChange={(e) =>
                            setSimFeatures((prev) => ({
                              ...prev,
                              [col.name]:
                                col.dtype === 'numeric' ? Number(e.target.value) : e.target.value,
                            }))
                          }
                          className="saas-input text-xs py-1.5"
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              <button type="submit" disabled={simLoading} className="saas-btn-primary">
                <Sparkles className="w-4 h-4" />
                {simLoading ? 'Predicting & Explaining...' : 'Predict Churn Risk & SHAP'}
              </button>
            </form>

            {/* Simulator Result Card */}
            <div className="saas-card p-6 lg:col-span-5 flex flex-col justify-between">
              {simResult ? (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-mono text-slate-500">{simResult.external_customer_id}</p>
                      <h3 className="text-3xl font-bold mt-1">
                        {(simResult.churn_probability * 100).toFixed(1)}%
                        <span className="text-sm font-normal text-slate-500 ml-2">
                          Churn Probability
                        </span>
                      </h3>
                    </div>
                    <RiskTierBadge tier={simResult.risk_tier} />
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60">
                      <span className="text-slate-500">36-Mo Estimated CLV</span>
                      <p className="text-base font-bold mt-0.5">
                        ${simResult.estimated_clv.toLocaleString()}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30">
                      <span className="text-rose-700 dark:text-rose-300">Revenue at Risk</span>
                      <p className="text-base font-bold mt-0.5 text-rose-700 dark:text-rose-300">
                        ${simResult.revenue_at_risk.toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/50 p-3 rounded-lg">
                    {simResult.shap_explanation?.summary}
                  </p>

                  {simResult.shap_explanation?.top_drivers?.length > 0 && (
                    <PlotlyChart
                      height={190}
                      data={[
                        {
                          type: 'bar',
                          orientation: 'h',
                          y: [...simResult.shap_explanation.top_drivers]
                            .reverse()
                            .map((d) => `${d.feature}=${d.value}`),
                          x: [...simResult.shap_explanation.top_drivers]
                            .reverse()
                            .map((d) => d.shap_value),
                          marker: {
                            color: [...simResult.shap_explanation.top_drivers]
                              .reverse()
                              .map((d) => (d.shap_value >= 0 ? '#e11d48' : '#10b981')),
                          },
                        },
                      ]}
                      layout={{
                        margin: { l: 145, r: 16, t: 8, b: 28 },
                        xaxis: { title: 'SHAP Contribution' },
                        showlegend: false,
                      }}
                    />
                  )}
                </div>
              ) : (
                <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center text-sm text-slate-500 dark:text-slate-400">
                  <Sparkles className="w-8 h-8 mb-2 opacity-40" />
                  Adjust customer attributes on the left and run a live prediction to view calibrated probability, CLV, and SHAP explanation.
                </div>
              )}
            </div>
          </div>

          {/* Scored Customers Table */}
          <div className="saas-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Scored Customers &amp; Risk Classification ({total})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Sorted by highest calibrated churn probability
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search Customer ID..."
                    className="saas-input pl-9 py-1.5 text-xs w-48"
                  />
                </div>
                <select
                  value={riskFilter}
                  onChange={(e) => setRiskFilter(e.target.value)}
                  className="saas-input w-auto py-1.5 text-xs font-medium"
                >
                  {['All', 'Critical', 'High', 'Medium', 'Low'].map((t) => (
                    <option key={t} value={t}>
                      {t} Risk
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {loadingList ? (
              <div className="h-40 animate-pulse bg-slate-100 dark:bg-slate-800 rounded-lg" />
            ) : predictions.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                No scored predictions match your filter. Click <strong>Score Full Dataset</strong> above to score all customers.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
                      <th className="py-2.5 pr-4">Customer ID</th>
                      <th className="py-2.5 pr-4">Mode</th>
                      <th className="py-2.5 pr-4">Churn Prob</th>
                      <th className="py-2.5 pr-4">Risk Tier</th>
                      <th className="py-2.5 pr-4">Est. CLV</th>
                      <th className="py-2.5 pr-4">Rev at Risk</th>
                      <th className="py-2.5 pr-4">Primary SHAP Driver</th>
                      <th className="py-2.5 text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {predictions.map((p) => {
                      const topD = p.shap_explanation?.top_drivers?.[0];
                      return (
                        <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                          <td className="py-2.5 pr-4 font-mono font-semibold text-xs">
                            {p.external_customer_id}
                          </td>
                          <td className="py-2.5 pr-4 text-xs text-slate-500 capitalize">
                            {p.prediction_mode}
                          </td>
                          <td className="py-2.5 pr-4 font-mono font-semibold">
                            {(p.churn_probability * 100).toFixed(1)}%
                          </td>
                          <td className="py-2.5 pr-4">
                            <RiskTierBadge tier={p.risk_tier} />
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-xs">
                            ${p.estimated_clv.toLocaleString()}
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-xs text-rose-600 dark:text-rose-400 font-semibold">
                            ${p.revenue_at_risk.toLocaleString()}
                          </td>
                          <td className="py-2.5 pr-4 text-xs text-slate-600 dark:text-slate-300">
                            {topD ? `${topD.feature}=${topD.value} (${topD.shap_value >= 0 ? '+' : ''}${topD.shap_value.toFixed(2)})` : '—'}
                          </td>
                          <td className="py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => setInspectedPred(p)}
                              className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline"
                            >
                              Details
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Detail Modal */}
      {inspectedPred && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
          <div className="saas-card w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between">
              <div>
                <div className="flex items-center gap-2.5">
                  <h3 className="text-lg font-bold font-mono">{inspectedPred.external_customer_id}</h3>
                  <RiskTierBadge tier={inspectedPred.risk_tier} />
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Calibrated Churn Probability: {(inspectedPred.churn_probability * 100).toFixed(2)}% •
                  CLV: ${inspectedPred.estimated_clv.toLocaleString()} • Revenue at Risk: $
                  {inspectedPred.revenue_at_risk.toLocaleString()}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    api.reports.downloadCustomerPdf(
                      activeDataset.id,
                      inspectedPred.id,
                      inspectedPred.external_customer_id
                    )
                  }
                  className="saas-btn-secondary py-1.5 text-xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  Customer PDF
                </button>
                <button
                  type="button"
                  onClick={() => setInspectedPred(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <p className="text-sm text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/60 p-3.5 rounded-lg">
              {inspectedPred.shap_explanation?.summary}
            </p>

            {inspectedPred.shap_explanation?.top_drivers?.length > 0 && (
              <PlotlyChart
                height={240}
                data={[
                  {
                    type: 'bar',
                    orientation: 'h',
                    y: [...inspectedPred.shap_explanation.top_drivers]
                      .reverse()
                      .map((d) => `${d.feature}=${d.value}`),
                    x: [...inspectedPred.shap_explanation.top_drivers]
                      .reverse()
                      .map((d) => d.shap_value),
                    marker: {
                      color: [...inspectedPred.shap_explanation.top_drivers]
                        .reverse()
                        .map((d) => (d.shap_value >= 0 ? '#e11d48' : '#10b981')),
                    },
                  },
                ]}
                layout={{
                  margin: { l: 165, r: 20, t: 10, b: 32 },
                  xaxis: { title: 'SHAP Attribution' },
                  showlegend: false,
                }}
              />
            )}

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Recommended Retention Actions
              </h4>
              <div className="space-y-2">
                {(inspectedPred.retention_actions || []).map((a, idx) => (
                  <div
                    key={a.id || idx}
                    className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span>{a.action_title}</span>
                      <span className="text-emerald-600 dark:text-emerald-400">
                        +${a.estimated_saved_revenue.toLocaleString()} est. saved
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-400">{a.rationale}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
