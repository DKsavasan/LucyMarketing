import type { Platform } from "@marketone/core";

/** How each platform's own sign-in page looks, so the demo one is recognised at a glance. Presentation only. */
export interface Look { page: string; ink: string; soft: string; line: string; band: string; button: string; onButton: string; radius: number; wants: (app: string) => string; scheme: "light" | "dark" }
export const LOOKS: Record<Platform, Look> = {
  meta: { page: "#ffffff", ink: "#1c2b33", soft: "#465a69", line: "#dee3e9", band: "#f1f4f7", button: "#0064e0", onButton: "#ffffff", radius: 22, scheme: "light", wants: (app) => `Continue to ${app}` },
  tiktok: { page: "#ffffff", ink: "#161823", soft: "#545560", line: "#e3e3e6", band: "#f8f8f8", button: "#ea284e", onButton: "#ffffff", radius: 4, scheme: "light", wants: (app) => `Allow ${app} to use TikTok for Business` },
  snapchat: { page: "#ffffff", ink: "#16191c", soft: "#53585e", line: "#e1e3e6", band: "#fffc00", button: "#0fadff", onButton: "#06202e", radius: 24, scheme: "light", wants: (app) => `${app} would like to connect` },
  reddit: { page: "#ffffff", ink: "#0f1a1c", soft: "#576f76", line: "#dde4e7", band: "#f6f8f9", button: "#d93900", onButton: "#ffffff", radius: 24, scheme: "light", wants: (app) => `${app} wants to connect to your Reddit Ads account` },
  x: { page: "#000000", ink: "#e7e9ea", soft: "#8b98a5", line: "#2f3336", band: "#16181c", button: "#eff3f4", onButton: "#0f1419", radius: 24, scheme: "dark", wants: (app) => `${app} wants to access your X Ads account` },
};

const script = (name: string, body: string) => `<!-- ${name} -->\n<script>\n${body}\n</script>`;
/** The code each platform gives out for its pixel, with the account's own ID in place. */
export function pixelSnippet(platform: Platform, id: string): string {
  switch (platform) {
    case "meta": return script("Meta Pixel", `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');\nfbq('init','${id}');\nfbq('track','PageView');`);
    case "tiktok": return script("TikTok Pixel", `!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e},ttq.load=function(e,n){var i="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=i,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};var o=d.createElement("script");o.type="text/javascript",o.async=!0,o.src=i+"?sdkid="+e+"&lib="+t;var a=d.getElementsByTagName("script")[0];a.parentNode.insertBefore(o,a)};\nttq.load('${id}');\nttq.page();\n}(window,document,'ttq');`);
    case "snapchat": return script("Snap Pixel", `(function(e,t,n){if(e.snaptr)return;var a=e.snaptr=function(){a.handleRequest?a.handleRequest.apply(a,arguments):a.queue.push(arguments)};a.queue=[];var s='script',r=t.createElement(s);r.async=!0;r.src=n;var u=t.getElementsByTagName(s)[0];u.parentNode.insertBefore(r,u)})(window,document,'https://sc-static.net/scevent.min.js');\nsnaptr('init','${id}');\nsnaptr('track','PAGE_VIEW');`);
    case "reddit": return script("Reddit Pixel", `!function(w,d){if(!w.rdt){var p=w.rdt=function(){p.sendEvent?p.sendEvent.apply(p,arguments):p.callQueue.push(arguments)};p.callQueue=[];var t=d.createElement("script");t.src="https://www.redditstatic.com/ads/pixel.js",t.async=!0;var s=d.getElementsByTagName("script")[0];s.parentNode.insertBefore(t,s)}}(window,document);\nrdt('init','${id}');\nrdt('track','PageVisit');`);
    case "x": return script("X Pixel", `!function(e,t,n,s,u,a){e.twq||(s=e.twq=function(){s.exe?s.exe.apply(s,arguments):s.queue.push(arguments)},s.version='1.1',s.queue=[],u=t.createElement(n),u.async=!0,u.src='https://static.ads-twitter.com/uwt.js',a=t.getElementsByTagName(n)[0],a.parentNode.insertBefore(u,a))}(window,document,'script');\ntwq('config','${id}');`);
  }
}
