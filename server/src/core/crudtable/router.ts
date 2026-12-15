// CRUDTable Router
// Integration hooks for index.ts

import type { Session, ClientRequest, ScreenResponse } from '../types/index.js';
import { getConfigByScreenId } from './registry.js';
import { buildListScreen, handleList, buildFormScreen, handleForm, buildDeleteConfirmScreen, handleDeleteConfirm } from './runtime.js';
import { buildLoginScreen } from '../screens/login.js';
import { hasPermission } from '../services/access.js';

// Handle a CRUD screen request (called from message handler)
export async function handleCRUDScreen(
  session: Session,
  request: ClientRequest
): Promise<ScreenResponse | null> {
  const match = getConfigByScreenId(session.currentScreen);
  if (!match) return null;

  const { config, mode } = match;
  const base = { sessionId: session.id };

  // Auth checks
  if (config.requireAuth !== false && !session.authenticated) {
    session.currentScreen = 'LOGIN';
    return {
      ...buildLoginScreen('Please sign on to continue', 'warning'),
      ...base,
    };
  }

  if (config.requirePermission && !hasPermission(session, config.requirePermission)) {
    session.currentScreen = 'MAIN_MENU';
    return {
      ...buildLoginScreen('Access denied. Insufficient permissions.', 'error'),
      ...base,
    };
  }

  if (mode === 'list') {
    return await handleList(config, session, request);
  }

  if (mode === 'confirm_delete') {
    return await handleDeleteConfirm(config, session, request);
  }

  return await handleForm(config, session, request);
}

// Build a CRUD screen for session resume (called from getCurrentScreenResponse)
export async function buildCRUDScreenForResume(
  session: Session
): Promise<Omit<ScreenResponse, 'sessionId'> | null> {
  const match = getConfigByScreenId(session.currentScreen);
  if (!match) return null;

  const { config, mode } = match;

  // Auth checks
  if (config.requireAuth !== false && !session.authenticated) {
    session.currentScreen = 'LOGIN';
    return buildLoginScreen();
  }

  if (config.requirePermission && !hasPermission(session, config.requirePermission)) {
    session.currentScreen = 'MAIN_MENU';
    const { mainMenuScreen } = await import('../screens/mainMenu.js');
    return mainMenuScreen(session);
  }

  try {
    if (mode === 'list') {
      return await buildListScreen(config, session);
    }

    if (mode === 'confirm_delete') {
      return await buildDeleteConfirmScreen(config, session);
    }

    return await buildFormScreen(config, session);
  } catch (err) {
    // Stale persisted context (e.g. a deleted folder) must not lock the user
    // out on every resume — fall back to the main menu with a clean stack.
    console.error(`Resume of ${session.currentScreen} failed, falling back to MAIN_MENU:`, err);
    session.currentScreen = 'MAIN_MENU';
    session.screenStack = [];
    const { mainMenuScreen } = await import('../screens/mainMenu.js');
    return mainMenuScreen(session);
  }
}
