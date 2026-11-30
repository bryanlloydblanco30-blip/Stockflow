export type Page =
  | "start"
  | "home"
  | "sell"
  | "stock"
  | "restock"
  | "reports"
  | "utang"
  | "states"
  | "adjust"
  | "history"
  | "alerts"
  | "settings";

export type Navigate = (page: Page) => void;
