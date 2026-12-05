import type { SyncedTableName } from './schema';

/**
 * Columns that only mean something on this phone and never go to the server (Plan 106): which
 * member is "me" here, where a file sits on this phone, a preview made on this phone.
 * `server_seq` is set by the server and never sent either.
 */
export const DEVICE_ONLY_COLUMNS: Partial<Record<SyncedTableName, string[]>> = {
  trip_members: ['is_me'],
  photos: ['local_uri'],
  attachments: ['local_uri', 'upload_state', 'upload_note'],
  studio_projects: ['thumbnail_uri'],
};
