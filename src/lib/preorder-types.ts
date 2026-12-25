/** Moyens mobile money acceptés pour un acompte (jamais le paiement à la livraison). */
export type MobileMoneyId = "mpesa" | "airtel" | "orange" | "afrimoney";

/** Coordonnées demandées pour une précommande. */
export type OrderCustomerInput = { name: string; phone: string; commune: string; address: string };
