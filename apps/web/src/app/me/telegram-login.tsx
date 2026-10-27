"use client";

import { useEffect, useRef } from "react";

interface TelegramLoginProps {
  botUsername: string;
  /** Absolute URL the widget redirects to after the user confirms. */
  authUrl: string;
}

/** Official Telegram Login Widget. The script renders the button inside the container. */
export function TelegramLogin({ botUsername, authUrl }: TelegramLoginProps) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = container.current;
    if (!host || !botUsername) return;
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.dataset.telegramLogin = botUsername;
    script.dataset.size = "large";
    script.dataset.radius = "16";
    script.dataset.authUrl = authUrl;
    script.dataset.requestAccess = "write";
    host.replaceChildren(script);
    return () => host.replaceChildren();
  }, [botUsername, authUrl]);

  if (!botUsername) {
    return <p className="text-center text-sm text-fg-muted">Telegram sign-in is not configured</p>;
  }
  return <div ref={container} className="flex min-h-12 justify-center" />;
}
