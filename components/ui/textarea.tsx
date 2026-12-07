import * as React from "react";

import { cn } from "@/lib/utils";

/** Multi-line version of {@link Input}, growing with its content. */
function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-24 w-full rounded-lg bg-background px-3.5 py-3 text-base font-medium text-foreground placeholder:font-normal placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:ring-2 aria-invalid:ring-primary",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
