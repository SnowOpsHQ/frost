import type { ConsoleLevel } from '@app/specs/devtools.spec';
import { ErrorGlyph, InfoGlyph, WarningGlyph } from '../../icons';

export const LEVEL_LABELS: Readonly<Record<ConsoleLevel, string>> = { debug: 'Debug', info: 'Info', warning: 'Warning', error: 'Error' };

/** A message's level or an issue's severity (its three are levels too): the glyph and the word. */
export function Level({ level }: { readonly level: ConsoleLevel }) {
  return (
    <span className="devtools-level" data-level={level}>
      {level === 'error' ? <ErrorGlyph /> : level === 'warning' ? <WarningGlyph /> : <InfoGlyph />}
      {LEVEL_LABELS[level]}
    </span>
  );
}
