import { useEffect, useState } from "react";
import { onSnapshot, type DocumentReference, type DocumentSnapshot, type FirestoreError, type Query, type QuerySnapshot } from "firebase/firestore";

export type WithId<T> = T & { id: string };

interface LiveState<T> {
  data: T;
  loading: boolean;
  error: Error | null;
}

export interface LiveOptions {
  /**
   * Ignore snapshots that still contain this client's unsaved writes. Use when
   * the value is used to open further listeners that the server must allow
   * (e.g. the user's lastBusinessId right after onboarding).
   */
  serverConfirmed?: boolean;
}

/**
 * A listener that hit permission-denied is dead. Right after a batch that
 * grants access (onboarding, accepting an invite) the server may still be a
 * moment behind, so retry a few times before reporting the error.
 */
function subscribe<S extends DocumentSnapshot | QuerySnapshot>(
  start: (next: (s: S) => void, fail: (e: FirestoreError) => void) => () => void,
  onData: (s: S) => void,
  onError: (e: FirestoreError) => void,
): () => void {
  let unsub = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;
  const run = () => {
    unsub = start(
      (s) => {
        attempt = 0;
        onData(s);
      },
      (e) => {
        if (e.code === "permission-denied" && attempt < 4) {
          attempt++;
          timer = setTimeout(run, 400 * attempt);
        } else onError(e);
      },
    );
  };
  run();
  return () => {
    clearTimeout(timer);
    unsub();
  };
}

/**
 * Live query. `key` must change whenever the query changes (queries are not
 * comparable), e.g. `${bizId}:pending`. Pass null to skip.
 */
export function useCollection<T>(q: Query | null, key: string, opts: LiveOptions = {}): LiveState<WithId<T>[]> {
  const [state, setState] = useState<LiveState<WithId<T>[]> & { key: string | null }>({ data: [], loading: !!q, error: null, key: null });
  useEffect(() => {
    if (!q) {
      setState({ data: [], loading: false, error: null, key });
      return;
    }
    setState((s) => ({ ...s, loading: true }));
    return subscribe<QuerySnapshot>(
      (next, fail) => onSnapshot(q, { includeMetadataChanges: !!opts.serverConfirmed }, next, fail),
      (snap) => {
        if (opts.serverConfirmed && snap.metadata.hasPendingWrites) return;
        setState({ data: snap.docs.map((d) => ({ id: d.id, ...(d.data() as T) })), loading: false, error: null, key });
      },
      (error) => {
        console.error("useCollection", key, error);
        setState({ data: [], loading: false, error, key });
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return settled(state, key, !!q);
}

export function useDocument<T>(ref: DocumentReference | null, key: string, opts: LiveOptions = {}): LiveState<WithId<T> | null> {
  const [state, setState] = useState<LiveState<WithId<T> | null> & { key: string | null }>({ data: null, loading: !!ref, error: null, key: null });
  useEffect(() => {
    if (!ref) {
      setState({ data: null, loading: false, error: null, key });
      return;
    }
    setState((s) => ({ ...s, loading: true }));
    return subscribe<DocumentSnapshot>(
      (next, fail) => onSnapshot(ref, { includeMetadataChanges: !!opts.serverConfirmed }, next, fail),
      (snap) => {
        if (opts.serverConfirmed && snap.metadata.hasPendingWrites) return;
        setState({ data: snap.exists() ? ({ id: snap.id, ...(snap.data() as T) } as WithId<T>) : null, loading: false, error: null, key });
      },
      (error) => {
        console.error("useDocument", key, error);
        setState({ data: null, loading: false, error, key });
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return settled(state, key, !!ref);
}

/**
 * Until the listener for the CURRENT key has answered, report loading. Without
 * this, the first render after the key changes (e.g. auth restored) returns
 * the previous key's "not loaded / empty" result, and route guards act on it.
 */
function settled<T>(state: LiveState<T> & { key: string | null }, key: string, active: boolean): LiveState<T> {
  if (active && state.key !== key) return { data: state.data, loading: true, error: null };
  return { data: state.data, loading: state.loading, error: state.error };
}
