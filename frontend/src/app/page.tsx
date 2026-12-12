"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getSession } from "@/services/http";

export default function Home() {
  const router = useRouter();
  useEffect(() => {
    const s = getSession();
    router.replace(!s ? "/login" : s.user.role === "Finance" ? "/requests" : "/dashboard");
  }, [router]);
  return null;
}
