"use client";

import { use } from "react";
import { useApi } from "@/hooks/use-api";
import { useCrumb, useShell } from "@/layouts/AppShell";
import { PersonProfile } from "@/features/people/PersonProfile";

export default function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { user } = useShell();
  const p = useApi<{ person: { name: string } }>(`/api/people/${id}`);
  useCrumb(p.data?.person.name);
  return <PersonProfile personId={id} self={user.person_id === id && user.role === "Employee"} />;
}
