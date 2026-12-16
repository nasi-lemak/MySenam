import { describe, expect, it } from "vitest";
import { PLAYER_CARD, PLAYER_PANEL, PLAYER_RECORD, PLAYER_LIST, PLAYER_CLICKABLE, playerChip } from "@/components/ui/player-surface";

describe("shared player surfaces", () => {
  it("uses the established semantic colours for record and list surfaces", () => {
    for (const recipe of [PLAYER_CARD, PLAYER_PANEL, PLAYER_RECORD, PLAYER_LIST]) {
      expect(recipe).toContain("bg-surface");
      expect(recipe).toContain("border-line");
      expect(recipe).not.toContain("bg-white");
    }
    expect(PLAYER_LIST).toContain("divide-line");
    expect(PLAYER_RECORD).toContain("p-4");
  });
  it("keeps interactive filter chips at customer touch height and visibly distinct", () => {
    for (const selected of [true, false]) {
      expect(playerChip(selected)).toContain("min-h-11");
      expect(playerChip(selected)).toContain("focus-visible:outline-focus");
      expect(playerChip(selected)).toContain("motion-reduce:transition-none");
    }
    expect(playerChip(true)).toContain("bg-primary text-white");
    expect(playerChip(false)).toContain("bg-surface text-fg-muted");
    expect(PLAYER_CLICKABLE).toContain("focus-visible:outline-focus");
  });
});
