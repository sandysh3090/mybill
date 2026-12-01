import { formatIndianDate, formatInr, projectDocument } from "@shared";

type AnyRecord = Record<string, any>;

export function BillPaper({ layout, business, doc }: { layout: AnyRecord; business: AnyRecord; doc: AnyRecord }) {
  const view = projectDocument(layout, {
    name: business.name,
    address: business.address,
    mobile: business.mobile,
    gstin: business.gstin,
    paymentInstruction: business.paymentInstruction,
  }, doc);
  const transport = doc.transport || {};
  return (
    <article className={`paper paper-${view.paper}`} style={{ ["--accent" as string]: view.accentHex }}>
      {doc.voided ? <div className="void-mark">VOID</div> : null}
      {view.blocks.map((block: AnyRecord) => {
        if (block.id === "legal") return <p className="legal" key="legal">{block.text}</p>;
        if (block.id === "logo_name") return (
          <header key={block.id}>
            {business.logoDataUrl ? <img alt="" src={business.logoDataUrl} style={{ height: 42, objectFit: "contain" }} /> : null}
            <h2>{business.name}</h2>
            {view.headerText ? <div>{view.headerText}</div> : null}
          </header>
        );
        if (block.id === "address_phone") return <p className="biz-meta" key={block.id}>{[business.address, business.mobile].filter(Boolean).join(" · ")}</p>;
        if (block.id === "gstin") return <p className="biz-meta" key={block.id}>GSTIN {business.gstin}</p>;
        if (block.id === "title_number_date") return (
          <div className="between" key={block.id}>
            <strong>{doc.title || (layout.family === "bilty" ? "LR / Bilty" : "Bill")}</strong>
            <span>{doc.displayNumber || "Number pending"} · {formatIndianDate(doc.issuedAt)}</span>
          </div>
        );
        if (block.id === "customer") return <p key={block.id}>Customer: {doc.customerName}</p>;
        if (block.id === "items") return (
          <table key={block.id}>
            <thead>
              <tr>{view.columns.map((column: string) => <th key={column}>{view.labels[column] || column}</th>)}</tr>
            </thead>
            <tbody>
              {(doc.items || []).map((item: AnyRecord, index: number) => (
                <tr key={index}>
                  {view.columns.map((column: string) => (
                    <td key={column} className={column === "item" ? "" : "right"}>
                      {column === "item" ? item.name : column === "qty" ? item.quantity : column === "rate" ? formatInr(item.ratePaise) : column === "discount" ? formatInr(item.discountPaise || 0) : column === "tax" ? `${item.taxPercent || 0}%` : formatInr(item.total)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        );
        if (block.id === "total") return <div className="total-line" key={block.id}><span>Total</span><span>{formatInr(doc.amountPaise || 0)}</span></div>;
        if (block.id === "payment") return <p key={block.id}>Payment: {doc.paymentMode}</p>;
        if (block.id === "note") return <p key={block.id}>{doc.note}</p>;
        if (block.id === "payment_instruction") return <p key={block.id}>{business.paymentInstruction}</p>;
        if (block.id === "footer") return <p key={block.id}>{view.footerText}</p>;
        if (block.id === "signature") return <p key={block.id}>Authorised signatory</p>;
        if (block.id === "consignor") return <p key={block.id}>Consignor: {transport.consignor}</p>;
        if (block.id === "consignee") return <p key={block.id}>Consignee: {transport.consignee}</p>;
        if (block.id === "from_to") return <p key={block.id}>{transport.from} → {transport.to}</p>;
        if (block.id === "vehicle_driver") return <p key={block.id}>{[transport.vehicleNumber, transport.driverName].filter(Boolean).join(" · ")}</p>;
        if (block.id === "goods") return <p key={block.id}>{view.labels.goods || "Goods"}: {transport.goods} {transport.quantity ? `· ${transport.quantity}` : ""}</p>;
        if (block.id === "freight") return (
          <div key={block.id}>
            <div className="between"><span>Freight</span><strong>{formatInr(transport.freightPaise || doc.amountPaise || 0)}</strong></div>
            <div className="between"><span>Advance</span><span>{formatInr(transport.advancePaise || 0)}</span></div>
            <div className="between"><span>Balance</span><span>{formatInr((transport.freightPaise || doc.amountPaise || 0) - (transport.advancePaise || 0))}</span></div>
          </div>
        );
        return null;
      })}
      {doc.origin === "merchant_capture" ? <p className="legal">Scanned paper copy. Not a verified MyBill bill.</p> : null}
      {doc.origin === "customer_upload" ? <p className="legal">Uploaded bill. Not a verified MyBill bill.</p> : null}
    </article>
  );
}
