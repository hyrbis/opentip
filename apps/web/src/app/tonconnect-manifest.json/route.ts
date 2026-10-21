import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** TON Connect manifest. Wallets fetch it to show the app name when the guest connects. */
export function GET(request: Request) {
  const origin = process.env.NEXT_PUBLIC_APP_URL?.trim() || new URL(request.url).origin;
  return NextResponse.json(
    { url: origin, name: "OpenTip", iconUrl: `${origin}/icon.png` },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
}
