import { useState } from 'react';
import { NO_PURCHASE_REASONS } from '../constants';
import { haversineMeters } from '../lib/geo';
import type { Customer, Product, Visit } from '../types';

interface VisitModalProps {
  customer: Customer;
  products: Product[];
  me: [number, number] | null;
  onSave: (visit: Partial<Visit>) => Promise<void>;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function VisitModal({ customer, products, me, onSave, onClose, onToast }: VisitModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [purchased, setPurchased] = useState(false);
  const [total, setTotal] = useState('');
  const [paid, setPaid] = useState('');
  const [selProdId, setSelProdId] = useState(products[0]?.id || '');
  const [qty, setQty] = useState(1);
  const [items, setItems] = useState<{ name: string; qty: number; sub: number }[]>([]);
  const [reasonId, setReasonId] = useState(1);
  const [note, setNote] = useState('');
  const [followUp, setFollowUp] = useState(false);
  const [followDate, setFollowDate] = useState('');

  const addProductItem = () => {
    const p = products.find((x) => x.id === selProdId);
    if (!p) return;
    const sub = (p.default_price || 0) * qty;
    setItems((prev) => [...prev, { name: p.name, qty, sub }]);
    setTotal(String((Number(total) || 0) + sub));
  };

  const handleReasonChange = (id: number) => {
    setReasonId(id);
    if (id === 3 || id === 6) {
      setFollowUp(true);
      const d = new Date();
      d.setDate(d.getDate() + 7);
      setFollowDate(d.toISOString().slice(0, 10));
    }
  };

  const submit = async () => {
    const visit: Partial<Visit> = {
      customer_id: customer.id,
      visited: true,
      purchased,
      visited_at: new Date().toISOString(),
      follow_up_needed: false,
    };
    if (me && customer.lat != null && customer.lng != null) {
      const dist = Math.round(haversineMeters(me, [customer.lat, customer.lng]));
      visit.visit_lat = me[0];
      visit.visit_lng = me[1];
      visit.distance_from_shop_m = dist;
      if (dist > 100) onToast(`⚠️ تنبيه: أنت بعيد ${dist}م عن المحل`);
    }
    if (purchased) {
      const t = Number(total) || 0;
      const p = Number(paid) || 0;
      visit.order_total = t;
      visit.amount_paid = p;
      visit.payment_method = p >= t ? 'cash' : p > 0 ? 'partial' : 'deferred';
    } else {
      visit.no_purchase_reason_id = reasonId;
      visit.no_purchase_note = note.trim();
      visit.follow_up_needed = followUp;
      visit.follow_up_date = followDate || null;
    }
    await onSave(visit);
  };

  return (
    <div className="space-y-3" dir="rtl">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold">زيارة: {customer.shop_name}</h3>
        <button onClick={onClose} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl">
          ✕
        </button>
      </div>

      {step === 1 && (
        <div className="space-y-3">
          <p className="text-base">هل تمت الزيارة؟</p>
          <div className="flex gap-2">
            <button
              onClick={() => setStep(2)}
              className="flex-1 min-h-[48px] bg-[#2ecc71] text-[#06210f] rounded-xl font-bold"
            >
              ✔ نعم
            </button>
            <button
              onClick={onClose}
              className="flex-1 min-h-[48px] bg-card border border-line rounded-xl font-bold"
            >
              لا بعد
            </button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-3">
          <p className="text-base">هل اشترى العميل؟</p>
          <div className="flex gap-2">
            <button
              onClick={() => {
                setPurchased(true);
                setStep(3);
              }}
              className="flex-1 min-h-[48px] bg-[#2ecc71] text-[#06210f] rounded-xl font-bold"
            >
              نعم اشترى
            </button>
            <button
              onClick={() => {
                setPurchased(false);
                setStep(3);
              }}
              className="flex-1 min-h-[48px] bg-[#ff8a3d] text-black rounded-xl font-bold"
            >
              لم يشترِ
            </button>
          </div>
        </div>
      )}

      {step === 3 && purchased && (
        <div className="space-y-3">
          {products.length > 0 && (
            <div className="bg-card border border-line rounded-xl p-3 space-y-2">
              <label className="block text-xs text-[#9aa7b8]">إضافة منتج سريع للفاتورة</label>
              <div className="flex gap-2">
                <select
                  dir="rtl"
                  className="flex-1 text-right bg-card2 border border-line rounded-xl p-2 min-h-[42px]"
                  value={selProdId}
                  onChange={(e) => setSelProdId(e.target.value)}
                >
                  {products
                    .filter((p) => p.is_active !== false)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.default_price})
                      </option>
                    ))}
                </select>
                <input
                  dir="ltr"
                  type="number"
                  min={1}
                  value={qty}
                  onChange={(e) => setQty(Math.max(1, +e.target.value || 1))}
                  className="w-16 text-center bg-card2 border border-line rounded-xl p-2 min-h-[42px]"
                />
                <button
                  onClick={addProductItem}
                  className="bg-ac text-black font-bold px-3 rounded-xl min-h-[42px]"
                >
                  ＋
                </button>
              </div>
              {items.length > 0 && (
                <div className="text-xs text-[#9aa7b8] space-y-0.5">
                  {items.map((it, idx) => (
                    <div key={idx}>
                      {it.name} × {it.qty} = <bdi dir="ltr">{it.sub}</bdi>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-sm text-[#9aa7b8] mb-1">إجمالي الفاتورة</label>
            <input
              dir="ltr"
              type="number"
              inputMode="decimal"
              min={0}
              className="w-full text-left font-mono bg-card border border-line rounded-xl p-2.5 min-h-[46px]"
              value={total}
              onChange={(e) => setTotal(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-sm text-[#9aa7b8] mb-1">المدفوع نقدًا الآن</label>
            <input
              dir="ltr"
              type="number"
              inputMode="decimal"
              min={0}
              className="w-full text-left font-mono bg-card border border-line rounded-xl p-2.5 min-h-[46px]"
              value={paid}
              onChange={(e) => setPaid(e.target.value)}
            />
          </div>
          <p className="text-xs text-[#9aa7b8]">الفرق يُسجَّل كدين آجل على العميل.</p>
          <button
            onClick={submit}
            className="w-full min-h-[48px] bg-ac text-black rounded-xl font-bold"
          >
            💾 حفظ الزيارة
          </button>
        </div>
      )}

      {step === 3 && !purchased && (
        <div className="space-y-3">
          <div>
            <label className="block text-sm text-[#9aa7b8] mb-1">السبب</label>
            <select
              dir="rtl"
              className="w-full text-right bg-card border border-line rounded-xl p-2.5 min-h-[46px]"
              value={reasonId}
              onChange={(e) => handleReasonChange(+e.target.value)}
            >
              {NO_PURCHASE_REASONS.map(([id, label]) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm text-[#9aa7b8] mb-1">ملاحظة</label>
            <input
              dir="rtl"
              className="w-full text-right bg-card border border-line rounded-xl p-2.5 min-h-[46px]"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <label className="inline-flex items-center gap-2 bg-card border border-line rounded-full px-3 py-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={followUp}
              onChange={(e) => setFollowUp(e.target.checked)}
            />
            <span>متابعة لاحقة</span>
          </label>
          {followUp && (
            <input
              dir="ltr"
              type="date"
              className="w-full text-left bg-card border border-line rounded-xl p-2.5 min-h-[46px]"
              value={followDate}
              onChange={(e) => setFollowDate(e.target.value)}
            />
          )}
          <button
            onClick={submit}
            className="w-full min-h-[48px] bg-ac text-black rounded-xl font-bold"
          >
            💾 حفظ الزيارة
          </button>
        </div>
      )}
    </div>
  );
}
