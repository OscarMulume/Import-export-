"use client";

import { QrCode } from "@/components/qr-code";
import { trackingLink } from "@/lib/notify";
import { useSiteBase } from "@/lib/use-site-base";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { FlutterwaveCardButton } from "@/components/flutterwave-card-button";
import { PaymentLogo } from "@/components/payment-logo";
import { stockIssues } from "@/lib/cart";
import { useCart } from "@/lib/cart-context";
import { rememberLastOrder } from "@/lib/last-order";
import { PriceStack } from "@/components/price-stack";
import { addPrices, formatCdf, formatDualPrice, formatUsd } from "@/lib/money";
import {
  orderStatusLabel,
  orderStatusTone,
  validateCustomer,
  type CustomerErrors,
  type Order,
  type OrderCustomer,
  type OrderStatus,
} from "@/lib/order";
import {
  getMobileMoneyNumber,
  getPaymentMethod,
  paymentMethods,
  type PaymentLogoId,
  type PaymentMethodId,
} from "@/lib/payment";
import { isFlutterwaveConfigured } from "@/lib/payments/provider";
import { onlineOperators, type OnlineOperator } from "@/lib/payments/mobile-money-client";
import { OnlinePaymentPanel } from "./online-payment-panel";
import { whatsappLink } from "@/lib/store/defaults";
import { zoneForCommune } from "@/lib/store/kinshasa";
import { useStore } from "@/lib/store-context";
import { useOnline } from "@/lib/use-online";
import { useCustomerSession } from "@/lib/use-customer-session";
import type { SavedAddress } from "@/lib/customer-account";
import type { PromoPreview } from "@/lib/promo-codes";

const FIELD_ORDER: (keyof OrderCustomer)[] = ["name", "phone", "commune", "address", "email", "notes"];

const inputClassName =
  "w-full rounded-xl border border-line bg-surface-solid px-3 py-2.5 text-sm outline-none transition-colors focus:border-accent";

type TextFieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  type?: string;
  autoComplete?: string;
  inputMode?: "text" | "tel" | "email";
  placeholder?: string;
  required?: boolean;
  textarea?: boolean;
};

function TextField({
  id,
  label,
  value,
  onChange,
  error,
  type = "text",
  autoComplete,
  inputMode,
  placeholder,
  required = false,
  textarea = false,
}: TextFieldProps) {
  const describedBy = error ? `${id}-erreur` : undefined;

  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
        {required ? (
          <span aria-hidden="true" className="text-danger">
            {" "}
            *
          </span>
        ) : null}
      </label>
      {textarea ? (
        <textarea
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={inputClassName}
          rows={3}
          maxLength={500}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
        />
      ) : (
        <input
          id={id}
          type={type}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={inputClassName}
          autoComplete={autoComplete}
          inputMode={inputMode}
          placeholder={placeholder}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
        />
      )}
      {error ? (
        <p id={describedBy} className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function orderSummaryText(order: Order): string {
  const lines = order.items.map((item) => `- ${item.name} × ${item.quantity}`).join("\n");
  return [
    `Bonjour, voici ma commande ${order.reference} :`,
    lines,
    `Livraison : ${order.customer.commune} (${order.zone.name})`,
    ...(order.promoCode && order.discount ? [`Code promo ${order.promoCode} : − ${formatDualPrice(order.discount)}`] : []),
    `Total : ${formatDualPrice(order.totals)}`,
    `Paiement : ${getPaymentMethod(order.paymentMethod)?.label ?? order.paymentMethod}`,
  ].join("\n");
}

export function CheckoutFlow({ availableLogos }: { availableLogos: PaymentLogoId[] }) {
  const { resolved, totals, count, ready, clear } = useCart();
  const { zones, settings, mode, refresh, backend } = useStore();
  const base = useSiteBase();

  const [customer, setCustomer] = useState<OrderCustomer>({
    name: "",
    phone: "",
    commune: "",
    address: "",
    email: "",
    notes: "",
  });
  const [errors, setErrors] = useState<CustomerErrors>({});
  const [method, setMethod] = useState<PaymentMethodId | null>(null);
  const [methodError, setMethodError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const connected = useOnline();
  // En démonstration locale la commande reste dans le navigateur ; en vrai, il faut le réseau pour l’envoyer.
  const waitingForNetwork = mode === "supabase" && !connected;
  const [order, setOrder] = useState<Order | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [paymentMessage, setPaymentMessage] = useState<string | null>(null);
  const [promoInput, setPromoInput] = useState("");
  const [promo, setPromo] = useState<PromoPreview | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [checkingPromo, setCheckingPromo] = useState(false);
  const [declaring, setDeclaring] = useState(false);

  const numbers = settings.mobileMoney;
  const cardReady = isFlutterwaveConfigured();
  const online = useMemo(
    () => onlineOperators({ onlinePayment: settings.onlinePayment, paymentGateway: settings.paymentGateway }),
    [settings.onlinePayment, settings.paymentGateway],
  );

  const available = useMemo(
    () =>
      paymentMethods.filter((item) => {
        if (item.kind === "cash_on_delivery") return settings.cashOnDelivery;
        if (item.kind === "mobile_money") {
          return Boolean(getMobileMoneyNumber(item.id, numbers)) || online.includes(item.id as OnlineOperator);
        }
        return cardReady;
      }),
    [settings.cashOnDelivery, numbers, cardReady, online],
  );

  const zone = zoneForCommune(zones, customer.commune);
  const discount = promo?.discount ?? { usd: 0, cdf: 0 };
  const afterDiscount = { usd: Math.round((totals.usd - discount.usd) * 100) / 100, cdf: totals.cdf - discount.cdf };
  const grandTotal = zone ? addPrices([afterDiscount, zone.fee]) : afterDiscount;

  async function checkPromo(code: string) {
    if (!code.trim()) return;
    setCheckingPromo(true);
    setPromoError(null);
    try {
      setPromo(await backend().previewPromo(code, totals));
    } catch (cause) {
      setPromo(null);
      setPromoError(cause instanceof Error && cause.message ? cause.message : "Ce code n’est pas valable.");
    } finally {
      setCheckingPromo(false);
    }
  }

  // Le panier change : la réduction est recalculée (et retirée si le code ne s'applique plus).
  const appliedCode = promo?.code ?? null;
  useEffect(() => {
    if (!appliedCode) return;
    queueMicrotask(() => void checkPromo(appliedCode));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedCode, totals.usd, totals.cdf]);
  const issues = stockIssues(resolved);
  const activeZones = zones.filter((item) => item.active);

  // Client connecté : ses adresses enregistrées remplissent la commune et l'adresse en un geste.
  const [session] = useCustomerSession();
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    backend()
      .loadCustomerAccount(session.token)
      .then((account) => {
        if (!cancelled) setSavedAddresses(account.addresses);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [backend, session]);
  const addresses = session ? savedAddresses : [];

  function applySavedAddress(id: string) {
    const chosen = addresses.find((a) => a.id === id);
    if (!chosen) return;
    updateField("commune", chosen.commune);
    updateField("address", chosen.address);
  }

  function updateField(field: keyof OrderCustomer, value: string) {
    setCustomer((previous) => ({ ...previous, [field]: value }));
    setErrors((previous) => ({ ...previous, [field]: undefined }));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;

    const validation = validateCustomer(customer);
    if (customer.commune && !validation.commune && !zone) {
      validation.commune = "Cette commune n’est pas desservie pour le moment.";
    }
    setErrors(validation);
    const firstError = FIELD_ORDER.find((field) => validation[field]);
    if (firstError) {
      document.getElementById(`champ-${firstError}`)?.focus();
      return;
    }
    if (!method) {
      setMethodError("Choisissez un moyen de paiement.");
      document.getElementById("paiement")?.focus();
      return;
    }
    if (method === "card" && !(customer.email ?? "").trim()) {
      setErrors({ email: "L’e-mail est requis pour le paiement par carte." });
      document.getElementById("champ-email")?.focus();
      return;
    }
    if (issues.length > 0) {
      setSubmitError("Certaines quantités dépassent le stock disponible. Modifiez le panier.");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const created = await backend().placeOrder({
        customer,
        lines: resolved.map((line) => ({
          productId: line.product.id,
          ...(line.variant ? { variantId: line.variant.id } : {}),
          quantity: line.quantity,
        })),
        paymentMethod: method,
        ...(promo ? { promoCode: promo.code } : {}),
      });
      rememberLastOrder(created.reference, created.customer.phone);
      setOrder(created);
      clear();
      void refresh();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (cause) {
      setSubmitError(
        cause instanceof Error && cause.message
          ? cause.message
          : "La commande n’a pas pu être enregistrée. Réessayez.",
      );
      void refresh();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeclarePayment() {
    if (!order || declaring) return;
    setDeclaring(true);
    try {
      const updated = await backend().declarePayment(order.reference, order.customer.phone);
      setOrder(updated);
      setPaymentMessage("Merci. La boutique vérifie votre paiement puis confirme la commande.");
    } catch (cause) {
      setPaymentMessage(cause instanceof Error ? cause.message : "Signalement impossible. Réessayez.");
    } finally {
      setDeclaring(false);
    }
  }

  const handleOnlineStatus = useCallback((status: OrderStatus) => {
    setOrder((current) => (current ? { ...current, status } : current));
  }, []);

  function handleCardResult(status: OrderStatus, message: string) {
    if (!order) return;
    setOrder({ ...order, status });
    setPaymentMessage(message);
  }

  if (!ready) {
    return <p className="mt-6 text-sm text-muted">Chargement de la commande…</p>;
  }

  if (order) {
    const chosen = getPaymentMethod(order.paymentMethod);
    const number = chosen ? getMobileMoneyNumber(chosen.id, numbers) : "";
    const share = whatsappLink(settings.whatsappNumber, orderSummaryText(order));

    return (
      <div className="card mt-6 max-w-2xl space-y-4 p-6" role="status">
        <span className="badge bg-success/15 text-success">Commande enregistrée</span>
        <h2 className="text-section">Merci, {order.customer.name}.</h2>
        <p className="text-sm text-muted">
          Référence : <strong className="font-mono text-foreground">{order.reference}</strong>. Gardez-la :
          elle sert au suivi, avec votre numéro de téléphone.
        </p>

        <div className="flex flex-wrap gap-2">
          <span className={`badge ${orderStatusTone(order.status)}`}>{orderStatusLabel(order.status)}</span>
          <span className="badge border border-line bg-surface-solid">{chosen?.label ?? order.paymentMethod}</span>
          {order.demo ? <span className="badge bg-warning/10 text-warning">Démonstration</span> : null}
        </div>

        <div className="card space-y-1 p-4 text-sm">
          <div className="flex justify-between gap-2">
            <span className="text-muted">Articles</span>
            <span>{formatDualPrice(order.subtotal)}</span>
          </div>
          {order.promoCode && order.discount ? (
            <div className="flex justify-between gap-2 text-success">
              <span>Code promo {order.promoCode}</span>
              <span>− {formatDualPrice(order.discount)}</span>
            </div>
          ) : null}
          <div className="flex justify-between gap-2">
            <span className="text-muted">
              Livraison · {order.customer.commune} ({order.zone.name})
            </span>
            <span>{formatDualPrice(order.delivery)}</span>
          </div>
          <div className="flex items-start justify-between gap-2 border-t border-line pt-2 text-base font-semibold">
            <span>Total</span>
            <PriceStack price={order.totals} size="lg" />
          </div>
        </div>

        {chosen?.kind === "mobile_money" && online.includes(chosen.id as OnlineOperator) && !order.demo ? (
          <OnlinePaymentPanel
            order={order}
            operator={chosen.id as OnlineOperator}
            operatorLabel={chosen.label}
            onOrderStatus={handleOnlineStatus}
          />
        ) : null}

        {chosen?.kind === "mobile_money" && number ? (
          <div className="space-y-2 rounded-2xl bg-surface-alt p-4 text-sm">
            <p className="font-semibold">
              {online.includes(chosen.id as OnlineOperator) && !order.demo
                ? `Ou payez par transfert ${chosen.label}`
                : `Paiement ${chosen.label}`}
            </p>
            <p>
              Envoyez <strong>{formatCdf(order.totals.cdf)}</strong> (ou{" "}
              <strong>{formatUsd(order.totals.usd)}</strong>) au <strong>{number}</strong>
              {chosen.operator ? ` (${chosen.operator})` : ""}.
            </p>
            <p className="text-xs text-muted">
              Indiquez la référence {order.reference} dans le message du transfert si possible.
            </p>
            {order.status === "pending_payment" ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleDeclarePayment()}
                disabled={declaring}
              >
                {declaring ? "Envoi…" : "J’ai effectué le paiement"}
              </button>
            ) : null}
          </div>
        ) : null}

        {chosen?.kind === "cash_on_delivery" ? (
          <div className="space-y-1 rounded-2xl bg-surface-alt p-4 text-sm">
            <p className="font-semibold">Paiement à la livraison</p>
            <p>
              Préparez <strong>{formatCdf(order.totals.cdf)}</strong> ou{" "}
              <strong>{formatUsd(order.totals.usd)}</strong> pour le livreur. La boutique vous contacte
              au {order.customer.phone} pour fixer l’heure de livraison.
            </p>
          </div>
        ) : null}

        {chosen?.kind === "card" ? (
          <div className="space-y-2 rounded-2xl bg-surface-alt p-4 text-sm">
            <p className="font-semibold">Paiement par carte</p>
            {order.status === "paid" ? (
              <p className="text-success">Paiement confirmé.</p>
            ) : (
              <FlutterwaveCardButton order={order} onResult={handleCardResult} />
            )}
          </div>
        ) : null}

        {paymentMessage ? <p className="text-sm text-muted">{paymentMessage}</p> : null}

        {base ? (
          <details className="rounded-2xl border border-line p-4 text-sm">
            <summary className="cursor-pointer font-semibold">Code QR de ma commande</summary>
            <div className="mt-3">
              <QrCode
                value={trackingLink(base, order.reference)}
                label={`Code QR de la commande ${order.reference}`}
                fileLabel={order.reference}
                caption="Scannez-le pour retrouver le suivi, ou montrez-le au livreur à la remise du colis. Il ne contient que la référence : votre téléphone reste demandé pour voir la commande."
                shareText={`Ma commande ${order.reference}`}
              />
            </div>
          </details>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Link href={`/suivi?ref=${encodeURIComponent(order.reference)}`} className="btn btn-primary">
            Suivre ma commande
          </Link>
          {share ? (
            <a href={share} className="btn btn-ghost" rel="noopener noreferrer">
              Envoyer sur WhatsApp
            </a>
          ) : null}
          <Link href="/catalogue" className="btn btn-ghost">
            Continuer mes achats
          </Link>
        </div>

        <p className="text-xs text-muted">
          Le statut « payée » n’apparaît qu’après confirmation de l’opérateur ou vérification par la boutique.
          {mode === "local" ? " Démonstration : cette commande reste dans ce navigateur." : ""}
        </p>
      </div>
    );
  }

  if (resolved.length === 0) {
    return (
      <div className="card mt-6 max-w-xl p-6">
        <p className="font-semibold">Votre panier est vide.</p>
        <p className="mt-1 text-sm text-muted">Ajoutez des articles au panier avant de passer commande.</p>
        <Link href="/catalogue" className="btn btn-primary mt-4">
          Voir le catalogue
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="mt-6 grid gap-6 lg:grid-cols-[1.6fr_1fr]">
      <div className="space-y-6">
        <fieldset className="card space-y-4 p-5">
          <legend className="sr-only">Vos coordonnées</legend>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-title">Vos coordonnées</h2>
            <span className="badge bg-accent-soft text-accent">{session ? "Connecté" : "Sans compte"}</span>
          </div>

          <TextField
            id="champ-name"
            label="Nom complet"
            value={customer.name}
            onChange={(value) => updateField("name", value)}
            error={errors.name}
            autoComplete="name"
            required
          />
          <TextField
            id="champ-phone"
            label="Téléphone (appel ou WhatsApp)"
            value={customer.phone}
            onChange={(value) => updateField("phone", value)}
            error={errors.phone}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="+243 …"
            required
          />

          {addresses.length > 0 ? (
            <div className="space-y-1">
              <label htmlFor="champ-adresse-enregistree" className="text-sm font-medium">
                Utiliser une adresse enregistrée
              </label>
              <select
                id="champ-adresse-enregistree"
                defaultValue=""
                onChange={(event) => applySavedAddress(event.target.value)}
                className="w-full min-h-11 rounded-xl border border-line bg-surface-solid px-3 text-sm outline-none focus:border-accent"
              >
                <option value="">Choisir…</option>
                {addresses.map((address) => (
                  <option key={address.id} value={address.id}>
                    {address.label} : {address.address}, {address.commune}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="space-y-1">
            <label htmlFor="champ-commune" className="text-sm font-medium">
              Commune de livraison (Kinshasa)
              <span aria-hidden="true" className="text-danger">
                {" "}
                *
              </span>
            </label>
            <select
              id="champ-commune"
              value={customer.commune}
              onChange={(event) => updateField("commune", event.target.value)}
              className={inputClassName}
              aria-invalid={errors.commune ? true : undefined}
              aria-describedby={errors.commune ? "champ-commune-erreur" : "champ-commune-aide"}
              required
            >
              <option value="">Choisir…</option>
              {activeZones.map((item) => (
                <optgroup key={item.id} label={`${item.name} · ${formatDualPrice(item.fee)}`}>
                  {[...item.communes]
                    .sort((a, b) => a.localeCompare(b, "fr"))
                    .map((commune) => (
                      <option key={commune} value={commune}>
                        {commune}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
            {errors.commune ? (
              <p id="champ-commune-erreur" className="text-xs text-danger">
                {errors.commune}
              </p>
            ) : (
              <p id="champ-commune-aide" className="text-xs text-muted">
                {zone
                  ? `Livraison ${zone.name} : ${formatDualPrice(zone.fee)}${zone.eta ? `, délai indicatif ${zone.eta}` : ""}${zone.demo ? " (tarif à confirmer)" : ""}.`
                  : "Les frais de livraison dépendent de la commune."}
              </p>
            )}
          </div>

          <TextField
            id="champ-address"
            label="Adresse (avenue, numéro, quartier, repère)"
            value={customer.address}
            onChange={(value) => updateField("address", value)}
            error={errors.address}
            autoComplete="street-address"
            placeholder="Ex. : avenue …, n° …, près de …"
            required
          />
          <TextField
            id="champ-email"
            label="E-mail (optionnel)"
            value={customer.email ?? ""}
            onChange={(value) => updateField("email", value)}
            error={errors.email}
            type="email"
            inputMode="email"
            autoComplete="email"
          />
          <TextField
            id="champ-notes"
            label="Note pour la boutique (optionnel)"
            value={customer.notes ?? ""}
            onChange={(value) => updateField("notes", value)}
            error={errors.notes}
            textarea
            placeholder="Taille, couleur, heure de livraison…"
          />
        </fieldset>

        <fieldset id="paiement" tabIndex={-1} className="card space-y-4 p-5 focus:outline-none">
          <legend className="sr-only">Moyen de paiement</legend>
          <h2 className="text-title">Paiement</h2>

          {available.length === 0 ? (
            <p className="text-sm text-muted">
              Aucun moyen de paiement n’est encore ouvert. Contactez la boutique pour commander.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {available.map((item) => (
                <label
                  key={item.id}
                  className={`card card-hover flex cursor-pointer flex-col items-start gap-2 p-4 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent ${
                    method === item.id ? "border-accent ring-2 ring-accent/40" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="moyen-paiement"
                    value={item.id}
                    checked={method === item.id}
                    onChange={() => {
                      setMethod(item.id);
                      setMethodError(null);
                    }}
                    className="sr-only"
                  />
                  {item.logoIds.length > 0 ? (
                    <span className="flex flex-wrap items-center gap-2">
                      {item.logoIds.map((logoId) => (
                        <PaymentLogo key={logoId} id={logoId} available={availableLogos.includes(logoId)} />
                      ))}
                    </span>
                  ) : null}
                  <span className="font-semibold">{item.label}</span>
                  <span className="text-xs text-muted">{item.description}</span>
                </label>
              ))}
            </div>
          )}

          {!cardReady ? (
            <p className="text-xs text-muted">Le paiement par carte bancaire n’est pas encore ouvert.</p>
          ) : null}
          {methodError ? (
            <p className="text-sm text-danger" role="alert">
              {methodError}
            </p>
          ) : null}
        </fieldset>
      </div>

      <aside className="card h-fit space-y-3 p-5 lg:sticky lg:top-24">
        <h2 className="text-title">Votre commande</h2>
        <ul className="space-y-2 text-sm">
          {resolved.map(({ key, product, variant, available, quantity, lineTotal }) => (
            <li key={key} className="flex items-start justify-between gap-2">
              <span className="text-muted">
                {product.name}
                {variant ? ` — ${variant.label}` : ""} × {quantity}
                {quantity > available ? (
                  <span className="block text-xs text-danger">Stock disponible : {available}</span>
                ) : null}
              </span>
              <span className="text-right font-medium">{formatDualPrice(lineTotal)}</span>
            </li>
          ))}
        </ul>
        <div className="space-y-1 border-t border-line pt-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Articles ({count})</span>
            <span className="font-medium">{formatDualPrice(totals)}</span>
          </div>
          {promo ? (
            <div className="flex items-center justify-between gap-2 text-success">
              <span>Code {promo.code}</span>
              <span className="font-medium">− {formatDualPrice(promo.discount)}</span>
            </div>
          ) : null}
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Livraison</span>
            <span className="font-medium">{zone ? formatDualPrice(zone.fee) : "selon la commune"}</span>
          </div>
          <div className="flex items-start justify-between gap-2 border-t border-line pt-2">
            <span className="font-semibold">Total</span>
            <PriceStack price={grandTotal} size="lg" />
          </div>
        </div>

        <div className="space-y-1 border-t border-line pt-3">
          <label htmlFor="code-promo" className="text-sm font-medium">
            Code promo
          </label>
          <div className="flex gap-2">
            <input
              id="code-promo"
              value={promoInput}
              maxLength={20}
              autoCapitalize="characters"
              autoComplete="off"
              onChange={(event) => setPromoInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void checkPromo(promoInput);
                }
              }}
              className="min-h-11 w-full rounded-xl border border-line bg-surface-solid px-3 text-sm uppercase outline-none focus:border-accent"
            />
            {promo ? (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setPromo(null);
                  setPromoInput("");
                  setPromoError(null);
                }}
              >
                Retirer
              </button>
            ) : (
              <button type="button" className="btn btn-ghost" disabled={checkingPromo || !promoInput.trim()} onClick={() => void checkPromo(promoInput)}>
                {checkingPromo ? "…" : "Appliquer"}
              </button>
            )}
          </div>
          {promo ? (
            <p className="text-xs text-success" role="status">
              Code {promo.code} appliqué. La réduction est confirmée au moment de la commande.
            </p>
          ) : null}
          {promoError ? (
            <p className="text-xs text-danger" role="alert">
              {promoError}
            </p>
          ) : null}
        </div>

        {submitError ? (
          <p className="text-sm text-danger" role="alert">
            {submitError}
          </p>
        ) : null}

        <button
          type="submit"
          className="btn btn-primary w-full"
          disabled={submitting || waitingForNetwork || available.length === 0 || issues.length > 0}
        >
          {submitting ? "Enregistrement…" : waitingForNetwork ? "En attente du réseau…" : "Valider la commande"}
        </button>
        {waitingForNetwork ? (
          <p className="text-xs text-warning" role="status">
            Pas de connexion : vos informations restent sur cette page, la commande pourra être validée dès le retour du réseau.
          </p>
        ) : null}
        <p className="text-xs text-muted">
          Rien n’est débité en validant : vous payez ensuite par le moyen choisi.
        </p>
        <Link href="/panier" className="btn btn-ghost w-full">
          Modifier le panier
        </Link>
      </aside>
    </form>
  );
}
