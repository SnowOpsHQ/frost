import { useEffect, useState } from 'react';
import { AGENT_GRANTS_EMPTY, AGENT_GRANTS_EXPLAINER, AGENT_GRANTS_REVOKE_ALL_CONFIRM, AGENT_READ_TOOLS_HINT, AGENT_READ_TOOLS_LABEL, type AgentGrantView } from '@app/specs/agent-data.spec';
import { AGENT_ASK_TABLE, AGENT_POLISH_TEST_IDS } from '@app/specs/agent-panel.spec';
import { agentActions } from '../../agent-actions';
import { grantItems, grantSites } from '../../agent-view';

// The grants page (`agent-data.feature.md`, Grants page): every standing grant (the tool, the site,
// when), revoke one or all (all asks first, here in the panel), and the read tools' switch, with
// what a grant means said plainly. The list is main's (`agent.listGrants`), read again whenever
// main says the grants changed (`AgentState.grantsVersion`). Origins and labels are React text only.
// docs/plans/surface-polish.md, PR 11: one table answers "Will it ask me?" for every kind of tool (reading, with
// its switch; opening pages and clicking; JavaScript and MCP tools, which no site is exempt from), then the
// exempt sites, each address once with its permissions under it and the warning right above them.

export function AgentGrants({ grantsVersion, readToolsAllowed }: { readonly grantsVersion: number; readonly readToolsAllowed: boolean }) {
  const [grants, setGrants] = useState<readonly AgentGrantView[] | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void agentActions.listGrants().then((list) => {
      if (!live) return;
      setGrants(list ?? []);
      // Nothing left to revoke: the question goes too, or the next grant would bring it back.
      if ((list ?? []).length === 0) setConfirming(false);
    });
    return () => {
      live = false;
    };
  }, [grantsVersion]);

  const items = grantItems(grants ?? []);
  const revoke = (tool: string, origin: string) => {
    setBusy(true);
    void agentActions.revokeGrant(tool, origin).then((ok) => {
      setBusy(false);
      setMessage(ok ? null : 'That grant could not be revoked on disk. It stays revoked until frost quits; try again.');
    });
  };
  const revokeAll = () => {
    setBusy(true);
    setConfirming(false);
    void agentActions.revokeAllGrants().then((ok) => {
      setBusy(false);
      setMessage(ok ? 'Every site grant was revoked.' : 'The grants could not be revoked on disk. Try again.');
    });
  };

  return (
    <div className="agent-settings" data-testid="agent-grants">
      <section className="agent-group" aria-labelledby="agent-ask-title">
        <h3 id="agent-ask-title" className="agent-caps">
          {AGENT_ASK_TABLE.title}
        </h3>
        <ul className="agent-card agent-rows" data-testid={AGENT_POLISH_TEST_IDS.askTable}>
          <li className="agent-row agent-row-top">
            <label className="agent-row-text" htmlFor="agent-read-tools">
              <span className="agent-row-label">{AGENT_READ_TOOLS_LABEL}</span>
              <span id="agent-read-tools-hint" className="agent-row-help">
                {AGENT_READ_TOOLS_HINT}
              </span>
            </label>
            <input
              id="agent-read-tools"
              type="checkbox"
              role="switch"
              className="agent-switch"
              data-testid="agent-read-tools"
              aria-label={AGENT_READ_TOOLS_LABEL}
              aria-describedby="agent-read-tools-hint"
              checked={readToolsAllowed}
              onChange={(event) => {
                const allowed = event.target.checked;
                void agentActions.setReadToolsAllowed(allowed).then((ok) => setMessage(ok ? null : 'That setting could not be saved. Try again.'));
              }}
            />
          </li>
          {[AGENT_ASK_TABLE.acting, AGENT_ASK_TABLE.running].map((row) => (
            <li key={row.label} className="agent-row agent-row-top">
              <span className="agent-row-text">
                <span className="agent-row-label">{row.label}</span>
                <span className="agent-row-help">{row.help}</span>
              </span>
              <span className="agent-chip">{row.answer}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="agent-group" aria-labelledby="agent-sites-title">
        <div className="agent-group-head">
          <h3 id="agent-sites-title" className="agent-caps">
            {AGENT_ASK_TABLE.sites}
          </h3>
          {items.length > 0 && !confirming ? (
            <button type="button" className="agent-word" data-testid="agent-grants-revoke-all" disabled={busy} onClick={() => setConfirming(true)}>
              Revoke all…
            </button>
          ) : null}
        </div>
        {items.length > 0 && confirming ? (
          <div className="agent-confirm" role="group" aria-label="Revoke every grant" data-testid="agent-grants-confirm">
            <p className="agent-section-text">{AGENT_GRANTS_REVOKE_ALL_CONFIRM}</p>
            <div className="agent-key-row">
              <button type="button" className="agent-button agent-button-primary" data-testid="agent-grants-confirm-yes" disabled={busy} onClick={revokeAll}>
                Revoke all
              </button>
              <button type="button" className="agent-button" data-testid="agent-grants-confirm-no" autoFocus onClick={() => setConfirming(false)}>
                Cancel
              </button>
            </div>
          </div>
        ) : null}
        <p className="agent-section-text agent-muted" data-testid="agent-grants-explainer">
          {AGENT_GRANTS_EXPLAINER}
        </p>
        {grants === null ? (
          <p className="agent-section-text agent-muted">Loading…</p>
        ) : items.length === 0 ? (
          <p className="agent-section-text agent-muted" data-testid="agent-grants-empty">
            {AGENT_GRANTS_EMPTY}
          </p>
        ) : (
          <ul className="agent-card agent-rows" data-testid="agent-grants-list">
            {grantSites(items).map((site) => (
              <li key={site.origin} className="agent-grant-site" data-testid={AGENT_POLISH_TEST_IDS.grantSite} data-origin={site.origin}>
                <div className="agent-grant-line">
                  <span className="agent-row-label" data-testid="agent-grant-origin">
                    {site.origin}
                  </span>
                  {site.since !== null ? (
                    <span className="agent-row-value" data-testid={AGENT_POLISH_TEST_IDS.grantSince}>
                      {AGENT_ASK_TABLE.since} {site.since}
                    </span>
                  ) : null}
                </div>
                <ul>
                  {site.items.map((item) => (
                    <li key={item.key} className="agent-grant-line" data-testid="agent-grant" data-tool={item.tool} data-origin={item.origin}>
                      <span data-testid="agent-grant-label">
                        {item.label}
                        {site.since === null && item.since !== '' ? <span className="agent-row-help"> · since {item.since}</span> : null}
                      </span>
                      <button type="button" className="agent-word" data-testid="agent-grant-revoke" disabled={busy} aria-label={`Revoke: ${item.label} on ${item.origin}`} onClick={() => revoke(item.tool, item.origin)}>
                        Revoke
                      </button>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
        {message !== null ? (
          <p className="agent-key-message" role="status" data-testid="agent-grants-message">
            {message}
          </p>
        ) : null}
      </section>
    </div>
  );
}
