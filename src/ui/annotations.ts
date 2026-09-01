import type { Engine } from '../three/engine';
import type { Annotation, SceneView } from '../three/view';

export interface AnnotationSpec {
  anchor: string;
  /** Marker text (1, 2, W, …). */
  glyph: string;
  /** Callout element (outside the canvas) that the leader line connects to. */
  label?: HTMLElement | null;
}

/**
 * Create DOM markers (and optional leader lines) pinned to named 3D anchors of a view.
 * Returns a disposer that removes the elements and unregisters the annotations.
 */
export function mountAnnotations(
  engine: Engine,
  view: SceneView,
  markersHost: HTMLElement,
  leadersHost: SVGSVGElement | null,
  specs: AnnotationSpec[],
): () => void {
  const created: Annotation[] = [];
  for (const spec of specs) {
    const anchor = engine.resolveAnchor(spec.anchor);
    if (!anchor) continue;
    const marker = document.createElement('span');
    marker.className = 'marker';
    marker.textContent = spec.glyph;
    marker.dataset.anchor = spec.anchor;
    markersHost.appendChild(marker);
    let leader: SVGLineElement | undefined;
    if (leadersHost && spec.label) {
      leader = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      leadersHost.appendChild(leader);
    }
    const a: Annotation = { anchor, marker, label: spec.label ?? undefined, leader };
    created.push(a);
    view.annotations.push(a);

    // Hovering or focusing the callout highlights its marker (and vice versa is unnecessary: markers are passive).
    if (spec.label) {
      const hot = (on: boolean) => {
        marker.dataset.hot = String(on);
        spec.label!.dataset.hot = String(on);
      };
      spec.label.addEventListener('pointerenter', () => hot(true));
      spec.label.addEventListener('pointerleave', () => hot(false));
      spec.label.addEventListener('focusin', () => hot(true));
      spec.label.addEventListener('focusout', () => hot(false));
      spec.label.tabIndex = 0;
    }
  }
  engine.requestRender();
  return () => {
    for (const a of created) {
      a.marker.remove();
      a.leader?.remove();
      const i = view.annotations.indexOf(a);
      if (i >= 0) view.annotations.splice(i, 1);
    }
    engine.requestRender();
  };
}
