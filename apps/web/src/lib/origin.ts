/** Public origin of the app. Falls back to the request origin when NEXT_PUBLIC_APP_URL is empty. */
export function appOrigin(request?: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  return request ? new URL(request.url).origin : "http://localhost:3000";
}
