import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PreviewInput } from '@app/specs/seo-snapshot.spec';
import { actions } from '../ipc';

// All image slots in this window share the same viewport and margin.
const visibility = new WeakMap<Element, (visible: boolean) => void>();
let observer: IntersectionObserver | undefined;

function observeThumbnail(el: Element, show: (visible: boolean) => void) {
  observer ??= new IntersectionObserver((entries) => {
    for (const entry of entries) visibility.get(entry.target)?.(entry.isIntersecting);
  }, { rootMargin: '80px' });
  visibility.set(el, show);
  observer.observe(el);
  return () => {
    visibility.delete(el);
    observer?.unobserve(el);
  };
}

/**
 * Observe thumbnail slots in the long Images list. Off-screen rows
 * release their data and decoded image. Main shares requests for duplicate assets.
 */
export function PreviewImage({ input, fallback, className, onReady }: {
  readonly input: PreviewInput;
  readonly fallback: ReactNode;
  readonly className: string;
  readonly onReady?: (url: string | null) => void;
}) {
  const slot = useRef<HTMLSpanElement>(null);
  const [source, setSource] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  // The request is a small value object. Polling browser state creates fresh objects for the same document.
  const key = JSON.stringify(input);
  useEffect(() => {
    const el = slot.current;
    if (!el) return;
    let version = 0;
    const show = (visible: boolean) => {
      const ticket = ++version;
      setSource(null);
      setLoaded(false);
      onReady?.(null);
      if (!visible) return;
      void actions.preview(input).then((data) => {
        if (ticket === version) setSource(data);
      });
    };
    if (input.kind !== 'image') {
      show(true);
      return () => { version++; };
    }
    const stop = observeThumbnail(el, show);
    return () => {
      version++;
      stop();
    };
  }, [key, onReady]);
  return (
    <span className={className} ref={slot}>
      {!loaded && fallback}
      {source && (
        <img
          alt=""
          src={source}
          decoding="async"
          hidden={!loaded}
          onLoad={() => {
            setLoaded(true);
            onReady?.(source);
          }}
          onError={() => {
            setSource(null);
            setLoaded(false);
            onReady?.(null);
          }}
        />
      )}
    </span>
  );
}
