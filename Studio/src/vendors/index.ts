import type { VendorAdapter } from "../network/model.ts";
import { ciscoAdapter } from "./cisco.ts";
import { otherVendors } from "./otherVendors.ts";
import { serverAdapters } from "./servers.ts";
import { fortigateAdapter } from "./fortigate.ts";
export const vendors: Record<string, VendorAdapter> = Object.fromEntries(
  [
    ciscoAdapter,
    ...otherVendors.filter((adapter) => adapter.id !== "fortinet"),
    fortigateAdapter,
    ...serverAdapters,
  ].map((adapter) => [adapter.id, adapter]),
);
