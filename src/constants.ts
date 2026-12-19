import type { AppSettings, ShopType } from './types';

export const APP_VERSION = '3.0.0';

export type HomsSector = 'الشرقية' | 'الغربية';

export const EAST_NEIGHBORHOODS = [
  'الخالدية',
  'البياضة',
  'وادي الذهب',
  'النزهة',
  'عكرمة',
  'السبيل',
  'كرم الزيتون',
  'كرم اللوز',
  'فيروزة',
  'زيدل',
  'الأرمن',
  'العباسية - المهاجرين',
  'ضاحية الوليد',
  'الزهراء',
  'جب الجندلي',
  'حمص القديمة',
] as const;

export const WEST_NEIGHBORHOODS = [
  'الوعر',
  'الغوطة',
  'الدبلان',
  'الحمرا',
  'الملعب',
  'المحطة',
  'الإنشاءات',
  'كرم الشامي',
  'القصور',
  'القرابيص',
  'جورة الشياح',
  'بابا عمرو',
  'السلطانية',
  'جوبر',
] as const;

export const NEIGHBORHOODS = [...EAST_NEIGHBORHOODS, ...WEST_NEIGHBORHOODS] as const;

export const getNeighborhoodSector = (nb?: string): HomsSector =>
  (WEST_NEIGHBORHOODS as readonly string[]).includes(nb || '') ? 'الغربية' : 'الشرقية';

export const OLD_HOMS_SUB_AREAS = [
  'باب هود',
  'باب الدريب',
  'باب السباع',
  'باب تدمر',
  'باب التركمان',
  'الحميدية',
  'العدوية',
  'بستان الديوان',
  'الورشة',
] as const;

export const SHOP_TYPES: ShopType[] = ['بقالة', 'سوبرماركت', 'جملة', 'كشك', 'مطعم', 'أخرى'];

export const NO_PURCHASE_REASONS: [number, string][] = [
  [1, 'صاحب المحل أو المسؤول غير موجود'],
  [2, 'المحل مغلق مؤقتًا'],
  [3, 'لا تتوفر سيولة نقدية'],
  [4, 'يطلب سعرًا مخفضًا أو عرضًا'],
  [5, 'محل جملة ويطلب سعر الجملة'],
  [6, 'يطلب فاتورة آجلة'],
  [7, 'لديه مخزون كافٍ'],
  [8, 'غير مهتم حاليًا'],
  [9, 'يتعامل مع مورد آخر'],
  [10, 'سبب آخر'],
];

export const DEFAULT_SETTINGS: AppSettings = {
  overdue_days: 14,
  street_match_radius_m: 20,
  undo_window_min: 10,
  daily_target_visits: 20,
  daily_target_sales: 0,
  battery_saver: false,
  screen_off_mode: false,
  pin_enabled: false,
  base_layer: 'voyager',
};

export const SB_URL = 'https://dqpjxmjfyyhbuzuanqpz.supabase.co';
export const SB_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRxcGp4bWpmeXloYnV6dWFucXB6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc1NTcyNzQsImV4cCI6MjExMzEzMzI3NH0.kTwWUlAdrrzo84CksxixeJYxDampw4faxfiMgwvq5yo';

export const TILE_LAYERS = {
  voyager: {
    label: 'خريطة عصرية (Voyager)',
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    attr: '© OpenStreetMap © CARTO',
  },
  dark: {
    label: 'الوضع الداكن (Dark)',
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    attr: '© OpenStreetMap © CARTO',
  },
  osm: {
    label: 'خريطة الشوارع (OSM)',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attr: '© OpenStreetMap',
  },
  satellite: {
    label: 'قمر صناعي (Satellite)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attr: 'Tiles © Esri',
  },
};
