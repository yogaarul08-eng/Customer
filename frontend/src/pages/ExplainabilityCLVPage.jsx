import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { api } from '../services/api';
import PlotlyChart from '../components/PlotlyChart';
import { DataOriginBanner, EmptyDatasetState, RiskTierBadge } from '../components/ui/Common';

const TIER_COLORS = {
  Critical: '#e11d48',
  High: '#f59e0b',
  Medium: '#0ea5e9',
  Low: '#10b981',
};

export default function ExplainabilityCLVPage({ activeDataset, onNavigate }) {
  const [models, setModels] = useState([]);
  const [predictions, setPredictions] = useState([]);
  const [selectedPredId, setSelectedPredId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!activeDataset?.id) return;
    setLoading(true);
    setError('');
    Promise.all([
      api.ml.listModels(activeDataset.id),
      api.predictions.list(activeDataset.id, { limit: 250 }),
    ])
      .then(([mRes, pRes]) => {
        setModels(mRes);
        const items = pRes.items || [];
        setPredictions(items);
        setSelectedPredId(items[0] ? String(items[0].id) : '');
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [activeDataset?.id]);

  if (!activeDataset) {
    return <EmptyDatasetState onNavigateData={() => onNavigate('data')} />;
  }

  const bestModel = models.find((m) => m.is_best) || models[0];
  const globalShap = bestModel?.global_shap_json || [];
  const selectedPred = predictions.find((p) => String(p.id) === selectedPredId) || predictions[0];

  const byTier = { Critical: [], High: [], Medium: [], Low: [] };
  for (const p of predictions) {
    if (byTier[p.risk_tier]) byTier[p.risk_tier].push(p);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Explainable AI (SHAP) &amp; Customer Lifetime Value
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Understand global and individual churn drivers alongside 36-month survival-discounted CLV and revenue exposure.
        </p>
      </div>

      <DataOriginBanner dataset={activeDataset} />

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-48 saas-card animate-pulse" />
      ) : !bestModel ? (
        <div className="saas-card p-8 text-center text-sm text-slate-500">
          Train models first in Model Lab to inspect global SHAP feature attributions.
        </div>
      ) : (
        <>
          {/* Global SHAP Magnitude & Direction */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="saas-card p-5">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-1">
                Global SHAP Feature Importance ({bestModel.display_name})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                Average magnitude of impact on churn prediction across training sample
              </p>
              <PlotlyChart
                height={320}
                data={[
                  {
                    type: 'bar',
                    orientation: 'h',
                    y: [...globalShap].slice(0, 12).reverse().map((d) => d.feature),
                    x: [...globalShap].slice(0, 12).reverse().map((d) => d.mean_abs_shap),
                    marker: { color: '#4f46e5' },
                  },
                ]}
                layout={{
                  margin: { l: 155, r: 20, t: 16, b: 36 },
                  xaxis: { title: 'Mean |SHAP Value|' },
                  showlegend: false,
                }}
              />
            </div>

            <div className="saas-card p-5">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-1">
                Customer-Level SHAP Attribution Explorer
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                Select any scored customer to see positive (red) vs protective (green) feature drivers
              </p>

              {predictions.length > 0 && selectedPred ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <select
                      value={selectedPredId}
                      onChange={(e) => setSelectedPredId(e.target.value)}
                      className="saas-input w-auto text-xs font-mono"
                    >
                      {predictions.slice(0, 100).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.external_customer_id} — {(p.churn_probability * 100).toFixed(1)}% ({p.risk_tier})
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center gap-2 text-xs">
                      <RiskTierBadge tier={selectedPred.risk_tier} />
                      <span className="font-mono font-semibold">
                        CLV ${selectedPred.estimated_clv.toLocaleString()}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/60 p-2.5 rounded-lg">
                    {selectedPred.shap_explanation?.summary}
                  </p>

                  <PlotlyChart
                    height={230}
                    data={[
                      {
                        type: 'bar',
                        orientation: 'h',
                        y: [...(selectedPred.shap_explanation?.top_drivers || [])]
                          .reverse()
                          .map((d) => `${d.feature}=${d.value}`),
                        x: [...(selectedPred.shap_explanation?.top_drivers || [])]
                          .reverse()
                          .map((d) => d.shap_value),
                        marker: {
                          color: [...(selectedPred.shap_explanation?.top_drivers || [])]
                            .reverse()
                            .map((d) => (d.shap_value >= 0 ? '#e11d48' : '#10b981')),
                        },
                      },
                    ]}
                    layout={{
                      margin: { l: 160, r: 16, t: 10, b: 32 },
                      xaxis: { title: 'SHAP Value (Log-odds impact)' },
                      showlegend: false,
                    }}
                  />
                </div>
              ) : (
                <div className="h-[260px] flex flex-col items-center justify-center text-center text-sm text-slate-500">
                  <Sparkles className="w-7 h-7 mb-2 opacity-40" />
                  Run batch predictions first to explore individual customer SHAP explanations.
                </div>
              )}
            </div>
          </div>

          {/* CLV vs Churn Probability Risk Matrix */}
          <div className="saas-card p-6">
            <div className="mb-2">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                CLV vs. Calibrated Churn Probability Matrix
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Prioritize retention outreach in the upper-right quadrant (high CLV + high churn probability). Bubble size reflects Revenue at Risk.
              </p>
            </div>
            {predictions.length > 0 ? (
              <PlotlyChart
                height={360}
                data={Object.entries(byTier)
                  .filter(([, arr]) => arr.length > 0)
                  .map(([tier, arr]) => ({
                    type: 'scatter',
                    mode: 'markers',
                    name: `${tier} (${arr.length})`,
                    x: arr.map((p) => Number((p.churn_probability * 100).toFixed(1))),
                    y: arr.map((p) => p.estimated_clv),
                    text: arr.map(
                      (p) =>
                        `${p.external_customer_id}<br>Prob: ${(p.churn_probability * 100).toFixed(1)}%<br>CLV: $${p.estimated_clv.toLocaleString()}<br>Rev at Risk: $${p.revenue_at_risk.toLocaleString()}`
                    ),
                    hoverinfo: 'text',
                    marker: {
                      color: TIER_COLORS[tier],
                      opacity: 0.78,
                      size: arr.map((p) => Math.max(7, Math.min(24, Math.sqrt(p.revenue_at_risk) * 0.45))),
                    },
                  }))}
                layout={{
                  xaxis: { title: 'Calibrated Churn Probability (%)', range: [0, 102] },
                  yaxis: { title: '36-Month Estimated CLV ($)' },
                }}
              />
            ) : (
              <div className="h-[240px] flex items-center justify-center text-sm text-slate-500">
                Score customers in Churn Prediction to plot the CLV vs Churn Risk Matrix.
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
