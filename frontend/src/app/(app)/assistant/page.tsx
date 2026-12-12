"use client";

import { Suspense } from "react";
import { AssistantWorkspace } from "@/features/assistant/AssistantWorkspace";

export default function AssistantPage() {
  return (
    <Suspense fallback={null}>
      <AssistantWorkspace />
    </Suspense>
  );
}
