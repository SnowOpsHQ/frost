import type { Season } from '@app/specs/agent-scenery.spec';
import type { MakeScene } from './kit';

/** Each season's drawing is a chunk of its own, loaded the first time it is shown. */
export const SCENES: Readonly<Record<Season, () => Promise<MakeScene>>> = {
  winter: () => import('./snowfall').then((module) => module.snowfall),
  spring: () => import('./wildflowers').then((module) => module.wildflowers),
  summer: () => import('./sailing').then((module) => module.sailing),
  autumn: () => import('./leaf-pile').then((module) => module.leafPile),
};
