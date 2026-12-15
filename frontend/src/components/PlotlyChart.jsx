import { useEffect, useRef } from 'react';
import Plotly from 'plotly.js-dist-min';
import { useTheme } from '../context/ThemeContext';

export default function PlotlyChart({ data = [], layout = {}, config = {}, height = 320, className = '' }) {
  const containerRef = useRef(null);
  const { theme } = useTheme();

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const isDark = theme === 'dark';
    const textColor = isDark ? '#cbd5e1' : '#334155';
    const gridColor = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.08)';
    const zeroLineColor = isDark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(15, 23, 42, 0.16)';

    const mergedLayout = {
      autosize: true,
      height,
      margin: { t: 28, r: 20, b: 44, l: 52, ...(layout.margin || {}) },
      paper_bgcolor: 'rgba(0,0,0,0)',
      plot_bgcolor: 'rgba(0,0,0,0)',
      font: {
        family: 'Inter, system-ui, sans-serif',
        size: 12,
        color: textColor,
        ...(layout.font || {}),
      },
      legend: {
        orientation: 'h',
        y: -0.22,
        x: 0.5,
        xanchor: 'center',
        font: { size: 11, color: textColor },
        ...(layout.legend || {}),
      },
      ...layout,
      xaxis: {
        gridcolor: gridColor,
        zerolinecolor: zeroLineColor,
        tickfont: { color: textColor, size: 11 },
        titlefont: { color: textColor, size: 12 },
        ...(layout.xaxis || {}),
      },
      yaxis: {
        gridcolor: gridColor,
        zerolinecolor: zeroLineColor,
        tickfont: { color: textColor, size: 11 },
        titlefont: { color: textColor, size: 12 },
        ...(layout.yaxis || {}),
      },
    };

    const mergedConfig = {
      responsive: true,
      displaylogo: false,
      modeBarButtonsToRemove: ['lasso2d', 'select2d', 'autoScale2d'],
      ...config,
    };

    Plotly.react(el, data, mergedLayout, mergedConfig);

    const observer = new ResizeObserver(() => {
      if (el) Plotly.Plots.resize(el);
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
    };
  }, [data, layout, config, height, theme]);

  useEffect(() => {
    const el = containerRef.current;
    return () => {
      if (el) Plotly.purge(el);
    };
  }, []);

  return <div ref={containerRef} className={`w-full ${className}`} style={{ minHeight: height }} />;
}
