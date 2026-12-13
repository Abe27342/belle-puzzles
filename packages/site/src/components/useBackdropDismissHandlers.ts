import * as React from 'react';

/** A drag between a backdrop and its child produces a click on the backdrop. */
export function useBackdropDismissHandlers(dismiss: () => void) {
	const backdropPointer = React.useRef<number>();
	return {
		onPointerDownCapture(event: React.PointerEvent) {
			backdropPointer.current =
				event.target === event.currentTarget && event.button === 0
					? event.pointerId
					: undefined;
		},
		onPointerUpCapture(event: React.PointerEvent) {
			if (
				event.pointerId !== backdropPointer.current ||
				event.target !== event.currentTarget
			) {
				backdropPointer.current = undefined;
			}
		},
		onPointerCancelCapture() {
			backdropPointer.current = undefined;
		},
		onClick(event: React.MouseEvent) {
			if (
				backdropPointer.current !== undefined &&
				event.target === event.currentTarget
			) {
				dismiss();
			}
			backdropPointer.current = undefined;
		},
	};
}
