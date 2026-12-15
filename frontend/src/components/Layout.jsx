import { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Activity,
  BrainCircuit,
  ChevronLeft,
  ChevronRight,
  Database,
  FileSpreadsheet,
  HeartHandshake,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Radar,
  ShieldAlert,
  Sparkles,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import AmbientBackground from './AmbientBackground';
import { DataOriginBadge } from './ui/Common';

export const NAV_SECTIONS = [
  {
    title: 'Overview',
    items: [{ id: 'dashboard', path: '/dashboard', label: 'Analytics Dashboard', icon: LayoutDashboard }],
  },
  {
    title: 'Data Pipeline',
    items: [{ id: 'data', path: '/data', label: 'Upload & Cleaning', icon: Database }],
  },
  {
    title: 'Machine Learning',
    items: [
      { id: 'models', path: '/models', label: 'Model Lab & Metrics', icon: BrainCircuit },
      { id: 'predictions', path: '/predictions', label: 'Churn Prediction & Risk', icon: ShieldAlert },
    ],
  },
  {
    title: 'Customer Intelligence',
    items: [
      { id: 'segments', path: '/segments', label: 'Customer Segmentation', icon: Users },
      { id: 'explainability', path: '/explainability', label: 'Explainable AI & CLV', icon: Sparkles },
      { id: 'retention', path: '/retention', label: 'Retention Playbooks', icon: HeartHandshake },
    ],
  },
  {
    title: 'Governance & Reports',
    items: [{ id: 'reports', path: '/reports', label: 'Reports & Drift Monitor', icon: FileSpreadsheet }],
  },
];

export default function Layout({
  datasets,
  activeDataset,
  onSelectDataset,
  children,
}) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white/85 dark:bg-slate-900/85 backdrop-blur-xl border-r border-slate-200/80 dark:border-slate-800/80">
      {/* Brand */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="w-9 h-9 shrink-0 rounded-xl bg-brand-600 flex items-center justify-center text-white shadow-sm">
            <Activity className="w-5 h-5" />
          </div>
          {!collapsed && (
            <div className="truncate">
              <div className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">
                Customer360 AI
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {user?.company_name || 'Enterprise SaaS'}
              </div>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-500"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Nav Links */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {NAV_SECTIONS.map((section) => (
          <div key={section.title}>
            {!collapsed && (
              <p className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {section.title}
              </p>
            )}
            <div className="space-y-1">
              {section.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.id}
                    to={item.path}
                    onClick={() => setMobileOpen(false)}
                    title={collapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      `w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                        isActive
                          ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/70 dark:text-brand-300 font-semibold'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                      }`
                    }
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* User Footer */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800">
        {!collapsed ? (
          <div className="flex items-center justify-between gap-2 px-2 py-1.5">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                {user?.full_name}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {user?.role}
              </p>
            </div>
            <button
              type="button"
              onClick={logout}
              className="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
              title="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={logout}
            className="w-full flex justify-center p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
            title="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="relative min-h-screen flex text-slate-900 dark:text-slate-100">
      <AmbientBackground />
      {/* Desktop Sidebar */}
      <aside className={`hidden lg:block shrink-0 transition-all duration-200 ${collapsed ? 'w-[72px]' : 'w-64'}`}>
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileOpen(false)} />
          <div className="relative w-64 max-w-[80vw] h-full z-10">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border-b border-slate-200/80 dark:border-slate-800/80 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <span className="hidden sm:inline text-xs font-semibold uppercase tracking-wider text-slate-400">
                Dataset:
              </span>
              {datasets.length > 0 ? (
                <select
                  value={activeDataset?.id || ''}
                  onChange={(e) => onSelectDataset(Number(e.target.value))}
                  className="saas-input py-1.5 pr-8 max-w-[240px] sm:max-w-[320px] font-medium"
                >
                  {datasets.map((ds) => (
                    <option key={ds.id} value={ds.id}>
                      [{ds.source_type === 'sample' ? 'SAMPLE' : 'LIVE'}] {ds.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-sm text-slate-500 dark:text-slate-400">
                  No datasets loaded
                </span>
              )}
              {activeDataset && (
                <div className="hidden md:block">
                  <DataOriginBadge isSample={activeDataset.source_type === 'sample'} />
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {activeDataset && (
              <span
                className={`hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
                  activeDataset.is_cleaned
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                    : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                }`}
              >
                <Radar className="w-3.5 h-3.5" />
                {activeDataset.is_cleaned ? 'Cleaned' : 'Raw (Uncleaned)'}
              </span>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-200 transition"
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main
          key={`${location.pathname}-${activeDataset?.id || 'none'}`}
          className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto animate-fade-in-up"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
