"use client";
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useWallet } from '@solana/wallet-adapter-react';
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui';
import { ensureLogin } from '@/lib/client-auth';

export default function LoginPage() {
  const router = useRouter();
  const { connected, publicKey, signMessage } = useWallet();

  useEffect(() => {
    (async () => {
      if (!connected || !publicKey || !signMessage) return;
      try {
        await ensureLogin(publicKey, signMessage);
        router.push('/dashboard');
      } catch {
        // ignore and let user retry
      }
    })();
  }, [connected, publicKey, signMessage, router]);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Sign in</h1>
      <p className="text-sm text-zinc-400">Connect a wallet and sign a message to continue.</p>
      <div className="flex gap-3">
        <WalletMultiButton />
      </div>
      {!signMessage && (
        <div className="rounded-md border border-yellow-700 bg-yellow-950 p-3 text-yellow-200 text-sm">
          Your wallet must support message signing.
        </div>
      )}
    </div>
  );
}


