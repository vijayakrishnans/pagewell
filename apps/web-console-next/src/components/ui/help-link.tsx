"use client";

import { CircleHelp } from "lucide-react";
import { helpUrl } from "@/lib/app-config";

type HelpPage = Parameters<typeof helpUrl>[0];

/** A link to the help page about this part of the app, on Pagewell's site, in a new tab (PW-78). */
export function HelpLink({ page, label = "Help" }: { page: HelpPage; label?: string }) {
  return (
    <a
      href={helpUrl(page)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      data-testid="help-link"
    >
      <CircleHelp className="h-4 w-4" aria-hidden="true" />
      {label}
    </a>
  );
}
