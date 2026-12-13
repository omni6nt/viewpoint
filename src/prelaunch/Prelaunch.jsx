import React from 'react';
import { createRoot } from 'react-dom/client';
import './prelaunch.css';

function Prelaunch() {
  return <main className="vp-holding">
    <div className="vp-grid" aria-hidden="true" />
    <div className="vp-brand">View<span>Point</span><i aria-hidden="true" /></div>
    <section className="vp-message" aria-labelledby="vp-title">
      <div className="vp-status"><i aria-hidden="true" /> UPGRADE IN PROGRESS</div>
      <h1 id="vp-title">A new perspective<br />is coming<span>.</span></h1>
      <p>Reimagined interface. Deeper insights.<br />Greater capabilities.</p>
      <div className="vp-line" aria-hidden="true" />
      <p className="vp-note">The next ViewPoint is taking shape. See you at launch.</p>
    </section>
    <footer>Built on <strong>Intuition</strong></footer>
  </main>;
}
const root = document.getElementById('root');
if (!root) throw new Error('ViewPoint root element missing');
createRoot(root).render(<Prelaunch />);
