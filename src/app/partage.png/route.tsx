import { ImageResponse } from "next/og";
import { SHARE_IMAGE_SIZE } from "@/lib/seo";
import { categories, site } from "@/lib/site";

/**
 * Visuel de partage (WhatsApp, Facebook, X) généré au build, 1 200 × 630 px.
 * Il ne reprend que le nom, l'accroche et les rayons de la boutique : aucun prix, aucune promesse.
 * À remplacer par une vraie photo ou le logo dès qu'Oscar en fournit un.
 */
export const dynamic = "force-static";

/** Servi en fichier `partage.png` : GitHub Pages lui donne le bon type grâce à l'extension. */
export function GET() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background: "linear-gradient(135deg, #0b1b3f 0%, #1d4ed8 55%, #7c3aed 100%)",
          color: "#ffffff",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          <div
            style={{
              width: 96,
              height: 96,
              borderRadius: 24,
              background: "rgba(255,255,255,0.18)",
              border: "2px solid rgba(255,255,255,0.45)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 44,
              fontWeight: 700,
            }}
          >
            IE
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 56, fontWeight: 700 }}>{site.name}</div>
            <div style={{ fontSize: 28, opacity: 0.85 }}>Import Chine · Kinshasa, RDC</div>
          </div>
        </div>
        <div style={{ display: "flex", fontSize: 48, fontWeight: 700, lineHeight: 1.15, maxWidth: 980 }}>
          {site.tagline}
        </div>
        <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
          {categories.map((category) => (
            <div
              key={category.slug}
              style={{
                display: "flex",
                padding: "10px 22px",
                borderRadius: 999,
                background: "rgba(255,255,255,0.16)",
                border: "1px solid rgba(255,255,255,0.4)",
                fontSize: 26,
              }}
            >
              {category.label}
            </div>
          ))}
        </div>
      </div>
    ),
    { ...SHARE_IMAGE_SIZE },
  );
}
