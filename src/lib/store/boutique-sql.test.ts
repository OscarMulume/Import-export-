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

const SUPABASE_STUBS = `
create schema if not exists auth;
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create role anon nologin;
create role authenticated nologin;
grant usage on schema public to anon, authenticated;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.jwt() to anon, authenticated;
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

async function as<T>(role: "anon" | "authenticated" | "admin" | "stranger", fn: () => Promise<T>): Promise<T> {
  const claims =
    role === "admin"
      ? { email: "patron@example.com", role: "authenticated" }
      : role === "stranger"
        ? { email: "inconnu@example.com", role: "authenticated" }
        : {};
  await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify(claims)}', false)`);
  await db.exec(`set role ${role === "anon" ? "anon" : "authenticated"}`);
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

async function placeOrder(items: { productId: string; quantity: number }[], method = "cash", who = customer) {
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
  await db.exec(MIGRATION);
  await db.exec("insert into public.ie_admins (email) values ('patron@example.com')");
  baseline = "ok";
}, 60_000);

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  // Chaque test repart d'un état connu.
  await db.exec(`
    delete from public.ie_orders;
    delete from public.ie_stock_movements;
    update public.ie_products set stock = 10, active = true;
    update public.ie_settings set cash_on_delivery = true;
  `);
});

describe("migration boutique (PostgreSQL)", () => {
  it("s'applique deux fois sans erreur (idempotente)", async () => {
    expect(baseline).toBe("ok");
    await db.exec(MIGRATION);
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
