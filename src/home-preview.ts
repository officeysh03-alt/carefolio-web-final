import { addYears, type Device } from "./domain.ts";
import { catalogForDevice } from "./product-catalog.ts";
import { getProductSupport } from "./product-support.ts";
import { recommendResalePrice } from "./resale-estimate.ts";

// Immutable scenario inputs. Never seed a device, receipt or market observation
// into the visitor's records. The dated catalogue and policy come from the same
// tables that power a real device's product research panel.
const purchaseDate = "2026-05-24";
const scenarioDate = "2026-12-06";
const normalPriceWon = 100000;

export function homePreview(repairWon = 30000) {
  const keyboard: Device = {
    id: "preview-only-mx-keys-s",
    model: "MX Keys S",
    name: "MX Keys S",
    category: "keyboard",
    brand: "Logitech",
    country: "대한민국",
    condition: "new",
    purchaseDate,
    purchasePriceUnknown: true,
    store: "",
    price: 0,
    serial: "",
    repairs: [],
    warranty: [],
    demo: true,
    profile: {
      grade: "good",
      usage: "",
      issues: "",
      inputMethod: "manual",
      resaleCondition: { level: "functional", repairCostWon: repairWon },
    },
  };
  const support = getProductSupport(keyboard);
  const resale = recommendResalePrice(
    keyboard,
    [],
    undefined,
    scenarioDate,
    normalPriceWon,
  );
  const earbuds = {
    brand: "Apple",
    category: "audio",
    name: "AirPods Pro 2",
    model: "AirPods Pro 2 · A3047",
  } as const;
  const part = catalogForDevice(earbuds).parts[0];
  return {
    keyboard: keyboard.name,
    purchaseDate,
    normalPriceWon,
    repairWon,
    resale,
    earbuds: earbuds.model,
    part,
    serviceUrl: support.serviceUrl,
    serviceLabel: support.serviceLabel,
    policy: support.policy,
    expiry: support.policy
      ? addYears(purchaseDate, support.policy.years)
      : undefined,
  };
}
