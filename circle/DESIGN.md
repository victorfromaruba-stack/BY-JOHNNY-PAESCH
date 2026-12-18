# The Inner Hotel Circle: design

Changed on 18 Dec 2026 (the Wada pass). The Edition's grammar still holds (rules instead of boxes, 4px corners, one filled action and one ruled link, nothing printed on a photograph). What changed is listed below. Read `.claude/skills/circle-feel` before you touch a screen.

## Colour: Sanzo Wada, combination 160

| Wada colour | Hex | Job |
|---|---|---|
| Dark Medici Blue | `#547076` | `--good`: points or money that moved the member's way, the available bar. As text it darkens to `#40585D`. |
| Sulphine Yellow | `#C19F2C` | `--flight`: committed points. Fills only, with ink on top (6:1). |
| Pale Raw Umber | `#71502F` | `--umber`: the one accent. Only the sun mark and the day line on the running head. |

The neutrals lean toward the set. Stone ground `#EEEDE6`, paper `#FAF9F5`, and Medici ink `#1C2629` (13:1). The dark set is `#141A1B` ground with `#ECE9E1` ink. Every colour lives in `css/tokens.css`, and `js/ui/wallet.js` mirrors the card finishes for the canvas.

## Type

- **Sorts Mill Goudy** is for what is said: titles. Roman only. The italic accent word was dropped because a blind reviewer named "serif with an italic last word" as a template tell. `em.ac` stays in the markup but renders upright.
- **Hanken Grotesk** is for what is read and pressed, and now also for labels (`--font-label`, `--t-label` 13px). Eyebrows, table heads, field names and the rail are set in sentence case with no tracking. The small mono capitals over every section were the second tell.
- **Geist Mono** is for figures only, with tabular numbers. Points read as `50,050 pts`. The four-pointed star glyph is gone, because it is the stock "AI sparkle".

## The mark

A sun half down on the west-coast horizon, drawn as a striped disc over a line (`starSvg` in `js/ui/art.js`, the favicon, and `icon-*.png`).

## The signature move: the live Aruba sky

`js/ui/sky.js` works out the sun over Oranjestad on the phone, with NOAA's short formula and no network. An umber mark rides the running head's rule from sunrise on the left to sunset on the right, and the rule is drawn in umber up to it. It is hidden at night and over a cover photograph. In the hour around sunrise and sunset the cover photographs warm slightly, and after dark they drop a step. The landing gives today's real sunset time. Only one such move is allowed: do not add a second.

## Layout changes

- On Home the balance sits under the photograph, on the paper. It no longer sits on a scrim. The photograph is `min(46svh, 420px)`.
- On a computer, the signed-out landing takes a 1040px sheet and puts the photograph and the cover line side by side. Every signed-in screen keeps the 608px sheet.

## Copy rules

There are no "not X, it is Y" lines. A photo credit says what is in the frame ("the hotel is out of frame") and the licence, in one short line. Datelines say when the board was updated and nothing else.

## Gate

`.design-gate.json` at the repo root holds the latest audit score and blind verdict. `pages.yml` refuses to publish a change to `circle/css`, `circle/index.html`, `circle/js/ui` or `circle/js/views` that is newer than the last blind "studio-made" verdict, or that has an audit score under 90.
