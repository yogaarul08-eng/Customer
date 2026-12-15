import { useEffect, useState } from 'react';
import { Play, Users } from 'lucide-react';
import { api } from '../services/api';
import PlotlyChart from '../components/PlotlyChart';
import { DataOriginBanner, EmptyDatasetState } from '../components/ui/Common';

const CLUSTER_COLORS = ['#4f46e5', '#e11d48', '#10b981', '#f59e0b', '#0ea5e9', '#8b5cf6', '#14b8a6'];

export default function SegmentationPage({ activeDataset, onNavigate }) {
  const [segData, setSegData] = useState(null);
  const [nClusters, setNClusters] = useState('auto');
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!activeDataset?.id) {
      setSegData(null);
      return;
    }
    setLoading(true);
    setError('');
    api.ml
      .getSegments(activeDataset.id)
      .then(setSegData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [activeDataset?.id]);

  if (!activeDataset) {
    return <EmptyDatasetState onNavigateData={() => onNavigate('data')} />;
  }

  const handleRunSegmentation = async () => {
    setError('');
    setRunning(true);
    try {
      const payload = { n_clusters: nClusters === 'auto' ? null : Number(nClusters) };
      const res = await api.ml.segment(activeDataset.id, payload);
      setSegData({ ...res, has_segments: true });
    } catch (err) {
      setError(err.message || 'Customer segmentation failed.');
    } finally {
      setRunning(false);
    }
  };

  const hasSegments = Boolean(segData?.has_segments && segData?.profiles?.length);
  const profiles = segData?.profiles || [];
  const points = segData?.scatter_points || [];

  // Group scatter points by segment label
  const groupedPoints = {};
  for (const pt of points) {
    const key = pt.segment_label || `Segment ${pt.segment_id}`;
    if (!groupedPoints[key]) groupedPoints[key] = [];
    groupedPoints[key].push(pt);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Customer Segmentation Studio
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Discover behavioral &amp; financial cohorts via standardized K-Means clustering and PCA 2D projection.
        </p>
      </div>

      <DataOriginBanner dataset={activeDataset} />

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Controls */}
      <div className="saas-card p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-brand-50 dark:bg-brand-950/60 text-brand-600 dark:text-brand-400">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              K-Means Clustering Configuration
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Auto-selects optimal K (3–5) by Silhouette Score or lets you choose exact clusters
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <select
            value={nClusters}
            onChange={(e) => setNClusters(e.target.value)}
            className="saas-input w-auto text-xs font-medium"
          >
            <option value="auto">Auto K (Best Silhouette)</option>
            {[2, 3, 4, 5, 6].map((k) => (
              <option key={k} value={k}>
                K = {k} Clusters
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleRunSegmentation}
            disabled={running}
            className="saas-btn-primary"
          >
            <Play className="w-4 h-4" />
            {running ? 'Clustering Customers...' : 'Run Segmentation'}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="h-48 saas-card animate-pulse" />
      ) : !hasSegments ? (
        <div className="saas-card p-10 text-center text-sm text-slate-500">
          No segments computed yet for this dataset. Click <strong>Run Segmentation</strong> above to cluster customers.
        </div>
      ) : (
        <>
          {segData.silhouette_score !== undefined && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="saas-card p-4">
                <span className="text-slate-500 uppercase font-semibold">Clusters Identified</span>
                <p className="text-2xl font-bold mt-1">{segData.n_clusters}</p>
              </div>
              <div className="saas-card p-4">
                <span className="text-slate-500 uppercase font-semibold">Silhouette Score</span>
                <p className="text-2xl font-bold mt-1">{segData.silhouette_score}</p>
              </div>
              <div className="saas-card p-4">
                <span className="text-slate-500 uppercase font-semibold">PCA 2D Variance</span>
                <p className="text-2xl font-bold mt-1">
                  {((segData.explained_variance_2d || 0) * 100).toFixed(1)}%
                </p>
              </div>
            </div>
          )}

          {/* PCA Scatter + Churn by Segment */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="saas-card p-5">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-1">
                2D PCA Customer Cluster Map
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                Each point represents an individual customer projected onto top 2 principal components
              </p>
              <PlotlyChart
                height={340}
                data={Object.entries(groupedPoints).map(([label, pts], idx) => ({
                  type: 'scatter',
                  mode: 'markers',
                  name: label,
                  x: pts.map((p) => p.pca_x),
                  y: pts.map((p) => p.pca_y),
                  text: pts.map(
                    (p) =>
                      `${p.external_customer_id} (${label})<br>Actual Churn: ${p.actual_churn === 1 ? 'Yes' : 'No'}`
                  ),
                  hoverinfo: 'text',
                  marker: {
                    size: 7,
                    opacity: 0.82,
                    color: CLUSTER_COLORS[idx % CLUSTER_COLORS.length],
                  },
                }))}
                layout={{
                  xaxis: { title: 'Principal Component 1' },
                  yaxis: { title: 'Principal Component 2' },
                }}
              />
            </div>

            <div className="saas-card p-5">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-1">
                Segment Size &amp; Historical Churn Rate
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                Identify which customer cohorts exhibit disproportionate attrition
              </p>
              <PlotlyChart
                height={340}
                data={[
                  {
                    type: 'bar',
                    name: 'Historical Churn Rate (%)',
                    x: profiles.map((p) => p.segment_label),
                    y: profiles.map((p) => Number((p.churn_rate * 100).toFixed(1))),
                    marker: { color: '#e11d48' },
                  },
                  {
                    type: 'bar',
                    name: 'Portfolio Share (%)',
                    x: profiles.map((p) => p.segment_label),
                    y: profiles.map((p) => p.share_pct),
                    marker: { color: '#4f46e5' },
                  },
                ]}
                layout={{
                  barmode: 'group',
                  yaxis: { title: 'Percentage (%)' },
                }}
              />
            </div>
          </div>

          {/* Segment Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {profiles.map((prof, idx) => (
              <div key={prof.segment_id} className="saas-card p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: CLUSTER_COLORS[idx % CLUSTER_COLORS.length] }}
                    />
                    <h4 className="font-semibold text-slate-900 dark:text-white">
                      {prof.segment_label}
                    </h4>
                  </div>
                  <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                    {prof.customer_count} ({prof.share_pct}%)
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs py-2 border-y border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Observed Churn Rate</span>
                  <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                    {(prof.churn_rate * 100).toFixed(1)}%
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  {Object.entries(prof.feature_means || {})
                    .slice(0, 6)
                    .map(([k, v]) => (
                      <div key={k} className="truncate">
                        <span className="text-slate-500 block truncate">{k}</span>
                        <span className="font-mono font-semibold">{v}</span>
                      </div>
                    ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
