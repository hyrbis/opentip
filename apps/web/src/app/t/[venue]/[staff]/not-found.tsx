import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-5 px-4 py-16 text-center">
      <p className="eyebrow">404</p>
      <h1 className="font-display text-3xl font-800 tracking-tight">No such person here.</h1>
      <p className="text-fg-muted">Check the QR code or ask the venue for a fresh one.</p>
      <Link href="/" className="btn-ghost !w-auto px-6">
        Back to OpenTip
      </Link>
    </main>
  );
}
