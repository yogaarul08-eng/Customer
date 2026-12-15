import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, HeartHandshake } from 'lucide-react';
import { api } from '../services/api';
import { DataOriginBanner, EmptyDatasetState, RiskTierBadge } from '../components/ui/Common';

const STATUS_OPTIONS = ['Recommended', 'In Progress', 'Completed', 'Dismissed'];

export default function RetentionPage({ activeDataset, onNavigate }) {
  const [actions, setActions] = useState([]);
  const [totalSaved, setTotalSaved] = useState(0);
  const [statusFilter, setStatusFilter] = useState('All');
  const [priorityFilter, setPriorityFilter] = useState('All');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadActions = useCallback(async () => {
    if (!activeDataset?.id) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.predictions.listRetentionActions(activeDataset.id, {
        status: statusFilter,
        priority: priorityFilter,
        limit: 200,
      });
      setActions(res.items || []);
      setTotalSaved(res.total_estimated_saved_revenue || 0);
    } catch (err) {
      setError(err.message || 'Failed to load retention actions.');
    } finally {
      setLoading(false);
    }
  }, [activeDataset?.id, statusFilter, priorityFilter]);

  useEffect(() => {
    loadActions();
  }, [loadActions]);

  if (!activeDataset) {
    return <EmptyDatasetState onNavigateData={() => onNavigate('data')} />;
  }

  const handleStatusChange = async (actionId, newStatus) => {
    setError('');
    try {
      await api.predictions.updateRetentionStatus(actionId, newStatus);
      setActions((prev) =>
        prev.map((a) => (a.id === actionId ? { ...a, status: newStatus } : a))
      );
    } catch (err) {
      setError(err.message || 'Failed to update action status.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Retention Recommendation Engine
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          SHAP-driver-aware retention playbooks prioritized by estimated recoverable CLV.
        </p>
      </div>

      <DataOriginBanner dataset={activeDataset} />

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Summary & Filters */}
      <div className="saas-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
            <HeartHandshake className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs uppercase font-semibold text-slate-500">
              Filtered Recoverable Revenue Potential
            </p>
            <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              ${totalSaved.toLocaleString()}
              <span className="text-xs font-normal text-slate-500 ml-2">
                across {actions.length} actions
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="saas-input w-auto text-xs font-medium"
          >
            {['All', 'Critical', 'High', 'Medium', 'Low'].map((p) => (
              <option key={p} value={p}>
                Priority: {p}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="saas-input w-auto text-xs font-medium"
          >
            {['All', ...STATUS_OPTIONS].map((s) => (
              <option key={s} value={s}>
                Status: {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <div className="h-48 saas-card animate-pulse" />
      ) : actions.length === 0 ? (
        <div className="saas-card p-10 text-center text-sm text-slate-500">
          No retention actions generated yet. Run batch scoring in{' '}
          <button
            type="button"
            onClick={() => onNavigate('predictions')}
            className="text-brand-600 dark:text-brand-400 font-semibold hover:underline"
          >
            Churn Prediction &amp; Risk
          </button>{' '}
          to generate tailored playbooks.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {actions.map((act) => (
            <div key={act.id} className="saas-card p-5 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-xs font-mono font-semibold text-brand-600 dark:text-brand-400">
                      {act.external_customer_id}
                    </span>
                    <span className="mx-2 text-slate-300 dark:text-slate-700">•</span>
                    <span className="text-xs text-slate-500">{act.category}</span>
                  </div>
                  <RiskTierBadge tier={act.priority} />
                </div>

                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {act.action_title}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {act.rationale}
                </p>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    +${act.estimated_saved_revenue.toLocaleString()} est. saved
                  </span>
                  <span className="text-slate-400">(-{act.expected_impact_pct}% churn)</span>
                </div>

                <div className="flex items-center gap-1.5">
                  {act.status === 'Completed' && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  )}
                  <select
                    value={act.status}
                    onChange={(e) => handleStatusChange(act.id, e.target.value)}
                    className="saas-input py-1 px-2 text-xs w-auto font-medium"
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
