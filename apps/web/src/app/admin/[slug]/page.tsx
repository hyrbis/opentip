import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import {
  listRecentReviews,
  listStaffForVenue,
  reviewStats,
  type ReviewWithStaff,
  type StaffWithWallets,
} from "@opentip/db";
import { requireOwner } from "@/lib/admin";
import { getDb } from "@/lib/db";
import { initials } from "@/lib/initials";
import { appOrigin } from "@/lib/origin";
import { stars } from "@/lib/stars";
import { AddStaffForm } from "./add-staff-form";
import { StaffRowActions } from "./staff-row-actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Venue admin · OpenTip" };

interface PageProps {
  params: Promise<{ slug: string }>;
}

const step = (i: number) => ({ "--i": i }) as CSSProperties;

/** Window of the review stats line. */
const STATS_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Start of the stats window, counted back from now. */
function statsSince(): Date {
  return new Date(Date.now() - STATS_DAYS * DAY_MS);
}

function ReviewLine({ item }: { item: ReviewWithStaff }) {
  const { review, staffName } = item;
  return (
    <li className="flex flex-col gap-1 py-3">
      <p className="flex flex-wrap items-center gap-x-2">
        <span className="text-accent" aria-label={`${review.rating} of 5 stars`}>
          {stars(review.rating)}
        </span>
        <span className="text-fg-muted">{staffName}</span>
        <span className="text-xs text-fg-faint">{review.createdAt.toLocaleDateString("en-GB")}</span>
      </p>
      {review.text ? <p className="text-sm whitespace-pre-line text-fg-muted">{review.text}</p> : null}
    </li>
  );
}

function StaffLine({ item, venueSlug, origin }: { item: StaffWithWallets; venueSlug: string; origin: string }) {
  const { staff, wallets } = item;
  const claimed = staff.telegramId !== null;
  const tonLinked = wallets.some((w) => w.chain === "ton");
  return (
    <li className="flex flex-col gap-3 py-4">
      <div className="flex items-center gap-3">
        <div className="avatar !h-10 !w-10 shrink-0 !text-base" aria-hidden="true">
          {initials(staff.displayName)}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="truncate">
            <span className="font-display text-lg font-700">{staff.displayName}</span>
            {staff.role ? <span className="text-fg-muted"> · {staff.role}</span> : null}
          </p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {claimed ? (
              <span className="flex items-center gap-2">
                <span className="status-dot" aria-hidden="true" />
                <span className="eyebrow">claimed</span>
              </span>
            ) : (
              <span className="eyebrow">invited</span>
            )}
            <span className="eyebrow">{tonLinked ? "TON linked" : "no wallet"}</span>
            {staff.active ? null : <span className="eyebrow text-danger">inactive</span>}
          </p>
        </div>
      </div>
      <StaffRowActions
        venueSlug={venueSlug}
        staffId={staff.id}
        active={staff.active}
        claimed={claimed}
        joinUrl={staff.inviteCode !== null && !claimed ? `${origin}/join/${staff.inviteCode}` : null}
      />
    </li>
  );
}

export default async function VenueAdminPage({ params }: PageProps) {
  const { slug } = await params;
  const owned = await requireOwner(slug);
  if (!owned) notFound();

  const { venue } = owned;
  const origin = appOrigin();
  const db = getDb();
  const [people, stats, recent] = await Promise.all([
    listStaffForVenue(db, venue.id),
    reviewStats(db, venue.id, statsSince()),
    listRecentReviews(db, venue.id, 10),
  ]);
  const anyWallet = people.some((p) => p.staff.active && p.wallets.length > 0);

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-7 px-4 pt-8 pb-10">
      <header className="reveal flex flex-col items-center gap-2 text-center" style={step(0)}>
        <p className="eyebrow">Venue admin</p>
        <h1 className="font-display text-[2.5rem] leading-none font-800 tracking-tight">{venue.name}</h1>
        {venue.city ? <p className="text-fg-muted">{venue.city}</p> : null}
      </header>

      <section className="card reveal flex flex-col gap-2 p-5" style={step(1)}>
        <h2 className="font-display text-xl font-700">Staff</h2>
        {people.length === 0 ? (
          <p className="text-fg-muted">No staff yet. Add the first person below.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {people.map((item) => (
              <StaffLine key={item.staff.id} item={item} venueSlug={venue.slug} origin={origin} />
            ))}
          </ul>
        )}
        <div className="mt-2 border-t border-line pt-4">
          <AddStaffForm venueSlug={venue.slug} />
        </div>
      </section>

      <section className="card reveal flex flex-col gap-2 p-5" style={step(2)}>
        <h2 className="font-display text-xl font-700">Reviews</h2>
        {stats.count === 0 || stats.average === null ? (
          <p className="text-fg-muted">No reviews yet.</p>
        ) : (
          <p>
            <span className="mono-amount">{stats.average.toFixed(1)}</span> <span className="text-accent">★</span> ·{" "}
            {stats.count} {stats.count === 1 ? "review" : "reviews"} in {STATS_DAYS} days
          </p>
        )}
        {recent.length > 0 ? (
          <ul className="flex flex-col divide-y divide-line">
            {recent.map((item) => (
              <ReviewLine key={item.review.id} item={item} />
            ))}
          </ul>
        ) : null}
      </section>

      <section className="card reveal flex flex-col gap-4 p-5" style={step(3)}>
        <h2 className="font-display text-xl font-700">QR cards</h2>
        <p className="text-fg-muted">
          One A4 sheet. Six cards per page, one per active staff member. Print, cut, put on the tables.
        </p>
        {anyWallet ? null : (
          <p className="text-sm text-fg-faint">
            Cards are printed for every active staff member. A card works once the person links a wallet.
          </p>
        )}
        <a href={`/api/admin/venues/${venue.slug}/qr.pdf`} target="_blank" rel="noreferrer" className="btn-primary">
          Download QR cards
        </a>
      </section>

      <form action="/api/auth/logout" method="post" className="reveal flex justify-center" style={step(4)}>
        <button type="submit" className="btn-text">
          Sign out
        </button>
      </form>
    </main>
  );
}
