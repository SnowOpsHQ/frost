// Spec: specs/design-tokens.spec.ts (TAILWIND_FENCE)
// Acceptance: specs/agent-surfaces.feature.md (tailwind-stays-fenced); plan docs/plans/agent-surfaces.md (B2: cn merges prefixed conflicts)
import { describe, expect, test } from 'vitest';
import { TAILWIND_FENCE } from '@app/specs/design-tokens.spec';
import { CN_PREFIX, cn } from '../lib/cn';

describe('cn', () => {
  test('uses the fence prefix', () => {
    expect(CN_PREFIX).toBe(TAILWIND_FENCE.prefix);
  });

  test('prefixed conflicts merge, the later class winning', () => {
    expect(cn('tw:px-2', 'tw:px-4')).toBe('tw:px-4');
    expect(cn('tw:rounded-md', 'tw:rounded-full')).toBe('tw:rounded-full');
    expect(cn('tw:text-xs', 'tw:text-sm')).toBe('tw:text-sm');
    expect(cn('tw:bg-background', 'tw:bg-muted')).toBe('tw:bg-muted');
    expect(cn('tw:hover:bg-accent', 'tw:hover:bg-muted')).toBe('tw:hover:bg-muted');
    expect(cn('tw:border-border', 'tw:border-transparent')).toBe('tw:border-transparent');
  });

  test('classes that do not conflict are all kept', () => {
    // A size and a colour share the `text-` stem; frost's colour names are colours, not sizes.
    expect(cn('tw:text-sm', 'tw:text-danger-ink')).toBe('tw:text-sm tw:text-danger-ink');
    expect(cn('tw:text-xs', 'tw:text-muted-foreground')).toBe('tw:text-xs tw:text-muted-foreground');
    expect(cn('tw:bg-muted', 'tw:hover:bg-accent')).toBe('tw:bg-muted tw:hover:bg-accent');
    expect(cn('tw:disabled:text-disabled', 'tw:forced-colors:disabled:text-graytext')).toBe('tw:disabled:text-disabled tw:forced-colors:disabled:text-graytext');
  });

  test('unprefixed classes pass through untouched, and falsy values drop', () => {
    expect(cn('agent-tool', false, null, undefined, 'tw:flex')).toBe('agent-tool tw:flex');
    // Without the prefix a word is not a Tailwind class here: it never displaces a prefixed one.
    expect(cn('px-2', 'tw:px-4')).toBe('px-2 tw:px-4');
    expect(cn({ 'tw:flex': true, 'tw:grid': false })).toBe('tw:flex');
  });
});
