"use client";

import { useEffect, useState, type FormEvent } from "react";
import { StarPicker } from "@/components/stars";
import { MAX_REVIEW_LENGTH, validateReview, type ReviewableProduct } from "@/lib/reviews";
import { useStore } from "@/lib/store-context";

function OneProduct({ product, reference, phone, onDone }: { product: ReviewableProduct; reference: string; phone: string; onDone: () => void }) {
  const { backend } = useStore();
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = `avis-${product.productId}`;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const problem = validateReview({ rating, body });
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await backend().submitReview({ reference, phone, productId: product.productId, rating, body });
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Une erreur est survenue. Réessayez.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2 rounded-2xl border border-line p-4">
      <p className="font-medium">{product.name}</p>
      <StarPicker value={rating} onChange={setRating} legend="Votre note" />
      <div className="space-y-1">
        <label htmlFor={id} className="text-sm font-medium">
          Votre avis (facultatif)
        </label>
        <textarea
          id={id}
          value={body}
          maxLength={MAX_REVIEW_LENGTH}
          rows={3}
          onChange={(event) => setBody(event.target.value)}
          className="w-full rounded-xl border border-line bg-surface-solid px-3 py-2 text-sm outline-none focus:border-accent"
        />
      </div>
      <button type="submit" className="btn btn-primary" disabled={busy}>
        {busy ? "Envoi…" : "Envoyer mon avis"}
      </button>
      {error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

/** Sur le suivi d'une commande livrée : noter chaque produit reçu. */
export function ReviewForm({ reference, phone }: { reference: string; phone: string }) {
  const { backend } = useStore();
  const [products, setProducts] = useState<ReviewableProduct[] | null>(null);
  const [thanks, setThanks] = useState(false);

  useEffect(() => {
    let alive = true;
    void backend()
      .reviewableProducts(reference, phone)
      .then((list) => {
        if (alive) setProducts(list);
      })
      .catch(() => {
        if (alive) setProducts([]);
      });
    return () => {
      alive = false;
    };
  }, [backend, reference, phone]);

  if (!products || (products.length === 0 && !thanks)) return null;

  return (
    <section aria-labelledby="donner-avis" className="space-y-3">
      <h2 id="donner-avis" className="text-title">
        Donnez votre avis
      </h2>
      {thanks ? (
        <p className="rounded-xl bg-success/10 p-3 text-sm" role="status">
          Merci ! Votre avis sera visible sur le site après vérification par la boutique.
        </p>
      ) : null}
      {products.map((product) => (
        <OneProduct
          key={product.productId}
          product={product}
          reference={reference}
          phone={phone}
          onDone={() => {
            setThanks(true);
            setProducts((list) => (list ?? []).filter((p) => p.productId !== product.productId));
          }}
        />
      ))}
    </section>
  );
}
