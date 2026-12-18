import { useState } from 'react';
import {
  EAST_NEIGHBORHOODS,
  NEIGHBORHOODS,
  OLD_HOMS_SUB_AREAS,
  SHOP_TYPES,
  WEST_NEIGHBORHOODS,
} from '../constants';
import { haversineMeters } from '../lib/geo';
import { gErr, phoneOK } from '../lib/helpers';
import type { Customer, Grade, ShopType } from '../types';

interface CustomerFormModalProps {
  initial: Partial<Customer>;
  existingCustomers: Customer[];
  onSave: (draft: Partial<Customer>) => Promise<void>;
  onPickOnMap: (currentDraft: Partial<Customer>) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function CustomerFormModal({
  initial,
  existingCustomers,
  onSave,
  onPickOnMap,
  onClose,
  onToast,
}: CustomerFormModalProps) {
  const [form, setForm] = useState<Partial<Customer>>({
    shop_name: '',
    owner_name: '',
    phone: '',
    phone_secondary: '',
    neighborhood: NEIGHBORHOODS[0],
    sub_area: '',
    street_name: '',
    address_note: '',
    shop_type: 'بقالة',
    grade: 'B',
    is_vip: false,
    credit_limit: null,
    notes: '',
    category: 'غذائيات',
    status: 'active',
    ...initial,
  });
  const [err, setErr] = useState('');
  const [locLoading, setLocLoading] = useState(false);

  const handleLocMe = () => {
    if (!navigator.geolocation) return onToast('GPS غير مدعوم');
    setLocLoading(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocLoading(false);
        setForm((f) => ({
          ...f,
          lat: p.coords.latitude,
          lng: p.coords.longitude,
          acc: p.coords.accuracy,
        }));
        if (p.coords.accuracy > 30) {
          onToast(`دقة الموقع ضعيفة (±${Math.round(p.coords.accuracy)}م)`);
        }
      },
      (e) => {
        setLocLoading(false);
        onToast(gErr(e));
      },
      { enableHighAccuracy: true, timeout: 15000 }
    );
  };

  const submit = async () => {
    setErr('');
    const shop = (form.shop_name || '').trim();
    const phone = (form.phone || '').trim();
    const phone2 = (form.phone_secondary || '').trim();

    if (!shop) return setErr('اسم المحل مطلوب');
    if (phone && !phoneOK(phone)) return setErr('رقم الهاتف يجب أن يكون 09 ثم 8 أرقام');
    if (phone2 && !phoneOK(phone2)) return setErr('الرقم الثاني يجب أن يكون 09 ثم 8 أرقام');
    if (form.lat == null || form.lng == null) return setErr('حدد موقع المحل على الخريطة أو بموقعك الحالي أولًا');

    const dup = existingCustomers.find(
      (c) =>
        c.id !== form.id &&
        ((phone && c.phone === phone) ||
          (c.lat != null &&
            c.lng != null &&
            haversineMeters([c.lat, c.lng], [form.lat!, form.lng!]) < 15 &&
            c.shop_name === shop))
    );
    if (dup && !confirm(`يوجد عميل مشابه: ${dup.shop_name} — هل تريد الحفظ على أي حال؟`)) return;

    await onSave({
      ...form,
      shop_name: shop,
      owner_name: (form.owner_name || '').trim(),
      phone,
      phone_secondary: phone2,
      street_name: (form.street_name || '').trim(),
      address_note: (form.address_note || '').trim(),
      notes: (form.notes || '').trim(),
      customer_number: form.id
        ? form.customer_number
        : `C-${String(existingCustomers.length + 1).padStart(4, '0')}`,
    });
  };

  return (
    <div className="space-y-3" dir="rtl">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold">{form.id ? 'تعديل عميل' : 'إضافة عميل جديد'}</h3>
        <button onClick={onClose} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl">
          ✕
        </button>
      </div>

      <div>
        <label className="block text-sm text-[#9aa7b8] mb-1">اسم المحل *</label>
        <input
          dir="rtl"
          className="w-full text-right bg-card border border-line rounded-xl p-2.5 min-h-[46px]"
          value={form.shop_name || ''}
          onChange={(e) => setForm({ ...form, shop_name: e.target.value })}
        />
      </div>

      <div>
        <label className="block text-sm text-[#9aa7b8] mb-1">اسم صاحب المحل</label>
        <input
          dir="rtl"
          className="w-full text-right bg-card border border-line rounded-xl p-2.5 min-h-[46px]"
          value={form.owner_name || ''}
          onChange={(e) => setForm({ ...form, owner_name: e.target.value })}
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-sm text-[#9aa7b8] mb-1">
            الهاتف (<bdi dir="ltr">09XXXXXXXX</bdi>)
          </label>
          <input
            dir="ltr"
            inputMode="numeric"
            maxLength={10}
            className="w-full text-left font-mono bg-card border border-line rounded-xl p-2.5 min-h-[46px]"
            value={form.phone || ''}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
          />
        </div>
        <div>
          <label className="block text-sm text-[#9aa7b8] mb-1">هاتف ثانٍ</label>
          <input
            dir="ltr"
            inputMode="numeric"
            maxLength={10}
            className="w-full text-left font-mono bg-card border border-line rounded-xl p-2.5 min-h-[46px]"
            value={form.phone_secondary || ''}
            onChange={(e) => setForm({ ...form, phone_secondary: e.target.value })}
          />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div>
          <label className="block text-sm text-[#9aa7b8] mb-1">الحي</label>
          <select
            dir="rtl"
            className="w-full text-right bg-card border border-line rounded-xl p-2.5 min-h-[46px]"
            value={form.neighborhood || NEIGHBORHOODS[0]}
            onChange={(e) => setForm({ ...form, neighborhood: e.target.value })}
          >
            <optgroup label="أحياء حمص الشرقية">
              {EAST_NEIGHBORHOODS.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </optgroup>
            <optgroup label="أحياء حمص الغربية">
              {WEST_NEIGHBORHOODS.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </optgroup>
          </select>
        </div>
        <div>
          <label className="block text-sm text-[#9aa7b8] mb-1">نوع المحل</label>
          <select
            dir="rtl"
            className="w-full text-right bg-card border border-line rounded-xl p-2.5 min-h-[46px]"
            value={form.shop_type || 'بقالة'}
            onChange={(e) => setForm({ ...form, shop_type: e.target.value as ShopType })}
          >
            {SHOP_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-sm text-[#9aa7b8] mb-1">التصنيف</label>
          <select
            dir="rtl"
            className="w-full text-right bg-card border border-line rounded-xl p-2.5 min-h-[46px]"
            value={form.grade || 'B'}
            onChange={(e) => setForm({ ...form, grade: e.target.value as Grade })}
          >
            {(['A', 'B', 'C'] as Grade[]).map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>
        </div>
      </div>

      {form.neighborhood === 'حمص القديمة' && (
        <div>
          <label className="block text-sm text-[#9aa7b8] mb-1">الحارة الفرعية (حمص القديمة)</label>
          <select
            dir="rtl"
            className="w-full text-right bg-card border border-line rounded-xl p-2.5 min-h-[46px]"
            value={form.sub_area || ''}
            onChange={(e) => setForm({ ...form, sub_area: e.target.value })}
          >
            <option value="">— اختر الحارة —</option>
            {OLD_HOMS_SUB_AREAS.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-sm text-[#9aa7b8] mb-1">الشارع</label>
          <input
            dir="rtl"
            className="w-full text-right bg-card border border-line rounded-xl p-2.5 min-h-[46px]"
            value={form.street_name || ''}
            onChange={(e) => setForm({ ...form, street_name: e.target.value })}
          />
        </div>
        <div>
          <label className="block text-sm text-[#9aa7b8] mb-1">سقف الدين المسموح</label>
          <input
            dir="ltr"
            type="number"
            min={0}
            className="w-full text-left font-mono bg-card border border-line rounded-xl p-2.5 min-h-[46px]"
            value={form.credit_limit ?? ''}
            onChange={(e) => setForm({ ...form, credit_limit: e.target.value ? +e.target.value : null })}
          />
        </div>
      </div>

      <div>
        <label className="block text-sm text-[#9aa7b8] mb-1">وصف العنوان / أوقات الدوام</label>
        <input
          dir="rtl"
          placeholder="مثال: مقابل الفرن - 9 ص حتى 8 م"
          className="w-full text-right bg-card border border-line rounded-xl p-2.5 min-h-[46px]"
          value={form.address_note || ''}
          onChange={(e) => setForm({ ...form, address_note: e.target.value })}
        />
      </div>

      <div>
        <label className="block text-sm text-[#9aa7b8] mb-1">ملاحظات</label>
        <textarea
          dir="rtl"
          rows={2}
          className="w-full text-right bg-card border border-line rounded-xl p-2.5"
          value={form.notes || ''}
          onChange={(e) => setForm({ ...form, notes: e.target.value })}
        />
      </div>

      <label className="inline-flex items-center gap-2 bg-card border border-line rounded-full px-3 py-1.5 cursor-pointer">
        <input
          type="checkbox"
          checked={Boolean(form.is_vip)}
          onChange={(e) => setForm({ ...form, is_vip: e.target.checked })}
        />
        <span>⭐ عميل مفضّل <bdi dir="ltr">VIP</bdi></span>
      </label>

      <div className="text-sm text-[#9aa7b8]">
        {form.lat != null ? (
          <span>
            📍 <bdi dir="ltr" className="font-mono">{form.lat.toFixed(5)}, {form.lng?.toFixed(5)}</bdi>
            {form.acc ? ` (دقة ±${Math.round(form.acc)}م)` : ''}
          </span>
        ) : (
          <span className="text-[#ff8a3d]">⚠️ لم يُحدَّد الموقع بعد</span>
        )}
      </div>

      {err && <div className="text-sm text-[#ff5252] font-bold">{err}</div>}

      <div className="flex gap-2">
        <button
          onClick={handleLocMe}
          disabled={locLoading}
          className="flex-1 min-h-[46px] bg-card border border-line rounded-xl font-bold text-sm"
        >
          {locLoading ? 'جارٍ التحديد…' : '📍 موقعي الحالي'}
        </button>
        <button
          onClick={() => onPickOnMap(form)}
          className="flex-1 min-h-[46px] bg-card border border-line rounded-xl font-bold text-sm"
        >
          🗺 حدد على الخريطة
        </button>
      </div>

      <button
        onClick={submit}
        className="w-full min-h-[48px] bg-ac text-black rounded-xl font-bold text-base"
      >
        💾 حفظ العميل
      </button>
    </div>
  );
}
