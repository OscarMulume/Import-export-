// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PriceStack } from "./price-stack";

afterEach(() => cleanup());

describe("prix sur deux lignes", () => {
  it("montre le dollar d'abord puis les francs congolais, en chiffres alignés", () => {
    const { container } = render(<PriceStack price={{ usd: 16, cdf: 45000 }} size="lg" />);
    const [usd, cdf] = Array.from(container.querySelectorAll(".text-price"));
    expect(usd.textContent).toBe("16,00 $");
    expect(cdf.textContent).toMatch(/^45\s000 FC$/);
    expect(usd.className).toContain("text-xl");
    expect(screen.getByText("16,00 $")).toBeTruthy();
  });
});
