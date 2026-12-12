# Lucy design brief

**The product is called Lucy** (decided 12 December 2026). Every word a user sees says Lucy: logo, wordmark, page titles, emails, footers. "MarketOne" survives only in internal package names such as @marketone/ui. Lucy is a name, so write "Lucy moved $15 a day", not "Lucy AI" or "the Lucy platform", and never give it a face, an avatar or a pronoun (repeat the name or rephrase). Live address: https://app.heylucy.app

## The idea
One ad idea becomes five platform-shaped ads. The app is the light table where that happens, and it **wears the customer's brand**: one hue drives every colour in the interface, and when the website scan finishes, the whole app re-tints to the brand it just read. Chrome stays quiet so the ads, the platforms and the verdict carry the colour.

## Signature element: the Lineup
Frames in their true ad shapes (9:16, 4:5, 1:1, 1.91:1, 16:9) standing on one shared baseline. It is the logo mark, the sign-in hero, the loading state (frames settle into shape), the empty state (empty frames waiting for an ad), the generation progress, the ad review and the publish timeline. Nothing else on screen competes with it.

## Colour
- One input: `--brand` (hex). The app derives `--h` (hue) and a capped chroma from it in OKLCH. Before a brand exists it is Lucy petrol `#00606B`.
- Neutrals are never plain grey: ground, surface, line and ink are fixed-lightness OKLCH steps with a trace (0.004 to 0.014) of the brand hue. Lightness is fixed, so contrast holds for any brand.
- `--accent` is the brand colour, lightness-clamped so text on it passes AA. Near-black or near-white brands fall back to ink.
- Status: good (green), warn (amber), bad (red), learning (hatched neutral). Always paired with a word and a shape, never colour alone, because the brand colour may itself be red or green.
- Platform colours appear only as platform marks and data series.
- Light and dark are both designed. Light is default.

## Type
One variable family, **Archivo**, used along its width axis, because width is what changes between ad formats.
- Wide (wdth 118 to 125, wght 620 to 700, tracking -0.02em): the verdict, page titles, big numbers.
- Normal (wdth 100): interface and reading text, 15px base, 1.5 line height.
- Condensed (wdth 80 to 88): dense tables and axis labels, tabular figures.
Scale: 12, 13, 15, 17, 20, 26, 34, 46, 64. Sentence case everywhere. No all-caps labels, no eyebrow labels, no monospace outside real code, no middle-dot chains, no arrows appended to links, no single accented word in a headline.

## Layout
- Left aligned. Content sits directly on the ground; a surface is used only for a real object (an ad, an action you can take, a sheet, a table). Never a grid of identical cards.
- One main action per screen, bottom right on desktop, pinned bottom on mobile.
- Radius follows hierarchy: sheets 22, panels 14, controls 10, chips 6, media frames 8 (phone frames use the device's own). Shadows only on things that float.
- Sidebar 228px, collapses to a rail; bottom tab bar on mobile. Max reading width 72ch. Tables and galleries use the full width.

## Motion
- Frames settle: 420ms, spring with no overshoot past 2%. Numbers count only when they change. The brand re-tint is one 900ms cross-fade, once.
- Everything else: 140ms for feedback, 220ms for panels. No entrance animation on page sections, no hover lift on rows. `prefers-reduced-motion` removes all movement.

## Charts
Recharts themed from tokens. Trend lines 2px, no gridline boxes, direct labels over legends, hatching for days that can still change. Platform series use validated colours distinct in both themes (TikTok and X must not both be black).

## Words
Plain verbs, the user's point of view, specific numbers. Buttons say what happens ("Publish to 3 platforms", "Pause this ad"). Errors say what went wrong and what to do. Empty screens offer the next step. Simulated data always shows a small Demo badge.
