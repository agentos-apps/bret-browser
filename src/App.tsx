import React from 'react';
import { HostViewApp } from './views/HostViewApp';
import { OverlayViewApp } from './views/OverlayViewApp';
import { SideViewApp } from './views/SideViewApp';
import { TopViewApp } from './views/TopViewApp';

function App() {
  const view = new URLSearchParams(window.location.search).get('view');

  if (view === 'top') return <TopViewApp />;
  if (view === 'side') return <SideViewApp />;
  if (view === 'overlay') return <OverlayViewApp />;
  return (
    <div className="App">
      <HostViewApp />
    </div>
  );
}

export default App;
