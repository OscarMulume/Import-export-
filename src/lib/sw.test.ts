import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { serviceWorkerPaths } from "@/components/offline-support";

type Classify = (request: { method: string; url: string; mode?: string; headers: { get: (n: string) => string | null } }, scope?: string) => string | null;

function loadServiceWorker(origin = "https://oscarmulume.github.io") {
  const source = readFileSync(join(__dirname, "..", "..", "public", "sw.js"), "utf8");
  const listeners: string[] = [];
  const sandbox: Record<string, unknown> = {
    module: { exports: {} },
    URL,
    Request: class {},
    self: {
      location: { href: `${origin}/Import-export-/sw.js`, origin },
      addEventListener: (name: string) => listeners.push(name),
    },
  };
  runInNewContext(source, sandbox);
  return { ...(sandbox.module as { exports: { classify: Classify; SHELL: string[]; VERSION: string } }).exports, listeners };
}

const req = (url: string, extra: { method?: string; mode?: string; accept?: string } = {}) => ({
  method: extra.method ?? "GET",
  url,
  mode: extra.mode,
  headers: { get: (name: string) => (name === "accept" ? (extra.accept ?? null) : null) },
});

const site = "https://oscarmulume.github.io/Import-export-";

describe("mode hors ligne : ce que garde le service worker", () => {
  const { classify, listeners, SHELL } = loadServiceWorker();

  it("écoute l'installation, l'activation et les requêtes", () => {
    expect(listeners).toEqual(["install", "activate", "fetch"]);
  });

  it("garde les pages de la boutique et ses fichiers de version", () => {
    expect(classify(req(`${site}/catalogue/`, { mode: "navigate" }))).toBe("page");
    expect(classify(req(`${site}/produit/?slug=sac-a-dos-urbain`, { accept: "text/html" }))).toBe("page");
    expect(classify(req(`${site}/_next/static/chunks/abc123.js`))).toBe("static");
  });

  it("garde les photos des produits du stockage public Supabase", () => {
    expect(classify(req("https://abcd.supabase.co/storage/v1/object/public/ie-produits/sac-1.webp"))).toBe("photo");
  });

  it("ne garde jamais l'administration, le livreur, les appels à la base ni les envois", () => {
    expect(classify(req(`${site}/admin/`, { mode: "navigate" }))).toBeNull();
    expect(classify(req(`${site}/livreur/?t=secret`, { mode: "navigate" }))).toBeNull();
    expect(classify(req("https://abcd.supabase.co/rest/v1/ie_products?select=*"))).toBeNull();
    expect(classify(req("https://abcd.supabase.co/auth/v1/token"))).toBeNull();
    expect(classify(req("https://abcd.supabase.co/functions/v1/verify-payment"))).toBeNull();
    expect(classify(req(`${site}/commande/`, { method: "POST", mode: "navigate" }))).toBeNull();
    expect(classify(req(`${site}/etat-deploiement.json`))).toBeNull();
  });

  it("ne touche à rien hors du dossier de la boutique", () => {
    expect(classify(req("https://oscarmulume.github.io/autre-site/", { mode: "navigate" }))).toBeNull();
    expect(classify(req("https://exemple.test/image.png"))).toBeNull();
  });

  it("garde dès l'installation les pages principales, sans l'administration", () => {
    expect(SHELL).toContain("");
    expect(SHELL).toContain("produit/");
    expect(SHELL.some((path) => path.startsWith("admin") || path.startsWith("livreur"))).toBe(false);
  });
});

describe("adresse du service worker", () => {
  it("suit le sous-dossier GitHub Pages", () => {
    expect(serviceWorkerPaths("/Import-export-")).toEqual({ url: "/Import-export-/sw.js", scope: "/Import-export-/" });
    expect(serviceWorkerPaths("")).toEqual({ url: "/sw.js", scope: "/" });
  });
});
