import { useEffect, useState } from 'react';
import { Award, BrainCircuit, CheckCircle2, Play, ShieldCheck } from 'lucide-react';
import { api } from '../services/api';
import PlotlyChart from '../components/PlotlyChart';
import { DataOriginBanner, EmptyDatasetState } from '../components/ui/Common';

const AVAILABLE_MODELS = [
  { key: 'logistic_regression', label: 'Logistic Regression' },
  { key: 'random_forest', label: 'Random Forest' },
  { key: 'gradient_boosting', label: 'Gradient Boosting' },
  { key: 'xgboost', label: 'XGBoost Classifier' },
];

const MODEL_COLORS = ['#4f46e5', '#10b981', '#f59e0b', '#e11d48'];

export default function ModelLabPage({ activeDataset, onNavigate }) {
  const [models, setModels] = useState([]);
  const [selectedModels, setSelectedModels] = useState(AVAILABLE_MODELS.map((m) => m.key));
  const [calibration, setCalibration] = useState('sigmoid');
  const [testSize, setTestSize] = useState(0.2);
  const [showHp, setShowHp] = useState(false);
  const [hyperparams, setHyperparams] = useState({
    logistic_regression: { C: 1.0 },
    random_forest: { n_estimators: 160, max_depth: 10 },
    gradient_boosting: { n_estimators: 140, learning_rate: 0.06, max_depth: 4 },
    xgboost: { n_estimators: 160, learning_rate: 0.06, max_depth: 4 },
  });
  const [training, setTraining] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeModelId, setActiveModelId] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!activeDataset?.id) {
      setModels([]);
      return;
    }
    setLoading(true);
    setError('');
    api.ml
      .listModels(activeDataset.id)
      .then((res) => {
        setModels(res);
        const best = res.find((m) => m.is_best) || res[0];
        setActiveModelId(best?.id || null);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [activeDataset?.id]);

  if (!activeDataset) {
    return <EmptyDatasetState onNavigateData={() => onNavigate('data')} />;
  }

  const toggleModelKey = (key) => {
    setSelectedModels((prev) =>
      prev.includes(key) ? (prev.length > 1 ? prev.filter((k) => k !== key) : prev) : [...prev, key]
    );
  };

  const handleTrain = async () => {
    setError('');
    setTraining(true);
    try {
      const trained = await api.ml.train(activeDataset.id, {
        model_names: selectedModels,
        calibration_method: calibration,
        test_size: testSize,
        hyperparameters: hyperparams,
      });
      setModels(trained);
      const best = trained.find((m) => m.is_best) || trained[0];
      setActiveModelId(best?.id || null);
    } catch (err) {
      setError(err.message || 'Model training failed.');
    } finally {
      setTraining(false);
    }
  };

  const inspectedModel = models.find((m) => m.id === activeModelId) || models[0];
  const leakageChecks = inspectedModel?.metrics_json?.leakage_checks;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Model Training &amp; Evaluation Lab
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Train, calibrate, and benchmark Scikit-learn &amp; XGBoost churn classifiers with strict leakage prevention.
          </p>
        </div>
        {models.length > 0 && (
          <button onClick={() => onNavigate('predictions')} className="saas-btn-secondary">
            Score Customers with Best Model →
          </button>
        )}
      </div>

      <DataOriginBanner dataset={activeDataset} />

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Training Controls */}
      <div className="saas-card p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-brand-50 dark:bg-brand-950/60 text-brand-600 dark:text-brand-400">
              <BrainCircuit className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Configure Multi-Model Training Pipeline
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Raw data is split into train/test first; imputation, scaling, one-hot encoding, CV, and calibration fit strictly on train folds.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleTrain}
            disabled={training}
            className="saas-btn-primary"
          >
            <Play className="w-4 h-4" />
            {training ? 'Training & Calibrating Models...' : 'Train & Evaluate Models'}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="lg:col-span-2">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-2">
              Algorithms to Train &amp; Compare
            </label>
            <div className="flex flex-wrap gap-2.5">
              {AVAILABLE_MODELS.map((m) => {
                const checked = selectedModels.includes(m.key);
                return (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => toggleModelKey(m.key)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition ${
                      checked
                        ? 'bg-brand-50 border-brand-500 text-brand-700 dark:bg-brand-950/70 dark:text-brand-300 dark:border-brand-500'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                Probability Calibration
              </label>
              <select
                value={calibration}
                onChange={(e) => setCalibration(e.target.value)}
                className="saas-input text-xs"
              >
                <option value="sigmoid">Platt Scaling (Sigmoid)</option>
                <option value="isotonic">Isotonic Regression</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                Holdout Test Split ({Math.round(testSize * 100)}%)
              </label>
              <input
                type="range"
                min="0.15"
                max="0.35"
                step="0.05"
                value={testSize}
                onChange={(e) => setTestSize(Number(e.target.value))}
                className="w-full accent-brand-600 mt-2"
              />
            </div>
          </div>
        </div>

        {/* Hyperparameter Configuration Drawer */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setShowHp((v) => !v)}
            className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline"
          >
            {showHp ? 'Hide Hyperparameter Controls ▲' : 'Configure Model Hyperparameters ▼'}
          </button>
          {showHp && (
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2">
                <p className="font-semibold">Logistic Regression</p>
                <label className="block text-slate-500">
                  Inverse Reg (C)
                  <input
                    type="number"
                    step="0.1"
                    min="0.05"
                    max="50"
                    value={hyperparams.logistic_regression.C}
                    onChange={(e) =>
                      setHyperparams((h) => ({
                        ...h,
                        logistic_regression: { C: Number(e.target.value) },
                      }))
                    }
                    className="saas-input mt-1 py-1 text-xs"
                  />
                </label>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2">
                <p className="font-semibold">Random Forest</p>
                <label className="block text-slate-500">
                  Trees (n_estimators)
                  <input
                    type="number"
                    min="30"
                    max="400"
                    value={hyperparams.random_forest.n_estimators}
                    onChange={(e) =>
                      setHyperparams((h) => ({
                        ...h,
                        random_forest: { ...h.random_forest, n_estimators: Number(e.target.value) },
                      }))
                    }
                    className="saas-input mt-1 py-1 text-xs"
                  />
                </label>
                <label className="block text-slate-500">
                  Max Depth
                  <input
                    type="number"
                    min="2"
                    max="25"
                    value={hyperparams.random_forest.max_depth}
                    onChange={(e) =>
                      setHyperparams((h) => ({
                        ...h,
                        random_forest: { ...h.random_forest, max_depth: Number(e.target.value) },
                      }))
                    }
                    className="saas-input mt-1 py-1 text-xs"
                  />
                </label>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2">
                <p className="font-semibold">Gradient Boosting</p>
                <label className="block text-slate-500">
                  Estimators
                  <input
                    type="number"
                    min="30"
                    max="350"
                    value={hyperparams.gradient_boosting.n_estimators}
                    onChange={(e) =>
                      setHyperparams((h) => ({
                        ...h,
                        gradient_boosting: { ...h.gradient_boosting, n_estimators: Number(e.target.value) },
                      }))
                    }
                    className="saas-input mt-1 py-1 text-xs"
                  />
                </label>
                <label className="block text-slate-500">
                  Learning Rate
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="0.5"
                    value={hyperparams.gradient_boosting.learning_rate}
                    onChange={(e) =>
                      setHyperparams((h) => ({
                        ...h,
                        gradient_boosting: { ...h.gradient_boosting, learning_rate: Number(e.target.value) },
                      }))
                    }
                    className="saas-input mt-1 py-1 text-xs"
                  />
                </label>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2">
                <p className="font-semibold">XGBoost Classifier</p>
                <label className="block text-slate-500">
                  Estimators
                  <input
                    type="number"
                    min="30"
                    max="400"
                    value={hyperparams.xgboost.n_estimators}
                    onChange={(e) =>
                      setHyperparams((h) => ({
                        ...h,
                        xgboost: { ...h.xgboost, n_estimators: Number(e.target.value) },
                      }))
                    }
                    className="saas-input mt-1 py-1 text-xs"
                  />
                </label>
                <label className="block text-slate-500">
                  Learning Rate
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="0.5"
                    value={hyperparams.xgboost.learning_rate}
                    onChange={(e) =>
                      setHyperparams((h) => ({
                        ...h,
                        xgboost: { ...h.xgboost, learning_rate: Number(e.target.value) },
                      }))
                    }
                    className="saas-input mt-1 py-1 text-xs"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Anti-Leakage Verification Strip */}
        {leakageChecks && (
          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="w-4 h-4" />
              Anti-Leakage Audit Passed:
            </span>
            {[
              leakageChecks.split_before_preprocessing && 'Split Before Preprocessing',
              leakageChecks.id_column_excluded && 'ID Column Excluded',
              leakageChecks.cv_inside_pipeline && 'Stratified CV Inside Pipeline',
              leakageChecks.calibrated_on_train_only && 'Calibrated Strictly on Train Fold',
            ]
              .filter(Boolean)
              .map((txt) => (
                <span
                  key={txt}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60"
                >
                  <CheckCircle2 className="w-3 h-3" />
                  {txt}
                </span>
              ))}
          </div>
        )}
      </div>

      {loading ? (
        <div className="h-48 saas-card animate-pulse" />
      ) : models.length === 0 ? (
        <div className="saas-card p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          No models trained for this dataset yet. Click <strong>Train &amp; Evaluate Models</strong> above to benchmark Logistic Regression, Random Forest, Gradient Boosting, and XGBoost.
        </div>
      ) : (
        <>
          {/* Leaderboard Table */}
          <div className="saas-card p-6">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-4">
              Held-Out Test Leaderboard ({models[0]?.metrics_json?.train_rows} train / {models[0]?.metrics_json?.test_rows} test rows)
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
                    <th className="py-2.5 pr-4">Model</th>
                    <th className="py-2.5 pr-4">ROC-AUC</th>
                    <th className="py-2.5 pr-4">PR-AUC</th>
                    <th className="py-2.5 pr-4">F1-Score</th>
                    <th className="py-2.5 pr-4">Precision</th>
                    <th className="py-2.5 pr-4">Recall</th>
                    <th className="py-2.5 pr-4">Brier Score</th>
                    <th className="py-2.5 pr-4">CV ROC-AUC</th>
                    <th className="py-2.5 text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {models.map((m) => {
                    const mt = m.metrics_json;
                    const selected = inspectedModel?.id === m.id;
                    return (
                      <tr
                        key={m.id}
                        className={
                          selected
                            ? 'bg-brand-50/50 dark:bg-brand-950/25'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td className="py-3 pr-4 font-semibold flex items-center gap-2">
                          {m.display_name}
                          <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                            v{m.version || 1}
                          </span>
                          {m.is_best && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                              <Award className="w-3 h-3" />
                              Best
                            </span>
                          )}
                        </td>
                        <td className="py-3 pr-4 font-mono font-semibold">{mt.roc_auc.toFixed(4)}</td>
                        <td className="py-3 pr-4 font-mono">{mt.pr_auc.toFixed(4)}</td>
                        <td className="py-3 pr-4 font-mono">{mt.f1_score.toFixed(4)}</td>
                        <td className="py-3 pr-4 font-mono">{mt.precision.toFixed(4)}</td>
                        <td className="py-3 pr-4 font-mono">{mt.recall.toFixed(4)}</td>
                        <td className="py-3 pr-4 font-mono">{mt.brier_score.toFixed(4)}</td>
                        <td className="py-3 pr-4 font-mono text-xs text-slate-500">
                          {mt.cv_roc_auc_mean.toFixed(3)} ± {mt.cv_roc_auc_std.toFixed(3)}
                        </td>
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setActiveModelId(m.id)}
                            className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline"
                          >
                            {selected ? 'Inspecting' : 'View Curves'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Multi-Model ROC + PR + Calibration Curves */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="saas-card p-5">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-1">
                ROC Curve Comparison (Held-Out Test)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                True Positive Rate vs False Positive Rate
              </p>
              <PlotlyChart
                height={320}
                data={[
                  ...models.map((m, idx) => ({
                    type: 'scatter',
                    mode: 'lines',
                    name: `${m.display_name} (${m.metrics_json.roc_auc.toFixed(3)})`,
                    x: m.metrics_json.roc_curve.fpr,
                    y: m.metrics_json.roc_curve.tpr,
                    line: { width: m.is_best ? 3 : 2, color: MODEL_COLORS[idx % MODEL_COLORS.length] },
                  })),
                  {
                    type: 'scatter',
                    mode: 'lines',
                    name: 'Random Baseline',
                    x: [0, 1],
                    y: [0, 1],
                    line: { dash: 'dash', color: '#94a3b8', width: 1.5 },
                  },
                ]}
                layout={{
                  xaxis: { title: 'False Positive Rate', range: [0, 1] },
                  yaxis: { title: 'True Positive Rate', range: [0, 1.03] },
                }}
              />
            </div>

            <div className="saas-card p-5">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-1">
                Probability Calibration (Reliability Curve)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                Closer to the diagonal means predicted probabilities match real observed churn frequency ({models[0]?.calibration_method})
              </p>
              <PlotlyChart
                height={320}
                data={[
                  ...models.map((m, idx) => ({
                    type: 'scatter',
                    mode: 'lines+markers',
                    name: `${m.display_name} (Brier ${m.metrics_json.brier_score.toFixed(3)})`,
                    x: m.metrics_json.calibration_curve.prob_pred,
                    y: m.metrics_json.calibration_curve.prob_true,
                    line: { width: 2.5, color: MODEL_COLORS[idx % MODEL_COLORS.length] },
                  })),
                  {
                    type: 'scatter',
                    mode: 'lines',
                    name: 'Perfect Calibration',
                    x: [0, 1],
                    y: [0, 1],
                    line: { dash: 'dash', color: '#94a3b8', width: 1.5 },
                  },
                ]}
                layout={{
                  xaxis: { title: 'Mean Predicted Probability', range: [0, 1] },
                  yaxis: { title: 'Observed Churn Fraction', range: [0, 1] },
                }}
              />
            </div>
          </div>

          {/* Inspected Model: Confusion Matrix + Global SHAP */}
          {inspectedModel && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="saas-card p-5">
                <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-1">
                  Confusion Matrix — {inspectedModel.display_name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                  Held-out test classification at 0.50 calibrated threshold
                </p>
                <PlotlyChart
                  height={290}
                  data={[
                    {
                      type: 'heatmap',
                      z: inspectedModel.metrics_json.confusion_matrix,
                      x: ['Predicted Retained (0)', 'Predicted Churn (1)'],
                      y: ['Actual Retained (0)', 'Actual Churn (1)'],
                      colorscale: 'Blues',
                      showscale: false,
                      text: inspectedModel.metrics_json.confusion_matrix.map((row) =>
                        row.map((v) => String(v))
                      ),
                      texttemplate: '<b>%{text}</b>',
                      textfont: { size: 18 },
                      hovertemplate: '%{y} / %{x}: %{z}<extra></extra>',
                    },
                  ]}
                  layout={{
                    margin: { l: 140, r: 30, t: 24, b: 48 },
                    yaxis: { autorange: 'reversed' },
                  }}
                />
              </div>

              <div className="saas-card p-5">
                <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-1">
                  Global SHAP Importance — {inspectedModel.display_name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                  Top features driving predictions (aggregated back from one-hot columns)
                </p>
                <PlotlyChart
                  height={290}
                  data={[
                    {
                      type: 'bar',
                      orientation: 'h',
                      y: [...inspectedModel.global_shap_json].slice(0, 10).reverse().map((d) => d.feature),
                      x: [...inspectedModel.global_shap_json].slice(0, 10).reverse().map((d) => d.mean_abs_shap),
                      marker: { color: '#4f46e5' },
                    },
                  ]}
                  layout={{
                    margin: { l: 150, r: 20, t: 16, b: 36 },
                    xaxis: { title: 'Mean |SHAP Value|' },
                    showlegend: false,
                  }}
                />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
