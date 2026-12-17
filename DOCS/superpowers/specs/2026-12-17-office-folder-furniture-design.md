# Folder furniture in the Virtual Office — design

Date: 2026-12-17

## Intent

Furnishing the office is too hard today. Every object is created in the
terminal (Virtual Office → Spaces → `T` → `F6`) by filling in a type plus three
binding fields (`Shows` / `Source` / `Filter`). The graphical office can only
move objects and edit notes.

The goal: from the office itself, it should be very easy to put down a **box**
or a **desk with drawers** and connect it to an existing **My Documents folder**
or **My Things folder** — and once it is there, to open it and navigate down
into child folders, for both kinds of folder.

## Goals

- An **"+ Add object"** button in the office top bar opens a small dialog:
  - **Type**: Box or Desk
  - **Name**
  - **Source**: My Documents or My Things
  - **Folder**: picked by clicking through the chosen source's folder tree
    (root is allowed)
  - Then the user clicks on the floor to drop it there.
- **Desk = one folder, drawers = its subfolders** (the bookshelf model, decided
  by the user). One drawer per direct subfolder, derived live on every resolve,
  never stored as `world_things` rows. Adding a subfolder in My Documents/My
  Things adds a drawer.
- **Box = one folder.** Opening it shows that folder's contents.
- **One folder browser for both sources.** Clicking a drawer, a box, or a
  bookshelf book opens a browser modal that can descend to any depth
  (breadcrumb back up to where it was opened, never above it). My Things items
  show their generated sprite; My Documents files show as files.
- The panel that opens when an object is clicked gets **Rename**,
  **Change folder** and **Remove** for objects the user owns.
- Everything created from the office is visible to the terminal, MCP and REST
  exactly like terminal-created objects (same table, same service, same audit).

## Non-goals

- No change to the terminal's Office Layout screens. They keep working as-is.
- No new furniture types beyond what exists (`box`, `desk` already exist).
- No drag-to-reparent (putting a box *inside* a desk) from the office.
- No file operations from the office (upload, rename, delete documents or
  things). The browser is read-only, like the bookshelf modal today.
- 3D view: no create dialog there. Objects created in 2D appear in 3D for free
  (same scene). Opening a drawer/box from 3D is in scope only as far as the
  existing `onSelect` path reaches it (see "Left to the builder").

## Anti-goals (would be a failure even if it works)

- Copying folder contents into world tables. The world stores a binding only.
- A second permission system. RBAC stays `config.requirePermission` +
  `world:write` + ownership, exactly as `MOVE_THING` does today.
- Breaking existing furniture: the seeded desk (`binding: none`) with child
  `drawer` rows must render and behave exactly as before.

## Constraints from the existing code

- Bindings: a folder-connected object is
  `{ kind: 'crud', configId: 'documents' | 'my_things', scope: { folderId } }`
  (`folderId` omitted / `null` = root). Both configs already list folders and
  items together with a `kind` column (`'parent' | 'folder' | 'file'` /
  `'parent' | 'folder' | 'thing'`), and both carry a `world.item` hook
  (`core/crudtable/types.ts` `WorldConfig`) that already renders My Things
  sprites inside a box.
- `createThing` / `updateThing` / `deleteThing` in
  `server/src/world/services/worldService.ts` are the only write path. They take
  terminal-shaped `BindingFields` strings (`bindingKind`, `bindingTarget`,
  `bindingScope` like `folderId=42`) — the new WS handlers build those strings
  rather than adding a second write path.
- `deleteThing` refuses when the object still has child `world_things` rows.
  Desks created by the new flow have none (drawers are derived), so this does
  not bite; surface its error message as-is for old desks.
- Live updates come from `writeAuditEvent` → `onAuditEvent` → dirty room →
  rebuild. Every new write handler must audit (`source: 'world'`,
  `config_id: 'world_things'`) like `MOVE_THING` does.
- Server and client wire types are mirrored (`server/src/world/types.ts` ↔
  `client/src/world/types.ts`).
- In-app confirmation for Remove — no `window.confirm`.

## Approaches considered

1. **"+ Add object" dialog in the office, saving over the world WebSocket**
   (chosen). New WS messages call the existing `worldService` functions. Keeps
   all office UX in one place, reuses validation and audit.
2. **Simplify the terminal form** with presets ("Box connected to folder").
   Less work, but creation stays in the green screen, which is the friction
   the user wants gone. Rejected by the user.
3. **Office page calls the REST API** (`/api/world_things` on :3002).
   Different port and token path, unclear whether the terminal access token is
   accepted there; risk with no gain. Rejected.

User picked 1, and picked "desk = one folder, drawers = subfolders" over
"each drawer connects to its own folder".

## Design

### Server

**Wire protocol** (`server/src/world/types.ts`, mirrored in the client):

```ts
// client → server
| { type: 'BROWSE_FOLDER'; source: FolderSource; folderId: number | null; foldersOnly?: boolean }
| { type: 'CREATE_THING'; thingType: 'box' | 'desk'; label: string;
    source: FolderSource; folderId: number | null; x: number; y: number }
| { type: 'UPDATE_THING'; thingId: number; label?: string;
    source?: FolderSource; folderId?: number | null }
| { type: 'DELETE_THING'; thingId: number }

// server → client
| { type: 'FOLDER'; source: FolderSource; folderId: number | null;
    entries: FolderEntry[] }
| { type: 'THING_REMOVED'; thingId: number }

type FolderSource = 'documents' | 'my_things';   // = the configId
interface FolderEntry {
  id: number; kind: 'folder' | 'item'; name: string;
  icon?: WorldIcon; image?: string; tone?: 'ok' | 'busy' | 'warn';
  detail?: string;          // e.g. file type + size for documents
}
```

`BROWSE_DOCUMENTS_FOLDER` / `DOCUMENTS_FOLDER` are replaced by
`BROWSE_FOLDER` / `FOLDER` (the bookshelf modal is the only caller).

**Generic folder listing** — generalise `documentsShelf.ts` into a
`folders.ts` module:

- `listFolder(actor, source, folderId)` — `getConfig(source)`, permission
  checks, `synthesizeWorldContext(actor, { folderId })`, call
  `services.list` — exactly the code `documentsShelf.listFolder` has, with the
  config id as a parameter instead of the constant.
- `browseFolder(actor, source, folderId, foldersOnly)` — drops `parent` rows,
  maps `folder` rows to `kind: 'folder'` and everything else to `kind: 'item'`,
  using the config's `world.item` for icon/image/tone.
- `subfolders(actor, source, folderId)` — direct subfolders as
  `ResolvedBook` (`{ id, label }`); used for bookshelf books *and* desk drawers.
- `source` is checked against the allowed set `['documents', 'my_things']` —
  never an arbitrary config id from the client.

**Resolver** (`resolver.ts`): next to the existing bookshelf branch, a `desk`
whose binding is `crud` to `documents` or `my_things` and resolves `ok` gets
`drawers: ResolvedBook[]` from `subfolders()`. New field
`drawers: ResolvedBook[] | null` on `ResolvedThing` (null for everything else).
A box needs nothing new: its `contents` preview already resolves.

**Handlers** (`world/index.ts`), all following `MOVE_THING`'s shape —
`world:write` check, ownership check (owner, admin, or unowned) for update and
delete, call `worldService`, `writeAuditEvent`, reply:

- `CREATE_THING` → `createThing({ userId, spaceId: current space, type,
  label, bindingKind: 'crud', bindingTarget: source, bindingScope:
  folderId == null ? '' : 'folderId=' + folderId, x, y })`. Reply
  `THING_CHANGED` with the resolved new thing. Validate `thingType` ∈
  {box, desk}, `source` ∈ allowed set, label non-empty and trimmed.
- `UPDATE_THING` → read the row, merge the changed fields into
  `ThingWriteParams` (keeping type, zone, position, existing binding when
  `source`/`folderId` are absent), `updateThing`. Only allowed on objects whose
  binding is a folder binding or `none` — refuse otherwise so the office cannot
  silently rewrite a service rack or door.
- `DELETE_THING` → `deleteThing`; on success broadcast happens through the
  audit pipeline; reply `THING_REMOVED`.

### Client (`client/src/world/`)

- **Top bar**: "+ Add object" button (hidden without `world:write` if that is
  known client-side; otherwise rely on the server's ERROR).
- **`AddObjectDialog.tsx`** — the four fields above. The folder field is a
  **`FolderPicker`** that uses `BROWSE_FOLDER` with `foldersOnly: true`: shows
  the current level, click a folder to descend, breadcrumb to go up, "Use this
  folder" to choose (root allowed). Switching Source resets the picker.
- **Placing**: after "Place", the dialog closes and the floorplan enters a
  placement mode (cursor hint "Click to place — Esc to cancel"); the click
  converts screen → room coordinates the same way dragging (`MOVE_THING`)
  does, then sends `CREATE_THING`.
- **Desk drawers on the floorplan**: drawn on the desk shape like bookshelf
  spines today (capped count, overflow tab); `ThingPanel` lists every drawer.
  Clicking a drawer opens the folder browser at that subfolder.
- **Box**: clicking it selects it as today; `ThingPanel` gets an **Open** button
  that opens the folder browser at the box's folder. Desk panel also gets Open
  (browses the desk's own folder, where its loose files are).
- **`FolderBrowserModal.tsx`** — `DocumentsBrowserModal` generalised with a
  `source` prop: folders first, then items; items with `image` render the
  sprite, others an icon + `detail`. Same client-side breadcrumb stack, rooted
  at where it was opened. Bookshelf books use it with `source: 'documents'`.
- **`ThingPanel`**: for objects the user owns — Rename (inline text field),
  Change folder (opens `FolderPicker` for the object's current source, plus a
  Source switch), Remove (in-panel "Remove *name*? Yes / No").

### Testing

- Extend `tests/world-office.spec.ts`: create a desk on a My Documents folder
  with two subfolders from the dialog → two drawers appear → open a drawer →
  descend one level → breadcrumb back. Same for a box on a My Things folder.
  Remove the box. A second user sees the created object (live update) but
  cannot remove it.
- Server: a check that `BROWSE_FOLDER` rejects a `source` outside the allowed
  set, and that `UPDATE_THING` refuses a door/service object.
- `world-loop-check.mjs` must still pass (terminal ↔ HTTP ↔ WS agree).
- `npm run typecheck`.

## Builder's calls (made while writing this; check them)

- Drawers live in a new `drawers` field, not reused `books`, so the bookshelf
  and desk renderers stay independent.
- Root of a source is a valid folder for both box and desk.
- A newly created object is owned by its creator (`owner_user_id`), so
  only the creator (or an admin) can rename/move/remove it, matching
  `MOVE_THING`.
- Default facing (`rot`) is 0; rotate stays the existing interaction.
- Old desks (`binding: none` + child `drawer` rows) are untouched; Change folder
  on one converts it to a folder desk only if it has no child objects
  (otherwise its real drawers and derived drawers would mix — refuse with a
  message).

## Left to the builder

- Exact drawer drawing on the desk symbol, in both themes (Garage symbols /
  Classic).
- How many drawers to draw before the overflow tab.
- Whether 3D gets "Press E" → Open for boxes/desks in this change, or just
  keeps the existing panel.
