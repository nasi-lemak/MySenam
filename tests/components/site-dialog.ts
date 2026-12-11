import { act, fireEvent, screen, within } from "@testing-library/react";

/**
 * The site's own dialogs (`useConfirm`, `useAskText`; docs/development/design-system.md#confirming), answered as a person
 * answers them: the last button goes ahead, the first keeps things as they are. Each returns what the dialog said.
 */

/** The dialog open now, with what it says (its title, its body, the field's label). */
export function siteDialog(): { element: HTMLElement; said: string } {
  const element = screen.getByRole("dialog");
  return { element, said: element.textContent ?? "" };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

/** Go ahead: the dialog's last button. */
export async function goAhead(): Promise<string> {
  const { element, said } = siteDialog();
  const buttons = within(element).getAllByRole("button");
  await act(async () => {
    fireEvent.click(buttons[buttons.length - 1]);
    await settle();
  });
  return said;
}

/** Keep things as they are: the dialog's first button. */
export async function keepAsIs(): Promise<string> {
  const { element, said } = siteDialog();
  await act(async () => {
    fireEvent.click(within(element).getAllByRole("button")[0]);
    await settle();
  });
  return said;
}

/** Type an answer into the dialog's field and send it. */
export async function answer(text: string): Promise<string> {
  const { element, said } = siteDialog();
  const field = element.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
  if (!field) throw new Error("The dialog has no field to answer.");
  await act(async () => {
    fireEvent.change(field, { target: { value: text } });
  });
  await act(async () => {
    fireEvent.submit(element.querySelector("form")!);
    await settle();
  });
  return said;
}
