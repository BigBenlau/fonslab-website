import { DownloadGuide } from "@/components/DownloadGuide";
import { pageMetadata } from "@/components/SiteLayout";

export const metadata = pageMetadata("zh", "guide");

export default function Page() {
  return <DownloadGuide locale="zh" />;
}
