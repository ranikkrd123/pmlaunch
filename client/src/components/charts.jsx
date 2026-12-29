import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, Empty } from './ui.jsx';

// Validated categorical order: blue, then orange.
const SERIES = ['#257de0', '#f47230'];
const axis = { stroke: '#dcdcdc', tick: { fill: '#666', fontSize: 12 }, tickLine: false };

/** Chart card with a table switch, so every value is readable without colour or hover. */
export function ChartCard({ title, data, x, xLabel, series, type = 'bar', percent, format = (v) => v, emptyText = 'No data for these filters' }) {
  const [table, setTable] = useState(false);
  const hasData = data.some((d) => series.some((s) => d[s.key]));
  const domain = percent ? [0, 100] : [0, 'auto'];
  const common = { data, margin: { top: 8, right: 12, left: -16, bottom: 0 } };
  const parts = [
    <CartesianGrid key="g" vertical={false} stroke="#ededed" />,
    <XAxis key="x" dataKey={x} tickFormatter={format} {...axis} minTickGap={16} />,
    <YAxis key="y" domain={domain} allowDecimals={false} {...axis} axisLine={false} />,
    <Tooltip key="t" labelFormatter={format} cursor={type === 'bar' ? { fill: '#f3f3f1' } : { stroke: '#bbb' }} contentStyle={{ borderRadius: 8, border: '1px solid #dcdcdc' }} itemStyle={{ color: '#191919' }} />,
    ...(series.length > 1 ? [<Legend key="l" itemSorter={null} iconType="circle" iconSize={8} formatter={(v) => <span style={{ color: '#666' }}>{v}</span>} />] : []),
  ];
  return (
    <Card title={title} action={hasData && <button type="button" className="btn btn-link btn-sm" onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show table'}</button>}>
      {!hasData && <Empty icon="bar-chart" title={emptyText} />}
      {hasData && table && (
        <div className="chart-table"><table className="table table-sm mb-0"><thead><tr><th>{xLabel}</th>{series.map((s) => <th key={s.key} className="text-end">{s.label}</th>)}</tr></thead>
          <tbody>{data.map((d, i) => <tr key={i}><td>{format(d[x])}</td>{series.map((s) => <td key={s.key} className="text-end">{d[s.key] ?? '–'}</td>)}</tr>)}</tbody></table></div>
      )}
      {hasData && !table && (
        <div className="chart" role="img" aria-label={`${title}. Use "Show table" for the values.`}><ResponsiveContainer width="100%" height="100%">
          {type === 'bar'
            ? <BarChart {...common} barGap={2}>{parts}{series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.label} fill={SERIES[i]} isAnimationActive={false} maxBarSize={24} radius={[4, 4, 0, 0]} />)}</BarChart>
            : <LineChart {...common}>{parts}{series.map((s, i) => <Line key={s.key} dataKey={s.key} name={s.label} stroke={SERIES[i]} strokeWidth={2} strokeLinecap="round" type="linear" isAnimationActive={false} connectNulls dot={{ r: 4, fill: SERIES[i], stroke: '#fff', strokeWidth: 2 }} activeDot={{ r: 6 }} />)}</LineChart>}
        </ResponsiveContainer></div>
      )}
    </Card>
  );
}
