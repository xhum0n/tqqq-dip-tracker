import Tracker from "@/components/Tracker";
import { loadHistory, loadStatus } from "@/lib/history";
import { parseView } from "@/lib/view";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const view = parseView(await searchParams);
  const h = loadHistory();
  return (
    <Tracker
      series={{ dates: h.dates, qqq: h.qqq, tqqq: h.tqqq }}
      asOf={h.asOf}
      dataStatus={loadStatus()}
      initialView={view}
    />
  );
}
