// Types tsc reads where a TypeScript family (Decision 0031) imports this JavaScript
// module. Only the build reads them: the package ships the .mjs, and no shipped
// declaration names it. Remove this file when the module moves to TypeScript.
import type { ReactElement, ReactNode, RefObject } from 'react';

export interface DialogMotionProps {
  children?: ReactNode;
  originRef?: RefObject<Element | null>;
  /** Whether the panel is a sheet: it slides up from the bottom edge and a drag can dismiss it. */
  sheet?: boolean;
  /** Whether a drag on a sheet's grip or title dismisses it; true unless set. */
  draggable?: boolean;
  onExitComplete?: () => void;
}

/** Animates a modal's panel while React Aria owns the modal lifecycle and focus. */
export declare function DialogMotion(props: DialogMotionProps): ReactElement;

/** The inline styles a modal motion puts back once it settles. */
export interface ModalStyleSnapshot {
  opacity: string;
  opacityPriority: string;
  y: string;
  yPriority: string;
  scale: string;
  scalePriority: string;
}

/** Reads a modal node's inline styles, for a ref to take before React Aria hides the node. */
export declare function modalStyleSnapshot(node: HTMLElement): ModalStyleSnapshot;

export interface ModalMotionOptions {
  node: HTMLElement | null;
  /** The node's modalStyleSnapshot, taken in its ref; the hook reads the node itself when it is left out. */
  snapshot?: ModalStyleSnapshot | undefined;
  isOpen: boolean;
  triggerRef?: RefObject<Element | null>;
  /** Whether the panel fades as it slides and scales; true unless set. */
  fade?: boolean;
  onExitComplete?: () => void;
}

/** Animates a modal's panel node while React Aria owns the modal lifecycle and focus. It renders nothing. */
export declare function useModalMotion(options: ModalMotionOptions): null;

/** One pointer position along a drag's axis, at an event's timeStamp. */
export interface DragSample {
  time: number;
  position: number;
}

/** Adds a drag's position to `samples`, keeping the last 100 ms (and at least two) for the release's speed. */
export declare function trackDrag(samples: DragSample[], time: number, position: number): void;

/** Whether a released drag dismisses its panel, from its travel and speed towards the panel's edge and the panel's size along it. */
export declare function dragDismisses(samples: readonly DragSample[], distance: number, size: number): boolean;
