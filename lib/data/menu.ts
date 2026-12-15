/**
 * The menu: one source for the menu page, the homepage's featured dishes
 * and pickup orders. The dishes are made up for this concept project;
 * prices are placeholders until real content is provided.
 */

/** Allergens we track, with the names guests see, in display order. */
export const allergenNames = {
  gluten: "Gluten",
  milk: "Milk",
  egg: "Egg",
  "tree-nuts": "Tree nuts",
  sesame: "Sesame",
  mustard: "Mustard",
  soy: "Soy",
  fish: "Fish",
  shellfish: "Shellfish",
  sulphites: "Sulphites",
} as const;

export type Allergen = keyof typeof allergenNames;

/** Who can eat a dish: everything vegan is also vegetarian. */
export type Diet = "vegetarian" | "vegan";

export type MenuItem = {
  /** Stable id, stored with pickup orders: never reuse or rename one. */
  id: string;
  name: string;
  /** Display price. Stays a placeholder until real content is provided. */
  price: string;
  description: string;
  /** Unset for dishes with meat or fish. */
  diet?: Diet;
  allergens: readonly Allergen[];
  chefsPick?: boolean;
  /** Doesn't travel well, so it can't be ordered for pickup. */
  dineInOnly?: boolean;
};

export type MenuSection = {
  id: string;
  name: string;
  summary: string;
  items: readonly MenuItem[];
};

const price = "[PRICE]";

export const menu = [
  {
    id: "to-start",
    name: "To start",
    summary: "Small plates for the middle of the table.",
    items: [
      {
        id: "hearth-bread",
        name: "Hearth bread",
        price,
        description: "Sourdough, cultured butter, sea salt",
        diet: "vegetarian",
        allergens: ["gluten", "milk"],
      },
      {
        id: "charred-leeks",
        name: "Charred leeks",
        price,
        description: "Romesco, toasted almonds, parsley",
        diet: "vegan",
        allergens: ["tree-nuts", "sulphites"],
      },
      {
        id: "squash-soup",
        name: "Roast squash soup",
        price,
        description: "Brown butter, crispy sage",
        diet: "vegetarian",
        allergens: ["milk"],
      },
      {
        id: "ember-beetroot",
        name: "Ember-baked beetroot",
        price,
        description: "Hazelnuts, orange, bitter leaves",
        diet: "vegan",
        allergens: ["tree-nuts"],
      },
      {
        id: "trout-toast",
        name: "Smoked trout toast",
        price,
        description: "Rye, horseradish cream, pickled shallot",
        allergens: ["gluten", "milk", "fish", "sulphites"],
      },
      {
        id: "grilled-prawns",
        name: "Coal-grilled prawns",
        price,
        description: "Garlic, chilli, lemon",
        allergens: ["shellfish"],
        dineInOnly: true,
      },
    ],
  },
  {
    id: "from-the-hearth",
    name: "From the hearth",
    summary: "Cooked over oak, and worth the wait.",
    items: [
      {
        id: "ember-carrots",
        name: "Ember-roasted carrots",
        price,
        description: "Whipped feta, dukkah, honey",
        diet: "vegetarian",
        allergens: ["milk", "tree-nuts", "sesame"],
      },
      {
        id: "half-chicken",
        name: "Half chicken, fire-roasted",
        price,
        description: "Charred lemon, salsa verde",
        allergens: ["mustard", "fish"],
      },
      {
        id: "hanger-steak",
        name: "Hanger steak",
        price,
        description: "Bone marrow jus, crispy potatoes",
        allergens: ["gluten", "sulphites"],
        chefsPick: true,
      },
      {
        id: "sea-bream",
        name: "Whole grilled sea bream",
        price,
        description: "Fennel, capers, brown butter",
        allergens: ["milk", "fish"],
        dineInOnly: true,
      },
      {
        id: "lamb-shoulder",
        name: "Slow-roast lamb shoulder",
        price,
        description: "White beans, rosemary, preserved lemon",
        allergens: ["sulphites"],
      },
      {
        id: "roast-cauliflower",
        name: "Hearth-roasted cauliflower",
        price,
        description: "Tahini, pomegranate, soft herbs",
        diet: "vegan",
        allergens: ["sesame"],
      },
      {
        id: "oak-mushrooms",
        name: "Oak-grilled mushrooms",
        price,
        description: "Soft polenta, aged cheddar, thyme",
        diet: "vegetarian",
        allergens: ["milk"],
      },
    ],
  },
  {
    id: "sides",
    name: "Sides",
    summary: "Enough to share, if you must.",
    items: [
      {
        id: "crispy-potatoes",
        name: "Crispy potatoes",
        price,
        description: "Rosemary salt, garlic mayonnaise",
        diet: "vegetarian",
        allergens: ["egg", "mustard"],
      },
      {
        id: "grilled-greens",
        name: "Grilled greens",
        price,
        description: "Lemon, chilli, olive oil",
        diet: "vegan",
        allergens: [],
      },
      {
        id: "charred-cabbage",
        name: "Charred cabbage",
        price,
        description: "Caraway butter, toasted breadcrumbs",
        diet: "vegetarian",
        allergens: ["gluten", "milk"],
      },
      {
        id: "winter-leaves",
        name: "Winter leaves",
        price,
        description: "Apple, shallot, mustard dressing",
        diet: "vegan",
        allergens: ["mustard", "sulphites"],
      },
    ],
  },
  {
    id: "desserts",
    name: "Desserts",
    summary: "The fire stays lit for these too.",
    items: [
      {
        id: "honey-tart",
        name: "Burnt honey tart",
        price,
        description: "Crème fraîche, sea salt",
        diet: "vegetarian",
        allergens: ["gluten", "milk", "egg"],
      },
      {
        id: "baked-apple",
        name: "Ember-baked apple",
        price,
        description: "Oat crumble, vanilla custard",
        diet: "vegetarian",
        allergens: ["gluten", "milk", "egg"],
      },
      {
        id: "chocolate-pot",
        name: "Dark chocolate pot",
        price,
        description: "Olive oil, sea salt",
        diet: "vegan",
        allergens: ["soy"],
      },
      {
        id: "pear-sorbet",
        name: "Roast pear sorbet",
        price,
        description: "Ginger, lime",
        diet: "vegan",
        allergens: [],
        dineInOnly: true,
      },
    ],
  },
  {
    id: "drinks",
    name: "Drinks",
    summary: "Made here, without alcohol.",
    items: [
      {
        id: "smoked-lemonade",
        name: "Smoked lemonade",
        price,
        description: "Charred lemon, thyme, honey",
        diet: "vegetarian",
        allergens: [],
      },
      {
        id: "rosemary-soda",
        name: "Apple and rosemary soda",
        price,
        description: "Pressed apple, rosemary, soda",
        diet: "vegan",
        allergens: [],
      },
      {
        id: "spiced-apple",
        name: "Hot spiced apple",
        price,
        description: "Clove, orange, star anise",
        diet: "vegan",
        allergens: [],
        dineInOnly: true,
      },
    ],
  },
] as const satisfies readonly MenuSection[];

export type MenuItemId = (typeof menu)[number]["items"][number]["id"];

/** Every dish, in menu order. */
export const menuItems: readonly MenuItem[] = menu.flatMap(
  (section): readonly MenuItem[] => section.items,
);

/** Finds a dish by id, e.g. one read from an order or sent by a browser. */
export function findMenuItem(id: string): MenuItem | undefined {
  return menuItems.find((item) => item.id === id);
}

/**
 * The labels shown on a dish. "Gluten-free" follows from its allergens, so
 * the two can't disagree.
 */
export function menuItemLabels(item: MenuItem): string[] {
  return [
    item.chefsPick && "Chef’s pick",
    item.diet === "vegan" && "Vegan",
    item.diet === "vegetarian" && "Vegetarian",
    !item.allergens.includes("gluten") && "Gluten-free",
  ].filter((label) => label !== false && label !== undefined);
}
