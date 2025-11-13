import { NextRequest, NextResponse } from 'next/server';
import { getLaunch, updateLaunch } from '@/lib/db';
import { verifySessionJwt } from '@/lib/auth';
import { uploadMetadataViaPumpFun, getPortalCreateTxBytes } from '@/lib/pump';
import { env } from '@/lib/env';
import { getConnection } from '@/lib/solana';
import { Keypair, PublicKey, VersionedTransaction, SendTransactionError, LAMPORTS_PER_SOL } from '@solana/web3.js';
import { decryptSecret } from '@/lib/crypto';
import bs58 from 'bs58';
import { rateLimit } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  const rl = await rateLimit(req, 'job-pump-create');
  if (!rl.allowed) return NextResponse.json({ error: 'Too Many Requests' }, { status: 429 });
  const user = await verifySessionJwt(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await req.json();
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
  const rec = await getLaunch(id);
  if (!rec || rec.userSub !== user.sub) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!rec.launchWallet) return NextResponse.json({ error: 'No launchWallet set' }, { status: 400 });
  if (!rec.launchWalletEnc) return NextResponse.json({ error: 'No server launch key stored' }, { status: 400 });

  // Decrypt server-held launch wallet keypair
  const secretB58 = await decryptSecret(rec.launchWalletEnc, process.env.APP_JWT_SECRET!);
  const launchKp = Keypair.fromSecretKey(bs58.decode(secretB58));
  // Generate mint on server
  const mintKp = Keypair.generate();

  // Pump.fun Portal only
  const meta: any = rec.meta || {};
  if (!meta?.imageUrl || !meta?.desc || !meta?.name || !meta?.symbol) {
    return NextResponse.json({ error: 'missing_metadata' }, { status: 400 });
  }
  const uploaded = await uploadMetadataViaPumpFun({
    name: meta.name,
    ticker: meta.symbol,
    description: meta.desc,
    imageUrl: meta.imageUrl,
    twitter: meta.twitter,
    telegram: meta.telegram,
    website: meta.website,
  });
  // Calculate buy amount from current balance.
  // Priority: user-provided meta.initialBuyAmount (SOL). Otherwise, spend balance minus a small reserve.
  const connection = getConnection();
  const balanceLamports = await connection.getBalance(new PublicKey(rec.launchWallet));
  const RESERVE_LAMPORTS = Math.floor(0.005 * LAMPORTS_PER_SOL); // leave ~0.005 SOL after everything
  const SAFETY_LAMPORTS = 1_000_000; // 0.001 SOL buffer
  const availableLamports = Math.max(0, balanceLamports - RESERVE_LAMPORTS - SAFETY_LAMPORTS);
  const requestedBuySolRaw = (rec.meta as any)?.initialBuyAmount;
  const requestedBuySol = (requestedBuySolRaw !== undefined && requestedBuySolRaw !== null && requestedBuySolRaw !== '')
    ? Number(requestedBuySolRaw)
    : undefined;
  // Clamp to available
  const maxBuySol = availableLamports / LAMPORTS_PER_SOL;
  let amountSol = Math.max(0, Math.min(requestedBuySol ?? maxBuySol, maxBuySol));
  const payerPubkey = rec.launchWallet;
  // First pass: build transaction with the target amount
  let bytes = await getPortalCreateTxBytes({
    payerPubkey,
    mintPubkey: mintKp.publicKey.toBase58(),
    metadataUri: uploaded.metadataUri,
    amountSol,
    slippageBps: 1000,
  });
  // Sign and submit on server
  let sig: string;
  const raw = Uint8Array.from(bytes);
  // Pump Portal returns versioned transactions for trade-local
  let vtx = VersionedTransaction.deserialize(raw);
  // Derive required signers and fee payer (first required signer)
  const msg: any = vtx.message as any;
  const header = msg?.header || { numRequiredSignatures: 0 };
  const staticKeys = (msg?.staticAccountKeys || msg?.accountKeys || []) as any[];
  const normalize = (k: any) => (typeof k === 'string' ? k : (k?.toBase58 ? k.toBase58() : String(k)));
  const accountKeys = staticKeys.map(normalize);
  const requiredSigners = accountKeys.slice(0, header.numRequiredSignatures || 0);
  const feePayer = requiredSigners[0];
  // Sign only with keys that are actually required
  const candidates = [mintKp, launchKp];
  const signersToUse = candidates.filter((kp) => requiredSigners.includes(kp.publicKey.toBase58()));
  const signed = signersToUse.map((kp) => kp.publicKey.toBase58());
  if (signersToUse.length === 0) {
    return NextResponse.json({ error: 'no_matching_signers', requiredSigners, feePayer, have: candidates.map(c => c.publicKey.toBase58()) }, { status: 400 });
  }
  try { vtx.sign(signersToUse as any); } catch {}
  // Compute exact network fee and, if necessary, reduce buy amount to keep reserve
  try {
    const feeResp = await connection.getFeeForMessage(vtx.message as any);
    const feeLamports = Math.max(0, (feeResp?.value as number | null) ?? 0);
    const payerBalance = await connection.getBalance(new PublicKey(feePayer)).catch(() => balanceLamports);
    const maxBuyAfterFeeLamports = Math.max(0, payerBalance - feeLamports - RESERVE_LAMPORTS - SAFETY_LAMPORTS);
    const maxBuyAfterFeeSol = maxBuyAfterFeeLamports / LAMPORTS_PER_SOL;
    if (amountSol > maxBuyAfterFeeSol) {
      amountSol = Math.max(0, maxBuyAfterFeeSol);
      // Rebuild with reduced amount
      bytes = await getPortalCreateTxBytes({
        payerPubkey,
        mintPubkey: mintKp.publicKey.toBase58(),
        metadataUri: uploaded.metadataUri,
        amountSol,
        slippageBps: 1000,
      });
      vtx = VersionedTransaction.deserialize(Uint8Array.from(bytes));
      // Re-derive signers
      const msg2: any = vtx.message as any;
      const header2 = msg2?.header || { numRequiredSignatures: 0 };
      const staticKeys2 = (msg2?.staticAccountKeys || msg2?.accountKeys || []) as any[];
      const normalize2 = (k: any) => (typeof k === 'string' ? k : (k?.toBase58 ? k.toBase58() : String(k)));
      const accountKeys2 = staticKeys2.map(normalize2);
      const requiredSigners2 = accountKeys2.slice(0, header2.numRequiredSignatures || 0);
      const candidates2 = [mintKp, launchKp];
      const signersToUse2 = candidates2.filter((kp) => requiredSigners2.includes(kp.publicKey.toBase58()));
      try { vtx.sign(signersToUse2 as any); } catch {}
    }
  } catch {}

  // Optional preflight simulate for clearer errors, with up to 2 adaptive retries
  {
    let lastErr: any = null;
    let lastLogs: string[] | undefined;
    let lastPayerBalance: number | undefined;
    for (let tries = 0; tries < 3; tries++) {
      try {
        const sim = await connection.simulateTransaction(vtx, { sigVerify: true });
        if (!sim.value.err) {
          lastErr = null;
          break;
        }
        lastErr = sim.value.err;
        lastLogs = (sim.value.logs || undefined) as string[] | undefined;
        lastPayerBalance = await connection.getBalance(new PublicKey(feePayer)).catch(() => undefined);
      } catch (e: any) {
        lastErr = e?.message || 'simulate_exception';
        try {
          const sim2 = await connection.simulateTransaction(vtx, { sigVerify: false });
          lastLogs = (sim2.value.logs || undefined) as string[] | undefined;
          lastPayerBalance = await connection.getBalance(new PublicKey(feePayer)).catch(() => undefined);
        } catch {}
      }
      // Reduce amount and rebuild for next try
      amountSol = Math.max(0, amountSol * 0.8);
      if (amountSol < 0.000001) break;
      const rebuilt = await getPortalCreateTxBytes({
        payerPubkey,
        mintPubkey: mintKp.publicKey.toBase58(),
        metadataUri: uploaded.metadataUri,
        amountSol,
        slippageBps: 1000,
      });
      vtx = VersionedTransaction.deserialize(Uint8Array.from(rebuilt));
      // Re-sign with available keys
      try {
        const msg3: any = vtx.message as any;
        const header3 = msg3?.header || { numRequiredSignatures: 0 };
        const staticKeys3 = (msg3?.staticAccountKeys || msg3?.accountKeys || []) as any[];
        const normalize3 = (k: any) => (typeof k === 'string' ? k : (k?.toBase58 ? k.toBase58() : String(k)));
        const accountKeys3 = staticKeys3.map(normalize3);
        const requiredSigners3 = accountKeys3.slice(0, header3.numRequiredSignatures || 0);
        const signersToUse3 = [mintKp, launchKp].filter((kp) => requiredSigners3.includes(kp.publicKey.toBase58()));
        vtx.sign(signersToUse3 as any);
      } catch {}
    }
    if (lastErr) {
      return NextResponse.json({ error: 'simulate_failed', logs: lastLogs, details: lastErr, requiredSigners, feePayer, signed, payerUsed: payerPubkey, mintGenerated: mintKp.publicKey.toBase58(), payerBalance: lastPayerBalance, amountSol }, { status: 400 });
    }
  }
  try {
    sig = await connection.sendRawTransaction(vtx.serialize(), { skipPreflight: false });
  } catch (e: any) {
    let logs: string[] | undefined;
    try {
      if (typeof (e as any)?.getLogs === 'function') {
        logs = await (e as any).getLogs(connection);
      }
    } catch {}
    return NextResponse.json({ error: 'send_failed', message: e?.message, logs }, { status: 400 });
  }
  await connection.confirmTransaction(sig, 'finalized');
  await updateLaunch(rec.id, { status: 'launched', pump: { ...(rec.pump || {}), txSig: sig, mint: mintKp.publicKey.toBase58(), status: 'launched' } });
  return NextResponse.json({ ok: true, txSig: sig, mint: mintKp.publicKey.toBase58() });
}


