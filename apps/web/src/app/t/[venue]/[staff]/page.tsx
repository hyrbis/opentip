import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getAdapter } from "@opentip/chains";
import { findStaffForGuest } from "@opentip/db";
import { getDb } from "@/lib/db";
import { payableAssets, treasuryFor } from "@/lib/treasury";
import { GuestProviders } from "./providers";
import { TipForm, type TipOption } from "./tip-form";

interface PageProps {
  params: Promise<{ venue: string; staff: string }>;
}

// One query per request, shared by generateMetadata and the page.
const loadTarget = cache((venueSlug: string, staffSlug: string) =>
  findStaffForGuest(getDb(), venueSlug, staffSlug),
);

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { venue, staff } = await params;
  const target = await loadTarget(venue, staff);
  if (!target) return { title: "Not found · OpenTip" };
  return { title: `Tip ${target.staff.displayName} · ${target.venue.name}` };
}

export default async function GuestTipPage({ params }: PageProps) {
  const { venue, staff } = await params;
  const target = await loadTarget(venue, staff);
  if (!target) notFound();

  const options: TipOption[] = target.wallets.flatMap((wallet) => {
    const adapter = getAdapter(wallet.chain);
    // The service fee needs a treasury on the chain and a wallet that signs several messages at once.
    const feeAvailable = treasuryFor(wallet.chain) !== undefined && adapter.buildWalletTransaction !== undefined;
    return payableAssets(adapter).map((asset) => ({
      chain: asset.chain,
      symbol: asset.symbol,
      decimals: asset.decimals,
      stable: asset.stable,
      ...(asset.contract ? { contract: asset.contract } : {}),
      feeAvailable,
    }));
  });
  const origin = process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000";

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-8 px-4 py-10 font-sans">
      <header className="flex flex-col gap-1 text-center">
        <p className="text-sm text-zinc-500">{target.venue.name}</p>
        <h1 className="text-4xl font-semibold tracking-tight">{target.staff.displayName}</h1>
        {target.staff.role ? (
          <p className="text-zinc-600 dark:text-zinc-400">{target.staff.role}</p>
        ) : null}
      </header>
      {options.length === 0 ? (
        <p className="text-center text-zinc-600 dark:text-zinc-400">
          This person has not linked a wallet yet.
        </p>
      ) : (
        <GuestProviders manifestUrl={`${origin}/tonconnect-manifest.json`}>
          <TipForm venueSlug={venue} staffSlug={staff} options={options} />
        </GuestProviders>
      )}
    </main>
  );
}
