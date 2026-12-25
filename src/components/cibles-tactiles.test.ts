import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// AGENTS.md §5 : cibles tactiles de 44 px au moins (h-11 = 2,75 rem = 44 px).
describe("cibles tactiles du panier", () => {
  const source = readFileSync(join(__dirname, "cart-view.tsx"), "utf8");

  it("les boutons − et + font 44 px", () => {
    expect(source).not.toContain("h-8 w-8");
    expect(source.match(/grid h-11 w-11 place-items-center/g)).toHaveLength(2);
  });

  it("« Retirer » et « Vider le panier » font 44 px de haut", () => {
    expect(source.match(/min-h-11 px-2 text-xs/g)?.length).toBe(2);
  });
});
