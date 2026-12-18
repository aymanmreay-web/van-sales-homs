import { useState } from 'react';
import { daysSince, getCustomerDebt, isToday, waUrl } from '../lib/helpers';
import type { Customer, Receivable, Visit } from '../types';

interface DebtsSheetProps {
  customers: Customer[];
  visits: Visit[];
  receivables: Receivable[];
  onPayDebt: (customerId: string, amount: number) => Promise<void>;
  onClose: () => void;
}

export function DebtsSheet({ customers, visits, receivables, onPayDebt, onClose }: DebtsSheetProps) {
  const [cashActual, setCashActual] = useState('');

  const debtors = customers
    .map((c) => {
      const debt = getCustomerDebt(visits, receivables, c.id);
      if (debt <= 0) return null;
      const oldest = visits
        .filter((v) => v.customer_id === c.id && v.purchased && (Number(v.order_total) || 0) > (Number(v.amount_paid) || 0))
        .sort((a, b) => a.visited_at.localeCompare(b.visited_at))[0];
      const age = oldest ? daysSince(oldest.visited_at) : 0;
      return { customer: c, debt, age };
    })
    .filter((x): x is { customer: Customer; debt: number; age: number } => Boolean(x))
    .sort((a, b) => b.debt - a.debt);

  const totalDebt = debtors.reduce((s, x) => s + x.debt, 0);
  const b0 = debtors.filter((x) => x.age <= 7).reduce((s, x) => s + x.debt, 0);
  const b8 = debtors.filter((x) => x.age >= 8 && x.age <= 14).reduce((s, x) => s + x.debt, 0);
  const b15 = debtors.filter((x) => x.age >= 15).reduce((s, x) => s + x.debt, 0);

  const todayCashSales = visits
    .filter((v) => isToday(v.visited_at) && v.purchased)
    .reduce((s, v) => s + (Number(v.amount_paid) || 0), 0);
  const todayCollected = receivables
    .filter((r) => isToday(r.occurred_at || r.created_at) && r.type === 'payment_received')
    .reduce((s, r) => s + Math.abs(Number(r.amount) || 0), 0);
  const expectedCash = todayCashSales + todayCollected;
  const diff = cashActual !== '' ? Number(cashActual) - expectedCash : null;

  return (
    <div className="space-y-3" dir="rtl">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold">💰 المستحقات وتسوية الصندوق</h3>
        <button onClick={onClose} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl">
          ✕
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="bg-card border border-line rounded-xl p-2.5 text-center">
          <div className="text-xs text-[#9aa7b8]">إجمالي الديون</div>
          <b className="text-lg text-ac"><bdi dir="ltr">{totalDebt}</bdi></b>
        </div>
        <div className="bg-card border border-line rounded-xl p-2.5 text-center">
          <div className="text-xs text-[#9aa7b8]">0–7 أيام</div>
          <b className="text-lg"><bdi dir="ltr">{b0}</bdi></b>
        </div>
        <div className="bg-card border border-line rounded-xl p-2.5 text-center">
          <div className="text-xs text-[#9aa7b8]">8–14 يوم</div>
          <b className="text-lg text-[#ff8a3d]"><bdi dir="ltr">{b8}</bdi></b>
        </div>
        <div className="bg-card border border-line rounded-xl p-2.5 text-center">
          <div className="text-xs text-[#9aa7b8]">15+ يوم</div>
          <b className="text-lg text-[#ff5252]"><bdi dir="ltr">{b15}</bdi></b>
        </div>
      </div>

      <div className="bg-card border border-line rounded-2xl p-3 space-y-2">
        <h4 className="font-bold text-sm">💵 تسوية الصندوق اليومية</h4>
        <div className="text-xs text-[#9aa7b8]">
          مبيعات نقدية اليوم: <bdi dir="ltr" className="font-bold">{todayCashSales}</bdi> • تحصيلات اليوم:{' '}
          <bdi dir="ltr" className="font-bold">{todayCollected}</bdi>
        </div>
        <div className="text-sm">
          النقد المتوقع بالصندوق: <b className="text-[#2ecc71]"><bdi dir="ltr">{expectedCash}</bdi></b>
        </div>
        <input
          dir="ltr"
          type="number"
          placeholder="أدخل النقد الفعلي المعدود"
          className="w-full text-left font-mono bg-card2 border border-line rounded-xl p-2.5 min-h-[44px]"
          value={cashActual}
          onChange={(e) => setCashActual(e.target.value)}
        />
        {diff !== null && (
          <div className={`text-sm font-bold ${diff === 0 ? 'text-[#2ecc71]' : 'text-[#ff8a3d]'}`}>
            {diff === 0 ? '✔ الصندوق مطابق تمامًا' : `الفرق: ${diff > 0 ? '+' : ''}${diff}`}
          </div>
        )}
      </div>

      <h4 className="font-bold text-base">العملاء المدينون ({debtors.length})</h4>
      {debtors.length ? (
        debtors.map(({ customer: c, debt, age }) => {
          const msg = `مرحباً ${c.owner_name || c.shop_name}، تذكير لطيف بخصوص الرصيد المستحق بقيمة ${debt}. شكراً لتعاونكم.`;
          return (
            <div key={c.id} className="bg-card border border-line rounded-2xl p-3 space-y-2">
              <div className="flex justify-between items-center">
                <b className="text-base">{c.shop_name}</b>
                <span className="text-[#ff5252] font-bold"><bdi dir="ltr">{debt}</bdi></span>
              </div>
              <div className="text-xs text-[#9aa7b8]">
                {c.neighborhood} • أقدم فاتورة منذ {age} يوم
              </div>
              <div className="flex gap-2">
                <button
                  onClick={async () => {
                    const val = Number(prompt(`أدخل المبلغ المحصّل (الحد الأقصى ${debt}):`, String(debt)));
                    if (val > 0) await onPayDebt(c.id, val);
                  }}
                  className="flex-1 min-h-[42px] bg-[#2ecc71] text-[#06210f] rounded-xl font-bold text-sm"
                >
                  💵 تحصيل دفعة
                </button>
                {c.phone && (
                  <a
                    href={`${waUrl(c.phone)}?text=${encodeURIComponent(msg)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1"
                  >
                    <button className="w-full min-h-[42px] bg-card2 border border-line rounded-xl font-bold text-sm">
                      💬 تذكير واتساب
                    </button>
                  </a>
                )}
              </div>
            </div>
          );
        })
      ) : (
        <p className="text-sm text-[#9aa7b8]">لا توجد ذمم آجلة مستحقة 🎉</p>
      )}
    </div>
  );
}
