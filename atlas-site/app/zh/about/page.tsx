import { About } from "@/components/About";
import { pageMetadata } from "@/components/SiteLayout";

export const metadata = pageMetadata("zh", "about");

export default function Page() {
  return <About locale="zh" />;
}
