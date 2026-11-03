import { useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { motion } from 'motion/react';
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
import Genres, { GenrePage } from './pages/Genres';
import PaisaVasool from './pages/PaisaVasool';

const TITLES: Record<string, string> = {
  '/': 'INRcade · PC game prices in India, in rupees',
  '/deals': 'PC game deals in India · INRcade',
  '/paisa-vasool': 'Paisa Vasool: deals players upvoted today · INRcade',
  '/free': 'Free PC games to claim now · INRcade',
  '/genres': 'PC games by genre: prices in India · INRcade',
  '/wishlist': 'Wishlist · INRcade',
  '/alerts': 'Alerts · INRcade',
  '/privacy': 'Privacy Policy · INRcade',
  '/terms': 'Terms of Service · INRcade',
  '/cookies': 'Cookie Policy · INRcade',
  '/moderation': 'Moderation · INRcade',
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
      {/* No fade between pages: fading the whole screen out and back in reads as a flicker. */}
      <motion.div key={location.pathname} className="page" initial={{ y: 6 }} animate={{ y: 0 }} transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}>
          <Routes location={location}>
            <Route path="/" element={<Home />} />
            <Route path="/deals" element={<Deals />} />
            <Route path="/game/:slug" element={<GamePage />} />
            <Route path="/paisa-vasool" element={<PaisaVasool />} />
            <Route path="/free" element={<Free />} />
            <Route path="/genres" element={<Genres />} />
            <Route path="/genre/:slug" element={<GenrePage />} />
            <Route path="/wishlist" element={<Wishlist />} />
            <Route path="/alerts" element={<Alerts />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/cookies" element={<Cookies />} />
            <Route path="/moderation" element={<Moderation />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
      </motion.div>
      <Toasts />
    </Shell>
  );
}
