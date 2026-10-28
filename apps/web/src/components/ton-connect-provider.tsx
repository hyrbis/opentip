"use client";

import type { ReactNode } from "react";
import { TonConnectUIProvider } from "@tonconnect/ui-react";

/** Gives the children a TON Connect UI instance. */
export function TonConnectProvider({ manifestUrl, children }: { manifestUrl: string; children: ReactNode }) {
  return <TonConnectUIProvider manifestUrl={manifestUrl}>{children}</TonConnectUIProvider>;
}
