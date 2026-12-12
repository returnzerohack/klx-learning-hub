"use client";

import { Suspense } from "react";
import { CopilotWorkspace } from "@/features/copilot/CopilotWorkspace";

export default function CopilotPage() {
  return (
    <Suspense fallback={null}>
      <CopilotWorkspace />
    </Suspense>
  );
}
