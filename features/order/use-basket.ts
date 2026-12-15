"use client";

import { useSyncExternalStore } from "react";

import { emptyBasket, parseBasket, type Basket } from "./basket";

/** Where the browser keeps the basket. It holds dishes, never who ordered. */
export const BASKET_STORAGE_KEY = "hw-basket";

/*
 * The basket lives in localStorage, so it survives a reload and is shared
 * by the guest's tabs. Where storage is blocked or full, it lives in
 * memory until the page is left.
 */
const listeners = new Set<() => void>();
let inMemory: string | null = null;
let storageFailed = false;

function readSaved(): string | null {
  if (storageFailed) return inMemory;
  try {
    return window.localStorage.getItem(BASKET_STORAGE_KEY);
  } catch {
    return inMemory;
  }
}

// The same object until what's saved changes, as useSyncExternalStore needs.
let lastSaved: string | null = null;
let lastBasket = emptyBasket;

function currentBasket(): Basket {
  const saved = readSaved();
  if (saved !== lastSaved) {
    lastSaved = saved;
    lastBasket = parseBasket(saved);
  }
  return lastBasket;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Fires for changes made in other tabs.
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function saveBasket(basket: Basket) {
  inMemory = JSON.stringify(basket);
  try {
    window.localStorage.setItem(BASKET_STORAGE_KEY, inMemory);
    storageFailed = false;
  } catch {
    storageFailed = true;
  }
  for (const listener of listeners) listener();
}

/** Applies `change` to the latest basket, so quick clicks all count. */
function updateBasket(change: (basket: Basket) => Basket) {
  saveBasket(change(currentBasket()));
}

/**
 * The guest's basket, and a function that changes it. Empty on the server
 * and while hydrating, so the prerendered page matches; the saved basket
 * shows straight after.
 */
export function useBasket() {
  const basket = useSyncExternalStore(
    subscribe,
    currentBasket,
    () => emptyBasket,
  );
  return [basket, updateBasket] as const;
}
