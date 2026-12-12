import { functions as brand } from "./brand.ts";
import { functions as plan } from "./plan.ts";
import { functions as generation } from "./generation.ts";
import { functions as publish } from "./publish.ts";
import { functions as results } from "./results.ts";
import { functions as demo } from "./demo.ts";
import { functions as learning } from "./learning.ts";
import { functions as system } from "./system.ts";

export const functions = [...brand, ...plan, ...generation, ...publish, ...results, ...demo, ...learning, ...system];
