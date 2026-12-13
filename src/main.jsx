if (import.meta.env.VITE_MAINTENANCE_MODE === 'true') {
  import('./prelaunch/Prelaunch.jsx');
} else {
  import('./main.viewpoint.jsx');
}
