/**
 * The phone's sync format (Plan 106). Raise it whenever a synced table's columns change; the
 * server refuses phones below its `min_sync_schema_version` (docs/12).
 */
export const SYNC_SCHEMA_VERSION = 1;
