"use client";

import { useActionState, useState } from "react";
import { createWorkspaceSchema, WORKSPACE_NAME_MAX, type WorkspacePurpose } from "@vywal/shared";
import { createWorkspace, type CreateWorkspaceState } from "@/app/welcome/actions";
import { Alert, Button, Input, Label, cx } from "@/components/ui";

const PURPOSES: { value: WorkspacePurpose; label: string; sub: string }[] = [
  { value: "OWN", label: "My own content", sub: "You post as yourself" },
  { value: "CLIENT", label: "A client", sub: "You manage accounts for someone else" },
  { value: "TEAM", label: "A team or agency", sub: "Several people work on the same accounts" },
];

/** The design's "Create your first workspace" form (design/source/app.dc.html, s.createws). */
export function WorkspaceForm() {
  const [name, setName] = useState("");
  const [purpose, setPurpose] = useState<WorkspacePurpose>("OWN");
  const [state, action, pending] = useActionState<CreateWorkspaceState, FormData>(createWorkspace, {});

  // Same schema as the server action; the button stays off until it passes.
  const check = createWorkspaceSchema.safeParse({ name, purpose });
  const nameError = name.trim() && !check.success ? check.error.issues[0]?.message : undefined;

  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ws-name">Workspace name</Label>
        <Input
          id="ws-name"
          name="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Ada Creates"
          maxLength={WORKSPACE_NAME_MAX + 20}
          autoComplete="organization"
          autoFocus
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? "ws-name-error" : undefined}
        />
        {nameError ? (
          <p id="ws-name-error" className="text-[13px] text-err">
            {nameError}
          </p>
        ) : null}
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-xs text-muted">Who is it for?</legend>
        {PURPOSES.map((p) => {
          const on = purpose === p.value;
          return (
            <label
              key={p.value}
              className={cx(
                "flex min-h-14 cursor-pointer items-center gap-3 border px-3.5 py-3",
                "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent",
                on ? "border-accent bg-accent/8" : "border-divider hover:bg-foreground/7",
              )}
            >
              <input
                type="radio"
                name="purpose"
                value={p.value}
                checked={on}
                onChange={() => setPurpose(p.value)}
                className="sr-only"
              />
              <span
                aria-hidden
                className={cx(
                  "size-[18px] shrink-0 rounded-full border-[1.5px] shadow-[inset_0_0_0_4px_var(--color-background)]",
                  on ? "border-accent bg-accent" : "border-divider",
                )}
              />
              <span className="flex flex-col">
                <span className="font-medium">{p.label}</span>
                <span className="text-[13px] text-muted">{p.sub}</span>
              </span>
            </label>
          );
        })}
      </fieldset>

      {state.error ? <Alert tone="danger">{state.error}</Alert> : null}

      <Button type="submit" className="w-full" disabled={!check.success || pending}>
        {pending ? "Creating workspace…" : "Create workspace"}
      </Button>
    </form>
  );
}
