import {
  downloadNow,
  filesOnce,
  type FileIO,
  type FilesServer,
  pendingChanges,
  syncCursor,
  syncOnce,
  type SyncResult,
  type SyncServer,
} from '@triposaur/db';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';

import { authClient } from '@/auth/supabase';
import { Body, Screen } from '@/ui/kit';

import { fileIO, filesServer, onWifi } from './files';
import { useDataVersion, useDb, useInvalidate } from './provider';

/** The server's sync functions through Supabase (Plan 106). */
export function supabaseServer(): SyncServer {
  const call = async <T,>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const client = authClient();
    if (!client) throw new Error("Sign-in isn't set up in this build.");
    const { data, error } = await client.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data as T;
  };
  return {
    push: (schemaVersion, changes) => call('sync_push', { schema_version: schemaVersion, changes }),
    pull: (schemaVersion, cursor, pageSize) =>
      call('sync_pull', { schema_version: schemaVersion, cursor, page_size: pageSize }),
  };
}

export interface SyncStatus {
  /** Changes waiting to go to the server. */
  pending: number;
  /** The last run couldn't reach the server. */
  offline: boolean;
  /** The last run went wrong for another reason (a bug, a server error), Plan 107. */
  failed: boolean;
  /** The server needs a newer app. */
  tooOld: boolean;
  syncing: boolean;
  /** This phone has never finished a pull (a new phone). */
  neverSynced: boolean;
  /** Changes the server refused and put back, until dismissed. */
  rejected: { table: string; rowId: string }[];
  /** Why the last run stopped or what was refused; shown only in development builds. */
  error?: string;
  dismissRejected: () => void;
  refresh: () => Promise<void>;
}

const idle: SyncStatus = {
  pending: 0,
  offline: false,
  failed: false,
  tooOld: false,
  syncing: false,
  neverSynced: false,
  rejected: [],
  dismissRejected: () => {},
  refresh: async () => {},
};

const SyncContext = createContext<SyncStatus>(idle);

/** Downloads a document's backed-up file now and gives its new address (Plan 108). */
type Download = (attachmentId: string) => Promise<string>;
const DownloadContext = createContext<Download>(async () => {
  throw new Error('Files are not available here');
});

export function useDownloadDocument(): Download {
  return useContext(DownloadContext);
}

export function useSyncStatus(): SyncStatus {
  return useContext(SyncContext);
}

/** After an offline run, try again after these waits, then only on the usual moments. */
const RETRY_MS = [5_000, 30_000, 120_000, 600_000];
const FAILED_RETRY_MS = [120_000, 600_000];
const AFTER_CHANGE_MS = 2_000;
/** A new phone shows the app after this long even if the first pull hasn't answered. */
const FIRST_SYNC_MAX_MS = 15_000;

/**
 * Keeps this account's trips in step with the server (Plan 106): a sync runs when the app opens,
 * when it comes back to the foreground, two seconds after a local change, and on request. One run
 * at a time. A new phone waits for its first pull ("Getting your trips…").
 */
export function SyncProvider({
  server: given,
  files: givenFiles,
  wifi = onWifi,
  children,
}: {
  server?: SyncServer;
  /** The files function and this phone's files (Plan 108); real ones unless a test gives some. */
  files?: { server: FilesServer; io: FileIO };
  wifi?: () => Promise<boolean>;
  children: ReactNode;
}) {
  const db = useDb();
  const version = useDataVersion();
  const invalidate = useInvalidate();
  const server = useMemo(() => given ?? supabaseServer(), [given]);
  const files = useMemo(() => givenFiles ?? { server: filesServer(), io: fileIO() }, [givenFiles]);

  const [neverSynced, setNeverSynced] = useState(() => syncCursor(db) === null);
  const [firstDone, setFirstDone] = useState(() => syncCursor(db) !== null);
  const [last, setLast] = useState<Pick<SyncResult, 'offline' | 'failed' | 'tooOld' | 'error'>>({
    offline: false,
    failed: false,
    tooOld: false,
  });
  const [syncing, setSyncing] = useState(false);
  const [rejected, setRejected] = useState<SyncStatus['rejected']>([]);

  const running = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  const retry = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = useRef(true);
  // The run itself, for retries and repeat runs scheduled from inside it.
  const runRef = useRef<() => Promise<void>>(async () => {});

  const schedule = useCallback((ms: number, run: () => void) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(run, ms);
  }, []);

  const run = useCallback(async (): Promise<void> => {
    if (running.current) {
      again.current = true;
      return running.current;
    }
    const work = (async () => {
      setSyncing(true);
      const result = await syncOnce(db, server);
      if (!live.current) return;
      setSyncing(false);
      setLast({
        offline: result.offline,
        failed: result.failed,
        tooOld: result.tooOld,
        error: result.error,
      });
      // A broken sync is an error in every build (Plan 107), never passed off as offline.
      if (result.failed) console.error('Sync failed:', result.error);
      if (__DEV__) {
        // Development builds say what each run did (Plan 106), to check the setup.
        console.log(
          `Sync: sent ${result.pushed}, received ${result.pulled}, refused ${result.rejected.length}, waiting ${pendingChanges(db)}${result.offline ? ', offline' : ''}`,
        );
        if (result.error && !result.failed) console.warn('Sync:', result.error);
      }
      if (result.rejected.length) setRejected((r) => [...r, ...result.rejected]);
      if (syncCursor(db) !== null) setNeverSynced(false);
      setFirstDone(true);
      // Then ticket and document files (Plan 108): uploads waiting, and on Wi-Fi the ones
      // upcoming trips need. Their failures don't change the sync note.
      let filesChanged = false;
      if (!result.offline && !result.failed && !result.tooOld) {
        const f = await filesOnce(db, files.server, files.io, {
          wifi: await wifi(),
          today: new Date().toISOString().slice(0, 10),
        });
        filesChanged = f.uploaded + f.downloaded + f.refused > 0;
        if (__DEV__ && (filesChanged || f.error)) {
          console.log(
            `Files: uploaded ${f.uploaded}, downloaded ${f.downloaded}, refused ${f.refused}${f.error ? `, stopped: ${f.error}` : ''}`,
          );
        }
      }
      if (!live.current) return;
      if (result.pulled || result.pushed || result.rejected.length || filesChanged) invalidate();
      // Offline: try again soon. Broken: try again rarely; it may need a fix (Plan 107).
      const waits = result.failed ? FAILED_RETRY_MS : RETRY_MS;
      if ((result.offline || result.failed) && retry.current < waits.length) {
        schedule(waits[retry.current++]!, () => void runRef.current());
      } else if (!result.offline && !result.failed) {
        retry.current = 0;
      }
    })();
    running.current = work;
    try {
      await work;
    } finally {
      running.current = null;
      if (again.current && live.current) {
        again.current = false;
        void runRef.current();
      }
    }
  }, [db, server, files, wifi, invalidate, schedule]);
  useEffect(() => {
    runRef.current = run;
  }, [run]);

  // On opening, and whenever the app comes back to the foreground.
  useEffect(() => {
    live.current = true;
    void run();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        retry.current = 0;
        void run();
      }
    });
    const cap = setTimeout(() => setFirstDone(true), FIRST_SYNC_MAX_MS);
    return () => {
      live.current = false;
      sub.remove();
      clearTimeout(cap);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [run]);

  // Changes waiting, read again whenever the data or a run changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pending = useMemo(() => pendingChanges(db), [db, version, syncing]);

  // Two seconds after a local change (a pull refreshes too, but leaves nothing queued).
  useEffect(() => {
    // After a broken run, a change doesn't retry at once; the slower retries do (Plan 107).
    if (pending > 0 && !last.tooOld && !last.failed) {
      schedule(AFTER_CHANGE_MS, () => void runRef.current());
    }
  }, [version, pending, last.tooOld, last.failed, schedule]);

  const status = useMemo<SyncStatus>(
    () => ({
      pending,
      offline: last.offline,
      failed: last.failed,
      tooOld: last.tooOld,
      error: last.error,
      syncing,
      neverSynced,
      rejected,
      dismissRejected: () => setRejected([]),
      refresh: () => {
        retry.current = 0;
        return run();
      },
    }),
    [pending, last, syncing, neverSynced, rejected, run],
  );

  const download = useCallback<Download>(
    async (attachmentId) => {
      const uri = await downloadNow(db, files.server, files.io, attachmentId);
      invalidate();
      return uri;
    },
    [db, files, invalidate],
  );

  return (
    <SyncContext.Provider value={status}>
      <DownloadContext.Provider value={download}>
        {firstDone ? children : <FirstSync />}
      </DownloadContext.Provider>
    </SyncContext.Provider>
  );
}

function FirstSync() {
  return (
    <Screen>
      <Body>Getting your trips…</Body>
    </Screen>
  );
}
