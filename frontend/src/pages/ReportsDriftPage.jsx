import { useEffect, useState } from 'react';
import { Activity, Download, FileJson, FileSpreadsheet, Radar } from 'lucide-react';
import { api } from '../services/api';
import PlotlyChart from '../components/PlotlyChart';
import { DataOriginBanner, EmptyDatasetState, RiskTierBadge } from '../components/ui/Common';

export default function ReportsDriftPage({ datasets, activeDataset, onNavigate }) {
  const [report, setReport] = useState(null);
  const [drift, setDrift] = useState(null);
  const [compareDatasetId, setCompareDatasetId] = useState('');
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!activeDataset?.id) {
      setReport(null);
      setDrift(null);
      return;
    }
    setCompareDatasetId(String(activeDataset.id));
    setLoading(true);
    setError('');
    api.reports
      .getExecutiveSummary(activeDataset.id)
      .then((res) => {
        setReport(res);
        setDrift(res.drift_monitoring);
      })
      .catch((err) => setError(err.message || 'Failed to load executive report.'))
      .finally(() => setLoading(false));
  }, [activeDataset?.id]);

  if (!activeDataset) {
    return <EmptyDatasetState onNavigateData={() => onNavigate('data')} />;
  }

  const handleCompareDrift = async (targetId) => {
    setCompareDatasetId(targetId);
    setError('');
    try {
      const res = await api.ml.getDrift(activeDataset.id, Number(targetId));
      setDrift(res);
    } catch (err) {
      setError(err.message || 'Could not compute drift comparison.');
    }
  };

  const handleExportCsv = async () => {
    setExporting(true);
    setError('');
    try {
      await api.reports.downloadCsv(activeDataset.id);
    } catch (err) {
      setError(err.message || 'CSV export failed.');
    } finally {
      setExporting(false);
    }
  };

  const handleExportJson = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `customer360_executive_report_${activeDataset.id}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const driftColor = (psi) => (psi >= 0.25 ? '#e11d48' : psi >= 0.1 ? '#f59e0b' : '#10b981');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Executive Reports &amp; PSI Drift Monitoring
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Export scored customer predictions, audit model stability via Population Stability Index (PSI), and review revenue exposure.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={exporting}
            className="saas-btn-primary"
          >
            <Download className="w-4 h-4" />
            {exporting ? 'Exporting CSV...' : 'Export Predictions CSV'}
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            disabled={!report}
            className="saas-btn-secondary"
          >
            <FileJson className="w-4 h-4" />
            Download Executive JSON
          </button>
        </div>
      </div>

      <DataOriginBanner dataset={activeDataset} />

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading || !report ? (
        <div className="h-48 saas-card animate-pulse" />
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div className="saas-card p-4">
              <span className="text-slate-500 uppercase font-semibold">Scored Customers</span>
              <p className="text-2xl font-bold mt-1">{report.prediction_kpis.total_scored}</p>
            </div>
            <div className="saas-card p-4">
              <span className="text-slate-500 uppercase font-semibold">Predicted Churners</span>
              <p className="text-2xl font-bold mt-1 text-rose-600 dark:text-rose-400">
                {report.prediction_kpis.predicted_churners}
              </p>
            </div>
            <div className="saas-card p-4">
              <span className="text-slate-500 uppercase font-semibold">Revenue at Risk</span>
              <p className="text-2xl font-bold mt-1">
                ${report.prediction_kpis.total_revenue_at_risk.toLocaleString()}
              </p>
            </div>
            <div className="saas-card p-4">
              <span className="text-slate-500 uppercase font-semibold">Drift Status</span>
              <p className="text-lg font-bold mt-1.5 flex items-center gap-1.5">
                <Radar className="w-4 h-4 text-brand-500" />
                {drift?.overall_status || 'N/A'}
              </p>
            </div>
          </div>

          {/* Drift Monitoring Section */}
          <div className="saas-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <Activity className="w-5 h-5 text-brand-600" />
                  Feature Distribution Drift Monitor (PSI)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  PSI &lt; 0.10 Stable • 0.10–0.25 Moderate Shift • ≥ 0.25 Significant Drift (Retrain Recommended)
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500 font-medium">Compare Baseline Against:</span>
                <select
                  value={compareDatasetId}
                  onChange={(e) => handleCompareDrift(e.target.value)}
                  className="saas-input w-auto text-xs font-medium"
                >
                  {datasets.map((ds) => (
                    <option key={ds.id} value={ds.id}>
                      {ds.name} ({ds.source_type})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {drift?.features?.length > 0 ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <PlotlyChart
                  height={280}
                  data={[
                    {
                      type: 'bar',
                      x: drift.features.map((f) => f.feature),
                      y: drift.features.map((f) => f.psi),
                      marker: { color: drift.features.map((f) => driftColor(f.psi)) },
                    },
                  ]}
                  layout={{
                    yaxis: { title: 'PSI Score' },
                    shapes: [
                      {
                        type: 'line',
                        y0: 0.1,
                        y1: 0.1,
                        x0: -0.5,
                        x1: drift.features.length - 0.5,
                        line: { color: '#f59e0b', dash: 'dot', width: 1.5 },
                      },
                      {
                        type: 'line',
                        y0: 0.25,
                        y1: 0.25,
                        x0: -0.5,
                        x1: drift.features.length - 0.5,
                        line: { color: '#e11d48', dash: 'dash', width: 1.5 },
                      },
                    ],
                    showlegend: false,
                  }}
                />

                <div className="overflow-x-auto max-h-[280px]">
                  <table className="w-full text-xs text-left">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase">
                      <tr>
                        <th className="py-2 pr-3">Feature</th>
                        <th className="py-2 pr-3">PSI</th>
                        <th className="py-2 pr-3">Train Mean</th>
                        <th className="py-2 pr-3">Current Mean</th>
                        <th className="py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {drift.features.map((f) => (
                        <tr key={f.feature}>
                          <td className="py-2 pr-3 font-mono font-semibold">{f.feature}</td>
                          <td className="py-2 pr-3 font-mono">{f.psi.toFixed(4)}</td>
                          <td className="py-2 pr-3 font-mono">{f.train_mean}</td>
                          <td className="py-2 pr-3 font-mono">{f.current_mean}</td>
                          <td className="py-2">
                            <span
                              className={`px-2 py-0.5 rounded-full font-semibold ${
                                f.psi >= 0.25
                                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                  : f.psi >= 0.1
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              }`}
                            >
                              {f.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="py-8 text-center text-sm text-slate-500">
                Train a model first to establish a training reference distribution for PSI drift monitoring.
              </div>
            )}
          </div>

          {/* Top At-Risk Customers Table */}
          <div className="saas-card p-6">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-brand-500" />
              Top 15 Accounts by Revenue at Risk
            </h3>
            {report.top_at_risk_customers?.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
                      <th className="py-2 pr-4">Customer ID</th>
                      <th className="py-2 pr-4">Churn Probability</th>
                      <th className="py-2 pr-4">Risk Tier</th>
                      <th className="py-2 pr-4">Estimated CLV</th>
                      <th className="py-2 pr-4">Revenue at Risk</th>
                      <th className="py-2">Top SHAP Driver</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {report.top_at_risk_customers.map((c) => (
                      <tr key={c.external_customer_id}>
                        <td className="py-2.5 pr-4 font-mono text-xs font-semibold">
                          {c.external_customer_id}
                        </td>
                        <td className="py-2.5 pr-4 font-mono">
                          {(c.churn_probability * 100).toFixed(1)}%
                        </td>
                        <td className="py-2.5 pr-4">
                          <RiskTierBadge tier={c.risk_tier} />
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-xs">
                          ${c.estimated_clv.toLocaleString()}
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-xs font-bold text-rose-600 dark:text-rose-400">
                          ${c.revenue_at_risk.toLocaleString()}
                        </td>
                        <td className="py-2.5 text-xs text-slate-600 dark:text-slate-300">
                          {c.top_driver || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-slate-500 py-6 text-center">
                No scored customers yet. Run batch scoring to populate the executive at-risk table.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
