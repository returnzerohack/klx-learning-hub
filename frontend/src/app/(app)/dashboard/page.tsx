"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useShell } from "@/layouts/AppShell";
import { TrainingDashboard } from "@/features/dashboard/TrainingDashboard";
import { ManagerDashboard } from "@/features/dashboard/ManagerDashboard";
import { EmployeeDashboard } from "@/features/dashboard/EmployeeDashboard";

export default function DashboardPage() {
  const { user } = useShell();
  const router = useRouter();
  useEffect(() => {
    if (user.role === "Finance") router.replace("/requests");
  }, [user, router]);
  if (user.role === "Training") return <TrainingDashboard />;
  if (user.role === "Manager") return <ManagerDashboard />;
  if (user.role === "Employee") return <EmployeeDashboard />;
  return null;
}
