# Publishing any library item to the Marketplace

## Sub-features

- Every library item a bundle carries offers 发布到素材市场… in its right-click menu (a held finger on a touch screen): a project component, a project skill, a rule of the project's own (a code rule or one written in TASTE.md), a design token of its own, a media file (a picture, footage, sound, a colour look under media/luts/). A preview tab showing a picture, a skill or a rule offers the same in its menu.
- A composition, an asset, a template, a reference, MOGA's own skills and a style's rules offer nothing; a row of another project offers 导入 only.
- One project component publishes as its own package (`hub_publish { tag }`), as before. Any other single item, or several picked (two components too), publish as one bundle of exactly those items (`hub_publish { items, name }`; `folder_bundle { items }` previews it, `pack_folder { items }` packs it).
- The dialog opens with the title (one item's own; several: the first one's and how many more), a name from the first item whose name or title is Latin, a description (a component's schema description, a skill's, a rule's because; several: what it holds), what goes in by kind, and what is left out grouped by why (a composition: it goes with its project; MOGA's own skill; a style's rule; a kit token; a kind a bundle cannot carry).
- Signed out, the item still shows; choosing it asks to sign in first, then opens the dialog.
- Importing such a bundle files its items in a library folder named after its title (its name when the title cannot be a folder name).

## How to get to it (user POV)

Rail → 素材 → right-click a skill (or Shift-pick a skill, a picture and a composition, then right-click one) → 发布到素材市场… → sign in → the dialog lists 1 技能 · 1 素材 and 不包含（合成随工程一起发布…）：showcase → 发布.

## Driving it with verify-moga

- CLI: `moga folder_bundle --items '[{"kind":"skill","name":"score-kit"},{"kind":"composition","name":"main"}]'`, then `moga pack_folder --items '[...]' --version 1.0.0 --name score-bits --title 记分小件`; `moga import_package <file>` in another project files them under 记分小件.
- Studio: `node scripts/hub-local.ts --sign-in-as Vain`; a copy of examples/components with `skills/score-kit/SKILL.md`, `lint/big-numbers.ts` and `media/封面图.webp` served with `MOGA_HUB_URL=http://127.0.0.1:8788 moga serve --project <copy> --port 8790`; then `cd studio && nsh test --target web test/publish-items.test.tsx` (menu per kind, a bundle of picked items through sign-in to published, light and dark).
- `node --test test/publish-pick.test.ts` (which kinds offer it, the prefill, why something is left out) and `test/bundles.test.ts` (a bundle of picked items).

## Gotchas

- A bundle of picked items needs a name: there is no folder to take one from. The dialog keeps 发布 off until it has one.
- Compositions are left out until a bundle can carry them; the whole project still goes through 工程 › 发布到素材市场（工程包）….
