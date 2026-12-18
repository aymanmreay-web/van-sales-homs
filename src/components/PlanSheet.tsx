import { EAST_NEIGHBORHOODS, NEIGHBORHOODS, WEST_NEIGHBORHOODS } from '../constants';
import { optimizeRoute2Opt } from '../lib/geo';
import { getLastVisit, isToday } from '../lib/helpers';
import type { Customer, Receivable, Visit } from '../types';
import { CustomerCard } from './CustomerCard';

interface PlanSheetProps {
  customers: Customer[];
  visits: Visit[];
  receivables: Receivable[];
  selectedNbs: string[];
  dailyTargetVisits: number;
  overdueDays: number;
  me: [number, number] | null;
  onToggleNb: (nb: string) => void;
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
  receivables,
  selectedNbs,
  dailyTargetVisits,
  overdueDays,
  me,
  onToggleNb,
  onSavePlan,
  onNewCycle,
  onVisit,
  onLocate,
  onOpenCard,
  onEdit,
  onDelete,
  onClose,
}: PlanSheetProps) {
  const cyc0 = localStorage.cycle0 || '1970';
  const doneToday = (c: Customer) => visits.some((v) => v.customer_id === c.id && isToday(v.visited_at));

  const targets = customers.filter(
    (c) =>
      selectedNbs.includes(c.neighborhood) &&
      (doneToday(c) || !getLastVisit(visits, c.id) || getLastVisit(visits, c.id)!.visited_at < cyc0)
  );
  const ordered = optimizeRoute2Opt(targets, me);
  const doneCnt = ordered.filter(doneToday).length;
  const pct = ordered.length ? Math.round((doneCnt / ordered.length) * 100) : 0;

  const todayTotalVisits = visits.filter((v) => isToday(v.visited_at)).length;
  const targetPct = Math.min(100, Math.round((todayTotalVisits / (dailyTargetVisits || 20)) * 100));

  return (
    <div className="space-y-3" dir="rtl">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold">📅 خطة اليوم والمسار</h3>
        <button onClick={onClose} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl">
          ✕
        </button>
      </div>

      <div className="bg-card border border-line rounded-xl p-3 space-y-1.5">
        <div className="text-sm">
          الهدف اليومي: <bdi dir="ltr" className="font-bold">{todayTotalVisits}/{dailyTargetVisits}</bdi> زيارة ({targetPct}%)
        </div>
        <div className="h-2.5 bg-line rounded-full overflow-hidden">
          <div className="h-full bg-[#2ecc71]" style={{ width: `${targetPct}%` }} />
        </div>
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
              <input
                type="checkbox"
                checked={selectedNbs.includes(n)}
                onChange={() => onToggleNb(n)}
                className="hidden"
              />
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
              <input
                type="checkbox"
                checked={selectedNbs.includes(n)}
                onChange={() => onToggleNb(n)}
                className="hidden"
              />
              <span>{n}</span>
            </label>
          ))}
        </div>
      </div>

      <div>
        <div className="text-sm">
          تقدم الخطة: <bdi dir="ltr" className="font-bold">{doneCnt}/{ordered.length}</bdi> ({pct}%)
        </div>
        <div className="h-2.5 bg-line rounded-full overflow-hidden mt-1">
          <div className="h-full bg-[#2ecc71]" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="flex gap-2">
        <button
          onClick={onNewCycle}
          className="flex-1 min-h-[44px] bg-card border border-line rounded-xl font-bold text-sm"
        >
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
        <h4 className="font-bold text-base mb-1">العملاء المستهدفون (بترتيب المسار الأمثل <bdi dir="ltr">2-opt</bdi>)</h4>
        {ordered.length ? (
          ordered.map((c, idx) => (
            <CustomerCard
              key={c.id}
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
          ))
        ) : (
          <p className="text-sm text-[#9aa7b8]">اختر حيًا ليظهر عملاؤه غير المُزارين في هذه الدورة.</p>
        )}
      </div>

      <div className="pt-2 border-t border-line">
        <h4 className="font-bold text-base mb-2">التقدم التراكمي للأحياء (هذه الدورة)</h4>
        <div className="space-y-2">
          {NEIGHBORHOODS.filter((n) => customers.some((c) => c.neighborhood === n)).map((n) => {
            const cs = customers.filter((c) => c.neighborhood === n);
            const done = cs.filter((c) => {
              const lv = getLastVisit(visits, c.id);
              return lv && lv.visited_at >= cyc0;
            }).length;
            const p = Math.round((done / cs.length) * 100);
            return (
              <div key={n}>
                <div className="text-xs text-[#9aa7b8] flex justify-between">
                  <span>{n}</span>
                  <bdi dir="ltr">{done}/{cs.length} ({p}%)</bdi>
                </div>
                <div className="h-2 bg-line rounded-full overflow-hidden mt-0.5">
                  <div className="h-full bg-[#2ecc71]" style={{ width: `${p}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
