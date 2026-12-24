'use client';

import {
  Chart as ChartJS,
  CategoryScale, LinearScale,
  BarElement, LineElement, PointElement, ArcElement,
  Title, Tooltip, Legend,
} from 'chart.js';
import annotationPlugin from 'chartjs-plugin-annotation';
import { Bar, Line, Pie, Doughnut } from 'react-chartjs-2';
import { SankeyChart } from './SankeyChart';
import type { SankeyData } from './sankey';
import { applyBrandColors, getBrandChartOptions } from '@/lib/chartPalette';
import type { ExportTheme } from '@/lib/exportTheme';

ChartJS.register(
  CategoryScale, LinearScale,
  BarElement, LineElement, PointElement, ArcElement,
  Title, Tooltip, Legend,
  annotationPlugin,
);

interface ChartData {
  chartType: string;
  datasets: any[];
  labels: string[];
  options?: Record<string, unknown>;
}

interface ChartViewerProps {
  data: ChartData;
  theme?: ExportTheme;
}

export function ChartViewer({ data, theme = 'light' }: ChartViewerProps) {
  if (data.chartType === 'sankey') {
    return <SankeyChart data={data as unknown as SankeyData} dark={theme === 'dark'} />;
  }
  if (!Array.isArray(data.datasets) || !Array.isArray(data.labels)) {
    return <div className="text-red-400 text-sm">Invalid chart data: datasets and labels must be arrays.</div>;
  }
  const chartData = {
    labels: data.labels,
    datasets: applyBrandColors(data.datasets),
  };
  // Merge order matters. User options (annotations, axis titles, min/max,
  // display, etc.) are base. Theme tokens (legend/tick/grid color and font)
  // overlay AT THE LEAF level so the user's saved scale config doesn't wipe
  // out the theme by replacing whole sub-objects.
  const themeOpts = getBrandChartOptions(theme);
  const userPlugins = (data.options?.plugins ?? {}) as any;
  const userScales  = (data.options?.scales  ?? {}) as any;
  const options = {
    responsive: true,
    maintainAspectRatio: false,
    ...data.options,
    plugins: {
      ...userPlugins,
      legend: {
        ...(userPlugins.legend ?? {}),
        ...themeOpts.plugins.legend,
        labels: {
          ...(userPlugins.legend?.labels ?? {}),
          ...themeOpts.plugins.legend.labels,
        },
      },
    },
    scales: {
      ...userScales,
      x: {
        ...(userScales.x ?? {}),
        ticks: {
          ...(userScales.x?.ticks ?? {}),
          ...themeOpts.scales.x.ticks,
        },
        grid: {
          ...(userScales.x?.grid ?? {}),
          ...themeOpts.scales.x.grid,
        },
      },
      y: {
        ...(userScales.y ?? {}),
        ticks: {
          ...(userScales.y?.ticks ?? {}),
          ...themeOpts.scales.y.ticks,
        },
        grid: {
          ...(userScales.y?.grid ?? {}),
          ...themeOpts.scales.y.grid,
        },
      },
    },
  };

  switch (data.chartType) {
    case 'bar': return <div className="h-full"><Bar data={chartData} options={options} /></div>;
    case 'line': return <div className="h-full"><Line data={chartData} options={options} /></div>;
    case 'pie': return <div className="h-full"><Pie data={chartData} options={options} /></div>;
    case 'doughnut': return <div className="h-full"><Doughnut data={chartData} options={options} /></div>;
    default: return <div className="text-ink-faint">Unsupported chart type: {data.chartType}</div>;
  }
}
