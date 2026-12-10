import { collection, doc, orderBy, query } from "firebase/firestore";
import { useMemo } from "react";
import { buildLibrary, paths, type LibraryMedicine, type MedicineConfigDoc, type MedicineDoc } from "@wt/shared";
import { useActiveBusiness } from "../auth/BusinessProvider.tsx";
import { db } from "../firebase.ts";
import { useCollection, useDocument, type WithId } from "./firestore.ts";

/** The business's own products, the hidden built-ins, and the merged list the pickers search. */
export function useMedicineLibrary() {
  const { bizId } = useActiveBusiness();
  const custom = useCollection<MedicineDoc>(query(collection(db, paths.medicines(bizId)), orderBy("name")), `medicines:${bizId}`);
  const config = useDocument<MedicineConfigDoc>(doc(db, paths.medicineConfig(bizId)), `medicine-config:${bizId}`);
  const hidden = config.data?.hiddenBuiltins;
  const items: LibraryMedicine[] = useMemo(() => buildLibrary(custom.data, hidden ?? []), [custom.data, hidden]);
  return {
    items,
    custom: custom.data as WithId<MedicineDoc>[],
    hidden: useMemo(() => new Set(hidden ?? []), [hidden]),
    loading: custom.loading || config.loading,
    error: custom.error ?? config.error,
  };
}
