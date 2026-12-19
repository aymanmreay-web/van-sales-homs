import { useEffect, useState } from 'react';
import { APP_VERSION } from '../constants';
import { hashPin } from '../lib/helpers';
import type { AppSettings } from '../types';

interface SettingsSheetProps {
  settings: AppSettings;
  counts: { customers: number; visits: number; streets: number };
  onSaveSettings: (s: AppSettings) => void;
  onClearTiles: () => Promise<void>;
  onClose: () => void;
  onToast: (m: string) => void;
}

export function SettingsSheet({
  settings,
  counts,
  onSaveSettings,
  onClearTiles,
  onClose,
  onToast,
}: SettingsSheetProps) {
  const [form, setForm] = useState<AppSettings>(settings);
  const [pinInput, setPinInput] = useState('');
  const [storageMb, setStorageMb] = useState('—');
  const [tileCount, setTileCount] = useState(0);

  useEffect(() => {
    if (navigator.storage?.estimate) {
      navigator.storage.estimate().then((e) => setStorageMb(((e.usage || 0) / 1048576).toFixed(2))).catch(() => {});
    }
    caches.open('vs-tiles').then((c) => c.keys()).then((k) => setTileCount(k.length)).catch(() => {});
  }, []);

  const handlePin = async () => {
    const p = pinInput.trim();
    if (!p && form.pin_enabled) {
      localStorage.removeItem('pinHash');
      const next = { ...form, pin_enabled: false };
      setForm(next);
      onSaveSettings(next);
      onToast('تم تعطيل قفل PIN');
      return;
    }
    if (!/^\d{4}$/.test(p)) return onToast('أدخل 4 أرقام');
    localStorage.pinHash = await hashPin(p);
    const next = { ...form, pin_enabled: true };
    setForm(next);
    onSaveSettings(next);
    setPinInput('');
    onToast('✔ تم تفعيل قفل PIN');
  };

  return (
    <div className="space-y-3" dir="rtl">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold">⚙️ الإعدادات وصحة النظام</h3>
        <button onClick={onClose} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl">
          ✕
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-xs text-[#9aa7b8] mb-1">تنبيه التأخر (أيام)</label>
          <input
            dir="ltr"
            type="number"
            min={1}
            value={form.overdue_days}
            onChange={(e) => setForm({ ...form, overdue_days: Math.max(1, +e.target.value || 14) })}
            className="w-full bg-card border border-line rounded-xl p-2.5"
          />
        </div>
        <div>
          <label className="block text-xs text-[#9aa7b8] mb-1">نصف قطر الشارع (متر)</label>
          <input
            dir="ltr"
            type="number"
            min={5}
            value={form.street_match_radius_m}
            onChange={(e) => setForm({ ...form, street_match_radius_m: Math.max(5, +e.target.value || 20) })}
            className="w-full bg-card border border-line rounded-xl p-2.5"
          />
        </div>
        <div>
          <label className="block text-xs text-[#9aa7b8] mb-1">نافذة التراجع (دقائق)</label>
          <input
            dir="ltr"
            type="number"
            min={1}
            value={form.undo_window_min}
            onChange={(e) => setForm({ ...form, undo_window_min: Math.max(1, +e.target.value || 10) })}
            className="w-full bg-card border border-line rounded-xl p-2.5"
          />
        </div>
        <div>
          <label className="block text-xs text-[#9aa7b8] mb-1">هدف الزيارات اليومي</label>
          <input
            dir="ltr"
            type="number"
            min={1}
            value={form.daily_target_visits}
            onChange={(e) => setForm({ ...form, daily_target_visits: Math.max(1, +e.target.value || 20) })}
            className="w-full bg-card border border-line rounded-xl p-2.5"
          />
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <label className="inline-flex items-center gap-2 bg-card border border-line rounded-full px-3 py-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={form.battery_saver}
            onChange={(e) => setForm({ ...form, battery_saver: e.target.checked })}
          />
          <span>🔋 وضع توفير البطارية لـ <bdi dir="ltr">GPS</bdi> (تقليل معدل التحديث)</span>
        </label>
        <label className="inline-flex items-center gap-2 bg-card border border-line rounded-full px-3 py-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={form.screen_off_mode}
            onChange={(e) => setForm({ ...form, screen_off_mode: e.target.checked })}
          />
          <span>🌙 وضع إطفاء الشاشة أثناء التتبع (<bdi dir="ltr">AMOLED Black</bdi>)</span>
        </label>
      </div>

      <div>
        <label className="block text-xs text-[#9aa7b8] mb-1">مفتاح <bdi dir="ltr">Google Places API</bdi> (اختياري)</label>
        <input
          dir="ltr"
          type="password"
          placeholder="AIza..."
          value={form.google_places_key || ''}
          onChange={(e) => setForm({ ...form, google_places_key: e.target.value })}
          className="w-full bg-card border border-line rounded-xl p-2.5 text-left font-mono text-xs"
        />
      </div>

      <button
        onClick={() => {
          onSaveSettings(form);
          onToast('✔ تم حفظ الإعدادات');
        }}
        className="w-full min-h-[46px] bg-ac text-black rounded-xl font-bold"
      >
        💾 حفظ الإعدادات
      </button>

      <div className="border-t border-line pt-3 space-y-2">
        <h4 className="font-bold text-sm">🔒 قفل التطبيق برمز <bdi dir="ltr">PIN</bdi></h4>
        <div className="flex gap-2">
          <input
            dir="ltr"
            type="password"
            inputMode="numeric"
            maxLength={4}
            placeholder="4 أرقام"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            className="flex-1 bg-card border border-line rounded-xl p-2.5 text-center font-mono"
          />
          <button
            onClick={handlePin}
            className="bg-card2 border border-line rounded-xl px-4 font-bold text-sm"
          >
            {form.pin_enabled ? 'تغيير / تعطيل' : 'تفعيل PIN'}
          </button>
        </div>
      </div>

      <div className="border-t border-line pt-3 space-y-2">
        <h4 className="font-bold text-sm">🩺 صحة النظام</h4>
        <div className="bg-card border border-line rounded-xl p-3 text-xs text-[#9aa7b8] space-y-1">
          <div>الإصدار: <bdi dir="ltr" className="font-mono text-white">{APP_VERSION}</bdi></div>
          <div>العملاء: {counts.customers} • الزيارات: {counts.visits} • الشوارع: {counts.streets}</div>
          <div>المساحة المستخدمة: <bdi dir="ltr" className="font-mono">{storageMb} MB</bdi> • بلاطات مخزنة: <bdi dir="ltr">{tileCount}</bdi></div>
          <div>الاتصال: {navigator.onLine ? 'متصل 🟢' : 'أوفلاين 🔴'}</div>
        </div>
        <button
          onClick={onClearTiles}
          className="w-full min-h-[42px] bg-[#ff8a3d] text-black rounded-xl font-bold text-sm"
        >
          🧹 مسح كاش بلاطات الخريطة
        </button>
      </div>
    </div>
  );
}
