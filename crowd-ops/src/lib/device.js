// Phone layout breakpoint, kept in sync with the `max-width: 760px` media queries in styles.css.
export const PHONE_QUERY = '(max-width: 760px)';
export const isPhone = () => typeof window !== 'undefined' && window.matchMedia(PHONE_QUERY).matches;

// Pans so `latlng` lands in the middle of the part of the map a person can actually see.
// On a phone the time slider and bottom sheet cover the lower part of the map container.
export function panToVisible(map, latlng) {
  if (!isPhone()) {
    map.panTo(latlng, { animate: true });
    return;
  }
  const box = map.getContainer().getBoundingClientRect();
  const slider = document.querySelector('.timeslider')?.getBoundingClientRect();
  const top = 56; // Demo pill
  const bottom = slider ? slider.top - box.top : box.height * 0.5;
  const pt = map.latLngToContainerPoint(latlng);
  map.panBy([pt.x - box.width / 2, pt.y - (top + bottom) / 2], { animate: true });
}
