/**
 * A form's error, as a screen reader knows one (docs/development/design-system.md#forms): `role="alert"`, so it is
 * read the moment it appears, with an `id` the fields it concerns point to (`aria-describedby`) while they are marked
 * `aria-invalid`. Renders nothing without a message.
 */
export function FormError({ id, message, className = "" }: { id: string; message: string | null | undefined; className?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className={`rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-sm font-medium text-danger ${className}`.trim()}>
      {message}
    </p>
  );
}

/** The attributes for a field the error at `errorId` concerns, while there is one. */
export function invalidProps(errorId: string, message: string | null | undefined): { "aria-invalid"?: true; "aria-describedby"?: string } {
  return message ? { "aria-invalid": true, "aria-describedby": errorId } : {};
}
