import { FlaskConical, ShieldCheck, AlertCircle } from 'lucide-react';

export function RiskTierBadge({ tier }) {
  const styles = {
    Critical: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70',
    High: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70',
    Medium: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800/70',
    Low: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70',
  };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
        styles[tier] || 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300'
      }`}
    >
      {tier}
    </span>
  );
}

export function DataOriginBadge({ isSample }) {
  if (isSample) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-900 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800">
        <FlaskConical className="w-3.5 h-3.5" />
        SAMPLE TEST DATA
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-900 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800">
      <ShieldCheck className="w-3.5 h-3.5" />
      UPLOADED LIVE DATA
    </span>
  );
}

export function DataOriginBanner({ dataset, subtitle }) {
  if (!dataset) return null;
  const isSample = dataset.source_type === 'sample';
  return (
    <div
      className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
        isSample
          ? 'bg-amber-50/80 border-amber-200 text-amber-950 dark:bg-amber-950/25 dark:border-amber-800/60 dark:text-amber-100'
          : 'bg-emerald-50/80 border-emerald-200 text-emerald-950 dark:bg-emerald-950/25 dark:border-emerald-800/60 dark:text-emerald-100'
      }`}
    >
      <div className="flex items-center gap-3">
        <DataOriginBadge isSample={isSample} />
        <div className="text-sm">
          <span className="font-semibold">{dataset.name}</span>
          <span className="mx-2 opacity-50">•</span>
          <span className="opacity-85">
            {subtitle ||
              (isSample
                ? 'Bundled sample dataset for testing & benchmarking — clearly separated from production uploads.'
                : 'User-uploaded dataset. All metrics and predictions reflect real database & ML pipeline outputs.')}
          </span>
        </div>
      </div>
      <div className="text-xs font-mono opacity-80">
        {dataset.row_count?.toLocaleString()} rows × {dataset.column_count} cols
      </div>
    </div>
  );
}

export function StatCard({ label, value, subtext, icon: Icon, accent = 'brand', badge }) {
  const accentMap = {
    brand: 'bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-400',
    emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400',
    rose: 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400',
    amber: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400',
    sky: 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400',
  };

  return (
    <div className="saas-card p-5 flex flex-col justify-between gap-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {label}
          </p>
          <p className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {value}
          </p>
        </div>
        {Icon && (
          <div className={`p-2.5 rounded-lg ${accentMap[accent] || accentMap.brand}`}>
            <Icon className="w-5 h-5" />
          </div>
        )}
      </div>
      {(subtext || badge) && (
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400">
          <span>{subtext}</span>
          {badge}
        </div>
      )}
    </div>
  );
}

export function EmptyDatasetState({ onNavigateData }) {
  return (
    <div className="saas-card p-10 text-center max-w-xl mx-auto my-8">
      <div className="w-12 h-12 rounded-xl bg-brand-50 dark:bg-brand-950/60 text-brand-600 dark:text-brand-400 flex items-center justify-center mx-auto mb-4">
        <AlertCircle className="w-6 h-6" />
      </div>
      <h3 className="text-lg font-semibold text-slate-900 dark:text-white">No Dataset Selected</h3>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
        Upload a customer CSV/Excel file or load one of the bundled sample datasets to start cleaning,
        training ML churn models, and generating SHAP + CLV insights.
      </p>
      {onNavigateData && (
        <button onClick={onNavigateData} className="saas-btn-primary mt-5">
          Go to Upload & Data Cleaning
        </button>
      )}
    </div>
  );
}
