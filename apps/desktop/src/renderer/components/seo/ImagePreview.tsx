import { useEffect, useLayoutEffect, useRef } from 'react';
import type { PageImage } from '@app/seo-core';
import { CloseIcon } from '../../icons';
import { formatSize } from '../../seo-view';
import { onUncoverAsked } from '../../uncover';
import { sourceName } from './actions';

/** The top layer handles focus trapping and return. The Page Card yields its native view while open. */
export function ImagePreview({ image, source, dismiss }: {
  readonly image: PageImage;
  readonly source: string;
  readonly dismiss: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => onUncoverAsked(dismiss), [dismiss]);
  return (
    <dialog
      ref={ref}
      className="image-preview"
      aria-label="Image preview"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <div className="image-preview-content">
        <header>
          <bdi>{sourceName(image.src)}</bdi>
          <span>{formatSize(image.natural)}</span>
          <button type="button" className="tool" onClick={dismiss} aria-label="Close preview" title="Close preview (Esc)">
            <CloseIcon />
          </button>
        </header>
        <img src={source} alt={image.alt?.text ?? ''} />
        {image.alt?.text && <footer>Alt text · <bdi>{image.alt.text}</bdi></footer>}
      </div>
    </dialog>
  );
}
