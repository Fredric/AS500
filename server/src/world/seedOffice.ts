/**
 * Seed a demo office — one command instead of a dozen green-screen steps.
 *
 *   cd server && npm run seed:office
 *   npm run seed:office -- --user KALLE --space my_office --reset
 *
 * Goes through `worldService`, so every object is validated exactly as the
 * terminal, MCP and REST paths validate it — this seeds the same way a person
 * would, it does not write rows behind the model's back.
 *
 * The documents drawer binds to whichever folder the user already owns; if they
 * have none it is skipped with a note rather than binding to something that
 * cannot resolve.
 */

import { and, asc, eq } from 'drizzle-orm';
import { db } from '../core/db/index.js';
import { users } from '../core/db/schema.js';
import { documentFolders } from '../app/db/schema.js';
import { worldSpaces } from './db/schema.js';
import {
  createSpace,
  createThing,
  deleteSpace,
  getSpaceByKey,
} from './services/worldService.js';
import { createNote } from './services/notesService.js';

function arg(name: string, fallback: string): string {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (hit) return hit.split('=').slice(1).join('=');
  const idx = process.argv.indexOf(`--${name}`);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

const USERNAME = arg('user', 'FREDRIC');
const SPACE_KEY = arg('space', 'main_office');
const RESET = process.argv.includes('--reset');

async function main(): Promise<void> {
  const [user] = await db.select().from(users).where(eq(users.username, USERNAME.toUpperCase()));
  if (!user) throw new Error(`No user '${USERNAME}' — run \`npm run seed\` first.`);

  const existing = await getSpaceByKey(SPACE_KEY);
  if (existing) {
    if (!RESET) {
      console.log(`Space '${SPACE_KEY}' already exists (id ${existing.id}). Pass --reset to rebuild it.`);
      return;
    }
    // Objects cascade from the space, so this clears the room in one step.
    await deleteSpace({ id: existing.id });
    console.log(`Removed the existing '${SPACE_KEY}'.`);
  }

  const space = await createSpace({
    userId: user.id,
    key: SPACE_KEY,
    name: 'Main Office',
    kind: 'office',
  });
  const spaceId = space.id as number;
  console.log(`Created space '${SPACE_KEY}' (id ${spaceId}) for ${user.username}.`);

  const place = (fields: Record<string, unknown>) =>
    createThing({
      userId: user.id,
      spaceId,
      bindingKind: 'none',
      type: 'box',
      label: 'Object',
      ...fields,
    } as Parameters<typeof createThing>[0]);

  // A desk opens one folder — here the root of My Documents.
  await place({
    label: `${user.username}'s Desk`, type: 'desk', zone: 'north_east',
    bindingKind: 'crud', bindingTarget: 'documents',
  });

  // A filing cabinet holds drawers; each drawer opens its own folder.
  const cabinet = await place({ label: 'Filing Cabinet', type: 'cabinet', zone: 'north_west' });

  // An unconnected box — click it in the office to choose a folder.
  await place({ label: 'New Box', type: 'box', zone: 'south_west' });

  await place({
    label: 'Workstation', type: 'workstation', zone: 'north_east',
    bindingKind: 'workstation',
  });

  await place({
    label: 'Garage Shelf', type: 'shelf', zone: 'west',
    bindingKind: 'crud', bindingTarget: 'motorcycles',
  });

  await place({
    label: 'Ingest Rack', type: 'rack', zone: 'server_room',
    bindingKind: 'service', bindingTarget: 'docs-api',
  });

  // Bind the cabinet's first drawer to a folder the user actually owns.
  const [folder] = await db
    .select({ id: documentFolders.id, name: documentFolders.name })
    .from(documentFolders)
    .where(and(eq(documentFolders.user_id, user.id)))
    .orderBy(asc(documentFolders.id))
    .limit(1);

  for (let i = 1; i <= 3; i++) {
    const bound = i === 1 && folder;
    await createThing({
      userId: user.id,
      spaceId,
      parentThingId: cabinet.id as number,
      label: bound ? folder.name : `Drawer ${i}`,
      type: 'drawer',
      slot: `drawer_${i}`,
      bindingKind: bound ? 'crud' : 'none',
      bindingTarget: bound ? 'documents' : '',
      bindingScope: bound ? `folderId=${folder.id}` : '',
    });
  }
  if (folder) {
    console.log(`Put a cabinet with 3 drawers; drawer 1 opens folder '${folder.name}' (id ${folder.id}).`);
  } else {
    console.log(
      `${user.username} has no document folders, so no drawer is connected yet.\n` +
      `Create one under My Documents, then re-run with --reset.`,
    );
  }

  // A bookshelf at the root of My Things — works even with zero folders.
  await place({
    label: 'Things Shelf', type: 'bookshelf', zone: 'east',
    bindingKind: 'crud', bindingTarget: 'my_things',
  });
  console.log(`Put a bookshelf at the root of My Things.`);

  // A post-it — Phase 2's "objects that own data" class. Bound kind:'none'
  // (the seed's own default), it owns a world_notes row keyed by its own
  // thing id rather than binding to anything, so its text is written after
  // placement, not at create time.
  const welcomeNote = await place({ label: 'Welcome Note', type: 'postit', zone: 'north_east' });
  await createNote({ userId: user.id, thingId: welcomeNote.id as number, body: 'Welcome to the office!', color: 'yellow' });
  console.log(`Pinned a welcome post-it.`);

  const total = await db.select({ id: worldSpaces.id }).from(worldSpaces);
  console.log(`\nDone. ${total.length} space(s). Open http://localhost:5173/office`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('seed-office failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
