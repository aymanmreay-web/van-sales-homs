import { NO_PURCHASE_REASONS } from '../constants';
import { haversineMeters } from '../lib/geo';
import { fmtPhone, getCustomerDebt, getLastVisit, needsVisit, telUrl, waUrl } from '../lib/helpers';
import type { Customer, Receivable, Visit } from '../types';

interface CustomerCardProps {
  customer: Customer;
  visits: Visit[];
  receivables: Receivable[];
  overdueDays: number;
  me: [number, number] | null;
  index?: number;
  showHistory?: boolean;
  onVisit: (c: Customer) => void;
  onLocate: (c: Customer) => void;
  onOpenCard: (c: Customer) => void;
  onEdit: (c: Customer) => void;
  onDelete: (c: Customer) => void;
}

export function CustomerCard({
  customer: c,
  visits,
  receivables,
  overdueDays,
  me,
  index,
  showHistory,
  onVisit,
  onLocate,
  onOpenCard,
  onEdit,
  onDelete,
}: CustomerCardProps) {
  const lv = getLastVisit(visits, c.id);
  const debt = getCustomerDebt(visits, receivables, c.id);
  const needV = needsVisit(c, visits, overdueDays);
  const overLimit = Boolean(c.credit_limit && debt > c.credit_limit);
  const dotColor = !lv ? 'bg-[#7b8794]' : lv.purchased ? 'bg-[#2ecc71]' : 'bg-[#ff8a3d]';
  const distM = me && c.lat != null && c.lng != null ? Math.round(haversineMeters(me, [c.lat, c.lng])) : null;

  const history = showHistory
    ? visits
        .filter((v) => v.customer_id === c.id)
        .sort((a, b) => b.visited_at.localeCompare(a.visited_at))
        .slice(0, 8)
    : [];

  return (
    <div className="bg-card border border-line rounded-2xl p-3.5 my-2.5 space-y-1.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h4 className="font-bold text-base flex items-center gap-2 flex-wrap m-0">
          {index !== undefined && <span className="text-ac">{index}.</span>}
          <span className={`w-3 h-3 rounded-full inline-block shrink-0 ${dotColor}`} />
          {c.is_vip && <span>⭐</span>}
          <span>{c.shop_name}</span>
          {c.customer_number && (
            <bdi dir="ltr" className="text-xs font-mono text-[#9aa7b8] bg-card2 px-2 py-0.5 rounded-md border border-line">
              {c.customer_number}
            </bdi>
          )}
        </h4>
        {needV && (
          <span className="text-xs px-2 py-0.5 rounded-lg border border-[#ff8a3d] text-[#ff8a3d]">
            يحتاج زيارة
          </span>
        )}
      </div>

      <div className="text-sm text-[#9aa7b8]">
        {c.owner_name || '—'} • {c.neighborhood}
        {c.sub_area ? ` (${c.sub_area})` : ''} • {c.shop_type || 'بقالة'} • تصنيف{' '}
        <bdi dir="ltr" className="font-mono">{c.grade || 'B'}</bdi>
        {distM !== null && <span className="text-[#38bdf8]"> • {distM}م</span>}
      </div>

      {c.phone && (
        <div className="text-sm text-[#9aa7b8]">
          📱 <bdi dir="ltr" className="font-mono">{fmtPhone(c.phone)}</bdi>
        </div>
      )}

      <div className="text-sm text-[#9aa7b8]">
        {lv
          ? `آخر زيارة: ${new Date(lv.visited_at).toLocaleDateString('ar-SY')} ${
              lv.purchased ? `(اشترى ${lv.order_total || 0})` : '(لم يشترِ)'
            }`
          : 'لم يُزَر بعد'}
        {debt > 0 && (
          <span className="text-[#ff5252] font-bold"> • دين: <bdi dir="ltr">{debt}</bdi></span>
        )}
        {overLimit && (
          <span className="text-[#ff5252] text-xs font-bold mr-1">
            ⚠️ تجاوز السقف (<bdi dir="ltr">{c.credit_limit}</bdi>)
          </span>
        )}
      </div>

      {c.address_note && <div className="text-xs text-[#9aa7b8]">📍 {c.address_note}</div>}
      {c.notes && <div className="text-xs text-[#9aa7b8]">📝 {c.notes}</div>}

      {c.phone && (
        <div className="flex gap-2 pt-1 no-print">
          <a href={telUrl(c.phone)} className="flex-1">
            <button className="w-full min-h-[42px] bg-card2 border border-line rounded-xl text-sm font-bold flex items-center justify-center gap-1.5">
              <span>اتصال</span>
              <span>📞</span>
            </button>
          </a>
          <a href={waUrl(c.phone)} target="_blank" rel="noopener noreferrer" className="flex-1">
            <button className="w-full min-h-[42px] bg-card2 border border-line rounded-xl text-sm font-bold flex items-center justify-center gap-1.5">
              <span>واتساب</span>
              <span>💬</span>
            </button>
          </a>
        </div>
      )}

      <div className="flex gap-1.5 pt-1 flex-wrap no-print">
        <button
          onClick={() => onVisit(c)}
          className="flex-1 min-h-[44px] bg-[#2ecc71] text-[#06210f] rounded-xl text-sm font-bold px-3"
        >
          ✔ زيارة
        </button>
        {c.lat != null && c.lng != null && (
          <a
            href={`https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <button
              type="button"
              className="min-h-[44px] min-w-[44px] bg-[#38bdf8]/20 text-[#38bdf8] border border-[#38bdf8]/50 rounded-xl px-3 font-bold"
              title="توجيه Google Maps"
            >
              🧭
            </button>
          </a>
        )}
        <button
          onClick={() => onLocate(c)}
          className="min-h-[44px] min-w-[44px] bg-card2 border border-line rounded-xl px-3"
          title="موقع على الخريطة"
        >
          🗺
        </button>
        {!showHistory && (
          <button
            onClick={() => onOpenCard(c)}
            className="min-h-[44px] min-w-[44px] bg-card2 border border-line rounded-xl px-3"
            title="ملف العميل"
          >
            📄
          </button>
        )}
        <button
          onClick={() => onEdit(c)}
          className="min-h-[44px] min-w-[44px] bg-card2 border border-line rounded-xl px-3"
          title="تعديل"
        >
          ✏️
        </button>
        <button
          onClick={() => onDelete(c)}
          className="min-h-[44px] min-w-[44px] bg-[#ff5252] text-white rounded-xl px-3"
          title="حذف"
        >
          🗑
        </button>
      </div>

      {showHistory && (
        <div className="pt-2 border-t border-line mt-2">
          <h5 className="text-sm font-bold mb-1">سجل آخر الزيارات</h5>
          {history.length ? (
            history.map((v) => {
              const reason = NO_PURCHASE_REASONS.find((r) => r[0] === v.no_purchase_reason_id);
              return (
                <div key={v.id} className="text-xs text-[#9aa7b8] py-1 border-b border-line/50">
                  {new Date(v.visited_at).toLocaleString('ar-SY')} —{' '}
                  {v.purchased
                    ? `اشترى (${v.order_total || 0} | دفع ${v.amount_paid || 0})`
                    : `لم يشترِ (${reason ? reason[1] : '—'})`}
                </div>
              );
            })
          ) : (
            <p className="text-xs text-[#9aa7b8]">لا زيارات مسجلة</p>
          )}
        </div>
      )}
    </div>
  );
}
