"use client";
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import { ensureLogin } from '@/lib/client-auth';
import { useToast } from '@/lib/toast';

export default function Home() {
  const { connected, publicKey, signMessage } = useWallet();
  const router = useRouter();
  const { setVisible } = useWalletModal();
  const { show } = useToast();
  const [pendingRoute, setPendingRoute] = useState<string | null>(null);

  async function handleSignIn() {
    if (!connected || !publicKey || !signMessage) return;
    await ensureLogin(publicKey, signMessage);
    router.push('/dashboard');
  }

  async function handleEnter(route: string) {
    if (!connected) {
      setPendingRoute(route);
      setVisible(true);
      return;
    }
    if (publicKey && signMessage) {
      try {
        await ensureLogin(publicKey, signMessage);
        router.push(route);
      } catch {
        show('Sign-in failed', 'error');
      }
    } else {
      show('Your wallet must support message signing.', 'error');
    }
  }

  useEffect(() => {
    if (!pendingRoute) return;
    if (!connected) return;
    if (!publicKey || !signMessage) {
      show('Your wallet must support message signing.', 'error');
      setPendingRoute(null);
      return;
    }
    (async () => {
      try {
        await ensureLogin(publicKey, signMessage);
        router.push(pendingRoute);
      } catch {
        show('Sign-in failed', 'error');
      } finally {
        setPendingRoute(null);
      }
    })();
  }, [pendingRoute, connected, publicKey, signMessage, router, show]);
  return (
    <div className="relative isolate min-h-screen overflow-hidden">
      {/* Background gradient + subtle glows */}
      <div className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-b from-black via-zinc-950 to-black" />
      <div className="pointer-events-none absolute -top-24 left-1/2 -z-10 h-[48rem] w-[60rem] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(99,102,241,0.18),transparent_60%)] blur-3xl" />
      <div className="pointer-events-none absolute bottom-[-20%] right-[-10%] -z-10 h-[36rem] w-[36rem] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(161,161,170,0.16),transparent_60%)] blur-3xl" />

      {/* Top nav */}
      <header className="mx-auto flex max-w-7xl items-center justify-between px-6 py-6">
        <div className="flex items-center gap-3">
        </div>
        <div className="flex items-center gap-3">
          <button className="btn" onClick={() => handleEnter('/dashboard')}>Enter App</button>
        </div>
      </header>

      {/* Hero */}
      <section className="mx-auto flex max-w-6xl flex-col items-center px-6 pt-10 pb-8 text-center md:pt-16">
        <h1 className="mx-auto max-w-3xl bg-gradient-to-b from-zinc-100 to-zinc-400 bg-clip-text text-4xl font-semibold leading-tight text-transparent md:text-6xl md:leading-[1.1]">
        Launch Pumpfun Tokens Anonymously
        </h1>
        <p className="mt-5 max-w-2xl text-balance text-zinc-400 md:text-lg">
          Launch tokens on Pumpfun privately without compromising privacy, speed or exorbitant fees. Our seamless experience abstracts complexity and allows you to focus on deploying with speed.
        </p>
        <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row">
          <button className="btn" onClick={() => handleEnter('/launch')}>Launch Your Token!</button>
        </div>
      </section>

      

      {/* Pros / Features */}
      <section id="features" className="mx-auto max-w-6xl px-6 pb-20">
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          <div className="card">
            <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-md bg-zinc-800 overflow-hidden">
              {/* Shield icon */}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-6 w-6 text-zinc-300"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 3l7 4v5c0 5-3.5 8-7 9-3.5-1-7-4-7-9V7l7-4z"/></svg>
            </div>
            <h3 className="text-base font-semibold">Private by design</h3>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">Anonymously funded launch specific wallets gives ensures launches cannot be traced back to you.</p>
          </div>
          <div className="card">
            <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-md bg-zinc-800 overflow-hidden">
              {/* Lightning icon */}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-6 w-6 text-zinc-300"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M13 3L4 14h6l-1 7 9-11h-6l1-7z"/></svg>
            </div>
            <h3 className="text-base font-semibold">One-click launch</h3>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">Our flow removes the need to jump through hoops and access multiple sites to fund and deploy anonymously.</p>
          </div>
          <div className="card">
            <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-md bg-zinc-800 overflow-hidden">
              {/* Dollar sign icon */}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-6 w-6 text-zinc-300">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 3v18"/>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M17 7c0-2.21-2.24-4-5-4s-5 1.79-5 4c0 2.21 2.24 4 5 4s5 1.79 5 4-2.24 4-5 4-5-1.79-5-4"/>
              </svg>
            </div>
            <h3 className="text-base font-semibold">Privacy Reward Claims</h3>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">Rewards are claimed and directly sent to Privacy Cash Wallet and then to your wallet platform wallet anonymously.</p>
          </div>
          <div className="card">
            <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-md bg-zinc-800 overflow-hidden">
              {/* Lock icon */}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-6 w-6 text-zinc-300"><rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V8a5 5 0 0110 0v3"/></svg>
            </div>
            <h3 className="text-base font-semibold">Non‑custodial & secure</h3>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">Your keys, your control. We use safe defaults and transparent operations end‑to‑end.</p>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="mx-auto max-w-7xl px-6 pb-10 text-xs text-zinc-500">
        <div className="flex flex-col items-center justify-between gap-4 border-t border-zinc-900 pt-6 sm:flex-row">
          <div className="flex items-center gap-2">
            <span>Anon Launcher</span>
          </div>
          <span>&copy; {new Date().getFullYear()} All rights reserved.</span>
        </div>
      </footer>
    </div>
  );
}


