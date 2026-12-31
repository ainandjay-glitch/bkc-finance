// Supabase Cloud Configuration (Publishable key — protected by Row Level Security)
export const SUPABASE_URL = 'https://pwstiamufxnagvaslsla.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_apK8kU_XWs2YhAQQuGMbXA_adoGrTSH';

export const CURRENCY_SYMBOL = '£';
export const CURRENCY_CODE = 'GBP';
export const AVAILABLE_YEARS = [2026, 2027, 2028, 2029, 2030];
const currentYear = new Date().getFullYear();
export const DEFAULT_YEAR = AVAILABLE_YEARS.includes(currentYear) ? currentYear : AVAILABLE_YEARS[0];
