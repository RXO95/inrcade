import { useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import Shell from './components/Shell';
import { toast, Toasts } from './components/Toasts';
import Home from './pages/Home';
import Deals from './pages/Deals';
import GamePage from './pages/Game';
import Free from './pages/Free';
import Wishlist from './pages/Wishlist';
import Alerts from './pages/Alerts';
import NotFound from './pages/NotFound';
import Privacy from './pages/Privacy';
import Terms from './pages/Terms';
import Cookies from './pages/Cookies';
import Moderation from './pages/Moderation';

const TITLES: Record<string, string> = {
  '/': 'GamingINR · PC game prices in rupees',
  '/deals': 'Deals · GamingINR',
  '/free': 'Free games · GamingINR',
  '/wishlist': 'Wishlist · GamingINR',
  '/alerts': 'Alerts · GamingINR',
  '/privacy': 'Privacy Policy · GamingINR',
  '/terms': 'Terms of Service · GamingINR',
  '/cookies': 'Cookie Policy · GamingINR',
  '/moderation': 'Moderation · GamingINR',
};

export default function App() {
  const location = useLocation();

  useEffect(() => {
    const signin = new URLSearchParams(location.search).get('signin');
    if (signin === 'unavailable') toast('Sign-in isn’t switched on yet. Try again later.');
    if (signin === 'cancelled') toast('Sign-in cancelled.');
    if (signin === 'consent') toast('Sign in from the Sign in button, and tick the box to agree to the terms.');
  }, [location.search]);

  useEffect(() => {
    window.scrollTo(0, 0);
    const t = TITLES[location.pathname];
    if (t) document.title = t;
  }, [location.pathname]);

  return (
    <Shell>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={location.pathname}
          className="page"
          initial={{ opacity: 0, y: 14, filter: 'blur(6px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          exit={{ opacity: 0, y: -8, filter: 'blur(4px)' }}
          transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
        >
          <Routes location={location}>
            <Route path="/" element={<Home />} />
            <Route path="/deals" element={<Deals />} />
            <Route path="/game/:slug" element={<GamePage />} />
            <Route path="/free" element={<Free />} />
            <Route path="/wishlist" element={<Wishlist />} />
            <Route path="/alerts" element={<Alerts />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/cookies" element={<Cookies />} />
            <Route path="/moderation" element={<Moderation />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </motion.div>
      </AnimatePresence>
      <Toasts />
    </Shell>
  );
}
