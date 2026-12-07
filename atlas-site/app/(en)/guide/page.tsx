import { DownloadGuide } from "@/components/DownloadGuide";
import { pageMetadata } from "@/components/SiteLayout";

export const metadata = pageMetadata("en", "guide");

export default function Page() {
  return <DownloadGuide locale="en" />;
}
