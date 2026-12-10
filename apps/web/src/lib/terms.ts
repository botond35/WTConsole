import { useTranslation } from "react-i18next";
import { BUSINESS_TYPE_CONFIG } from "@wt/shared";
import { useActiveBusiness } from "../auth/BusinessProvider.tsx";

/** What this business calls clients and bookings ("Gazdik", "Séták", "Szállások"…). */
export function useTerms() {
  const { t } = useTranslation();
  const { business } = useActiveBusiness();
  const terms = BUSINESS_TYPE_CONFIG[business.type].terms;
  return {
    client: t(`terms.${terms.client}`),
    clients: t(`terms.${terms.clients}`),
    booking: t(`terms.${terms.booking}`),
    bookings: t(`terms.${terms.bookings}`),
  };
}
