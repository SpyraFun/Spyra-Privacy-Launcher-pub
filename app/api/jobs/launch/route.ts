import { NextRequest, NextResponse } from 'next/server';
import { getLaunch, updateLaunch, redis } from '@/lib/db';
import { verifySessionJwt } from '@/lib/auth';
import { decryptSecret } from '@/lib/crypto';
import { createDepositForOwner } from '@/lib/privacy-cash';
import { withdrawToLaunchWallet } from '@/lib/launch/withdraw';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  // Allow either an internal secret header or a valid user session
  const internalSecret = req.headers.get('x-internal-job-secret');
  let userSub: string | null = null;
  if (!internalSecret || internalSecret !== process.env.APP_INTERNAL_JOB_SECRET) {
    const user = await verifySessionJwt(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    userSub = user.sub;
  }

  const { id } = await req.json();
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const rec = await getLaunch(id);
  if (!rec) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (userSub && rec.userSub !== userSub) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  try {
    // Decrypt platform wallet secret and create deposit
    const encKey = await redis.get<string>(`user:${rec.userSub}:platformWalletEnc`);
    if (!encKey) return NextResponse.json({ error: 'Platform wallet not initialized' }, { status: 400 });
    const ownerSecretB58 = await decryptSecret(encKey, process.env.APP_JWT_SECRET!);

    await updateLaunch(id, { status: 'deposit_in_progress', privacyCash: { ...(rec.privacyCash || {}), status: 'deposit_in_progress' } });
    const dep: any = await createDepositForOwner({ amountLamports: rec.amountLamports, ownerSecretB58 });
    const depositId = dep?.depositId;
    const depositAddress = dep?.depositAddress;
    await updateLaunch(id, {
      privacyCash: { ...(rec.privacyCash || {}), depositId, depositAddress, status: 'deposit_pending' },
      status: 'deposit_pending',
    });

    // Attempt immediate withdraw to the launch wallet
    // try {
    //   const w = await withdrawToLaunchWallet({ userSub: rec.userSub, launchId: id });
    //   console.log('[jobs/launch] withdraw attempt result', { id, status: (w as any)?.status || ((w as any)?.ok ? 'ok' : 'unknown') });
    // } catch (e: any) {
    //   console.warn('[jobs/launch] withdraw attempt failed', { id, message: e?.message });
    // }

    return NextResponse.json({ ok: true, id, depositId, depositAddress });
  } catch (e: any) {
    console.error('[jobs/launch] failed', e?.message || e);
    await updateLaunch(id, { status: 'error', privacyCash: { ...(rec.privacyCash || {}), status: 'error' } });
    return NextResponse.json({ error: 'job_failed', message: e?.message || 'unknown' }, { status: 500 });
  }
}


