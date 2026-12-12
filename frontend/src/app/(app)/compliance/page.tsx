"use client";

import { Suspense } from "react";
import { ComplianceCenter } from "@/features/compliance/ComplianceCenter";

export default function CompliancePage() {
  return (
    <Suspense fallback={null}>
      <ComplianceCenter />
    </Suspense>
  );
}
