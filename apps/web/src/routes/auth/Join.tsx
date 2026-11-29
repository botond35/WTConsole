/**
 * /join/:token — a colleague opens the owner's single-use invitation link,
 * signs in (or creates an account) and joins the team with the
 * responsibility the owner chose.
 */
import { Link, useNavigate, useParams } from "react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { joinBusiness, readInvitation, type InvitationState } from "@wt/data";
import { isBuiltInRole, type InvitationDoc } from "@wt/shared";
import { isRealUser, useAuth } from "../../auth/AuthProvider.tsx";
import { db } from "../../firebase.ts";
import { AuthShell } from "../../layout/AuthShell.tsx";
import { Button, ErrorNote, Spinner } from "../../ui/index.tsx";

export function Join() {
  const { token = "" } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const real = isRealUser(user);
  const [state, setState] = useState<{ state: InvitationState; invite?: InvitationDoc } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!real) return;
    readInvitation(db, token)
      .then(setState)
      .catch(() => setState({ state: "not_found" }));
  }, [real, token]);

  const next = encodeURIComponent(`/join/${token}`);

  if (user === undefined) return <Spinner />;

  if (!real) {
    return (
      <AuthShell eyebrow={t("join.eyebrow")} title={t("join.title")} intro={t("join.signInFirst")}>
        <div className="grid gap-3">
          <Link
            to={`/signup?next=${next}`}
            className="inline-flex min-h-12 items-center justify-center rounded-full bg-leaf px-6 font-bold text-white transition hover:-translate-y-0.5 dark:text-cream"
          >
            {t("join.createAccount")}
          </Link>
          <Link
            to={`/login?next=${next}`}
            className="inline-flex min-h-12 items-center justify-center rounded-full border border-leaf px-6 font-bold text-leaf transition hover:bg-sage"
          >
            {t("auth.signIn")}
          </Link>
        </div>
      </AuthShell>
    );
  }

  if (!state) return <Spinner />;

  if (state.state !== "valid" || !state.invite) {
    return (
      <AuthShell eyebrow={t("join.eyebrow")} title={t(`join.states.${state.state}`)} intro={t("join.askAgain")}>
        <Link to="/console" className="font-semibold text-leaf hover:underline">
          {t("join.toConsole")} →
        </Link>
      </AuthShell>
    );
  }

  const invite = state.invite;
  const role = isBuiltInRole(invite.roleId) ? t(`team.roles.${invite.roleId}`) : t("team.roles.custom");
  const wrongEmail = !!invite.email && invite.email !== (user?.email ?? "").toLowerCase();

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      await joinBusiness(db, token, invite, { uid: user!.uid, displayName: user!.displayName ?? "", email: user!.email ?? "" });
      navigate("/console", { replace: true });
    } catch (e) {
      console.error(e);
      setError(t("join.failed"));
      setBusy(false);
    }
  }

  return (
    <AuthShell eyebrow={t("join.eyebrow")} title={invite.bizName} intro={t("join.body", { role })}>
      {wrongEmail ? (
        <ErrorNote>{t("join.wrongEmail", { email: invite.email })}</ErrorNote>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-hush">{t("join.signedInAs", { email: user?.email })}</p>
          {error && <ErrorNote>{error}</ErrorNote>}
          <Button className="min-h-12 w-full text-base" onClick={accept} loading={busy}>
            {t("join.accept")}
          </Button>
        </div>
      )}
    </AuthShell>
  );
}
