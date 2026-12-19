import { NextResponse } from 'next/server';
import { isSupabaseConfigured } from '@/lib/supabase';

export async function GET() {
  const configuredUrl = process.env.NEXT_PUBLIC_MULTIPLAYER_URL;
  const multiplayerUrl =
    configuredUrl && !configuredUrl.includes('your-colyseus-server') ? configuredUrl : null;
  return NextResponse.json({
    ok: true,
    service: 'extreme-drive-frontend',
    timestamp: new Date().toISOString(),
    supabaseConfigured: isSupabaseConfigured(),
    multiplayerConfigured: Boolean(multiplayerUrl),
    multiplayerUrl: multiplayerUrl ?? 'http://localhost:2567',
  });
}
