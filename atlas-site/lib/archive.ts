function archiveBase() {
  const configured = process.env.NEXT_PUBLIC_ARCHIVE_BASE_URL?.trim();
  if (!configured) return "/archive/";

  const url = new URL(configured);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("NEXT_PUBLIC_ARCHIVE_BASE_URL must be a public HTTPS directory URL without credentials, query or fragment.");
  }
  return url.href.replace(/\/+$/, "") + "/";
}

export const archiveBaseUrl = archiveBase();
export const catalogUrl = archiveBaseUrl + "catalog.json";
