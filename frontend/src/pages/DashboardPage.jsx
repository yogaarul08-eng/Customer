import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  DollarSign,
  HeartHandshake,
  ShieldAlert,
  TrendingDown,
  Users,
} from 'lucide-react';
import { api } from '../services/api';
import PlotlyChart from '../components/PlotlyChart';
import { DataOriginBanner, EmptyDatasetState, StatCard } from '../components/ui/Common';

const RISK_COLORS = {
  Critical: '#e11d48',
  High: '#f59e0b',
  Medium: '#0ea5e9',
  Low: '#10b981',
};

export default function DashboardPage({ activeDataset, onNavigate }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedCatCol, setSelectedCatCol] = useState('');

  useEffect(() => {
    if (!activeDataset?.id) {
      setData(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    api.analytics
      .getDashboard(activeDataset.id)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        const catKeys = Object.keys(res.categorical_breakdowns || {});
        setSelectedCatCol((prev) => (prev && catKeys.includes(prev) ? prev : catKeys[0] || ''));
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || 'Failed to load dashboard analytics.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeDataset?.id, activeDataset?.is_cleaned, activeDataset?.row_count]);

  if (!activeDataset) {
    return <EmptyDatasetState onNavigateData={() => onNavigate('data')} />;
  }

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-14 saas-card animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="h-32 saas-card animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="saas-card p-6 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const { dataset_overview: ov, model_status: ms, prediction_summary: ps } = data;
  const hasPreds = ps.has_predictions;
  const catKeys = Object.keys(data.categorical_breakdowns || {});
  const activeCatRows = selectedCatCol ? data.categorical_breakdowns[selectedCatCol] || [] : [];

  const riskTiers = ['Critical', 'High', 'Medium', 'Low'];
  const riskCounts = riskTiers.map((t) => ps.risk_distribution?.[t] || 0);
  const riskRev = riskTiers.map((t) => ps.risk_revenue_at_risk?.[t] || 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Business Analytics Dashboard
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Real-time portfolio overview separating historical ground truth from calibrated ML predictions.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!ms.has_trained_models && (
            <button onClick={() => onNavigate('models')} className="saas-btn-primary">
              <BrainCircuit className="w-4 h-4" />
              Train Churn Models
            </button>
          )}
          {ms.has_trained_models && !hasPreds && (
            <button onClick={() => onNavigate('predictions')} className="saas-btn-primary">
              <ShieldAlert className="w-4 h-4" />
              Run Batch Churn Scoring
            </button>
          )}
        </div>
      </div>

      <DataOriginBanner dataset={activeDataset} />

      {/* Explicit Pipeline Status Notice when not yet trained/scored */}
      {(!ms.has_trained_models || !hasPreds) && (
        <div className="saas-card p-4 border-l-4 border-l-brand-600 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-brand-600 shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-semibold text-slate-900 dark:text-white">
                {!ms.has_trained_models
                  ? 'No ML models trained yet for this dataset'
                  : 'Models trained — batch predictions have not been scored yet'}
              </p>
              <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                {!ms.has_trained_models
                  ? 'Customer360 AI never fabricates predictions. Train models in Model Lab and run batch scoring to populate calibrated probabilities, CLV, and revenue at risk.'
                  : `Best model (${ms.best_model_name}, ROC-AUC ${ms.best_roc_auc?.toFixed(3)}) is ready. Score your customers to unlock Risk Tiers, SHAP drivers, and Retention Playbooks.`}
              </p>
            </div>
          </div>
          <button
            onClick={() => onNavigate(!ms.has_trained_models ? 'models' : 'predictions')}
            className="saas-btn-secondary"
          >
            {!ms.has_trained_models ? 'Open Model Lab' : 'Score Customers'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Primary KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="Historical Customer Base"
          value={ov.row_count.toLocaleString()}
          subtext={`Historical churn: ${ov.historical_churn_rate !== null ? (ov.historical_churn_rate * 100).toFixed(1) + '%' : 'N/A'} (${ov.historical_churned_count} churned)`}
          icon={Users}
          accent="brand"
          badge={<span className="font-mono">{ov.completeness_pct}% complete</span>}
        />

        <StatCard
          label="Predicted At-Risk Churners"
          value={hasPreds ? ps.predicted_churn_count.toLocaleString() : 'Not Scored'}
          subtext={
            hasPreds
              ? `Predicted rate: ${(ps.predicted_churn_rate * 100).toFixed(1)}% • Avg prob: ${(ps.avg_churn_probability * 100).toFixed(1)}%`
              : 'Run batch scoring to compute calibrated predictions'
          }
          icon={TrendingDown}
          accent="rose"
          badge={
            ms.has_trained_models ? (
              <span className="text-brand-600 dark:text-brand-400 font-semibold">
                AUC {ms.best_roc_auc?.toFixed(3)}
              </span>
            ) : null
          }
        />

        <StatCard
          label="36-Month Revenue at Risk"
          value={hasPreds ? `$${ps.total_revenue_at_risk.toLocaleString()}` : 'Not Scored'}
          subtext={
            hasPreds
              ? `Across $${ps.total_estimated_clv.toLocaleString()} total projected CLV`
              : 'CLV & revenue at risk calculated after scoring'
          }
          icon={DollarSign}
          accent="amber"
        />

        <StatCard
          label="Retention Recovery Potential"
          value={hasPreds ? `$${ps.retention_potential_saved_revenue.toLocaleString()}` : 'Not Scored'}
          subtext={
            ms.has_trained_models
              ? `Best model: ${ms.best_model_name}${ms.is_calibrated ? ' (Calibrated)' : ''}`
              : 'Train a model to generate playbooks'
          }
          icon={HeartHandshake}
          accent="emerald"
        />
      </div>

      {/* Charts Row 1: Predictions Risk & Probability Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="saas-card p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Customer Risk Tier Breakdown
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Calibrated probability tiers: Critical (≥75%), High (55–74%), Medium (35–54%), Low (&lt;35%)
              </p>
            </div>
          </div>
          {hasPreds ? (
            <PlotlyChart
              height={300}
              data={[
                {
                  type: 'pie',
                  hole: 0.56,
                  labels: riskTiers,
                  values: riskCounts,
                  marker: { colors: riskTiers.map((t) => RISK_COLORS[t]) },
                  textinfo: 'label+percent',
                  hovertemplate: '%{label}: %{value} customers (%{percent})<extra></extra>',
                },
              ]}
              layout={{
                margin: { t: 16, b: 28, l: 16, r: 16 },
                showlegend: true,
              }}
            />
          ) : (
            <div className="h-[300px] flex flex-col items-center justify-center text-center text-sm text-slate-500 dark:text-slate-400">
              <Activity className="w-8 h-8 mb-2 opacity-40" />
              No predictions scored yet. Run batch predictions to inspect risk tiers.
            </div>
          )}
        </div>

        <div className="saas-card p-5">
          <div className="mb-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Revenue at Risk by Tier &amp; Probability Distribution
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Calibrated churn probability histogram vs financial exposure
            </p>
          </div>
          {hasPreds ? (
            <PlotlyChart
              height={300}
              data={[
                {
                  type: 'bar',
                  name: 'Customers',
                  x: ps.probability_histogram.map((b) => b.range),
                  y: ps.probability_histogram.map((b) => b.count),
                  marker: { color: '#6366f1', opacity: 0.88 },
                  hovertemplate: 'Prob %{x}: %{y} customers<extra></extra>',
                },
              ]}
              layout={{
                xaxis: { title: 'Calibrated Churn Probability Bucket' },
                yaxis: { title: 'Customer Count' },
                showlegend: false,
              }}
            />
          ) : (
            <div className="h-[300px] flex flex-col items-center justify-center text-center text-sm text-slate-500 dark:text-slate-400">
              <Activity className="w-8 h-8 mb-2 opacity-40" />
              Probability distribution appears once batch predictions are generated.
            </div>
          )}
        </div>
      </div>

      {/* Charts Row 2: Tenure Cohorts & Categorical Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="saas-card p-5">
          <div className="mb-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Tenure Cohort Churn Analysis
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Historical churn rate compared against predicted churn probability across tenure bands
            </p>
          </div>
          {data.tenure_cohorts?.length > 0 ? (
            <PlotlyChart
              height={310}
              data={[
                {
                  type: 'bar',
                  name: 'Historical Churn Rate (%)',
                  x: data.tenure_cohorts.map((c) => c.cohort),
                  y: data.tenure_cohorts.map((c) => Number((c.historical_churn_rate * 100).toFixed(1))),
                  marker: { color: '#64748b' },
                },
                ...(hasPreds
                  ? [
                      {
                        type: 'scatter',
                        mode: 'lines+markers',
                        name: 'Avg Predicted Churn Prob (%)',
                        x: data.tenure_cohorts.map((c) => c.cohort),
                        y: data.tenure_cohorts.map((c) =>
                          c.avg_predicted_prob !== null ? Number((c.avg_predicted_prob * 100).toFixed(1)) : null
                        ),
                        line: { color: '#e11d48', width: 3 },
                        marker: { size: 8 },
                      },
                    ]
                  : []),
              ]}
              layout={{
                yaxis: { title: 'Rate / Probability (%)' },
              }}
            />
          ) : (
            <div className="h-[310px] flex items-center justify-center text-sm text-slate-500">
              No tenure column detected in this dataset.
            </div>
          )}
        </div>

        <div className="saas-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Segment / Categorical Cohort Breakdown
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Historical churn &amp; revenue exposure by feature category
              </p>
            </div>
            {catKeys.length > 0 && (
              <select
                value={selectedCatCol}
                onChange={(e) => setSelectedCatCol(e.target.value)}
                className="saas-input w-auto py-1 text-xs font-medium"
              >
                {catKeys.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            )}
          </div>
          {activeCatRows.length > 0 ? (
            <PlotlyChart
              height={310}
              data={[
                {
                  type: 'bar',
                  name: 'Historical Churn (%)',
                  x: activeCatRows.map((r) => r.category),
                  y: activeCatRows.map((r) => Number((r.historical_churn_rate * 100).toFixed(1))),
                  marker: { color: '#4f46e5' },
                },
                ...(hasPreds
                  ? [
                      {
                        type: 'bar',
                        name: 'Avg Predicted Prob (%)',
                        x: activeCatRows.map((r) => r.category),
                        y: activeCatRows.map((r) =>
                          r.avg_predicted_prob !== null ? Number((r.avg_predicted_prob * 100).toFixed(1)) : 0
                        ),
                        marker: { color: '#f59e0b' },
                      },
                    ]
                  : []),
              ]}
              layout={{
                barmode: 'group',
                yaxis: { title: 'Churn Rate (%)' },
              }}
            />
          ) : (
            <div className="h-[310px] flex items-center justify-center text-sm text-slate-500">
              No categorical features available for cohort breakdown.
            </div>
          )}
        </div>
      </div>

      {/* Row 3: Global SHAP + Revenue at Risk */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="saas-card p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Top Global SHAP Churn Drivers
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Mean absolute SHAP impact from best model ({ms.best_model_name || 'None'})
              </p>
            </div>
            {ms.has_trained_models && (
              <button onClick={() => onNavigate('explainability')} className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline">
                Deep Dive →
              </button>
            )}
          </div>
          {ms.global_shap?.length > 0 ? (
            <PlotlyChart
              height={280}
              data={[
                {
                  type: 'bar',
                  orientation: 'h',
                  y: [...ms.global_shap].slice(0, 8).reverse().map((d) => d.feature),
                  x: [...ms.global_shap].slice(0, 8).reverse().map((d) => d.mean_abs_shap),
                  marker: {
                    color: [...ms.global_shap]
                      .slice(0, 8)
                      .reverse()
                      .map((d) => (d.mean_signed_shap >= 0 ? '#6366f1' : '#0ea5e9')),
                  },
                },
              ]}
              layout={{
                margin: { l: 140, r: 20, t: 16, b: 36 },
                xaxis: { title: 'Mean |SHAP Value|' },
                showlegend: false,
              }}
            />
          ) : (
            <div className="h-[280px] flex items-center justify-center text-sm text-slate-500">
              Train a model to compute global SHAP feature attributions.
            </div>
          )}
        </div>

        <div className="saas-card p-5">
          <div className="mb-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              36-Month Revenue at Risk by Risk Tier
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Discounted CLV × calibrated churn probability exposure ($)
            </p>
          </div>
          {hasPreds ? (
            <PlotlyChart
              height={280}
              data={[
                {
                  type: 'bar',
                  x: riskTiers,
                  y: riskRev,
                  marker: { color: riskTiers.map((t) => RISK_COLORS[t]) },
                  hovertemplate: '%{x}: $%{y:,.2f}<extra></extra>',
                },
              ]}
              layout={{
                yaxis: { title: 'Revenue at Risk ($)' },
                showlegend: false,
              }}
            />
          ) : (
            <div className="h-[280px] flex items-center justify-center text-sm text-slate-500">
              Score predictions to quantify revenue at risk per tier.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
