import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 px-4 py-16 font-sans">
      <p className="text-lg">No such person.</p>
      <Link href="/" className="text-sm text-zinc-500 underline underline-offset-4">
        Back to OpenTip
      </Link>
    </main>
  );
}
