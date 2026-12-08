import type { StaticImageData } from "next/image";

import dishCarrots from "@/assets/photos/dish-carrots.jpg";
import dishChicken from "@/assets/photos/dish-chicken.jpg";
import dishSteak from "@/assets/photos/dish-steak.jpg";
import hero from "@/assets/photos/hero.jpg";
import locationDowntown from "@/assets/photos/location-downtown.jpg";
import locationOldTown from "@/assets/photos/location-old-town.jpg";
import locationRiverside from "@/assets/photos/location-riverside.jpg";
import type { featuredDishes } from "@/lib/data/dishes";
import type { LocationId } from "@/lib/types";

/*
 * Homepage photography. AI-generated for this concept project (see the
 * README): no one else's photos, and no people, text or logos in them.
 * Kept out of lib/data, which scripts run by plain Node also import, and
 * Node can't import images.
 */

export type Photo = {
  src: StaticImageData;
  /** Empty when the text next to the photo already says what it shows. */
  alt: string;
};

export const heroPhoto: Photo = {
  src: hero,
  alt: "Sliced hanger steak and ember-roasted carrots on a dark platter, in front of a wood-fired hearth",
};

/** By dish name. The card's title and description say what's on the plate. */
export const dishPhotos: Record<
  (typeof featuredDishes)[number]["name"],
  Photo
> = {
  "Ember-roasted carrots": { src: dishCarrots, alt: "" },
  "Half chicken, fire-roasted": { src: dishChicken, alt: "" },
  "Hanger steak": { src: dishSteak, alt: "" },
};

export const locationPhotos: Record<LocationId, Photo> = {
  downtown: {
    src: locationDowntown,
    alt: "A long oak chef’s counter facing the open kitchen and its hearth",
  },
  riverside: {
    src: locationRiverside,
    alt: "Tables on the patio beside the river at sunset, under string lights",
  },
  "old-town": {
    src: locationOldTown,
    alt: "A brick-walled room with one long table set for a private dinner by the fire",
  },
};
