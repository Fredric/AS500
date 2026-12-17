# Virtual Office — one room, two camera views — design

Date: 2026-12-17
Prototype: `take2.html` (repo root; a bundled clickable prototype — the app
logic is the `<script type="text/x-dc">` block inside the bundle's template).
Supersedes parts of `2026-12-17-office-folder-furniture-design.md` (see
"What changes from the folder-furniture design").

## Intent

The office today has two separate renderers: a 2D SVG floorplan
(`Floorplan.tsx`) and a first-person walk-around 3D view (`three/Scene3D.tsx`)
behind a toggle. They show the same data differently, and folder browsing lives
in modals on top of both.

The user wants the prototype's model instead: **one room, two camera views of
the same scene**, with folders browsed in a permanent right-hand panel and a
left rail that lists everything in the room. Containers are lenses onto one
folder each; things from a My Things folder can be taken out and placed in the
room as real 3D models. The user saw the prototype in Chrome and approved its
look and behaviour.

## Goals

1. **Three-column layout** (prototype): left rail · room · right panel, under a
   top bar (AS500 mark, space picker, "LIVE · N HERE", user avatar, Terminal,
   + Add object).
2. **One scene, two cameras.**
   - **3D**: tilted (~58°) view, orbit in 90° steps (left / right buttons;
     starts at a 45° diagonal like the prototype), zoom in/out (0.6×–1.5×).
   - **Plan**: the same scene, camera straight down. Replaces today's 2D mode.
   - Switching view, orbiting and zooming animate (~0.7 s ease); respect
     `prefers-reduced-motion` (no animation).
3. **Containers** — `desk`, `drawer`, `box`, `bookshelf` (the "shelf"),
   `crate` — each bind to **exactly one folder**: a My Documents folder or a My
   Things folder (root allowed). Colour by type: **amber = documents, green =
   things, dashed grey = not connected**. A `cabinet` holds drawers and is not
   itself bound.
4. **Right panel — folder browser** when a container is selected:
   eyebrow (container kind; for a drawer "DRAWER n OF m · <cabinet name>"),
   type chip (DOCUMENTS / THINGS), title, **Change folder**, bind path
   (`docs://My_Documents/Work/Invoices`), drawer tabs when the container is a
   drawer (siblings in the same cabinet), up button + breadcrumbs, search box,
   then FOLDERS (each with counts), then DOCUMENTS (files) or THINGS · 3D
   (preview cards). Empty / no-match states as in the prototype.
5. **Remember the last path per container**: reopening a container returns to
   the folder it was last showing.
6. **Documents folders** list files: type badge, name, size · date.
7. **Things folders** show cards with a live 3D preview of the thing's real
   model and a **Place in room** button; a thing already in the room shows
   **In room · show** instead (selects it).
8. **Placed things** live in the room at x / y / rot. Selecting one shows the
   thing panel: big 3D preview, FILE / SIZE / LIVES IN / FACING,
   **Turn 90°**, **Show in its folder**, **Put back**.
9. **Unbound container**: selecting it shows the picker in the right panel —
   "What should <name> open?" → Documents or Things → pick a folder. **Change
   folder** opens the same picker for a bound container, with "Keep current
   folder" to cancel.
10. **Left rail**: "IN THIS ROOM" filter box, every container (drawers indented
    under their cabinet) with a colour dot and a sub-line
    (`docs · Work · 12`, or `Not connected · click to set up`), then "THINGS
    PLACED IN ROOM", then a legend. Selection is **one shared state**:
    clicking in the room highlights the rail row and vice versa.
11. **Arrange** (Plan view only, behind an "Arrange" toggle in the room
    toolbar): drag to move, ↻ quarter-turn handle, X / Y / ROT readout, saved
    on drop through the existing `MOVE_THING`. Outside Arrange, clicks only
    select. The toggle is hidden in 3D; switching to 3D leaves Arrange.
12. **Look**: the prototype's dark palette and type (Space Grotesk / Inter /
    JetBrains Mono) replace the Garage and Classic themes. One look; no theme
    picker.

## Non-goals

- First-person walking, pointer lock, WASD and "Press E" — removed with the
  old 3D view.
- File actions on documents (open, download, rename, delete). The browser is
  read-only, as it is today. The prototype's Open / Open in terminal / Copy
  path buttons are not built in this change.
- Moving a thing between folders, or editing My Things from the office.
- Nested containers beyond cabinet → drawer.
- Changes to the terminal's Office Layout screens, MCP or REST (they keep
  working; they just gain the new types/validation automatically because they
  go through the same `worldService`).

## Anti-goals

- Copying folder or thing data into world tables. Containers store a binding;
  placed things store a record binding. Nothing else.
- A second permission path. Every read goes through `getConfig()` + the
  config's services as today; every write through `worldService` + audit.
- Plan and 3D drifting apart: they must be one scene graph with one selection
  state, not two renderers.
- Silently losing existing furniture: workstations, post-its/boards, doors,
  racks, agents and plants must still render, be selectable, and keep their
  current panel behaviour.

## Constraints from the existing code

- **Bindings stay as they are.** A container's `{ type: 'docs' | 'things',
  folderId }` is the existing
  `{ kind: 'crud', configId: 'documents' | 'my_things', scope: { folderId } }`
  (`FOLDER_SOURCES` in `server/src/world/types.ts`). Map docs ↔ `documents`,
  things ↔ `my_things` at the client edge only. Unbound = `{ kind: 'none' }`
  (or `null`) on a container type. **No migration.**
- **Placed things** are `world_things` rows bound
  `{ kind: 'record', configId: 'my_things', recordId }`. The resolver already
  resolves that and returns `sprite`. Position is `transform {x, y, rot}`,
  saved by `MOVE_THING` / `setThingPosition`.
- **Real models exist.** My Things generates TRELLIS.2 GLBs:
  `meshPathFor(userId, thingId)` in `app/services/thingService.ts`,
  `hasMesh` / `meshVersion` on thing list entries, served today only by the
  things API (`GET /api/things/:id/mesh`, bearer auth, owner only).
- **The world server (:3006)** already serves sprites at
  `/world/api/things/:id/image/{source|processed}` with the terminal access
  token (`worldApiUrl()` on the client). The model route goes next to it.
- **Folder listing** is `server/src/world/folders.ts`
  (`browseFolder`, `listSubfolders`) via `BROWSE_FOLDER` → `FOLDER`.
- **Writes** go through `createThing` / `updateThing` /
  `updateThingLabelOrFolder` / `deleteThing` / `setThingPosition` in
  `worldService.ts`, each audited `source: 'world'`, so other viewers update
  through `onAuditEvent` → dirty room → `SCENE`.
- **R3F stack is installed**: `three`, `@react-three/fiber`,
  `@react-three/drei` (`useGLTF`, `Html`, `OrthographicCamera` available).
- **Room units**: `ROOM_W = 24`, `ROOM_H = 16` in `layout.ts`;
  `layoutThings()` auto-places things without a transform; `quarterTurn()`;
  `FOOTPRINT`. Reuse these.
- **Wire types are mirrored** server ↔ client (`types.ts` in both).

## Approaches considered

1. **One R3F (WebGL) scene, two camera presets** — chosen. Plan is the same
   canvas with the camera straight down. Selection, labels and arrange share
   one scene graph.
2. **Port the prototype's CSS-3D boxes** — rejected: cannot load GLB models,
   and CSS 3D has no depth buffer, so occlusion breaks as rooms fill up.
3. **Keep the SVG floorplan for Plan, R3F for 3D** — rejected: two renderers
   is exactly the drift the user wants gone.

User decisions in conversation:
- **Drawers are real objects, each bound to its own folder**; a cabinet holds
  them; desks no longer derive drawers from subfolders (chose this over
  keeping derived drawers).
- **The prototype's dark look replaces both themes** (chose this over adding a
  third theme or keeping Garage).
- Approach 1.

## What changes from the folder-furniture design (same day, uncommitted)

- **Derived desk drawers are removed**: `ResolvedThing.drawers`, the desk
  branch in `resolver.ts`, drawer drawing on the desk, drawer list in the
  panel. Existing folder-bound desks keep their binding and simply open their
  folder.
- **Derived bookshelf books are removed** from the resolver as well (the
  browser now shows subfolders). The shelf model draws decorative books.
- `FolderBrowserModal`, `FolderPicker`, `AddObjectDialog`, `ThingPanel`'s
  folder actions are replaced by the right panel. `BROWSE_FOLDER`,
  `CREATE_THING`, `UPDATE_THING`, `DELETE_THING` stay and are extended.

## Design

### Server

**Types** (`server/src/world/types.ts`, mirrored in the client):

- `THING_TYPES` gains `'crate'` and `'thing'` (a placed My Things object).
- `CONTAINER_TYPES = ['desk', 'drawer', 'box', 'bookshelf', 'crate']` —
  the types that may bind to a folder, or be unbound.
- `FOLDER_FURNITURE_TYPES` (what "+ Add object" creates) becomes
  `['desk', 'cabinet', 'box', 'bookshelf', 'crate']`.
- `FolderEntry` gains:
  - for folders: `folders: number`, `items: number` (direct children counts);
  - for things: `hasMesh: boolean`, `meshVersion: string | null`,
    `sizeBytes?: number`, `fileName?: string` (for FILE / SIZE);
  - for documents: `date?: string` (ISO, for "size · date").
- `ResolvedThing` loses `drawers` (and `books`). For `type: 'thing'` it gains
  `model: { recordId: number; hasMesh: boolean; meshVersion: string | null;
  name: string; folderId: number | null } | null` — filled from the my_things
  record the resolver already reads.
- Messages:
  - `CREATE_THING` — `source` and `folderId` become optional (omitted =
    unbound); `thingType` ∈ new `FOLDER_FURNITURE_TYPES`; for `cabinet`, a
    `drawers: number` (1–6, default 3) creates the cabinet plus that many
    unbound `drawer` children (`parent_thing_id`, `slot: drawer_1..n`) in one
    call.
  - `PLACE_THING { recordId, x, y }` — creates a `type: 'thing'` row bound
    `{ kind: 'record', configId: 'my_things', recordId }`, label = the
    thing's name, owned by the actor. Refused unless the actor can read that
    record (resolve it first through the config, as `resolveRecordBinding`
    does). A record may be placed at most once per space (the "In room · show"
    rule); a second request returns the existing thing.
  - `UPDATE_THING` — reconnect is allowed on any container type, including
    from unbound; `source: null` explicitly unbinds. Still refused for
    doors, racks, notes, etc.
  - `DELETE_THING` — unchanged; used by **Put back** (only offered for
    `type: 'thing'`).

**Validation** (`worldService.ts`):
- `validateShelfBinding`: a bookshelf may bind to any `FOLDER_SOURCES` entry
  or be unbound (was: documents only).
- New `validateContainerBinding(type, kind, target)`: a container type is
  either unbound (`none`/null) or `crud` to a folder source.
  Pre-existing rows that violate it (e.g. seed's `shelf` bound to
  `motorcycles` — `shelf`, not `bookshelf`, so not a container) are not
  touched; the rule applies on write only.
- `drawer` must have a `cabinet` parent when created from the office. The
  terminal may still create free drawers (existing data).

**Folder counts** (`folders.ts`): `browseFolder` fills `folders` / `items`
for each subfolder by listing it through the same `listFolder` path (one
service call per subfolder, run in parallel, capped at 50 subfolders; beyond
that counts are omitted). Direct children only, not recursive.

**Model route** (`world/index.ts`):
`GET /world/api/things/:id/mesh` — same token auth as the sprite route; loads
the my_things row **scoped to the actor's userId** (same ownership rule as the
things API), streams `meshPathFor(...)` as `model/gltf-binary`,
`Cache-Control: private, max-age=60`, 404 when no model. Clients add
`?v=<meshVersion>` to bust caches after a re-mesh.

**Resolver**: remove the desk-drawer and bookshelf-book branches; add `model`
for `type: 'thing'`. A placed thing another user cannot read resolves
`denied` as today and draws as a neutral placeholder block — visible but
closed.

### Client (`client/src/world/`)

**Removed**: `components/Floorplan.tsx`, `FurnitureSymbol.tsx`,
`FolderBrowserModal.tsx`, `FolderPicker.tsx`, `AddObjectDialog.tsx`
(replaced), `ContentsTile.tsx` if unused, `three/PlayerController.tsx`,
`three/InteractionHUD.tsx`, `three/AvatarMesh.tsx` (replaced by a marker),
`themes.ts`, `theme-garage.css`, the theme `<select>`, the 2D/3D toggle.

**New structure** (names indicative):

- `App.tsx` — shell: top bar, `<RoomRail>`, `<Room>`, `<RightPanel>`. Owns
  the **one selection state**: `{ kind: 'thing', id } | null` plus
  `picking: { thingId, source: FolderSource | null } | null`.
- `room/Room.tsx` — the R3F `<Canvas>` with an orthographic camera, toolbar
  (title, "N CONNECTED · M THINGS OUT", 3D / PLAN segmented control, orbit
  ⟲ ⟳, zoom − +, Arrange toggle in Plan), bottom hint strip.
- `room/cameraRig.ts` — one camera; target state
  `{ tilt: plan ? 0 : 58°, yaw: plan ? 0 : 45° + orbit·90°, zoom }`,
  animated toward on change. Plan is orthographic straight down, north up.
- `room/FurnitureMesh.tsx` — primitive box assemblies per type, ported from
  the prototype's part lists (desk with monitor/keyboard, cabinet + drawers
  that slide out when selected, bookshelf with decorative books, box with
  lid, crate with slats), scaled to `FOOTPRINT`. Bound parts are tinted by
  binding (amber / green / translucent grey with dashed-look edges), selected
  object gets the amber edge + glow and an amber footprint outline on the
  floor. Non-container types (workstation, postit, board, door, rack, plant,
  agent seat) get simple neutral shapes, reusing `three/ThingMesh.tsx`'s
  current geometry where it exists.
- `room/PlacedThingMesh.tsx` — `useGLTF(meshUrl)` for things with
  `hasMesh`, normalised to fit ~1.2 room units and seated on the floor;
  falls back to an upright sprite card (`sprite.url`) when no model, and to a
  neutral block when `denied`. Wrapped in `Suspense` + an error boundary so a
  bad GLB never breaks the room.
- `room/Labels.tsx` — drei `<Html>` billboard label above each container
  (name + count, or "+ connect" dashed) and above the selected placed thing;
  clickable (selects).
- `room/Arrange.tsx` — Plan + Arrange only: pointer-down on an object,
  raycast to the floor plane, drag with the existing click/drag threshold,
  clamp to the room, snap-free; ↻ handle does a quarter turn about the centre
  (logic from `Floorplan.tsx` lines ~150–205); X / Y / ROT readout; save on
  drop via `moveThing`. Optimistic override until the scene echoes, as today.
- `rail/RoomRail.tsx` — prototype's rail. Rows built from `scene.things`:
  containers (cabinet row "Holds n drawers", drawers indented), then
  **OTHER OBJECTS** (workstations, notes, doors, racks…) so the rail mirrors
  everything clickable in the room, then THINGS PLACED IN ROOM, then legend.
  Filter matches object name and bound folder name. The selected row scrolls
  into view when selection comes from the room.
- `panel/RightPanel.tsx` — switches on selection:
  - picker active → `FolderConnect` (Documents / Things cards, then a
    folder list for the chosen source, browseable — pick any level, root
    included; "Keep current folder" when already bound). Sends
    `UPDATE_THING`.
  - container (bound) → `FolderBrowser` (see Goals 4, 6, 7).
  - container (unbound) → `FolderConnect` directly.
  - cabinet → its drawer tabs; selects the first drawer (prototype behaviour:
    clicking the cabinet opens drawer 1, or the drawer last open).
  - placed thing → `ThingDetail` (Goal 8).
  - any other object → today's `ThingPanel` content (note editor, door
    "Enter", service health, workstation "Open terminal", rename/remove),
    restyled.
  - nothing selected → a short "Click any desk, drawer or box" empty state.
- `panel/ThingPreview.tsx` — small R3F canvas, slow turntable of the GLB (or
  the sprite), one per visible card; cards outside the viewport don't mount
  a canvas (IntersectionObserver), and at most ~9 preview canvases render at
  once (pagination or "show more" beyond that).
- `useFolderPaths.ts` — last path per container in `localStorage`, key
  `as500.world.path.<userId>.<thingId>`, value the breadcrumb trail
  `[{ id, name }]` from the container's bound folder down. Reset when the
  container is re-bound. If browsing a remembered folder fails, fall back to
  the bound folder.
- `useWorldSocket.ts` — `folders` cache keyed by `source:folderId`, plus
  `placeThing`, extended `createThing`, `unbindThing`.
- **Show in its folder**: find the first container in this room bound to the
  thing's source whose bound folder is the thing's folder or an ancestor of
  it; select it and set its path to the thing's folder. Needs the thing's
  folder ancestry: `model.folderId` plus walking up — add
  `folderTrail: Array<{id, name}>` to `ResolvedThing.model` (server computes
  it from `thing_folders` via the my_things service, not a world query). If
  no container matches, show a note "No container here opens <folder>".
- **+ Add object** (top bar): compact dialog — type (Desk, Cabinet, Box,
  Bookshelf, Crate), name, optional folder (same `FolderConnect` component,
  "Leave unconnected" allowed), drawers count for Cabinet. Then click in the
  room to place: switches to Plan for the click, raycasts to the floor.
- **Search box** filters the current level's folders and items client-side
  (name contains, case-insensitive), as in the prototype; cleared on
  navigation.
- **Presence**: other people show as small labelled discs on the floor at
  their last pose. Without walking, the client sends one `MOVE` on entry at
  the default pose and then `MOVE` with `atThingId` when the user selects a
  container, so others see where someone is working.
- **Styles**: new `world.css` with the prototype's tokens; fonts loaded
  locally (bundle Space Grotesk / Inter / JetBrains Mono via `@fontsource`
  or `client/public/fonts`), not from Google at runtime.
- **Accessibility**: rail rows and labels are buttons with focus rings;
  canvas meshes are not focusable — the rail is the keyboard path. Esc
  clears selection / cancels picker / cancels placing.

### Testing

- `tests/world-office.spec.ts` rewritten for the new UI:
  1. a desk bound to a My Documents folder shows amber in rail + label;
     selecting it in the rail highlights it in the room and opens the browser;
  2. descend a subfolder, breadcrumbs, up, search filters;
  3. reselect another container and come back → same path restored;
  4. unbound box → connect to a My Things folder → turns green;
  5. Place in room → appears in rail under THINGS PLACED; Turn 90° →
     FACING changes and persists after reload; Put back → gone;
  6. cabinet with three drawers bound to different folders → drawer tabs;
  7. Arrange is absent in 3D; in Plan, drag moves and persists;
  8. another user sees the placed thing as denied/placeholder and cannot
     put it back.
- Server check script: `PLACE_THING` refused for another user's record;
  `UPDATE_THING` refused on a door; mesh route 404s for another user's thing.
- `node server/scripts/world-loop-check.mjs` still passes.
- `npm run typecheck`, `npm run build`.

### Docs

Update the Virtual Office section of `CLAUDE.md`: remove Themes, First-person
3D, Bookshelves/derived drawers; describe the one-room/two-camera model,
containers, placed things, the mesh route and new messages.

## Resolved after builder review

- **Desks that already hold real `drawer` children** (the seeder's desk):
  rendered and handled exactly like a cabinet — drawer tabs in the panel,
  drawers indented under it in the rail; the desk itself stays unbound and is
  not offered "Change folder" while it has children (`hasChildThings` guard
  in `UPDATE_THING` stays). `seedOffice.ts` is changed to create a `cabinet`
  with drawers instead. No data migration.
- **FILE / SIZE for a placed thing**: `my_things` stores neither. FILE shows
  `model.glb` when a model exists, else `sprite.png`; SIZE is the GLB's size
  read with one `stat` in the resolver for `type: 'thing'` only (never during
  folder listings). Folder cards show the thing's name and status instead of
  file/size. `FolderEntry` does **not** gain `fileName` / `sizeBytes`.
- **Denied containers** (another user's private folder): solid neutral grey
  with a small lock, label shows the object's own name only (no folder name,
  no count), rail sub-line "Not yours to open", right panel shows the name
  and "You don't have access to this folder". Never leaks folder name or
  counts.
- **Legacy container rows bound to a non-folder config** (e.g. a `box` bound
  to `motorcycles` from the terminal): neutral colour, and selecting one
  opens the "other object" panel (today's `ThingPanel` content) plus
  "Change folder", which re-binds it to a folder.
- `FOOTPRINT` is private; use the exported `footprint(type)`.
- **Who may Change folder (user decision)**: only the object's owner or an
  admin. Unowned furniture (e.g. seeded) can be re-bound by an admin only.
  Enforced server-side in `UPDATE_THING` (stricter than `getOwnThing`'s
  "owner, admin, or unowned" used for moving); the client hides the button
  for others. Moving, placing and putting back keep today's rule.

## Builder's calls (made while writing; check them)

- Bookshelf may bind to My Things too (was documents-only) so every
  container follows the same rule.
- Derived bookshelf books removed along with derived drawers; books become
  decoration.
- Orthographic camera for both views (the prototype's 2200px perspective is
  nearly orthographic; makes Plan exact and arrange-drag math simple).
- Last path in `localStorage`, per user per container — view state only.
- Folder counts are direct children (folders · items), not recursive; capped
  at 50 subfolders per listing.
- Search filters the current level only.
- A thing can be placed once per space.
- Cabinet created with 3 drawers by default.
- Rail adds an OTHER OBJECTS section so non-container furniture stays
  reachable from the keyboard.
- Fonts self-hosted, not fetched from Google.
- Document file actions (Open / Open in terminal / Copy path) left out.

## Left to the builder

- Exact part geometry and proportions per furniture type.
- Camera tween implementation (`useFrame` lerp is fine).
- How many preview canvases to keep alive at once (start at 9).
- Whether `three/ThingMesh.tsx` is reused or folded into `FurnitureMesh`.
