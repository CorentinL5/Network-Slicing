import type { VendorAdapter } from "../network/model";
import { ciscoAdapter } from "./cisco";

export const vendors: Record<string, VendorAdapter> = {
  [ciscoAdapter.id]: ciscoAdapter,
};
