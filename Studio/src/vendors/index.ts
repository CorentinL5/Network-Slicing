import type { VendorAdapter } from "../network/model.ts";
import { ciscoAdapter } from "./cisco.ts";
import { otherVendors } from "./otherVendors.ts";
export const vendors: Record<string, VendorAdapter> = Object.fromEntries(
  [ciscoAdapter, ...otherVendors].map((adapter) => [adapter.id, adapter]),
);
