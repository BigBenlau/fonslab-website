import { Handbook } from "@/components/Handbook";
import { pageMetadata } from "@/components/SiteLayout";

export const metadata = pageMetadata("zh", "docs");

export default function Page() {
  return <Handbook locale="zh" />;
}
