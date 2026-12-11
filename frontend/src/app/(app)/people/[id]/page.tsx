"use client";

import { use } from "react";
import { PersonProfile } from "@/components/PersonProfile";
import { useShell } from "@/components/Shell";
import { LinkText, PageHeader } from "@/components/ui";

export default function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { user } = useShell();
  return (
    <>
      <PageHeader title="Employee profile" intro={<LinkText href={user.role === "Manager" ? "/overview" : "/people"}>Back to the list</LinkText>} />
      <PersonProfile personId={id} self={user.person_id === id && user.role === "Employee"} />
    </>
  );
}
