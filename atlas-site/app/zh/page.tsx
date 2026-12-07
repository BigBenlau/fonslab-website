import { Home } from "@/components/Home";
import { pageMetadata } from "@/components/SiteLayout";

export const metadata = pageMetadata("zh", "home");

export default function Page() {
  return <Home locale="zh" />;
}
