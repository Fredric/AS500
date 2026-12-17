import { test, expect, type Page } from '@playwright/test';
import pkg from 'pg';

const { Pool } = pkg;

/**
 * The virtual office from the browser end: one room, two camera views, a
 * left rail of everything in it and a right-hand panel for the selection.
 *
 * The room itself is a WebGL canvas, so these tests drive the rail and the
 * panel — the same selection the canvas shares. The protocol-level half lives
 * in `server/scripts/world-loop-check.mjs`, which drives the terminal
 * WebSocket directly.
 */

const SPACE_KEY = 'e2e_office';
const SPACE_KEY_2 = 'e2e_office_annex';
const CONN = process.env.DATABASE_URL || 'postgresql://as500:as500@localhost:5433/as500';

const OFFICE_FOLDER = 'E2E Office Folder';
const OFFICE_DOC = 'E2E-OFFICE-DOC.pdf';
/** A box's folder tree — Root / Fiction / Sci-Fi / one file, plus Nonfiction. */
const ROOT_FOLDER = 'E2E Books Root';
const SUBFOLDER_A = 'E2E Fiction';
const SUBFOLDER_B = 'E2E Nonfiction';
const NESTED_FOLDER = 'E2E Sci-Fi';
const NESTED_FILE = 'E2E-NESTED-DOC.pdf';

async function seedOffice(): Promise<void> {
  const pool = new Pool({ connectionString: CONN });
  try {
    // Seeded under FREDRIC so the refusal test can view it as a different,
    // non-admin user. An admin bypasses every permission check by design, so
    // the owner must be the admin and the outsider the plain user.
    const { rows: [user] } = await pool.query(`SELECT id FROM users WHERE username = 'FREDRIC'`);
    if (!user) throw new Error('FREDRIC must exist — run the seed first');

    await cleanOffice(pool);

    const { rows: [folder] } = await pool.query(
      `INSERT INTO document_folders (user_id, name) VALUES ($1, $2) RETURNING id`,
      [user.id, OFFICE_FOLDER],
    );
    await pool.query(
      `INSERT INTO document_items
         (user_id, folder_id, name, file_type, storage_path, original_filename, size_bytes, ingest_status)
       VALUES ($1, $2, $3, 'pdf', 'storage/e2e/doc.pdf', 'doc.pdf', 1234, 'ready')`,
      [user.id, folder.id, OFFICE_DOC],
    );

    const { rows: [root] } = await pool.query(
      `INSERT INTO document_folders (user_id, name) VALUES ($1, $2) RETURNING id`,
      [user.id, ROOT_FOLDER],
    );
    const { rows: [fiction] } = await pool.query(
      `INSERT INTO document_folders (user_id, parent_id, name) VALUES ($1, $2, $3) RETURNING id`,
      [user.id, root.id, SUBFOLDER_A],
    );
    await pool.query(
      `INSERT INTO document_folders (user_id, parent_id, name) VALUES ($1, $2, $3)`,
      [user.id, root.id, SUBFOLDER_B],
    );
    const { rows: [scifi] } = await pool.query(
      `INSERT INTO document_folders (user_id, parent_id, name) VALUES ($1, $2, $3) RETURNING id`,
      [user.id, fiction.id, NESTED_FOLDER],
    );
    await pool.query(
      `INSERT INTO document_items
         (user_id, folder_id, name, file_type, storage_path, original_filename, size_bytes, ingest_status)
       VALUES ($1, $2, $3, 'pdf', 'storage/e2e/nested.pdf', 'nested.pdf', 999, 'ready')`,
      [user.id, scifi.id, NESTED_FILE],
    );

    const { rows: [space] } = await pool.query(
      `INSERT INTO world_spaces (key, name, kind, owner_user_id) VALUES ($1, 'E2E Office', 'office', $2) RETURNING id`,
      [SPACE_KEY, user.id],
    );

    // A cabinet whose one drawer is bound to a folder.
    const { rows: [cabinet] } = await pool.query(
      `INSERT INTO world_things (space_id, type, label, zone, owner_user_id, binding)
       VALUES ($1, 'cabinet', 'E2E Cabinet', 'north_east', $2, '{"kind":"none"}'::jsonb) RETURNING id`,
      [space.id, user.id],
    );
    await pool.query(
      `INSERT INTO world_things (space_id, parent_thing_id, type, label, slot, owner_user_id, binding)
       VALUES ($1, $2, 'drawer', 'E2E Drawer', 'drawer_1', $3, $4::jsonb)`,
      [space.id, cabinet.id, user.id,
       JSON.stringify({ kind: 'crud', configId: 'documents', scope: { folderId: folder.id } })],
    );

    // A box on a folder tree, for browsing to depth.
    await pool.query(
      `INSERT INTO world_things (space_id, type, label, zone, owner_user_id, binding)
       VALUES ($1, 'box', 'E2E Box', 'south', $2, $3::jsonb)`,
      [space.id, user.id,
       JSON.stringify({ kind: 'crud', configId: 'documents', scope: { folderId: root.id } })],
    );

    // An unconnected crate.
    await pool.query(
      `INSERT INTO world_things (space_id, type, label, zone, owner_user_id, binding)
       VALUES ($1, 'crate', 'E2E Crate', 'south_west', $2, '{"kind":"none"}'::jsonb)`,
      [space.id, user.id],
    );

    // A postit with no world_notes row at all — the empty state.
    await pool.query(
      `INSERT INTO world_things (space_id, type, label, zone, owner_user_id, binding)
       VALUES ($1, 'postit', 'E2E Postit', 'south', $2, '{"kind":"none"}'::jsonb)`,
      [space.id, user.id],
    );

    // A second space, and a door to it.
    const { rows: [annex] } = await pool.query(
      `INSERT INTO world_spaces (key, name, kind, owner_user_id) VALUES ($1, 'E2E Annex', 'office', $2) RETURNING id`,
      [SPACE_KEY_2, user.id],
    );
    await pool.query(
      `INSERT INTO world_things (space_id, type, label, zone, owner_user_id, binding)
       VALUES ($1, 'desk', 'E2E Annex Desk', 'north_east', $2, '{"kind":"none"}'::jsonb)`,
      [annex.id, user.id],
    );
    await pool.query(
      `INSERT INTO world_things (space_id, type, label, zone, owner_user_id, binding)
       VALUES ($1, 'door', 'E2E Door', 'south_east', $2, $3::jsonb)`,
      [space.id, user.id, JSON.stringify({ kind: 'door', spaceKey: SPACE_KEY_2, spaceId: annex.id, spaceName: 'E2E Annex' })],
    );
  } finally {
    await pool.end();
  }
}

async function cleanOffice(pool?: InstanceType<typeof Pool>): Promise<void> {
  const own = !pool;
  const p = pool ?? new Pool({ connectionString: CONN });
  try {
    // world_things cascades from world_spaces; document_items cascade from
    // their folder via FK. document_folders.parent_id is a plain column with
    // no FK, so every folder level must be named here.
    await p.query(`DELETE FROM world_spaces WHERE key = ANY($1::text[])`, [[SPACE_KEY, SPACE_KEY_2]]);
    await p.query(
      `DELETE FROM document_folders WHERE name = ANY($1::text[])`,
      [[OFFICE_FOLDER, ROOT_FOLDER, SUBFOLDER_A, SUBFOLDER_B, NESTED_FOLDER]],
    );
  } finally {
    if (own) await p.end();
  }
}

/** Sign in at the login gate, then open the test space. */
async function openOffice(page: Page, user: string, pass: string): Promise<void> {
  await page.goto('http://localhost:5173', { waitUntil: 'domcontentloaded' });
  await page.locator('text=● Connected').waitFor({ state: 'visible', timeout: 15000 });

  const username = page.locator('input[type="text"]').first();
  await username.waitFor({ state: 'visible', timeout: 10000 });
  await username.fill(user);
  await username.press('Tab');
  const password = page.locator('input[type="password"]');
  await password.fill(pass);
  await password.press('Enter');
  await page.locator('.topbar').waitFor({ state: 'visible', timeout: 15000 });

  await page.goto(`http://localhost:5173/office?space=${SPACE_KEY}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.space-pick select')).toHaveValue(SPACE_KEY, { timeout: 15000 });
}

function railRow(page: Page, name: string) {
  return page.locator('.rail-row', { has: page.locator('.rail-row__name', { hasText: name }) });
}

test.describe('Virtual office — containers open folders', () => {
  test.beforeAll(async () => { await seedOffice(); });
  test.afterAll(async () => { await cleanOffice(); });

  test('a drawer resolves to the real records of the folder it is bound to', async ({ page }) => {
    await openOffice(page, 'FREDRIC', 'fredric');

    // The rail lists the cabinet with its drawer, labelled by the folder.
    await expect(railRow(page, 'E2E Cabinet')).toBeVisible({ timeout: 15000 });
    const drawer = railRow(page, 'E2E Drawer');
    await expect(drawer).toContainText(OFFICE_FOLDER);
    await drawer.click();

    // The panel names the drawer's place and the folder, and lists its file.
    await expect(page.locator('.side .eyebrow').first()).toHaveText(/DRAWER 1 OF 1 · E2E CABINET/);
    await expect(page.locator('.side .panel-title')).toHaveText(OFFICE_FOLDER);
    await expect(page.locator('.chip--docs')).toBeVisible();
    await expect(page.locator('.doc-row__name')).toHaveText([OFFICE_DOC]);
  });

  test('selecting the cabinet opens its drawer', async ({ page }) => {
    await openOffice(page, 'FREDRIC', 'fredric');
    await railRow(page, 'E2E Cabinet').click();
    await expect(page.locator('.side .panel-title')).toHaveText(OFFICE_FOLDER);
    await expect(page.locator('.drawer-tab')).toHaveCount(1);
  });

  test('a box browses its folder tree to any depth, and back up', async ({ page }) => {
    await openOffice(page, 'FREDRIC', 'fredric');
    await railRow(page, 'E2E Box').click();

    const folders = page.locator('.folder-row__name');
    await expect(folders).toHaveText([SUBFOLDER_A, SUBFOLDER_B]);

    await page.locator('.folder-row', { hasText: SUBFOLDER_A }).click();
    await page.locator('.folder-row', { hasText: NESTED_FOLDER }).click();
    await expect(page.locator('.crumb--current')).toHaveText(NESTED_FOLDER);
    await expect(page.locator('.doc-row__name')).toHaveText([NESTED_FILE]);

    // Up one folder, then the root crumb.
    await page.locator('.browser__path button[aria-label="Up one folder"]').click();
    await expect(page.locator('.crumb--current')).toHaveText(SUBFOLDER_A);
    await page.locator('.crumb').first().click();
    await expect(folders).toHaveText([SUBFOLDER_A, SUBFOLDER_B]);
  });

  test('a box remembers the last folder it was opened at', async ({ page }) => {
    await openOffice(page, 'FREDRIC', 'fredric');
    await railRow(page, 'E2E Box').click();
    await page.locator('.folder-row', { hasText: SUBFOLDER_A }).click();
    await expect(page.locator('.crumb--current')).toHaveText(SUBFOLDER_A);

    await railRow(page, 'E2E Crate').click();
    await railRow(page, 'E2E Box').click();
    await expect(page.locator('.crumb--current')).toHaveText(SUBFOLDER_A);
  });

  test('another user sees the furniture but is refused its contents', async ({ page }) => {
    await openOffice(page, 'KALLE', 'password');

    // Visible, named and closed: the object is never hidden, only refused —
    // otherwise the room's furniture would change depending on who is looking.
    const drawer = railRow(page, 'E2E Drawer');
    await expect(drawer).toBeVisible({ timeout: 15000 });
    await expect(drawer).not.toContainText(OFFICE_FOLDER);
    await drawer.click();
    await expect(page.locator('.side .panel-title')).toHaveText('E2E Drawer');
    await expect(page.locator('.chip--locked')).toBeVisible();
    await expect(page.locator('.doc-row')).toHaveCount(0);
  });

  test('an unconnected crate is connected to a folder from the panel', async ({ page }) => {
    await openOffice(page, 'FREDRIC', 'fredric');
    const crate = railRow(page, 'E2E Crate');
    await crate.click();

    await expect(page.locator('.connect')).toBeVisible();
    await page.locator('.source-card', { hasText: 'Documents' }).click();
    await page.locator('.connect-row', { hasText: ROOT_FOLDER }).locator('.connect-row__go').click();

    await expect(crate).toContainText(ROOT_FOLDER, { timeout: 10000 });
    await expect(page.locator('.folder-row__name')).toHaveText([SUBFOLDER_A, SUBFOLDER_B]);
  });

  test('the server refuses a container bound to anything but a folder source', async () => {
    const tokenRes = await fetch('http://localhost:3002/api/auth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'FREDRIC', password: 'fredric' }),
    });
    const { access_token: token } = await tokenRes.json();

    const spacesRes = await fetch(`http://localhost:3006/world/api/spaces?token=${token}`);
    const { spaces } = await spacesRes.json();
    const space = spaces.find((s: { key: string }) => s.key === SPACE_KEY);

    const createRes = await fetch(`http://localhost:3002/api/world_things?spaceId=${space.id}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        label: 'E2E Bad Box', type: 'box', zone: 'south',
        bindingKind: 'crud', bindingTarget: 'motorcycles',
      }),
    });

    expect(createRes.status).toBe(400);
    const body = await createRes.json();
    expect(body.error.fields[0].message).toContain('opens a folder');
  });
});

test.describe('Virtual office — other objects', () => {
  test.beforeAll(async () => { await seedOffice(); });
  test.afterAll(async () => { await cleanOffice(); });

  test('a postit starts empty, is editable from the panel, and persists across a reload', async ({ page }) => {
    await openOffice(page, 'FREDRIC', 'fredric');
    await railRow(page, 'E2E Postit').click();

    const body = page.locator('.note-editor');
    await expect(body).toHaveValue('');
    await body.fill('Hello from Playwright');
    await page.locator('.side .btn--go', { hasText: 'Save' }).click();
    await expect(body).toHaveValue('Hello from Playwright');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await railRow(page, 'E2E Postit').click({ timeout: 15000 });
    await expect(page.locator('.note-editor')).toHaveValue('Hello from Playwright', { timeout: 10000 });
  });

  test('going through a door switches spaces and shows the target\'s own objects', async ({ page }) => {
    await openOffice(page, 'FREDRIC', 'fredric');
    await railRow(page, 'E2E Door').click();
    await page.locator('.side button', { hasText: 'Go through' }).click();

    await expect(page.locator('.space-pick select')).toHaveValue(SPACE_KEY_2, { timeout: 15000 });
    await expect(railRow(page, 'E2E Annex Desk')).toBeVisible({ timeout: 15000 });
    await expect(railRow(page, 'E2E Door')).toHaveCount(0);
  });

  test('the room switches between the 3D and plan views', async ({ page }) => {
    await openOffice(page, 'FREDRIC', 'fredric');
    const plan = page.locator('.seg__opt', { hasText: 'PLAN' });
    await plan.click();
    await expect(plan).toHaveAttribute('aria-pressed', 'true');
    // Arranging lives only in the plan view.
    await expect(page.locator('.tb--text', { hasText: 'Arrange' })).toBeVisible();
    await page.locator('.seg__opt', { hasText: '3D' }).click();
    await expect(page.locator('.tb--text', { hasText: 'Arrange' })).toHaveCount(0);
    await expect(page.locator('button[aria-label="Orbit left"]')).toBeVisible();
  });
});
