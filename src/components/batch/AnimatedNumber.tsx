import { animate, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { formatCount } from "./batch-format";

interface AnimatedNumberProps {
  value: number;
  format?: (n: number) => string;
  duration?: number;
  className?: string;
}

/** Smoothly counts up/down to `value`, respecting `prefers-reduced-motion`. */
export function AnimatedNumber({
  value,
  format = formatCount,
  duration = 0.45,
  className,
}: AnimatedNumberProps) {
  const reducedMotion = useReducedMotion();
  const [display, setDisplay] = useState(value);
  const currentRef = useRef(value);

  useEffect(() => {
    if (reducedMotion || !Number.isFinite(value)) {
      currentRef.current = value;
      setDisplay(value);
      return;
    }
    const from = currentRef.current;
    if (from === value) return;
    const controls = animate(from, value, {
      duration,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => {
        currentRef.current = latest;
        setDisplay(latest);
      },
      onComplete: () => {
        currentRef.current = value;
        setDisplay(value);
      },
    });
    return () => controls.stop();
  }, [value, duration, reducedMotion]);

  return <span className={className}>{format(display)}</span>;
}
