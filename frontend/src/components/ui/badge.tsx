import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 whitespace-nowrap rounded-[var(--radius-badge)] border px-1.5 py-0.5 text-2xs font-medium [&_svg]:size-3.5 [&_svg]:shrink-0",
  {
    variants: {
      tone: {
        neutral: "border-line bg-subtle text-ink-2",
        teal: "border-teal-100 bg-teal-50 text-teal-800",
        ok: "border-transparent bg-ok-50 text-ok-700",
        warn: "border-transparent bg-warn-50 text-warn-700",
        crit: "border-transparent bg-crit-50 text-crit-700",
        info: "border-transparent bg-info-50 text-info",
        unres: "border-transparent bg-unres-50 text-unres",
        outline: "border-line-strong bg-surface text-ink",
        navy: "border-transparent bg-navy text-white",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

function Badge({ className, tone, ...props }: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}

export { Badge, badgeVariants };
