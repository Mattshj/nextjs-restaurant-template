import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { addDish, quantityOf } from "./basket";
import { useBasket } from "./use-basket";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("keeps the basket for the visit where the browser blocks storage", () => {
  const blocked = () => {
    throw new DOMException("Blocked", "SecurityError");
  };
  vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
  const { result } = renderHook(() => useBasket());

  act(() => {
    const [, update] = result.current;
    update((basket) => addDish(basket, "honey-tart"));
    update((basket) => addDish(basket, "honey-tart"));
  });

  expect(quantityOf(result.current[0], "honey-tart")).toBe(2);
  // The order form leaving and coming back finds it again.
  const { result: later } = renderHook(() => useBasket());
  expect(quantityOf(later.current[0], "honey-tart")).toBe(2);
});
