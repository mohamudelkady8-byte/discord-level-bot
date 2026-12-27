import { PALETTES } from './roomBanner.js';

// ---------------------------------------------------------------------
// ألوان
// ---------------------------------------------------------------------
function hexToRgb(hex) {
  const n = Number.parseInt(hex.slice(1), 16);

  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]) {
  return `#${[r, g, b]
    .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
    .join('')}`;
}

export function shade(hex, factor) {
  return toHex(hexToRgb(hex).map((v) => v * factor));
}

export function mix(a, b, t) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);

  return toHex(ca.map((v, i) => v + (cb[i] - v) * t));
}

export function lighten(hex, t) {
  return mix(hex, '#ffffff', t);
}

export function rgba(hex, alpha) {
  return `rgba(${hexToRgb(hex).join(',')},${alpha})`;
}

function deriveTheme(pal) {
  const [c0, c1, c2] = pal.c;

  return {
    card: [shade(c2, 0.92), mix(c2, c1, 0.55), mix(c1, c0, 0.6), shade(c0, 0.75)],
    accent: pal.a,
    label: mix(pal.a, c2, 0.35),
    ring: [lighten(pal.a, 0.5), c2],
    bar: [mix(c2, pal.a, 0.3), lighten(pal.a, 0.35)],
    badge: [lighten(c2, 0.3), shade(c2, 0.75)],
    border: [pal.a, c1],
    glow: pal.rgb
  };
}

// ---------------------------------------------------------------------
// الثيمات: كل ثيم بيغيّر لون الكارت كله + البانر
// ---------------------------------------------------------------------
const GALAXY = {
  card: ['#7c3aed', '#5b21b6', '#2e1065', '#12062b'],
  accent: '#c4b5fd',
  label: '#a78bfa',
  ring: ['#e9d5ff', '#8b5cf6'],
  bar: ['#a78bfa', '#f0abfc'],
  badge: ['#c084fc', '#6d28d9'],
  border: ['#c084fc', '#6d28d9'],
  glow: '167,139,250'
};

const DEFS = [
  { id: 'aurora', name: 'شفق', emoji: '🌌', price: 300, pal: 1, style: 1 },
  { id: 'sunset', name: 'غروب', emoji: '🌇', price: 300, pal: 2, style: 2 },
  { id: 'forest', name: 'غابة', emoji: '🌲', price: 400, pal: 3, style: 6 },
  { id: 'sakura', name: 'ساكورا', emoji: '🌸', price: 400, pal: 4, style: 9 },
  { id: 'goldcity', name: 'مدينة ذهبية', emoji: '🏙️', price: 500, pal: 5, style: 8 },
  { id: 'midnight', name: 'منتصف الليل', emoji: '🌙', price: 500, pal: 6, style: 6 },
  { id: 'synth', name: 'سينث ويف', emoji: '🕹️', price: 600, pal: 0, style: 4 },
  { id: 'ruby', name: 'ياقوت', emoji: '💎', price: 600, pal: 7, style: 7 },
  { id: 'lime', name: 'ليموني', emoji: '🍋', price: 700, pal: 8, style: 5 },
  { id: 'mono', name: 'رمادي هادي', emoji: '🌫️', price: 700, pal: 9, style: 3 },
  { id: 'ocean', name: 'محيط', emoji: '🌊', price: 800, pal: 1, style: 3 },
  { id: 'pinknebula', name: 'سديم وردي', emoji: '🪐', price: 800, pal: 4, style: 0 },
  { id: 'goldaurora', name: 'شفق ذهبي', emoji: '✨', price: 1000, pal: 5, style: 1 },
  { id: 'emeraldsynth', name: 'زمرد نيون', emoji: '💚', price: 1000, pal: 3, style: 4 },
  { id: 'redcity', name: 'مدينة حمراء', emoji: '🔥', price: 1200, pal: 7, style: 8 },
  { id: 'royal', name: 'ملكي', emoji: '👑', price: 1500, pal: 5, style: 0 },

  // خلفيات أنمي
  { id: 'anime_sakura', name: 'أنمي: غروب الساكورا', emoji: '🌸', price: 1500, pal: 4, style: 'sakuraDusk' },
  { id: 'anime_rain', name: 'أنمي: شارع ممطر', emoji: '🌧️', price: 1500, pal: 6, style: 'rainStreet' },
  { id: 'anime_moon', name: 'أنمي: قمر المدرسة', emoji: '🌕', price: 1500, pal: 6, style: 'schoolMoon' },
  { id: 'anime_train', name: 'أنمي: قطر البحر', emoji: '🚃', price: 1800, pal: 2, style: 'seaTrain' },
  { id: 'anime_clouds', name: 'أنمي: سما الصيف', emoji: '☁️', price: 1800, pal: 1, style: 'bigClouds' },
  { id: 'anime_shrine', name: 'أنمي: بوابة المعبد', emoji: '⛩️', price: 2000, pal: 7, style: 'shrineGate' },
  { id: 'anime_cyber', name: 'أنمي: ليلة المستقبل', emoji: '🌃', price: 2000, pal: 0, style: 'cyberNight' },
  { id: 'anime_fireworks', name: 'أنمي: ألعاب نارية', emoji: '🎆', price: 2200, pal: 5, style: 'fireworks' },
  { id: 'anime_snow', name: 'أنمي: قرية التلج', emoji: '❄️', price: 2200, pal: 1, style: 'snowVillage' },
  { id: 'anime_comet', name: 'أنمي: ليلة المذنّب', emoji: '☄️', price: 2500, pal: 0, style: 'cometSky' }
];

export const THEMES = [
  {
    id: 'galaxy',
    name: 'المجرّة',
    emoji: '🔮',
    price: 0,
    banner: null,
    ...GALAXY
  },
  ...DEFS.map((def) => ({
    ...def,
    banner: { style: def.style, pal: def.pal },
    ...deriveTheme(PALETTES[def.pal])
  }))
];

export const DEFAULT_THEME_ID = 'galaxy';

export function getTheme(id) {
  return THEMES.find((theme) => theme.id === id) ?? THEMES[0];
}
