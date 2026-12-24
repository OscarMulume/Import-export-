/*
 * Import-Export — mode hors ligne (service worker).
 *
 * But : sur une connexion qui coupe, le client rouvre la boutique et revoit les pages et les photos
 * déjà vues. Les données du catalogue sont déjà gardées par le site (localStorage) ; ce fichier garde
 * l'enveloppe des pages (HTML, JS, CSS) et les photos des produits.
 *
 * Règles :
 * - pages : réseau d'abord, copie gardée si le réseau ne répond pas ;
 * - fichiers /_next/static/ (noms uniques à chaque version) : copie gardée d'abord ;
 * - photos des produits (stockage public Supabase) : copie gardée, mise à jour en arrière-plan, 40 au plus ;
 * - jamais gardé : tout ce qui n'est pas GET, les appels à la base (rest, auth, functions, realtime),
 *   l'administration et la page du livreur.
 */
const VERSION = "ie-hors-ligne-v1";
const PAGES = `${VERSION}-pages`;
const STATIC = `${VERSION}-static`;
const PHOTOS = `${VERSION}-photos`;
const MAX_PHOTOS = 40;
const MAX_PAGES = 30;

/** Dossier du site (ex. « /Import-export-/ » sur GitHub Pages), d'après l'endroit où ce fichier est servi. */
function scopePath() {
  return new URL("./", self.location.href).pathname;
}

/** Ce qu'il faut faire d'une requête : "page", "static", "photo" ou null (laisser passer sans rien garder). */
function classify(request, scope) {
  if (request.method !== "GET") return null;
  const url = new URL(request.url);
  const base = scope || scopePath();

  if (url.origin === self.location.origin) {
    if (!url.pathname.startsWith(base)) return null;
    const inner = url.pathname.slice(base.length);
    if (/^(admin|livreur)(\/|$)/.test(inner)) return null;
    if (inner === "sw.js" || inner === "etat-deploiement.json") return null;
    if (inner.startsWith("_next/static/")) return "static";
    if (request.mode === "navigate" || (request.headers.get("accept") || "").includes("text/html")) return "page";
    return null;
  }

  if (/\.supabase\.co$/.test(url.hostname) && url.pathname.startsWith("/storage/v1/object/public/")) {
    return "photo";
  }
  return null;
}

/** Une page sans « ?… » : la fiche produit /produit/?slug=… garde sa propre copie. */
function pageKey(request) {
  return new Request(request.url, { method: "GET" });
}

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i += 1) await cache.delete(keys[i]);
}

async function networkFirstPage(request) {
  const cache = await caches.open(PAGES);
  try {
    const response = await fetch(request);
    if (response.ok) {
      await cache.put(pageKey(request), response.clone());
      void trim(PAGES, MAX_PAGES);
    }
    return response;
  } catch (error) {
    const saved = (await cache.match(pageKey(request))) || (await cache.match(pageKey(request), { ignoreSearch: true }));
    if (saved) return saved;
    const home = await cache.match(new URL(scopePath(), self.location.href).href);
    if (home) return home;
    throw error;
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const saved = await cache.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(request, cacheName, max) {
  const cache = await caches.open(cacheName);
  const saved = await cache.match(request);
  const update = fetch(request)
    .then(async (response) => {
      if (response.ok || response.type === "opaque") {
        await cache.put(request, response.clone());
        void trim(cacheName, max);
      }
      return response;
    })
    .catch(() => saved);
  return saved || update;
}

/** Pages gardées dès l'installation : la boutique se rouvre sans réseau, même sur une page pas encore visitée. */
const SHELL = ["", "catalogue/", "produit/", "panier/", "suivi/", "compte/", "aide/"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(PAGES)
      .then((cache) =>
        Promise.all(SHELL.map((path) => cache.add(new URL(scopePath() + path, self.location.href).href).catch(() => undefined))),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith("ie-hors-ligne-") && !name.startsWith(VERSION)).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const kind = classify(event.request);
  if (kind === "page") event.respondWith(networkFirstPage(event.request));
  else if (kind === "static") event.respondWith(cacheFirst(event.request, STATIC));
  else if (kind === "photo") event.respondWith(staleWhileRevalidate(event.request, PHOTOS, MAX_PHOTOS));
});

// Pour les tests (Node) : rien n'est exporté dans le navigateur.
if (typeof module !== "undefined") module.exports = { classify, VERSION, SHELL };
