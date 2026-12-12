# Lucy design references and moves

For Lucy's own screens, from the Vasa PANO library, checked against the code on 12 December 2026. It sharpens `docs/design-brief.md` and replaces nothing. Sizes are for 1440x900: check each one at 1280x720 and on a phone too. Learn from the references, never copy a design, logo or image into the repo.

## Shared direction
1. **The line is the stage.** Every key screen has one 2px ink baseline with frames standing on it. Make it the widest thing on the page. Progress lives on that line and nowhere else.
2. **One voice per screen.** One sentence is the largest thing: 64px when short, 46 when normal, 34 when long. All other text is 34 or smaller. Only a number that proves the sentence may be 46.
3. **Width tells the format.** Words inside a frame use that frame's letter width: 9:16 at 80, 4:5 at 90, 1:1 at 100, 16:9 at 118, 1.91:1 at 125. No other tool can do this, so use it often.
4. **Say each thing once.** One line and one button under an ad, one count for progress, one place for an amount. The rest is one click away.
5. **Colour has one job.** The brand colour fills the room or marks the one thing to do. Platform colours stay on marks, budget segments and the launch line. Anything waiting is the same picture at 45% opacity and 20% colour.
6. **Air above, weight below.** The sentence gets the space, the frames stand low, the main button is bottom right.
7. **One movement per screen, once.** Frames settle in 420ms, 60ms apart. Panels 220ms, feedback 140ms. Nothing else moves, and reduced motion shows the end state.

## Build these shared pieces first
| Piece | Where | What |
| --- | --- | --- |
| `sentenceType(text)` | new `apps/web/src/lib/sentence-type.ts` | Up to 40 characters `type-display`, up to 80 `type-verdict`, longer `type-verdict text-[clamp(22px,2.5vw,34px)] leading-[1.16]`. Used by composer, `SentenceLine`, plan headline and results verdict, so a sentence keeps its size from screen to screen. |
| `LineupFrame.line` | `packages/ui/src/signature/lineup.tsx` | `{ share: number; color?: string }` draws a 4px strip on the frame's bottom edge (colour default `var(--accent-ink)`, width changes in 420ms `ease-settle`). Draw it inside the frame, because the row clips anything below. Used by scan, making and launch. |
| `LineupFrame.dim` | same file | `opacity-45 saturate-[.2]`, back to full in 420ms. Used by launch. |
| `FrameWords` | new `packages/ui/src/signature/frame-words.tsx` | Text in a frame at the widths in point 3: weight 660, tracking -0.025em, bottom left, `p-[7cqw]`, at most 6 lines. Start from `size()` in `suggestion-lineup.tsx`. Used by composer and making. |

## 1. Sign-in
`app/(auth)/layout.tsx`, `components/auth/auth-hero.tsx`
- [Project What If posters](https://fiasco.design/project/we-the-curious/): one unit cut into many shapes reads as one campaign at once.
- 913.ai posters in an underpass (PANO `branding/913-ai-02`): the rail runs past both ends of the picture, so the row feels built into the place.
- [Anne Boysen hero](https://images.vasa.works/website-sections/anne-boysen-design-work-hero-design.webp): a flat deep ground makes pictures glow.
1. **Deep brand ground.** On the `<aside>`: `data-theme="dark"` instead of `auto`, and `bg-[color-mix(in_oklab,var(--accent)_68%,black)]` instead of `bg-accent-soft`. The four examples become deep red, blue, violet and green (white text has a contrast of 9.9 or more on all four). Add `shadow-[inset_0_0_0_1px_rgb(255_255_255/.14)]` over each ad, and use `bg-white` for the active example mark.
2. **Bigger sentence.** `text-[clamp(26px,min(6.1vw,10.5vh),88px)]`, still `max-w-[13ch]`. It closes the empty middle.
3. **Bigger ads.** Grid `lg:grid-cols-[minmax(380px,29%)_1fr]`, hero `lg:px-10`, Lineup `gap` 10. The tall frames grow from 256 to 284px.
4. **One line through the page.** Run the baseline to the right window edge: put `data-baseline` on the line in `lineup.tsx`, then `lg:[&_[data-baseline]]:-right-10` on this Lineup.
5. **The one movement.** When the last letter is typed, the caret drops to the line (260ms) and the five frames unfold from the left, 60ms apart, transform only. It replaces the jump from empty to filled frames.
6. **Shorter note:** "One sentence in. Five ads out, each made for its platform."

## 2. Website and brand scan
`components/onboarding/website.tsx`, `card.tsx`, `components/brand/brand-lineup.tsx`
- [Android colour theming](https://blog.google/products/android/android-12-beta): only the hue changes while everything else holds still, so the colour change is the event.
- [Processing state cards](https://x.com/ddynmcs/status/2112306911173353905): an exact count is easier to believe than a spinner.
- [Hulu colour proportions](https://images.vasa.works/slide-decks/hulus-brand-guidelines-2024--slide-31.jpeg): colours shown in the amounts they are used.
1. **Let it arrive.** Results now land all at once. In `card.tsx`, show them through a small queue, at least 650ms apart: logo, colours, product, voice, proof (about 3.5 seconds). Only when the page was opened during the scan; a later visit shows everything at once.
2. **Colours first, then the room.** Call `retint(main)` 120ms after the Colours frame fills, and hold the queue for those 900ms. The footer then says once: "Lucy now wears your colours."
3. **Progress on the line.** The frame being read gets `line={{ share: 1 }}`. Remove `ProgressLine` at the top right and keep its sentence at `text-lg`, changing in place. Give the waiting frames an `animationDelay` of `i * 120ms` so the row ripples.
4. **Wider row.** Let the Lineup leave the text column: `min-[1440px]:-mx-[100px]`, `height={385}`. Frames grow from 321 to about 380px.
5. **Captions carry the finding:** "5 colours", the product's name, "Nothing yet" for empty proof. Below `md` keep one short word.
6. **The address like the sentence.** In `website.tsx` replace the boxed field with the composer's look: `type-verdict` on one `border-b-2 border-ink`, button on the right under the line.

## 3. New campaign
`components/plan/composer.tsx`, `suggestion-lineup.tsx`, `plan-loading.tsx`
- [Xizt inquiry](https://images.vasa.works/website-sections/xizt-home-page-section-inquiry.jpeg): a whole form written as one large sentence.
- [Krea Agent](https://x.com/soulegit/status/2099853355946246549): one field, and the room reacts to it.
- West Loop posters (PANO `branding/west-loop-05`): plain words fitted to each shape already look like a campaign.
1. **Your words in five shapes.** From three letters on, the ideas fade (220ms) into five frames with the person's own sentence, live, through `FrameWords`, on `bg-accent`, `bg-accent-line`, `bg-accent-soft` and `bg-ink`. Heading: "Your words in each shape. The real ads come next." Tapping an idea does the same. "Show the ideas" brings them back.
2. **Frames stand on the floor.** `mt-auto` on the ideas section, `--H: clamp(200px, 36dvh, 330px)`. The line then sits about 110px above the window edge.
3. **Sentence at 64px** through `sentenceType`. Keep `rows={2}` so nothing jumps, and use the same helper in `SentenceLine`, so planning opens with the sentence in the same place and size.
4. **Goals beside the sentence.** Move "What should it bring you?" from the bottom to directly under the line, left of Make a plan, chips `h-8`. Nothing sits under the frames.
5. **Five ideas, not six.** `suggestions.slice(0, 5)`, `md:max-w-none`, reason `line-clamp-2`, and 126 becomes 110 in `size()`, because "December:" is cut off today.

## 4. Campaign plan
`components/plan/plan-board.tsx`, `money-section.tsx`, `people.tsx`, `packages/ui/src/signature/budget-bar.tsx`
- [Grafica Italia split bar](https://images.vasa.works/slide-decks/grafica-italia-2018--slide-13.jpeg): the split is the page, so you feel it before you read a number.
- [Digital Voices stacked bar](https://images.vasa.works/slide-decks/digital-voices-the-2025--slide-24.jpeg): number first, name second, both inside the block, the reason beside it.
- [Next culture guide](https://images.vasa.works/slide-decks/next-culture-guide-2022--slide-10.jpeg): small pictures set inside a sentence like words.
1. **Money before people.** Swap `<People>` and `<MoneySection>` in `plan-board.tsx`. Today the sticky bar covers the budget bar at 900px height. Two lines, biggest gain.
2. **A budget bar you can feel.** New `size="lg"` in `BudgetBar`: `h-[132px]`, mark and name top left at 13px, amount bottom left `type-figure text-3xl` (`text-xl` below 120px of segment width), tint 30% instead of 17%, grip 60px. Use it on the plan only, and `h-[104px]` on phones.
3. **Amounts once.** From `md` up, `PlatformRows` keeps mark, reason and remove button; the bar carries the money. On phones the rows keep the amount, because narrow segments hide it.
4. **Fill the people row.** For one person use Lineup `height={200}` with name and description to the right of the frames, ending on the same line. Put the product or ad idea in the frames with `FrameWords` instead of an icon.
5. **Picture in the sentence.** The product photo before its name as a 4:5 frame, `h-[0.82em] rounded-[5px] align-[-0.06em]`. `PlanScreen.products` has no photo yet; `newCampaignFor` shows how to find one. No photo, no frame.
6. **Keep "What to expect" at 42px**, so the sentence stays the largest thing.

## 5. Making the ads, then reviewing them
`components/ads/ads-screen.tsx`, `making.tsx`, `review.tsx`
- [Krea loading state](https://x.com/dsgn_aleksei/status/2109764946766803385): the picture is the progress bar, with a thin line on its bottom edge.
- [VWFNDR ratio layout](https://x.com/nuevo_tokyo/status/2038588974068092959): the format itself becomes the artwork.
- [Photolab import](https://x.com/Aaron_porter/status/2122363699692511408): "0/87" of real items is more honest than a percentage.
1. **The Lineup is the page.** In `GroupMaking` put it first at full width: `height={400}` for one group, 300 for more, `minHeight={200}`, ideas below. Replace the five-step list with one line: the running step and the note.
2. **One count in the title:** "3 of 8 ads ready" from `view.counts.ready` and `.wanted`, then "Your 8 ads are ready". Remove `ProgressLine`.
3. **Frames show the idea until the picture comes.** A working frame holds `ad.headline` through `FrameWords` on `bg-accent-soft`, plus `line={{ share }}` instead of the rising fill and the percent. A frame with no ad yet shows its ratio as a large pale numeral (`text-ink/10`, `aria-hidden`). The picture arrives in 420ms from `blur(16px)` to clear, once.
4. **Review in true shapes.** Today every ad sits in an equal phone about 560px tall, so the Lineup is lost. Pass `frame="post"` (a new prop on `AdPreview`) and widths by shape: 9:16 at 236px, 4:5 at 300, 1:1 at 320, wide at 380. One row per group: `grid grid-flow-col auto-cols-max grid-rows-[auto_auto] overflow-x-auto`, each article `row-span-2 grid-rows-subgrid`, the ad `self-end`, the text under a `border-t-2 border-ink` with no column gap (use inner `pr-7`). Phones stay on the ad's own page.
5. **One line, one button.** Under the line: score, `ad.why[0]` in two lines, Approve. Swap, Decline and Edit go into a `Menu`. Keep "Publish to 5 platforms" as the only filled button.

## 6. One ad and its story
`components/ads/ad-detail.tsx`, `recipe.tsx`
- [Nike, anatomy of the page](https://images.vasa.works/slide-decks/nike-empower-creative-2021--slide-188.jpeg): the work stands full height and the reasons sit beside the part they explain.
- [Apple TV film page](https://images.vasa.works/ui-product/puBR8dv.jpeg): the art takes two thirds, the facts one low band.
- [Image editor with instruction cards](https://twitter.com/DesignXchyler/status/1917218701398647059): the request box sits directly under the picture.
1. **Give the ad the stage.** Grid `lg:grid-cols-[minmax(0,46fr)_minmax(0,54fr)]`, preview width `min(100%, 400px)`, left column `bg-accent-soft rounded-sheet py-8`, still sticky.
2. **Ask under the ad.** Move `AskForChange` into the left column, as wide as the ad.
3. **Score with one voice.** Score at `type-figure text-4xl`, "of 5" in `type-note`, beside it the strongest quote as `TwinQuote size="lg"`. Keep the Simulated badge.
4. **The story as a rising line.** Above `RecipeTrail`, one Lineup (`height={200}`) from low to tall: site facts (1.91:1), buyers' words (1:1), the idea (4:5), the finished ad (9:16). The first three use `FrameWords`, the last the real picture. `onSelect` scrolls to that step.
5. **Fold "Words on the picture"** behind one line, so the ad, its reasons and Approve fit the first view.

## 7. Publishing
`app/(app)/campaigns/[id]/publish/page.tsx`, `components/publish/publish-screen.tsx`, `launch.tsx`
- [Yamanote line status](https://www.are.na/block/22198939): one thick track, and the travelled part is bright. You read it across a room.
- [Spatial festival schedule](https://www.instagram.com/p/DM-ceG5IH-m/?img_index=3): type and thin lines only, and "Live" stands out as the one word that differs.
- [Package tracking](https://images.vasa.works/ui-product/21b7bc25dbbaea4c14560655b8c787fa.jpeg): you follow your own thing, not a job.
1. **Carry the ads into the launch.** `Launch` drops the Lineup today. Give it one frame per platform (`mediaFor(ad, platform)`; the page must also load frames while publishing), `height={260}`, platform mark as caption, same row in `Check` so Publish moves the page on instead of replacing it.
2. **Live is something you see.** Frames start `dim`. When the saved status turns `live`, the frame takes its colour and gets `line={{ share: 1, color: platformColor(p) }}`. After the last one the line is complete: this is the picture of the demo. Never invent the order. If two arrive together, show the second 250ms later. A failed platform stays dim, with the red shape and word.
3. **Count in the largest type.** `<h1 className="type-display">`: "Publishing to 5 platforms", "3 of 5 live", "You are live on 5 platforms". The campaign name stays in the breadcrumb.
4. **One calm row per platform.** Keep the framed steps in `Timeline`, they are our signature. Name the three steps once at the top, rows about 64px, ads and daily amount on the right in `type-dense`, no grey box. Errors and fixes open only in their own row; "See the ads" and "View API request" move into a `Menu`.

## 8. Results
`components/results/verdict.tsx`, `moves.tsx`, `trend.tsx`
- [New York Times investor page](https://images.vasa.works/slide-decks/ny-times-investor-2022--slide-143.jpeg): a sentence as the headline, and one line chart that proves only that.
- [WeTransfer grouped bars](https://images.vasa.works/data-visualization/8f7222ebcfbda6a1ae9e698989140417.webp): the number sits on the thing it measures.
- [Task completion card](https://images.vasa.works/ui-product/c5a86badb4bfdaf6a768b5826d65c174.jpg): answer, split, one button, each about half the size of the one above.
1. **Answer and next step in one view.** `sentenceType` for the verdict, and `gap-y-10` instead of `md:gap-y-16` between verdict and "Do this now", so the button shows without scrolling.
2. **The proof beside it.** Cost per result is 15px inside `Measure` today. Show it with `Figure` from `verdict.tsx` at `text-4xl` and "Your target $18" under it. Spent stays a small `Measure`.
3. **One move, not three cards.** The lead move fills the width: what to do in `type-title`, one line of why, the amount at `text-4xl`, one filled button. The other two become single rows with `border-t border-line` and a small button, no panels.
4. **The chart says its finding.** With four or more final days and a change of 10% or more, the Trend title becomes a sentence: "Cost per sale is down 31% since Monday". Otherwise keep "Day by day". Height 220.

## 9. Presenter page
`components/demo/clock.tsx`, `demo-screen.tsx`, `readiness.tsx`
- [Dark activity dashboard](https://x.com/marcokoen/status/1825061823189483574): days as thin bars, today the only bright one, reaching its own number.
- [Agent scheduler](https://x.com/shedsgns/status/2123685558933168628): a flag with the time rides on one line, and "Up next" is one sentence.
- [Queue](https://designspells.com/spells/bouncy-dropdown-and-text-animation-in-queue): the button itself says how long is left.
1. **State as headline.** While running, the `h1` is "Day 6 of 14" and the date goes to the second line. Today it is the other way round.
2. **A real day line.** `DayLine` `md:h-[200px]`; days to come are `h-1.5` stubs, passed days `h-[78%]`, today `h-full` with a small `bg-ink text-ground rounded-chip` flag carrying the date.
3. **One big button that says what happens:** "Play 14 days", "Pause, 1:12 left", "Play the other 8 days". `h-16 min-w-[280px]`, also on the space bar (not while a field or button has focus). "Open results" turns `ghost` with `target="_blank"`, so the clock stays on this screen.
4. **Quiet when all is well.** If every check is ready, show one line with the green shape: "Everything is ready". Only problems open into rows.

## Order for the demo
Shared pieces; 4.1 and 4.2; 7.1 to 7.3; 5.1 to 5.3; 2.1 to 2.3; 3.1 and 3.2; 1.1 to 1.3; 8.1 to 8.3; 9.1 to 9.3. The rest after.
Large type makes weak sample text very visible. Before the demo, check that the request and the plan agree on the budget, that names read well, that one currency is used, and that the logo is an SVG or at least 360px wide.

## Left out on purpose
- Already in the code: waiting frames in the scan, changes in place on the plan sentence, target line and hatching in the trend, platforms ranked by cost against the target.
- Clashes: dots instead of framed steps in `Timeline`, a column chart instead of `Lanes`, a 64px "6 to 27" beside a 46px sentence, "Approve all" as a second filled button, dark theme only on the presenter page, sliders instead of the sentence "Play 14 days in 2 minutes".
- Not honest or not possible yet: a blurred early picture (none exists before the final one), before and after budgets in a move (the data holds only the amount moved).
- Later: Sign in button standing on the hero's line, page-to-page view transitions, lines from each part of an ad to its reason, grey sentence completion.
