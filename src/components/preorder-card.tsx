"use client";

import { useState } from "react";
import { PriceStack } from "@/components/price-stack";
import { formatCdf, formatDualPrice, formatUsd } from "@/lib/money";
import { getMobileMoneyNumber, getPaymentMethod } from "@/lib/payment";
import { expectedLabel, PREORDER_STATUS_LABELS, type Preorder } from "@/lib/preorder";
import { useStore } from "@/lib/store-context";

/** Une précommande vue par le client : acompte à envoyer, déclaration, puis suivi jusqu'à la commande. */
export function PreorderCard({ preorder, phone, onChange }: { preorder: Preorder; phone: string; onChange: (next: Preorder) => void }) {
  const { backend, settings } = useStore();
  const [notice, setNotice] = useState<string | null>(null);
  const method = getPaymentMethod(preorder.paymentMethod);
  const number = method ? getMobileMoneyNumber(method.id, settings.mobileMoney) : "";

  async function declare() {
    try {
      onChange(await backend().declareDeposit(preorder.reference, phone || preorder.customer.phone));
      setNotice("Merci. La boutique vérifie votre acompte puis confirme la précommande.");
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Signalement impossible.");
    }
  }

  return (
    <div className="card space-y-3 p-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-base font-semibold">{preorder.reference}</p>
        <span className="badge border border-line bg-surface-solid">{PREORDER_STATUS_LABELS[preorder.status]}</span>
      </div>
      <p>
        Précommande : {preorder.productName} × {preorder.quantity}. {expectedLabel(preorder.expectedOn)}.
      </p>
      <div className="space-y-1 rounded-xl bg-surface-alt p-3">
        <div className="flex justify-between gap-2">
          <span className="text-muted">Prix des articles</span>
          <span>{formatDualPrice(preorder.total)}</span>
        </div>
        <div className="flex items-start justify-between gap-2 font-semibold">
          <span>Acompte ({preorder.depositPercent} %)</span>
          <PriceStack price={preorder.deposit} />
        </div>
        <p className="text-xs text-muted">Le reste et la livraison se paient quand votre commande arrive.</p>
      </div>
      {preorder.status === "awaiting_deposit" ? (
        number ? (
          <div className="space-y-2">
            <p>
              Envoyez <strong>{formatCdf(preorder.deposit.cdf)}</strong> (ou <strong>{formatUsd(preorder.deposit.usd)}</strong>) par{" "}
              {method?.label} au <strong>{number}</strong>, puis touchez le bouton.
            </p>
            <button type="button" className="btn btn-primary" onClick={() => void declare()}>
              J’ai envoyé l’acompte
            </button>
          </div>
        ) : (
          <p className="text-muted">La boutique vous contacte pour l’acompte.</p>
        )
      ) : null}
      {preorder.status === "converted" && preorder.orderReference ? (
        <p>
          Votre précommande est devenue la commande <span className="font-mono font-semibold">{preorder.orderReference}</span>. Suivez-la
          avec cette référence.
        </p>
      ) : null}
      {notice ? (
        <p className="text-muted" role="status">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
