import { useEffect, useRef, useState } from 'react';
import Chart from 'chart.js/auto';
import * as XLSX from 'xlsx';
import { EAST_NEIGHBORHOODS, NEIGHBORHOODS, NO_PURCHASE_REASONS, WEST_NEIGHBORHOODS, type HomsSector } from '../constants';
import { getCustomerDebt, getLastVisit } from '../lib/helpers';
import type { Customer, Receivable, Street, Track, Visit } from '../types';

interface ReportsSheetProps {
  customers: Customer[];
  visits: Visit[];
  tracks: Track[];
  streets: Street[];
  receivables: Receivable[];
  onClose: () => void;
}

export function ReportsSheet({
  customers,
  visits,
  tracks,
  streets,
  receivables,
  onClose,
}: ReportsSheetProps) {
  const [period, setPeriod] = useState<'day' | 'week' | 'month' | 'custom'>('day');
  const [sector, setSector] = useState<'' | HomsSector>('');
  const [fromDate, setFromDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chartRef = useRef<Chart | null>(null);

  const d0 = new Date();
  d0.setHours(0, 0, 0, 0);
  if (period === 'week') d0.setDate(d0.getDate() - 6);
  if (period === 'month') d0.setDate(d0.getDate() - 29);

  const inRange = (iso: string) => {
    if (period === 'custom') {
      const day = iso.slice(0, 10);
      return day >= fromDate && day <= toDate;
    }
    return new Date(iso) >= d0;
  };

  const vs = visits.filter((v) => inRange(v.visited_at));
  const targetNbs =
    sector === 'الشرقية' ? EAST_NEIGHBORHOODS : sector === 'الغربية' ? WEST_NEIGHBORHOODS : NEIGHBORHOODS;
  const rows = targetNbs.map((n) => {
    const cs = customers.filter((c) => c.neighborhood === n);
    const ids = new Set(cs.map((c) => c.id));
    const vv = vs.filter((v) => ids.has(v.customer_id));
    const pp = vv.filter((v) => v.purchased);
    const sales = pp.reduce((s, v) => s + (Number(v.order_total) || 0), 0);
    const cov = cs.length ? Math.round((cs.filter((c) => getLastVisit(visits, c.id)).length / cs.length) * 100) : 0;
    return [n, cs.length, vv.length, pp.length, sales, cov] as [string, number, number, number, number, number];
  }).filter((r) => r[1] || r[2]);

  const reasonsMap: Record<string, number> = {};
  vs.filter((v) => !v.purchased).forEach((v) => {
    const r = NO_PURCHASE_REASONS.find((x) => x[0] === v.no_purchase_reason_id);
    const k = r ? r[1] : '—';
    reasonsMap[k] = (reasonsMap[k] || 0) + 1;
  });

  const totVisits = rows.reduce((s, r) => s + r[2], 0);
  const totBuy = rows.reduce((s, r) => s + r[3], 0);
  const totSales = rows.reduce((s, r) => s + r[4], 0);
  const convPct = totVisits ? Math.round((totBuy / totVisits) * 100) : 0;
  const distKm = (
    tracks.filter((t) => inRange(t.started_at)).reduce((s, t) => s + (Number(t.distance_m) || 0), 0) / 1000
  ).toFixed(2);
  const completedStreets = streets.filter((s) => s.status === 'completed').length;

  useEffect(() => {
    if (!canvasRef.current) return;
    if (chartRef.current) chartRef.current.destroy();
    if (!rows.length) return;
    chartRef.current = new Chart(canvasRef.current, {
      type: 'bar',
      data: {
        labels: rows.map((r) => r[0]),
        datasets: [{ label: 'المبيعات', data: rows.map((r) => r[4]), backgroundColor: '#ffb300' }],
      },
      options: {
        responsive: true,
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: '#9aa7b8' } },
          y: { ticks: { color: '#9aa7b8' } },
        },
      },
    });
    return () => {
      if (chartRef.current) chartRef.current.destroy();
    };
  }, [period, fromDate, toDate, visits.length, customers.length]);

  const exportCSV = () => {
    const csv =
      '\ufeff' +
      'الحي,عملاء,زيارات,شراء,مبيعات,تغطية%\n' +
      rows.map((r) => r.join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `vansales-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  const exportXLSX = () => {
    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.aoa_to_sheet([['الحي', 'عملاء', 'زيارات', 'شراء', 'مبيعات', 'تغطية%'], ...rows]);
    const ws2 = XLSX.utils.json_to_sheet(
      customers.map((c) => ({
        الرقم: c.customer_number || '',
        المحل: c.shop_name,
        المالك: c.owner_name || '',
        الهاتف: c.phone || '',
        الحي: c.neighborhood,
        التصنيف: c.grade || 'B',
        الدين: getCustomerDebt(visits, receivables, c.id),
      }))
    );
    XLSX.utils.book_append_sheet(wb, ws1, 'التقرير');
    XLSX.utils.book_append_sheet(wb, ws2, 'العملاء');
    XLSX.writeFile(wb, `vansales-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="space-y-3" dir="rtl">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold">📊 التقارير والإحصائيات</h3>
        <button onClick={onClose} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl no-print">
          ✕
        </button>
      </div>

      <div className="flex gap-1.5 flex-wrap no-print">
        {(
          [
            ['day', 'اليوم'],
            ['week', '7 أيام'],
            ['month', '30 يومًا'],
            ['custom', 'فترة مخصصة'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setPeriod(k)}
            className={`flex-1 min-h-[40px] rounded-xl text-sm font-bold border ${
              period === k ? 'bg-ac text-black border-ac' : 'bg-card border-line'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex gap-1.5 flex-wrap no-print">
        {(['', 'الشرقية', 'الغربية'] as const).map((s) => (
          <button
            key={s || 'all'}
            onClick={() => setSector(s)}
            className={`flex-1 min-h-[36px] rounded-xl text-xs font-bold border ${
              sector === s ? 'bg-[#38bdf8] text-black border-[#38bdf8]' : 'bg-card border-line'
            }`}
          >
            {s ? `حمص ${s}` : 'كل حمص'}
          </button>
        ))}
      </div>

      {period === 'custom' && (
        <div className="grid grid-cols-2 gap-2 no-print">
          <input
            dir="ltr"
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="bg-card border border-line rounded-xl p-2"
          />
          <input
            dir="ltr"
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="bg-card border border-line rounded-xl p-2"
          />
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="bg-card border border-line rounded-xl p-2.5 text-center">
          <div className="text-xs text-[#9aa7b8]">الزيارات</div>
          <b className="text-lg text-ac"><bdi dir="ltr">{totVisits}</bdi></b>
        </div>
        <div className="bg-card border border-line rounded-xl p-2.5 text-center">
          <div className="text-xs text-[#9aa7b8]">الشراء (تحويل {convPct}%)</div>
          <b className="text-lg text-[#2ecc71]"><bdi dir="ltr">{totBuy}</bdi></b>
        </div>
        <div className="bg-card border border-line rounded-xl p-2.5 text-center">
          <div className="text-xs text-[#9aa7b8]">المبيعات</div>
          <b className="text-lg text-ac"><bdi dir="ltr">{totSales}</bdi></b>
        </div>
        <div className="bg-card border border-line rounded-xl p-2.5 text-center">
          <div className="text-xs text-[#9aa7b8]">المسافة / شوارع</div>
          <b className="text-base"><bdi dir="ltr">{distKm} كم • {completedStreets}</bdi></b>
        </div>
      </div>

      {rows.length > 0 && (
        <div className="bg-card border border-line rounded-xl p-2">
          <canvas ref={canvasRef} className="max-h-[200px]" />
        </div>
      )}

      <h4 className="font-bold text-sm">حسب الحي</h4>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-card">
              <th className="border border-line p-1.5">الحي</th>
              <th className="border border-line p-1.5">عملاء</th>
              <th className="border border-line p-1.5">زيارات</th>
              <th className="border border-line p-1.5">شراء</th>
              <th className="border border-line p-1.5">مبيعات</th>
              <th className="border border-line p-1.5">تغطية%</th>
            </tr>
          </thead>
          <tbody>
            {rows.length ? (
              rows.map((r) => (
                <tr key={r[0]}>
                  <td className="border border-line p-1.5">{r[0]}</td>
                  <td className="border border-line p-1.5"><bdi dir="ltr">{r[1]}</bdi></td>
                  <td className="border border-line p-1.5"><bdi dir="ltr">{r[2]}</bdi></td>
                  <td className="border border-line p-1.5"><bdi dir="ltr">{r[3]}</bdi></td>
                  <td className="border border-line p-1.5"><bdi dir="ltr">{r[4]}</bdi></td>
                  <td className="border border-line p-1.5"><bdi dir="ltr">{r[5]}%</bdi></td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="border border-line p-2 text-center text-[#9aa7b8]">لا بيانات</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <h4 className="font-bold text-sm">أسباب عدم الشراء</h4>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <tbody>
            {Object.entries(reasonsMap).length ? (
              Object.entries(reasonsMap).map(([k, n]) => (
                <tr key={k}>
                  <td className="border border-line p-1.5 text-right">{k}</td>
                  <td className="border border-line p-1.5 text-center font-bold"><bdi dir="ltr">{n}</bdi></td>
                </tr>
              ))
            ) : (
              <tr>
                <td className="border border-line p-2 text-center text-[#9aa7b8]">لا شيء</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex gap-2 no-print">
        <button onClick={exportCSV} className="flex-1 min-h-[44px] bg-card border border-line rounded-xl font-bold text-sm">
          ⬇ <bdi dir="ltr">CSV</bdi>
        </button>
        <button onClick={exportXLSX} className="flex-1 min-h-[44px] bg-card border border-line rounded-xl font-bold text-sm">
          ⬇ <bdi dir="ltr">Excel</bdi>
        </button>
        <button onClick={() => window.print()} className="flex-1 min-h-[44px] bg-ac text-black rounded-xl font-bold text-sm">
          🖨️ طباعة / <bdi dir="ltr">PDF</bdi>
        </button>
      </div>
    </div>
  );
}
