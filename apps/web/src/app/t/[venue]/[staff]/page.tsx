import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getAdapter } from "@opentip/chains";
import { findStaffForGuest, listPoolMembers } from "@opentip/db";
import { getDb } from "@/lib/db";
import { initials } from "@/lib/initials";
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

  const isTeam = target.staff.kind === "team";
  let roleLine = target.staff.role;
  let teamLink = false;
  if (isTeam) {
    const n = (await listPoolMembers(getDb(), target.venue.id)).length;
    roleLine = n === 0 ? "Team pool" : `Shared between ${n} people`;
  } else {
    // Offer the team pool only when it is active and has a wallet. The query checks `active`.
    const team = await findStaffForGuest(getDb(), venue, "team");
    teamLink = team !== null && team.staff.kind === "team" && team.wallets.length > 0;
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-7 px-4 pt-8 pb-10">
      <header className="flex flex-col items-center gap-4 text-center">
        <p className="eyebrow reveal" style={{ "--i": 0 } as React.CSSProperties}>
          {target.venue.name}
          {target.venue.city ? ` · ${target.venue.city}` : ""}
        </p>
        <div className="avatar reveal" style={{ "--i": 1 } as React.CSSProperties} aria-hidden="true">
          {isTeam ? "★" : initials(target.staff.displayName)}
        </div>
        <div className="reveal flex flex-col gap-1" style={{ "--i": 2 } as React.CSSProperties}>
          <h1 className="font-display text-[2.5rem] leading-none font-800 tracking-tight">
            {target.staff.displayName}
          </h1>
          {roleLine ? <p className="text-fg-muted">{roleLine}</p> : null}
        </div>
      </header>

      {options.length === 0 ? (
        <p className="card reveal p-6 text-center text-fg-muted" style={{ "--i": 3 } as React.CSSProperties}>
          This person has not linked a wallet yet.
        </p>
      ) : (
        <GuestProviders manifestUrl={`${origin}/tonconnect-manifest.json`}>
          <TipForm venueSlug={venue} staffSlug={staff} staffName={target.staff.displayName} options={options} />
        </GuestProviders>
      )}

      {teamLink ? (
        <a href={`/t/${venue}/team`} className="btn-text reveal flex items-center justify-center" style={{ "--i": 7 } as React.CSSProperties}>
          Tip the whole team instead
        </a>
      ) : null}

      <footer className="reveal mt-auto flex items-center justify-center gap-2 pt-4" style={{ "--i": 8 } as React.CSSProperties}>
        <span className="status-dot" aria-hidden="true" />
        <p className="eyebrow">Direct to wallet · no custody</p>
      </footer>
    </main>
  );
}
