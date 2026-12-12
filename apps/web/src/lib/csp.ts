const origin = (url: string | undefined) => { try { return url ? new URL(url).origin : null; } catch { return null; } };

/**
 * Which addresses a page may load from. Scripts need this request's nonce; styles may be inline because React writes style attributes.
 * Pictures may come from any https address: brand and competitor pages show images from the sites they were found on.
 */
export function contentSecurityPolicy(o: { nonce: string; supabaseUrl?: string; sentryDsn?: string; dev: boolean }): string {
  const supabase = origin(o.supabaseUrl);
  const live = supabase?.replace(/^http/, "ws");
  const list = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" ");
  return [
    "default-src 'self'",
    list("script-src 'self'", `'nonce-${o.nonce}'`, "'strict-dynamic'", o.dev && "'unsafe-eval'"),
    "style-src 'self' 'unsafe-inline'",
    list("img-src 'self' blob: data: https:", supabase),
    list("media-src 'self' blob: data: https://*.fal.media", supabase),
    list("font-src 'self' data:", supabase),
    list("connect-src 'self' blob: data: https://*.fal.ai https://*.fal.media", supabase, live, origin(o.sentryDsn), o.dev && "ws://localhost:* ws://127.0.0.1:*"),
    "worker-src 'self' blob:",
    "frame-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(supabase?.startsWith("https:") ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}
