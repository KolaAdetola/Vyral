/**
 * The profile menu's open/close and keyboard rules, kept pure so they can be tested without a
 * browser. The component applies `focus` after each step: "item" moves focus to items[active],
 * "tile" returns it to the profile tile, "none" leaves it where the user put it (an outside click).
 */
export interface MenuState {
  open: boolean;
  /** The highlighted item while open. */
  active: number;
  focus: "item" | "tile" | "none";
}

export type MenuAction =
  | { type: "tileClick" }
  | { type: "tileKey"; key: string }
  | { type: "itemKey"; key: string; shift?: boolean }
  | { type: "hover"; index: number }
  | { type: "outside" }
  | { type: "select" }
  | { type: "navigated" };

export const CLOSED: MenuState = { open: false, active: 0, focus: "none" };

export function menuReducer(state: MenuState, action: MenuAction, count: number): MenuState {
  const last = Math.max(0, count - 1);
  switch (action.type) {
    case "tileClick":
      return state.open ? { open: false, active: 0, focus: "tile" } : { open: true, active: 0, focus: "item" };
    case "tileKey":
      if (action.key === "ArrowDown" || action.key === "Enter" || action.key === " ") {
        return { open: true, active: 0, focus: "item" };
      }
      if (action.key === "ArrowUp") return { open: true, active: last, focus: "item" };
      if (action.key === "Escape" && state.open) return { open: false, active: 0, focus: "tile" };
      return state;
    case "itemKey": {
      if (!state.open) return state;
      switch (action.key) {
        case "ArrowDown":
          return { ...state, active: state.active >= last ? 0 : state.active + 1, focus: "item" };
        case "ArrowUp":
          return { ...state, active: state.active <= 0 ? last : state.active - 1, focus: "item" };
        case "Home":
          return { ...state, active: 0, focus: "item" };
        case "End":
          return { ...state, active: last, focus: "item" };
        // Escape and Tab close it and hand focus back to the tile, so focus never wanders into the
        // page behind an open menu.
        case "Escape":
        case "Tab":
          return { open: false, active: 0, focus: "tile" };
        default:
          return state;
      }
    }
    case "hover":
      return state.open ? { ...state, active: Math.min(Math.max(0, action.index), last), focus: "item" } : state;
    case "outside":
      return state.open ? { open: false, active: 0, focus: "none" } : state;
    case "select":
      return { open: false, active: 0, focus: "none" };
    case "navigated":
      return state.open ? { open: false, active: 0, focus: "none" } : state;
  }
}
