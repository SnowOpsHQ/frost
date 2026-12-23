import { useState } from 'react';
import type { TelemetryChannel } from '@app/specs/telemetry-privacy.spec';
import { useTelemetryState } from './settings-hooks';
import { telemetrySection } from './settings-telemetry-view';

// The Settings view's Telemetry section (Phase 4 Task 9; acceptance `account-settings.feature.md`;
// review focus "Telemetry UI matches behaviour"): two switches showing main's consent, and none until
// main answered. A click asks main (`telemetry.setConsent`); the switch shows what main answers, never
// the click's guess. A switch whose call runs is `aria-disabled` (it keeps focus).

export function TelemetrySettings() {
  const [read, setConsent] = useTelemetryState();
  const [busy, setBusy] = useState<TelemetryChannel | null>(null);
  const section = telemetrySection(read);
  if (section.kind !== 'ready') {
    return (
      <div className="settings-telemetry" data-testid="telemetry-section" data-kind={section.kind} aria-live="polite">
        <p className={section.kind === 'failed' ? 'settings-error' : 'settings-muted'} data-testid="telemetry-status">
          {section.message}
        </p>
      </div>
    );
  }
  const toggle = (channel: TelemetryChannel, on: boolean) => {
    if (busy !== null) return;
    setBusy(channel);
    void setConsent(channel, on).finally(() => setBusy(null));
  };
  return (
    <div className="settings-telemetry" data-testid="telemetry-section" data-kind="ready">
      <p className="settings-text">{section.intro}</p>
      <p className="settings-text" id="telemetry-both" data-testid="telemetry-both">
        {section.both.join(' ')}
      </p>
      <ul className="row-card">
        {section.toggles.map((item) => (
          <li key={item.channel} className="row-card-row settings-telemetry-row">
            <span className="row-card-label" id={`telemetry-${item.channel}-label`}>
              {item.label}
            </span>
            <button
              type="button"
              role="switch"
              className="settings-switch"
              data-testid={`telemetry-toggle-${item.channel}`}
              aria-checked={item.on}
              aria-labelledby={`telemetry-${item.channel}-label`}
              aria-describedby={`telemetry-${item.channel}-facts${item.note ? ` telemetry-${item.channel}-note` : ''} telemetry-both`}
              aria-disabled={busy !== null ? 'true' : undefined}
              onClick={() => toggle(item.channel, !item.on)}
            >
              <span className="settings-switch-knob" aria-hidden="true" />
            </button>
            <dl className="settings-facts" id={`telemetry-${item.channel}-facts`}>
              {item.facts.map((fact) => (
                <div key={fact.term} className="settings-fact">
                  <dt>{fact.term}</dt>
                  <dd>{fact.text}</dd>
                </div>
              ))}
            </dl>
            {/* Information, not a warning (nothing is sent): muted, as the terms above it. */}
            {item.note ? (
              <span className="row-card-help" id={`telemetry-${item.channel}-note`}>
                {item.note}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {section.stale ? (
        <p className="settings-error" role="status" data-testid="telemetry-stale">
          {section.stale}
        </p>
      ) : null}
      {section.runOnly ? (
        <p className="settings-notice" role="status" data-testid="telemetry-run-only">
          {section.runOnly}
        </p>
      ) : null}
    </div>
  );
}
