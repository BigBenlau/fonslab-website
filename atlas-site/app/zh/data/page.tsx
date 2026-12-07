import { DataPage } from "@/components/DataPage";
import { pageMetadata } from "@/components/SiteLayout";

export const metadata = pageMetadata("zh", "data");

export default function Page() {
  return <DataPage locale="zh" />;
}
