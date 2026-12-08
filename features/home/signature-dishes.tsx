import Image from "next/image";

import { SectionHeader } from "@/components/section-header";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { featuredDishes } from "@/lib/data/dishes";

import { dishPhotos } from "./photos";

/**
 * "From the hearth": featured dishes. The section id is the target of the
 * "Menu" and "View the menu" links until a full menu page exists.
 */
export function SignatureDishes() {
  return (
    <section
      id="menu"
      aria-labelledby="menu-title"
      className="page-container flex scroll-mt-6 flex-col gap-7 pb-22"
    >
      <SectionHeader
        id="menu-title"
        title="From the hearth"
        action={{ label: "Full menu & allergens", href: "/menu" }}
      />
      <ul className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {featuredDishes.map((dish) => (
          <li key={dish.name}>
            <DishCard dish={dish} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function DishCard({ dish }: { dish: (typeof featuredDishes)[number] }) {
  const photo = dishPhotos[dish.name];
  return (
    <Card className="h-full">
      <div className="relative h-60 overflow-hidden rounded-inset bg-accent">
        <Image
          src={photo.src}
          alt={photo.alt}
          fill
          sizes="(min-width: 1024px) 33vw, (min-width: 768px) 50vw, 100vw"
          placeholder="blur"
          className="object-cover"
        />
      </div>
      <CardHeader>
        <div className="flex justify-between gap-3">
          <CardTitle>{dish.name}</CardTitle>
          <p className="font-semibold">{dish.price}</p>
        </div>
        <CardDescription>{dish.description}</CardDescription>
      </CardHeader>
      <CardFooter className="mt-auto">
        <ul aria-label="Labels" className="flex flex-wrap gap-1.5">
          {dish.labels.map((label) => (
            <li key={label}>
              <Badge variant="subtle" size="sm">
                {label}
              </Badge>
            </li>
          ))}
        </ul>
      </CardFooter>
    </Card>
  );
}
