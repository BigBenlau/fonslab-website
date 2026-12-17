import type { Labels } from "@/lib/i18n";

// Only display confirmed public destinations. The manual request queue also
// works when the organization has not published legal or contact pages yet.
export function SupportLinks({ t }: { t: Labels }) {
  const links = [
    [t.contact, process.env.NEXT_PUBLIC_SUPPORT_URL],
    [t.termsLink, process.env.NEXT_PUBLIC_TERMS_URL],
    [t.privacyLink, process.env.NEXT_PUBLIC_PRIVACY_URL],
  ].flatMap(([label, href]) => {
    if (!href?.trim()) return [];
    const url = new URL(href);
    if (url.protocol !== "https:" || url.username || url.password) throw Error("Invalid public support URL");
    return [<a key={label} className="text-link" href={url.href} target="_blank" rel="noopener noreferrer">{label}</a>];
  });
  return links.length ? <div className="support-links">{links}</div> : null;
}
