import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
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

function Customer360Routes() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [datasets, setDatasets] = useState([]);
  const [activeDatasetId, setActiveDatasetId] = useState(null);

  const handleNavigate = useCallback(
    (target) => {
      const cleanPath = target.startsWith('/') ? target : `/${target}`;
      navigate(cleanPath);
    },
    [navigate]
  );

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
    return (
      <Routes>
        <Route path="/login" element={<AuthPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  const activeDataset = datasets.find((d) => d.id === activeDatasetId) || null;

  return (
    <Layout
      datasets={datasets}
      activeDataset={activeDataset}
      onSelectDataset={setActiveDatasetId}
    >
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/login" element={<Navigate to="/dashboard" replace />} />
        <Route
          path="/dashboard"
          element={<DashboardPage activeDataset={activeDataset} onNavigate={handleNavigate} />}
        />
        <Route
          path="/data"
          element={
            <DataCleaningPage
              datasets={datasets}
              activeDataset={activeDataset}
              onSelectDataset={setActiveDatasetId}
              onDatasetsChanged={refreshDatasets}
              onNavigate={handleNavigate}
            />
          }
        />
        <Route
          path="/models"
          element={<ModelLabPage activeDataset={activeDataset} onNavigate={handleNavigate} />}
        />
        <Route
          path="/predictions"
          element={<PredictionsPage activeDataset={activeDataset} onNavigate={handleNavigate} />}
        />
        <Route
          path="/segments"
          element={<SegmentationPage activeDataset={activeDataset} onNavigate={handleNavigate} />}
        />
        <Route
          path="/explainability"
          element={<ExplainabilityCLVPage activeDataset={activeDataset} onNavigate={handleNavigate} />}
        />
        <Route
          path="/retention"
          element={<RetentionPage activeDataset={activeDataset} onNavigate={handleNavigate} />}
        />
        <Route
          path="/reports"
          element={
            <ReportsDriftPage
              datasets={datasets}
              activeDataset={activeDataset}
              onNavigate={handleNavigate}
            />
          }
        />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </Layout>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <Customer360Routes />
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
