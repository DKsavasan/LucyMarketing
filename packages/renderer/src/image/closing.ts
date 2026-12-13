import { isRtl } from "../text/scripts.ts";
import type { BrandType } from "../text/typeface.ts";
import type { SafeArea } from "../safe-area.ts";
import type { OverlayText } from "../types.ts";
import type { AspectRatio, VisualSpec } from "@marketone/core";
import { mirror } from "./paint.ts";
import type { LogoSet } from "./logo.ts";
import { Stage, type Geometry } from "./stage.ts";

/** The last frame of a carousel or video: logo, offer and button on the brand's colour, with room around them. */
export function closingGeometry(
  i: { aspect: AspectRatio; overlay: VisualSpec["overlay"]; type: BrandType; logo: LogoSet | null; name: string; safeZones: boolean; safeArea?: SafeArea | null },
  text: OverlayText,
  withPhoto: boolean,
): Geometry {
  const s = new Stage({ ...i, text, logoAspect: i.logo?.aspect ?? null, overlay: { ...i.overlay, headlineScale: "l" }, busy: () => 0 });
  const { W, H, scale } = s;
  const m = scale.margin;
  const vertical = s.aspect === "9:16";
  const wide = s.aspect === "16:9" || s.aspect === "1.91:1";
  const top = vertical ? s.safe.top : wide ? m * 0.9 : m;
  const bottom = vertical ? s.safe.bottom : H - (wide ? m * 0.9 : m);

  const panelWidth = withPhoto && wide ? Math.round(W * 0.54) : W;
  const panelHeight = withPhoto && !wide ? Math.round(vertical ? Math.min(H * 0.58, bottom - H * 0.08) : H * 0.56) : H;
  const end = withPhoto && !wide ? panelHeight - (vertical ? 70 : m) : bottom;
  const left = vertical ? s.safe.left : m;
  const right = withPhoto && wide ? panelWidth - m * 0.8 : vertical ? s.safe.lowerRight : W - m;
  const width = right - left;

  const mark = s.signature(scale.logo * 1.2, width * 0.5);
  const actions = s.actions(width, scale.label * (wide ? 1.05 : 1.12));
  const free = end - top - mark.height - actions.height;
  const stack = s.stack({ width: wide && !withPhoto ? width * 0.78 : width, height: free - scale.sub * 3.2, headline: s.headlineMax(withPhoto ? 0.92 : 1.12), lines: 4, actions: false });
  const signed = mark.at(left, top, "panel");
  const y = end - actions.height - (actions.empty ? 0 : scale.sub * 1.6) - stack.height;
  const photo = withPhoto ? (wide ? { x: panelWidth, y: 0, width: W - panelWidth, height: H } : { x: 0, y: panelHeight, width: W, height: H - panelHeight }) : { x: 0, y: 0, width: W, height: H };
  const body = stack.place(left, y);
  const row = actions.place(left, end - actions.height);
  const geometry: Geometry = {
    photo,
    shapes: [{ box: { x: 0, y: 0, width: panelWidth, height: panelHeight }, fill: "panel", radius: 0, lift: false }],
    groups: [{ backdrop: "panel", placed: [...signed.placed, ...body.placed, ...row.placed], buttons: [...body.buttons, ...row.buttons] }],
    logo: signed.logo,
  };
  return isRtl(text.headline) ? mirror(geometry, W) : geometry;
}
