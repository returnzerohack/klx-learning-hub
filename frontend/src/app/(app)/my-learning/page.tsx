"use client";

import { useShell } from "@/layouts/AppShell";
import { PageHeader } from "@/layouts/PageHeader";
import { PersonProfile } from "@/features/people/PersonProfile";

export default function MyLearningPage() {
  const { user } = useShell();
  return (
    <>
      <PageHeader title="My learning" />
      <PersonProfile personId={user.person_id} self />
    </>
  );
}
