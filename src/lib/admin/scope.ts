import { AsyncLocalStorage } from 'node:async_hooks';
import type { Settings } from './settings';
export const settingsScope = new AsyncLocalStorage<Settings>();
