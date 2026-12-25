/** Up to two initials for an avatar fallback: "@ada.obi" -> "AO", "Vywal studio" -> "VS", "" -> "?". */
export const initials = (name: string) =>
  name
    .replace(/^@/, "")
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";
