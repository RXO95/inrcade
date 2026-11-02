import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';

interface Toast {
  id: number;
  text: string;
  link?: { to: string; label: string };
  action?: { label: string; run: () => void };
}

let push: (t: Omit<Toast, 'id'>) => void = () => {};
let next = 1;

/** Show a short confirmation at the bottom of the screen. */
export const toast = (text: string, link?: Toast['link'], action?: Toast['action']) => push({ text, link, action });

export function Toasts() {
  const [items, setItems] = useState<Toast[]>([]);

  useEffect(() => {
    push = (t) => {
      const id = next++;
      setItems((xs) => [...xs.slice(-2), { ...t, id }]);
      setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 3600);
    };
    return () => {
      push = () => {};
    };
  }, []);

  return (
    <div className="toasts" role="status" aria-live="polite">
      <AnimatePresence initial={false}>
        {items.map((t) => (
          <motion.div
            key={t.id}
            className="toast"
            layout
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, x: 40, transition: { duration: 0.2 } }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          >
            {t.text}
            {t.link && <Link to={t.link.to}>{t.link.label}</Link>}
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  t.action!.run();
                  setItems((xs) => xs.filter((x) => x.id !== t.id));
                }}
              >
                {t.action.label}
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
