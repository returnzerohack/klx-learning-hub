"use client";

import { useShell } from "@/layouts/AppShell";
import { PageHeader } from "@/layouts/PageHeader";
import { PersonProfile } from "@/features/people/PersonProfile";

export default function MyLearningPage() {
  const { user } = useShell();
  return (
    <>
      <PageHeader title="My learning" description="Your obligations with their evidence, recommendations, certifications, requests, platform access and learning history." />
      <PersonProfile personId={user.person_id} self />
    </>
  );
}
