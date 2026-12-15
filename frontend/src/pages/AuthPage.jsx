import { useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  User,
  Building2,
  Briefcase,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import AmbientBackground from '../components/AmbientBackground';

export default function AuthPage() {
  const { login, register } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [mode, setMode] = useState('login');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    email: '',
    password: '',
    full_name: '',
    company_name: 'Acme Enterprise SaaS',
    role: 'Revenue Operations Lead',
  });

  const handleChange = (field) => (e) => {
    setForm((prev) => ({ ...prev, [field]: e.target.value }));
    if (error) setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'login') {
        await login(form.email, form.password);
      } else {
        if (form.password.length < 8) {
          throw new Error('Password must be at least 8 characters.');
        }
        await register({
          email: form.email,
          password: form.password,
          full_name: form.full_name,
          company_name: form.company_name,
          role: form.role,
        });
      }
    } catch (err) {
      setError(err.message || 'Authentication failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen flex flex-col lg:flex-row text-slate-900 dark:text-slate-100">
      <AmbientBackground />
      {/* Left Enterprise Overview Column */}
      <div className="relative overflow-hidden lg:w-1/2 xl:w-[54%] p-8 lg:p-14 flex flex-col justify-between bg-gradient-to-br from-slate-950 via-slate-900 to-brand-950 text-white border-b lg:border-b-0 lg:border-r border-slate-800/80">
        {/* Elegant atmospheric orbs + subtle grid inside hero panel */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-dot-grid opacity-30 pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute -top-28 -right-24 w-96 h-96 rounded-full bg-brand-500/20 blur-[110px] animate-float-slow pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute -bottom-32 -left-24 w-96 h-96 rounded-full bg-sky-500/15 blur-[110px] animate-float-slower pointer-events-none"
        />
        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-brand-600 flex items-center justify-center shadow-lg shadow-brand-600/30">
              <Activity className="w-5 h-5 text-white" />
            </div>
            <div>
              <span className="text-lg font-bold tracking-tight">Customer360 AI</span>
              <span className="block text-[11px] uppercase tracking-widest text-slate-400">
                Churn Intelligence Platform
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
            title="Toggle theme"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <div className="relative z-10 my-12 max-w-xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-brand-500/15 border border-brand-400/30 text-brand-300 text-xs font-medium mb-6">
            <Sparkles className="w-3.5 h-3.5" />
            Leakage-Free ML • Calibrated Risk • SHAP Explainability
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight leading-tight">
            Predict customer churn before it hits recurring revenue.
          </h1>
          <p className="mt-4 text-slate-300 text-base leading-relaxed">
            Ingest CSV or Excel customer cohorts, train and compare calibrated Scikit-learn &amp;
            XGBoost classifiers, inspect feature-level SHAP drivers, estimate 36-month CLV, and
            launch prioritized retention playbooks.
          </p>

          <div className="mt-8 grid sm:grid-cols-2 gap-4">
            {[
              {
                icon: ShieldCheck,
                title: 'Zero Data Leakage',
                desc: 'Strict train/test split before imputation, scaling, encoding, or calibration.',
              },
              {
                icon: BarChart3,
                title: 'Explainable AI + CLV',
                desc: 'SHAP Tree & Linear explainers paired with discounted survival CLV modeling.',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="p-4 rounded-xl bg-slate-800/60 border border-slate-700/70"
              >
                <item.icon className="w-5 h-5 text-brand-400 mb-2" />
                <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                <p className="mt-1 text-xs text-slate-400 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-5 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            PostgreSQL / SQLAlchemy Backend
          </span>
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            Interactive Plotly Analytics
          </span>
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            PSI Drift Monitoring
          </span>
        </div>
      </div>

      {/* Right Form Column */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md saas-card p-7 sm:p-8">
          <div className="flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800 mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`flex-1 py-2 text-sm font-semibold rounded-md transition ${
                mode === 'login'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`flex-1 py-2 text-sm font-semibold rounded-md transition ${
                mode === 'register'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Create Account
            </button>
          </div>

          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            {mode === 'login' ? 'Welcome back' : 'Create your workspace'}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {mode === 'login'
              ? 'Sign in to access your datasets, models, and churn insights.'
              : 'Register an enterprise analyst account to get started.'}
          </p>

          {error && (
            <div className="mt-4 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 px-3.5 py-2.5 text-sm text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Full Name
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={form.full_name}
                      onChange={handleChange('full_name')}
                      placeholder="Alex Morgan"
                      className="saas-input pl-9"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Company / Team
                    </label>
                    <div className="relative">
                      <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        required
                        minLength={2}
                        value={form.company_name}
                        onChange={handleChange('company_name')}
                        className="saas-input pl-9"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Role
                    </label>
                    <div className="relative">
                      <Briefcase className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        required
                        minLength={2}
                        value={form.role}
                        onChange={handleChange('role')}
                        className="saas-input pl-9"
                      />
                    </div>
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Work Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={handleChange('email')}
                  placeholder="name@company.com"
                  className="saas-input pl-9"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="password"
                  required
                  minLength={mode === 'register' ? 8 : 1}
                  value={form.password}
                  onChange={handleChange('password')}
                  placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter your password'}
                  className="saas-input pl-9"
                />
              </div>
            </div>

            <button type="submit" disabled={loading} className="saas-btn-primary w-full py-2.5">
              {loading
                ? mode === 'login'
                  ? 'Signing in...'
                  : 'Creating workspace...'
                : mode === 'login'
                ? 'Sign In to Customer360 AI'
                : 'Create Workspace'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
