/**
 * "Share on WhatsApp": opens WhatsApp with a message ready, for the person to send to whichever chat or group they
 * choose. MySenam sends nothing and learns nothing of where it went. What goes in the message is the caller's to keep
 * to what may be passed on: never a link that manages something, a pass, a door code, or a child's name.
 */
export function WhatsAppShare({ text, label, testId, className }: { text: string; label: string; testId?: string; className?: string }) {
  return (
    <a
      href={`https://wa.me/?text=${encodeURIComponent(text)}`}
      target="_blank"
      rel="noopener noreferrer"
      className={className ?? "text-sm font-medium text-brand-700 underline"}
      data-testid={testId}
    >
      {label}
    </a>
  );
}
