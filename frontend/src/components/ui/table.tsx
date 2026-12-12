import * as React from "react";
import { cn } from "@/lib/utils";

function TableWrap({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("relative w-full overflow-x-auto", className)} {...props} />;
}

function Table({ className, ...props }: React.ComponentProps<"table">) {
  return <table className={cn("w-full caption-bottom border-collapse text-sm", className)} {...props} />;
}

function THead({ className, ...props }: React.ComponentProps<"thead">) {
  return <thead className={cn("[&_tr]:border-b [&_tr]:border-line", className)} {...props} />;
}

function TBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return <tbody className={cn("[&_tr:last-child]:border-0", className)} {...props} />;
}

function TR({ className, ...props }: React.ComponentProps<"tr">) {
  return <tr className={cn("border-b border-line transition-colors data-[state=selected]:bg-teal-50", className)} {...props} />;
}

function TH({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      className={cn("h-9 whitespace-nowrap bg-subtle px-3 text-left align-middle text-2xs font-medium text-ink-2 first:pl-5 last:pr-5 [&.num]:text-right", className)}
      {...props}
    />
  );
}

function TD({ className, ...props }: React.ComponentProps<"td">) {
  return <td className={cn("px-3 py-2.5 align-middle first:pl-5 last:pr-5 [&.num]:text-right [&.num]:tnum", className)} {...props} />;
}

export { TableWrap, Table, THead, TBody, TR, TH, TD };
