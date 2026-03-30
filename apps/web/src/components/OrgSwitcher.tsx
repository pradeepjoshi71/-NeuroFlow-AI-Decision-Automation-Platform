import { type FormEvent, useState } from "react";

import type { CreateOrganizationRequest, OrganizationSummary } from "../types/domain";

type BannerTone = "success" | "error" | "info";

interface OrgSwitcherProps {
  organizations: OrganizationSummary[];
  activeOrganizationId: string;
  isAuthenticated: boolean;
  onActiveOrganizationChange: (organizationId: string) => void;
  onCreateOrganization: (body: CreateOrganizationRequest) => Promise<void>;
  onRefreshOrganizations: () => Promise<void>;
  onMessage: (tone: BannerTone, message: string) => void;
}

export function OrgSwitcher(props: OrgSwitcherProps) {
  const [organizationName, setOrganizationName] = useState("");
  const [organizationSlug, setOrganizationSlug] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) {
      return;
    }
    setPending(true);
    try {
      await props.onCreateOrganization({
        name: organizationName.trim(),
        slug: organizationSlug.trim() || undefined,
      });
      setOrganizationName("");
      setOrganizationSlug("");
      props.onMessage("success", "Organization created.");
    } catch (error) {
      props.onMessage(
        "error",
        error instanceof Error ? error.message : "Unable to create organization.",
      );
    } finally {
      setPending(false);
    }
  }

  async function refresh() {
    try {
      await props.onRefreshOrganizations();
      props.onMessage("info", "Organizations refreshed.");
    } catch (error) {
      props.onMessage(
        "error",
        error instanceof Error ? error.message : "Unable to refresh organizations.",
      );
    }
  }

  return (
    <section className="card">
      <header className="card-header">
        <p className="eyebrow">Tenancy</p>
        <h2>Organizations</h2>
      </header>

      <div className="stack-small">
        <label className="field">
          <span>Current organization</span>
          <select
            value={props.activeOrganizationId}
            disabled={!props.isAuthenticated || props.organizations.length === 0}
            onChange={(event) => props.onActiveOrganizationChange(event.target.value)}
          >
            {props.organizations.length === 0 ? (
              <option value="">No organizations yet</option>
            ) : (
              props.organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name} ({org.role})
                </option>
              ))
            )}
          </select>
        </label>

        <button
          className="button ghost"
          onClick={refresh}
          type="button"
          disabled={!props.isAuthenticated}
        >
          Refresh list
        </button>
      </div>

      <form className="stack-small top-divider" onSubmit={submit}>
        <label className="field">
          <span>New organization name</span>
          <input
            value={organizationName}
            onChange={(event) => setOrganizationName(event.target.value)}
            placeholder="Acme Risk Labs"
            required
          />
        </label>
        <label className="field">
          <span>Slug (optional)</span>
          <input
            value={organizationSlug}
            onChange={(event) => setOrganizationSlug(event.target.value)}
            placeholder="acme-risk-labs"
          />
        </label>
        <button className="button primary" type="submit" disabled={!props.isAuthenticated || pending}>
          {pending ? "Creating..." : "Create organization"}
        </button>
      </form>
    </section>
  );
}
