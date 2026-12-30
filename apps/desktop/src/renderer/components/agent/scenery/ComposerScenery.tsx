import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { SCENERY_ROOM, SCENERY_TEST_IDS, type Season } from '@app/specs/agent-scenery.spec';
import { watchRoom, type Room } from './room';
import { SCENES } from './scenes';
import { startStage, type Stage } from './stage';

// The season's scene on the message box (specs/agent-scenery.feature.md). Decoration: it hears what the composer
// does and tells it nothing. `agent.css` places the canvas on the box (`.agent-scenery`).

/** The message field's own padding, for where its words start. */
const FIELD_INSET = 12;
let ruler: CanvasRenderingContext2D | null = null;

/** About how far along the box the caret is: the words before it on its line, wrapped at the field's width. */
function caretAlong(field: HTMLTextAreaElement | null, text: string): number {
  ruler ??= document.createElement('canvas').getContext('2d');
  if (field === null || ruler === null) return FIELD_INSET;
  const before = text.slice(0, field.selectionStart);
  ruler.font = getComputedStyle(field).font;
  return FIELD_INSET + (ruler.measureText(before.slice(before.lastIndexOf('\n') + 1)).width % Math.max(1, field.clientWidth - FIELD_INSET * 2));
}

export function ComposerScenery({
  season,
  draft,
  text,
  sends,
  blank,
  covered,
  field,
  glow,
}: {
  readonly season: Season;
  /** Whose words `text` is: a change of chat is not typing. */
  readonly draft: string | null;
  readonly text: string;
  /** Counts the messages sent from this composer. */
  readonly sends: number;
  /** What an empty chat shows (its key, as it can change), or `null` with a conversation above the box. */
  readonly blank: string | null;
  /** Something covers the whole panel: no size, so no frames (`stage.ts`). */
  readonly covered: boolean;
  readonly field: RefObject<HTMLTextAreaElement | null>;
  /** The canvas under the box's words, for the scene's light on it. */
  readonly glow: RefObject<HTMLCanvasElement | null>;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<Stage | null>(null);
  const room = useRef<Room>({ above: SCENERY_ROOM.low, full: false });
  const last = useRef({ draft, text });

  useEffect(() => {
    let current = true;
    void SCENES[season]().then(
      (make) => {
        const panel = canvas.current?.closest<HTMLElement>('.agent-main') ?? null;
        if (!current || canvas.current === null || glow.current === null || panel === null) return;
        stage.current = startStage({ canvas: canvas.current, glow: glow.current, panel, make });
        stage.current?.room(room.current);
        stage.current?.wrote(last.current.text.length, FIELD_INSET, false);
      },
      // Without its drawing the message box is only plainer.
      () => undefined,
    );
    return () => {
      current = false;
      stage.current?.end();
      stage.current = null;
    };
  }, [season, glow]);

  useLayoutEffect(() => {
    const box = glow.current?.parentElement;
    if (!box) return;
    return watchRoom(box, blank !== null, (next) => {
      room.current = next;
      // `agent.css`: a scene that rises over the thread stands clear of the line between them.
      canvas.current?.toggleAttribute('data-rises', next.above > SCENERY_ROOM.low);
      stage.current?.room(next);
    });
  }, [blank, glow]);

  useEffect(() => {
    const before = last.current;
    last.current = { draft, text };
    if (stage.current === null) return;
    stage.current.wrote(text.length, caretAlong(field.current, text), before.draft === draft && text.length > before.text.length);
  }, [draft, text, field]);

  useEffect(() => {
    if (sends > 0) stage.current?.sent();
  }, [sends]);

  return <canvas ref={canvas} className="agent-scenery" hidden={covered} data-testid={SCENERY_TEST_IDS.canvas} data-season={season} aria-hidden="true" />;
}
