"use client";

import * as React from "react";
import { api } from "@/services/http";
import { useAction } from "@/hooks/use-api";
import { useShell } from "@/layouts/AppShell";
import { Button } from "@/components/ui/button";
import { Input, Label, FieldError } from "@/components/ui/input";
import { Segmented } from "@/components/ui/misc";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MethodNote } from "@/components/data/states";
import type { Course } from "@/types/api";
import { CoursePicker } from "./CoursePicker";

type AsgType = "Mandatory" | "Recommendation";

/** Manager action: assign a mandatory course or send a recommendation to one direct report.
 *  The backend (POST /api/assignments) enforces the Manager role and the direct-report rule. */
export function AssignTrainingDialog({ open, onOpenChange, person, onAssigned }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  person: { person_id: string; name: string };
  onAssigned?: () => void;
}) {
  const { meta, refreshNotifications } = useShell();
  const act = useAction();
  const [course, setCourse] = React.useState<Course | null>(null);
  const [type, setType] = React.useState<AsgType>("Mandatory");
  const [target, setTarget] = React.useState("");
  const [err, setErr] = React.useState<string | null>(null);

  // Reset each time the dialog opens; default the target date to 60 days after the reference date.
  React.useEffect(() => {
    if (!open) return;
    setCourse(null);
    setType("Mandatory");
    setErr(null);
    const base = meta?.reference_date ? new Date(meta.reference_date + "T00:00:00") : new Date();
    base.setDate(base.getDate() + 60);
    setTarget(base.toISOString().slice(0, 10));
  }, [open, meta?.reference_date]);

  const submit = async () => {
    if (!course) return setErr("Choose a course.");
    if (type === "Mandatory" && !target) return setErr("A mandatory assignment needs a target date.");
    setErr(null);
    const r = await act.run(
      () => api<{ created: boolean; assignment_id: string | null }>("/api/assignments", {
        body: { person_id: person.person_id, course_id: course.course_id, type, target_date: type === "Mandatory" ? target : null },
      }),
      (r) => r.created
        ? `${type === "Mandatory" ? "Training assigned" : "Recommendation sent"} to ${person.name}. They were notified.`
        : `${person.name} already has “${course.title}” assigned; nothing changed.`,
    );
    if (r) {
      refreshNotifications();
      onAssigned?.();
      onOpenChange(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Assign training</DialogTitle>
          <DialogDescription>Assign a course to {person.name}.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor="assign-course">Course</Label>
            <CoursePicker id="assign-course" value={course} onChange={setCourse} inline />
          </div>
          <div className="space-y-1">
            <Label>Type</Label>
            <Segmented label="Assignment type" value={type} onChange={setType}
              options={[{ value: "Mandatory", label: "Mandatory" }, { value: "Recommendation", label: "Recommendation" }]} />
          </div>
          {type === "Mandatory" ? (
            <div className="space-y-1">
              <Label htmlFor="assign-target">Target date</Label>
              <Input id="assign-target" type="date" value={target} onChange={(e) => setTarget(e.target.value)} />
            </div>
          ) : (
            <MethodNote>A recommendation is optional for the employee and never affects compliance.</MethodNote>
          )}
          <FieldError>{err}</FieldError>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={act.busy}>Cancel</Button>
          <Button variant="primary" onClick={submit} loading={act.busy}>
            {type === "Mandatory" ? "Assign course" : "Send recommendation"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
