"use client";

import { useEffect } from "react";
import { announce } from "@/components/ui/Announcer";

/**
 * Says a staff screen's outcome as it appears (docs/development/design-system.md#announcing): pass the notice or the
 * error the screen shows, and each new one is read to a screen reader through the site's one live region. For words
 * shown only visually: one already in a live region (a `FormError`, `role="alert"` or `role="status"`) is read
 * without this, and passing it as well would say it twice.
 */
export function useAnnounce(said: string | null | undefined | false): void {
  useEffect(() => {
    if (said) announce(said);
  }, [said]);
}
