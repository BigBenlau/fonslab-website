import { Plus } from "lucide-react";
import Link from "next/link";
import { basePath, labels, type Locale } from "@/lib/i18n";

export function Audience({ locale, full = false }: { locale: Locale; full?: boolean }) {
  const t = labels(locale);
  const rows = [
    [t.institutions, t.institutionsText, t.institutionsMore, "ethereum/receipts", "Transaction Receipts"],
    [t.universities, t.universitiesText, t.universitiesMore, "ethereum/blocks", "Blocks"],
    [t.quant, t.quantText, t.quantMore, "hypercore/raw-book-diffs", "Raw Book Diffs"],
    [t.developers, t.developersText, t.developersMore, "hypercore/order-statuses", "Order Status"],
  ];
  return <section id="audience" className="wrap section split-section">
    <h2>{t.audience}</h2>
    <div>{rows.map(([title, text, more, path, name]) =>
      <details className="audience-item" key={path} open={full}>
        <summary>{title}<Plus size={22} aria-hidden="true" /></summary>
        <p>{text} {full && more}</p>
        <Link className="text-link" href={basePath(locale) + "datasets/" + path + "/"}>{name} →</Link>
      </details>
    )}</div>
  </section>;
}
