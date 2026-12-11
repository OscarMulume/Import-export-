import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Aide",
};

const questions = [
  {
    question: "Comment passer une commande ?",
    answer:
      "Ajoutez vos articles au panier, choisissez votre commune et votre moyen de paiement, puis validez. Une référence de commande s’affiche à l’écran : gardez-la.",
  },
  {
    question: "Où livrez-vous ?",
    answer:
      "Dans les 24 communes de Kinshasa. Les frais de livraison dépendent de la zone et s’affichent avant la validation de la commande.",
  },
  {
    question: "Comment payer en mobile money ?",
    answer:
      "Après la commande, envoyez le montant exact au numéro indiqué pour votre opérateur, en mettant la référence de commande en motif si possible, puis appuyez sur « J’ai effectué le paiement ». La boutique confirme la réception avant de préparer la commande.",
  },
  {
    question: "Puis-je payer à la livraison ?",
    answer:
      "Oui lorsque la boutique a activé cette option : elle apparaît alors parmi les moyens de paiement au moment de commander.",
  },
  {
    question: "Comment suivre ma commande ?",
    answer:
      "Sur la page Suivi, saisissez la référence et le numéro de téléphone utilisés pour la commande. Aucun compte n’est nécessaire.",
  },
];

export default function AidePage() {
  return (
    <section className="container-page py-12">
      <h1 className="text-3xl font-semibold tracking-tight">Aide</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted">Les réponses aux questions les plus fréquentes.</p>
      <div className="mt-8 max-w-3xl space-y-3">
        {questions.map((item) => (
          <details key={item.question} className="card p-5">
            <summary className="min-h-11 cursor-pointer font-semibold">{item.question}</summary>
            <p className="mt-2 text-sm leading-relaxed text-muted">{item.answer}</p>
          </details>
        ))}
      </div>
      <p className="mt-8 text-sm">
        <Link href="/suivi" className="font-medium text-accent hover:underline">
          Suivre une commande
        </Link>
      </p>
    </section>
  );
}
