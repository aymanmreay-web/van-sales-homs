import { useState } from 'react';
import type { Product } from '../types';

interface ProductsSheetProps {
  products: Product[];
  onAdd: (p: { name: string; unit: string; default_price: number; is_active: boolean }) => Promise<void>;
  onDelete: (p: Product) => Promise<void>;
  onClose: () => void;
}

export function ProductsSheet({ products, onAdd, onDelete, onClose }: ProductsSheetProps) {
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('قطعة');
  const [price, setPrice] = useState('');

  const handleAdd = async () => {
    if (!name.trim()) return;
    await onAdd({ name: name.trim(), unit: unit.trim() || 'قطعة', default_price: Number(price) || 0, is_active: true });
    setName('');
    setPrice('');
  };

  return (
    <div className="space-y-3" dir="rtl">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold">📦 دليل المنتجات ({products.length})</h3>
        <button onClick={onClose} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl">
          ✕
        </button>
      </div>

      <div className="bg-card border border-line rounded-2xl p-3 space-y-2">
        <input
          dir="rtl"
          placeholder="اسم المنتج (مثال: زيت نباتي 1 لتر)"
          className="w-full text-right bg-card2 border border-line rounded-xl p-2.5 min-h-[44px]"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="grid grid-cols-2 gap-2">
          <input
            dir="rtl"
            placeholder="الوحدة"
            className="w-full text-right bg-card2 border border-line rounded-xl p-2.5 min-h-[44px]"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
          />
          <input
            dir="ltr"
            type="number"
            min={0}
            placeholder="السعر الافتراضي"
            className="w-full text-left font-mono bg-card2 border border-line rounded-xl p-2.5 min-h-[44px]"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
        </div>
        <button onClick={handleAdd} className="w-full min-h-[44px] bg-ac text-black rounded-xl font-bold">
          ＋ إضافة منتج
        </button>
      </div>

      {products.length ? (
        products.map((p) => (
          <div key={p.id} className="bg-card border border-line rounded-xl p-3 flex items-center justify-between">
            <div>
              <b>{p.name}</b>
              <div className="text-xs text-[#9aa7b8]">
                {p.unit} • السعر: <bdi dir="ltr" className="font-mono">{p.default_price}</bdi>
              </div>
            </div>
            <button
              onClick={() => onDelete(p)}
              className="min-w-[40px] min-h-[40px] bg-[#ff5252] text-white rounded-xl"
            >
              🗑
            </button>
          </div>
        ))
      ) : (
        <p className="text-sm text-[#9aa7b8]">لا منتجات مضافة بعد</p>
      )}
    </div>
  );
}
