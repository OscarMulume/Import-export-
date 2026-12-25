"use client";

import { useState, type FormEvent } from "react";
import { ProductVisual } from "@/components/product-visual";
import { StockBadge } from "@/components/stock-badge";
import { hasVariants, type Product, type ProductVariant } from "@/lib/catalogue";
import { resizeImage } from "@/lib/image";
import { formatDualPrice } from "@/lib/money";
import { categories, type CategorySlug } from "@/lib/site";
import type { ProductDraft, StockReason, VariantDraft } from "@/lib/store/types";
import { useStore } from "@/lib/store-context";
import { adminInput, errorMessage, Feedback, Field, Toggle } from "./fields";

const TONES = [
  { from: "#334155", to: "#0ea5e9" },
  { from: "#7c3aed", to: "#db2777" },
  { from: "#0f766e", to: "#22c55e" },
  { from: "#b45309", to: "#f59e0b" },
  { from: "#1d4ed8", to: "#06b6d4" },
];

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function emptyDraft(): ProductDraft {
  return {
    slug: "",
    name: "",
    category: "vetements",
    description: "",
    price: { usd: 0, cdf: 0 },
    active: true,
    tone: TONES[Math.floor(Math.random() * TONES.length)],
    demo: false,
    initialStock: 0,
  };
}

function toDraft(product: Product): ProductDraft {
  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    category: product.category,
    description: product.description,
    price: { ...product.price },
    active: product.active,
    imageUrl: product.imageUrl,
    tone: { ...product.tone },
    demo: product.demo,
  };
}

function ProductForm({ initial, onDone }: { initial: ProductDraft; onDone: () => void }) {
  const { backend, refresh, settings } = useStore();
  const [draft, setDraft] = useState<ProductDraft>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [photoStatus, setPhotoStatus] = useState<string | null>(null);
  const isNew = !draft.id;
  const rate = settings.exchangeRateCdf;

  function update<K extends keyof ProductDraft>(key: K, value: ProductDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  async function handlePhoto(file: File | undefined) {
    if (!file) return;
    setPhotoStatus("Préparation de la photo…");
    setError(null);
    try {
      const blob = await resizeImage(file);
      setPhotoStatus(`Envoi (${Math.round(blob.size / 1024)} Ko)…`);
      const url = await backend().uploadImage(blob, slugify(draft.slug || draft.name));
      update("imageUrl", url);
      setPhotoStatus("Photo prête. Enregistrez le produit pour la publier.");
    } catch (cause) {
      setPhotoStatus(null);
      setError(errorMessage(cause));
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (draft.name.trim().length < 2) {
      setError("Indiquez le nom du produit.");
      return;
    }
    if (!(draft.price.usd >= 0) || !(draft.price.cdf >= 0) || (draft.price.usd === 0 && draft.price.cdf === 0)) {
      setError("Indiquez le prix en USD et en CDF.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await backend().saveProduct({ ...draft, slug: slugify(draft.slug || draft.name) });
      await refresh();
      onDone();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const idPrefix = draft.id ?? "nouveau";

  return (
    <form onSubmit={handleSubmit} className="card space-y-4 p-5" noValidate>
      <h3 className="text-lg font-semibold">{isNew ? "Nouveau produit" : `Modifier « ${initial.name} »`}</h3>

      <div className="grid gap-4 md:grid-cols-2">
        <Field id={`${idPrefix}-nom`} label="Nom">
          <input
            id={`${idPrefix}-nom`}
            value={draft.name}
            onChange={(event) => update("name", event.target.value)}
            className={adminInput}
            maxLength={120}
            required
          />
        </Field>
        <Field id={`${idPrefix}-categorie`} label="Catégorie">
          <select
            id={`${idPrefix}-categorie`}
            value={draft.category}
            onChange={(event) => update("category", event.target.value as CategorySlug)}
            className={adminInput}
          >
            {categories.map((category) => (
              <option key={category.slug} value={category.slug}>
                {category.label}
              </option>
            ))}
          </select>
        </Field>
        <Field id={`${idPrefix}-usd`} label="Prix de vente en USD">
          <input
            id={`${idPrefix}-usd`}
            type="number"
            inputMode="decimal"
            min={0}
            step="0.01"
            value={Number.isFinite(draft.price.usd) ? draft.price.usd : ""}
            onChange={(event) => {
              const usd = Number(event.target.value);
              setDraft((current) => ({
                ...current,
                price: {
                  usd,
                  cdf: rate > 0 && current.price.cdf === 0 ? Math.round(usd * rate) : current.price.cdf,
                },
              }));
            }}
            className={adminInput}
          />
        </Field>
        <Field
          id={`${idPrefix}-cdf`}
          label="Prix de vente en CDF (FC)"
          hint={rate > 0 ? `Taux indicatif des réglages : 1 USD = ${rate} FC.` : "Indiquez le taux dans Réglages pour un calcul automatique."}
        >
          <input
            id={`${idPrefix}-cdf`}
            type="number"
            inputMode="numeric"
            min={0}
            step="1"
            value={Number.isFinite(draft.price.cdf) ? draft.price.cdf : ""}
            onChange={(event) => update("price", { ...draft.price, cdf: Math.round(Number(event.target.value)) })}
            className={adminInput}
          />
        </Field>
      </div>

      <Field id={`${idPrefix}-description`} label="Description">
        <textarea
          id={`${idPrefix}-description`}
          value={draft.description}
          onChange={(event) => update("description", event.target.value)}
          className={adminInput}
          rows={3}
          maxLength={2000}
          placeholder="Matière, tailles, couleurs, garantie…"
        />
      </Field>

      <div className="grid gap-4 md:grid-cols-[auto_1fr] md:items-start">
        <ProductVisual product={{ name: draft.name || "Produit", tone: draft.tone, imageUrl: draft.imageUrl }} className="h-28 w-28 rounded-xl" />
        <div className="space-y-2">
          <Field id={`${idPrefix}-photo`} label="Photo" hint="Prise au téléphone : elle est réduite automatiquement (moins de 1 Mo).">
            <input
              id={`${idPrefix}-photo`}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => void handlePhoto(event.target.files?.[0])}
              className="block w-full text-sm"
            />
          </Field>
          {photoStatus ? <p className="text-xs text-muted">{photoStatus}</p> : null}
          {draft.imageUrl ? (
            <button type="button" className="text-xs text-danger hover:underline" onClick={() => update("imageUrl", undefined)}>
              Retirer la photo
            </button>
          ) : null}
        </div>
      </div>

      {isNew ? (
        <Field id={`${idPrefix}-stock`} label="Stock de départ" hint="Nombre de pièces reçues et prêtes à vendre.">
          <input
            id={`${idPrefix}-stock`}
            type="number"
            inputMode="numeric"
            min={0}
            step="1"
            value={draft.initialStock ?? 0}
            onChange={(event) => update("initialStock", Math.max(0, Math.floor(Number(event.target.value))))}
            className={adminInput}
          />
        </Field>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        <Toggle
          id={`${idPrefix}-actif`}
          label="En vente"
          checked={draft.active}
          onChange={(value) => update("active", value)}
          hint="Décoché : le produit est caché du catalogue, rien n’est supprimé."
        />
        <Toggle
          id={`${idPrefix}-demo`}
          label="Produit ou prix de démonstration"
          checked={draft.demo}
          onChange={(value) => update("demo", value)}
          hint="Affiche « Prix démo » aux clients."
        />
      </div>

      <Feedback message={error} tone="error" />

      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Enregistrement…" : isNew ? "Créer le produit" : "Enregistrer"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onDone}>
          Fermer
        </button>
      </div>
    </form>
  );
}

function StockAdjuster({ product, variant }: { product: Product; variant?: ProductVariant }) {
  const { backend, refresh } = useStore();
  const [quantity, setQuantity] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "error" } | null>(null);

  async function apply(reason: StockReason, sign: 1 | -1) {
    const amount = Math.floor(Number(quantity));
    if (!Number.isFinite(amount) || amount <= 0) {
      setMessage({ text: "Indiquez une quantité.", tone: "error" });
      return;
    }
    setBusy(true);
    try {
      const note = reason === "restock" ? "Réception d’un arrivage" : "Correction d’inventaire";
      const stock = variant
        ? await backend().adjustVariantStock(variant.id, sign * amount, reason, note)
        : await backend().adjustStock(product.id, sign * amount, reason, note);
      setQuantity("");
      setMessage({ text: `Stock mis à jour : ${stock}.`, tone: "ok" });
      await refresh();
    } catch (cause) {
      setMessage({ text: errorMessage(cause), tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={`qte-${variant?.id ?? product.id}`} className="sr-only">
          Quantité pour {product.name}
          {variant ? ` — ${variant.label}` : ""}
        </label>
        <input
          id={`qte-${variant?.id ?? product.id}`}
          type="number"
          inputMode="numeric"
          min={1}
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
          className={`${adminInput} w-24`}
          placeholder="Qté"
        />
        <button type="button" className="btn btn-ghost btn-compact" disabled={busy} onClick={() => void apply("restock", 1)}>
          + Arrivage
        </button>
        <button type="button" className="btn btn-ghost btn-compact" disabled={busy} onClick={() => void apply("correction", -1)}>
          − Retirer
        </button>
      </div>
      {message ? <Feedback message={message.text} tone={message.tone} /> : null}
    </div>
  );
}

/** Tailles et couleurs d'un produit : ajout, masquage et stock de chacune. */
function VariantsEditor({ product }: { product: Product }) {
  const { backend, refresh } = useStore();
  const [label, setLabel] = useState("");
  const [size, setSize] = useState("");
  const [color, setColor] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "error" } | null>(null);
  const variants = [...(product.variants ?? [])].sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label, "fr"));
  const idPrefix = `var-${product.id}`;

  async function save(draft: VariantDraft, done: string) {
    setBusy(true);
    try {
      await backend().saveVariant(product.id, draft);
      setMessage({ text: done, tone: "ok" });
      await refresh();
      return true;
    } catch (cause) {
      setMessage({ text: errorMessage(cause), tone: "error" });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    const name = label.trim() || [size.trim(), color.trim()].filter(Boolean).join(" · ");
    if (!name) {
      setMessage({ text: "Indiquez au moins une taille, une couleur ou un libellé.", tone: "error" });
      return;
    }
    const ok = await save(
      { label: name, size: size.trim() || undefined, color: color.trim() || undefined, sort: variants.length, active: true },
      `« ${name} » ajoutée. Réglez maintenant son stock.`,
    );
    if (ok) {
      setLabel("");
      setSize("");
      setColor("");
    }
  }

  return (
    <details className="w-full rounded-2xl border border-line p-3 text-sm">
      <summary className="cursor-pointer font-medium">
        {variants.length > 0 ? `Tailles et couleurs (${variants.filter((v) => v.active).length} en vente)` : "Ajouter des tailles ou des couleurs"}
      </summary>
      <p className="mt-2 text-xs text-muted">
        Dès qu’une taille ou une couleur est en vente, le stock du produit devient la somme des leurs : le client
        choisit sa variante avant d’ajouter au panier.
      </p>
      {variants.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {variants.map((variant) => (
            <li key={variant.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-surface-alt p-2">
              <div className="min-w-32 flex-1">
                <p className="font-medium">
                  {variant.label}
                  {!variant.active ? <span className="ml-2 badge bg-surface-solid text-muted">Cachée</span> : null}
                </p>
                <p className="text-xs text-muted">{variant.stock} en stock</p>
              </div>
              <StockAdjuster product={product} variant={variant} />
              <button
                type="button"
                className="btn btn-ghost btn-compact"
                disabled={busy}
                onClick={() =>
                  void save(
                    { ...variant, active: !variant.active },
                    variant.active ? `« ${variant.label} » n’est plus proposée.` : `« ${variant.label} » est de nouveau proposée.`,
                  )
                }
              >
                {variant.active ? "Cacher" : "Proposer"}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <form onSubmit={add} className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_1.4fr_auto] sm:items-end">
        <Field id={`${idPrefix}-taille`} label="Taille">
          <input id={`${idPrefix}-taille`} value={size} onChange={(e) => setSize(e.target.value)} maxLength={30} className={adminInput} placeholder="M" />
        </Field>
        <Field id={`${idPrefix}-couleur`} label="Couleur">
          <input id={`${idPrefix}-couleur`} value={color} onChange={(e) => setColor(e.target.value)} maxLength={30} className={adminInput} placeholder="Noir" />
        </Field>
        <Field id={`${idPrefix}-libelle`} label="Libellé (facultatif)" hint="Sinon : taille · couleur.">
          <input id={`${idPrefix}-libelle`} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} className={adminInput} />
        </Field>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          Ajouter
        </button>
      </form>
      {message ? <Feedback message={message.text} tone={message.tone} /> : null}
    </details>
  );
}

export function ProductsPanel() {
  const { snapshot } = useStore();
  const [editing, setEditing] = useState<ProductDraft | null>(null);
  const [query, setQuery] = useState("");
  const products = snapshot?.products ?? [];
  const visible = products.filter((product) =>
    product.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const totalStock = products.reduce((sum, product) => sum + (product.active ? product.stock : 0), 0);
  const outOfStock = products.filter((product) => product.active && product.stock === 0).length;

  return (
    <section aria-labelledby="produits-titre" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="produits-titre" className="text-xl font-semibold">
            Produits et stock
          </h2>
          <p className="text-sm text-muted">
            {products.length} produit(s) · {totalStock} pièce(s) en stock · {outOfStock} en rupture
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label htmlFor="recherche-produit" className="sr-only">
            Rechercher un produit
          </label>
          <input
            id="recherche-produit"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Rechercher…"
            className={`${adminInput} w-48`}
          />
          <button type="button" className="btn btn-primary" onClick={() => setEditing(emptyDraft())}>
            Ajouter un produit
          </button>
        </div>
      </div>

      {editing ? <ProductForm key={editing.id ?? "nouveau"} initial={editing} onDone={() => setEditing(null)} /> : null}

      <ul className="space-y-3">
        {visible.map((product) => (
          <li key={product.id} className="card flex flex-wrap items-center gap-4 p-3">
            <ProductVisual product={product} className="h-16 w-16 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="font-semibold">
                {product.name}
                {!product.active ? <span className="ml-2 badge bg-surface-alt text-muted">Caché</span> : null}
                {product.demo ? <span className="ml-2 badge bg-warning/10 text-warning">Démo</span> : null}
              </p>
              <p className="text-xs text-muted">
                {formatDualPrice(product.price)} · {categories.find((c) => c.slug === product.category)?.label}
              </p>
              <div className="flex items-center gap-2 text-xs">
                <StockBadge stock={product.stock} />
                <span className="text-muted">{product.stock} en stock</span>
              </div>
            </div>
            {hasVariants(product) ? null : <StockAdjuster product={product} />}
            <button type="button" className="btn btn-ghost btn-compact" onClick={() => setEditing(toDraft(product))}>
              Modifier
            </button>
            {product.id ? <VariantsEditor product={product} /> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
