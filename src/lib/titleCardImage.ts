/**
 * Deterministic, branded fallback art for contests and nominees without a photo.
 * This is generated locally and never pulls random third-party imagery.
 */
function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

export function createTitleCardImage(title: string, subtitle = "STEEZE VOTES"): string {
  const cleanTitle = escapeXml(title.trim() || "New Contest");
  const lines = cleanTitle.match(/.{1,24}(?:\s|$)|.{1,24}/g)?.slice(0, 3) ?? ["New Contest"];
  const titleMarkup = lines.map((line, index) =>
    `<text x="80" y="${270 + index * 62}" font-family="Arial,sans-serif" font-size="48" font-weight="800" fill="#ffffff">${line.trim()}</text>`
  ).join("");
  const safeSubtitle = escapeXml(subtitle.trim() || "STEEZE VOTES").slice(0, 80);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1500" viewBox="0 0 1200 1500">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#111827"/><stop offset="1" stop-color="#b45309"/></linearGradient></defs>
    <rect width="1200" height="1500" fill="url(#g)"/>
    <circle cx="1080" cy="180" r="300" fill="#f59e0b" opacity=".2"/>
    <circle cx="80" cy="1380" r="360" fill="#fbbf24" opacity=".12"/>
    <text x="80" y="130" font-family="Arial,sans-serif" font-size="28" font-weight="700" letter-spacing="6" fill="#fbbf24">${safeSubtitle}</text>
    <rect x="80" y="190" width="120" height="8" rx="4" fill="#fbbf24"/>
    ${titleMarkup}
    <text x="80" y="1370" font-family="Arial,sans-serif" font-size="24" fill="#e5e7eb">Vote. Support. Celebrate.</text>
  </svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}
