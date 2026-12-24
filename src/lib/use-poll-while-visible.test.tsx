// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePollWhileVisible } from "./use-poll-while-visible";

function Sonde({ tick, enabled = true }: { tick: () => void; enabled?: boolean }) {
  usePollWhileVisible(tick, 60_000, enabled);
  return null;
}

let visibility: DocumentVisibilityState = "visible";

beforeEach(() => {
  vi.useFakeTimers();
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("relecture de la commande tant que la page est visible", () => {
  it("relit toutes les minutes quand la page est visible", () => {
    const tick = vi.fn();
    render(<Sonde tick={tick} />);
    act(() => void vi.advanceTimersByTime(60_000));
    act(() => void vi.advanceTimersByTime(60_000));
    expect(tick).toHaveBeenCalledTimes(2);
  });

  it("ne consomme rien quand l'onglet est caché, et relit au retour", () => {
    const tick = vi.fn();
    render(<Sonde tick={tick} />);
    visibility = "hidden";
    act(() => void vi.advanceTimersByTime(180_000));
    expect(tick).not.toHaveBeenCalled();
    visibility = "visible";
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(tick).toHaveBeenCalledTimes(1);
  });

  it("ne tourne pas pour une commande terminée", () => {
    const tick = vi.fn();
    render(<Sonde tick={tick} enabled={false} />);
    act(() => void vi.advanceTimersByTime(180_000));
    expect(tick).not.toHaveBeenCalled();
  });
});
