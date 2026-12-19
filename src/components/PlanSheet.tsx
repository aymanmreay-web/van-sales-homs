import { useState } from 'react';
import { EAST_NEIGHBORHOODS, WEST_NEIGHBORHOODS } from '../constants';
import { optimizeRoute2Opt } from '../lib/geo';
import { daysSince, getCustomerDebt, getLastVisit, isToday } from '../lib/helpers';
import type { Customer, Receivable, Street, Visit } from '../types';
import { CustomerCard } from './CustomerCard';

interface PlanSheetProps {
  customers: Customer[];
  visits: Visit[];
  streets: Street[];
  receivables: Receivable[];
  selectedNbs: string[];
  customOrderIds: string[];
  skippedIds: string[];
  dailyTargetVisits: number;
  overdueDays: number;
  me: [number, number] | null;
  onToggleNb: (nb: string) => void;
  onUpdateOrder: (ids: string[]) => void;
  onSkipCustomer: (id: string) => void;
  onSavePlan: (targetIds: string[]) => Promise<void>;
  onNewCycle: () => void;
  onVisit: (c: Customer) => void;
  onLocate: (c: Customer) => void;
  onOpenCard: (c: Customer) => void;
  onEdit: (c: Customer) => void;
  onDelete: (c: Customer) => void;
  onClose: () => void;
}

export function PlanSheet({
  customers,
  visits,
  streets,
  receivables,
  selectedNbs,
  customOrderIds,
  skippedIds,
  dailyTargetVisits,
  overdueDays,
  me,
  onToggleNb,
  onUpdateOrder,
  onSkipCustomer,
  onSavePlan,
  onNewCycle,
  onVisit,
  onLocate,
  onOpenCard,
  onEdit,
  onDelete,
  onClose,
}: PlanSheetProps) {
  const [smartMode, setSmartMode] = useState(true);
  const [maxStops, setMaxStops] = useState(dailyTargetVisits || 20);
  const cyc0 = localStorage.cycle0 || '1970';
  const doneToday = (c: Customer) => visits.some((v) => v.customer_id === c.id && isToday(v.visited_at));

  const rawTargets = customers.filter(
    (c) =>
      selectedNbs.includes(c.neighborhood) &&
      !skippedIds.includes(c.id) &&
      (doneToday(c) || !getLastVisit(visits, c.id) || getLastVisit(visits, c.id)!.visited_at < cyc0)
  );

  // Smart Priority Scoring: Debt + VIP/A + Overdue Days
  const prioritized = smartMode
    ? [...rawTargets]
        .sort((a, b) => {
          const score = (c: Customer) => {
            const debt = getCustomerDebt(visits, receivables, c.id) > 0 ? 45 : 0;
            const vip = c.is_vip ? 25 : c.grade === 'A' ? 20 : c.grade === 'B' ? 10 : 0;
            const lv = getLastVisit(visits, c.id);
            const days = lv ? Math.min(40, daysSince(lv.visited_at)) : 40;
            return debt + vip + days;
          };
          return score(b) - score(a);
        })
        .slice(0, maxStops)
    : rawTargets;

  let ordered = optimizeRoute2Opt(prioritized, me);
  if (customOrderIds.length) {
    const rank = new Map(customOrderIds.map((id, i) => [id, i]));
    ordered = [...ordered].sort((a, b) => (rank.get(a.id) ?? 9999) - (rank.get(b.id) ?? 9999));
  }

  const moveItem = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= ordered.length) return;
    const ids = ordered.map((c) => c.id);
    [ids[idx], ids[nextIdx]] = [ids[nextIdx], ids[idx]];
    onUpdateOrder(ids);
  };

  const doneCnt = ordered.filter(doneToday).length;
  const pct = ordered.length ? Math.round((doneCnt / ordered.length) * 100) : 0;
  const todayTotalVisits = visits.filter((v) => isToday(v.visited_at)).length;
  const targetPct = Math.min(100, Math.round((todayTotalVisits / (dailyTargetVisits || 20)) * 100));

  return (
    <div className="space-y-3" dir="rtl">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold">📅 الخطة اليومية الذكية</h3>
        <button onClick={onClose} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl">
          ✕
        </button>
      </div>

      <div className="bg-card border border-line rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between text-sm">
          <span>
            الهدف اليومي: <bdi dir="ltr" className="font-bold">{todayTotalVisits}/{dailyTargetVisits}</bdi> ({targetPct}%)
          </span>
          <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
            <input type="checkbox" checked={smartMode} onChange={(e) => setSmartMode(e.target.checked)} />
            <span>⚡ أولوية ذكية (ديون + <bdi dir="ltr">VIP</bdi>)</span>
          </label>
        </div>
        <div className="h-2.5 bg-line rounded-full overflow-hidden">
          <div className="h-full bg-[#2ecc71]" style={{ width: `${targetPct}%` }} />
        </div>
        {smartMode && (
          <div className="flex items-center justify-between text-xs text-[#9aa7b8] pt-1">
            <span>الحد الأقصى لمحطات اليوم:</span>
            <input
              dir="ltr"
              type="number"
              min={1}
              max={100}
              value={maxStops}
              onChange={(e) => setMaxStops(Math.max(1, +e.target.value || 20))}
              className="w-16 text-center bg-card2 border border-line rounded-lg p-1"
            />
          </div>
        )}
      </div>

      <div>
        <div className="text-sm text-[#9aa7b8] mb-1.5">أحياء حمص الشرقية:</div>
        <div className="flex flex-wrap gap-1.5 mb-2.5">
          {EAST_NEIGHBORHOODS.map((n) => (
            <label
              key={n}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm border cursor-pointer ${
                selectedNbs.includes(n) ? 'bg-ac/20 border-ac text-ac font-bold' : 'bg-card border-line'
              }`}
            >
              <input type="checkbox" checked={selectedNbs.includes(n)} onChange={() => onToggleNb(n)} className="hidden" />
              <span>{n}</span>
            </label>
          ))}
        </div>
        <div className="text-sm text-[#9aa7b8] mb-1.5">أحياء حمص الغربية:</div>
        <div className="flex flex-wrap gap-1.5">
          {WEST_NEIGHBORHOODS.map((n) => (
            <label
              key={n}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm border cursor-pointer ${
                selectedNbs.includes(n) ? 'bg-ac/20 border-ac text-ac font-bold' : 'bg-card border-line'
              }`}
            >
              <input type="checkbox" checked={selectedNbs.includes(n)} onChange={() => onToggleNb(n)} className="hidden" />
              <span>{n}</span>
            </label>
          ))}
        </div>
      </div>

      <div>
        <div className="text-sm flex justify-between">
          <span>تقدم الخطة: <bdi dir="ltr" className="font-bold">{doneCnt}/{ordered.length}</bdi> ({pct}%)</span>
          {customOrderIds.length > 0 && (
            <button onClick={() => onUpdateOrder([])} className="text-xs text-ac underline">
              إعادة الترتيب التلقائي
            </button>
          )}
        </div>
        <div className="h-2.5 bg-line rounded-full overflow-hidden mt-1">
          <div className="h-full bg-[#2ecc71]" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="flex gap-2">
        <button onClick={onNewCycle} className="flex-1 min-h-[44px] bg-card border border-line rounded-xl font-bold text-sm">
          🔁 دورة جديدة
        </button>
        <button
          onClick={() => onSavePlan(ordered.map((c) => c.id))}
          className="flex-1 min-h-[44px] bg-ac text-black rounded-xl font-bold text-sm"
        >
          💾 حفظ الخطة
        </button>
      </div>

      <div>
        <h4 className="font-bold text-base mb-1">
          المحطات المستهدفة (مسار <bdi dir="ltr">2-opt</bdi> + تحكم يدوي)
        </h4>
        {ordered.length ? (
          ordered.map((c, idx) => (
            <div key={c.id} className="relative">
              <div className="flex items-center justify-end gap-1.5 -mb-1.5 px-2">
                <button
                  onClick={() => moveItem(idx, -1)}
                  disabled={idx === 0}
                  className="px-2 py-0.5 text-xs bg-card2 border border-line rounded-lg disabled:opacity-30"
                  title="تقديم"
                >
                  ⬆️
                </button>
                <button
                  onClick={() => moveItem(idx, 1)}
                  disabled={idx === ordered.length - 1}
                  className="px-2 py-0.5 text-xs bg-card2 border border-line rounded-lg disabled:opacity-30"
                  title="تأخير"
                >
                  ⬇️
                </button>
                <button
                  onClick={() => onSkipCustomer(c.id)}
                  className="px-2 py-0.5 text-xs bg-card2 border border-line rounded-lg text-[#ff8a3d]"
                  title="ترحيل للغد"
                >
                  ⏭ للغد
                </button>
              </div>
              <CustomerCard
                customer={c}
                visits={visits}
                receivables={receivables}
                overdueDays={overdueDays}
                me={me}
                index={idx + 1}
                onVisit={onVisit}
                onLocate={onLocate}
                onOpenCard={onOpenCard}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            </div>
          ))
        ) : (
          <p className="text-sm text-[#9aa7b8]">اختر حيًا ليظهر عملاؤه المستهدفون في هذه الدورة.</p>
        )}
      </div>

      <div className="pt-2 border-t border-line">
        <h4 className="font-bold text-base mb-2">التغطية المزدوجة للأحياء (عملاء + شوارع)</h4>
        <div className="space-y-2.5">
          {[...EAST_NEIGHBORHOODS, ...WEST_NEIGHBORHOODS]
            .filter((n) => customers.some((c) => c.neighborhood === n) || streets.some((s) => s.neighborhood === n))
            .map((n) => {
              const cs = customers.filter((c) => c.neighborhood === n);
              const doneC = cs.filter((c) => {
                const lv = getLastVisit(visits, c.id);
                return lv && lv.visited_at >= cyc0;
              }).length;
              const pC = cs.length ? Math.round((doneC / cs.length) * 100) : 0;

              const sts = streets.filter((s) => s.neighborhood === n);
              const doneS = sts.filter((s) => s.status === 'completed').length;
              const pS = sts.length ? Math.round((doneS / sts.length) * 100) : 0;

              return (
                <div key={n} className="bg-card border border-line rounded-xl p-2.5 space-y-1">
                  <div className="text-xs font-bold flex justify-between">
                    <span>{n}</span>
                    <span className="text-[#9aa7b8]">
                      عملاء <bdi dir="ltr">{doneC}/{cs.length} ({pC}%)</bdi>
                      {sts.length > 0 && ` • شوارع ${doneS}/${sts.length} (${pS}%)`}
                    </span>
                  </div>
                  <div className="h-2 bg-line rounded-full overflow-hidden">
                    <div className="h-full bg-[#2ecc71]" style={{ width: `${pC}%` }} />
                  </div>
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
}
