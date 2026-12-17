// Only account requests pass through Vercel. Large files go directly to the private archive.
const service = process.env.ATLAS_ACCESS_ORIGIN?.trim();
const archive = process.env.NEXT_PUBLIC_ARCHIVE_BASE_URL?.trim().replace(/\/+$/, "");

// Bind the account proxy and form destination to the same trusted HTTPS host.
// An archive URL alone must never opt a static preview into forwarding logins.
if (service) {
  const origin = new URL(service);
  if (origin.protocol !== "https:" || service !== origin.origin || archive !== service + "/archive") {
    throw new Error("Set ATLAS_ACCESS_ORIGIN to an HTTPS origin and NEXT_PUBLIC_ARCHIVE_BASE_URL to its /archive/ URL.");
  }
}

export const config = {
  framework: "nextjs",
  installCommand: "npm ci",
  buildCommand: "npm run build",
  headers: [
    // Cross-origin form POSTs need an Origin for the archive check. Send the
    // website origin without exposing the page path or its query parameters.
    { source: "/(.*)", headers: [{ key: "Referrer-Policy", value: "strict-origin" }] },
    { source: "/access/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
  ],
  rewrites: service ? ["session", "register", "login", "logout", "ticket", "cli", "apply", "request-code", "verify", "reset"].map(action => ({
    source: "/access/" + action,
    destination: service + "/access/" + action,
  })) : [],
};
