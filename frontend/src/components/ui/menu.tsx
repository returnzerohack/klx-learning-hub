"use client";

import * as React from "react";
import { DropdownMenu as M, Popover as Pv } from "radix-ui";
import { cn } from "@/lib/utils";

const DropdownMenu = M.Root;
const DropdownMenuTrigger = M.Trigger;

function DropdownMenuContent({ className, align = "end", ...props }: React.ComponentProps<typeof M.Content>) {
  return (
    <M.Portal>
      <M.Content
        align={align}
        sideOffset={6}
        className={cn("z-50 min-w-52 rounded-[var(--radius-control)] border border-line bg-surface p-1 shadow-[var(--shadow-pop)] data-[state=open]:animate-pop", className)}
        {...props}
      />
    </M.Portal>
  );
}

function DropdownMenuItem({ className, ...props }: React.ComponentProps<typeof M.Item>) {
  return (
    <M.Item
      className={cn("flex cursor-default select-none items-center gap-2 rounded-md px-2 py-1.5 text-sm text-ink outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-subtle [&_svg]:size-4 [&_svg]:text-ink-2", className)}
      {...props}
    />
  );
}

function DropdownMenuLabel({ className, ...props }: React.ComponentProps<typeof M.Label>) {
  return <M.Label className={cn("px-2 py-1.5 text-2xs text-ink-2", className)} {...props} />;
}

function DropdownMenuSeparator({ className, ...props }: React.ComponentProps<typeof M.Separator>) {
  return <M.Separator className={cn("-mx-1 my-1 h-px bg-line", className)} {...props} />;
}

const Popover = Pv.Root;
const PopoverTrigger = Pv.Trigger;
const PopoverAnchor = Pv.Anchor;

function PopoverContent({ className, align = "end", ...props }: React.ComponentProps<typeof Pv.Content>) {
  return (
    <Pv.Portal>
      <Pv.Content
        align={align}
        sideOffset={6}
        className={cn("z-50 w-80 rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-pop)] focus:outline-none data-[state=open]:animate-pop", className)}
        {...props}
      />
    </Pv.Portal>
  );
}

export {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
  Popover, PopoverTrigger, PopoverAnchor, PopoverContent,
};
