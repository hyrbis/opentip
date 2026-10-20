import Link from "next/link";
import { listAdapters } from "@opentip/chains";

export default function Home() {
  const chains = listAdapters();

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-8 px-4 py-16 font-sans">
      <div className="flex max-w-xl flex-col gap-4 text-center">
        <h1 className="text-4xl font-semibold tracking-tight">OpenTip</h1>
        <p className="text-lg text-zinc-600 dark:text-zinc-400">
          Scan a QR code on the table, pick a person, tip in a stablecoin.
          The money goes straight to their wallet.
        </p>
      </div>
      <section className="w-full max-w-xl rounded-xl border border-zinc-200 p-6 dark:border-zinc-800">
        <h2 className="mb-3 text-sm font-medium uppercase tracking-wide text-zinc-500">
          Chains available
        </h2>
        <ul className="flex flex-col gap-2">
          {chains.map((adapter) => (
            <li key={adapter.chain} className="flex items-center justify-between">
              <span className="font-medium">{adapter.displayName}</span>
              <span className="font-mono text-sm text-zinc-500">
                {adapter.assets.map((a) => a.symbol).join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <Link href="/t/demo-cafe/anna" className="text-sm text-zinc-500 underline underline-offset-4">
        Demo: /t/demo-cafe/anna
      </Link>
      <p className="text-sm text-zinc-500">
        Guest flow lives at <code className="font-mono">/t/&lt;venue&gt;/&lt;staff&gt;</code>.
      </p>
    </main>
  );
}
