import { useEffect, useState, type RefObject } from 'react';

// Whether the moving background around `ref` stands still. It moves for `ms`
// each time its slide of the homepage carousel comes into view, and never while
// the carousel's own pause button is pressed (`data-still`) or under
// `prefers-reduced-motion`. Keep `ms` under 5 seconds: anything longer needs a
// pause button that works at the first press (WCAG 2.2.2).
export function useSlideMotion(ref: RefObject<HTMLElement | null>, ms: number): boolean {
  const [running, setRunning] = useState(false);
  const [still, setStill] = useState(false);

  useEffect(() => {
    const slide = ref.current?.closest('[role="group"]');
    const carousel = ref.current?.closest('[data-carousel]');
    if (!slide || !carousel || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let timer = 0;
    const view = new IntersectionObserver(
      ([entry]) => {
        clearTimeout(timer);
        setRunning(entry.isIntersecting);
        if (entry.isIntersecting) timer = window.setTimeout(() => setRunning(false), ms);
      },
      { threshold: 0.3 },
    );
    view.observe(slide);
    const read = () => setStill(carousel.hasAttribute('data-still'));
    read();
    const button = new MutationObserver(read);
    button.observe(carousel, { attributeFilter: ['data-still'] });
    return () => {
      clearTimeout(timer);
      view.disconnect();
      button.disconnect();
    };
  }, [ref, ms]);

  return still || !running;
}
