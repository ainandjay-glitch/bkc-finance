import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});

export async function claimMembership(displayName = null) {
  const { data, error } = await supabase.rpc('claim_finance_membership', {
    p_display_name: displayName,
  });
  if (error) {
    console.error('claim_finance_membership error:', error);
    return { member: null, error };
  }
  // RPC returns a row with null id if unauthorized
  if (!data || !data.id) {
    return { member: null, error: null };
  }
  return { member: data, error: null };
}

let activeChannel = null;

export function subscribeRealtime(onTableChange, onStatusChange) {
  unsubscribeRealtime();
  const tables = [
    'offering_types',
    'donors',
    'income_batches',
    'income_items',
    'expense_categories',
    'budgets',
    'expenses',
    'expense_category_links',
    'finance_members',
    'workspace_settings',
    'activity_logs',
  ];

  let channel = supabase.channel('bkc-finance-live');
  for (const table of tables) {
    channel = channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table },
      (payload) => onTableChange(table, payload)
    );
  }

  activeChannel = channel.subscribe((status) => {
    if (onStatusChange) onStatusChange(status);
  });

  return activeChannel;
}

export function unsubscribeRealtime() {
  if (activeChannel) {
    supabase.removeChannel(activeChannel);
    activeChannel = null;
  }
}
