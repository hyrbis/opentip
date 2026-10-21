import Link from "next/link";
import type { CSSProperties } from "react";
import { listAdapters } from "@opentip/chains";

const step = (i: number) => ({ "--i": i }) as CSSProperties;

export default function Home() {
  const chains = listAdapters();

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-10 px-4 py-16">
      <div className="flex flex-col gap-5">
        <p className="eyebrow reveal" style={step(0)}>
          Non-custodial tipping
        </p>
        <h1 className="font-display reveal text-6xl leading-[0.95] font-800 tracking-tight" style={step(1)}>
          Tips that land
          <br />
          <span className="text-accent">in their wallet.</span>
        </h1>
        <p className="reveal max-w-md text-lg text-fg-muted" style={step(2)}>
          A guest scans the QR on the table, picks a person and pays in a stablecoin. OpenTip never
          touches the money.
        </p>
        <div className="reveal flex flex-wrap gap-3" style={step(3)}>
          <Link href="/t/demo-cafe/anna" className="btn-primary !w-auto px-6">
            Try the demo
          </Link>
          <a
            href="https://github.com/hyrbis/opentip"
            className="btn-ghost !w-auto px-6"
            target="_blank"
            rel="noreferrer"
          >
            Source
          </a>
        </div>
      </div>

      <section className="card reveal p-6" style={step(4)}>
        <h2 className="eyebrow mb-4">Rails</h2>
        <ul className="flex flex-col divide-y divide-line">
          {chains.map((adapter) => (
            <li key={adapter.chain} className="flex items-center justify-between py-3">
              <span className="font-display font-700">{adapter.displayName}</span>
              <span className="mono-amount text-sm text-fg-muted">
                {adapter.assets.map((a) => a.symbol).join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <p className="reveal flex items-center gap-2" style={step(5)}>
        <span className="status-dot" aria-hidden="true" />
        <span className="eyebrow">
          Guest pages live at <code className="normal-case tracking-normal">/t/&lt;venue&gt;/&lt;staff&gt;</code>
        </span>
      </p>
    </main>
  );
}
