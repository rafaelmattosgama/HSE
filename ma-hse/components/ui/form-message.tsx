import type { ComponentPropsWithoutRef } from "react";

export type FormMessageTone = "error" | "status";

type FormMessageProps = ComponentPropsWithoutRef<"p"> & {
  tone?: FormMessageTone;
};

/**
 * One-line form feedback that screen readers announce.
 * Errors use role="alert" (read immediately); everything else uses role="status" (read politely).
 * Use "status" when the same message state can hold either a success or an error.
 * Styling stays with the caller.
 */
export function FormMessage({ tone = "status", ...props }: FormMessageProps) {
  return <p role={tone === "error" ? "alert" : "status"} {...props} />;
}
