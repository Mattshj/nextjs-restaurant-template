import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Text input styled like the other Hearthwick fields: cream fill, 14px
 * radius, 52px tall, 16px text (which also stops iOS zooming on focus).
 * Focus uses the global `:focus-visible` outline. Invalid fields get a
 * tangerine ring, as the booking form's date button does.
 */
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-13 w-full min-w-0 rounded-lg bg-background px-3.5 text-base font-medium text-foreground placeholder:font-normal placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:ring-2 aria-invalid:ring-primary",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
