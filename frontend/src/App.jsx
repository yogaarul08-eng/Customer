import { useCallback, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { api } from './services/api';
import Layout from './components/Layout';
import AuthPage from './pages/AuthPage';
import DashboardPage from './pages/DashboardPage';
import DataCleaningPage from './pages/DataCleaningPage';
import ModelLabPage from './pages/ModelLabPage';
import PredictionsPage from './pages/PredictionsPage';
import SegmentationPage from './pages/SegmentationPage';
import ExplainabilityCLVPage from './pages/ExplainabilityCLVPage';
import RetentionPage from './pages/RetentionPage';
import ReportsDriftPage from './pages/ReportsDriftPage';

function Customer360Workspace() {
  const { user, loading: authLoading } = useAuth();
  const [activeView, setActiveView] = useState('dashboard');
  const [datasets, setDatasets] = useState([]);
  const [activeDatasetId, setActiveDatasetId] = useState(null);

  const refreshDatasets = useCallback(async (preferId = undefined) => {
    try {
      const list = await api.datasets.list();
      setDatasets(list);
      setActiveDatasetId((prev) => {
        if (preferId === null) return list[0]?.id || null;
        if (preferId && list.some((d) => d.id === preferId)) return preferId;
        if (prev && list.some((d) => d.id === prev)) return prev;
        return list[0]?.id || null;
      });
    } catch {
      setDatasets([]);
    }
  }, []);

  useEffect(() => {
    if (user) {
      refreshDatasets();
    } else {
      setDatasets([]);
      setActiveDatasetId(null);
    }
  }, [user, refreshDatasets]);

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 text-sm">
        Initializing Customer360 AI workspace...
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  const activeDataset = datasets.find((d) => d.id === activeDatasetId) || null;

  const renderPage = () => {
    switch (activeView) {
      case 'dashboard':
        return <DashboardPage activeDataset={activeDataset} onNavigate={setActiveView} />;
      case 'data':
        return (
          <DataCleaningPage
            datasets={datasets}
            activeDataset={activeDataset}
            onSelectDataset={setActiveDatasetId}
            onDatasetsChanged={refreshDatasets}
            onNavigate={setActiveView}
          />
        );
      case 'models':
        return <ModelLabPage activeDataset={activeDataset} onNavigate={setActiveView} />;
      case 'predictions':
        return <PredictionsPage activeDataset={activeDataset} onNavigate={setActiveView} />;
      case 'segments':
        return <SegmentationPage activeDataset={activeDataset} onNavigate={setActiveView} />;
      case 'explainability':
        return <ExplainabilityCLVPage activeDataset={activeDataset} onNavigate={setActiveView} />;
      case 'retention':
        return <RetentionPage activeDataset={activeDataset} onNavigate={setActiveView} />;
      case 'reports':
        return (
          <ReportsDriftPage
            datasets={datasets}
            activeDataset={activeDataset}
            onNavigate={setActiveView}
          />
        );
      default:
        return <DashboardPage activeDataset={activeDataset} onNavigate={setActiveView} />;
    }
  };

  return (
    <Layout
      activeView={activeView}
      onSelectView={setActiveView}
      datasets={datasets}
      activeDataset={activeDataset}
      onSelectDataset={setActiveDatasetId}
    >
      {renderPage()}
    </Layout>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Customer360Workspace />
      </AuthProvider>
    </ThemeProvider>
  );
}
