"use client";

import { useState, type FormEvent } from "react";
import { ProductVisual } from "@/components/product-visual";
import { QrCode } from "@/components/qr-code";
import { resizeImage } from "@/lib/image";
import {
  emptySlide,
  MAX_ACTIVE_SLIDES,
  moveSlide,
  sortSlides,
  validateSlide,
  type PromoSlide,
  type PromoSlideDraft,
} from "@/lib/promo";
import { shopLink } from "@/lib/qr";
import { useStore } from "@/lib/store-context";
import { useSiteBase } from "@/lib/use-site-base";
import { adminInput, errorMessage, Feedback, Field, Toggle } from "./fields";

function SlideForm({
  initial,
  onDone,
}: {
  initial: PromoSlideDraft;
  onDone: () => void;
}) {
  const { backend, refresh, snapshot } = useStore();
  const [draft, setDraft] = useState<PromoSlideDraft>(initial);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [photoStatus, setPhotoStatus] = useState<string | null>(null);
  const products = (snapshot?.products ?? []).filter((p) => p.active);
  const prefix = draft.id ?? "nouvelle-affiche";

  async function handlePhoto(file: File | undefined) {
    if (!file) return;
    setPhotoStatus("Préparation de la photo…");
    setErrors([]);
    try {
      const blob = await resizeImage(file);
      setPhotoStatus(`Envoi (${Math.round(blob.size / 1024)} Ko)…`);
      const url = await backend().uploadImage(blob, "affiche");
      setDraft((d) => ({ ...d, imageUrl: url }));
      setPhotoStatus("Photo prête. Enregistrez l’affiche pour la publier.");
    } catch (cause) {
      setPhotoStatus(null);
      setErrors([errorMessage(cause)]);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const problems = validateSlide(draft);
    setErrors(problems);
    if (problems.length > 0) return;
    setBusy(true);
    try {
      await backend().savePromoSlide(draft);
      await refresh();
      onDone();
    } catch (cause) {
      setErrors([errorMessage(cause)]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card space-y-4 p-5" aria-label="Affiche du carrousel">
      <h3 className="font-semibold">{draft.id ? "Modifier l’affiche" : "Nouvelle affiche"}</h3>
      <Field id={`${prefix}-produit`} label="Produit mis en avant" hint="Le bouton « Voir le produit » mène à sa page.">
        <select
          id={`${prefix}-produit`}
          value={draft.productId ?? ""}
          onChange={(event) => {
            const product = products.find((p) => p.id === event.target.value);
            setDraft((d) => ({
              ...d,
              productId: product?.id ?? null,
              title: d.title || product?.name || "",
            }));
          }}
          className={adminInput}
        >
          <option value="">Aucun (photo seule)</option>
          {products.map((product) => (
            <option key={product.id} value={product.id}>
              {product.name}
            </option>
          ))}
        </select>
      </Field>
      <Field id={`${prefix}-titre`} label="Titre">
        <input
          id={`${prefix}-titre`}
          value={draft.title}
          onChange={(event) => setDraft({ ...draft, title: event.target.value })}
          className={adminInput}
          maxLength={80}
          required
        />
      </Field>
      <Field id={`${prefix}-texte`} label="Texte sous le titre" hint="Une phrase courte, 160 caractères au plus.">
        <input
          id={`${prefix}-texte`}
          value={draft.subtitle}
          onChange={(event) => setDraft({ ...draft, subtitle: event.target.value })}
          className={adminInput}
          maxLength={160}
        />
      </Field>
      <Field
        id={`${prefix}-photo`}
        label="Photo de l’affiche"
        hint="Facultative si un produit est choisi : sa photo est alors utilisée."
      >
        <input
          id={`${prefix}-photo`}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => void handlePhoto(event.target.files?.[0])}
          className="block w-full text-sm"
        />
      </Field>
      {photoStatus ? <p className="text-xs text-muted">{photoStatus}</p> : null}
      {draft.imageUrl ? (
        <button type="button" className="text-sm text-accent hover:underline" onClick={() => setDraft({ ...draft, imageUrl: null })}>
          Retirer la photo de l’affiche
        </button>
      ) : null}
      <Toggle
        id={`${prefix}-active`}
        label="Affiche visible"
        checked={draft.active}
        onChange={(value) => setDraft({ ...draft, active: value })}
        hint="Une affiche masquée reste ici et peut être réaffichée."
      />
      {errors.length > 0 ? (
        <ul className="space-y-1 text-sm text-danger" role="alert">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Enregistrement…" : "Enregistrer l’affiche"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onDone}>
          Fermer
        </button>
      </div>
    </form>
  );
}

/** Onglet « Vitrine » : le carrousel « meilleurs produits » de la page d'accueil. */
export function ShowcasePanel() {
  const { backend, refresh, snapshot } = useStore();
  const [editing, setEditing] = useState<PromoSlideDraft | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "error" } | null>(null);
  const slides = sortSlides(snapshot?.slides ?? []);
  const products = snapshot?.products ?? [];
  const activeCount = slides.filter((s) => s.active).length;

  function open(draft: PromoSlideDraft) {
    setEditing(draft);
    setFormKey((k) => k + 1);
    setMessage(null);
  }

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      await refresh();
      setMessage({ text: done, tone: "ok" });
    } catch (cause) {
      setMessage({ text: errorMessage(cause), tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  function move(slide: PromoSlide, step: -1 | 1) {
    const changed = moveSlide(slides, slide.id, step);
    if (changed.length === 0) return;
    void run(async () => {
      for (const s of changed) await backend().savePromoSlide(s);
    }, "Ordre enregistré.");
  }

  function remove(slide: PromoSlide) {
    if (!window.confirm(`Retirer définitivement l’affiche « ${slide.title} » ?`)) return;
    void run(() => backend().deletePromoSlide(slide.id), "Affiche retirée.");
  }

  return (
    <section className="space-y-5" aria-labelledby="vitrine-titre">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="vitrine-titre" className="text-xl font-semibold">
            Vitrine : meilleurs produits
          </h2>
          <p className="text-sm text-muted">
            Les affiches défilent en haut de la page d’accueil, dans cet ordre. {MAX_ACTIVE_SLIDES} affiches visibles
            au plus.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => open(emptySlide(slides.length))}
          disabled={busy}
        >
          Nouvelle affiche
        </button>
      </div>

      {editing ? <SlideForm key={formKey} initial={editing} onDone={() => setEditing(null)} /> : null}
      <Feedback message={message?.text ?? null} tone={message?.tone ?? "ok"} />
      {activeCount > MAX_ACTIVE_SLIDES ? (
        <p className="text-sm text-warning">
          {activeCount} affiches sont visibles : seules les {MAX_ACTIVE_SLIDES} premières défilent.
        </p>
      ) : null}
      {slides.length === 0 ? (
        <p className="card p-5 text-sm text-muted">Aucune affiche. La page d’accueil s’affiche sans carrousel.</p>
      ) : null}

      <ol className="space-y-3">
        {slides.map((slide, i) => {
          const product = slide.productId ? products.find((p) => p.id === slide.productId) : undefined;
          return (
            <li key={slide.id} className="card flex flex-wrap items-center gap-4 p-3">
              <ProductVisual
                product={{
                  name: slide.title,
                  imageUrl: slide.imageUrl ?? product?.imageUrl,
                  tone: product?.tone ?? { from: "#1f6feb", to: "#0b3d91" },
                }}
                className="h-16 w-24 shrink-0 rounded-xl"
              />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {i + 1}. {slide.title}
                </p>
                <p className="text-xs text-muted">
                  {product ? `Produit : ${product.name}` : "Photo seule"}
                  {product && !product.active ? " (produit retiré de la vente : affiche cachée)" : ""}
                  {slide.active ? "" : " · masquée"}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn btn-ghost btn-compact min-h-11"
                  aria-label={`Monter ${slide.title}`}
                  disabled={busy || i === 0}
                  onClick={() => move(slide, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-compact min-h-11"
                  aria-label={`Descendre ${slide.title}`}
                  disabled={busy || i === slides.length - 1}
                  onClick={() => move(slide, 1)}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-compact min-h-11"
                  disabled={busy}
                  onClick={() => open({ ...slide })}
                >
                  Modifier
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-compact min-h-11 text-danger"
                  disabled={busy}
                  onClick={() => remove(slide)}
                >
                  Retirer
                </button>
              </div>
            </li>
          );
        })}
      </ol>

      <ShopQrCard />
    </section>
  );
}

/** Code QR de la boutique, à imprimer sur une affiche, un autocollant, une carte de visite ou un sac. */
function ShopQrCard() {
  const base = useSiteBase();
  const { settings } = useStore();
  if (!base) return null;
  return (
    <div className="card space-y-3 p-5" aria-labelledby="qr-boutique-titre">
      <h3 id="qr-boutique-titre" className="text-lg font-semibold">
        Code QR de la boutique
      </h3>
      <p className="text-sm text-muted">
        Imprimez-le sur vos affiches, autocollants, cartes de visite ou sacs : scanné avec l’appareil photo d’un
        téléphone, il ouvre la boutique. Il pointe vers {shopLink(base)}.
      </p>
      <QrCode
        value={shopLink(base)}
        label={`Code QR de la boutique ${settings.shopName}`}
        fileLabel={settings.shopName}
        size={200}
        shareText={settings.shopName}
      />
    </div>
  );
}
