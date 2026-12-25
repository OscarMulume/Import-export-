import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * Vérifie la migration Supabase de la boutique dans un vrai PostgreSQL (PGlite),
 * avec les rôles `anon` / `authenticated` et une fonction `auth.jwt()` simulée
 * comme dans Supabase.
 */

const MIGRATION = readFileSync(
  join(process.cwd(), "supabase/migrations/20261211000000_boutique.sql"),
  "utf8",
);

const ACHATS = readFileSync(
  join(process.cwd(), "supabase/migrations/20261211000200_achats.sql"),
  "utf8",
);

const EQUIPE = readFileSync(
  join(process.cwd(), "supabase/migrations/20261211000300_equipe_paiements.sql"),
  "utf8",
);

const VITRINE = readFileSync(
  join(process.cwd(), "supabase/migrations/20261211000400_vitrine_messages.sql"),
  "utf8",
);

const CHAT = readFileSync(join(process.cwd(), "supabase/migrations/20261214000500_chat.sql"), "utf8");
const NUMEROS = readFileSync(
  join(process.cwd(), "supabase/migrations/20261214000600_numeros_paiement_proprietaire.sql"),
  "utf8",
);
const LIVRAISON = readFileSync(join(process.cwd(), "supabase/migrations/20261214000800_livraison_suivi.sql"), "utf8");
const LIBERATION = readFileSync(join(process.cwd(), "supabase/migrations/20261214000700_liberation_stock.sql"), "utf8");
const JOURNAL = readFileSync(join(process.cwd(), "supabase/migrations/20261225000200_journal.sql"), "utf8");
const NOTIFICATIONS = readFileSync(join(process.cwd(), "supabase/migrations/20261225000700_notifications_commandes.sql"), "utf8");
const PRECOMMANDES = readFileSync(join(process.cwd(), "supabase/migrations/20261225000600_precommandes.sql"), "utf8");
const PROMO = readFileSync(join(process.cwd(), "supabase/migrations/20261225000500_codes_promo.sql"), "utf8");
const AVIS = readFileSync(join(process.cwd(), "supabase/migrations/20261225000400_avis.sql"), "utf8");
const EMAILS = readFileSync(join(process.cwd(), "supabase/migrations/20261225000300_email_clients.sql"), "utf8");
const COMPTES = readFileSync(join(process.cwd(), "supabase/migrations/20261225000100_comptes_clients.sql"), "utf8");
const VARIANTES = readFileSync(join(process.cwd(), "supabase/migrations/20261225000000_variantes.sql"), "utf8");
const DOUBLE_AUTH = readFileSync(
  join(process.cwd(), "supabase/migrations/20261214000900_double_authentification.sql"),
  "utf8",
);

/** Rejoue toutes les migrations dans l'ordre, comme un déploiement Supabase. */
async function migrateAll() {
  await db.exec(MIGRATION);
  await db.exec(ACHATS);
  await db.exec(EQUIPE);
  await db.exec(VITRINE);
  await db.exec(CHAT);
  await db.exec(NUMEROS);
  await db.exec(LIBERATION);
  await db.exec(LIVRAISON);
  await db.exec(DOUBLE_AUTH);
  await db.exec(VARIANTES);
  await db.exec(COMPTES);
  await db.exec(JOURNAL);
  await db.exec(EMAILS);
  await db.exec(AVIS);
  await db.exec(PROMO);
  await db.exec(PRECOMMANDES);
  await db.exec(NOTIFICATIONS);
}

const USERS = {
  owner: { sub: "00000000-0000-4000-8000-000000000001", email: "patron@example.com" },
  helper: { sub: "00000000-0000-4000-8000-000000000002", email: "aide@example.com" },
  unconfirmed: { sub: "00000000-0000-4000-8000-000000000003", email: "pasconfirme@example.com" },
  stranger: { sub: "00000000-0000-4000-8000-000000000004", email: "inconnu@example.com" },
} as const;

const SUPABASE_STUBS = `
create schema if not exists auth;
create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
create table auth.mfa_factors (id uuid primary key, user_id uuid not null, factor_type text not null, status text not null);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'sub', '')::uuid
$$;
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.jwt(), auth.uid() to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to service_role;
-- Comme Supabase : droits par défaut accordés directement à anon/authenticated.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
`;

let db: PGlite;
let baseline: string;

type OrderJson = {
  reference: string;
  status: string;
  totals: { usd: number; cdf: number };
  subtotal: { usd: number; cdf: number };
  delivery: { usd: number; cdf: number };
  zone: { id: string; name: string };
  items: { name: string; quantity: number }[];
};

type Who = "anon" | "admin" | "helper" | "unconfirmed" | "stranger" | "service";

/** « admin » = le propriétaire (patron@example.com), adresse confirmée. */
async function as<T>(role: Who, fn: () => Promise<T>): Promise<T> {
  const user =
    role === "admin"
      ? USERS.owner
      : role === "helper" || role === "unconfirmed" || role === "stranger"
        ? USERS[role]
        : null;
  const claims = user ? { sub: user.sub, email: user.email, role: "authenticated" } : {};
  await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify(claims)}', false)`);
  await db.exec(`set role ${role === "anon" ? "anon" : role === "service" ? "service_role" : "authenticated"}`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}

async function productId(slug: string): Promise<string> {
  const res = await db.query<{ id: string }>("select id from public.ie_products where slug = $1", [slug]);
  return res.rows[0].id;
}

async function stockOf(slug: string): Promise<number> {
  const res = await db.query<{ stock: number }>("select stock from public.ie_products where slug = $1", [slug]);
  return res.rows[0].stock;
}

const customer = {
  name: "Client Test",
  phone: "+243 810 000 001",
  commune: "Gombe",
  address: "Avenue de test 12, Gombe",
};

async function placeOrder(items: { productId: string; quantity: number; variantId?: string }[], method = "cash", who = customer) {
  return as("anon", async () => {
    const res = await db.query<{ order: OrderJson }>(
      "select public.ie_place_order($1::jsonb, $2::jsonb, $3) as order",
      [JSON.stringify(who), JSON.stringify(items), method],
    );
    return res.rows[0].order;
  });
}

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(SUPABASE_STUBS);
  await migrateAll();
  await db.exec(`
    insert into auth.users (id, email, email_confirmed_at) values
      ('${USERS.owner.sub}', '${USERS.owner.email}', now()),
      ('${USERS.helper.sub}', '${USERS.helper.email}', now()),
      ('${USERS.unconfirmed.sub}', '${USERS.unconfirmed.email}', null),
      ('${USERS.stranger.sub}', '${USERS.stranger.email}', now());
    insert into public.ie_admins (email, role) values
      ('${USERS.owner.email}', 'owner'),
      ('${USERS.helper.email}', 'admin'),
      ('${USERS.unconfirmed.email}', 'admin');
  `);
  baseline = "ok";
}, 60_000);

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  // Chaque test repart d'un état connu.
  await db.exec(`
    delete from auth.mfa_factors;
    delete from public.ie_promo_slides;
    delete from public.ie_chat_threads;
    delete from public.ie_orders;
    delete from public.ie_purchases;
    delete from public.ie_suppliers;
    update public.ie_settings set online_payment = false, payment_gateway = 'none', demo_mode = true;
    delete from public.ie_stock_movements;
    delete from public.ie_product_variants;
    delete from public.ie_customer_codes;
    delete from public.ie_customer_sessions;
    delete from public.ie_customer_addresses;
    delete from public.ie_customer_emails;
    delete from public.ie_reviews;
    delete from public.ie_promo_codes;
    delete from public.ie_preorders;
    update public.ie_preorder_settings set enabled = false, deposit_percent = 30;
    update public.ie_products set stock = 10, active = true, demo = true;
    update public.ie_settings set cash_on_delivery = true, unpaid_release_hours = 24;
    delete from public.ie_audit_log;
  `);
});

describe("migration boutique (PostgreSQL)", () => {
  it("s'applique deux fois sans erreur (idempotente)", async () => {
    expect(baseline).toBe("ok");
    await migrateAll();
    const zones = await db.query<{ n: number }>("select count(*)::int as n from public.ie_delivery_zones");
    expect(zones.rows[0].n).toBe(4);
  });

  it("couvre les 24 communes de Kinshasa, chacune dans une seule zone", async () => {
    const res = await db.query<{ commune: string; n: number }>(
      "select c as commune, count(*)::int as n from public.ie_delivery_zones, unnest(communes) c group by c",
    );
    expect(res.rows).toHaveLength(24);
    expect(res.rows.every((r) => r.n === 1)).toBe(true);
  });

  it("laisse un visiteur lire le catalogue, les zones et les réglages publics", async () => {
    const counts = await as("anon", async () => {
      const products = await db.query<{ n: number }>("select count(*)::int as n from public.ie_products");
      const zones = await db.query<{ n: number }>("select count(*)::int as n from public.ie_delivery_zones");
      const settings = await db.query<{ n: number }>("select count(*)::int as n from public.ie_settings");
      return [products.rows[0].n, zones.rows[0].n, settings.rows[0].n];
    });
    expect(counts).toEqual([9, 4, 1]);
  });

  it("calcule les totaux côté serveur et décrémente le stock", async () => {
    const tshirt = await productId("t-shirt-coton-unisexe");
    const order = await placeOrder([{ productId: tshirt, quantity: 2 }]);

    expect(order.reference).toMatch(/^IE-\d{8}-[A-Z0-9]{4}$/);
    expect(order.status).toBe("pending_payment");
    expect(Number(order.subtotal.usd)).toBe(17);
    expect(Number(order.subtotal.cdf)).toBe(48000);
    expect(order.zone.id).toBe("centre");
    expect(Number(order.totals.usd)).toBe(19);
    expect(Number(order.totals.cdf)).toBe(53600);
    expect(await stockOf("t-shirt-coton-unisexe")).toBe(8);
  });

  it("refuse une quantité supérieure au stock, sans rien décrémenter", async () => {
    const tshirt = await productId("t-shirt-coton-unisexe");
    await expect(placeOrder([{ productId: tshirt, quantity: 11 }])).rejects.toThrow(/OUT_OF_STOCK/);
    expect(await stockOf("t-shirt-coton-unisexe")).toBe(10);
  });

  it("refuse une commune inconnue, un produit inactif et un panier vide", async () => {
    const tshirt = await productId("t-shirt-coton-unisexe");
    await expect(
      placeOrder([{ productId: tshirt, quantity: 1 }], "cash", { ...customer, commune: "Abidjan" }),
    ).rejects.toThrow(/UNKNOWN_COMMUNE/);
    await db.exec("update public.ie_products set active = false where slug = 't-shirt-coton-unisexe'");
    await expect(placeOrder([{ productId: tshirt, quantity: 1 }])).rejects.toThrow(/PRODUCT_UNAVAILABLE/);
    await expect(placeOrder([])).rejects.toThrow(/EMPTY_CART/);
  });

  it("refuse le paiement à la livraison quand il est désactivé", async () => {
    const tshirt = await productId("t-shirt-coton-unisexe");
    await db.exec("update public.ie_settings set cash_on_delivery = false");
    await expect(placeOrder([{ productId: tshirt, quantity: 1 }], "cash")).rejects.toThrow(/CASH_DISABLED/);
  });

  it("ne laisse pas un visiteur lire les commandes ni modifier les produits", async () => {
    await expect(as("anon", () => db.query("select * from public.ie_orders"))).rejects.toThrow(/permission denied/);
    await expect(
      as("anon", () => db.query("update public.ie_products set price_usd = 0")),
    ).rejects.toThrow(/permission denied/);
    await expect(
      as("anon", () => db.query("select public.ie_set_order_status('IE-X', 'paid')")),
    ).rejects.toThrow(/permission denied/);
  });

  it("ne laisse personne écrire le stock directement, même un admin", async () => {
    await expect(
      as("admin", () => db.query("update public.ie_products set stock = 999")),
    ).rejects.toThrow(/permission denied/);
  });

  it("donne le suivi seulement avec la bonne référence et le bon téléphone", async () => {
    const tshirt = await productId("t-shirt-coton-unisexe");
    const order = await placeOrder([{ productId: tshirt, quantity: 1 }], "mpesa");

    const wrong = await as("anon", () =>
      db.query<{ o: OrderJson | null }>("select public.ie_track_order($1, $2) as o", [order.reference, "0999999999"]),
    );
    expect(wrong.rows[0]?.o ?? null).toBeNull();

    const right = await as("anon", () =>
      db.query<{ o: OrderJson }>("select public.ie_track_order($1, $2) as o", [
        order.reference.toLowerCase(),
        "0810000001",
      ]),
    );
    expect(right.rows[0].o.reference).toBe(order.reference);
  });

  it("le client peut signaler son paiement, mais seul l'admin le confirme", async () => {
    const tshirt = await productId("t-shirt-coton-unisexe");
    const order = await placeOrder([{ productId: tshirt, quantity: 1 }], "mpesa");

    const declared = await as("anon", () =>
      db.query<{ o: OrderJson }>("select public.ie_declare_payment($1, $2) as o", [order.reference, customer.phone]),
    );
    expect(declared.rows[0].o.status).toBe("awaiting_confirmation");

    await expect(
      as("stranger", () => db.query("select public.ie_set_order_status($1, 'paid')", [order.reference])),
    ).rejects.toThrow(/FORBIDDEN/);

    const paid = await as("admin", () =>
      db.query<{ o: OrderJson }>("select public.ie_set_order_status($1, 'paid') as o", [order.reference]),
    );
    expect(paid.rows[0].o.status).toBe("paid");
  });

  it("une annulation remet le stock une seule fois", async () => {
    const tshirt = await productId("t-shirt-coton-unisexe");
    const order = await placeOrder([{ productId: tshirt, quantity: 3 }]);
    expect(await stockOf("t-shirt-coton-unisexe")).toBe(7);

    await as("admin", () => db.query("select public.ie_set_order_status($1, 'cancelled')", [order.reference]));
    expect(await stockOf("t-shirt-coton-unisexe")).toBe(10);

    await as("admin", () => db.query("select public.ie_set_order_status($1, 'cancelled')", [order.reference]));
    expect(await stockOf("t-shirt-coton-unisexe")).toBe(10);

    await expect(
      as("admin", () => db.query("select public.ie_set_order_status($1, 'paid')", [order.reference])),
    ).rejects.toThrow(/ORDER_CANCELLED/);
  });

  it("l'admin ajuste le stock et chaque mouvement est tracé", async () => {
    const tshirt = await productId("t-shirt-coton-unisexe");
    const res = await as("admin", () =>
      db.query<{ s: number }>("select public.ie_adjust_stock($1, 25, 'restock', 'Arrivage') as s", [tshirt]),
    );
    expect(res.rows[0].s).toBe(35);
    await expect(
      as("admin", () => db.query("select public.ie_adjust_stock($1, -100, 'correction')", [tshirt])),
    ).rejects.toThrow();
    const moves = await db.query<{ n: number }>(
      "select count(*)::int as n from public.ie_stock_movements where product_id = $1 and reason = 'restock'",
      [tshirt],
    );
    expect(moves.rows[0].n).toBe(1);
  });

  it("l'admin voit les commandes, un compte ordinaire non", async () => {
    const tshirt = await productId("t-shirt-coton-unisexe");
    await placeOrder([{ productId: tshirt, quantity: 1 }]);
    const admin = await as("admin", () => db.query("select reference from public.ie_orders"));
    expect(admin.rows).toHaveLength(1);
    const stranger = await as("stranger", () => db.query("select reference from public.ie_orders"));
    expect(stranger.rows).toHaveLength(0);
  });

  it("limite à 10 commandes par heure et par téléphone", async () => {
    const tshirt = await productId("t-shirt-coton-unisexe");
    await db.exec("update public.ie_products set stock = 100");
    for (let i = 0; i < 10; i += 1) {
      await placeOrder([{ productId: tshirt, quantity: 1 }]);
    }
    await expect(placeOrder([{ productId: tshirt, quantity: 1 }])).rejects.toThrow(/TOO_MANY_ORDERS/);
  });
});

describe("achats fournisseur (PostgreSQL)", () => {
  async function savePurchase(payload: Record<string, unknown>) {
    const res = await as("admin", () =>
      db.query<{ p: { reference: string; status: string; lines: unknown[] } }>(
        "select public.ie_save_purchase($1::jsonb) as p",
        [JSON.stringify(payload)],
      ),
    );
    return res.rows[0].p;
  }

  async function setStatus(reference: string, status: string) {
    const res = await as("admin", () =>
      db.query<{ p: { status: string } }>("select public.ie_set_purchase_status($1, $2) as p", [reference, status]),
    );
    return res.rows[0].p;
  }

  async function draft() {
    const ecouteurs = await productId("ecouteurs-sans-fil");
    return savePurchase({
      supplier: "Fournisseur Guangzhou",
      orderedOn: "2026-12-11",
      shippingUsd: 30,
      customsUsd: 20,
      otherUsd: 0,
      notes: "",
      lines: [
        { productId: ecouteurs, label: "Écouteurs", quantity: 40, unitCostUsd: 5 },
        { productId: null, label: "Échantillon montre", quantity: 2, unitCostUsd: 0 },
      ],
    });
  }

  it("s'applique deux fois sans erreur", async () => {
    await migrateAll();
  });

  it("l'admin crée un achat ; personne d'autre ne le voit ni ne l'écrit", async () => {
    const purchase = await draft();
    expect(purchase.reference).toMatch(/^ACH-\d{8}-[0-9A-F]{4}$/);
    expect(purchase.status).toBe("draft");
    expect(purchase.lines).toHaveLength(2);

    const stranger = await as("stranger", () => db.query("select reference from public.ie_purchases"));
    expect(stranger.rows).toHaveLength(0);
    await expect(
      as("stranger", () => db.query("select public.ie_save_purchase('{}'::jsonb)")),
    ).rejects.toThrow(/FORBIDDEN/);
    await expect(as("anon", () => db.query("select * from public.ie_purchases"))).rejects.toThrow(/permission denied/);
    await expect(
      as("admin", () => db.query("insert into public.ie_purchases (reference, supplier, ordered_on) values ('X', 'Fournisseur', now())")),
    ).rejects.toThrow(/permission denied/);
  });

  it("l'arrivée met le stock à jour une seule fois et trace le mouvement", async () => {
    const purchase = await draft();
    await setStatus(purchase.reference, "shipped");
    await setStatus(purchase.reference, "received");
    expect(await stockOf("ecouteurs-sans-fil")).toBe(50);
    const moves = await db.query<{ delta: number; reason: string }>(
      "select delta, reason from public.ie_stock_movements where reason = 'purchase'",
    );
    expect(moves.rows).toEqual([{ delta: 40, reason: "purchase" }]);
    await expect(setStatus(purchase.reference, "received")).rejects.toThrow(/PURCHASE_LOCKED/);
    await expect(savePurchase({ ...purchase, lines: purchase.lines })).rejects.toThrow(/PURCHASE_LOCKED/);
    expect(await stockOf("ecouteurs-sans-fil")).toBe(50);
  });

  it("ne revient pas en arrière, et une annulation ne touche pas au stock", async () => {
    const purchase = await draft();
    await setStatus(purchase.reference, "paid");
    await expect(setStatus(purchase.reference, "ordered")).rejects.toThrow(/INVALID_TRANSITION/);
    await setStatus(purchase.reference, "cancelled");
    expect(await stockOf("ecouteurs-sans-fil")).toBe(10);
  });

  it("une modification remplace les lignes", async () => {
    const purchase = await draft();
    const updated = await savePurchase({
      reference: purchase.reference,
      supplier: "Fournisseur Yiwu",
      orderedOn: "2026-12-12",
      shippingUsd: 0,
      customsUsd: 0,
      otherUsd: 0,
      notes: "Proforma reçue",
      lines: [{ productId: null, label: "Lot de sacs", quantity: 10, unitCostUsd: 3 }],
    });
    expect(updated.reference).toBe(purchase.reference);
    expect(updated.lines).toHaveLength(1);
  });
});

describe("fournisseurs, transport et douane (PostgreSQL)", () => {
  async function saveSupplier(payload: Record<string, unknown>, who: Who = "admin") {
    const res = await as(who, () =>
      db.query<{ s: { id: string; name: string; active: boolean } }>("select public.ie_save_supplier($1::jsonb) as s", [
        JSON.stringify(payload),
      ]),
    );
    return res.rows[0].s;
  }

  it("l'équipe crée et modifie une fiche fournisseur ; les autres ne la voient pas", async () => {
    const supplier = await saveSupplier({ name: "Usine Yiwu", city: "Yiwu", wechat: "yiwu-shop", products: "Sacs" });
    expect(supplier.name).toBe("Usine Yiwu");
    const renamed = await saveSupplier({ id: supplier.id, name: "Usine Yiwu Bags", active: false }, "helper");
    expect(renamed.name).toBe("Usine Yiwu Bags");
    expect(renamed.active).toBe(false);

    await expect(saveSupplier({ name: "Pirate" }, "stranger")).rejects.toThrow(/FORBIDDEN/);
    await expect(saveSupplier({ name: "Pas confirmé" }, "unconfirmed")).rejects.toThrow(/FORBIDDEN/);
    const seen = await as("stranger", () => db.query("select id from public.ie_suppliers"));
    expect(seen.rows).toHaveLength(0);
    await expect(as("anon", () => db.query("select id from public.ie_suppliers"))).rejects.toThrow(/permission denied/);
  });

  it("un achat lié à une fiche reprend son nom et garde le suivi du transport et de la douane", async () => {
    const supplier = await saveSupplier({ name: "Atelier Guangzhou" });
    const purchase = await as("admin", async () => {
      const res = await db.query<{ p: Record<string, unknown> }>("select public.ie_save_purchase($1::jsonb) as p", [
        JSON.stringify({
          supplierId: supplier.id,
          supplier: "",
          orderedOn: "2026-12-11",
          shippingUsd: 80,
          customsUsd: 45,
          transportMode: "sea",
          forwarder: "Transitaire Matadi",
          trackingNumber: "CNT-123",
          shippedOn: "2026-12-20",
          expectedOn: "2027-02-10",
          customsDeclaration: "DEC-1",
          customsAgent: "Agence en douane",
          lines: [{ productId: null, label: "Sacs", quantity: 100, unitCostUsd: 2 }],
        }),
      ]);
      return res.rows[0].p;
    });
    expect(purchase).toMatchObject({
      supplier: "Atelier Guangzhou",
      supplierId: supplier.id,
      transportMode: "sea",
      trackingNumber: "CNT-123",
      expectedOn: "2027-02-10",
      customsDeclaration: "DEC-1",
    });

    const step = (status: string) =>
      as("admin", () => db.query("select public.ie_set_purchase_status($1, $2)", [purchase.reference, status]));
    await step("shipped");
    await step("customs");
    await expect(step("shipped")).rejects.toThrow(/INVALID_TRANSITION/);
    await step("received");
  });

  it("refuse un mode de transport inconnu", async () => {
    await expect(
      as("admin", () =>
        db.query("select public.ie_save_purchase($1::jsonb)", [
          JSON.stringify({
            supplier: "Fournisseur",
            orderedOn: "2026-12-11",
            transportMode: "fusée",
            lines: [{ productId: null, label: "X", quantity: 1, unitCostUsd: 1 }],
          }),
        ]),
      ),
    ).rejects.toThrow(/check constraint/);
  });
});

describe("propriétaire et équipe (PostgreSQL)", () => {
  async function roleOf(who: Who) {
    const res = await as(who, () => db.query<{ r: string | null }>("select public.ie_admin_role() as r"));
    return res.rows[0].r;
  }

  it("exige une adresse confirmée et distingue propriétaire et administrateur", async () => {
    expect(await roleOf("admin")).toBe("owner");
    expect(await roleOf("helper")).toBe("admin");
    expect(await roleOf("unconfirmed")).toBeNull();
    expect(await roleOf("stranger")).toBeNull();
    const orders = await as("unconfirmed", () => db.query("select id from public.ie_orders"));
    expect(orders.rows).toHaveLength(0);
  });

  it("seul le propriétaire gère l'équipe et ne peut pas être retiré", async () => {
    const list = await as("admin", () =>
      db.query<{ l: { email: string; role: string; confirmed: boolean }[] }>("select public.ie_add_admin('Nouveau@Example.com') as l"),
    );
    expect(list.rows[0].l.map((a) => a.email)).toContain("nouveau@example.com");
    expect(list.rows[0].l.find((a) => a.email === "pasconfirme@example.com")?.confirmed).toBe(false);

    await expect(as("helper", () => db.query("select public.ie_add_admin('x@example.com')"))).rejects.toThrow(/FORBIDDEN/);
    await expect(as("admin", () => db.query("select public.ie_remove_admin('patron@example.com')"))).rejects.toThrow(
      /CANNOT_REMOVE_OWNER/,
    );
    await as("admin", () => db.query("select public.ie_remove_admin('nouveau@example.com')"));
    const left = await db.query("select email from public.ie_admins where email = 'nouveau@example.com'");
    expect(left.rows).toHaveLength(0);
    await expect(as("admin", () => db.query("insert into public.ie_admins (email) values ('y@example.com')"))).rejects.toThrow(
      /permission denied/,
    );
  });

  it("seul le propriétaire active le paiement en ligne", async () => {
    await expect(
      as("helper", () => db.query("update public.ie_settings set online_payment = true, payment_gateway = 'pawapay'")),
    ).rejects.toThrow(/OWNER_ONLY/);
    await expect(as("admin", () => db.query("update public.ie_settings set online_payment = true"))).rejects.toThrow(
      /GATEWAY_REQUIRED/,
    );
    await as("admin", () => db.query("update public.ie_settings set online_payment = true, payment_gateway = 'pawapay'"));
    // Un administrateur peut toujours changer le reste des réglages.
    await as("helper", () => db.query("update public.ie_settings set contact_phone = '0810000000'"));
  });
});

describe("paiement mobile money en ligne (PostgreSQL)", () => {
  type PaymentJson = { paymentId: string; amount: string; currency: string; status: string; orderStatus: string };

  async function realOrder(method = "mpesa") {
    await db.exec("update public.ie_settings set demo_mode = false");
    await db.exec("update public.ie_products set demo = false");
    const ecouteurs = await productId("ecouteurs-sans-fil");
    return placeOrder([{ productId: ecouteurs, quantity: 2 }], method);
  }

  async function enable(gateway = "pawapay") {
    await db.exec(`update public.ie_settings set online_payment = true, payment_gateway = '${gateway}'`);
  }

  async function start(reference: string, phone = customer.phone, operator = "mpesa", currency = "USD") {
    const res = await as("service", () =>
      db.query<{ p: PaymentJson }>("select public.ie_start_gateway_payment($1, $2, $3, $4, $5) as p", [
        reference,
        phone,
        operator,
        currency,
        "0812345678",
      ]),
    );
    return res.rows[0].p;
  }

  async function recordAs(id: string, status: string, amount?: string, currency?: string) {
    const res = await as("service", () =>
      db.query<{ p: PaymentJson }>("select public.ie_record_gateway_payment($1, $2, $3, $4, 'TX-1') as p", [
        id,
        status,
        amount ?? null,
        currency ?? null,
      ]),
    );
    return res.rows[0].p;
  }

  it("reste coupé tant que le propriétaire ne l'active pas", async () => {
    const order = await realOrder();
    await expect(start(order.reference)).rejects.toThrow(/ONLINE_PAYMENT_DISABLED/);
  });

  it("prend le montant de la commande et ne marque payé qu'après confirmation exacte", async () => {
    const order = await realOrder();
    await enable();
    const payment = await start(order.reference);
    expect(payment.amount).toBe(Number(order.totals.usd).toFixed(2));
    expect(payment.currency).toBe("USD");
    expect(payment.status).toBe("initiated");

    await expect(start(order.reference)).rejects.toThrow(/PAYMENT_IN_PROGRESS/);

    const pending = await recordAs(payment.paymentId, "processing");
    expect(pending.orderStatus).toBe("pending_payment");

    const done = await recordAs(payment.paymentId, "completed", payment.amount, "USD");
    expect(done.status).toBe("completed");
    expect(done.orderStatus).toBe("paid");

    // Un statut final ne bouge plus.
    const again = await recordAs(payment.paymentId, "failed");
    expect(again.status).toBe("completed");
  });

  it("met en vérification un montant ou une devise qui ne correspond pas", async () => {
    const order = await realOrder();
    await enable();
    const payment = await start(order.reference, customer.phone, "orange", "CDF");
    expect(payment.amount).toBe(String(order.totals.cdf));
    const odd = await recordAs(payment.paymentId, "completed", "1000", "CDF");
    expect(odd.status).toBe("review");
    expect(odd.orderStatus).toBe("pending_payment");
  });

  it("refuse une commande de démonstration, un mauvais téléphone et Afrimoney via pawaPay", async () => {
    const tshirt = await productId("t-shirt-coton-unisexe");
    const demo = await placeOrder([{ productId: tshirt, quantity: 1 }], "mpesa");
    await enable();
    await expect(start(demo.reference)).rejects.toThrow(/DEMO_ORDER/);

    const order = await realOrder("afrimoney");
    await expect(start(order.reference, "0999999999")).rejects.toThrow(/NOT_FOUND/);
    await expect(start(order.reference, customer.phone, "afrimoney")).rejects.toThrow(/OPERATOR_UNSUPPORTED/);
    await enable("flexpay");
    const viaFlexpay = await start(order.reference, customer.phone, "afrimoney");
    expect(viaFlexpay.status).toBe("initiated");
  });

  it("n'est accessible ni aux visiteurs ni à l'équipe", async () => {
    const order = await realOrder();
    await enable();
    await expect(
      as("anon", () => db.query("select public.ie_start_gateway_payment($1, $2, 'mpesa', 'USD', '0812345678')", [order.reference, customer.phone])),
    ).rejects.toThrow(/permission denied/);
    await expect(
      as("admin", () => db.query("select public.ie_record_gateway_payment(gen_random_uuid(), 'completed')")),
    ).rejects.toThrow(/permission denied/);
    await expect(as("anon", () => db.query("select * from public.ie_payments"))).rejects.toThrow(/permission denied/);
  });
});

describe("vitrine et échanges fournisseurs (PostgreSQL)", () => {
  async function addSlide(fields: Record<string, unknown>, who: Who = "admin") {
    return as(who, async () => {
      const keys = Object.keys(fields);
      const placeholders = keys.map((_, i) => `$${i + 1}`).join(", ");
      const res = await db.query<{ id: string }>(
        `insert into public.ie_promo_slides (${keys.join(", ")}) values (${placeholders}) returning id`,
        Object.values(fields),
      );
      return res.rows[0].id;
    });
  }

  async function supplierFor(name: string) {
    return as("admin", async () => {
      const res = await db.query<{ s: { id: string } }>("select public.ie_save_supplier($1::jsonb) as s", [
        JSON.stringify({ name, phone: "+86 138 0000 0000" }),
      ]);
      return res.rows[0].s.id;
    });
  }

  it("l'équipe gère les affiches ; le visiteur ne voit que les affiches actives", async () => {
    const product = await productId("ecouteurs-sans-fil");
    const shown = await addSlide({ title: "Écouteurs", product_id: product, position: 0 });
    await addSlide({ title: "Bientôt", image_url: "https://example.com/a.jpg", position: 1, active: false }, "helper");

    const visitor = await as("anon", () => db.query<{ id: string }>("select id from public.ie_promo_slides"));
    expect(visitor.rows.map((r) => r.id)).toEqual([shown]);
    const team = await as("admin", () => db.query("select id from public.ie_promo_slides"));
    expect(team.rows).toHaveLength(2);

    await as("admin", () => db.query("update public.ie_promo_slides set position = 5 where id = $1", [shown]));
    await as("admin", () => db.query("delete from public.ie_promo_slides where id = $1", [shown]));
    const left = await as("admin", () => db.query("select id from public.ie_promo_slides"));
    expect(left.rows).toHaveLength(1);
  });

  it("refuse les affiches aux visiteurs, aux inconnus et aux adresses non confirmées", async () => {
    const pirate = { title: "Pirate", image_url: "https://example.com/x.jpg" };
    await expect(addSlide(pirate, "anon")).rejects.toThrow(/permission denied/);
    await expect(addSlide(pirate, "stranger")).rejects.toThrow(/row-level security/);
    await expect(addSlide(pirate, "unconfirmed")).rejects.toThrow(/row-level security/);
    const id = await addSlide({ title: "Vraie affiche", image_url: "https://example.com/v.jpg" });
    const removed = await as("stranger", () =>
      db.query<{ id: string }>("delete from public.ie_promo_slides where id = $1 returning id", [id]),
    );
    expect(removed.rows).toHaveLength(0);
  });

  it("garde le journal des échanges : auteur imposé, lecture réservée à l'équipe, sans suppression", async () => {
    const supplier = await supplierFor("Usine Shenzhen");
    const note = await as("helper", async () => {
      const res = await db.query<{ created_by: string }>(
        "insert into public.ie_supplier_messages (supplier_id, direction, channel, body) values ($1, 'out', 'whatsapp', 'Prix pour 200 sacs ?') returning created_by",
        [supplier],
      );
      return res.rows[0];
    });
    expect(note.created_by).toBe(USERS.helper.email);

    await expect(
      as("helper", () =>
        db.query(
          "insert into public.ie_supplier_messages (supplier_id, direction, channel, body, created_by) values ($1, 'in', 'whatsapp', 'x', 'faux@example.com')",
          [supplier],
        ),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      as("stranger", () =>
        db.query(
          "insert into public.ie_supplier_messages (supplier_id, direction, channel, body) values ($1, 'in', 'other', 'x')",
          [supplier],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(as("anon", () => db.query("select * from public.ie_supplier_messages"))).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      as("admin", () => db.query("delete from public.ie_supplier_messages where supplier_id = $1", [supplier])),
    ).rejects.toThrow(/permission denied/);
    const seen = await as("stranger", () => db.query("select id from public.ie_supplier_messages"));
    expect(seen.rows).toHaveLength(0);
  });

  it("se rejoue sans erreur", async () => {
    await migrateAll();
    const res = await as("anon", () => db.query("select id from public.ie_promo_slides"));
    expect(res.rows).toHaveLength(0);
  });
});

describe("numéros de réception réservés au propriétaire (audit C1)", () => {
  it("seul le propriétaire change les numéros ; le reste reste ouvert aux administrateurs", async () => {
    for (const colonne of ["mpesa_number", "airtel_number", "orange_number", "afrimoney_number"]) {
      await expect(
        as("helper", () => db.query(`update public.ie_settings set ${colonne} = '0899999999'`)),
      ).rejects.toThrow(/OWNER_ONLY/);
    }
    await as("admin", () => db.query("update public.ie_settings set mpesa_number = '0810000002'"));
    await as("helper", () => db.query("update public.ie_settings set contact_phone = '0810000003'"));
    const r = await db.query<{ mpesa_number: string; contact_phone: string }>(
      "select mpesa_number, contact_phone from public.ie_settings",
    );
    expect(r.rows[0]).toEqual({ mpesa_number: "0810000002", contact_phone: "0810000003" });
  });
});

describe("libération du stock des commandes non payées (audit I1)", () => {
  async function age(reference: string, hours: number) {
    await db.query("update public.ie_orders set created_at = now() - make_interval(hours => $2) where reference = $1", [
      reference,
      hours,
    ]);
  }
  async function statusOf(reference: string) {
    const r = await db.query<{ status: string; admin_note: string | null }>(
      "select status, admin_note from public.ie_orders where reference = $1",
      [reference],
    );
    return r.rows[0];
  }
  async function release() {
    return as("anon", async () => {
      const r = await db.query<{ n: number }>("select public.ie_release_expired_orders() as n");
      return r.rows[0].n;
    });
  }

  it("annule une commande mobile money non payée après 24 h et remet le stock une seule fois", async () => {
    const sac = await productId("sac-a-dos-urbain");
    const order = await placeOrder([{ productId: sac, quantity: 3 }], "mpesa");
    expect(await stockOf("sac-a-dos-urbain")).toBe(7);

    await age(order.reference, 23);
    expect(await release()).toBe(0);
    expect((await statusOf(order.reference)).status).toBe("pending_payment");

    await age(order.reference, 25);
    expect(await release()).toBe(1);
    const after = await statusOf(order.reference);
    expect(after.status).toBe("cancelled");
    expect(after.admin_note).toMatch(/non payée après 24 h/);
    expect(await stockOf("sac-a-dos-urbain")).toBe(10);

    expect(await release()).toBe(0);
    expect(await stockOf("sac-a-dos-urbain")).toBe(10);
    const moves = await db.query<{ created_by: string }>(
      "select created_by from public.ie_stock_movements where reason = 'cancel'",
    );
    expect(moves.rows).toEqual([{ created_by: "automatique" }]);
  });

  it("ne touche ni le paiement à la livraison, ni un paiement déclaré, ni un paiement en ligne en cours", async () => {
    const sac = await productId("sac-a-dos-urbain");
    const cash = await placeOrder([{ productId: sac, quantity: 1 }], "cash");
    const declared = await placeOrder([{ productId: sac, quantity: 1 }], "airtel");
    await as("anon", () => db.query("select public.ie_declare_payment($1, $2)", [declared.reference, customer.phone]));
    const online = await placeOrder([{ productId: sac, quantity: 1 }], "orange");
    await db.query(
      `insert into public.ie_payments (order_id, gateway, operator, payer_phone, amount, currency)
       select id, 'pawapay', 'orange', '0810000001', 10, 'USD' from public.ie_orders where reference = $1`,
      [online.reference],
    );
    for (const o of [cash, declared, online]) await age(o.reference, 72);

    expect(await release()).toBe(0);
    expect((await statusOf(cash.reference)).status).toBe("pending_payment");
    expect((await statusOf(declared.reference)).status).toBe("awaiting_confirmation");
    expect((await statusOf(online.reference)).status).toBe("pending_payment");
    expect(await stockOf("sac-a-dos-urbain")).toBe(7);
  });

  it("suit le délai réglé par l'équipe, entre 1 et 168 heures", async () => {
    await as("helper", () => db.query("update public.ie_settings set unpaid_release_hours = 6"));
    const sac = await productId("sac-a-dos-urbain");
    const order = await placeOrder([{ productId: sac, quantity: 1 }], "afrimoney");
    await age(order.reference, 7);
    expect(await release()).toBe(1);
    expect((await statusOf(order.reference)).admin_note).toMatch(/après 6 h/);
    await expect(
      as("helper", () => db.query("update public.ie_settings set unpaid_release_hours = 0")),
    ).rejects.toThrow(/unpaid_release_hours/);
  });
});

describe("chat client ↔ boutique (PostgreSQL)", () => {
  type Opened = { token: string; thread: { id: string; shopUnread: number }; messages: { sender: string }[] };

  async function open(phone = "+243 810 000 009", body = "Bonjour, avez-vous des sacs ?") {
    return as("anon", async () => {
      const res = await db.query<{ o: Opened }>("select public.ie_chat_open($1, $2, $3) as o", ["Mado", phone, body]);
      return res.rows[0].o;
    });
  }

  it("le client ouvre une discussion et seul son jeton permet de la relire", async () => {
    const opened = await open();
    expect(opened.token).toMatch(/^[a-f0-9]{64}$/);
    expect(opened.thread.shopUnread).toBe(1);
    expect(opened.messages.map((m) => m.sender)).toEqual(["customer"]);

    const stored = await db.query<{ token_hash: string }>("select token_hash from public.ie_chat_threads");
    expect(stored.rows[0].token_hash).not.toBe(opened.token);

    const mine = await as("anon", () =>
      db.query<{ c: Opened | null }>("select public.ie_chat_customer($1) as c", [opened.token]),
    );
    expect(mine.rows[0].c?.thread.id).toBe(opened.thread.id);
    const other = await as("anon", () =>
      db.query<{ c: Opened | null }>("select public.ie_chat_customer($1) as c", ["0".repeat(64)]),
    );
    expect(other.rows[0].c).toBeNull();
    await expect(
      as("anon", () => db.query("select public.ie_chat_customer_send($1, 'Salut')", ["0".repeat(64)])),
    ).rejects.toThrow(/NOT_FOUND/);
  });

  it("les visiteurs et les inconnus n’ont aucun accès direct aux tables", async () => {
    await open();
    await expect(as("anon", () => db.query("select * from public.ie_chat_messages"))).rejects.toThrow(
      /permission denied/,
    );
    await expect(as("anon", () => db.query("select id from public.ie_chat_threads"))).rejects.toThrow(
      /permission denied/,
    );
    const stranger = await as("stranger", () => db.query("select id from public.ie_chat_threads"));
    expect(stranger.rows).toHaveLength(0);
    await expect(as("admin", () => db.query("select token_hash from public.ie_chat_threads"))).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      as("authenticated" as never, () =>
        db.query("insert into public.ie_chat_messages (thread_id, sender, body) values (gen_random_uuid(), 'shop', 'x')"),
      ),
    ).rejects.toThrow();
  });

  it("l’équipe lit, répond et le client voit la réponse ; les autres ne peuvent pas répondre", async () => {
    const opened = await open();
    const team = await as("helper", () =>
      db.query<{ id: string; shop_unread: number }>("select id, shop_unread from public.ie_chat_threads"),
    );
    expect(team.rows).toEqual([{ id: opened.thread.id, shop_unread: 1 }]);

    await as("helper", () => db.query("select public.ie_chat_mark_read($1)", [opened.thread.id]));
    await as("helper", () => db.query("select public.ie_chat_reply($1, $2)", [opened.thread.id, "Oui, en noir."]));
    const authored = await db.query<{ author: string }>(
      "select author from public.ie_chat_messages where sender = 'shop'",
    );
    expect(authored.rows[0].author).toBe(USERS.helper.email);

    const view = await as("anon", () =>
      db.query<{ c: { thread: { customerUnread: number }; messages: { sender: string; body: string }[] } }>(
        "select public.ie_chat_customer($1) as c",
        [opened.token],
      ),
    );
    expect(view.rows[0].c.messages.at(-1)).toMatchObject({ sender: "shop", body: "Oui, en noir." });
    expect(view.rows[0].c.thread.customerUnread).toBe(0);

    for (const who of ["anon", "stranger", "unconfirmed"] as const) {
      await expect(
        as(who, () => db.query("select public.ie_chat_reply($1, 'pirate')", [opened.thread.id])),
      ).rejects.toThrow(who === "anon" ? /permission denied/ : /FORBIDDEN/);
    }
  });

  it("limite les abus : 3 discussions par numéro et par heure, 20 messages par 10 minutes", async () => {
    await open("0810000077");
    await open("+243 810 000 077");
    const third = await open("810000077");
    await expect(open("0810000077")).rejects.toThrow(/TOO_MANY_MESSAGES/);
    await expect(open("0810000078", " ")).rejects.toThrow(/INVALID_MESSAGE/);

    // Le premier message compte : 19 de plus atteignent la limite de 20.
    for (let i = 0; i < 19; i += 1) {
      await as("anon", () => db.query("select public.ie_chat_customer_send($1, $2)", [third.token, `m${i}`]));
    }
    await expect(
      as("anon", () => db.query("select public.ie_chat_customer_send($1, 'encore')", [third.token])),
    ).rejects.toThrow(/TOO_MANY_MESSAGES/);
  });

  it("la migration du chat se rejoue sans erreur", async () => {
    await db.exec(CHAT);
    const res = await db.query<{ n: number }>("select count(*)::int as n from public.ie_chat_threads");
    expect(res.rows[0].n).toBe(0);
  });
});

describe("suivi du colis sur une carte (PostgreSQL)", () => {
  type Started = { token: string; delivery: { status: string } };
  type Tracked = { status: string; courierName: string; position: { lat: number; lng: number } | null } | null;

  async function start(reference: string, who: "admin" | "helper" = "helper") {
    return as(who, async () => {
      const r = await db.query<{ s: Started }>("select public.ie_delivery_start($1, 'Jojo') as s", [reference]);
      return r.rows[0].s;
    });
  }
  async function track(reference: string, phone = customer.phone) {
    return as("anon", async () => {
      const r = await db.query<{ t: Tracked }>("select public.ie_track_delivery($1, $2) as t", [reference, phone]);
      return r.rows[0].t;
    });
  }
  async function ping(token: string, lat = -4.3217, lng = 15.3125) {
    return as("anon", () => db.query("select public.ie_courier_ping($1, $2, $3, 12)", [token, lat, lng]));
  }

  it("le livreur partage sa position, le client la voit avec sa référence et son téléphone seulement", async () => {
    const sac = await productId("sac-a-dos-urbain");
    const order = await placeOrder([{ productId: sac, quantity: 1 }], "cash");
    const started = await start(order.reference);
    expect(started.token).toMatch(/^[a-f0-9]{64}$/);
    const stored = await db.query<{ token_hash: string }>("select token_hash from public.ie_deliveries");
    expect(stored.rows[0].token_hash).not.toBe(started.token);
    const status = await db.query<{ status: string }>("select status from public.ie_orders where reference = $1", [
      order.reference,
    ]);
    expect(status.rows[0].status).toBe("shipped");

    expect((await track(order.reference))?.position).toBeNull();
    await ping(started.token);
    const seen = await track(order.reference);
    expect(seen).toMatchObject({ status: "active", courierName: "Jojo", position: { lat: -4.3217, lng: 15.3125 } });
    expect(await track(order.reference, "+243 899 999 999")).toBeNull();

    const view = await as("anon", () =>
      db.query<{ v: { reference: string; address: string } }>("select public.ie_courier_view($1) as v", [
        started.token,
      ]),
    );
    expect(view.rows[0].v.reference).toBe(order.reference);
    const wrong = await as("anon", () =>
      db.query<{ v: unknown }>("select public.ie_courier_view($1) as v", ["0".repeat(64)]),
    );
    expect(wrong.rows[0].v).toBeNull();
  });

  it("à la remise du colis, la commande est livrée et la position effacée", async () => {
    const sac = await productId("sac-a-dos-urbain");
    const order = await placeOrder([{ productId: sac, quantity: 1 }], "cash");
    const started = await start(order.reference);
    await ping(started.token);
    await as("anon", () => db.query("select public.ie_courier_finish($1)", [started.token]));
    const after = await track(order.reference);
    expect(after).toMatchObject({ status: "done", position: null });
    const raw = await db.query<{ last_lat: number | null }>("select last_lat from public.ie_deliveries");
    expect(raw.rows[0].last_lat).toBeNull();
    const status = await db.query<{ status: string }>("select status from public.ie_orders where reference = $1", [
      order.reference,
    ]);
    expect(status.rows[0].status).toBe("delivered");
    await expect(ping(started.token)).rejects.toThrow(/NOT_FOUND/);
  });

  it("refuse les inconnus, une commande mobile money non payée et une position impossible", async () => {
    const sac = await productId("sac-a-dos-urbain");
    const unpaid = await placeOrder([{ productId: sac, quantity: 1 }], "mpesa");
    await expect(start(unpaid.reference)).rejects.toThrow(/ORDER_NOT_PAID/);
    for (const who of ["stranger", "unconfirmed"] as const) {
      await expect(
        as(who, () => db.query("select public.ie_delivery_start($1, 'Jojo')", [unpaid.reference])),
      ).rejects.toThrow(/FORBIDDEN/);
    }
    await expect(
      as("anon", () => db.query("select public.ie_delivery_start($1, 'Jojo')", [unpaid.reference])),
    ).rejects.toThrow(/permission denied/);
    await expect(as("anon", () => db.query("select * from public.ie_deliveries"))).rejects.toThrow(
      /permission denied/,
    );

    const cash = await placeOrder([{ productId: sac, quantity: 1 }], "cash");
    const started = await start(cash.reference);
    await expect(ping(started.token, 120, 15)).rejects.toThrow(/INVALID_POSITION/);
    await expect(as("admin", () => db.query("select token_hash from public.ie_deliveries"))).rejects.toThrow(
      /permission denied/,
    );
  });

  it("l'équipe peut relancer un lien (l'ancien ne marche plus) ou arrêter le suivi", async () => {
    const sac = await productId("sac-a-dos-urbain");
    const order = await placeOrder([{ productId: sac, quantity: 1 }], "cash");
    const first = await start(order.reference);
    const second = await start(order.reference);
    await expect(ping(first.token)).rejects.toThrow(/NOT_FOUND/);
    await ping(second.token);
    await as("helper", () => db.query("select public.ie_delivery_stop($1)", [order.reference]));
    expect(await track(order.reference)).toMatchObject({ status: "stopped", position: null });
  });

  it("la migration du suivi se rejoue sans erreur", async () => {
    await db.exec(LIVRAISON);
    const r = await db.query<{ n: number }>("select count(*)::int as n from public.ie_deliveries");
    expect(r.rows[0].n).toBe(0);
  });
});

describe("double authentification de l'administration (PostgreSQL)", () => {
  async function isAdminWith(aal: "aal1" | "aal2"): Promise<boolean> {
    const claims = { sub: USERS.owner.sub, email: USERS.owner.email, role: "authenticated", aal };
    await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify(claims)}', false)`);
    await db.exec("set role authenticated");
    try {
      const res = await db.query<{ ok: boolean }>("select public.ie_is_admin() as ok");
      return res.rows[0].ok;
    } finally {
      await db.exec("reset role");
    }
  }

  it("ne change rien tant que le membre n'a pas activé de code", async () => {
    expect(await isAdminWith("aal1")).toBe(true);
  });

  it("exige le code une fois activé : un mot de passe seul ne suffit plus", async () => {
    await db.exec(
      `insert into auth.mfa_factors (id, user_id, factor_type, status) values (gen_random_uuid(), '${USERS.owner.sub}', 'totp', 'verified')`,
    );
    expect(await isAdminWith("aal1")).toBe(false);
    expect(await isAdminWith("aal2")).toBe(true);
  });

  it("ignore un code commencé mais jamais vérifié", async () => {
    await db.exec(
      `insert into auth.mfa_factors (id, user_id, factor_type, status) values (gen_random_uuid(), '${USERS.owner.sub}', 'totp', 'unverified')`,
    );
    expect(await isAdminWith("aal1")).toBe(true);
  });
});

describe("variantes de produit : taille et couleur (PostgreSQL)", () => {
  async function addVariant(slug: string, label: string, stock: number, extra: { size?: string; color?: string } = {}) {
    const product = await productId(slug);
    const variant = await as("admin", async () => {
      const res = await db.query<{ v: { id: string } }>(
        "select public.ie_save_variant($1, null, $2, $3, $4) as v",
        [product, label, extra.size ?? null, extra.color ?? null],
      );
      return res.rows[0].v;
    });
    if (stock) {
      await as("admin", () => db.query("select public.ie_adjust_variant_stock($1, $2, 'restock')", [variant.id, stock]));
    }
    return variant.id;
  }

  async function variantStock(id: string): Promise<number> {
    const res = await db.query<{ stock: number }>("select stock from public.ie_product_variants where id = $1", [id]);
    return res.rows[0].stock;
  }

  it("le stock du produit devient la somme de ses variantes", async () => {
    const m = await addVariant("t-shirt-coton-unisexe", "M · Noir", 3, { size: "M", color: "Noir" });
    await addVariant("t-shirt-coton-unisexe", "L · Blanc", 2);
    expect(await stockOf("t-shirt-coton-unisexe")).toBe(5);
    expect(await variantStock(m)).toBe(3);
  });

  it("une commande exige la variante, décrémente son stock et garde son nom sur la ligne", async () => {
    const m = await addVariant("t-shirt-coton-unisexe", "M · Noir", 3);
    await addVariant("t-shirt-coton-unisexe", "L · Blanc", 2);
    const id = await productId("t-shirt-coton-unisexe");

    await expect(placeOrder([{ productId: id, quantity: 1 }])).rejects.toThrow(/VARIANT_REQUIRED/);
    await expect(placeOrder([{ productId: id, quantity: 4, variantId: m }])).rejects.toThrow(/OUT_OF_STOCK:T-shirt coton unisexe — M · Noir/);

    const order = await placeOrder([{ productId: id, quantity: 2, variantId: m }]);
    expect(order.items[0].name).toBe("T-shirt coton unisexe — M · Noir");
    expect(await variantStock(m)).toBe(1);
    expect(await stockOf("t-shirt-coton-unisexe")).toBe(3);
  });

  it("refuse une variante d'un autre produit ou désactivée", async () => {
    const autre = await addVariant("robe-ete-legere", "S", 5);
    const m = await addVariant("t-shirt-coton-unisexe", "M", 5);
    const id = await productId("t-shirt-coton-unisexe");
    await expect(placeOrder([{ productId: id, quantity: 1, variantId: autre }])).rejects.toThrow(/VARIANT_REQUIRED/);
    await as("admin", () => db.query("select public.ie_save_variant($1, $2, 'M', null, null, 0, false)", [id, m]));
    await addVariant("t-shirt-coton-unisexe", "L", 1);
    await expect(placeOrder([{ productId: id, quantity: 1, variantId: m }])).rejects.toThrow(/VARIANT_REQUIRED/);
  });

  it("une annulation remet le stock de chaque variante une seule fois, même avec deux variantes du même produit", async () => {
    const m = await addVariant("t-shirt-coton-unisexe", "M", 4);
    const l = await addVariant("t-shirt-coton-unisexe", "L", 4);
    const id = await productId("t-shirt-coton-unisexe");
    const order = await placeOrder([
      { productId: id, quantity: 1, variantId: m },
      { productId: id, quantity: 2, variantId: l },
    ]);
    expect(await stockOf("t-shirt-coton-unisexe")).toBe(5);

    await as("admin", () => db.query("select public.ie_set_order_status($1, 'cancelled')", [order.reference]));
    await as("admin", () => db.query("select public.ie_set_order_status($1, 'cancelled')", [order.reference]));
    expect(await variantStock(m)).toBe(4);
    expect(await variantStock(l)).toBe(4);
    expect(await stockOf("t-shirt-coton-unisexe")).toBe(8);
  });

  it("l'annulation automatique d'une commande non payée remet aussi les variantes", async () => {
    const m = await addVariant("t-shirt-coton-unisexe", "M", 3);
    const id = await productId("t-shirt-coton-unisexe");
    const order = await placeOrder([{ productId: id, quantity: 2, variantId: m }], "mpesa");
    await db.query("update public.ie_orders set created_at = now() - interval '25 hours' where reference = $1", [order.reference]);
    await db.query("select public.ie_release_expired_orders()");
    expect(await variantStock(m)).toBe(3);
    expect(await stockOf("t-shirt-coton-unisexe")).toBe(3);
  });

  it("le stock d'un produit à variantes ne se règle que par variante, et reste positif", async () => {
    const m = await addVariant("t-shirt-coton-unisexe", "M", 2);
    const id = await productId("t-shirt-coton-unisexe");
    await expect(as("admin", () => db.query("select public.ie_adjust_stock($1, 5, 'restock')", [id]))).rejects.toThrow(/USE_VARIANT_STOCK/);
    await expect(as("admin", () => db.query("select public.ie_adjust_variant_stock($1, -3, 'correction')", [m]))).rejects.toThrow(/NEGATIVE_STOCK/);
    const moves = await db.query<{ n: number }>("select count(*)::int as n from public.ie_stock_movements where variant_id = $1", [m]);
    expect(moves.rows[0].n).toBe(1);
  });

  it("un produit sans variante se commande comme avant", async () => {
    const id = await productId("sac-a-dos-urbain");
    await placeOrder([{ productId: id, quantity: 2 }]);
    expect(await stockOf("sac-a-dos-urbain")).toBe(8);
  });

  it("le visiteur lit les variantes actives mais n'écrit rien ; l'équipe seule les gère", async () => {
    const m = await addVariant("t-shirt-coton-unisexe", "M", 1);
    const id = await productId("t-shirt-coton-unisexe");
    await as("admin", () => db.query("select public.ie_save_variant($1, null, 'XL', null, null, 0, false)", [id]));
    const seen = await as("anon", () => db.query<{ label: string }>("select label from public.ie_product_variants order by label"));
    expect(seen.rows.map((r) => r.label)).toEqual(["M"]);
    await expect(as("anon", () => db.query("update public.ie_product_variants set stock = 99 where id = $1", [m]))).rejects.toThrow();
    await expect(as("anon", () => db.query("select public.ie_save_variant($1, null, 'Pirate')", [id]))).rejects.toThrow();
    await expect(as("stranger", () => db.query("select public.ie_adjust_variant_stock($1, 5, 'restock')", [m]))).rejects.toThrow(/FORBIDDEN/);
    await expect(as("admin", () => db.query("select public.ie_save_variant($1, null, 'm')", [id]))).rejects.toThrow(/DUPLICATE_VARIANT/);
  });

  it("la migration des variantes se rejoue sans erreur", async () => {
    await addVariant("t-shirt-coton-unisexe", "M", 2);
    await db.exec(VARIANTES);
    expect(await stockOf("t-shirt-coton-unisexe")).toBe(2);
  });
});

describe("comptes clients par code (PostgreSQL)", () => {
  async function issue(phone: string): Promise<string> {
    return as("service", async () => {
      const res = await db.query<{ code: string }>("select public.ie_customer_issue_code($1) as code", [phone]);
      return res.rows[0].code;
    });
  }

  async function verify(phone: string, code: string) {
    return as("anon", async () => {
      const res = await db.query<{ r: { token?: string; error?: string; attemptsLeft?: number } }>(
        "select public.ie_customer_verify_code($1, $2) as r",
        [phone, code],
      );
      return res.rows[0].r;
    });
  }

  async function account(token: string) {
    return as("anon", async () => {
      const res = await db.query<{ a: { phoneKey: string; orders: OrderJson[]; addresses: { id: string; label: string }[] } }>(
        "select public.ie_customer_account($1) as a",
        [token],
      );
      return res.rows[0].a;
    });
  }

  it("un visiteur ne peut jamais obtenir un code depuis le navigateur", async () => {
    await expect(as("anon", () => db.query("select public.ie_customer_issue_code('+243 810 000 001')"))).rejects.toThrow();
    await expect(as("admin", () => db.query("select public.ie_customer_issue_code('+243 810 000 001')"))).rejects.toThrow();
    await expect(as("anon", () => db.query("select * from public.ie_customer_codes"))).rejects.toThrow();
    await expect(as("anon", () => db.query("select * from public.ie_customer_addresses"))).rejects.toThrow();
  });

  it("le bon code ouvre une session qui retrouve toutes les commandes du numéro, quel que soit le format", async () => {
    const id = await productId("sac-a-dos-urbain");
    await placeOrder([{ productId: id, quantity: 1 }]);
    await placeOrder([{ productId: id, quantity: 1 }], "cash", { ...customer, phone: "0810000001" });
    await placeOrder([{ productId: id, quantity: 1 }], "cash", { ...customer, phone: "+243 899 999 999" });

    const code = await issue("+243810000001");
    expect(code).toMatch(/^\d{6}$/);
    const session = await verify("0810 000 001", code);
    expect(session.token?.length).toBe(64);
    const mine = await account(session.token!);
    expect(mine.orders).toHaveLength(2);
    expect(mine.phoneKey).toBe("810000001");

    const stored = await db.query<{ n: number }>(
      "select count(*)::int as n from public.ie_customer_sessions where token_hash = $1",
      [session.token],
    );
    expect(stored.rows[0].n).toBe(0);
  });

  it("un code se sert une seule fois, expire et se bloque après 5 erreurs", async () => {
    const code = await issue("+243 810 000 001");
    const wrong = code === "000000" ? "111111" : "000000";
    expect(await verify("+243 810 000 001", wrong)).toEqual({ error: "INVALID_CODE", attemptsLeft: 4 });
    for (let i = 0; i < 4; i += 1) await verify("+243 810 000 001", wrong);
    await expect(verify("+243 810 000 001", code)).rejects.toThrow(/CODE_LOCKED/);

    const second = await issue("+243 810 000 001");
    expect((await verify("+243 810 000 001", second)).token).toBeTruthy();
    await expect(verify("+243 810 000 001", second)).rejects.toThrow(/CODE_EXPIRED/);

    const late = await issue("+243 810 000 001");
    await db.query("update public.ie_customer_codes set expires_at = now() - interval '1 second'");
    await expect(verify("+243 810 000 001", late)).rejects.toThrow(/CODE_EXPIRED/);
  });

  it("limite à 3 codes par numéro et par heure", async () => {
    await issue("+243 820 000 009");
    await issue("+243 820 000 009");
    await issue("+243 820 000 009");
    await expect(issue("+243 820 000 009")).rejects.toThrow(/TOO_MANY_CODES/);
  });

  it("le client gère ses adresses (5 au plus) ; personne d'autre ne les voit", async () => {
    const mineToken = (await verify("+243 810 000 001", await issue("+243 810 000 001"))).token!;
    const otherToken = (await verify("+243 899 999 999", await issue("+243 899 999 999"))).token!;
    const saved = await as("anon", async () => {
      const res = await db.query<{ a: { id: string; label: string } }>(
        "select public.ie_customer_save_address($1, null, 'Maison', 'Limete', 'Avenue des Poids lourds 5') as a",
        [mineToken],
      );
      return res.rows[0].a;
    });
    expect(saved.label).toBe("Maison");
    await expect(
      as("anon", () => db.query("select public.ie_customer_save_address($1, null, 'Bureau', 'Paris', 'Rue de test 1')", [mineToken])),
    ).rejects.toThrow(/UNKNOWN_COMMUNE/);
    expect((await account(mineToken)).addresses.map((a) => a.label)).toEqual(["Maison"]);
    expect((await account(otherToken)).addresses).toEqual([]);

    await as("anon", () => db.query("select public.ie_customer_delete_address($1, $2)", [otherToken, saved.id]));
    expect((await account(mineToken)).addresses).toHaveLength(1);
    for (let i = 0; i < 4; i += 1) {
      await as("anon", () => db.query("select public.ie_customer_save_address($1, null, $2, 'Gombe', 'Boulevard du 30 juin 1')", [mineToken, `A${i}`]));
    }
    await expect(
      as("anon", () => db.query("select public.ie_customer_save_address($1, null, 'Trop', 'Gombe', 'Boulevard du 30 juin 2')", [mineToken])),
    ).rejects.toThrow(/TOO_MANY_ADDRESSES/);
  });

  it("refuse un jeton faux ou expiré, et la déconnexion ferme la session", async () => {
    await expect(account("x".repeat(64))).rejects.toThrow(/SESSION_EXPIRED/);
    const token = (await verify("+243 810 000 001", await issue("+243 810 000 001"))).token!;
    await as("anon", () => db.query("select public.ie_customer_sign_out($1)", [token]));
    await expect(account(token)).rejects.toThrow(/SESSION_EXPIRED/);
  });

  it("la migration des comptes se rejoue sans erreur", async () => {
    await db.exec(COMPTES);
    await db.exec(EMAILS);
    const res = await db.query<{ ok: boolean }>("select has_function_privilege('anon', 'public.ie_customer_issue_code(text)', 'execute') as ok");
    expect(res.rows[0].ok).toBe(false);
  });
});

describe("journal des actions (PostgreSQL)", () => {
  type Entry = { actor: string; action: string; entity: string; entity_id: string; changes: Record<string, { avant: string | null; apres: string | null }> };

  async function journal(): Promise<Entry[]> {
    const res = await db.query<Entry>("select actor, action, entity, entity_id, changes from public.ie_audit_log order by id");
    return res.rows;
  }

  it("note qui a changé un prix, avec l'avant et l'après", async () => {
    const id = await productId("sac-a-dos-urbain");
    await as("helper", () => db.query("update public.ie_products set price_usd = 17 where id = $1", [id]));
    const [entry] = (await journal()).filter((e) => e.entity === "ie_products");
    expect(entry.actor).toBe("aide@example.com");
    expect(entry.action).toBe("update");
    expect(entry.entity_id).toBe(id);
    expect(entry.changes.price_usd).toEqual({ avant: "16.00", apres: "17.00" });
  });

  it("note le statut d'une commande, mais pas la commande passée par le client", async () => {
    const id = await productId("sac-a-dos-urbain");
    const order = await placeOrder([{ productId: id, quantity: 1 }]);
    expect((await journal()).filter((e) => e.entity === "ie_orders")).toEqual([]);
    await as("admin", () => db.query("select public.ie_set_order_status($1, 'preparing')", [order.reference]));
    const entries = (await journal()).filter((e) => e.entity === "ie_orders");
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ actor: "patron@example.com", entity_id: order.reference });
    expect(Object.keys(entries[0].changes)).toEqual(["status"]);
    expect(JSON.stringify(entries[0])).not.toContain(customer.phone);
  });

  it("note les connexions de l'équipe, une fois par tranche de 10 minutes", async () => {
    await as("admin", () => db.query("select public.ie_log_admin_sign_in()"));
    await as("admin", () => db.query("select public.ie_log_admin_sign_in()"));
    expect((await journal()).filter((e) => e.action === "sign_in")).toHaveLength(1);
    await expect(as("stranger", () => db.query("select public.ie_log_admin_sign_in()"))).rejects.toThrow(/FORBIDDEN/);
  });

  it("seul le propriétaire lit le journal, et personne ne peut le modifier", async () => {
    await as("admin", () => db.query("select public.ie_log_admin_sign_in()"));
    const owner = await as("admin", () => db.query<{ n: number }>("select count(*)::int as n from public.ie_audit_log"));
    expect(owner.rows[0].n).toBe(1);
    const helper = await as("helper", () => db.query<{ n: number }>("select count(*)::int as n from public.ie_audit_log"));
    expect(helper.rows[0].n).toBe(0);
    await expect(as("anon", () => db.query("select * from public.ie_audit_log"))).rejects.toThrow();
    await expect(as("admin", () => db.query("delete from public.ie_audit_log"))).rejects.toThrow();
    await expect(as("admin", () => db.query("insert into public.ie_audit_log (actor, action, entity) values ('x', 'insert', 'y')"))).rejects.toThrow();
  });

  it("la migration du journal se rejoue sans erreur", async () => {
    await db.exec(JOURNAL);
    const res = await db.query<{ n: number }>("select count(*)::int as n from pg_trigger where tgname = 'ie_audit'");
    expect(res.rows[0].n).toBeGreaterThanOrEqual(9);
  });
});

describe("vérification par e-mail des comptes clients (PostgreSQL)", () => {
  async function service<T>(sql: string, params: unknown[]): Promise<T> {
    return as("service", async () => (await db.query<{ r: T }>(sql, params)).rows[0].r);
  }
  async function anon<T>(sql: string, params: unknown[]): Promise<T> {
    return as("anon", async () => (await db.query<{ r: T }>(sql, params)).rows[0].r);
  }
  async function signIn(phone: string): Promise<string> {
    const code = await service<string>("select public.ie_customer_issue_code($1) as r", [phone]);
    const session = await anon<{ token: string }>("select public.ie_customer_verify_code($1, $2) as r", [phone, code]);
    return session.token;
  }
  async function link(token: string, email: string): Promise<string> {
    return service<string>("select public.ie_customer_issue_link_code($1, $2) as r", [token, email]);
  }

  it("le client confirme son e-mail avec le code reçu, puis se connecte par e-mail", async () => {
    const token = await signIn("+243 810 000 001");
    const code = await link(token, "  Client.Test@Exemple.cd ");
    const confirmed = await anon<{ email: string }>("select public.ie_customer_confirm_email($1, $2) as r", [token, code]);
    expect(confirmed.email).toBe("client.test@exemple.cd");
    const mine = await anon<{ email: string | null }>("select public.ie_customer_account($1) as r", [token]);
    expect(mine.email).toBe("client.test@exemple.cd");

    const sent = await service<{ code: string; email: string }>("select public.ie_customer_issue_email_code($1) as r", ["0810000001"]);
    expect(sent.email).toBe("client.test@exemple.cd");
    const session = await anon<{ token?: string }>("select public.ie_customer_verify_code($1, $2) as r", ["0810000001", sent.code]);
    expect(session.token?.length).toBe(64);
  });

  it("sans e-mail confirmé, aucun code ne part par e-mail", async () => {
    await expect(service("select public.ie_customer_issue_email_code($1) as r", ["+243 899 999 999"])).rejects.toThrow(/NO_EMAIL/);
    const token = await signIn("+243 899 999 999");
    await link(token, "autre@exemple.cd");
    await expect(service("select public.ie_customer_issue_email_code($1) as r", ["+243 899 999 999"])).rejects.toThrow(/NO_EMAIL/);
  });

  it("un code de confirmation d'e-mail n'ouvre jamais de session, et l'inverse non plus", async () => {
    const token = await signIn("+243 810 000 001");
    const linkCode = await link(token, "client@exemple.cd");
    await expect(
      anon("select public.ie_customer_verify_code($1, $2) as r", ["+243 810 000 001", linkCode]),
    ).rejects.toThrow(/CODE_EXPIRED/);
    const loginCode = await service<string>("select public.ie_customer_issue_code($1) as r", ["+243 810 000 001"]);
    await expect(
      anon("select public.ie_customer_confirm_email($1, $2) as r", [token, loginCode === linkCode ? "000000" : loginCode]),
    ).resolves.toMatchObject({ error: "INVALID_CODE" });
  });

  it("refuse une adresse mal formée, bloque après 5 erreurs et partage la limite de 3 codes par heure", async () => {
    const token = await signIn("+243 810 000 001");
    await expect(link(token, "pas-un-email")).rejects.toThrow(/INVALID_EMAIL/);
    const code = await link(token, "client@exemple.cd");
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i += 1) await anon("select public.ie_customer_confirm_email($1, $2) as r", [token, wrong]);
    await expect(anon("select public.ie_customer_confirm_email($1, $2) as r", [token, code])).rejects.toThrow(/CODE_LOCKED/);
    await link(token, "client@exemple.cd");
    await expect(link(token, "client@exemple.cd")).rejects.toThrow(/TOO_MANY_CODES/);
  });

  it("le navigateur ne peut ni créer de code ni lire les e-mails ; le client peut retirer le sien", async () => {
    await expect(as("anon", () => db.query("select public.ie_customer_issue_email_code('+243 810 000 001')"))).rejects.toThrow();
    await expect(as("anon", () => db.query("select public.ie_customer_issue_link_code('x', 'a@b.cd')"))).rejects.toThrow();
    await expect(as("anon", () => db.query("select * from public.ie_customer_emails"))).rejects.toThrow();
    const token = await signIn("+243 810 000 001");
    await anon("select public.ie_customer_confirm_email($1, $2) as r", [token, await link(token, "client@exemple.cd")]);
    await as("anon", () => db.query("select public.ie_customer_remove_email($1)", [token]));
    const mine = await anon<{ email: string | null }>("select public.ie_customer_account($1) as r", [token]);
    expect(mine.email).toBeNull();
  });

  it("la migration se rejoue sans erreur", async () => {
    await db.exec(EMAILS);
    const res = await db.query<{ ok: boolean }>(
      "select has_function_privilege('anon', 'public.ie_customer_issue_email_code(text)', 'execute') as ok",
    );
    expect(res.rows[0].ok).toBe(false);
  });
});

describe("avis clients vérifiés (PostgreSQL)", () => {
  type Reviews = { count: number; average: number | null; reviews: { rating: number; body: string; author: string }[] };

  async function deliveredOrder(slug = "sac-a-dos-urbain") {
    const id = await productId(slug);
    const order = await placeOrder([{ productId: id, quantity: 1 }]);
    return { id, reference: order.reference };
  }
  async function setStatus(reference: string, status: string) {
    await as("admin", () => db.query("select public.ie_set_order_status($1, $2)", [reference, status]));
  }
  async function submit(reference: string, phone: string, product: string, rating = 5, body = "Très bon sac, livré vite.") {
    return as("anon", async () => {
      const res = await db.query<{ r: { id: string; status: string } }>(
        "select public.ie_submit_review($1, $2, $3, $4, $5) as r",
        [reference, phone, product, rating, body],
      );
      return res.rows[0].r;
    });
  }
  async function published(product: string): Promise<Reviews> {
    return as("anon", async () => (await db.query<{ r: Reviews }>("select public.ie_product_reviews($1) as r", [product])).rows[0].r);
  }

  it("seule une commande livrée permet un avis, sur ses propres produits, une seule fois", async () => {
    const { id, reference } = await deliveredOrder();
    await expect(submit(reference, customer.phone, id)).rejects.toThrow(/NOT_DELIVERED/);
    await setStatus(reference, "delivered");
    await expect(submit(reference, "+243 899 999 999", id)).rejects.toThrow(/ORDER_NOT_FOUND/);
    const other = await productId("montre-bracelet-acier");
    await expect(submit(reference, customer.phone, other)).rejects.toThrow(/NOT_IN_ORDER/);
    await expect(submit(reference, customer.phone, id, 6)).rejects.toThrow(/INVALID_RATING/);

    const canReview = await as("anon", async () =>
      (await db.query<{ r: { productId: string }[] }>("select public.ie_reviewable_products($1, $2) as r", [reference, customer.phone])).rows[0].r,
    );
    expect(canReview.map((p) => p.productId)).toEqual([id]);

    expect((await submit(reference.toLowerCase(), customer.phone, id)).status).toBe("pending");
    await expect(submit(reference, customer.phone, id)).rejects.toThrow(/ALREADY_REVIEWED/);
  });

  it("un avis n'est visible qu'après publication, sans numéro ni référence", async () => {
    const { id, reference } = await deliveredOrder();
    await setStatus(reference, "delivered");
    const review = await submit(reference, customer.phone, id, 4);
    expect((await published(id)).count).toBe(0);

    await expect(as("anon", () => db.query("select public.ie_moderate_review($1, 'published')", [review.id]))).rejects.toThrow();
    await expect(as("stranger", () => db.query("select public.ie_moderate_review($1, 'published')", [review.id]))).rejects.toThrow(/NOT_ADMIN/);
    await as("helper", () => db.query("select public.ie_moderate_review($1, 'published')", [review.id]));

    const shown = await published(id);
    expect(shown.count).toBe(1);
    expect(Number(shown.average)).toBe(4);
    expect(shown.reviews[0].author).toMatch(/^\S+( [A-Z]\.)?$/);
    expect(JSON.stringify(shown)).not.toContain(customer.phone.replace(/\D/g, "").slice(-6));
    expect(JSON.stringify(shown)).not.toContain(reference);

    const summaries = await as("anon", async () =>
      (await db.query<{ r: Record<string, { count: number }> }>("select public.ie_review_summaries() as r")).rows[0].r,
    );
    expect(summaries[id].count).toBe(1);

    await as("admin", () => db.query("select public.ie_moderate_review($1, 'hidden')", [review.id]));
    expect((await published(id)).count).toBe(0);
    const log = await db.query<{ n: number }>("select count(*)::int as n from public.ie_audit_log where entity = 'ie_reviews'");
    expect(log.rows[0].n).toBe(2);
  });

  it("le navigateur ne lit jamais la table des avis, et l'équipe voit la liste à modérer", async () => {
    const { id, reference } = await deliveredOrder();
    await setStatus(reference, "delivered");
    await submit(reference, customer.phone, id, 2, "Bretelle abîmée.");
    await expect(as("anon", () => db.query("select * from public.ie_reviews"))).rejects.toThrow();
    await expect(as("anon", () => db.query("select public.ie_admin_reviews()"))).rejects.toThrow();
    const list = await as("admin", async () =>
      (await db.query<{ r: { status: string; reference: string; body: string }[] }>("select public.ie_admin_reviews('pending') as r")).rows[0].r,
    );
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ status: "pending", reference, body: "Bretelle abîmée." });
  });

  it("donne le prénom et l'initiale du nom seulement", async () => {
    const res = await db.query<{ a: string; b: string; c: string }>(
      "select public.ie_review_author('Marie  kabila Ngoy') as a, public.ie_review_author('Jean') as b, public.ie_review_author('') as c",
    );
    expect(res.rows[0]).toEqual({ a: "Marie K.", b: "Jean", c: "Client" });
  });

  it("la migration se rejoue sans erreur", async () => {
    await db.exec(AVIS);
    const res = await db.query<{ ok: boolean }>("select has_table_privilege('anon', 'public.ie_reviews', 'select') as ok");
    expect(res.rows[0].ok).toBe(false);
  });
});

describe("codes promo (PostgreSQL)", () => {
  type Placed = OrderJson & { discount: { usd: number; cdf: number }; promoCode: string | null };

  // D'autres tests rejouent des migrations plus anciennes (ie_place_order, ie_order_json) : on remet la dernière.
  beforeAll(async () => {
    await db.exec(PROMO);
  });

  async function addCode(sql: string) {
    await as("admin", () => db.exec(sql));
  }
  async function orderWith(code: string | null, slug = "sac-a-dos-urbain", quantity = 2): Promise<Placed> {
    const id = await productId(slug);
    return (await placeOrder([{ productId: id, quantity }], "cash", { ...customer, promoCode: code } as typeof customer)) as Placed;
  }
  async function uses(code: string): Promise<number> {
    return (await db.query<{ uses: number }>("select uses from public.ie_promo_codes where code = $1", [code])).rows[0].uses;
  }

  it("applique un pourcentage sur les articles seulement, recalculé par la base", async () => {
    await addCode("insert into public.ie_promo_codes (code, kind, percent) values ('NOEL10', 'percent', 10)");
    const plain = await orderWith(null);
    const order = await orderWith(" noel10 ");
    expect(order.promoCode).toBe("NOEL10");
    expect(Number(order.discount.usd)).toBeCloseTo(Number(plain.subtotal.usd) * 0.1, 2);
    expect(Number(order.totals.usd)).toBeCloseTo(Number(plain.totals.usd) - Number(order.discount.usd), 2);
    expect(Number(order.delivery.usd)).toBe(Number(plain.delivery.usd));
    expect(Number(order.totals.cdf)).toBe(Number(plain.totals.cdf) - Number(order.discount.cdf));
    expect(await uses("NOEL10")).toBe(1);
  });

  it("un montant fixe ne dépasse jamais le sous-total", async () => {
    await addCode("insert into public.ie_promo_codes (code, kind, amount_usd, amount_cdf) values ('GROS', 'amount', 9999, 99999999)");
    const order = await orderWith("GROS", "sac-a-dos-urbain", 1);
    expect(Number(order.discount.usd)).toBe(Number(order.subtotal.usd));
    expect(Number(order.totals.usd)).toBe(Number(order.delivery.usd));
  });

  it("refuse un code inconnu, éteint, pas commencé, expiré, épuisé ou sous le minimum", async () => {
    await expect(orderWith("RIEN")).rejects.toThrow(/PROMO_INVALID/);
    await addCode(`insert into public.ie_promo_codes (code, kind, percent, active) values ('ETEINT', 'percent', 5, false);
      insert into public.ie_promo_codes (code, kind, percent, starts_at) values ('DEMAIN', 'percent', 5, now() + interval '1 day');
      insert into public.ie_promo_codes (code, kind, percent, starts_at, ends_at) values ('FINI', 'percent', 5, now() - interval '2 days', now() - interval '1 day');
      insert into public.ie_promo_codes (code, kind, percent, max_uses) values ('UNEFOIS', 'percent', 5, 1);
      insert into public.ie_promo_codes (code, kind, percent, min_subtotal_usd) values ('MIN500', 'percent', 5, 500);`);
    await expect(orderWith("ETEINT")).rejects.toThrow(/PROMO_INVALID/);
    await expect(orderWith("DEMAIN")).rejects.toThrow(/PROMO_INVALID/);
    await expect(orderWith("FINI")).rejects.toThrow(/PROMO_EXPIRED/);
    await expect(orderWith("MIN500")).rejects.toThrow(/PROMO_MIN_NOT_MET:500/);
    await orderWith("UNEFOIS");
    await expect(orderWith("UNEFOIS")).rejects.toThrow(/PROMO_USED_UP/);
  });

  it("une commande refusée ne consomme rien, une commande annulée rend son utilisation", async () => {
    await addCode("insert into public.ie_promo_codes (code, kind, percent, max_uses) values ('RENDU', 'percent', 5, 1)");
    await expect(orderWith("RENDU", "sac-a-dos-urbain", 999)).rejects.toThrow();
    expect(await uses("RENDU")).toBe(0);
    const order = await orderWith("RENDU");
    expect(await uses("RENDU")).toBe(1);
    await as("admin", () => db.query("select public.ie_set_order_status($1, 'cancelled')", [order.reference]));
    expect(await uses("RENDU")).toBe(0);
  });

  it("le site peut vérifier un code mais jamais lire la liste ; l'équipe les gère", async () => {
    await addCode("insert into public.ie_promo_codes (code, kind, percent) values ('VOIR', 'percent', 20)");
    const preview = await as("anon", async () =>
      (await db.query<{ r: { discount: { usd: number } } }>("select public.ie_promo_preview('voir', 50, 140000) as r")).rows[0].r,
    );
    expect(Number(preview.discount.usd)).toBe(10);
    await expect(as("anon", () => db.query("select * from public.ie_promo_codes"))).rejects.toThrow();
    await expect(as("stranger", async () => (await db.query("select * from public.ie_promo_codes")).rows)).resolves.toEqual([]);
    await expect(
      as("anon", () => db.query("insert into public.ie_promo_codes (code, kind, percent) values ('PIRATE', 'percent', 90)")),
    ).rejects.toThrow();
    await expect(
      as("admin", () => db.query("insert into public.ie_promo_codes (code, kind, percent) values ('TROP', 'percent', 95)")),
    ).rejects.toThrow();
    const log = await db.query<{ n: number }>("select count(*)::int as n from public.ie_audit_log where entity = 'ie_promo_codes'");
    expect(log.rows[0].n).toBe(1);
  });

  it("la migration se rejoue sans erreur", async () => {
    await db.exec(PROMO);
    const res = await db.query<{ ok: boolean }>("select has_table_privilege('anon', 'public.ie_promo_codes', 'select') as ok");
    expect(res.rows[0].ok).toBe(false);
  });
});

describe("précommande avec acompte (PostgreSQL)", () => {
  type Preorder = {
    reference: string;
    status: string;
    quantity: number;
    total: { usd: number; cdf: number };
    deposit: { usd: number; cdf: number };
    expectedOn: string | null;
    orderReference: string | null;
  };

  beforeAll(async () => {
    await db.exec(PROMO);
    await db.exec(PRECOMMANDES);
  });

  async function setup(quantity = 5) {
    const id = await productId("ecouteurs-sans-fil");
    await db.query("update public.ie_products set stock = 0 where id = $1", [id]);
    const purchase = await as("admin", async () =>
      (
        await db.query<{ p: { reference: string } }>("select public.ie_save_purchase($1::jsonb) as p", [
          JSON.stringify({
            supplier: "Fournisseur Guangzhou",
            orderedOn: "2026-12-20",
            expectedOn: "2027-01-15",
            lines: [{ productId: id, label: "Écouteurs", quantity, unitCostUsd: 5 }],
          }),
        ])
      ).rows[0].p,
    );
    await as("admin", () => db.query("select public.ie_set_purchase_status($1, 'ordered')", [purchase.reference]));
    return { id, purchase: purchase.reference };
  }
  async function enable(percent = 30) {
    await as("admin", () => db.query("select public.ie_save_preorder_settings(true, $1)", [percent]));
  }
  async function preorder(product: string, quantity: number, who = customer): Promise<Preorder> {
    return as("anon", async () =>
      (
        await db.query<{ r: Preorder }>("select public.ie_place_preorder($1::jsonb, $2, $3, 'mpesa') as r", [
          JSON.stringify(who),
          product,
          quantity,
        ])
      ).rows[0].r,
    );
  }
  async function info() {
    return as("anon", async () =>
      (await db.query<{ r: { enabled: boolean; products: Record<string, { available: number; expectedOn: string }> } }>(
        "select public.ie_preorder_info() as r",
      )).rows[0].r,
    );
  }

  it("éteinte par défaut : rien n'est proposé et toute précommande est refusée", async () => {
    const { id } = await setup();
    expect((await info()).enabled).toBe(false);
    expect((await info()).products).toEqual({});
    await expect(preorder(id, 1)).rejects.toThrow(/PREORDER_CLOSED/);
  });

  it("seul le propriétaire l'ouvre ; un produit épuisé en arrivage devient précommandable, dans la limite de l'arrivage", async () => {
    const { id } = await setup(5);
    await expect(as("helper", () => db.query("select public.ie_save_preorder_settings(true, 30)"))).rejects.toThrow(/NOT_OWNER/);
    await enable(30);
    const open = await info();
    expect(open.products[id]).toEqual({ available: 5, expectedOn: "2027-01-15" });

    const first = await preorder(id, 3);
    expect(first.reference).toMatch(/^PR-\d{8}-[0-9A-F]{4}$/);
    expect(first.status).toBe("awaiting_deposit");
    expect(first.expectedOn).toBe("2027-01-15");
    expect(Number(first.deposit.usd)).toBeCloseTo(Number(first.total.usd) * 0.3, 2);
    expect(Number(first.deposit.cdf)).toBe(Math.round(Number(first.total.cdf) * 0.3));
    await expect(preorder(id, 3)).rejects.toThrow(/PREORDER_LIMIT:2/);
    expect((await info()).products[id].available).toBe(2);

    const other = await productId("sac-a-dos-urbain");
    await expect(preorder(other, 1)).rejects.toThrow(/PREORDER_UNAVAILABLE/);
  });

  it("le client déclare l'acompte ; l'équipe confirme puis transforme en commande quand l'arrivage est reçu", async () => {
    const { id, purchase } = await setup(5);
    await enable(50);
    const placed = await preorder(id, 2);
    await expect(
      as("anon", () => db.query("select public.ie_declare_deposit($1, '+243 899 999 999')", [placed.reference])),
    ).rejects.toThrow(/ORDER_NOT_UPDATABLE/);
    const declared = await as("anon", async () =>
      (await db.query<{ r: Preorder }>("select public.ie_declare_deposit($1, $2) as r", [placed.reference, customer.phone])).rows[0].r,
    );
    expect(declared.status).toBe("deposit_declared");

    await expect(as("anon", () => db.query("select public.ie_admin_preorders()"))).rejects.toThrow();
    await expect(as("anon", () => db.query("select * from public.ie_preorders"))).rejects.toThrow();
    await expect(as("admin", () => db.query("select public.ie_convert_preorder($1)", [placed.reference]))).rejects.toThrow(/PREORDER_NOT_CONFIRMED/);
    await as("admin", () => db.query("select public.ie_set_preorder_status($1, 'confirmed', 'Acompte reçu sur M-Pesa')", [placed.reference]));

    // Avant réception : pas de stock, la transformation échoue sans rien changer.
    await expect(as("admin", () => db.query("select public.ie_convert_preorder($1)", [placed.reference]))).rejects.toThrow(/OUT_OF_STOCK/);
    await as("admin", () => db.query("select public.ie_set_purchase_status($1, 'received')", [purchase]));
    const order = await as("admin", async () =>
      (await db.query<{ o: OrderJson & { adminNote?: string } }>("select public.ie_convert_preorder($1) as o", [placed.reference])).rows[0].o,
    );
    expect(order.reference).toMatch(/^IE-/);
    expect(order.status).toBe("preparing");
    const stock = await db.query<{ stock: number }>("select stock from public.ie_products where id = $1", [id]);
    expect(stock.rows[0].stock).toBe(3);
    const note = await db.query<{ admin_note: string }>("select admin_note from public.ie_orders where reference = $1", [order.reference]);
    expect(note.rows[0].admin_note).toContain(placed.reference);
    expect(note.rows[0].admin_note).toContain("Reste à payer");

    const tracked = await as("anon", async () =>
      (await db.query<{ r: Preorder }>("select public.ie_track_preorder($1, $2) as r", [placed.reference, customer.phone])).rows[0].r,
    );
    expect(tracked).toMatchObject({ status: "converted", orderReference: order.reference });
    await expect(as("admin", () => db.query("select public.ie_set_preorder_status($1, 'cancelled')", [placed.reference]))).rejects.toThrow(/PREORDER_LOCKED/);
  });

  it("une précommande annulée libère sa place dans l'arrivage", async () => {
    const { id } = await setup(2);
    await enable();
    const placed = await preorder(id, 2);
    expect((await info()).products[id]).toBeUndefined();
    await as("admin", () => db.query("select public.ie_set_preorder_status($1, 'cancelled')", [placed.reference]));
    expect((await info()).products[id].available).toBe(2);
  });

  it("la migration se rejoue sans erreur", async () => {
    await db.exec(PRECOMMANDES);
    const res = await db.query<{ ok: boolean }>("select has_table_privilege('anon', 'public.ie_preorders', 'select') as ok");
    expect(res.rows[0].ok).toBe(false);
  });
});

describe("trace des envois de suivi (PostgreSQL)", () => {
  it("l'équipe lit la trace, un visiteur non, et un même envoi ne se répète pas", async () => {
    const id = await productId("sac-a-dos-urbain");
    const order = await placeOrder([{ productId: id, quantity: 1 }]);
    const orderId = (await db.query<{ id: string }>("select id from public.ie_orders where reference = $1", [order.reference])).rows[0].id;
    await as("service", () =>
      db.query("insert into public.ie_order_notifications (order_id, status, channel, ok) values ($1, 'pending_payment', 'sms', true)", [orderId]),
    );
    await expect(
      as("service", () =>
        db.query("insert into public.ie_order_notifications (order_id, status, channel, ok) values ($1, 'pending_payment', 'sms', true)", [orderId]),
      ),
    ).rejects.toThrow();
    await expect(as("anon", () => db.query("select * from public.ie_order_notifications"))).rejects.toThrow();
    const seen = await as("admin", async () => (await db.query("select * from public.ie_order_notifications")).rows);
    expect(seen).toHaveLength(1);
    await expect(as("stranger", async () => (await db.query("select * from public.ie_order_notifications")).rows)).resolves.toEqual([]);
    await expect(
      as("admin", () => db.query("insert into public.ie_order_notifications (order_id, status, channel) values ($1, 'paid', 'sms')", [orderId])),
    ).rejects.toThrow();
    await db.exec(NOTIFICATIONS);
  });
});

