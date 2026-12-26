import { describe, expect, it } from "vitest";
import { CLOSED, menuReducer, type MenuAction, type MenuState } from "../profile-menu-state";

const run = (actions: MenuAction[], start: MenuState = CLOSED, count = 3) =>
  actions.reduce((s, a) => menuReducer(s, a, count), start);
const open = run([{ type: "tileClick" }]);

describe("profile menu", () => {
  it("opens on a click with the first item focused, and a second click closes it", () => {
    expect(open).toEqual({ open: true, active: 0, focus: "item" });
    expect(run([{ type: "tileClick" }], open)).toEqual({ open: false, active: 0, focus: "tile" });
  });

  it("Escape closes it and returns focus to the tile", () => {
    expect(run([{ type: "itemKey", key: "Escape" }], open)).toEqual({ open: false, active: 0, focus: "tile" });
    expect(run([{ type: "tileKey", key: "Escape" }], open)).toMatchObject({ open: false, focus: "tile" });
  });

  it("an outside click closes it without moving focus", () => {
    expect(run([{ type: "outside" }], open)).toEqual({ open: false, active: 0, focus: "none" });
    expect(run([{ type: "outside" }])).toBe(CLOSED);
  });

  it("Tab closes it and keeps focus on the tile, so focus never leaves an open menu for the page", () => {
    expect(run([{ type: "itemKey", key: "Tab" }], open)).toMatchObject({ open: false, focus: "tile" });
    expect(run([{ type: "itemKey", key: "Tab", shift: true }], open)).toMatchObject({ open: false, focus: "tile" });
  });

  it("choosing an item or going to another page closes it", () => {
    expect(run([{ type: "select" }], open).open).toBe(false);
    expect(run([{ type: "navigated" }], open).open).toBe(false);
  });

  it("arrows move between items and wrap; Home and End jump", () => {
    const keys = (...k: string[]) => run(k.map((key) => ({ type: "itemKey", key }) as const), open).active;
    expect(keys("ArrowDown")).toBe(1);
    expect(keys("ArrowDown", "ArrowDown", "ArrowDown")).toBe(0);
    expect(keys("ArrowUp")).toBe(2);
    expect(keys("End")).toBe(2);
    expect(keys("End", "Home")).toBe(0);
  });

  it("ArrowDown or Enter on the tile opens at the first item; ArrowUp opens at the last", () => {
    expect(run([{ type: "tileKey", key: "ArrowDown" }])).toEqual({ open: true, active: 0, focus: "item" });
    expect(run([{ type: "tileKey", key: "Enter" }]).open).toBe(true);
    expect(run([{ type: "tileKey", key: "ArrowUp" }])).toEqual({ open: true, active: 2, focus: "item" });
  });

  it("keys do nothing while closed", () => {
    expect(run([{ type: "itemKey", key: "ArrowDown" }])).toBe(CLOSED);
    expect(run([{ type: "hover", index: 1 }])).toBe(CLOSED);
  });
});
