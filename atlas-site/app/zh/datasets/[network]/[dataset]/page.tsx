import { DatasetPage, datasetMetadata, datasetParams, type DatasetRoute } from "@/components/DatasetPage";

export const dynamicParams = false;

export function generateStaticParams() {
  return datasetParams();
}

export async function generateMetadata({ params }: DatasetRoute) {
  return datasetMetadata("zh", await params);
}

export default async function Page({ params }: DatasetRoute) {
  return <DatasetPage locale="zh" route={await params}/>;
}
